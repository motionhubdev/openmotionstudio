// Local, creator-supplied images, videos, fonts and sounds. Paths entering this module come only from
// the native picker, a drop or a paste (a pasted picture's bytes from the main process's own clipboard); the renderer can name only an asset already listed by the app.
import { readdir, realpath, rename, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, relative } from 'node:path';
import { MAX_ASSET_BYTES, type Asset } from '../shared/api';
import { writablePath } from './agent/tools';
import { folderName, projectSource } from './project';
import { assetKind as kind } from '../shared/asset-kinds';
import { checkReferenceFiles, importMediaFiles, movedMedia } from './references';
export { ASSET_EXTENSIONS } from '../shared/asset-kinds';
export async function mediaFiles(dir: string): Promise<Asset[]> {
  const assets: Asset[] = [];
  const folder = await writablePath(dir, 'media');
  const walk = async (path: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      if (assets.length >= 2000) throw new Error('This media folder contains more than 2,000 files. Split it into smaller projects.');
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const file = join(path, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile() && kind(file)) {
        const info = await stat(file);
        assets.push({
          path: relative(dir, file).split('\\').join('/'),
          name: entry.name,
          kind: kind(file)!,
          bytes: info.size,
          importedAt: info.birthtimeMs || info.mtimeMs,
        });
      }
    }
  };
  await walk(folder);
  return assets.sort((a, b) => a.name.localeCompare(b.name));
}

export async function projectAssets(dir: string): Promise<Asset[]> {
  const assets = await mediaFiles(dir);
  // A file is in use when the film's code names it by its path in the project.
  const source = assets.length ? await projectSource(dir) : '';
  for (const asset of assets) asset.used = source.includes(asset.path);
  return assets;
}
/**
 * The asset at `path` as the panel lists it, or an error: the renderer can name only a file under media/ the Studio
 * already listed, and not one the film's code names, which renaming or removing would break.
 */
function unusedAsset(assets: Asset[], path: unknown): Asset {
  const asset = assets.find((a) => a.path === path);
  if (!asset) throw new Error('That file is not among the project’s assets. Refresh them and try again.');
  if (asset.used) throw new Error(`The video uses ${asset.name}. Ask the assistant to stop using it first.`);
  return asset;
}

/**
 * Renames an asset beside itself, keeping its kind: a name without an extension takes the old one, and a different
 * extension is refused. A name another file there already has is refused too.
 */
export async function renameAsset(dir: string, path: unknown, name: unknown): Promise<Asset[]> {
  const asset = unusedAsset(await projectAssets(dir), path);
  const old = extname(asset.name);
  let next = folderName(name);
  if (!extname(next)) next += old;
  if (extname(next).toLowerCase() !== old.toLowerCase()) throw new Error(`Keep the ${old} at the end: a file is renamed, not converted.`);
  if (next === asset.name) return projectAssets(dir);
  const from = await writablePath(dir, asset.path);
  const to = join(dirname(from), next);
  const existing = await realpath(to).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (existing && existing !== await realpath(from)) throw new Error(`There is already a file named ${next} beside it.`);
  await rename(from, to);
  await movedMedia(dir, asset.path, relative(dir, to).split('\\').join('/'));
  return projectAssets(dir);
}

/** Validate the complete selection before moving any file to the system trash. */
export async function trashAsset(dir: string, path: unknown, trash: (file: string) => Promise<void>): Promise<Asset[]> {
  const assets = await projectAssets(dir);
  const selection = [...new Set(Array.isArray(path) ? path : [path])].map(item => unusedAsset(assets, item));
  for (const asset of selection) {
    await trash(await writablePath(dir, asset.path));
    await movedMedia(dir, asset.path);
  }
  return projectAssets(dir);
}

/** Validate the full selection, sharing the reference video's size, duration and decodability checks. */
export async function checkAssetFiles(paths: string[], ffmpeg: string): Promise<void> {
  for (const path of paths) {
    const type = kind(path);
    if (!type) throw new Error(`${basename(path)} is not a video, image, font or sound the Studio takes.`);
    if (type === 'clip') {
      await checkReferenceFiles(ffmpeg, [path]);
      continue;
    }
    const info = await stat(path);
    if (!info.isFile() || info.size > MAX_ASSET_BYTES) throw new Error(`${basename(path)} must be a file smaller than 50 MB.`);
  }
}

export async function importAssets(dir: string, paths: string[], ffmpeg: string): Promise<{ assets: Asset[]; taken: string[] }> {
  await checkAssetFiles(paths, ffmpeg);
  await writablePath(dir, 'media');
  const taken = await importMediaFiles(dir, paths);
  return { assets: await projectAssets(dir), taken };
}
