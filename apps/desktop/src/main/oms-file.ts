// A project as one file, `.oms` (ADR 0019): its folder's own files in a gzipped ustar tar, as a motion's package is on
// motionhub, with fixed owner, mode and time so the same files always give the same bytes. `oms pack` writes one, and
// the Studio's Import takes one into a new folder in the workspace. Left out: the Studio's state, git's, installed
// packages, every other folder whose name starts with a dot (a tool's cache: no part of a film is kept in one), and what
// a project ignores at its top (a render, its subtitles, stills). Of the Studio's state it carries two files (ADR 0056):
// the playbook the film was made from, by id, and that playbook itself where the person includes it.

import { lstat, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { once } from 'node:events';
import { createGzip, gunzipSync, gzipSync } from 'node:zlib';
import type { Project } from '../shared/api';
import { STATE_DIR, createInWorkspace, ignore, openProject, projectAt, projectPlaybook } from './project';

export const OMS_EXTENSION = '.oms';
/** Most bytes a project takes in or out, unpacked: a film's media, not a video library. */
export const MOST_BYTES = 1024 ** 3;
/** Most files one holds. */
const MOST_FILES = 20_000;
/** Folders never packed, wherever they are. */
const SKIPPED = new Set(['.git', 'node_modules', STATE_DIR, '.DS_Store', 'Thumbs.db']);
/** What `oms init`'s .gitignore leaves out at the top (renders, their subtitles and stills), and film files packed there. */
const EXPORTS = /^[^/]+\.(mp4|srt|png|oms)$/i;

/** A folder left out of a packed film that the person may not expect to be: its path with a closing `/`, and its bytes. */
export interface LeftOut {
  path: string;
  bytes: number;
}

/** The bytes of the files under `folder`, links not followed. */
async function bytesUnder(folder: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) total += await bytesUnder(path);
    else if (entry.isFile()) total += (await lstat(path)).size;
  }
  return total;
}

/**
 * The project's files, by path relative to it with `/`, A to Z; a link is refused, since what it points at is not the
 * project's. A folder whose name starts with a dot is left out wherever it is, and one other than the Studio's state
 * or git's goes into `leftOut`, so whoever packs it can be told.
 */
export async function packedFiles(dir: string, prefix = '', leftOut: LeftOut[] = []): Promise<string[]> {
  const found: string[] = [];
  const entries = (await readdir(join(dir, prefix), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    const path = `${prefix}${entry.name}`;
    if (SKIPPED.has(entry.name) || EXPORTS.test(path)) continue;
    if (entry.isSymbolicLink()) throw new Error(`${path} is a link: a packed film holds the project's own files, so copy it in instead.`);
    if (entry.isDirectory() && entry.name.startsWith('.')) leftOut.push({ path: `${path}/`, bytes: await bytesUnder(join(dir, path)) });
    else if (entry.isDirectory()) found.push(...(await packedFiles(dir, `${path}/`, leftOut)));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

/** A ustar header field: text or an octal number, NUL-padded to its width. */
function field(header: Buffer, at: number, width: number, value: string | number): void {
  header.write(typeof value === 'number' ? value.toString(8).padStart(width - 1, '0') : value, at, width, 'utf8');
}

/** Files, in the order given, as a gzipped ustar tar with every entry's owner, mode (0644) and time fixed. */
export function tarOf(entries: Iterable<[string, Buffer]>): Buffer {
  return gzipSync(Buffer.concat(tarBlocks(entries)), { level: 9 });
}

/** The ustar tar's blocks of tarOf, not yet gzipped. */
function tarBlocks(entries: Iterable<[string, Buffer]>): Buffer[] {
  const blocks: Buffer[] = [];
  for (const [path, data] of entries) {
    const header = Buffer.alloc(512);
    let [prefix, name] = ['', path];
    if (Buffer.byteLength(path) > 100) {
      const cut = path.lastIndexOf('/');
      [prefix, name] = [path.slice(0, cut), path.slice(cut + 1)];
      if (cut < 0 || Buffer.byteLength(prefix) > 155 || Buffer.byteLength(name) > 100) throw new Error(`${path}: the path is too long to pack.`);
    }
    field(header, 0, 100, name);
    field(header, 100, 8, 0o644);
    field(header, 108, 8, 0);
    field(header, 116, 8, 0);
    field(header, 124, 12, data.length);
    field(header, 136, 12, 0);
    header.fill(' ', 148, 156);
    header.write('0', 156);
    header.write('ustar\u000000', 257, 8, 'latin1');
    field(header, 345, 155, prefix);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, '0')}\u0000 `, 148, 8, 'latin1');
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return blocks;
}

/** How much of the tar is gzipped between two looks at the signal and the progress. */
const GZIP_STEP = 4 * 1024 * 1024;

/**
 * `blocks` gzipped as tarOf gzips them, the same bytes, but a piece at a time on zlib's own thread: a film file of
 * hundreds of megabytes takes seconds, which gzipSync would hold the main process for.
 */
async function gzipped(blocks: Buffer[], signal: AbortSignal | undefined, onShare: (share: number) => void): Promise<Buffer> {
  const gzip = createGzip({ level: 9 });
  const out: Buffer[] = [];
  gzip.on('data', (chunk: Buffer) => out.push(chunk));
  const ended = once(gzip, 'end');
  const total = blocks.reduce((sum, block) => sum + block.length, 0);
  let fed = 0;
  try {
    for (const block of blocks)
      for (let at = 0; at < block.length; at += GZIP_STEP) {
        signal?.throwIfAborted();
        const piece = block.subarray(at, at + GZIP_STEP);
        if (!gzip.write(piece)) await once(gzip, 'drain', { signal });
        fed += piece.length;
        onShare(fed / total);
      }
    gzip.end();
    await ended;
  } catch (error) {
    gzip.destroy();
    throw error;
  }
  return Buffer.concat(out);
}

/** The playbook a film names in a film file: the project's .oms/playbook.json without its folder, this computer's. */
export const CARRIED_ORIGIN = `${STATE_DIR}/playbook.json`;
/** The playbook a film file carries, as a .omp (ADR 0056). */
export const CARRIED_PLAYBOOK = `${STATE_DIR}/playbook.omp`;

/**
 * A film file's .oms/playbook.json as it may be written into a project: its from, id, name and version, checked, with
 * nothing else; null where it names no playbook the Studio could find.
 */
export function carriedOrigin(data: Buffer): { from: 'builtin' | 'catalog' | 'mine'; id: string; name?: string; version: number } | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if ((raw.from !== 'builtin' && raw.from !== 'catalog' && raw.from !== 'mine') || typeof raw.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw.id) || raw.id.length > 100) return null;
  const name = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  const version = Number.isInteger(raw.version) && (raw.version as number) > 0 ? (raw.version as number) : 1;
  return { from: raw.from, id: raw.id, ...(name ? { name } : {}), version };
}

/** How far packProject is: reading the project's files, then gzipping them, each step's share 0 to 1. */
export interface PackProgress {
  step: 'collect' | 'compress';
  share: number;
  files: { done: number; of: number; bytes: number; ofBytes: number };
}

/**
 * The project in `dir` as an .oms file's bytes, how many files it holds, and the dot-folders left out (packedFiles).
 * A film made from a playbook names it in `.oms/playbook.json`, without this computer's folder, and `playbook`, the
 * playbook's .omp, goes in beside it.
 */
export async function packProject(
  dir: string,
  playbook?: Buffer,
  { onProgress, signal }: { onProgress?: (progress: PackProgress) => void; signal?: AbortSignal } = {},
): Promise<{ bytes: Buffer; files: number; leftOut: LeftOut[] }> {
  const leftOut: LeftOut[] = [];
  const paths = await packedFiles(dir, '', leftOut);
  if (!paths.includes('film.tsx')) throw new Error(`${dir} holds no film.tsx: name the project folder.`);
  const carried: [string, Buffer][] = [];
  // The film's playbook goes by what another computer would accept of it; one it would refuse is left out, unless carried.
  const origin = await projectPlaybook(dir);
  const named = origin ? carriedOrigin(Buffer.from(JSON.stringify({ from: origin.from, id: origin.id, name: origin.name, version: origin.version }))) : null;
  if (named) carried.push([CARRIED_ORIGIN, Buffer.from(`${JSON.stringify(named, null, 2)}\n`)]);
  if (playbook) {
    if (!named) throw new Error(origin ? 'This film names its playbook in a way another computer would not read, so the playbook cannot go with it.' : 'This film was made from no playbook, so it has none to carry.');
    carried.push([CARRIED_PLAYBOOK, playbook]);
  }
  const files = paths.length + carried.length;
  if (files > FILM_FILE.files) throw new Error(`The project holds ${files} files, more than ${FILM_FILE.files}.`);
  const entries: [string, Buffer][] = [];
  // The files' sizes first, for the share read; what is read is counted again, as a file may have grown since.
  const of = (await Promise.all(paths.map(async (path) => (await stat(join(dir, path))).size))).reduce((sum, bytes) => sum + bytes, 0);
  const read = { done: 0, of: paths.length, bytes: 0, ofBytes: of };
  let total = carried.reduce((sum, [, data]) => sum + data.length, 0);
  onProgress?.({ step: 'collect', share: 0, files: { ...read } });
  for (const path of paths) {
    signal?.throwIfAborted();
    const data = await readFile(join(dir, path));
    total += data.length;
    if (total > FILM_FILE.most) throw new Error(`The project holds more than ${size(FILM_FILE.most)}: leave its large media out of the folder.`);
    entries.push([path, data]);
    read.done++;
    read.bytes += data.length;
    onProgress?.({ step: 'collect', share: of ? Math.min(1, read.bytes / of) : read.done / read.of, files: { ...read } });
  }
  entries.push(...carried);
  const tarBytes = entries.reduce((sum, [, data]) => sum + 512 + Math.ceil(data.length / 512) * 512, 1024);
  if (tarBytes > unpackLimit(FILM_FILE)) throw new Error(`The film file unpacks to more than ${size(FILM_FILE.most)}.`);
  const bytes = await gzipped(tarBlocks(entries), signal, (share) => onProgress?.({ step: 'compress', share, files: { ...read } }));
  if (bytes.length > FILM_FILE.most) throw new Error(`The film file is larger than ${size(FILM_FILE.most)}.`);
  return { bytes, files, leftOut };
}

/** A path an .oms file may hold: relative, in plain parts, nowhere the Studio keeps its state but the files its kind carries there. */
const safePath = (path: string, kind: PackedKind): boolean =>
  !/[\\:\0-\x1f]/.test(path) && path.split('/').every((part) => part && part !== '.' && part !== '..') && (path.split('/')[0] !== STATE_DIR || !!kind.state?.includes(path));

/** What a packed file of one kind may hold: its name in a message, its extension, its bounds and the files it must hold. */
export interface PackedKind {
  name: string;
  extension: string;
  /** What its paths are inside, in a message: "project". */
  inside: string;
  most: number;
  files: number;
  requires: string[];
  /** The files of the Studio's state it may carry (ADR 0056). */
  state?: string[];
}

/** A film file (ADR 0019). */
export const FILM_FILE: PackedKind = { name: 'film file', extension: OMS_EXTENSION, inside: 'project', most: MOST_BYTES, files: MOST_FILES, requires: ['film.tsx'], state: [CARRIED_ORIGIN, CARRIED_PLAYBOOK] };

const unpackLimit = (kind: PackedKind) => kind.most + 1024 * 1024;
const size = (bytes: number) => (bytes >= 1024 ** 3 ? `${bytes / 1024 ** 3} GB` : `${bytes / 1024 ** 2} MB`);

/** The files a packed file holds, by path, checked against its kind's bounds: its bytes are anyone's. */
export async function unpackedFiles(bytes: Buffer, kind: PackedKind = FILM_FILE): Promise<Map<string, Buffer>> {
  let tar: Buffer;
  try {
    tar = gunzipSync(bytes, { maxOutputLength: unpackLimit(kind) });
  } catch (error) {
    throw new Error((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? `The ${kind.name} unpacks to more than ${size(kind.most)}.` : `This is not a ${kind.name} (${kind.extension}).`);
  }
  const { untar } = await import('@motionhub/cli/hub');
  const files = new Map<string, Buffer>();
  try {
    // A tar made by hand from inside the folder names its files ./film.tsx.
    for (const [path, data] of untar(tar)) files.set(path.replace(/^(\.\/)+/, ''), data);
  } catch (error) {
    throw new Error(`This ${kind.name} is damaged: ${(error as Error).message}.`);
  }
  if (files.size > kind.files) throw new Error(`The ${kind.name} holds more than ${kind.files} files.`);
  for (const path of files.keys()) if (!safePath(path, kind)) throw new Error(`The ${kind.name} holds a file outside its ${kind.inside}: ${path}`);
  for (const required of kind.requires) if (!files.has(required)) throw new Error(`The ${kind.name} holds no ${required}.`);
  return files;
}

/**
 * Takes the .oms file at `file` into a new folder in `workspace`, named after the file, and returns the project. A file
 * refused, or one that fails part way, leaves no folder behind.
 */
export async function importProject(file: string, workspace: string): Promise<Project> {
  if (!file.toLowerCase().endsWith(OMS_EXTENSION)) throw new Error('Choose a film file (.oms).');
  if ((await lstat(file)).size > MOST_BYTES) throw new Error(`The film file is larger than ${MOST_BYTES / 1024 ** 3} GB.`);
  const files = await unpackedFiles(await readFile(file));
  // The playbook it names keeps only what is checked; one it names unreadably is not named (and what it carries goes too).
  const named = files.has(CARRIED_ORIGIN) ? carriedOrigin(files.get(CARRIED_ORIGIN)!) : null;
  files.delete(CARRIED_ORIGIN);
  if (named) files.set(CARRIED_ORIGIN, Buffer.from(`${JSON.stringify(named, null, 2)}\n`));
  else files.delete(CARRIED_PLAYBOOK);
  const project = await createInWorkspace(workspace, basename(file).slice(0, -OMS_EXTENSION.length));
  try {
    for (const [path, data] of files) {
      await mkdir(dirname(join(project.path, path)), { recursive: true });
      await writeFile(join(project.path, path), data);
    }
    // The packed .gitignore may be the person's own, without the Studio's state in it.
    await ignore(project.path, [`${STATE_DIR}/`]);
  } catch (error) {
    // The folder was made empty a moment ago: what is in it came from the file.
    await rm(project.path, { recursive: true, force: true });
    throw error;
  }
  return projectAt(project.path);
}

/**
 * The project the person picked to import: a film file taken into the workspace, or a project folder (or the film.tsx
 * in one, as a dialog that picks only files gives it) opened where it is.
 */
export async function takeProject(picked: string, workspace: string): Promise<Project> {
  // A folder first: a project's own state folder is named .oms too, and is never a project of its own.
  if ((await stat(picked)).isDirectory()) {
    if (basename(picked).toLowerCase() === STATE_DIR) throw new Error(`${STATE_DIR}/ is the Studio's own state inside a project: open the project's folder instead.`);
    return openProject(picked);
  }
  if (picked.toLowerCase().endsWith(OMS_EXTENSION)) return importProject(picked, workspace);
  if (basename(picked) === 'film.tsx') return openProject(dirname(picked));
  throw new Error("Choose a project folder (or the film.tsx in it), or a film file (.oms).");
}

/**
 * The film files among a launch's arguments, as Windows and Linux pass a double-clicked one: `argv` is the program's
 * (or a second launch's), and a relative path is taken from `cwd`, where that launch started. Switches are not files.
 */
export function filmFilesIn(argv: readonly string[], cwd: string): string[] {
  return argv.filter((arg) => !arg.startsWith('-') && arg.toLowerCase().endsWith(OMS_EXTENSION)).map((arg) => resolve(cwd, arg));
}

/**
 * Takes film files the system hands the Studio one after another, holding those that arrive before it can open them
 * (a cold start's, which come before its window) until `start`. `open` reports its own failures; one that still
 * rejects goes to `failed` and the next file is opened all the same.
 */
export function filmFileQueue(open: (file: string) => Promise<void>, failed: (error: unknown) => void): { add(files: readonly string[]): void; start(): void } {
  let held: string[] | null = [];
  let last = Promise.resolve();
  const take = (file: string) => { last = last.then(() => open(file)).catch(failed); };
  return {
    add(files) { if (held) held.push(...files); else files.forEach(take); },
    start() { const waiting = held ?? []; held = null; waiting.forEach(take); },
  };
}
