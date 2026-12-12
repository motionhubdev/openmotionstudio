// Playbooks (ADR 0047, 0050, 0052, 0053): a film's starting point, with its method, rules and lessons.
// A playbook is a folder: playbook.json (its id, names, version, origin, needs and history), PLAYBOOK.md (playbook-md.ts:
// its chapters, which every agent in a film made from it reads from here, and the lessons its films left), the playbook
// as it was before its last change of version (PLAYBOOK.previous.md) and, for a copy of a built-in or catalog playbook,
// its maker's text of the version it has (PLAYBOOK.maker.md), cover.jpg and files/ (the project files a film starts
// from). Built-in playbooks ship in resources/playbooks/, read-only; My playbooks are in ~/.oms/playbooks/, the only
// place a playbook is written. A project made from one records it in .oms/playbook.json and keeps no copy of its
// PLAYBOOK.md. Carrying a film back (with the person's approval) writes the files named. A built-in playbook is copied
// into My playbooks when a film starts from it.

import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, normalize, posix, relative, resolve, sep } from 'node:path';
import { FILM, FILM_MD } from './film/film';
import { NOTE_MAX_BYTES } from './history';
import { PLAYBOOK_MD, changedChapters, decideLesson, playbookMdIn, playbookMdPage, makerUpdated, withoutLessons, writeChapter, writePlaybookMd } from './playbook-md';
import { mediaImports, missingMedia } from './film/series';
import { type PackedKind, packedFiles, tarOf, unpackedFiles } from './oms-file';
import { COVER, STATE_DIR, createInWorkspace, originFile, projectAt, projectPlaybook, requireEmpty } from './project';
import type { LessonDecision, LibraryProject, Project, ProjectOrigin, Playbook, PlaybookFrom, PlaybookNeed, PlaybookOrigin, PlaybookSource, PlaybookStatus, PlaybookTexts } from '../shared/api';

export { PLAYBOOK_MD, projectPlaybook };
/** A media file larger than this is an episode's own footage, not the playbook's: a playbook leaves it out. */
export const PLAYBOOK_FILE_LIMIT = 20 * 1024 * 1024;
/** What a project holds that is never a playbook's: the Studio's state, renders, voices, builds and dependencies. */
const NOT_PLAYBOOK = new Set(['node_modules', 'voice', 'build', 'out', 'dist', 'film.md']);
const RENDER = /\.(mp4|srt|png|mov|webm)$/i;
export const PLAYBOOK_JSON = 'playbook.json';

/** The built-in playbooks, in the order Home shows them; each a folder of resources/playbooks/. */
export const BUILTIN_IDS = ['kinetic', 'explainer', 'data', 'music', 'ranking', 'event'] as const;
let builtinRoot = join(__dirname, '..', '..', 'resources', 'playbooks');
/** Where the built-in playbooks are: the app's resources, or oms's own copy of them (apps/cli/worker.ts). */
export const builtinPlaybooksAt = (folder: string): void => void (builtinRoot = folder);
export const builtinFolder = (id: string): string => join(builtinRoot, id);

/** My playbooks: OMS_PLAYBOOKS_DIR, else ~/.oms/playbooks. */
export const playbookLibrary = (): string => process.env.OMS_PLAYBOOKS_DIR || join(homedir(), '.oms', 'playbooks');

const today = (): string => new Date().toISOString().slice(0, 10);

/** A playbook's folder name from its name: lower case, letters, digits and hyphens. */
export function playbookSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!slug) throw new Error('A playbook needs a name with a letter or a digit in it.');
  return slug;
}

/** A folder name from `name`, or `playbook` for a name with no letter or digit in it. */
const slugOr = (name: string): string => {
  try {
    return playbookSlug(name);
  } catch {
    return 'playbook';
  }
};

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined);

const NEED_KINDS: PlaybookNeed['kind'][] = ['voice', 'mcp', 'app'];
/** A provider's or an id's name: a short line of printable characters, an MCP server's own name with spaces included. */
const NEED_NAME = /^[^\p{C}\s][^\p{C}]{0,99}$/u;

/**
 * A playbook's `needs` as read from a playbook.json or the catalog: at most 20, each of a known kind, `provider` and
 * `id` short names (a name that is not one is dropped), `why` at most 300 characters; any other field (a key, an
 * account) is dropped, and an entry of no known kind is left out.
 */
export function playbookNeeds(raw: unknown): PlaybookNeed[] {
  if (!Array.isArray(raw)) return [];
  const needs: PlaybookNeed[] = [];
  for (const value of raw) {
    const need = value as Record<string, unknown> | null;
    if (!need || typeof need !== 'object' || !NEED_KINDS.includes(need.kind as never)) continue;
    const name = (field: unknown) => (typeof field === 'string' && NEED_NAME.test(field.trim()) ? field.trim() : undefined);
    const why = typeof need.why === 'string' ? need.why.trim().slice(0, 300) : '';
    needs.push({ kind: need.kind as PlaybookNeed['kind'], ...(name(need.provider) ? { provider: name(need.provider) } : {}), ...(name(need.id) ? { id: name(need.id) } : {}), why });
    if (needs.length === 20) break;
  }
  return needs;
}

/** A playbook.json as read: one with no origin is the person's own, as a folder moved by hand from 0046's library is. */
export function playbookFrom(raw: Record<string, unknown>, folder: string, place: Playbook['place']): Playbook {
  const version = Number(raw.version) || 1;
  const id = text(raw.id) ?? folder;
  const origin = raw.origin as Partial<PlaybookOrigin> | undefined;
  const from = origin?.from === 'builtin' || origin?.from === 'catalog' || origin?.from === 'mine' ? origin.from : place === 'builtin' ? 'builtin' : 'mine';
  return {
    place,
    folder,
    id,
    name: text(raw.name) ?? folder,
    ...(text(raw.name_zh) ? { name_zh: text(raw.name_zh) } : {}),
    summary: text(raw.summary) ?? text(raw.description) ?? '',
    ...(text(raw.summary_zh) ? { summary_zh: text(raw.summary_zh) } : {}),
    version,
    ...(text(raw.minStudio) ? { minStudio: text(raw.minStudio) } : {}),
    needs: playbookNeeds(raw.needs),
    ...(typeof raw.seconds === 'number' ? { seconds: raw.seconds } : {}),
    ...(raw.cover === COVER ? { cover: COVER } : {}),
    ...(raw.coverChosen === true ? { coverChosen: true as const } : {}),
    origin: { from, id: text(origin?.id) ?? id, version: Number(origin?.version) || version },
    updated: text(raw.updated) ?? '',
    history: Array.isArray(raw.history) ? (raw.history as Playbook['history']) : [],
    leave: Array.isArray(raw.leave) ? raw.leave.map(String) : [],
  };
}

export async function readPlaybook(folder: string, name: string, place: Playbook['place']): Promise<Playbook> {
  return playbookFrom(JSON.parse(await readFile(join(folder, PLAYBOOK_JSON), 'utf8')) as Record<string, unknown>, name, place);
}

export const writePlaybook = (folder: string, playbook: Playbook) => {
  const { place: _place, folder: _folder, ...kept } = playbook;
  return writeFile(join(folder, PLAYBOOK_JSON), `${JSON.stringify(kept, null, 2)}\n`);
};

/** Whether a playbook asks for a newer Studio than `studio` (both "major.minor.patch"). */
export function tooNew(minStudio: string | undefined, studio: string): boolean {
  if (!minStudio) return false;
  const parts = (version: string) => version.split(/[.-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
  const [want, have] = [parts(minStudio), parts(studio)];
  for (let i = 0; i < 3; i++) if (want[i] !== have[i]) return want[i]! > have[i]!;
  return false;
}

/** The built-in playbooks, in their order. */
export async function builtinPlaybooks(): Promise<Playbook[]> {
  return Promise.all(BUILTIN_IDS.map((id) => readPlaybook(builtinFolder(id), id, 'builtin')));
}

/** My playbooks, the latest updated first. A folder that is no playbook is left out. */
export async function listPlaybooks(library = playbookLibrary()): Promise<Playbook[]> {
  const entries = await readdir(library, { withFileTypes: true }).catch(() => []);
  const found: Playbook[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    try {
      found.push(await readPlaybook(join(library, entry.name), entry.name, 'mine'));
    } catch {
      // Not a playbook: no playbook.json, or one that does not read.
    }
  }
  return found.sort((a, b) => b.updated.localeCompare(a.updated) || a.name.localeCompare(b.name));
}

const FOLDER = /^[\p{L}\p{N}-]+$/u;

/** A source as the renderer names it, checked: a built-in id the Studio ships, or a folder name in My playbooks. */
export function playbookSource(value: unknown): PlaybookSource {
  const source = value as Partial<{ from: unknown; id: unknown; folder: unknown }> | null;
  if (source?.from === 'builtin' && BUILTIN_IDS.includes(source.id as never)) return { from: 'builtin', id: source.id as string };
  if (typeof source?.folder === 'string' && FOLDER.test(source.folder)) return { folder: source.folder };
  throw new Error('Choose one of the playbooks.');
}

/** Most characters a chapter may be written with from the playbook's page. */
const TEXT_MOST = 256 * 1024;

/** A playbook's PLAYBOOK.md: "" where it has none. */
const playbookMdOf = async (folder: string) => (await playbookMdIn(folder)) ?? '';
/** A playbook's PLAYBOOK.md as it was before its last change of version, which its page compares it with. */
export const PREVIOUS_MD = 'PLAYBOOK.previous.md';
/** A copy's maker's playbook of the version it has, against which a newer version's is merged (playbook-md.ts makerUpdated). */
export const MAKER_MD = 'PLAYBOOK.maker.md';
/** A file of a playbook's folder, or null where it has none. */
const textIn = (folder: string, name: string) =>
  readFile(join(folder, name), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
/** Writes `text` into a playbook's folder as `name`, whole, through a partial file. */
async function writeText(folder: string, name: string, text: string): Promise<void> {
  await writeFile(join(folder, `${name}.partial`), text);
  await rename(join(folder, `${name}.partial`), join(folder, name));
}

/** A playbook's PLAYBOOK.md, by chapter and lesson, and its files. */
export async function playbookTexts(source: PlaybookSource, library = playbookLibrary()): Promise<PlaybookTexts> {
  const { folder, playbook } = await playbookAt(source, library);
  const paths = await packedFiles(join(folder, 'files')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const files = await Promise.all(paths.sort().map(async (path) => ({ path, bytes: (await stat(join(folder, 'files', path))).size })));
  const previous = 'folder' in source ? await textIn(folder, PREVIOUS_MD) : null;
  return { ...playbookMdPage(await playbookMdOf(folder), previous), files };
}

/**
 * The newest of `films` (the newest first) that has every media file its code names: one an episode made from the
 * playbook and never filled with its own footage does not build either.
 */
export async function completeFilm(films: string[]): Promise<string | undefined> {
  for (const film of films) if (!(await missingMedia(film).catch(() => [{}])).length) return film;
  return undefined;
}

/**
 * Where a playbook's example plays from: its own files, unless they name media they do not keep or it leaves files to
 * each episode (`unmet`, what it lacks), and a film made from it with all its media is there (`films`, the newest
 * first), which plays in its place.
 */
export async function exampleSource(source: PlaybookSource, films: string[], library = playbookLibrary()): Promise<{ dir: string; film?: string; unmet: string[] }> {
  const { folder, playbook } = await playbookAt(source, library);
  const dir = join(folder, 'files');
  const unmet = [...new Set([...(await missingMedia(dir).catch(() => [])).map(({ path }) => path), ...playbook.leave])].sort();
  const film = unmet.length ? await completeFilm(films) : undefined;
  return film ? { dir: film, film, unmet } : { dir, unmet };
}

/** Writes `jpeg` as the cover of one of My playbooks, chosen by the person: an update from its maker keeps it. */
export async function writePlaybookCover(folder: string, jpeg: Buffer, library = playbookLibrary()): Promise<Playbook> {
  if (!FOLDER.test(folder)) throw new Error('Choose one of My playbooks.');
  const at = join(library, folder);
  const playbook = await readPlaybook(at, folder, 'mine');
  await writeFile(join(at, `${COVER}.partial`), jpeg);
  await rename(join(at, `${COVER}.partial`), join(at, COVER));
  const covered: Playbook = { ...playbook, cover: COVER, ...(playbook.origin.from === 'mine' ? {} : { coverChosen: true as const }) };
  await writePlaybook(at, covered);
  return covered;
}

/** The PLAYBOOK.md of one of My playbooks, changed by `change` and written. */
async function changePlaybookMd(source: PlaybookSource, library: string, change: (text: string) => string): Promise<PlaybookTexts> {
  if (!('folder' in source)) throw new Error("A built-in playbook is the Studio's: start a film from it, and your rules and lessons go to its copy in My playbooks.");
  const { folder } = await playbookAt(source, library);
  await writePlaybookMd(folder, change(await playbookMdOf(folder)));
  return playbookTexts(source, library);
}

/** Writes chapter `heading` of a playbook's PLAYBOOK.md. */
export async function writePlaybookChapter(source: PlaybookSource, heading: unknown, text: unknown, library = playbookLibrary()): Promise<PlaybookTexts> {
  if (typeof heading !== 'string' || !heading.trim()) throw new Error('Name the chapter to write.');
  if (typeof text !== 'string' || text.length > TEXT_MOST) throw new Error(`The text is longer than ${TEXT_MOST / 1024} KB.`);
  return changePlaybookMd(source, library, (playbookMd) => writeChapter(playbookMd, heading, text));
}

/** Promotes or dismisses lesson `heading` of a playbook's PLAYBOOK.md (playbook-md.ts decideLesson). */
export async function decidePlaybookLesson(source: PlaybookSource, heading: unknown, decision: unknown, library = playbookLibrary()): Promise<PlaybookTexts> {
  if (typeof heading !== 'string') throw new Error('Name the lesson.');
  const decided = decision as Partial<{ dismiss: unknown; rule: unknown; to: unknown }> | null;
  const valid: LessonDecision | null =
    decided?.dismiss === true ? { dismiss: true } : typeof decided?.rule === 'string' && typeof decided.to === 'string' && decided.rule.length <= 4096 ? { rule: decided.rule, to: decided.to } : null;
  if (!valid) throw new Error('Promote the lesson with its rule and chapter, or dismiss it.');
  return changePlaybookMd(source, library, (playbookMd) => decideLesson(playbookMd, heading, valid));
}

/** The playbook a source names, and its folder on disk. */
export async function playbookAt(source: PlaybookSource, library = playbookLibrary()): Promise<{ folder: string; playbook: Playbook }> {
  if ('from' in source) {
    if (!BUILTIN_IDS.includes(source.id as never)) throw new Error(`No built-in playbook is called "${source.id}".`);
    return { folder: builtinFolder(source.id), playbook: await readPlaybook(builtinFolder(source.id), source.id, 'builtin') };
  }
  const folder = join(library, source.folder);
  try {
    if (!FOLDER.test(source.folder)) throw new Error();
    return { folder, playbook: await readPlaybook(folder, source.folder, 'mine') };
  } catch {
    const known = [...(await listPlaybooks(library)).map((t) => t.folder), ...BUILTIN_IDS];
    throw new Error(`No playbook is called "${source.folder}": ${known.join(', ')}.`);
  }
}

/** A source from a name typed in a terminal: a folder in My playbooks first, else a built-in id. */
export async function namedSource(name: string, library = playbookLibrary()): Promise<PlaybookSource> {
  if (FOLDER.test(name) && (await stat(join(library, name, PLAYBOOK_JSON)).then(() => true, () => false))) return { folder: name };
  if (BUILTIN_IDS.includes(name as never)) return { from: 'builtin', id: name };
  return { folder: name };
}

/** A folder name in My playbooks that nothing has: `base`, else `base-2`, `base-3`… */
export async function freeFolder(library: string, base: string): Promise<string> {
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!(await lstat(join(library, name)).catch(() => null))) return name;
  }
}

/**
 * The project's files a playbook keeps, by their path in it: everything but the Studio's state, dot-folders, renders at
 * its root, voices, builds and dependencies, links, its PLAYBOOK.md (kept apart) and media over
 * PLAYBOOK_FILE_LIMIT, which `left` lists.
 */
async function playbookFiles(dir: string, leave: string[] = []): Promise<{ files: string[]; left: string[] }> {
  const kept = (at: string) => !leave.some((path) => at === path || at.startsWith(`${path}/`));
  const files: string[] = [];
  const left: string[] = [];
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      const at = relative(dir, path).split(sep).join(posix.sep);
      if (entry.name.startsWith('.') || NOT_PLAYBOOK.has(entry.name) || entry.isSymbolicLink()) continue;
      if (folder === dir && (RENDER.test(entry.name) || entry.name === PLAYBOOK_MD)) continue;
      if (!kept(at)) continue;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) ((await stat(path)).size > PLAYBOOK_FILE_LIMIT ? left : files).push(at);
    }
  };
  await walk(dir);
  return { files: files.sort(), left: left.sort() };
}

/** A project path to copy into or out of a playbook: relative, inside it, in no dot-folder. */
function projectPath(path: string): string {
  const clean = normalize(path).split(sep).join(posix.sep);
  if (!clean || posix.isAbsolute(clean) || /^[a-z]:/i.test(clean) || clean.split('/').some((part) => part === '..' || part.startsWith('.') || part === '')) {
    throw new Error(`"${path}" is not a file in the project: name one by its path in it, as parts/intro.tsx.`);
  }
  return clean;
}

/** A PLAYBOOK.md to start a playbook of the person's own with: its chapters, each saying what goes in it. */
const playbookMdScaffold = (name: string): string => `# ${name}

## Brief

<!-- Who every film is for, its length and frame, its tone, and what each must have. -->

## Inputs

<!-- What each film brings of its own (its data, footage, script or voice), and where in the project it goes. -->

## Structure

<!-- The scenes in order, and what each does. -->

## Craft

<!-- How it is made: timing, type, the reusable parts, and how to do what it does. -->

## Checklist

<!-- What every film is checked for before it is exported. -->
`;

const projectName = (dir: string): string => normalize(dir).split(sep).filter(Boolean).pop() ?? dir;
const exists = (path: string) => stat(path).then(() => true, () => false);

async function markOrigin(dir: string, origin: ProjectOrigin): Promise<void> {
  await mkdir(join(dir, STATE_DIR), { recursive: true });
  await writeFile(originFile(dir), `${JSON.stringify(origin, null, 2)}\n`);
}

/**
 * Saves a project as a new playbook of the person's own named `name`: its files (playbookFiles) and its playbook (or a
 * scaffold for one), at version 1. The project then counts as made from it.
 */
export async function savePlaybook(
  dir: string,
  name: string,
  summary = '',
  library = playbookLibrary(),
  leaving: string[] = [],
): Promise<{ playbook: Playbook; left: string[]; unmet: string[] }> {
  const slug = playbookSlug(name);
  if (await lstat(join(library, slug)).catch(() => null)) throw new Error(`A playbook called "${slug}" is there already: update it, or choose another name.`);
  // An episode's own footage, named by its folders: left out now and at every update.
  const leave = [...new Set(leaving.map((path) => projectPath(path.replace(/[\\/]+$/, ''))))];
  for (const path of leave) if (!(await lstat(join(dir, path)).catch(() => null))) throw new Error(`"${path}" names nothing in the project to leave out.`);
  if (!(await exists(join(dir, STATE_DIR, COVER)))) throw new Error('The film has no cover yet: it is taken once the film builds. Wait for the preview, then save it again.');
  if (!(await exists(join(dir, FILM)))) throw new Error(`The project has no ${FILM}: a playbook starts every film from its own.`);
  const { files, left } = await playbookFiles(dir, leave);
  if (!files.includes('film.tsx')) throw new Error('The project has no film.tsx to start a film from.');
  // The media its code names that the playbook does not keep: a new episode does not build until it replaces them.
  const kept = new Set(files);
  const unmet = [...new Set((await mediaImports(dir)).filter(({ from, path }) => kept.has(from) && !kept.has(path)).map(({ path }) => path))].sort();
  const partial = join(library, `.${slug}-${process.pid}`);
  await rm(partial, { recursive: true, force: true });
  try {
    for (const file of files) {
      await mkdir(dirname(join(partial, 'files', file)), { recursive: true });
      await cp(join(dir, file), join(partial, 'files', file));
    }
    const playbookMd = (await playbookMdIn(dir)) ?? playbookMdScaffold(name);
    await writePlaybookMd(partial, playbookMd);
    // Its cover is the still the Studio keeps of the project's film.
    await cp(join(dir, STATE_DIR, COVER), join(partial, COVER));
    const id = randomUUID();
    const playbook: Playbook = {
      place: 'mine',
      folder: slug,
      id,
      name,
      summary,
      version: 1,
      needs: [],
      origin: { from: 'mine', id, version: 1 },
      updated: today(),
      history: [{ version: 1, date: today(), project: projectName(dir), note: 'Saved as a playbook.' }],
      leave,
      cover: COVER,
    };
    await writePlaybook(partial, playbook);
    await mkdir(library, { recursive: true });
    await rename(partial, join(library, slug));
    // The project now counts as made from it, and reads its PLAYBOOK.md there.
    await markOrigin(dir, { from: 'mine', id, name, version: 1, folder: slug });
    return { playbook, left, unmet };
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
}

/**
 * Makes a new project in `dir` from a playbook: its files, and the record of the playbook it is made from, whose
 * PLAYBOOK.md every agent reads from the playbook's folder. The folder is empty or new, or (`made`) one the Studio has just made a project in, holding only its state.
 */
export async function newFromPlaybook(source: PlaybookSource, dir: string, library = playbookLibrary(), made = false): Promise<Playbook> {
  if (!made) await requireEmpty(dir);
  // A film's playbook is always one in My playbooks: a built-in one is copied there the first time, and every later
  // film reads the copy, so what the person changes in it reaches every film made from it.
  if ('from' in source) {
    const { id } = source;
    const copy = (await listPlaybooks(library)).find((t) => t.origin.from === 'builtin' && t.origin.id === id);
    source = { folder: copy?.folder ?? (await materialise((await playbookAt(source, library)).playbook, library, projectName(dir))) };
  }
  const { folder, playbook } = await playbookAt(source, library);
  await mkdir(dir, { recursive: true });
  await cp(join(folder, 'files'), dir, { recursive: true, verbatimSymlinks: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  // What oms init ignores, where the playbook gives no .gitignore of its own: renders at the root, and the Studio's state.
  if (!made) await writeFile(join(dir, '.gitignore'), '/*.mp4\n/*.srt\n/*.png\n.oms/\n', { flag: 'wx' }).catch(() => undefined);
  await markOrigin(dir, { from: playbook.origin.from, id: playbook.origin.id, name: playbook.name, version: playbook.version, folder: playbook.folder });
  return playbook;
}

/** The playbook a project was made from, as it is now: in My playbooks, else the built-in one it has not taught yet. */
async function originPlaybook(dir: string, library: string): Promise<{ origin: ProjectOrigin; folder: string; playbook: Playbook } | null> {
  const origin = await projectPlaybook(dir);
  if (!origin) return null;
  if (origin.folder) return { origin, ...(await playbookAt({ folder: origin.folder }, library)) };
  if (origin.from === 'builtin' && BUILTIN_IDS.includes(origin.id as never)) return { origin, ...(await playbookAt({ from: 'builtin', id: origin.id }, library)) };
  throw new Error(`The playbook this project was made from (${origin.name ?? origin.folder ?? origin.id}) is not in My playbooks.`);
}

/** What settlePlaybook did to a project's playbook: took one from outside My playbooks in, or dropped one that is nowhere. */
export type PlaybookSettled = { imported: string } | { dropped: string } | null;

/**
 * Keeps a project's playbook in My playbooks, the only place a film's playbook is read from. One outside it is taken
 * in and the project pointed at the copy: a built-in playbook. One that is nowhere is dropped from the project, whose own files stay as they are. Null when nothing needed doing.
 */
export async function settlePlaybook(dir: string, library = playbookLibrary()): Promise<PlaybookSettled> {
  const origin = await projectPlaybook(dir);
  if (!origin) return null;
  if (origin.folder && (await exists(join(library, origin.folder, PLAYBOOK_JSON)))) return null;
  if (origin.from === 'builtin' && BUILTIN_IDS.includes(origin.id as never)) {
    const copy = (await listPlaybooks(library)).find((t) => t.origin.from === 'builtin' && t.origin.id === origin.id);
    const builtin = (await playbookAt({ from: 'builtin', id: origin.id }, library)).playbook;
    const name = copy?.folder ?? (await materialise(builtin, library, projectName(dir)));
    await markOrigin(dir, { from: 'builtin', id: origin.id, name: builtin.name, version: origin.version, folder: name });
    return copy ? null : { imported: builtin.name };
  }
  await rm(originFile(dir), { force: true });
  return { dropped: origin.name ?? origin.folder ?? origin.id };
}

/** Copies a built-in playbook into My playbooks, where its lessons can be kept; answers its folder's name there. */
async function materialise(playbook: Playbook, library: string, project: string): Promise<string> {
  await mkdir(library, { recursive: true });
  const name = await freeFolder(library, playbook.id);
  const partial = join(library, `.${name}-${process.pid}`);
  await rm(partial, { recursive: true, force: true });
  try {
    await cp(builtinFolder(playbook.id), partial, { recursive: true });
    const made = await playbookMdIn(partial);
    if (made !== null) await writeText(partial, MAKER_MD, made);
    const copy: Playbook = {
      ...playbook,
      place: 'mine',
      folder: name,
      origin: { from: 'builtin', id: playbook.id, version: playbook.version },
      updated: today(),
      history: [{ version: playbook.version, date: today(), project, note: 'Copied from the built-in playbook.' }],
    };
    await writePlaybook(partial, copy);
    await rename(partial, join(library, name));
    return name;
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
}

/**
 * Carries a film's `files` (paths in the project) back to the playbook it was made from, as they now are, replacing the
 * playbook's, and with `cover` its still as the playbook's cover. Its PLAYBOOK.md is the playbook's own and is not
 * touched. A playbook of the person's own goes up a version; a built-in or catalog one keeps its maker's version and
 * gains a line of history. A file not in the project, in a dot-folder, or over PLAYBOOK_FILE_LIMIT is refused, and
 * nothing is changed.
 */
export async function updatePlaybook(dir: string, note: string, files: string[] = [], library = playbookLibrary(), cover = false): Promise<Playbook> {
  const { origin, playbook, paths } = await checkUpdate(dir, note, files, library, cover);
  const name = origin.folder ?? (await materialise(playbook, library, projectName(dir)));
  const folder = join(library, name);
  for (const path of paths) {
    await mkdir(dirname(join(folder, 'files', path)), { recursive: true });
    await cp(join(dir, path), join(folder, 'files', path));
  }
  const before = await readPlaybook(folder, name, 'mine');
  // The film's still becomes the cover when the person asks, or when the playbook has none: chosen, unless the maker's.
  const covering = (cover || !before.cover) && (await cp(join(dir, STATE_DIR, COVER), join(folder, COVER)).then(() => true, () => false));
  if (cover && !covering) throw new Error('The film has no cover yet: it is taken once the film builds.');
  const current: Playbook = covering ? { ...before, cover: COVER, ...(before.origin.from === 'mine' ? {} : { coverChosen: true as const }) } : before;
  const mine = current.origin.from === 'mine';
  const version = mine ? current.version + 1 : current.version;
  // The page shows each chapter against the last version: this one's text is the next one's to compare with.
  if (mine) await writeText(folder, PREVIOUS_MD, await playbookMdOf(folder));
  const updated: Playbook = {
    ...current,
    version,
    origin: mine ? { ...current.origin, version } : current.origin,
    updated: today(),
    history: [...current.history, { version, date: today(), project: projectName(dir), note: note.trim().slice(0, 300) }],
  };
  await writePlaybook(folder, updated);
  await markOrigin(dir, { from: updated.origin.from, id: updated.origin.id, name: updated.name, version, folder: name });
  return updated;
}

/**
 * What an update would carry, checked before anything is asked or written: the project's playbook, and `files` as paths
 * in the project, each a plain file in it (through no linked folder) and not over PLAYBOOK_FILE_LIMIT.
 */
export async function checkUpdate(dir: string, note: string, files: string[], library = playbookLibrary(), cover = false) {
  const found = await originPlaybook(dir, library);
  if (!found) throw new Error('This project was not made from a playbook: save it as one first.');
  if (!note.trim()) throw new Error('Say in a line what the episode changes in the playbook.');
  const { origin, folder, playbook } = found;
  const paths = [...new Set(files.map(projectPath))];
  if (!paths.length && !cover) throw new Error('Name the files to carry back.');
  const left = paths.find((path) => playbook.leave.some((leave) => path === leave || path.startsWith(`${leave}/`)));
  if (left) throw new Error(`"${left}" is in what the playbook leaves to each episode (${playbook.leave.join(', ')}).`);
  const root = await realpath(dir);
  for (const path of paths) {
    const file = await lstat(join(dir, path)).catch(() => null);
    const real = file?.isFile() ? await realpath(join(dir, path)) : '';
    if (!file?.isFile() || real !== join(root, ...path.split('/'))) throw new Error(`"${path}" is no file in the project.`);
    if (file.size > PLAYBOOK_FILE_LIMIT) throw new Error(`"${path}" is over ${PLAYBOOK_FILE_LIMIT / 1024 / 1024} MB: a playbook keeps what every episode shares, not an episode's footage.`);
  }
  return { origin, folder, playbook, paths };
}

/** What carrying the project back could write: each of its files new or changed against the playbook's. */
export async function playbookChanges(dir: string, library = playbookLibrary()): Promise<PlaybookStatus | null> {
  const found = await originPlaybook(dir, library).catch(() => null);
  if (!found) return null;
  const { folder, playbook } = found;
  // Contents are read only where the sizes agree: a file of another size has changed. Two missing files are the same.
  const same = async (a: string, b: string) => {
    const [p, q] = await Promise.all([stat(a).catch(() => null), stat(b).catch(() => null)]);
    if (!p && !q) return true;
    if (!p || !q || p.size !== q.size) return false;
    const [x, y] = await Promise.all([readFile(a).catch(() => null), readFile(b).catch(() => null)]);
    return !!x && !!y && x.equals(y);
  };
  const { files } = await playbookFiles(dir, playbook.leave);
  const changed: string[] = [];
  for (const file of files) if (!(await same(join(dir, file), join(folder, 'files', file)))) changed.push(file);
  return { playbook, files: changed };
}

/** The playbook a film was made from, as its agent reads it: in My playbooks, or only named where it is not here. */
export type FilmPlaybook = { origin: ProjectOrigin; folder: string; playbook: Playbook; md: string } | { origin: ProjectOrigin; folder?: undefined };

/** The playbook the project in `dir` was made from, read now from its folder in My playbooks; null for none. */
export async function filmPlaybook(dir: string, library = playbookLibrary()): Promise<FilmPlaybook | null> {
  const origin = await projectPlaybook(dir);
  if (!origin) return null;
  if (!origin.folder || !FOLDER.test(origin.folder)) return { origin };
  const folder = join(library, origin.folder);
  const playbook = await readPlaybook(folder, origin.folder, 'mine').catch(() => null);
  if (!playbook) return { origin };
  return { origin, folder, playbook, md: await playbookMdOf(folder) };
}

/** A film made from a playbook, as a later film's agent is told of it: numbered from the newest, 1. */
export interface EarlierFilm {
  n: number;
  name: string;
  /** When its film last changed, as YYYY-MM-DD. */
  date: string;
  /** What it settled: the first lines of its film.md, which its own agent wrote. */
  settled: string;
  dir: string;
}

/** Most characters of an earlier film's film.md an agent is told. */
const SETTLED_CHARS = 280;

/** The first lines of the film.md in `dir`, never through a symbolic link: "" where there is none. */
async function settledIn(dir: string): Promise<string> {
  const file = join(dir, FILM_MD);
  if (!(await lstat(file).catch(() => null))?.isFile()) return '';
  const text = (await readFile(file, 'utf8').catch(() => '')).slice(0, 4096);
  const lines = text.split('\n').map((line) => line.replace(/^#+\s*|^-\s*/, '').trim()).filter(Boolean);
  const said = lines.join(' / ');
  return said.length > SETTLED_CHARS ? `${said.slice(0, SETTLED_CHARS - 1)}…` : said;
}

/**
 * The films in `projects` (the library) made from the playbook in My playbooks' `folder`, but the one in `except`:
 * the newest first, by when their film last changed.
 */
export async function earlierFilms(projects: LibraryProject[], folder: string, except: string): Promise<EarlierFilm[]> {
  const when = (p: LibraryProject) => p.modified || p.lastOpened;
  const made = projects.filter((p) => !p.missing && p.origin?.folder === folder && resolve(p.path) !== resolve(except)).sort((a, b) => when(b) - when(a));
  return Promise.all(made.map(async (p, i) => ({ n: i + 1, name: p.name, date: new Date(when(p)).toISOString().slice(0, 10), settled: await settledIn(p.path), dir: p.path })));
}

/** Most bytes read_playbook gives of one text file. */
export const READ_MOST = 256 * 1024;
/** Most files read_playbook lists. */
const LIST_MOST = 300;

/** The earlier film numbered `film`, or a refusal that names the ones there are. */
function earlierFilm(films: EarlierFilm[], film: unknown): EarlierFilm {
  const found = films.find((each) => each.n === Number(film));
  if (found) return found;
  throw new Error(films.length ? `There is no earlier film ${String(film)}: they are numbered 1 to ${films.length}, the newest first.` : 'No other film in the library was made from this playbook.');
}

/** A file of `root` by its relative path, checked: in it, in no dot-folder, through no symbolic link, a plain file. */
async function plainFileIn(root: string, path: string): Promise<{ file: string; bytes: number }> {
  const clean = projectPath(path);
  let at = root;
  for (const part of clean.split('/')) {
    at = join(at, part);
    const found = await lstat(at).catch(() => null);
    if (!found) throw new Error(`There is no ${clean}.`);
    if (found.isSymbolicLink()) throw new Error(`${clean} passes through a symbolic link, which read_playbook does not follow.`);
  }
  const found = await stat(at);
  if (!found.isFile()) throw new Error(`${clean} is a folder: name a file in it.`);
  return { file: at, bytes: found.size };
}

/** The plain files under `dir` (none where it is not there), by relative path, sorted; no link or dot-entry is followed. */
async function filesUnder(dir: string): Promise<{ path: string; bytes: number; changed: number }[]> {
  const found: { path: string; bytes: number; changed: number }[] = [];
  const walk = async (at: string): Promise<void> => {
    const entries = await readdir(at, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' && at === dir) return [];
      throw error;
    });
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) {
        const { size, mtimeMs } = await stat(path);
        found.push({ path: relative(dir, path).split(sep).join(posix.sep), bytes: size, changed: mtimeMs });
      }
    }
  };
  await walk(dir);
  return found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** What a playbook's files/ are now, to tell a change of them from a change of its cover or chapters. */
export const filesStamp = async (folder: string): Promise<string> =>
  (await filesUnder(join(folder, 'files'))).map(({ path, bytes, changed }) => `${path}:${bytes}:${changed}`).join('\n');

const sizeOf = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/**
 * One text file of a playbook's folder (its PLAYBOOK.md, without the lessons, which go to no agent, or a file of its
 * files/), or with `film` of earlier film `film`, read-only and at most READ_MOST bytes; a picture or a sound answers
 * with its kind and size. Without `path`, what files there are. A path is relative, in no dot-folder and through no
 * symbolic link, so nothing outside the folder or the film is reached.
 */
export async function readPlaybookFile(folder: string, films: EarlierFilm[], input: { film?: unknown; path?: unknown }): Promise<string> {
  const film = input.film === undefined || input.film === null ? null : earlierFilm(films, input.film);
  const root = film ? film.dir : folder;
  const whose = film ? `film ${film.n} (${film.name})` : 'the playbook';
  if (input.path === undefined || input.path === null || input.path === '') {
    const listed = film ? (await playbookFiles(root)).files : [PLAYBOOK_MD, ...(await filesUnder(join(root, 'files'))).map(({ path }) => `files/${path}`)];
    if (film && (await lstat(join(root, FILM_MD)).catch(() => null))?.isFile()) listed.unshift(FILM_MD);
    const lines = await Promise.all(listed.slice(0, LIST_MOST).map(async (path) => `- ${path} (${sizeOf((await stat(join(root, path)).catch(() => null))?.size ?? 0)})`));
    return `The files of ${whose}${listed.length > LIST_MOST ? `, the first ${LIST_MOST} of ${listed.length}` : ''}:\n${lines.join('\n')}`;
  }
  if (typeof input.path !== 'string') throw new Error('Name the file by its path, as PLAYBOOK.md or files/film.tsx.');
  // Checked as it would be read, so files/../PLAYBOOK.md is not files/ and its lessons stay the person's.
  const path = projectPath(input.path.replace(/\\/g, '/'));
  if (!film && path !== PLAYBOOK_MD && !path.startsWith('files/')) throw new Error(`The playbook holds ${PLAYBOOK_MD} and its files/: name one of them, as files/film.tsx.`);
  // A film's own PLAYBOOK.md is a copy an earlier build left there, lessons and all: the playbook is read whole above.
  if (film && path === PLAYBOOK_MD) throw new Error(`Film ${film.n}'s ${PLAYBOOK_MD} is an old copy, not its playbook: read the playbook's own without film.`);
  const { file, bytes } = await plainFileIn(root, path);
  const head = Buffer.alloc(Math.min(bytes, READ_MOST));
  const handle = await open(file, 'r');
  try {
    await handle.read(head, 0, head.length, 0);
  } finally {
    await handle.close();
  }
  if (head.includes(0) || MEDIA.test(path)) return `${path} of ${whose} is a ${posix.extname(path).slice(1) || 'binary'} file of ${sizeOf(bytes)}: read_playbook reads text only.`;
  const text = new TextDecoder().decode(head).replace(/\uFFFD$/, '');
  const shown = !film && path === PLAYBOOK_MD ? withoutLessons(text) : text;
  return `${path} of ${whose}${bytes > READ_MOST ? `, its first ${READ_MOST / 1024} KB of ${sizeOf(bytes)}` : ''}:\n\n${shown}`;
}

/** A file read_playbook names by its kind and size rather than read. */
const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|mp4|mov|webm|mkv|mp3|wav|m4a|aac|ogg|flac|ttf|otf|woff2?|glb|gltf|blend|zip|pdf)$/i;

/** What start_from_film wrote, and what it left. */
export interface StartedFrom {
  written: string[];
  /** The earlier film's files the project already had, byte for byte. */
  same: number;
  /** That film's own footage, over PLAYBOOK_FILE_LIMIT, which it does not take. */
  left: string[];
  /** The motions that film has and the project lacks, which the agent takes from the hub. */
  motions: string[];
}

/**
 * Writes earlier film `film`'s files over the project in `dir` through `write` (which records each in History): every
 * file a playbook would keep of it (playbookFiles), but what the playbook `leave`s to each film, its motions, which
 * come from the hub, and its film.md, which is its own. It deletes nothing. A file the project has that is over `historyMost` and would change is refused, with
 * nothing written, since History could not bring it back.
 */
export async function startFromFilm(
  dir: string,
  films: EarlierFilm[],
  film: unknown,
  write: (path: string, bytes: Buffer) => Promise<void>,
  leave: string[] = [],
  historyMost = NOTE_MAX_BYTES,
): Promise<StartedFrom> {
  const from = earlierFilm(films, film);
  const { files, left } = await playbookFiles(from.dir, leave);
  const motion = /^motions\/@[^/]+\/[^/]+\//;
  const motions = [...new Set(files.filter((path) => motion.test(path)).map((path) => path.split('/').slice(1, 3).join('/')))].filter((id) => !existsSync(join(dir, 'motions', ...id.split('/'))));
  const taken = files.filter((path) => !motion.test(path) && path !== 'motions.lock.json');
  const changes: { path: string; bytes: Buffer }[] = [];
  const tooLarge: string[] = [];
  let same = 0;
  for (const path of taken) {
    const bytes = await readFile(join(from.dir, path));
    const had = await lstat(join(dir, path)).catch(() => null);
    if (had?.isFile() && had.size === bytes.length && (await readFile(join(dir, path))).equals(bytes)) {
      same++;
      continue;
    }
    if (had?.isFile() && had.size > historyMost) tooLarge.push(path);
    changes.push({ path, bytes });
  }
  if (tooLarge.length) throw new Error(`Nothing was written: the project's ${tooLarge.join(', ')} ${tooLarge.length === 1 ? 'is' : 'are'} over ${historyMost / 1024 / 1024} MB, too large for History to bring back. Ask the person to move ${tooLarge.length === 1 ? 'it' : 'them'} aside first, or write what you need by hand.`);
  const written: string[] = [];
  for (const { path, bytes } of changes) {
    try {
      await write(path, bytes);
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      throw new Error(`${written.length ? `Wrote ${written.join(', ')}; then` : 'Nothing was written:'} ${path} failed (${said}), and nothing after it was written.`);
    }
    written.push(path);
  }
  return { written, same, left, motions };
}

/**
 * A new project from a playbook in the Studio's workspace: named for a built-in playbook, or for the playbook and the
 * day for one in My playbooks (an episode).
 */
export async function playbookInWorkspace(workspace: string, source: PlaybookSource, library = playbookLibrary()): Promise<Project> {
  const { playbook } = await playbookAt(source, library);
  const name = 'from' in source ? playbook.name : `${playbook.name} ${today()}`;
  const project = await createInWorkspace(workspace, name.replace(/[\\/:*?"<>|]/g, ' '));
  await newFromPlaybook(source, project.path, library, true);
  return projectAt(project.path);
}

/** How a playbook travels (ADR 0048, 0050): a gzipped tar packed as a film file is, of its playbook.json, PLAYBOOK.md, cover.jpg and files/. */
export const OMP_EXTENSION = '.omp';
/** Most bytes a .omp is, packed: one of openmotion.studio's static files. */
export const OMP_MOST = 24 * 1024 * 1024;
export const PLAYBOOK_FILE: PackedKind = { name: 'playbook file', extension: OMP_EXTENSION, inside: 'playbook', most: 64 * 1024 * 1024, files: 2_000, requires: [PLAYBOOK_JSON] };
/** Most bytes a playbook's cover is. */
const COVER_MOST = 2 * 1024 * 1024;
/** An id a playbook travels under: lower case letters, digits and single hyphens. */
const TRAVELLING_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A playbook's folder as a .omp's bytes: its playbook.json without what is the person's (origin, history, when it was
 * updated), its playbook whole, lessons and all, its cover and its files/. Refused over OMP_MOST, naming its largest files.
 */
export async function packPlaybook(folder: string): Promise<Buffer> {
  const raw = JSON.parse(await readFile(join(folder, PLAYBOOK_JSON), 'utf8')) as Record<string, unknown>;
  const { origin: _origin, history: _history, updated: _updated, coverChosen: _chosen, ...kept } = raw;
  const id = TRAVELLING_ID.test(String(kept.id ?? '')) ? String(kept.id) : playbookSlug(String(kept.name ?? 'playbook')).replace(/[^a-z0-9-]/g, '') || 'playbook';
  const entries: [string, Buffer][] = [
    [PLAYBOOK_JSON, Buffer.from(`${JSON.stringify({ ...kept, id, version: Number(kept.version) || 1 }, null, 2)}\n`)],
    [PLAYBOOK_MD, Buffer.from(await playbookMdOf(folder))],
  ];
  const cover = kept.cover === COVER ? await readFile(join(folder, COVER)).catch(() => null) : null;
  if (!cover) throw new Error('The playbook has no cover: set one on its page before sharing it.');
  entries.push([COVER, cover]);
  const paths = await packedFiles(join(folder, 'files')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const path of paths) entries.push([`files/${path}`, await readFile(join(folder, 'files', path))]);
  const bytes = tarOf(entries);
  if (bytes.length > OMP_MOST) {
    const largest = entries.sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([path, data]) => `${path} (${(data.length / 1024 / 1024).toFixed(1)} MB)`);
    throw new Error(`The playbook packs to ${(bytes.length / 1024 / 1024).toFixed(1)} MB, more than ${OMP_MOST / 1024 / 1024} MB: leave its largest media to each film (${largest.join(', ')}).`);
  }
  return bytes;
}

/**
 * Installs a playbook from a .omp's bytes into My playbooks, checked as a film file is (relative plain paths, regular
 * files only) and holding nothing but playbook.json, PLAYBOOK.md, cover.jpg and files/.
 * One from the catalog or a built-in source replaces the playbook of the same origin there, keeping the chapters the
 * person changed, its lessons and history (playbook-md.ts makerUpdated); anything else is a new playbook of
 * the person's own. A playbook asking for a newer Studio than `studio` is refused. Nothing is left behind on failure.
 */
export async function installPlaybook(bytes: Buffer, from: 'catalog' | 'mine', library = playbookLibrary(), studio?: string): Promise<Playbook> {
  return installFiles(await unpackedFiles(bytes, PLAYBOOK_FILE), from, library, studio);
}

/** A built-in playbook's files, as a .omp would hold them, to update a copy of it in My playbooks. */
async function builtinFiles(id: string): Promise<Map<string, Buffer>> {
  const folder = builtinFolder(id);
  const files = new Map<string, Buffer>([[PLAYBOOK_JSON, await readFile(join(folder, PLAYBOOK_JSON))], [PLAYBOOK_MD, await readFile(join(folder, PLAYBOOK_MD))]]);
  await readFile(join(folder, COVER)).then((cover) => files.set(COVER, cover), () => undefined);
  for (const path of await packedFiles(join(folder, 'files'))) files.set(`files/${path}`, await readFile(join(folder, 'files', path)));
  return files;
}

/** Updates the copy in My playbooks of built-in playbook `id` to the version this Studio ships, keeping its rules and lessons. */
export async function updateFromBuiltin(id: string, library = playbookLibrary()): Promise<Playbook> {
  if (!BUILTIN_IDS.includes(id as never)) throw new Error(`No built-in playbook is called "${id}".`);
  return installFiles(await builtinFiles(id), 'builtin', library);
}

/**
 * What an update of the playbook in My playbooks named `folder` would do: replace each of its files, and keep the
 * playbook's chapters the person changed since its maker's version (`kept`, none known for a copy of an earlier Studio).
 */
export async function replacedByUpdate(folder: string, library = playbookLibrary()): Promise<{ files: string[]; kept: string[] }> {
  const at = join(library, folder);
  const files = await packedFiles(join(at, 'files')).catch(() => []);
  const maker = await textIn(at, MAKER_MD);
  return { files, kept: maker === null ? [] : changedChapters(await playbookMdOf(at), maker) };
}

async function installFiles(files: Map<string, Buffer>, from: PlaybookFrom, library: string, studio?: string): Promise<Playbook> {
  for (const path of files.keys()) {
    if (path !== PLAYBOOK_JSON && path !== PLAYBOOK_MD && path !== COVER && !path.startsWith('files/')) throw new Error(`The playbook file holds ${path}, which is not a playbook's: only playbook.json, PLAYBOOK.md, cover.jpg and files/.`);
  }
  const made = files.get(PLAYBOOK_MD)?.toString('utf8') ?? null;
  if (made === null) throw new Error(`The playbook file has no ${PLAYBOOK_MD}: every playbook carries one.`);
  const cover = files.get(COVER);
  if (!cover) throw new Error('The playbook file has no cover.jpg: every playbook carries its cover.');
  if (!files.has(`files/${FILM}`)) throw new Error(`The playbook file has no files/${FILM}: every playbook carries the film its films start from.`);
  if (cover.length > COVER_MOST || cover[0] !== 0xff || cover[1] !== 0xd8 || cover[2] !== 0xff) throw new Error(`The playbook file's cover.jpg is not a JPEG of at most ${COVER_MOST / 1024 / 1024} MB.`);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(files.get(PLAYBOOK_JSON)!.toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new Error("The playbook file's playbook.json does not read.");
  }
  if (typeof raw.id !== 'string' || !TRAVELLING_ID.test(raw.id)) throw new Error("The playbook file's playbook.json has no id of lower-case letters, digits and hyphens.");
  if (typeof raw.name !== 'string' || !raw.name.trim()) throw new Error("The playbook file's playbook.json has no name.");
  const { coverChosen: _chosen, ...parsed } = playbookFrom(raw, raw.id, 'mine');
  const incoming: Playbook = { ...parsed, cover: COVER };
  if (studio && tooNew(incoming.minStudio, studio)) throw new Error(`“${incoming.name}” needs OpenMotionStudio ${incoming.minStudio} or later.`);
  const existing = from === 'mine' ? undefined : (await listPlaybooks(library)).find((t) => t.origin.from === from && t.origin.id === incoming.id);
  await mkdir(library, { recursive: true });
  // One of the person's own is new here, with an id of its own and a folder named for it.
  const name = existing?.folder ?? (await freeFolder(library, from === 'mine' ? slugOr(incoming.name) : incoming.id));
  const id = from === 'mine' ? randomUUID() : incoming.id;
  const partial = join(library, `.${name}-${process.pid}`);
  const old = join(library, `.${name}-${process.pid}-old`);
  await rm(partial, { recursive: true, force: true });
  try {
    for (const [path, data] of files) {
      if (path === PLAYBOOK_JSON || path === PLAYBOOK_MD) continue;
      await mkdir(dirname(join(partial, path)), { recursive: true });
      await writeFile(join(partial, path), data);
    }
    // The chapters the person changed stay theirs, the rest are the new version's, and the lessons are kept (playbook-md.ts
    // makerUpdated); the playbook it had is the previous version's. A copy's SERIES.md and LESSONS.md of an earlier
    // Studio, no longer read, stay beside it, never deleted.
    const had = existing ? await playbookMdOf(join(library, name)) : null;
    await writePlaybookMd(partial, had === null ? made : makerUpdated(had, made, await textIn(join(library, name), MAKER_MD)));
    if (had !== null) await writeText(partial, PREVIOUS_MD, had);
    if (from !== 'mine') await writeText(partial, MAKER_MD, made);
    if (existing) for (const old of ['SERIES.md', 'LESSONS.md']) await cp(join(library, name, old), join(partial, old)).catch(() => undefined);
    // A cover the person chose for their copy stays over the maker's.
    const chosen = existing?.coverChosen && (await cp(join(library, name, COVER), join(partial, COVER)).then(() => true, () => false));
    const origin: PlaybookOrigin = { from, id, version: incoming.version };
    const note = existing ? `Updated to version ${incoming.version}.` : from === 'mine' ? 'Imported from a playbook file.' : `Downloaded from ${from === 'catalog' ? 'openmotion.studio' : 'the Studio'}.`;
    const playbook: Playbook = {
      ...incoming,
      ...(chosen ? { coverChosen: true as const } : {}),
      folder: name,
      id,
      origin,
      updated: today(),
      history: [...(existing?.history ?? []), { version: incoming.version, date: today(), project: '', note }],
    };
    await writePlaybook(partial, playbook);
    if (existing) await rename(join(library, name), old);
    await rename(partial, join(library, name));
    return playbook;
  } catch (error) {
    // The playbook it would have replaced goes back where it was.
    if (existing && !(await lstat(join(library, name)).catch(() => null)) && (await lstat(old).catch(() => null))) await rename(old, join(library, name));
    throw error;
  } finally {
    await rm(partial, { recursive: true, force: true });
    await rm(old, { recursive: true, force: true });
  }
}
