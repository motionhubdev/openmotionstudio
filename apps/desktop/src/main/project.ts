// Projects on disk: a project is a folder, and the folder is the truth. The Studio
// writes only `.oms/` inside it (its own state, ignored by git) and the
// project library in the app's userData. See docs/tech/architecture.md
// ("Components").

import { cp, lstat, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { LibraryProject, Project, ProjectOrigin } from '../shared/api';
import { FILM_MD, hasFilm } from './film/film';

export const STATE_DIR = '.oms';
const PROVISIONAL_TITLE = 'provisional-title.json';
/** The agents' working files, in STATE_DIR: the one folder of the Studio's state an agent may write. */
export const SCRATCH_DIR = 'scratch';
/** Whether `inside`, a path relative to the project, is a file under STATE_DIR/SCRATCH_DIR (exactly so spelled). */
export function inScratch(inside: string): boolean {
  const parts = inside.split(/[\\/]/);
  return parts[0] === STATE_DIR && parts[1] === SCRATCH_DIR && parts.length > 2 && !parts.includes('..');
}
/**
 * Every name the Studio writes in STATE_DIR, made or not yet: what Claude Code's sandbox denies beside scratch, since it
 * cannot deny `.oms/` and open scratch again. A new file or folder of the Studio's state is named here.
 */
export const STATE_ENTRIES = [
  'agent.json', 'build', 'claude-skill.md', 'cover.jpg', 'history', 'jobs', 'media-report.json', 'native-session.json',
  'originals', 'peaks', 'pictures', 'reels', 'references', 'references.json', 'playbook.json', 'repos', 'thumbs', 'usage.jsonl',
  'verified.json', 'verify', PROVISIONAL_TITLE,
];

/** Files a new folder may already hold and still count as empty. */
const IGNORABLE = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

export function projectAt(path: string): Project {
  const absolute = resolve(path);
  const home = homedir();
  const display = absolute === home || absolute.startsWith(home + sep) ? `~${absolute.slice(home.length)}` : absolute;
  return { name: basename(absolute), path: absolute, display, film: hasFilm(absolute) };
}

/** Opens an existing folder as a project. Nothing is written to it. */
export async function openProject(path: string): Promise<Project> {
  if (!(await isDirectory(path))) throw new Error(`Not a folder: ${path}`);
  return projectAt(path);
}

/** Refuses a folder that holds anything but what an OS leaves in one; a folder that does not exist yet is empty. */
export async function requireEmpty(path: string): Promise<void> {
  if (!(await isDirectory(path))) return;
  const entries = (await readdir(path)).filter((entry) => !IGNORABLE.has(entry));
  if (entries.length > 0) throw new Error(`The folder is not empty: ${path}`);
}

/**
 * Makes a new project in a folder that does not exist yet or is empty: creates the
 * folder, the Studio's state directory, and a .gitignore that leaves that directory out.
 */
export async function createProject(path: string): Promise<Project> {
  await requireEmpty(path);
  await mkdir(join(path, STATE_DIR), { recursive: true });
  await ignore(path, [`${STATE_DIR}/`]);
  return projectAt(path);
}

/** Names Windows reserves for devices, which no folder may take. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** A link accompanied only by an instruction to open or download it is better identified by its source. */
function linkInstruction(line: string): boolean {
  return /^(?:请|帮我|用浏览器|打开|下载|分析|拆解|这个|这条|视频|链接|[，,。\s])+$/.test(line)
    || /^(?:please )?(?:open|download|analy[sz]e)(?: (?:this|the))?(?: (?:link|video))?[.!]?$/i.test(line);
}

/** A short working title, never a folder name. Skip commands and links, especially query strings. */
function briefTitle(brief: string): string {
  let source = '';
  const plain = brief.replace(/(?:https?:\/\/|www\.)\S+/gi, link => {
    const url = URL.parse(/^www\./i.test(link) ? `https://${link}` : link);
    if (url && !source) {
      const host = url.hostname.replace(/^(?:www|mobile)\./, '');
      const handle = /^(?:x|twitter)\.com$/.test(host) && /^\/([a-z0-9_]{1,15})\/status\/\d+/i.exec(url.pathname);
      if (handle) source = handle[1]!;
      else if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) && !/\.(?:local|internal|localhost)$/.test(host)) source = host.slice(0, 40);
    }
    return '';
  });
  const clean = plain.split(/\r?\n/)
    .map(line => line.trim().replace(/^(?:\/[\w-]+(?:\s+|$))+/, '')
      .replace(/^(?:请)?(?:帮我|给我)?(?:制作|做|创建|生成)(?:一个|一段|一部|一支)?(?:关于)?\s*/, '')
      .replace(/^(?:please\s+)?(?:make|create|generate)\s+(?:me\s+)?(?:an?\s+)?/i, '')
      .replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim())
    .find(line => /[\p{L}\p{N}]/u.test(line) && !(source && linkInstruction(line)));
  if (!clean) return source;
  const chars = [...clean];
  let name = chars.slice(0, 40).join('');
  if (chars.length > 40) {
    const space = name.lastIndexOf(' ');
    if (space >= 20) name = name.slice(0, space);
  }
  return name.replace(/[\s.,;:!?，。、；：！？]+$/u, '');
}

/** Use the local calendar day, not UTC. Normalization is for the folder only, not the displayed playbook name. */
function dailyPrefix(playbook: string): string {
  const words = playbook.normalize('NFC').match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
  const prefix = [...words.join('-')].slice(0, 40).join('').replace(/-$/, '') || 'OMS';
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('');
  return `${prefix}-${date}-`;
}

/**
 * A project's folder name as the person typed it, trimmed, or an error: one folder name that every system can hold, so
 * no separator, no character Windows refuses, no device name, and no dot or space at its end.
 */
export function folderName(name: unknown): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[/\\:*?"<>|\x00-\x1f]/.test(trimmed) || /[. ]$/.test(trimmed) || RESERVED.test(trimmed))
    throw new Error('A project name must be a single folder name.');
  return trimmed;
}

/** The most characters a film's title holds. */
export const TITLE_MOST = 80;
/** How much of film.md the Studio reads for its title: the title is its first line. */
const TITLE_READ = 16 * 1024;
/** A title line: `# ` and its text, any closing #s of an ATX heading aside. */
const TITLE_LINE = /^#[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

/**
 * The film's title in film.md's text (docs/prd/film-titles.md): its first line that is not blank, when that line is a
 * `# ` heading; its text trimmed and cut to TITLE_MOST characters. None when the file opens otherwise.
 */
export function titleIn(text: string): string | undefined {
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const title = TITLE_LINE.exec(line)?.[1]?.replace(/[\x00-\x1f\x7f]/g, '').trim();
    return title ? [...title].slice(0, TITLE_MOST).join('').trim() : undefined;
  }
  return undefined;
}

/**
 * film.md's text with its title made `title`, the rest kept as it was: the first line replaced where it is the title's,
 * else a `# ` line put on top; with none, the title's line taken out with the blank line after it.
 */
export function withTitle(text: string, title: string | undefined): string {
  const bom = text.startsWith('﻿') ? '﻿' : '';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.slice(bom.length).split(/\r?\n/);
  const first = lines.findIndex((line) => line.trim() !== '');
  const titled = first >= 0 && TITLE_LINE.test(lines[first]!);
  if (title === undefined) {
    if (!titled) return text;
    lines.splice(first, first + 1 < lines.length && !lines[first + 1]!.trim() && first + 2 < lines.length ? 2 : 1);
  } else if (titled) lines[first] = `# ${title}`;
  else if (first < 0) return `${bom}# ${title}${eol}`;
  else lines.unshift(`# ${title}`, '');
  return bom + lines.join(eol);
}

/**
 * A title as the person typed it, trimmed, or an error: one line of at most TITLE_MOST characters. An empty one is none,
 * which leaves the film untitled.
 */
export function checkTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') throw new Error('A title is text.');
  const title = value.trim();
  if (!title) return undefined;
  if (/[\x00-\x1f\x7f]/.test(title)) throw new Error('A title is one line.');
  if ([...title].length > TITLE_MOST) throw new Error(`A title is at most ${TITLE_MOST} characters.`);
  return title;
}

/**
 * The titles an agent proposed (`propose_title`), checked as the person's are, without repeats or the film's title as
 * it is (`current`), or an error that says what to send instead.
 */
export function proposedTitles(raw: unknown, current: string | undefined): string[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 3) throw new Error('Propose one to three titles, as a list.');
  const titles: string[] = [];
  for (const one of raw) {
    const title = checkTitle(one);
    if (title === undefined) throw new Error('A proposed title is empty.');
    if (!titles.includes(title)) titles.push(title);
  }
  const fresh = titles.filter((title) => title !== current);
  if (!fresh.length) throw new Error(`The film is titled "${current}" already.`);
  return fresh;
}

/** The title of the film in `dir`, from its film.md; none without one, or when film.md is not a plain file. */
export async function readTitle(dir: string): Promise<string | undefined> {
  const file = join(dir, FILM_MD);
  try {
    if (!(await lstat(file)).isFile()) return undefined;
    const handle = await open(file, 'r');
    try {
      const { bytesRead, buffer } = await handle.read(Buffer.alloc(TITLE_READ), 0, TITLE_READ, 0);
      return titleIn(buffer.subarray(0, bytesRead).toString('utf8'));
    } finally {
      await handle.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Empty means a new film without a topic. Older projects have no such file. */
export async function saveProvisionalTitle(dir: string, title: string): Promise<void> {
  const text = checkTitle(title) ?? '';
  const state = join(dir, STATE_DIR);
  await mkdir(state, { recursive: true });
  if (!(await lstat(state)).isDirectory()) throw new Error('The project state must be a plain directory.');
  const temporary = join(state, `${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(text), { flag: 'wx' });
    await rename(temporary, join(state, PROVISIONAL_TITLE));
  } finally {
    await rm(temporary, { force: true });
  }
}

/** A real title in film.md always takes precedence over a working title. */
export async function titled(project: Project): Promise<Project> {
  const { title: _, provisionalTitle: _working, ...rest } = project;
  const title = await readTitle(project.path).catch(() => undefined);
  if (title) return { ...rest, title };
  const state = join(project.path, STATE_DIR);
  const file = join(state, PROVISIONAL_TITLE);
  try {
    if (!(await lstat(state)).isDirectory()) return rest;
    const info = await lstat(file);
    if (!info.isFile() || info.size > TITLE_READ) return rest;
    return { ...rest, provisionalTitle: checkTitle(JSON.parse(await readFile(file, 'utf8'))) ?? '' };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`Ignoring an unreadable provisional title: ${file}`);
    return rest;
  }
}

/** A file name for what is made of the project (its export, its film file): its title as a file name can hold it, else its folder's name. */
export function fileNameOf(project: Project): string {
  const name = project.title?.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return name && !RESERVED.test(name) ? name : project.name;
}

/**
 * Explicit imports and copies keep their names, numbered on collision. For a new film start after today's largest
 * suffix for this prefix. mkdir reserves the actual number even when two windows saw the same directory listing.
 */
export async function createInWorkspace(workspace: string, given: string | { brief?: string; playbook?: string } = {}): Promise<Project> {
  const explicit = typeof given === 'string';
  const name = explicit ? folderName(given) : dailyPrefix(given.playbook ?? '');
  await mkdir(workspace, { recursive: true });
  let number = 1;
  if (!explicit) {
    for (const entry of await readdir(workspace)) {
      const normalized = entry.normalize('NFC');
      if (!normalized.startsWith(name)) continue;
      const suffix = normalized.slice(name.length);
      if (/^\d{2,12}$/.test(suffix)) number = Math.max(number, Number(suffix) + 1);
    }
  }
  for (;; number++) {
    const leaf = explicit ? (number === 1 ? name : `${name} ${number}`) : name + String(number).padStart(2, '0');
    const dir = join(workspace, leaf);
    try {
      await mkdir(dir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    const project = await createProject(dir);
    if (explicit) return project;
    const provisionalTitle = given.playbook === undefined ? briefTitle(given.brief ?? '')
      : [...given.playbook.replace(/[\x00-\x1f\x7f]/g, ' ').trim()].slice(0, TITLE_MOST).join('').trim();
    await saveProvisionalTitle(dir, provisionalTitle);
    return { ...project, provisionalTitle };
  }
}

/**
 * Renames a project's folder in place, refusing a name another folder or file there already has. Windows can hold a
 * folder for a moment after the processes in it end, so a refused rename is tried again for a short while.
 */
export async function renameProject(path: string, name: unknown): Promise<Project> {
  const from = resolve(path);
  const to = join(dirname(from), folderName(name));
  if (to === from) return projectAt(from);
  // A rename that only changes letters' case is the same folder on Windows and macOS.
  const sameFolder = to.toLowerCase() === from.toLowerCase();
  if (!sameFolder && (await stat(to).then(() => true, () => false))) throw new Error(`There is already a folder named ${basename(to)} beside this project.`);
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      return projectAt(to);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 15 || (code !== 'EBUSY' && code !== 'EPERM' && code !== 'EACCES')) throw error;
      await new Promise((done) => setTimeout(done, 200));
    }
  }
}

/**
 * Copies a project beside it as a new one, `<name> copy` (numbered when that is taken): every file of the person's,
 * none of the Studio's own state, so the copy starts with its own conversation, history and build.
 */
export async function duplicateProject(path: string): Promise<Project> {
  const from = resolve(path);
  const copy = await createInWorkspace(dirname(from), `${basename(from)} copy`);
  const state = join(from, STATE_DIR);
  await cp(from, copy.path, { recursive: true, force: true, filter: (source) => source !== state && !source.startsWith(state + sep) });
  // The copied .gitignore may be the person's own, without the Studio's state in it.
  await ignore(copy.path, [`${STATE_DIR}/`]);
  return projectAt(copy.path);
}

/** Adds each entry (a folder, `name/`) to the folder's .gitignore unless a line already ignores it. */
export async function ignore(path: string, entries: string[]): Promise<void> {
  const file = join(path, '.gitignore');
  let text = '';
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const lines = new Set(text.split(/\r?\n/).map((line) => line.trim().replace(/^\/|\/$/g, '')));
  const missing = entries.filter((entry) => !lines.has(entry.replace(/^\/|\/$/g, '')));
  if (!missing.length) return;
  const separator = text === '' || text.endsWith('\n') ? '' : '\n';
  await writeFile(file, `${text}${separator}${missing.join('\n')}\n`);
}

/** One line of the project library as stored: where the folder is and when the Studio last opened it. */
interface LibraryEntry {
  path: string;
  lastOpened: number;
}

/** The folders of a project that hold no code of the film's own: what it takes, what it makes, and the Studio's state. */
const NOT_SOURCE = new Set(['motions', 'media', 'node_modules', 'out', 'dist', 'voice']);
const SOURCE = /\.(tsx?|jsx?|css)$/;

/**
 * The film's own code, all of it as one text, to tell whether it names a motion or a file: film.tsx and the code beside
 * it, but nothing in the motions it takes, its media or a dot folder. At most 400 files and 4 MB are read.
 */
export async function projectSource(dir: string): Promise<string> {
  const parts: string[] = [];
  let files = 0;
  let bytes = 0;
  const walk = async (folder: string, top: boolean): Promise<void> => {
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      if (files >= 400 || bytes >= 4_000_000) return;
      if (entry.name.startsWith('.') || entry.isSymbolicLink() || (top && NOT_SOURCE.has(entry.name))) continue;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) await walk(path, false);
      else if (entry.isFile() && SOURCE.test(entry.name)) {
        const text = await readFile(path, 'utf8');
        files++;
        bytes += text.length;
        parts.push(text);
      }
    }
  };
  await walk(dir, true);
  return parts.join('\n');
}

/** A project's cover: a still of its film, kept with the project in the Studio's own state (film/capture.ts). */
export const COVER = 'cover.jpg';

/** The library as stored, most recently opened first. A missing or unreadable file is an empty library. */
async function readLibrary(file: string): Promise<LibraryEntry[]> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error('not a list');
    return parsed.filter(
      (item): item is LibraryEntry => !!item && typeof item.path === 'string' && typeof item.lastOpened === 'number',
    );
  } catch {
    // A corrupt library is not worth stopping the app for: it is rebuilt by the next open.
    console.warn(`Ignoring an unreadable project library: ${file}`);
    return [];
  }
}

/** Serializes every change to one library file, so windows opening projects at once lose none. */
const libraryWrites = new Map<string, Promise<void>>();

async function changeLibrary(file: string, change: (entries: LibraryEntry[]) => LibraryEntry[]): Promise<void> {
  const next = (libraryWrites.get(file) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, `${JSON.stringify(change(await readLibrary(file)), null, 2)}\n`);
        await rename(temporary, file);
      } finally {
        await rm(temporary, { force: true });
      }
    });
  libraryWrites.set(file, next);
  try {
    await next;
  } finally {
    if (libraryWrites.get(file) === next) libraryWrites.delete(file);
  }
}

/** Whether a path is in the library: the only paths the renderer may name itself. */
export async function inLibrary(file: string, path: string): Promise<boolean> {
  return (await readLibrary(file)).some((entry) => entry.path === resolve(path));
}

/** Puts a project at the top of the library, once, opened now. */
export function rememberProject(file: string, project: Project): Promise<void> {
  return changeLibrary(file, (entries) => [
    { path: project.path, lastOpened: Date.now() },
    ...entries.filter((entry) => entry.path !== project.path),
  ]);
}

/** Takes a project off the library. Its folder is never touched. */
export function forgetProject(file: string, path: string): Promise<void> {
  return changeLibrary(file, (entries) => entries.filter((entry) => entry.path !== resolve(path)));
}

/**
 * Every project the person has opened, most recent first: a folder that is gone is kept, marked missing, so it can
 * be located again; a cover, and the playbook it was made from, are read from the project's own state.
 */
/** Where a project made from a playbook says which (playbooks.ts, ADR 0047). */
export const originFile = (dir: string): string => join(dir, STATE_DIR, 'playbook.json');

/** The playbook a project was made from; null for a project made from none. */
export async function projectPlaybook(dir: string): Promise<ProjectOrigin | null> {
  try {
    const raw = JSON.parse(await readFile(originFile(dir), 'utf8')) as Record<string, unknown>;
    const version = Number(raw.version) || 1;
    if ((raw.from !== 'builtin' && raw.from !== 'catalog' && raw.from !== 'mine') || typeof raw.id !== 'string') return null;
    return {
      from: raw.from,
      id: raw.id,
      ...(typeof raw.name === 'string' && raw.name.trim() ? { name: raw.name } : {}),
      version,
      ...(typeof raw.folder === 'string' ? { folder: raw.folder } : {}),
    };
  } catch {
    return null;
  }
}

export async function projectLibrary(file: string): Promise<LibraryProject[]> {
  return Promise.all(
    (await readLibrary(file)).map(async ({ path, lastOpened }) => {
      const project = projectAt(path);
      if (!(await isDirectory(path))) return { ...project, film: false, lastOpened, modified: 0, missing: true };
      const modified = project.film ? ((await stat(join(path, 'film.tsx')).catch(() => null))?.mtimeMs ?? 0) : 0;
      const cover = await readFile(join(path, STATE_DIR, COVER)).then(
        (bytes) => `data:image/jpeg;base64,${bytes.toString('base64')}`,
        () => undefined,
      );
      const origin = await projectPlaybook(path);
      return { ...await titled(project), lastOpened, modified, missing: false, cover, ...(origin ? { origin } : {}) };
    }),
  );
}
