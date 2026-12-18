import { lstat, mkdir, open, realpath, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join, relative } from 'node:path';
import { probeVideo } from '../references';
import { writablePath } from './tools';

export const GROK_MEDIA = {
  name: 'import_grok_media',
  description: 'Import a GenerateImage or GenerateVideo result from this Grok project into media/. Pass its actual filename including extension, without directories. Returns the film path, dimensions and video duration.',
  input_schema: { type: 'object', properties: { filename: { type: 'string' } }, required: ['filename'] },
};

// Grok 2.0.21 stores generated files in a per-workspace cache even for a relative media/ filename.
export function grokAssets(dir: string) {
  const key = dir.replace(/^([A-Za-z]):/, '$1').replace(/[\\/]/g, '-');
  return join(homedir(), '.grok', 'agent-host', 'projects', key, 'assets');
}

export async function importGrokMedia(
  dir: string, filename: unknown, ffmpeg: string,
  imageSize: (file: string) => { width: number; height: number },
  active: () => boolean,
  confirm: (source: string) => Promise<boolean>,
) {
  if (typeof filename !== 'string' || !/^[^./\\:\x00-\x1f][^/\\:\x00-\x1f]*\.(?:jpe?g|png|webp|mp4)$/i.test(filename))
    throw new Error('Use only the generated filename, including its actual extension.');
  const file = join(grokAssets(dir), filename);
  const info = await lstat(file);
  if (!info.isFile() || info.nlink !== 1 || info.size > 100 * 1024 * 1024 || relative(file, await realpath(file)))
    throw new Error('Expected a regular file in this project\u2019s Grok assets folder.');
  // Cache keys can collide. Neither a matching filename nor a recent timestamp proves provenance.
  if (!active()) throw new Error('The turn ended.');
  if (!await confirm(file)) throw new Error('Import declined. Do not retry or copy the file by other means.');
  const current = async () => {
    const now = await lstat(file);
    if (now.dev !== info.dev || now.ino !== info.ino || now.ctimeMs !== info.ctimeMs ||
        now.size !== info.size || now.nlink !== 1 || !now.isFile() || relative(file, await realpath(file)))
      throw new Error('The generated file changed. Ask again before importing.');
    if (!active()) throw new Error('The turn ended.');
  };
  await current();
  const ext = extname(filename);
  const metadata = ext.toLowerCase() === '.mp4' ? await probeVideo(ffmpeg, file) : imageSize(file);
  if (!metadata?.width || !metadata.height) throw new Error('The generated file could not be read.');
  await current();
  const source = await open(file, 'r');
  try {
    const opened = await source.stat();
    if (opened.dev !== info.dev || opened.ino !== info.ino) throw new Error('The generated file changed.');
    await mkdir(await writablePath(dir, 'media'), { recursive: true });
    for (let n = 1; n <= 1000; n++) {
      const path = 'media/' + basename(filename, ext) + (n === 1 ? '' : '-' + n) + ext;
      const destination = await writablePath(dir, path);
      if (!active()) throw new Error('The turn ended.');
      let output;
      try {
        output = await open(destination, 'wx');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw e;
      }
      try {
        const buffer = Buffer.alloc(256 * 1024);
        let left = info.size;
        while (left > 0) {
          if (!active()) throw new Error('The turn ended.');
          const { bytesRead } = await source.read(buffer, 0, Math.min(left, buffer.length), null);
          if (!bytesRead) throw new Error('Incomplete generated file.');
          await output.writeFile(buffer.subarray(0, bytesRead));
          left -= bytesRead;
        }
        await output.close();
        await current();
        return { path, ...metadata };
      } catch (error) {
        await output.close();
        if (await writablePath(dir, path) === destination) await unlink(destination);
        throw error;
      }
    }
    throw new Error('Too many files with this name.');
  } finally {
    await source.close();
  }
}
