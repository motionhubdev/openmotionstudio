// Playbooks (ADR 0047, 0050, 0052, 0053, 0054): a film's starting point, with its method, rules and lessons.
// A playbook is a folder: playbook.json (its id, names, version, origin, needs and history), PLAYBOOK.md (playbook-md.ts:
// its chapters, which every agent in a film made from it reads from here, and the lessons its films left), versions/
// (each earlier version's PLAYBOOK.md and playbook.json, and its files/ where a change replaced them), for a copy of a
// built-in or catalog playbook its maker's text of the version it has (PLAYBOOK.maker.md), cover.jpg and files/ (the
// project files a film starts from). Built-in playbooks ship in resources/playbooks/, read-only; My playbooks are in
// ~/.oms/playbooks/, the only place a playbook is written, once made only through changePlaybook: one writer at a time,
// a version a day. A project made from one records it in .oms/playbook.json and keeps no copy of its PLAYBOOK.md. A
// built-in playbook is copied into My playbooks when a film starts from it.

import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, hostname, tmpdir } from 'node:os';
import { basename, dirname, join, normalize, posix, relative, resolve, sep } from 'node:path';
import { FILM, FILM_MD, buildFilmOnce } from './film/film';
import { NOTE_MAX_BYTES } from './history';
import { CHECKLIST, HOUSE_RULES, LESSONS, PLAYBOOK_MD, chapterOf, editRule, PLAYBOOK_MD_BYTES, addLesson, houseRules, parsePlaybookMd, withLessonsOf, withoutRules, addRule, changedChapters, checkChapterName, lineChanges, ruleBullet, chapterBody, chapterTextProblem, decideLesson, removeRule, playbookMdIn, playbookMdPage, makerUpdated, withoutLessons, withoutLessonSources, writeChapter, writePlaybookMd } from './playbook-md';
import { EPISODE_AV, PLACEHOLDER_TAG, isPlaceholder, mediaImports, missingMedia } from './film/series';
import { ffmpegPath, runFfmpeg } from './media';
import { CARRIED_PLAYBOOK, type PackedKind, packedFiles, tarOf, unpackedFiles } from './oms-file';
import { COVER, STATE_DIR, createInWorkspace, originFile, projectAt, projectPlaybook, readTitle, requireEmpty, titled } from './project';
import type { ToolContext } from './agent/tools';
import type { MessageValues } from '../shared/i18n';
import type { Approval, ApprovalAnswer, FormChanges, LessonDecision, LibraryProject, Project, ProjectOrigin, Playbook, PlaybookDraftView, PlaybookFrom, PlaybookNeed, PlaybookOrigin, PlaybookSource, PlaybookStatus, PlaybookTexts, ShareChoice, ChecklistItem } from '../shared/api';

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
    ...(text(raw.example) ? { example: text(raw.example) } : {}),
  };
}

export async function readPlaybook(folder: string, name: string, place: Playbook['place']): Promise<Playbook> {
  return playbookFrom(JSON.parse(await readFile(join(folder, PLAYBOOK_JSON), 'utf8')) as Record<string, unknown>, name, place);
}

/** Writes a playbook's playbook.json whole, through a partial file. */
export const writePlaybook = (folder: string, playbook: Playbook) => {
  const { place: _place, folder: _folder, ...kept } = playbook;
  return writeBytes(folder, PLAYBOOK_JSON, `${JSON.stringify(kept, null, 2)}\n`);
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
/** A copy's maker's playbook of the version it has, against which a newer version's is merged (playbook-md.ts makerUpdated). */
export const MAKER_MD = 'PLAYBOOK.maker.md';
/** A file of a playbook's folder, or null where it has none. */
const textIn = (folder: string, name: string) =>
  readFile(join(folder, name), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
/** Writes `data` into a playbook's folder as `name`, whole, through a partial file. */
async function writeBytes(folder: string, name: string, data: string | Buffer): Promise<void> {
  await writeFile(join(folder, `${name}.partial`), data);
  await rename(join(folder, `${name}.partial`), join(folder, name));
}

/**
 * A playbook's PLAYBOOK.md, by chapter and lesson, and its files. One of My playbooks compares each chapter with a
 * version it keeps, `against` where it keeps that one, else the last, and lists the versions it keeps.
 */
export async function playbookTexts(source: PlaybookSource, library = playbookLibrary(), against?: number): Promise<PlaybookTexts> {
  const { folder, playbook } = await playbookAt(source, library);
  const paths = await packedFiles(join(folder, 'files')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const files = await Promise.all(paths.sort().map(async (path) => ({ path, bytes: (await stat(join(folder, 'files', path))).size })));
  if (!('folder' in source)) return { ...playbookMdPage(await playbookMdOf(folder), null), files };
  const versions = await playbookVersions(folder);
  const chosen = against !== undefined && versions.includes(against) ? against : versions[versions.length - 1];
  const previous = chosen === undefined ? null : await textIn(join(folder, VERSIONS, String(chosen)), PLAYBOOK_MD);
  return { ...playbookMdPage(await playbookMdOf(folder), previous), files, versions, ...(chosen === undefined ? {} : { against: chosen }) };
}

/**
 * The newest of `films` (the newest first) that has every media file its code names: one an episode made from the
 * playbook and never filled with its own footage does not build either.
 */
export async function completeFilm(films: string[]): Promise<string | undefined> {
  for (const film of films) if (!(await missingMedia(film).catch(() => [{}])).length) return film;
  return undefined;
}

/** Whether film `dir` has every media file its code names. */
const whole = async (dir: string) => !(await missingMedia(dir).catch(() => [{}])).length;

/**
 * Where a playbook's example plays from (ADR 0055): a whole film made from it (`films`, the newest first), the one the
 * person set as its `example` where it is still one of them and whole, else the newest whole one; with none, its own
 * files, lacking `unmet` (the media they name and do not keep, and what it leaves to each film).
 */
export async function exampleSource(source: PlaybookSource, films: string[], library = playbookLibrary()): Promise<{ dir: string; film?: string; unmet: string[] }> {
  const { folder, playbook } = await playbookAt(source, library);
  const dir = join(folder, 'files');
  const unmet = [...new Set([...(await missingMedia(dir).catch(() => [])).map(({ path }) => path), ...playbook.leave])].sort();
  const chosen = playbook.example && films.includes(playbook.example) && (await whole(playbook.example)) ? playbook.example : undefined;
  const film = chosen ?? (await completeFilm(films));
  return film ? { dir: film, film, unmet } : { dir, unmet };
}

/**
 * Sets film `film` (one of its films' paths, checked by the caller) as the example of one of My playbooks. The person's
 * choice on this computer, never packed: it is no change to the playbook, so it starts no version.
 */
export async function setPlaybookExample(folder: string, film: string, library = playbookLibrary()): Promise<Playbook> {
  if (!FOLDER.test(folder)) throw new Error('Choose one of My playbooks.');
  const at = join(library, folder);
  return withPlaybookLock(at, async () => {
    const chosen: Playbook = { ...(await readPlaybook(at, folder, 'mine')), example: film };
    await writePlaybook(at, chosen);
    return chosen;
  });
}

/** Writes `jpeg` as the cover of one of My playbooks, chosen by the person: an update from its maker keeps it. */
export async function writePlaybookCover(folder: string, jpeg: Buffer, library = playbookLibrary(), project = ''): Promise<Playbook> {
  if (!FOLDER.test(folder)) throw new Error('Choose one of My playbooks.');
  const { playbook } = await changePlaybook(
    join(library, folder),
    project ? `The cover of ${project}.` : 'A new cover.',
    ({ playbook }) => ({
      playbook: { ...playbook, cover: COVER, ...(playbook.origin.from === 'mine' ? {} : { coverChosen: true as const }) },
      write: (at) => writeBytes(at, COVER, jpeg),
    }),
    project,
  );
  return playbook;
}

/**
 * A playbook's lock, beside its folder (`.<folder>.lock` in My playbooks), so an update that swaps the folder keeps it:
 * held by the one writer changing it (changePlaybook), the Studio's windows and oms alike.
 */
export const lockFile = (folder: string) => join(dirname(folder), `.${basename(folder)}.lock`);
/** How long a writer waits for another to let a playbook go before it refuses. */
export const LOCK_WAIT_MS = 3000;
/** A lock that never got its holder written (a writer that stopped between making it and writing it), or a takeover that stopped, is gone after this. */
const LOCK_EMPTY_MS = 10_000;
/** Where a playbook keeps its earlier versions, one folder each, by number; at most VERSIONS_KEPT. */
export const VERSIONS = 'versions';
export const VERSIONS_KEPT = 20;

/** This process's writers, one after another per playbook: the lock file is between processes. */
const queues = new Map<string, Promise<unknown>>();
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Whether a lock's holder is gone: on this computer, and its process has ended (or it never wrote itself in). */
async function lockGone(file: string, held: string): Promise<boolean> {
  let holder: { pid?: unknown; host?: unknown };
  try {
    holder = JSON.parse(held) as typeof holder;
  } catch {
    return olderThan(file, LOCK_EMPTY_MS);
  }
  if (holder.host !== hostname() || typeof holder.pid !== 'number') return false;
  try {
    process.kill(holder.pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

const olderThan = async (file: string, ms: number) => {
  const made = await stat(file).catch(() => null);
  return !!made && Date.now() - made.mtimeMs > ms;
};

/**
 * Removes the lock `file` if it still holds `held`, a gone holder's. One taker at a time does it, holding
 * `<file>.break` made exclusively: no writer can make a new lock while the gone one is there, and its holder can no
 * longer release it, so it is removed only as read.
 */
async function breakLock(file: string, held: string): Promise<void> {
  const breaker = `${file}.break`;
  try {
    await writeFile(breaker, '', { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    // Another taker is at it; one that stopped partway is cleared once it is old.
    if (await olderThan(breaker, LOCK_EMPTY_MS)) await rm(breaker, { force: true });
    return;
  }
  try {
    if ((await readFile(file, 'utf8').catch(() => null)) === held) await rm(file, { force: true });
  } finally {
    await rm(breaker, { force: true });
  }
}

/** Takes `folder`'s lock, waiting up to `wait` ms for its holder; answers the token that releases it. */
async function takeLock(folder: string, wait: number): Promise<string> {
  const file = lockFile(folder);
  const token = randomUUID();
  const ends = Date.now() + wait;
  for (;;) {
    try {
      await writeFile(file, JSON.stringify({ pid: process.pid, host: hostname(), token }), { flag: 'wx' });
      return token;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const held = await readFile(file, 'utf8').catch(() => null);
    if (held !== null && (await lockGone(file, held))) {
      await breakLock(file, held);
      continue;
    }
    if (Date.now() >= ends) {
      let by = '';
      try {
        const holder = JSON.parse(held ?? '') as { pid?: unknown; host?: unknown };
        by = ` (process ${String(holder.pid)} on ${String(holder.host)})`;
      } catch {
        // A lock being written: said without its holder.
      }
      throw new Error(`Another window or oms is changing this playbook${by}: try again in a moment. If nothing is, delete ${file}.`);
    }
    await pause(50);
  }
}

/** Releases `folder`'s lock if it is still the one `token` took. */
async function releaseLock(folder: string, token: string): Promise<void> {
  const file = lockFile(folder);
  const held = await readFile(file, 'utf8').catch(() => null);
  if (held?.includes(token)) await rm(file, { force: true });
}

/** Runs `work` as the one writer of the playbook in `folder`: after this process's others, holding its lock file. */
export function withPlaybookLock<T>(folder: string, work: () => Promise<T>, wait = LOCK_WAIT_MS): Promise<T> {
  const key = resolve(folder);
  const run = (queues.get(key) ?? Promise.resolve()).then(
    async () => {
      const token = await takeLock(key, wait);
      try {
        return await work();
      } finally {
        await releaseLock(key, token);
      }
    },
  );
  const tail = run.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

/** The numbers of a playbook's kept versions, the oldest first. */
export async function playbookVersions(folder: string): Promise<number[]> {
  const entries = await readdir(join(folder, VERSIONS), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return entries.filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name)).map((entry) => Number(entry.name)).sort((a, b) => a - b);
}

/** Copies folder `from` to `to` whole, through a partial folder beside it, so `to` is never half there. */
async function copyFolder(from: string, to: string): Promise<void> {
  const partial = `${to}.partial`;
  await rm(partial, { recursive: true, force: true });
  await cp(from, partial, { recursive: true, verbatimSymlinks: true });
  await rename(partial, to);
}

/**
 * Starts today's version of the playbook in `at`, `playbook` as it is, unless it was last changed today: its
 * PLAYBOOK.md and playbook.json are kept in versions/<version>/ (written into `into`'s versions/, `at`'s by default),
 * and the playbook as returned has the next version, changed today; `force` starts one even then (a maker's update is
 * a version of its own). With `files`, a change that replaces its files/, the files/ the last version ended with are
 * kept there too, once.
 */
async function startVersion(at: string, playbook: Playbook, { files = false, force = false, into = at }: { files?: boolean; force?: boolean; into?: string } = {}): Promise<Playbook> {
  const started = playbook.updated === today() && !force ? playbook : { ...playbook, version: playbook.version + 1, updated: today() };
  // The version that ended before today's: kept only where the playbook is older than today.
  const ended = started === playbook ? playbook.version - 1 : playbook.version;
  const kept = join(into, VERSIONS, String(ended));
  if (started !== playbook && !(await exists(kept))) {
    await mkdir(join(into, VERSIONS), { recursive: true });
    const partial = `${kept}.partial`;
    await rm(partial, { recursive: true, force: true });
    await mkdir(partial);
    await writeFile(join(partial, PLAYBOOK_MD), await playbookMdOf(at));
    await cp(join(at, PLAYBOOK_JSON), join(partial, PLAYBOOK_JSON));
    await rename(partial, kept);
  }
  if (files && (await exists(kept)) && !(await exists(join(kept, 'files'))) && (await exists(join(at, 'files')))) await copyFolder(join(at, 'files'), join(kept, 'files'));
  return started;
}

/** Drops the oldest of a playbook's versions beyond VERSIONS_KEPT. */
async function pruneVersions(folder: string): Promise<void> {
  const versions = await playbookVersions(folder);
  for (const old of versions.slice(0, Math.max(0, versions.length - VERSIONS_KEPT))) await rm(join(folder, VERSIONS, String(old)), { recursive: true, force: true });
}

/** A playbook's history with `note` in today's line of its version: a line of its own, or joined to the one there. */
function noted(playbook: Playbook, note: string, project: string): Playbook['history'] {
  const said = note.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!said) return playbook.history;
  const last = playbook.history[playbook.history.length - 1];
  if (last && last.date === today() && last.version === playbook.version) {
    const joined = last.note.includes(said) ? last.note : `${last.note} ${said}`.slice(0, 1000);
    return [...playbook.history.slice(0, -1), { ...last, note: joined, project: last.project || project }];
  }
  return [...playbook.history, { version: playbook.version, date: today(), project, note: said }];
}

/** One of My playbooks as a change finds it: its playbook.json and PLAYBOOK.md. */
export interface PlaybookNow {
  playbook: Playbook;
  md: string;
}

/**
 * What a change makes of a playbook, or null for nothing: its new PLAYBOOK.md and playbook.json (neither may be left
 * out), `files` for a change that replaces its files/, and `write` for what it writes besides (a cover, files/),
 * run once today's version has kept the last one's.
 */
/** What a change makes of a playbook; `fresh` starts a new version even on the day of the last change, keeping this one. */
export type PlaybookChanged = { md?: string; playbook?: Playbook; files?: true; fresh?: true; write?(at: string): Promise<void> } | null;

/**
 * Changes one of My playbooks, its folder `at`: the one way its text, fields or files are written once it exists
 * (ADR 0054). As its one writer (withPlaybookLock), it reads the playbook, asks `change` what to make of it, starts
 * today's version if the last change was on an earlier day, writes each file whole and adds `note` to today's line of
 * its history. Answers the playbook as it now is.
 */
export async function changePlaybook(at: string, note: string, change: (now: PlaybookNow) => PlaybookChanged | Promise<PlaybookChanged>, project = ''): Promise<PlaybookNow> {
  const folder = basename(at);
  return withPlaybookLock(at, async () => {
    const now: PlaybookNow = { playbook: await readPlaybook(at, folder, 'mine'), md: await playbookMdOf(at) };
    const changed = await change(now);
    if (!changed) return now;
    const md = changed.md ?? now.md;
    const started = await startVersion(at, now.playbook, { files: !!changed.files, force: !!changed.fresh });
    const base = changed.playbook ?? now.playbook;
    if (md !== now.md) await writePlaybookMd(at, md);
    await changed.write?.(at);
    const playbook: Playbook = { ...base, folder, version: started.version, updated: started.updated, origin: base.origin.from === 'mine' ? { ...base.origin, version: started.version } : base.origin };
    const written = { ...playbook, history: noted(playbook, note, project) };
    await writePlaybook(at, written);
    await pruneVersions(at);
    return { playbook: written, md };
  });
}

/** One of My playbooks named by `source`, refused for a built-in one, which is the Studio's. */
async function myPlaybookAt(source: PlaybookSource, library: string): Promise<string> {
  if (!('folder' in source)) throw new Error("A built-in playbook is the Studio's: start a film from it, and your rules and lessons go to its copy in My playbooks.");
  return (await playbookAt(source, library)).folder;
}

/** The PLAYBOOK.md of one of My playbooks, changed by `change` (changePlaybook). */
async function changePlaybookMd(source: PlaybookSource, library: string, note: string, change: (text: string) => string): Promise<PlaybookTexts> {
  await changePlaybook(await myPlaybookAt(source, library), note, ({ md }) => {
    const changed = change(md);
    return changed === md ? null : { md: changed };
  });
  return playbookTexts(source, library);
}

/** Writes chapter `heading` of a playbook's PLAYBOOK.md. */
export async function writePlaybookChapter(source: PlaybookSource, heading: unknown, text: unknown, library = playbookLibrary()): Promise<PlaybookTexts> {
  if (typeof heading !== 'string' || !heading.trim()) throw new Error('Name the chapter to write.');
  if (typeof text !== 'string' || text.length > TEXT_MOST) throw new Error(`The text is longer than ${TEXT_MOST / 1024} KB.`);
  const problem = chapterTextProblem(text);
  if (problem) throw new Error(problem);
  return changePlaybookMd(source, library, `Wrote ${heading.trim()}.`, (playbookMd) => writeChapter(playbookMd, heading, text));
}

/** Promotes or dismisses lesson `heading` of a playbook's PLAYBOOK.md (playbook-md.ts decideLesson). */
export async function decidePlaybookLesson(source: PlaybookSource, heading: unknown, decision: unknown, library = playbookLibrary()): Promise<PlaybookTexts> {
  if (typeof heading !== 'string') throw new Error('Name the lesson.');
  const decided = decision as Partial<{ dismiss: unknown; rule: unknown; to: unknown }> | null;
  const valid: LessonDecision | null =
    decided?.dismiss === true ? { dismiss: true } : typeof decided?.rule === 'string' && typeof decided.to === 'string' && decided.rule.length <= 4096 ? { rule: decided.rule, to: decided.to } : null;
  if (!valid) throw new Error('Promote the lesson with its rule and chapter, or dismiss it.');
  const note = 'dismiss' in valid ? `Dismissed the lesson ${heading}.` : `Made the lesson ${heading} a rule in ${valid.to}.`;
  return changePlaybookMd(source, library, note, (playbookMd) => decideLesson(playbookMd, heading, valid));
}

/** Adds `bullet` (playbook-md.ts ruleBullet) to the House rules of the playbook in `at`; nothing where it is there already. */
export function addPlaybookRule(at: string, bullet: string, project = ''): Promise<PlaybookNow> {
  return changePlaybook(at, `Added a rule: ${bullet.replace(/^- /, '')}`, ({ md }) => {
    const ruled = addRule(md, bullet);
    return ruled === md ? null : { md: ruled };
  }, project);
}

/** Takes rule line `rule` out of the House rules of one of My playbooks, if it is still there; whether it was. */
export async function undoPlaybookRule(folder: unknown, rule: unknown, library = playbookLibrary()): Promise<boolean> {
  if (typeof folder !== 'string' || !FOLDER.test(folder) || typeof rule !== 'string' || !rule.trim()) throw new Error('Name the playbook and the rule.');
  let removed = false;
  await changePlaybook(join(library, folder), `Took back a rule: ${rule.trim().replace(/^- /, '')}`, ({ md }) => {
    const without = removeRule(md, rule);
    removed = without !== null;
    return without === null ? null : { md: without };
  });
  return removed;
}

/** Adds a lesson to the playbook in `at` (playbook-md.ts addLesson): the person's note, read by no agent. */
export function addPlaybookLesson(at: string, lesson: { title: string; text: string; rule?: string }, project = '', title = project): Promise<PlaybookNow> {
  return changePlaybook(at, `A lesson: ${lesson.title}`, ({ md }) => ({ md: addLesson(md, lesson, title) }), project);
}

/**
 * Checks a change of chapter `heading` an agent proposes: neither House rules (add_rule) nor Lessons (add_lesson), and
 * text that stays in its chapter. Answers the chapter's text as it is now, against which the person is asked.
 */
export function proposedChapter(md: string, heading: string, text: string): string {
  checkChapterName(heading);
  if (heading.trim().toLowerCase() === HOUSE_RULES.toLowerCase()) throw new Error('House rules take a rule at a time: use add_rule.');
  if (heading.trim().toLowerCase() === LESSONS.toLowerCase()) throw new Error('Lessons are the person\'s notes: use add_lesson.');
  if (text.length > TEXT_MOST) throw new Error(`The text is longer than ${TEXT_MOST / 1024} KB.`);
  const problem = chapterTextProblem(text);
  if (problem) throw new Error(problem);
  const was = chapterBody(md, heading);
  if (was.trim() === text.trim()) throw new Error(`The chapter ${heading.trim()} already says that.`);
  return was;
}

/**
 * Writes chapter `heading` of the playbook in `at` as the person approved it, against `was`, its text when they were
 * asked: refused, and nothing written, where it changed since.
 */
export function writeProposedChapter(at: string, heading: string, was: string, text: string, note: string, project = ''): Promise<PlaybookNow> {
  return changePlaybook(at, note || `Changed ${heading.trim()}.`, ({ md }) => {
    if (chapterBody(md, heading) !== was) throw new Error(`The chapter ${heading.trim()} changed while the person was asked: read the playbook again and propose the change against it.`);
    return { md: writeChapter(md, heading, text) };
  }, project);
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

<!-- What to check when reviewing a film against this playbook. -->
`;

const projectName = (dir: string): string => normalize(dir).split(sep).filter(Boolean).pop() ?? dir;
const exists = (path: string) => stat(path).then(() => true, () => false);

async function markOrigin(dir: string, origin: ProjectOrigin): Promise<void> {
  await mkdir(join(dir, STATE_DIR), { recursive: true });
  await writeFile(originFile(dir), `${JSON.stringify(origin, null, 2)}\n`);
}

/** What a playbook is saved as: its name, and what a draft gave it (savePlaybook); each left out takes the project's. */
export interface SaveAs {
  name: string;
  summary?: string;
  /** Its PLAYBOOK.md; the project's own, or a scaffold, where there is none. */
  markdown?: string;
  needs?: unknown;
  /** The project's files it keeps, by their path; all of playbookFiles' where left out. film.tsx is always among them. */
  keep?: unknown;
  /** The project's folders each film fills with its own: left out now and at every update. */
  leave?: unknown;
}

const NAME_MOST = 80;
const SUMMARY_MOST = 300;

/** A playbook's name: one line, at most NAME_MOST characters, with a letter or a digit in it. */
function playbookName(value: unknown): string {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (!name) throw new Error('A playbook needs a name.');
  if (name.length > NAME_MOST) throw new Error(`A playbook's name is at most ${NAME_MOST} characters.`);
  playbookSlug(name);
  return name;
}

/** A list of project paths from a draft: strings each, as projectPath takes them, once each. */
function projectPaths(value: unknown, what: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((path) => typeof path !== 'string')) throw new Error(`${what} is a list of paths in the project.`);
  return [...new Set(value.map((path: string) => projectPath(path.replace(/[\\/]+$/, ''))))];
}

/** The project's folders to leave out of a playbook, each there in the project. */
async function leftFolders(dir: string, value: unknown): Promise<string[]> {
  const leave = projectPaths(value, 'leave');
  for (const path of leave) if (!(await lstat(join(dir, path)).catch(() => null))) throw new Error(`"${path}" names nothing in the project to leave out.`);
  return leave;
}

/** The files a playbook keeps of the project: `keep`, each one of playbookFiles', or all of them; film.tsx always. */
function keptFiles(files: string[], keep: unknown): string[] {
  if (keep === undefined) return files;
  const chosen = projectPaths(keep, 'keep');
  const there = new Set(files);
  for (const path of chosen) if (!there.has(path)) throw new Error(`"${path}" is not a file the playbook can keep: name the project's own files, as film.tsx, outside its dot-folders, renders, builds and the folders it leaves.`);
  if (!chosen.includes(FILM)) chosen.push(FILM);
  return chosen.sort();
}

/**
 * The folders a playbook leaves and the files it keeps, made whole for the film a new project starts from: every file
 * its build reaches from film.tsx (the code and media it imports) is kept, and a folder left to each film that holds
 * one is kept rather than left (its fonts, say). What the build does not reach keeps its choice, as a series' folder
 * each episode fills; omitted episode clips and sounds get placeholders in the staged copy.
 */
async function withImports(dir: string, leave: string[], keep: unknown): Promise<{ leave: string[]; found: Awaited<ReturnType<typeof playbookFiles>>; files: string[] }> {
  const everything = await playbookFiles(dir, []);
  const reached = await bundled(dir, new Set([...everything.files, ...everything.left]));
  for (const path of reached) {
    if (path.startsWith('media/') && EPISODE_AV.test(path) && leave.some((folder) => path === folder || path.startsWith(folder + '/'))) reached.delete(path);
  }
  for (;;) {
    const found = await playbookFiles(dir, leave);
    const needed = leave.filter((folder) => [...reached].some((path) => path === folder || path.startsWith(`${folder}/`)));
    if (needed.length) {
      leave = leave.filter((folder) => !needed.includes(folder));
      continue;
    }
    const files = [...new Set([...keptFiles(found.files, keep), ...[...reached].filter((path) => found.files.includes(path))])].sort();
    return { leave, found, files };
  }
}

/** The project's files film.tsx's build reaches through its relative imports, film.tsx among them. */
async function bundled(dir: string, all: Set<string>): Promise<Set<string>> {
  const reached = new Set<string>([FILM]);
  const next = [FILM];
  for (let from = next.pop(); from !== undefined; from = next.pop()) {
    if (!CODE.test(from)) continue;
    const code = ((await textIn(dir, from).catch(() => null)) ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, named] of code.matchAll(CODE_IMPORT)) {
      const at = posix.normalize(posix.join(posix.dirname(from), named!));
      const found = RESOLVED.map((end) => at + end).find((path) => all.has(path));
      if (found && !reached.has(found)) {
        reached.add(found);
        next.push(found);
      }
    }
  }
  return reached;
}

/** A relative import in a film's code: `from './parts/outro'`, `import('./x')`, `require('./x')`. */
const CODE_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)["'](\.{1,2}\/[^"']+)["']/gm;
const RESOLVED = ['', '.tsx', '.ts', '.jsx', '.js', '.mjs', '.json', '.css', '/index.tsx', '/index.ts', '/index.jsx', '/index.js'];

/**
 * Refuses a choice of files to keep whose code imports a file of the project's it leaves out: every film started from
 * it would fail to build. Media are not checked here: `unmet` names those, which each film brings.
 */
async function checkImports(dir: string, files: string[], kept: string[]): Promise<void> {
  const all = new Set(files);
  const keeping = new Set(kept);
  for (const from of kept.filter((path) => CODE.test(path))) {
    const code = ((await textIn(dir, from).catch(() => null)) ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, named] of code.matchAll(CODE_IMPORT)) {
      const at = posix.normalize(posix.join(posix.dirname(from), named!));
      const found = RESOLVED.map((end) => at + end).find((path) => all.has(path));
      if (found && !keeping.has(found) && !FILMS_OWN.test(found)) throw new Error(`${from} imports ${found}, which the playbook would not keep: keep it too, or every film started from it fails to build.`);
    }
  }
}

/** The same need, named twice: one kind and provider and id. */
const sameNeed = (a: PlaybookNeed, b: PlaybookNeed) => a.kind === b.kind && (a.provider ?? '') === (b.provider ?? '') && (a.id ?? '') === (b.id ?? '');

/** A voice named in a film's code, as `<Film voice="minimax:…">`: its provider. A recording is the person's own. */
const VOICE = /\bvoice\s*=\s*\{?\s*["'`]([a-z][a-z0-9-]*):/g;
const CODE = /\.(tsx?|jsx?|mjs)$/i;

/**
 * What a film was made with that the Studio can tell from its files: each voice provider its code names (no voice's
 * own id, which is the person's choice), and Blender where there is a .blend scene. An MCP server leaves nothing in
 * the files that names it: the agent, which used it, names it in its draft.
 */
export async function inferNeeds(dir: string): Promise<PlaybookNeed[]> {
  const { files, left } = await playbookFiles(dir);
  const needs: PlaybookNeed[] = [];
  const add = (need: PlaybookNeed) => !needs.some((had) => sameNeed(had, need)) && needs.push(need);
  for (const file of files.filter((path) => CODE.test(path))) {
    const code = (await textIn(dir, file).catch(() => null)) ?? '';
    for (const [, provider] of code.matchAll(VOICE)) if (provider !== 'recording') add({ kind: 'voice', provider, why: 'Its narration is spoken with it.' });
  }
  if ([...files, ...left].some((path) => path.toLowerCase().endsWith('.blend'))) add({ kind: 'app', id: 'blender', why: 'Its 3D scenes are made in Blender.' });
  return needs;
}

/**
 * The draft of a playbook an agent made of the film in `dir` (`draft_playbook`), checked and made whole for the
 * person's panel: the needs the Studio reads from the film added to the agent's, the files it would keep with their
 * sizes, and those too large to. Refused, for the agent to put right, where any part is not one the film can save.
 */
export async function draftFor(dir: string, raw: Record<string, unknown>): Promise<PlaybookDraftView> {
  // Unnamed, a playbook is named for the film it is made of: its title, else its folder.
  const named = typeof raw.name === 'string' && raw.name.trim() ? raw.name : ((await readTitle(dir).catch(() => undefined)) ?? basename(dir));
  const name = playbookName(named);
  const summary = typeof raw.summary === 'string' ? raw.summary.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MOST) : '';
  const markdown = typeof raw.markdown === 'string' ? raw.markdown : '';
  if (!markdown.trim()) throw new Error('markdown is the playbook\'s PLAYBOOK.md, its chapters written for this kind of film.');
  if (Buffer.byteLength(markdown) > PLAYBOOK_MD_BYTES) throw new Error(`markdown is at most ${PLAYBOOK_MD_BYTES / 1024} KB: say each chapter shorter.`);
  // The media the kept code names are kept too, unless too large to: a film started from the playbook builds with them
  // from its first moment, and replaces them with its own as its Inputs say.
  const { leave, found, files: keep } = await withImports(dir, await leftFolders(dir, raw.leave), raw.keep);
  const { files, left } = found;
  await checkImports(dir, files, keep);
  const needs = playbookNeeds(raw.needs);
  for (const need of await inferNeeds(dir)) if (!needs.some((had) => sameNeed(had, need))) needs.push(need);
  const sized = await Promise.all(files.map(async (path) => ({ path, bytes: (await stat(join(dir, path))).size })));
  const origin = await projectPlaybook(dir);
  return {
    id: randomUUID(),
    draft: { name, summary, markdown, needs: needs.slice(0, 20), keep, leave },
    files: sized,
    tooLarge: left,
    ...(origin ? { from: origin.name ?? origin.folder ?? origin.id } : {}),
  };
}

/**
 * Saves a project as a new playbook of the person's own (`as`, a draft or just a name): the files it keeps, its
 * PLAYBOOK.md, needs and the folders each film fills itself, at version 1 under an id of its own. The folder is
 * written whole or not at all, and no file of the film's is changed: the project then counts as made from it, unless
 * `stay` keeps one made from another playbook with that one.
 */
export async function savePlaybook(dir: string, as: SaveAs, library = playbookLibrary(), stay = false): Promise<{ playbook: Playbook; left: string[]; unmet: string[] }> {
  const name = playbookName(as.name);
  const summary = typeof as.summary === 'string' ? as.summary.replace(/\s+/g, ' ').trim().slice(0, SUMMARY_MOST) : '';
  const slug = playbookSlug(name);
  if (await lstat(join(library, slug)).catch(() => null)) throw new Error(`A playbook called "${slug}" is there already: update it, or choose another name.`);
  const chosen = await leftFolders(dir, as.leave);
  if (!(await exists(join(dir, STATE_DIR, COVER)))) throw new Error('The film has no cover yet: it is taken once the film builds. Wait for the preview, then save it again.');
  if (!(await exists(join(dir, FILM)))) throw new Error(`The project has no ${FILM}: a playbook starts every film from its own.`);
  const { leave, found, files } = await withImports(dir, chosen, as.keep);
  if (!found.files.includes(FILM)) throw new Error(`The project has no ${FILM} to start a film from.`);
  await checkImports(dir, found.files, files);
  // The code and other files the person left out are this film's own: left out at every later form, as the folders
  // each film fills are (pictures, clips and sounds new to the playbook always are).
  const kept = new Set(files);
  const own = found.files.filter((path) => !kept.has(path) && !FILMS_OWN.test(path));
  if (as.markdown !== undefined && !as.markdown.trim()) throw new Error('A playbook needs its PLAYBOOK.md: write at least its Brief.');
  const playbookMd = as.markdown ?? (await playbookMdIn(dir)) ?? playbookMdScaffold(name);
  if (Buffer.byteLength(playbookMd) > PLAYBOOK_MD_BYTES) throw new Error(`A PLAYBOOK.md is at most ${PLAYBOOK_MD_BYTES / 1024} KB.`);
  const partial = join(library, `.${slug}-${process.pid}`);
  await rm(partial, { recursive: true, force: true });
  try {
    for (const file of files) {
      await mkdir(dirname(join(partial, 'files', file)), { recursive: true });
      await cp(join(dir, file), join(partial, 'files', file));
    }
    const staged = join(partial, 'files');
    const unmet = await fillEpisodeMedia(dir, staged);
    await builds(staged);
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
      needs: playbookNeeds(as.needs),
      origin: { from: 'mine', id, version: 1 },
      updated: today(),
      history: [{ version: 1, date: today(), project: projectName(dir), note: 'Saved as a playbook.' }],
      leave: [...leave, ...own],
      cover: COVER,
    };
    await writePlaybook(partial, playbook);
    await mkdir(library, { recursive: true });
    await rename(partial, join(library, slug));
    // The project now counts as made from it, and reads its PLAYBOOK.md there; one kept with its own playbook stays.
    if (!stay || !(await projectPlaybook(dir))) await markOrigin(dir, { from: 'mine', id, name, version: 1, folder: slug });
    return { playbook, left: found.left, unmet };
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
}

/** Only stand in for actual project files, never a typo or an arbitrary path from source text. */
async function fillEpisodeMedia(dir: string, staged: string): Promise<string[]> {
  const paths = [...new Set((await missingMedia(staged)).map(({ path }) => path))].sort();
  if (!paths.some((path) => EPISODE_AV.test(path))) return paths;
  const { files, left } = await playbookFiles(dir);
  const available = new Set([...files, ...left]);
  const samples = new Map<string, string>();
  for (const path of paths) {
    const ext = EPISODE_AV.exec(path)?.[1]?.toLowerCase();
    if (!ext || !available.has(path)) continue;
    const target = join(staged, path);
    await mkdir(dirname(target), { recursive: true });
    const sample = samples.get(ext);
    if (sample) {
      await cp(sample, target);
      continue;
    }
    const video = /^(mp4|mov|m4v|webm|mkv)$/.test(ext);
    const source = video ? 'color=c=0x222938:s=320x180:r=2,drawgrid=w=40:h=40:t=1:c=0x40495b' : 'anullsrc=r=24000:cl=mono';
    await runFfmpeg(ffmpegPath(), ['-f', 'lavfi', '-i', source, '-t', '1', '-metadata', `comment=${PLACEHOLDER_TAG}`, target]);
    if (!(await isPlaceholder(target))) throw new Error(`Could not mark ${path} for replacement.`);
    samples.set(ext, target);
  }
  return paths;
}

/** Report the real build errors, not unrelated paths mentioned in the film. */
async function builds(files: string): Promise<void> {
  const output = join(tmpdir(), `oms-playbook-check-${process.pid}-${randomUUID()}`);
  try {
    const result = await buildFilmOnce(files, output);
    if (result.ok) return;
    throw new Error(`A film started from this playbook would not build, so it was not saved:\n${result.errors.slice(0, 3).join('\n')}`);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}

/** Media a film brings of its own: pictures, clips and sounds new to its playbook stay with the film. Fonts are form. */
const FILMS_OWN = /\.(png|jpe?g|gif|webp|avif|svg|mp4|m4v|mov|webm|mkv|mp3|wav|m4a|aac|ogg|flac)$/i;

/** What taking the film in `dir`'s form would do to its playbook's files/, the files sorted as `takeForm` takes them. */
async function formOf(dir: string, library: string): Promise<{ folder: string; playbook: Playbook; changes: FormChanges; take: string[] } | null> {
  const found = await originPlaybook(dir, library).catch(() => null);
  if (!found?.origin.folder) return null;
  const { files } = await playbookFiles(dir, found.playbook.leave ?? []);
  const had = new Map((await filesUnder(join(found.folder, 'files'))).map((file) => [file.path, file.bytes]));
  // A replacement under the same name is still episode footage, never a shared asset.
  for (const path of had.keys()) if (await isPlaceholder(join(found.folder, 'files', path))) had.delete(path);
  const changes: FormChanges = { name: found.playbook.name, changed: [], added: [], removed: [], left: [] };
  const take: string[] = [];
  for (const path of files) {
    const bytes = had.get(path);
    if (bytes === undefined) {
      (FILMS_OWN.test(path) ? changes.left : changes.added).push(path);
      if (!FILMS_OWN.test(path)) take.push(path);
      continue;
    }
    take.push(path);
    const mine = join(dir, path);
    if ((await stat(mine)).size !== bytes || !(await readFile(mine)).equals(await readFile(join(found.folder, 'files', path)))) changes.changed.push(path);
  }
  const taking = new Set(files);
  for (const path of had.keys()) if (!taking.has(path)) changes.removed.push(path);
  return { folder: found.folder, playbook: found.playbook, changes, take };
}

/** What taking the film in `dir`'s form would change in its playbook's files/; null where it has none, or nothing would. */
export async function formChanges(dir: string, library = playbookLibrary()): Promise<FormChanges | null> {
  const form = await formOf(dir, library);
  if (!form) return null;
  const { changed, added, removed } = form.changes;
  return changed.length || added.length || removed.length ? form.changes : null;
}

/**
 * Makes the film in `dir`'s files its playbook's files/ (*Start every film from this one's form*): its kept files, but
 * the media new to the playbook, which are the film's own. Through changePlaybook, so the files/ it replaces stay in
 * the version that ends. No file of the film's is changed.
 */
export async function takeForm(dir: string, library = playbookLibrary(), shown?: FormChanges): Promise<Playbook> {
  const form = await formOf(dir, library);
  if (!form) throw new Error('This film was not made from one of My playbooks.');
  const { changed, added, removed } = form.changes;
  if (!changed.length && !added.length && !removed.length) throw new Error(`The film's form is ${form.playbook.name}'s already.`);
  // What the person said yes to, and nothing else: a film changed since they were shown it is shown again.
  if (shown && JSON.stringify(shown) !== JSON.stringify(form.changes)) throw new Error('The film changed since you were shown what would change: try again.');
  const { playbook } = await changePlaybook(form.folder, `Took the form of ${projectName(dir)}.`, () => ({
    files: true,
    write: (at) =>
      replaceFiles(at, async (next) => {
        for (const file of form.take) {
          await mkdir(dirname(join(next, file)), { recursive: true });
          await cp(join(dir, file), join(next, file));
        }
        await fillEpisodeMedia(dir, next);
      }),
  }), projectName(dir));
  return playbook;
}

/** Replaces the files/ of the playbook in `at` with a folder `fill` makes whole beside it, keeping the old on failure. */
async function replaceFiles(at: string, fill: (next: string) => Promise<void>): Promise<void> {
  const next = join(at, '.files.next');
  const old = join(at, '.files.old');
  await rm(next, { recursive: true, force: true });
  await rm(old, { recursive: true, force: true });
  await mkdir(next);
  await fill(next);
  const had = await rename(join(at, 'files'), old).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    },
  );
  try {
    await rename(next, join(at, 'files'));
  } catch (error) {
    // The playbook keeps the files it had rather than none.
    if (had) await rename(old, join(at, 'files'));
    throw error;
  }
  await rm(old, { recursive: true, force: true });
}

/**
 * Takes one of My playbooks back to kept version `version` (**Go back to this**), as a version of its own through
 * changePlaybook, so what it goes back from is kept too: that version's chapters, names, summary, needs and what it
 * leaves to each film, and its files/ (those of the first version from it on that kept them, else the files/ it has,
 * which no version since changed). Its id, origin, history, cover, example and lessons stay as they are.
 */
export async function revertPlaybook(folder: string, version: number, library = playbookLibrary()): Promise<Playbook> {
  if (!FOLDER.test(folder)) throw new Error('Choose one of My playbooks.');
  const at = join(library, folder);
  const versions = await playbookVersions(at);
  if (!Number.isInteger(version) || !versions.includes(version)) throw new Error('The playbook does not keep that version.');
  const kept = join(at, VERSIONS, String(version));
  const { playbook } = await changePlaybook(at, `Went back to version ${version}.`, async ({ playbook, md }) => {
    const was = await readPlaybook(kept, folder, 'mine');
    let files: string | undefined;
    for (const later of versions.filter((v) => v >= version)) {
      if (await exists(join(at, VERSIONS, String(later), 'files'))) {
        files = join(at, VERSIONS, String(later), 'files');
        break;
      }
    }
    const { name_zh: _name, summary_zh: _summary, seconds: _seconds, ...rest } = playbook;
    const back: Playbook = {
      ...rest,
      name: was.name,
      summary: was.summary,
      needs: was.needs,
      leave: was.leave,
      ...(was.name_zh ? { name_zh: was.name_zh } : {}),
      ...(was.summary_zh ? { summary_zh: was.summary_zh } : {}),
      ...(was.seconds === undefined ? {} : { seconds: was.seconds }),
    };
    const from = files;
    return {
      md: withLessonsOf((await textIn(kept, PLAYBOOK_MD)) ?? '', md),
      playbook: back,
      // The version it has now is kept, to come back to, even when it was changed today.
      fresh: true,
      ...(from ? { files: true as const, write: (to: string) => replaceFiles(to, (next) => cp(from, next, { recursive: true, verbatimSymlinks: true })) } : {}),
    };
  });
  return playbook;
}

/** A built-in's editable copy may have been renamed. Use that same copy for both naming and contents. */
async function filmSource(source: PlaybookSource, library: string): Promise<PlaybookSource> {
  if (!('from' in source)) return source;
  const copy = (await listPlaybooks(library)).find(t => t.origin.from === 'builtin' && t.origin.id === source.id);
  return copy ? { folder: copy.folder } : source;
}

/**
 * Makes a new project in `dir` from a playbook: its files, and the record of the playbook it is made from, whose
 * PLAYBOOK.md every agent reads from the playbook's folder. The folder is empty or new, or (`made`) one the Studio has just made a project in, holding only its state.
 */
export async function newFromPlaybook(source: PlaybookSource, dir: string, library = playbookLibrary(), made = false): Promise<Playbook> {
  if (!made) await requireEmpty(dir);
  // A film's playbook is always one in My playbooks: a built-in one is copied there the first time, and every later
  // film reads the copy, so what the person changes in it reaches every film made from it.
  source = await filmSource(source, library);
  if ('from' in source) source = { folder: await materialise((await playbookAt(source, library)).playbook, library, projectName(dir)) };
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
  throw new Error(`The playbook this project was made from (${origin.name ?? origin.folder ?? origin.id}) is not in My playbooks.`);
}

/**
 * What settlePlaybook did to a project's playbook: took one in (a built-in one, or the one its film file carried),
 * updated one here to the version the film carried, or found none of its id here, so the film waits for it, named.
 */
export type PlaybookSettled = { imported: string } | { updated: string } | { waiting: string } | null;

/** What settlePlaybook asks the person before installing the playbook a film file carried, or updating theirs to it. */
export type CarriedAsk = (asked: { action: 'link'; name: string } | { action: 'install'; name: string } | { action: 'update'; name: string; here: number; incoming: number }) => Promise<boolean>;

/**
 * A travelling id identifies a candidate, not permission to read a local series. Imported folders may also carry a
 * foreign folder hint. Discard it before lookup: even a failed lookup or cancelled dialog leaves the film detached.
 */
export async function settlePlaybook(dir: string, ask: CarriedAsk = async () => false, library = playbookLibrary(), studio?: string, external = false): Promise<PlaybookSettled> {
  const origin = await projectPlaybook(dir);
  if (external && origin?.folder) {
    delete origin.folder;
    await markOrigin(dir, origin);
  }
  const carriedFile = join(dir, CARRIED_PLAYBOOK);
  const settled = async (folder?: string): Promise<void> => {
    if (origin && folder) await markOrigin(dir, { from: origin.from, id: origin.id, ...(origin.name ? { name: origin.name } : {}), version: origin.version, folder });
    await rm(carriedFile, { force: true });
  };
  if (!origin) return settled().then(() => null);
  const attached = origin.folder && FOLDER.test(origin.folder) ? await readPlaybook(join(library, origin.folder), origin.folder, 'mine').catch(() => null) : null;
  if (attached?.id === origin.id) return settled().then(() => null);
  // Only a playbook of the person's own travels in a film file: the Studio's and the catalog's come from their makers.
  const carried = origin.from === 'mine' ? await carriedIn(carriedFile) : null;
  const here = await playbookWithId(origin.id, library);
  if (here && !(await ask({ action: 'link', name: here.name }))) return wait(dir, origin);
  if (carried) {
    const peeked = await peekPlaybook(carried, library);
    if (peeked.id !== origin.id) throw new Error(`The playbook this film file carries (${peeked.name}) is not the one the film was made from.`);
    if (!here) {
      if (!(await ask({ action: 'install', name: peeked.name }))) return wait(dir, origin);
      await settled((await installPlaybook(carried, 'mine', library, studio)).folder);
      return { imported: peeked.name };
    }
    if (peeked.version > here.version && (await ask({ action: 'update', name: here.name, here: here.version, incoming: peeked.version }))) {
      await settled((await installPlaybook(carried, 'mine', library, studio, 'update')).folder);
      return { updated: here.name };
    }
  }
  if (here) return settled(here.folder).then(() => null);
  if (origin.from === 'builtin' && BUILTIN_IDS.includes(origin.id as never)) {
    const copy = (await listPlaybooks(library)).find((t) => t.origin.from === 'builtin' && t.origin.id === origin.id);
    const builtin = (await playbookAt({ from: 'builtin', id: origin.id }, library)).playbook;
    if (!(await ask({ action: 'link', name: copy?.name ?? builtin.name }))) return wait(dir, origin);
    const name = copy?.folder ?? (await materialise(builtin, library, projectName(dir)));
    await markOrigin(dir, { from: 'builtin', id: origin.id, name: builtin.name, version: origin.version, folder: name });
    await settled();
    return copy ? null : { imported: builtin.name };
  }
  return wait(dir, origin);
}

/** The playbook a film file carried, as its .omp's bytes; null where there is none, refused where it is no plain file of a .omp's size. */
async function carriedIn(file: string): Promise<Buffer | null> {
  const found = await lstat(file).catch(() => null);
  if (!found) return null;
  if (!found.isFile() || found.size > OMP_MOST) throw new Error(`The playbook this film carries is not a playbook file of at most ${OMP_MOST / 1024 / 1024} MB, so it was not read.`);
  return readFile(file);
}

/** A film whose playbook is not here: named without a folder, so it is attached when a playbook of its id arrives. */
async function wait(dir: string, origin: ProjectOrigin): Promise<PlaybookSettled> {
  const { folder: _folder, ...named } = origin;
  if (origin.folder !== undefined) await markOrigin(dir, named);
  return { waiting: origin.name ?? origin.id };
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
    if (made !== null) await writeBytes(partial, MAKER_MD, made);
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

/** The playbook the project in `dir` was made from, as it is now, for the chip beside its name; null for none. */
/**
 * The playbook the film in `dir` was made from, as its Playbook tab shows it (what the Studio adds, needs and earlier
 * films, aside): its rules, its lessons waiting, and the film's film.md; null for a film of no playbook here.
 */
export async function playbookStatus(dir: string, library = playbookLibrary()): Promise<Omit<PlaybookStatus, 'needs' | 'films'> | null> {
  const found = await originPlaybook(dir, library).catch(() => null);
  if (!found) return null;
  const md = await playbookMdOf(found.folder);
  // As settledIn: a film.md that is a link is not followed.
  const filmMd = (await lstat(join(dir, FILM_MD)).catch(() => null))?.isFile() ? (await readFile(join(dir, FILM_MD), 'utf8').catch(() => '')).slice(0, READ_MOST) : '';
  return {
    playbook: found.playbook,
    mine: !!found.origin.folder,
    rules: houseRules(md).map((text) => ({ text, lit: false })),
    lessons: parsePlaybookMd(md).lessons.filter((lesson) => lesson.status === 'new').length,
    filmMd,
  };
}

/**
 * Changes a rule of the House rules of the playbook the film in `dir` was made from, in My playbooks: adds rule `now`
 * where `was` is null, removes `was` where `now` is null, else writes `was` as `now` in its place (changePlaybook).
 */
export async function editFilmRule(dir: string, was: unknown, now: unknown, library = playbookLibrary()): Promise<void> {
  const found = await filmPlaybook(dir, library);
  if (!found?.folder) throw new Error("This film's playbook is not in My playbooks: start a film from it, and its rules are yours to change.");
  const old = typeof was === 'string' ? was : null;
  const bullet = typeof now === 'string' ? ruleBullet(now) : null;
  if (!old && !bullet) throw new Error('Write the rule.');
  const project = projectName(dir);
  await changePlaybook(
    found.folder,
    bullet ? (old ? `Changed a rule: ${bullet.slice(2)}` : `A rule: ${bullet.slice(2)}`) : `Removed a rule: ${old!.replace(/^\s*[-*]\s+/, '')}`,
    ({ md }) => {
      const changed = !old ? addRule(md, bullet!) : bullet ? editRule(md, old, bullet) : removeRule(md, old);
      if (changed === null) throw new Error('That rule is no longer in the House rules: someone changed them since.');
      return changed === md ? null : { md: changed };
    },
    project,
  );
}

/** Where a film keeps its agent's check against its playbook's Checklist (`checklist`), in its state. */
export const CHECKLIST_FILE = 'checklist.json';
/** Most items a checklist keeps, and characters each item and note. */
const CHECKLIST_MOST = 50;
const CHECKLIST_CHARS = 500;
/** An item as compared: its words, whatever their case or spacing. */
const itemKey = (item: string) => item.replace(/^\s*[-*]\s+(\[[ xX]\]\s+)?/, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The items of a playbook's Checklist chapter, one bullet each, in its words. */
const checklistItems = (md: string): string[] =>
  chapterOf(md, CHECKLIST)
    .split('\n')
    .filter((line) => /^\s*[-*]\s+\S/.test(line))
    .map((line) => line.replace(/^\s*[-*]\s+(\[[ xX]\]\s+)?/, '').trim());

/**
 * Keeps an agent's check of the film in `dir` against its playbook's Checklist (`checklist`): each item with whether
 * the film meets it and what the agent saw, in .oms/checklist.json, which the playbook panel shows beside the item.
 */
export async function writeChecklist(dir: string, raw: unknown, revision: string, library = playbookLibrary()): Promise<string> {
  const found = await filmPlaybook(dir, library).catch(() => null);
  const items = found?.folder ? checklistItems(found.md) : [];
  if (!items.length) return 'This film\'s playbook has no Checklist chapter with items to check.';
  if (!Array.isArray(raw) || !raw.length) throw new Error('Give each Checklist item with whether the film meets it.');
  const checked: ChecklistItem[] = raw.slice(0, CHECKLIST_MOST).map((entry) => {
    const { item, ok, note } = (entry ?? {}) as Record<string, unknown>;
    if (typeof item !== 'string' || !item.trim() || typeof ok !== 'boolean') throw new Error('Each item needs its words and ok, true or false.');
    const said = typeof note === 'string' ? note.replace(/\s+/g, ' ').trim().slice(0, CHECKLIST_CHARS) : '';
    return { item: item.trim().slice(0, CHECKLIST_CHARS), ok, ...(said ? { note: said } : {}) };
  });
  const known = new Set(items.map(itemKey));
  const unknown = checked.filter(({ item }) => !known.has(itemKey(item))).map(({ item }) => item);
  const left = items.filter((item) => !checked.some((c) => itemKey(c.item) === itemKey(item)));
  await mkdir(join(dir, STATE_DIR), { recursive: true });
  await writeFile(join(dir, STATE_DIR, `${CHECKLIST_FILE}.partial`), `${JSON.stringify({ revision, items: checked }, null, 2)}\n`);
  await rename(join(dir, STATE_DIR, `${CHECKLIST_FILE}.partial`), join(dir, STATE_DIR, CHECKLIST_FILE));
  const failed = checked.filter(({ ok }) => !ok).length;
  return [
    `Kept your check of ${checked.length} item${checked.length === 1 ? '' : 's'} in the playbook panel${failed ? `, ${failed} not met` : ''}.`,
    unknown.length ? `Not in the Checklist, so not shown: ${unknown.map((item) => `"${item}"`).join(', ')}. Use its words.` : '',
    left.length ? `Not checked: ${left.map((item) => `"${item}"`).join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Only show answers for this revision. Avoid hashing film inputs unless there is a saved check to compare.
 */
export async function filmChecklist(dir: string, revision: () => Promise<string | null>, library = playbookLibrary()): Promise<ChecklistItem[]> {
  const found = await filmPlaybook(dir, library).catch(() => null);
  const items = found?.folder ? checklistItems(found.md) : [];
  if (!items.length) return [];
  // A checklist.json cut short or edited by hand counts as no answer, not as a failure to show the Checklist.
  const record = await readFile(join(dir, STATE_DIR, CHECKLIST_FILE), 'utf8')
    .then((text) => JSON.parse(text) as { revision?: string; items?: ChecklistItem[] })
    .catch(() => null);
  if (!record?.revision || !Array.isArray(record.items) || record.revision !== await revision()) return items.map((item) => ({ item }));
  const kept = record.items;
  return items.map((item) => {
    const check = kept.find((c) => typeof c?.item === 'string' && itemKey(c.item) === itemKey(item));
    return { item, ...(typeof check?.ok === 'boolean' ? { ok: check.ok } : {}), ...(typeof check?.note === 'string' && check.note ? { note: check.note } : {}) };
  });
}

/** Makes the still of the film in `dir` the cover of the playbook it was made from, in My playbooks. */
export async function coverFromFilm(dir: string, library = playbookLibrary()): Promise<Playbook> {
  const found = await originPlaybook(dir, library);
  if (!found?.origin.folder) throw new Error('This project was not made from one of My playbooks.');
  const jpeg = await readFile(join(dir, STATE_DIR, COVER)).catch(() => null);
  if (!jpeg) throw new Error('The film has no cover yet: it is taken once the film builds.');
  return writePlaybookCover(found.origin.folder, jpeg, library, projectName(dir));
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
  /** Its title (film.md's first heading), else its folder's name. */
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
  return Promise.all(made.map(async (p, i) => ({ n: i + 1, name: (await readTitle(p.path).catch(() => undefined)) ?? p.name, date: new Date(when(p)).toISOString().slice(0, 10), settled: await settledIn(p.path), dir: p.path })));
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
const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|mp4|m4v|mov|webm|mkv|mp3|wav|m4a|aac|ogg|flac|ttf|otf|woff2?|glb|gltf|blend|zip|pdf)$/i;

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
 * A new project from a playbook in the Studio's workspace, built-in or of My playbooks: its folder named for the
 * playbook and the day, its title left to the film (docs/prd/film-titles.md).
 */
export async function playbookInWorkspace(workspace: string, source: PlaybookSource, library = playbookLibrary()): Promise<Project> {
  source = await filmSource(source, library);
  const { playbook } = await playbookAt(source, library);
  const project = await createInWorkspace(workspace, { playbook: playbook.name });
  await newFromPlaybook(source, project.path, library, true);
  return titled(projectAt(project.path));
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

/** What sharing the playbook in `folder` would leave out or take in (ShareInfo), with the path of the film to fill from. */
export interface Sharing {
  rules: number;
  lessons: number;
  missing: string[];
  fill?: string;
}

/**
 * What sharing a playbook would leave out or take in: its House rules and lessons, the person's, and the media its
 * files/ name and do not keep, which the film its example plays (exampleSource, from `films`) may have.
 */
export async function sharing(folder: string, films: string[] = []): Promise<Sharing> {
  const md = await playbookMdOf(folder);
  const missing = await unkeptMedia(folder);
  const example = missing.length ? (await exampleSource({ folder: basename(folder) }, films, dirname(folder)).catch(() => null))?.film : undefined;
  const fill = example && (await Promise.all(missing.map((path) => plainFileIn(example, path).then(() => true, () => false)))).every(Boolean) ? example : undefined;
  // House rules written other than as bullets still count as one, since sharing without them leaves them out.
  const rules = houseRules(md).length || (chapterOf(md, 'House rules') ? 1 : 0);
  return { rules, lessons: parsePlaybookMd(md).lessons.length, missing, ...(fill ? { fill } : {}) };
}

/** The media the playbook's files/ name and do not keep, outside the folders it leaves to each film, sorted. */
async function unkeptMedia(folder: string): Promise<string[]> {
  const raw = JSON.parse(await readFile(join(folder, PLAYBOOK_JSON), 'utf8')) as { leave?: unknown };
  const leave = Array.isArray(raw.leave) ? raw.leave.map(String) : [];
  // Playable placeholders travel as-is; sharing must never pull the original footage back in.
  const root = join(folder, 'files');
  const missing = (await mediaImports(root)).map(({ path }) => path).filter((path) => !existsSync(join(root, path)));
  return [...new Set(missing)].filter((path) => !leave.some((left) => path === left || path.startsWith(`${left}/`))).sort();
}

/**
 * A playbook's folder as a .omp's bytes: its playbook.json without what is the person's (origin, history, when it was
 * updated, its example), its PLAYBOOK.md without its lessons and House rules unless `choice` takes them, its cover and
 * its files/, never its versions. A playbook whose files/ name media they do not keep, outside what it leaves to each
 * film, is refused unless `fill`, a film that has them all, fills them into the pack (its folder is never changed).
 * Refused over OMP_MOST, naming its largest files.
 */
export async function packPlaybook(folder: string, choice: Partial<ShareChoice> = {}, fill?: string): Promise<Buffer> {
  const raw = JSON.parse(await readFile(join(folder, PLAYBOOK_JSON), 'utf8')) as Record<string, unknown>;
  const { origin: _origin, history: _history, updated: _updated, coverChosen: _chosen, example: _example, ...kept } = raw;
  const id = TRAVELLING_ID.test(String(kept.id ?? '')) ? String(kept.id) : playbookSlug(String(kept.name ?? 'playbook')).replace(/[^a-z0-9-]/g, '') || 'playbook';
  let md = await playbookMdOf(folder);
  md = choice.lessons ? withoutLessonSources(md) : withoutLessons(md);
  if (!choice.rules) md = withoutRules(md);
  const missing = await unkeptMedia(folder);
  const filled: [string, Buffer][] = [];
  if (fill) for (const path of missing) filled.push([`files/${path}`, await readFile((await plainFileIn(fill, path)).file)]);
  else if (missing.length) throw new Error(`The playbook's files name media they do not keep, so its example would not play for anyone you share it with: ${missing.slice(0, 5).join(', ')}. Fill them from a film made from it (Share… in the Studio, or --fill <film folder>), or leave their folder to each film.`);
  const entries: [string, Buffer][] = [
    [PLAYBOOK_JSON, Buffer.from(`${JSON.stringify({ ...kept, id, version: Number(kept.version) || 1 }, null, 2)}\n`)],
    [PLAYBOOK_MD, Buffer.from(md)],
  ];
  const cover = kept.cover === COVER ? await readFile(join(folder, COVER)).catch(() => null) : null;
  if (!cover) throw new Error('The playbook has no cover: set one on its page before sharing it.');
  entries.push([COVER, cover]);
  const paths = await packedFiles(join(folder, 'files')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const path of paths) entries.push([`files/${path}`, await readFile(join(folder, 'files', path))]);
  entries.push(...filled);
  const bytes = tarOf(entries);
  if (bytes.length > OMP_MOST) {
    const largest = entries.sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([path, data]) => `${path} (${(data.length / 1024 / 1024).toFixed(1)} MB)`);
    throw new Error(`The playbook packs to ${(bytes.length / 1024 / 1024).toFixed(1)} MB, more than ${OMP_MOST / 1024 / 1024} MB: leave its largest media to each film (${largest.join(', ')}).`);
  }
  return bytes;
}

/**
 * The playbook the film in `dir` was made from, as the .omp its film file carries (ADR 0056), its House rules and
 * lessons only as `choice` takes them. Media its files name and do not keep are filled from this film, which has them.
 */
export async function carriedPlaybook(dir: string, choice: Partial<ShareChoice> = {}, library = playbookLibrary()): Promise<Buffer> {
  const found = await filmPlaybook(dir, library);
  if (!found?.folder) throw new Error(found ? `The playbook this film was made from (${found.origin.name ?? found.origin.id}) is not in My playbooks, so it cannot go with the film.` : 'This film was made from no playbook, so it has none to carry.');
  if (found.origin.from !== 'mine') throw new Error(`“${found.playbook.name}” comes with the Studio or from openmotion.studio, so it is not carried: another computer takes it from there.`);
  const missing = await unkeptMedia(found.folder);
  const lacking = (await Promise.all(missing.map((path) => plainFileIn(dir, path).then(() => null, () => path)))).filter((path): path is string => !!path);
  if (lacking.length) throw new Error(`The playbook's files name media that neither they nor this film keep, so it would not play: ${lacking.slice(0, 5).join(', ')}.`);
  return packPlaybook(found.folder, choice, missing.length ? dir : undefined);
}

/** What to do with a playbook file whose id is here already (ADR 0056): make it this one's next version, or keep both. */
export type Known = 'update' | 'both';

/**
 * Installs a playbook from a .omp's bytes into My playbooks, checked as a film file is (relative plain paths, regular
 * files only) and holding nothing but playbook.json, PLAYBOOK.md, cover.jpg and files/.
 * One from the catalog or a built-in source replaces the playbook of the same origin there, keeping the chapters the
 * person changed, its lessons and history (playbook-md.ts makerUpdated). Any other is matched by its id (ADR 0056): a
 * new id is a new playbook with that id; a known one is refused unless `known` says to update it (its next version,
 * keeping the House rules and lessons the file leaves out) or keep both (the incoming one under a new UUID). A
 * playbook asking for a newer Studio than `studio` is refused. Nothing is left behind on failure.
 */
export async function installPlaybook(bytes: Buffer, from: 'catalog' | 'mine', library = playbookLibrary(), studio?: string, known?: Known): Promise<Playbook> {
  return installFiles(await unpackedFiles(bytes, PLAYBOOK_FILE), from, library, studio, known);
}

/** A playbook file's name, id and version, and the playbook of that id here, if any: what to ask before installing it. */
export async function peekPlaybook(bytes: Buffer, library = playbookLibrary()): Promise<{ name: string; id: string; version: number; here?: Playbook }> {
  const incoming = incomingOf(await unpackedFiles(bytes, PLAYBOOK_FILE));
  const here = UUID_ID.test(incoming.id) ? await playbookWithId(incoming.id, library) : undefined;
  return { name: incoming.name, id: incoming.id, version: incoming.version, ...(here ? { here } : {}) };
}

/** The id of a playbook of the person's own, which travels (ADR 0056); a maker's id is never claimed by a playbook file of a person's. */
const UUID_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A playbook of the person's own from a playbook file: its text, with House rules and lessons from `had` where it has none. */
function ownUpdated(had: string, made: string): string {
  let md = parsePlaybookMd(made).lessons.length ? made : withLessonsOf(made, had);
  const rules = chapterBody(had, HOUSE_RULES);
  if (!chapterOf(made, HOUSE_RULES) && chapterOf(had, HOUSE_RULES)) md = writeChapter(md, HOUSE_RULES, rules);
  return md;
}

/** The playbook in My playbooks with id `id`, whatever its origin: the one a film or a playbook file of that id names. */
async function playbookWithId(id: string, library: string): Promise<Playbook | undefined> {
  return (await listPlaybooks(library)).find((playbook) => playbook.place === 'mine' && playbook.id === id);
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

/** A playbook file's playbook.json, checked with the rest of what it must hold. */
function incomingOf(files: Map<string, Buffer>): Playbook {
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
  return { ...parsed, cover: COVER };
}

async function installFiles(files: Map<string, Buffer>, from: PlaybookFrom, library: string, studio?: string, known?: Known): Promise<Playbook> {
  const made = files.get(PLAYBOOK_MD)?.toString('utf8') ?? '';
  const incoming = incomingOf(files);
  if (studio && tooNew(incoming.minStudio, studio)) throw new Error(`“${incoming.name}” needs OpenMotionStudio ${incoming.minStudio} or later.`);
  const mine = from === 'mine';
  // A person's playbook file keeps its id, a UUID; one with a maker's id is a copy of theirs, and takes a new one.
  const keepsId = mine && UUID_ID.test(incoming.id);
  const same = keepsId ? await playbookWithId(incoming.id, library) : undefined;
  if (same && !known) throw new Error(`“${same.name}” is here already, as version ${same.version} (this file has version ${incoming.version}): update it, or keep both.`);
  if (same && known === 'update' && incoming.version <= same.version) throw new Error(`The file has version ${incoming.version} of “${same.name}”, no newer than yours (${same.version}): keep both, or keep yours.`);
  // A maker's update replaces the copy of the same origin; the person's own playbook file updates the one of its id.
  const existing = mine ? (known === 'update' ? same : undefined) : (await listPlaybooks(library)).find((t) => t.origin.from === from && t.origin.id === incoming.id);
  const own = mine && !!existing;
  await mkdir(library, { recursive: true });
  const name = existing?.folder ?? (await freeFolder(library, mine ? slugOr(incoming.name) : incoming.id));
  // A playbook file keeps its id, as a film that names it finds it (ADR 0056), but beside one of the same id it takes a new one.
  const id = existing?.id ?? (mine && !(keepsId && !same) ? randomUUID() : incoming.id);
  const at = join(library, name);
  const partial = join(library, `.${name}-${process.pid}`);
  const old = join(library, `.${name}-${process.pid}-old`);
  const install = async (): Promise<Playbook> => {
    await rm(partial, { recursive: true, force: true });
    try {
      for (const [path, data] of files) {
        if (path === PLAYBOOK_JSON || path === PLAYBOOK_MD) continue;
        await mkdir(dirname(join(partial, path)), { recursive: true });
        await writeFile(join(partial, path), data);
      }
      // An update is a change of the copy's (ADR 0054): its versions go with it, and the one it ends keeps its files/.
      const current = existing ? await readPlaybook(at, name, 'mine') : undefined;
      let started: Playbook | undefined;
      if (current) {
        if (await exists(join(at, VERSIONS))) await rename(join(at, VERSIONS), join(partial, VERSIONS));
        started = await startVersion(at, current, { files: true, force: true, into: partial });
      }
      // The chapters the person changed stay theirs, the rest are the new version's, and the lessons are kept (playbook-md.ts
      // makerUpdated). A copy's SERIES.md and LESSONS.md of an earlier Studio, no longer read, stay beside it, never deleted.
      const had = current ? await playbookMdOf(at) : null;
      // The person's own playbook file is theirs whole, but what it leaves out (House rules, lessons) stays as it is here.
      await writePlaybookMd(partial, had === null ? made : own ? ownUpdated(had, made) : makerUpdated(had, made, await textIn(at, MAKER_MD)));
      if (!mine) await writeBytes(partial, MAKER_MD, made);
      else if (own) await cp(join(at, MAKER_MD), join(partial, MAKER_MD)).catch(() => undefined);
      if (current) for (const earlier of ['SERIES.md', 'LESSONS.md']) await cp(join(at, earlier), join(partial, earlier)).catch(() => undefined);
      // A cover the person chose for their copy stays over the maker's.
      const chosen = current?.coverChosen && (await cp(join(at, COVER), join(partial, COVER)).then(() => true, () => false));
      const origin: PlaybookOrigin = own ? current!.origin : { from, id, version: incoming.version };
      const note = own ? `Updated to version ${incoming.version} from a playbook file.` : current ? `Updated to version ${incoming.version} of its maker's.` : mine ? 'Imported from a playbook file.' : `Downloaded from ${from === 'catalog' ? 'openmotion.studio' : 'the Studio'}.`;
      const installed: Playbook = {
        ...incoming,
        ...(chosen ? { coverChosen: true as const } : {}),
        folder: name,
        id,
        origin,
        version: own ? Math.max(started!.version, incoming.version) : (started?.version ?? incoming.version),
        updated: today(),
        history: current ? current.history : [],
        ...(own && current!.example ? { example: current!.example } : {}),
      };
      const playbook: Playbook = { ...installed, history: noted(installed, note, '') };
      await writePlaybook(partial, playbook);
      if (current) await rename(at, old);
      await rename(partial, at);
      await pruneVersions(at);
      return playbook;
    } catch (error) {
      // The playbook it would have replaced goes back where it was, with its versions.
      if (existing && !(await lstat(at).catch(() => null)) && (await lstat(old).catch(() => null))) await rename(old, at);
      if (existing && (await exists(join(partial, VERSIONS))) && !(await exists(join(at, VERSIONS)))) await rename(join(partial, VERSIONS), join(at, VERSIONS));
      throw error;
    } finally {
      await rm(partial, { recursive: true, force: true });
      await rm(old, { recursive: true, force: true });
    }
  };
  return existing ? withPlaybookLock(at, install) : install();
}

/** The three writers an agent has for its film's playbook, as `ToolContext` names them. */
export type PlaybookWriters = Required<Pick<ToolContext, 'addRule' | 'proposeChange' | 'addLesson'>>;

/**
 * The writers of the film's playbook for its agent (ADR 0054), the playbook read from My playbooks at each call, and
 * the person asked through `ask` (the turn running when it comes) where a card is due.
 */
export function playbookWriters(
  dir: string,
  ask: () => ((asked: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>) | undefined,
  translator: () => Promise<(text: string, values?: MessageValues) => string>,
  library = playbookLibrary(),
): PlaybookWriters {
  const project = projectAt(dir).name;
  const found = async () => {
    const film = await filmPlaybook(dir, library);
    if (!film) throw new Error('This film was made from no playbook: the person can save it as one from the menu beside Export.');
    if (!film.folder) throw new Error(`The playbook "${film.origin.name ?? film.origin.id}" is not in My playbooks on this computer, so it cannot be written here.`);
    return film;
  };
  const asking = () => {
    const asked = ask();
    if (!asked) throw new Error('No turn is running, so the person cannot be asked.');
    return asked;
  };
  return {
    addRule: async (rule, because) => {
      const film = await found();
      const bullet = ruleBullet(rule, because);
      if (addRule(film.md, bullet) === film.md) return `The House rules of "${film.playbook.name}" have that rule already: follow it.`;
      const t = await translator();
      const answer = await asking()({
        title: t('Every film from now on?'),
        detail: bullet.replace(/^- /, ''),
        reason: t('A rule for the House rules of “{0}”: every film made from it follows them.', { 0: film.playbook.name }),
        choices: ['once', 'deny'],
        labels: { once: 'Every film', deny: 'This film only' },
        undo: { folder: film.playbook.folder, rule: bullet },
      });
      if (answer === 'deny') return 'The person chose this film only: follow the rule in this film. The playbook is unchanged.';
      await addPlaybookRule(film.folder, bullet, project).catch((error: unknown) => {
        throw new Error(`The person chose every film, but the rule could not be written (${error instanceof Error ? error.message : String(error)}): tell them it is not in the playbook, and follow it in this film.`);
      });
      return `The rule is in the House rules of "${film.playbook.name}": this film and every later one follow it. The person can take it back on its card.`;
    },
    proposeChange: async (chapter, text, note) => {
      const film = await found();
      const was = proposedChapter(film.md, chapter, text);
      const { removed, added } = lineChanges(was, text);
      const t = await translator();
      const answer = await asking()({
        title: t('Change “{0}” in the playbook “{1}”?', { 0: chapter.trim(), 1: film.playbook.name }),
        detail: [...removed.map((line) => `- ${line}`), ...added.map((line) => `+ ${line}`)].join('\n'),
        ...(note.trim() ? { reason: note.trim() } : {}),
        choices: ['once', 'deny'],
        labels: { once: 'Change it', deny: 'Keep it as it is' },
      });
      if (answer === 'deny') return `The person kept ${chapter.trim()} as it is: the playbook is unchanged. Do not propose it again unless they ask.`;
      await writeProposedChapter(film.folder, chapter, was, text, note, project);
      return `${chapter.trim()} of "${film.playbook.name}" now has the new text: every film made from it reads it from now on.`;
    },
    addLesson: async (lesson) => {
      const film = await found();
      await addPlaybookLesson(film.folder, lesson, project, await readTitle(dir));
      return `Kept as a lesson in "${film.playbook.name}" for the person, who decides on its page whether it becomes a rule. No agent reads it until then.`;
    },
  };
}
