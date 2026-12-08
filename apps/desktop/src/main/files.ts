// The open project's files, for the code view to list and show, read-only: the film's code, the motions it takes, its
// media and Blender's files, then the intermediates the Studio manages in .oms/jobs/, each GLB with the scene it was
// exported from and whether that scene changed since. Nothing here writes; a path from the renderer is taken only inside
// the project, through no symbolic link and outside its dot folders but .oms/jobs/.

import { lstat, open, readFile, readdir, stat } from 'node:fs/promises';
import { basename, extname, join, relative, sep } from 'node:path';
import { fileKind, isManaged, MANAGED_DIR, type ModelFreshness, type ProjectFile } from '../shared/api';
import { projectPath } from './agent/tools';

/** What the code view shows as text (a Blender script among it), and the largest file it reads. */
const TEXT = new Set(['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs', '.css', '.json', '.md', '.html', '.svg', '.txt', '.py']);
export const TEXT_BYTES = 1024 * 1024;
/** How many files are listed at most, so a project holding a dependency tree does not stall the panel. */
const MOST = 3000;

/**
 * Every file of the project but its dot folders and node_modules, by path, then the managed intermediates in
 * .oms/jobs/: walked last, so however many frames a render leaves they never crowd out the person's own files.
 */
export async function projectFiles(dir: string): Promise<ProjectFile[]> {
  const files: ProjectFile[] = [];
  /** When each GLB listed was written. */
  const models = new Map<ProjectFile, number>();
  const walk = async (folder: string): Promise<void> => {
    const entries = await readdir(folder, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const entry of entries) {
      if (files.length >= MOST) return;
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.isSymbolicLink()) continue;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) {
        const { size: bytes, mtimeMs } = await stat(path);
        const file: ProjectFile = { path: relative(dir, path).split(sep).join('/'), bytes, text: TEXT.has(extname(entry.name).toLowerCase()) && bytes <= TEXT_BYTES };
        files.push(file);
        if (fileKind(file.path) === 'model') models.set(file, mtimeMs);
      }
    }
  };
  await walk(dir);
  const managed = join(dir, ...MANAGED_DIR.split('/'));
  if (await lstat(managed).then((s) => s.isDirectory(), () => false)) await walk(managed);
  for (const [file, modified] of models) file.model = await freshness(dir, file.path, modified);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/** What Blender's own glTF exporter writes as a GLB's `asset.generator`: "Khronos glTF Blender I/O v4.2.70". */
const BLENDER_EXPORTER = /^Khronos glTF Blender I\/O\b/;
/** The largest JSON chunk read for its generator: a GLB's JSON describes its scene, and its bytes are in the other chunk. */
const GLB_JSON_BYTES = 16 * 1024 * 1024;

/**
 * The generator a GLB names in its JSON chunk's `asset` (glTF 2.0, "GLB File Format Specification"), or null when the
 * file is no GLB, its JSON does not parse or names none: the viewer says why such a file does not load.
 */
async function glbGenerator(file: string): Promise<string | null> {
  const handle = await open(file, 'r');
  try {
    const head = Buffer.alloc(20);
    const { bytesRead } = await handle.read(head, 0, 20, 0);
    // "glTF", then the first chunk's length and type, which must be "JSON"
    if (bytesRead < 20 || head.readUInt32LE(0) !== 0x46546c67 || head.readUInt32LE(16) !== 0x4e4f534a) return null;
    const length = head.readUInt32LE(12);
    if (length > GLB_JSON_BYTES) return null;
    const json = Buffer.alloc(length);
    if ((await handle.read(json, 0, length, 20)).bytesRead < length) return null;
    const generator = (JSON.parse(json.toString('utf8')) as { asset?: { generator?: unknown } } | null)?.asset?.generator;
    return typeof generator === 'string' ? generator : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  } finally {
    await handle.close();
  }
}

/**
 * Where a GLB at `path` was exported from, by the project's convention (blender/scene.blend → parts/scene.glb): the
 * `.blend` of the same name in blender/, when the GLB says Blender's exporter wrote it. Neither Blender's exporter nor
 * glTF records the source file, so without both the source is unknown rather than guessed. Outdated when the scene was
 * written after the GLB.
 */
async function freshness(dir: string, path: string, modified: number): Promise<ModelFreshness> {
  const source = `blender/${basename(path, extname(path))}.blend`;
  const scene = await lstat(join(dir, ...source.split('/'))).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  if (!scene?.isFile() || !BLENDER_EXPORTER.test((await glbGenerator(join(dir, ...path.split('/')))) ?? '')) return { modified, source: null, outdated: false };
  return { modified, source, outdated: scene.mtimeMs > modified };
}

/** The file at `path` inside the project, or an error: never through a symbolic link, never in a dot folder but .oms/jobs/. */
async function inside(dir: string, path: unknown): Promise<string> {
  const full = projectPath(dir, path, false);
  const parts = relative(dir, full).split(sep);
  const own = isManaged(parts.join('/')) ? parts.slice(MANAGED_DIR.split('/').length - 1) : parts;
  if (own.some((part) => part.startsWith('.')) || parts[0] === 'node_modules') throw new Error(`${String(path)} is not one of the project's files.`);
  let at = dir;
  for (const part of parts) {
    at = join(at, part);
    if ((await lstat(at)).isSymbolicLink()) throw new Error(`${String(path)} passes through a symbolic link.`);
  }
  if (!(await stat(full)).isFile()) throw new Error(`${String(path)} is not a file.`);
  return full;
}

/** A text file of the project, as it is on disk now. */
export async function readProjectFile(dir: string, path: unknown): Promise<string> {
  const full = await inside(dir, path);
  if (!TEXT.has(extname(full).toLowerCase())) throw new Error(`${String(path)} is not a text file the code view shows.`);
  if ((await stat(full)).size > TEXT_BYTES) throw new Error(`${String(path)} is larger than 1 MB; open it in your editor.`);
  return readFile(full, 'utf8');
}

/**
 * What Windows runs rather than opens when a file is handed to its opener: the default PATHEXT (programs and the
 * Windows Script Host's scripts), the other script hosts it ships or that are commonly associated by installers
 * (PowerShell, HTML applications, Python's launcher, Java), and what it installs, imports or loads by association.
 * The machine's own PATHEXT is added to these, never taken in their place.
 */
const WINDOWS_RUNS = [
  '.com', '.exe', '.bat', '.cmd', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.msc', // the default PATHEXT
  '.ps1', '.psm1', '.psd1', '.ps1xml', '.hta', '.py', '.pyw', '.pyz', '.jar', // script hosts
  '.scr', '.pif', '.cpl', '.msi', '.msp', '.mst', '.reg', '.lnk', '.url', '.scf', '.inf', '.application', '.appref-ms', '.gadget', '.diagcab', '.settingcontent-ms',
];

/** Whether the system's opener would run this file rather than open it: on Windows only, by its extension. */
export function runsWhenOpened(file: string, platform: NodeJS.Platform = process.platform, pathext: string | undefined = process.env.PATHEXT): boolean {
  if (platform !== 'win32') return false;
  const extension = extname(file).toLowerCase();
  const machine = (pathext ?? '').split(';').map((e) => e.trim().toLowerCase()).filter((e) => e.startsWith('.'));
  return !!extension && (WINDOWS_RUNS.includes(extension) || machine.includes(extension));
}

/**
 * Opens a project file in the system's program for it (`open`, Electron's `shell.openPath`, answering an error or
 * nothing), refusing with why when none opens it: a `.blend` with no Blender set to open it says so. A file Windows
 * would run instead (an agent's script, outside every sandbox) is never handed to it: Show in folder is offered instead.
 */
export async function openProjectFile(
  dir: string,
  path: unknown,
  open: (full: string) => Promise<string>,
  platform: NodeJS.Platform = process.platform,
  pathext: string | undefined = process.env.PATHEXT,
): Promise<void> {
  const full = await inside(dir, path);
  if (runsWhenOpened(full, platform, pathext))
    throw new Error(`Windows would run ${basename(full)} instead of opening it, so the Studio does not open it. Show it in its folder and open it from your editor.`);
  const error = (await open(full)).replace(/\.$/, '');
  if (!error) return;
  const name = basename(full);
  throw new Error(
    fileKind(name) === 'blend'
      ? `Blender did not open ${name}: ${error}. Install Blender, or make it the program that opens .blend files.`
      : `No program opened ${name}: ${error}`,
  );
}

/** The full path of a project file to show in the system's file manager. */
export const projectFileToShow = inside;
