// Templates (ADR 0047, 0050): a film's starting point, with its handbook of method, rules and lessons.
// A template is a folder: template.json (its id, names, version, origin, needs and history), HANDBOOK.md (handbook.ts:
// its chapters and the lessons its films left, which every agent in a project made from it is given), the handbook as it
// was before its last change of version (HANDBOOK.previous.md) and, for a copy of a built-in or catalog template, its
// maker's text of the version it has (HANDBOOK.maker.md), cover.jpg and files/ (the project files a film starts from).
// Built-in templates ship in resources/templates/, read-only; My templates are in ~/.oms/templates/, the only place a
// template is written. A project made from one records it in .oms/template.json. Carrying an episode back (with the
// person's approval) writes its handbook's chapters, adds its new lessons and writes the files named. A built-in template
// is copied into My templates when a film starts from it.

import { cp, lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, normalize, posix, relative, sep } from 'node:path';
import { FILM } from './film/film';
import { HANDBOOK_MD, LESSONS_MD, SERIES_MD, carriedBack, changedChapters, decideLesson, handbookChanges, handbookFromOld, handbookIn, handbookPage, makerUpdated, writeChapter, writeHandbook } from './handbook';
import { mediaImports, missingMedia } from './film/series';
import { type PackedKind, packedFiles, tarOf, unpackedFiles } from './oms-file';
import { COVER, STATE_DIR, createInWorkspace, originFile, projectAt, projectTemplate, requireEmpty } from './project';
import type { LessonDecision, Project, ProjectOrigin, Template, TemplateFrom, TemplateOrigin, TemplateSource, TemplateStatus, TemplateTexts } from '../shared/api';

export { HANDBOOK_MD, projectTemplate };
/** A media file larger than this is an episode's own footage, not the template's: a template leaves it out. */
export const TEMPLATE_FILE_LIMIT = 20 * 1024 * 1024;
/** What a project holds that is never a template's: the Studio's state, renders, voices, builds and dependencies. */
const NOT_TEMPLATE = new Set(['node_modules', 'voice', 'build', 'out', 'dist', 'film.md']);
const RENDER = /\.(mp4|srt|png|mov|webm)$/i;
export const TEMPLATE_JSON = 'template.json';

/** The built-in templates, in the order Home shows them; each a folder of resources/templates/. */
export const BUILTIN_IDS = ['kinetic', 'explainer', 'data', 'music', 'ranking', 'event'] as const;
let builtinRoot = join(__dirname, '..', '..', 'resources', 'templates');
/** Where the built-in templates are: the app's resources, or oms's own copy of them (apps/cli/worker.ts). */
export const builtinTemplatesAt = (folder: string): void => void (builtinRoot = folder);
export const builtinFolder = (id: string): string => join(builtinRoot, id);

/** My templates: OMS_TEMPLATES_DIR, else ~/.oms/templates. */
export const templateLibrary = (): string => process.env.OMS_TEMPLATES_DIR || join(homedir(), '.oms', 'templates');

const today = (): string => new Date().toISOString().slice(0, 10);

/** A template's folder name from its name: lower case, letters, digits and hyphens. */
export function templateSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!slug) throw new Error('A template needs a name with a letter or a digit in it.');
  return slug;
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined);

/** A template.json as read: one with no origin is the person's own, as a folder moved by hand from 0046's library is. */
export function templateFrom(raw: Record<string, unknown>, folder: string, place: Template['place']): Template {
  const version = Number(raw.version) || 1;
  const id = text(raw.id) ?? folder;
  const origin = raw.origin as Partial<TemplateOrigin> | undefined;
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
    needs: Array.isArray(raw.needs) ? raw.needs.filter((need): need is string => typeof need === 'string') : [],
    ...(typeof raw.seconds === 'number' ? { seconds: raw.seconds } : {}),
    ...(raw.cover === COVER ? { cover: COVER } : {}),
    ...(raw.coverChosen === true ? { coverChosen: true as const } : {}),
    origin: { from, id: text(origin?.id) ?? id, version: Number(origin?.version) || version },
    updated: text(raw.updated) ?? '',
    history: Array.isArray(raw.history) ? (raw.history as Template['history']) : [],
    leave: Array.isArray(raw.leave) ? raw.leave.map(String) : [],
  };
}

export async function readTemplate(folder: string, name: string, place: Template['place']): Promise<Template> {
  return templateFrom(JSON.parse(await readFile(join(folder, TEMPLATE_JSON), 'utf8')) as Record<string, unknown>, name, place);
}

export const writeTemplate = (folder: string, template: Template) => {
  const { place: _place, folder: _folder, ...kept } = template;
  return writeFile(join(folder, TEMPLATE_JSON), `${JSON.stringify(kept, null, 2)}\n`);
};

/** Whether a template asks for a newer Studio than `studio` (both "major.minor.patch"). */
export function tooNew(minStudio: string | undefined, studio: string): boolean {
  if (!minStudio) return false;
  const parts = (version: string) => version.split(/[.-]/).slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
  const [want, have] = [parts(minStudio), parts(studio)];
  for (let i = 0; i < 3; i++) if (want[i] !== have[i]) return want[i]! > have[i]!;
  return false;
}

/** The built-in templates, in their order. */
export async function builtinTemplates(): Promise<Template[]> {
  return Promise.all(BUILTIN_IDS.map((id) => readTemplate(builtinFolder(id), id, 'builtin')));
}

/** My templates, the latest updated first. A folder that is no template is left out. */
export async function listTemplates(library = templateLibrary()): Promise<Template[]> {
  const entries = await readdir(library, { withFileTypes: true }).catch(() => []);
  const found: Template[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    try {
      found.push(await readTemplate(join(library, entry.name), entry.name, 'mine'));
    } catch {
      // Not a template: no template.json, or one that does not read.
    }
  }
  return found.sort((a, b) => b.updated.localeCompare(a.updated) || a.name.localeCompare(b.name));
}

const FOLDER = /^[\p{L}\p{N}-]+$/u;

/** A source as the renderer names it, checked: a built-in id the Studio ships, or a folder name in My templates. */
export function templateSource(value: unknown): TemplateSource {
  const source = value as Partial<{ from: unknown; id: unknown; folder: unknown }> | null;
  if (source?.from === 'builtin' && BUILTIN_IDS.includes(source.id as never)) return { from: 'builtin', id: source.id as string };
  if (typeof source?.folder === 'string' && FOLDER.test(source.folder)) return { folder: source.folder };
  throw new Error('Choose one of the templates.');
}

/** Most characters a chapter may be written with from the template's page. */
const TEXT_MOST = 256 * 1024;

/** A template's handbook, built from its SERIES.md and LESSONS.md where it has none yet: "" where it has neither. */
const handbookOf = async (folder: string) => (await handbookIn(folder)) ?? '';
/** A template's handbook as it was before its last change of version, which its page compares it with. */
export const PREVIOUS_MD = 'HANDBOOK.previous.md';
/** A copy's maker's handbook of the version it has, against which a newer version's is merged (handbook.ts makerUpdated). */
export const MAKER_MD = 'HANDBOOK.maker.md';
/** A file of a template's folder, or null where it has none. */
const textIn = (folder: string, name: string) =>
  readFile(join(folder, name), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
/** Writes `text` into a template's folder as `name`, whole, through a partial file. */
async function writeText(folder: string, name: string, text: string): Promise<void> {
  await writeFile(join(folder, `${name}.partial`), text);
  await rename(join(folder, `${name}.partial`), join(folder, name));
}

/** A template's handbook, by chapter and lesson, and its files. */
export async function templateTexts(source: TemplateSource, library = templateLibrary()): Promise<TemplateTexts> {
  const { folder, template } = await templateAt(source, library);
  const paths = await packedFiles(join(folder, 'files')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const files = await Promise.all(paths.sort().map(async (path) => ({ path, bytes: (await stat(join(folder, 'files', path))).size })));
  const previous = 'folder' in source ? await textIn(folder, PREVIOUS_MD) : null;
  return { ...handbookPage(await handbookOf(folder), previous), files };
}

/**
 * The newest of `films` (the newest first) that has every media file its code names: one an episode made from the
 * template and never filled with its own footage does not build either.
 */
export async function completeFilm(films: string[]): Promise<string | undefined> {
  for (const film of films) if (!(await missingMedia(film).catch(() => [{}])).length) return film;
  return undefined;
}

/**
 * Where a template's example plays from: its own files, unless they name media they do not keep or it leaves files to
 * each episode (`unmet`, what it lacks), and a film made from it with all its media is there (`films`, the newest
 * first), which plays in its place.
 */
export async function exampleSource(source: TemplateSource, films: string[], library = templateLibrary()): Promise<{ dir: string; film?: string; unmet: string[] }> {
  const { folder, template } = await templateAt(source, library);
  const dir = join(folder, 'files');
  const unmet = [...new Set([...(await missingMedia(dir).catch(() => [])).map(({ path }) => path), ...template.leave])].sort();
  const film = unmet.length ? await completeFilm(films) : undefined;
  return film ? { dir: film, film, unmet } : { dir, unmet };
}

/** Writes `jpeg` as the cover of one of My templates, chosen by the person: an update from its maker keeps it. */
export async function writeTemplateCover(folder: string, jpeg: Buffer, library = templateLibrary()): Promise<Template> {
  if (!FOLDER.test(folder)) throw new Error('Choose one of My templates.');
  const at = join(library, folder);
  const template = await readTemplate(at, folder, 'mine');
  await writeFile(join(at, `${COVER}.partial`), jpeg);
  await rename(join(at, `${COVER}.partial`), join(at, COVER));
  const covered: Template = { ...template, cover: COVER, ...(template.origin.from === 'mine' ? {} : { coverChosen: true as const }) };
  await writeTemplate(at, covered);
  return covered;
}

/** The handbook of one of My templates, changed by `change` and written. */
async function changeHandbook(source: TemplateSource, library: string, change: (text: string) => string): Promise<TemplateTexts> {
  if (!('folder' in source)) throw new Error("A built-in template is the Studio's: start a film from it, and your rules and lessons go to its copy in My templates.");
  const { folder } = await templateAt(source, library);
  await writeHandbook(folder, change(await handbookOf(folder)));
  return templateTexts(source, library);
}

/** Writes chapter `heading` of a template's handbook. */
export async function writeTemplateChapter(source: TemplateSource, heading: unknown, text: unknown, library = templateLibrary()): Promise<TemplateTexts> {
  if (typeof heading !== 'string' || !heading.trim()) throw new Error('Name the chapter to write.');
  if (typeof text !== 'string' || text.length > TEXT_MOST) throw new Error(`The text is longer than ${TEXT_MOST / 1024} KB.`);
  return changeHandbook(source, library, (handbook) => writeChapter(handbook, heading, text));
}

/** Promotes or dismisses lesson `heading` of a template's handbook (handbook.ts decideLesson). */
export async function decideTemplateLesson(source: TemplateSource, heading: unknown, decision: unknown, library = templateLibrary()): Promise<TemplateTexts> {
  if (typeof heading !== 'string') throw new Error('Name the lesson.');
  const decided = decision as Partial<{ dismiss: unknown; rule: unknown; to: unknown }> | null;
  const valid: LessonDecision | null =
    decided?.dismiss === true ? { dismiss: true } : typeof decided?.rule === 'string' && typeof decided.to === 'string' && decided.rule.length <= 4096 ? { rule: decided.rule, to: decided.to } : null;
  if (!valid) throw new Error('Promote the lesson with its rule and chapter, or dismiss it.');
  return changeHandbook(source, library, (handbook) => decideLesson(handbook, heading, valid));
}

/** The template a source names, and its folder on disk. */
export async function templateAt(source: TemplateSource, library = templateLibrary()): Promise<{ folder: string; template: Template }> {
  if ('from' in source) {
    if (!BUILTIN_IDS.includes(source.id as never)) throw new Error(`No built-in template is called "${source.id}".`);
    return { folder: builtinFolder(source.id), template: await readTemplate(builtinFolder(source.id), source.id, 'builtin') };
  }
  const folder = join(library, source.folder);
  try {
    if (!FOLDER.test(source.folder)) throw new Error();
    return { folder, template: await readTemplate(folder, source.folder, 'mine') };
  } catch {
    const known = [...(await listTemplates(library)).map((t) => t.folder), ...BUILTIN_IDS];
    throw new Error(`No template is called "${source.folder}": ${known.join(', ')}.`);
  }
}

/** A source from a name typed in a terminal: a folder in My templates first, else a built-in id. */
export async function namedSource(name: string, library = templateLibrary()): Promise<TemplateSource> {
  if (FOLDER.test(name) && (await stat(join(library, name, TEMPLATE_JSON)).then(() => true, () => false))) return { folder: name };
  if (BUILTIN_IDS.includes(name as never)) return { from: 'builtin', id: name };
  return { folder: name };
}

/** A folder name in My templates that nothing has: `base`, else `base-2`, `base-3`… */
export async function freeFolder(library: string, base: string): Promise<string> {
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!(await lstat(join(library, name)).catch(() => null))) return name;
  }
}

/**
 * The project's files a template keeps, by their path in it: everything but the Studio's state, dot-folders, renders at
 * its root, voices, builds and dependencies, links, its SERIES.md and LESSONS.md (kept apart) and media over
 * TEMPLATE_FILE_LIMIT, which `left` lists.
 */
async function templateFiles(dir: string, leave: string[] = []): Promise<{ files: string[]; left: string[] }> {
  const kept = (at: string) => !leave.some((path) => at === path || at.startsWith(`${path}/`));
  const files: string[] = [];
  const left: string[] = [];
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      const at = relative(dir, path).split(sep).join(posix.sep);
      if (entry.name.startsWith('.') || NOT_TEMPLATE.has(entry.name) || entry.isSymbolicLink()) continue;
      if (folder === dir && (RENDER.test(entry.name) || entry.name === HANDBOOK_MD || entry.name === SERIES_MD || entry.name === LESSONS_MD)) continue;
      if (!kept(at)) continue;
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) ((await stat(path)).size > TEMPLATE_FILE_LIMIT ? left : files).push(at);
    }
  };
  await walk(dir);
  return { files: files.sort(), left: left.sort() };
}

/** A project path to copy into or out of a template: relative, inside it, in no dot-folder. */
function projectPath(path: string): string {
  const clean = normalize(path).split(sep).join(posix.sep);
  if (!clean || posix.isAbsolute(clean) || /^[a-z]:/i.test(clean) || clean.split('/').some((part) => part === '..' || part.startsWith('.') || part === '')) {
    throw new Error(`"${path}" is not a file in the project: name one by its path in it, as parts/intro.tsx.`);
  }
  return clean;
}

/** A handbook to start a template of the person's own with: its chapters, each saying what goes in it. */
const handbookScaffold = (name: string): string => `# ${name}

## Brief

<!-- Who every film is for, its length and frame, its tone, and what each must have. -->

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
 * Saves a project as a new template of the person's own named `name`: its files (templateFiles) and its handbook (or a
 * scaffold for one), at version 1. The project then counts as made from it.
 */
export async function saveTemplate(
  dir: string,
  name: string,
  summary = '',
  library = templateLibrary(),
  leaving: string[] = [],
): Promise<{ template: Template; left: string[]; unmet: string[] }> {
  const slug = templateSlug(name);
  if (await lstat(join(library, slug)).catch(() => null)) throw new Error(`A template called "${slug}" is there already: update it, or choose another name.`);
  // An episode's own footage, named by its folders: left out now and at every update.
  const leave = [...new Set(leaving.map((path) => projectPath(path.replace(/[\\/]+$/, ''))))];
  for (const path of leave) if (!(await lstat(join(dir, path)).catch(() => null))) throw new Error(`"${path}" names nothing in the project to leave out.`);
  if (!(await exists(join(dir, STATE_DIR, COVER)))) throw new Error('The film has no cover yet: it is taken once the film builds. Wait for the preview, then save it again.');
  if (!(await exists(join(dir, FILM)))) throw new Error(`The project has no ${FILM}: a template starts every film from its own.`);
  const { files, left } = await templateFiles(dir, leave);
  if (!files.includes('film.tsx')) throw new Error('The project has no film.tsx to start a film from.');
  // The media its code names that the template does not keep: a new episode does not build until it replaces them.
  const kept = new Set(files);
  const unmet = [...new Set((await mediaImports(dir)).filter(({ from, path }) => kept.has(from) && !kept.has(path)).map(({ path }) => path))].sort();
  const partial = join(library, `.${slug}-${process.pid}`);
  await rm(partial, { recursive: true, force: true });
  try {
    for (const file of files) {
      await mkdir(dirname(join(partial, 'files', file)), { recursive: true });
      await cp(join(dir, file), join(partial, 'files', file));
    }
    const handbook = (await handbookIn(dir)) ?? handbookScaffold(name);
    await writeHandbook(partial, handbook);
    // Its cover is the still the Studio keeps of the project's film.
    await cp(join(dir, STATE_DIR, COVER), join(partial, COVER));
    const template: Template = {
      place: 'mine',
      folder: slug,
      id: slug,
      name,
      summary,
      version: 1,
      needs: [],
      origin: { from: 'mine', id: slug, version: 1 },
      updated: today(),
      history: [{ version: 1, date: today(), project: projectName(dir), note: 'Saved as a template.' }],
      leave,
      cover: COVER,
    };
    await writeTemplate(partial, template);
    await mkdir(library, { recursive: true });
    await rename(partial, join(library, slug));
    // The project now has the template's handbook, and counts as made from it.
    if (!(await exists(join(dir, HANDBOOK_MD)))) await writeHandbook(dir, handbook);
    await markOrigin(dir, { from: 'mine', id: slug, version: 1, folder: slug });
    return { template, left, unmet };
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
}

/**
 * Makes a new project in `dir` from a template: its files and its handbook.
 * The folder is empty or new, or (`made`) one the Studio has just made a project in, holding only its state.
 */
export async function newFromTemplate(source: TemplateSource, dir: string, library = templateLibrary(), made = false): Promise<Template> {
  if (!made) await requireEmpty(dir);
  // A film's template is always one in My templates: a built-in one is copied there the first time, and every later
  // film starts from the copy, lessons and all, so its lessons go back to it.
  if ('from' in source) {
    const { id } = source;
    const copy = (await listTemplates(library)).find((t) => t.origin.from === 'builtin' && t.origin.id === id);
    source = { folder: copy?.folder ?? (await materialise((await templateAt(source, library)).template, library, projectName(dir))) };
  }
  const { folder, template } = await templateAt(source, library);
  await mkdir(dir, { recursive: true });
  await cp(join(folder, 'files'), dir, { recursive: true, verbatimSymlinks: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  const handbook = await handbookIn(folder);
  if (handbook !== null) await writeHandbook(dir, handbook);
  // What oms init ignores, where the template gives no .gitignore of its own: renders at the root, and the Studio's state.
  if (!made) await writeFile(join(dir, '.gitignore'), '/*.mp4\n/*.srt\n/*.png\n.oms/\n', { flag: 'wx' }).catch(() => undefined);
  await markOrigin(dir, { from: template.origin.from, id: template.origin.id, version: template.version, folder: template.folder });
  return template;
}

/** The template a project was made from, as it is now: in My templates, else the built-in one it has not taught yet. */
async function originTemplate(dir: string, library: string): Promise<{ origin: ProjectOrigin; folder: string; template: Template } | null> {
  const origin = await projectTemplate(dir);
  if (!origin) return null;
  if (origin.folder) return { origin, ...(await templateAt({ folder: origin.folder }, library)) };
  if (origin.from === 'builtin' && BUILTIN_IDS.includes(origin.id as never)) return { origin, ...(await templateAt({ from: 'builtin', id: origin.id }, library)) };
  throw new Error(`The template this project was made from (${origin.id}) is not in My templates.`);
}

/** What settleTemplate did to a project's template: took one from outside My templates in, or dropped one that is nowhere. */
export type TemplateSettled = { imported: string } | { dropped: string } | null;

/**
 * Keeps a project's template in My templates, the only place a film's template is read from. One outside it is taken
 * in and the project pointed at the copy: a built-in template, or a series of ADR 0046 still in ~/.oms/series/. One
 * that is nowhere is dropped from the project, whose own files stay as they are. Null when nothing needed doing.
 */
export async function settleTemplate(dir: string, library = templateLibrary()): Promise<TemplateSettled> {
  const origin = await projectTemplate(dir);
  if (!origin) return null;
  if (origin.folder && (await exists(join(library, origin.folder, TEMPLATE_JSON)))) return null;
  if (origin.from === 'builtin' && BUILTIN_IDS.includes(origin.id as never)) {
    const copy = (await listTemplates(library)).find((t) => t.origin.from === 'builtin' && t.origin.id === origin.id);
    const builtin = (await templateAt({ from: 'builtin', id: origin.id }, library)).template;
    const name = copy?.folder ?? (await materialise(builtin, library, projectName(dir)));
    await markOrigin(dir, { from: 'builtin', id: origin.id, version: origin.version, folder: name });
    return copy ? null : { imported: builtin.name };
  }
  const series = join(dirname(library), 'series', origin.folder ?? origin.id);
  if (origin.from === 'mine' && (await exists(join(series, TEMPLATE_JSON)))) {
    await mkdir(library, { recursive: true });
    const name = await freeFolder(library, origin.folder ?? origin.id);
    const partial = join(library, `.${name}-${process.pid}`);
    await rm(partial, { recursive: true, force: true });
    try {
      await cp(series, partial, { recursive: true });
      const template = await readTemplate(partial, name, 'mine');
      await writeTemplate(partial, { ...template, id: name, origin: { from: 'mine', id: name, version: template.version } });
      await rename(partial, join(library, name));
      await markOrigin(dir, { from: 'mine', id: name, version: origin.version, folder: name });
      return { imported: template.name };
    } finally {
      await rm(partial, { recursive: true, force: true });
    }
  }
  await rm(originFile(dir), { force: true });
  return { dropped: origin.id };
}

/** Copies a built-in template into My templates, where its lessons can be kept; answers its folder's name there. */
async function materialise(template: Template, library: string, project: string): Promise<string> {
  await mkdir(library, { recursive: true });
  const name = await freeFolder(library, template.id);
  const partial = join(library, `.${name}-${process.pid}`);
  await rm(partial, { recursive: true, force: true });
  try {
    await cp(builtinFolder(template.id), partial, { recursive: true });
    const made = await handbookIn(partial);
    if (made !== null) await writeText(partial, MAKER_MD, made);
    const copy: Template = {
      ...template,
      place: 'mine',
      folder: name,
      origin: { from: 'builtin', id: template.id, version: template.version },
      updated: today(),
      history: [{ version: template.version, date: today(), project, note: 'Copied from the built-in template.' }],
    };
    await writeTemplate(partial, copy);
    await rename(partial, join(library, name));
    return name;
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
}

/**
 * Carries an episode back to the template it was made from: its handbook's chapters and new lessons (handbook.ts
 * carriedBack), and `files` (paths in the project) as they now are, replacing the template's. The handbook it had is kept
 * as the previous version's. A template of the person's own goes up a version; a built-in or catalog one keeps its maker's
 * version and gains a line of history. A file not in the project, in a dot-folder, or over TEMPLATE_FILE_LIMIT is refused,
 * and nothing is changed.
 */
export async function updateTemplate(dir: string, note: string, files: string[] = [], library = templateLibrary(), cover = false): Promise<Template> {
  const { origin, template, handbook, paths } = await checkUpdate(dir, note, files, library, cover);
  const name = origin.folder ?? (await materialise(template, library, projectName(dir)));
  const folder = join(library, name);
  for (const path of paths) {
    await mkdir(dirname(join(folder, 'files', path)), { recursive: true });
    await cp(join(dir, path), join(folder, 'files', path));
  }
  const had = await handbookOf(folder);
  await writeText(folder, PREVIOUS_MD, had);
  if (handbook !== null) await writeHandbook(folder, carriedBack(had, handbook));
  const before = await readTemplate(folder, name, 'mine');
  // The film's still becomes the cover when the person asks, or when the template has none: chosen, unless the maker's.
  const covering = (cover || !before.cover) && (await cp(join(dir, STATE_DIR, COVER), join(folder, COVER)).then(() => true, () => false));
  if (cover && !covering) throw new Error('The film has no cover yet: it is taken once the film builds.');
  const current: Template = covering ? { ...before, cover: COVER, ...(before.origin.from === 'mine' ? {} : { coverChosen: true as const }) } : before;
  const mine = current.origin.from === 'mine';
  const version = mine ? current.version + 1 : current.version;
  const updated: Template = {
    ...current,
    version,
    origin: mine ? { ...current.origin, version } : current.origin,
    updated: today(),
    history: [...current.history, { version, date: today(), project: projectName(dir), note: note.trim().slice(0, 300) }],
  };
  await writeTemplate(folder, updated);
  await markOrigin(dir, { from: updated.origin.from, id: updated.origin.id, version, folder: name });
  return updated;
}

/**
 * What an update would carry, checked before anything is asked or written: the project's template, its handbook (null
 * where it has none), and `files` as paths in the project,
 * each a plain file in it (through no linked folder) and not over TEMPLATE_FILE_LIMIT.
 */
export async function checkUpdate(dir: string, note: string, files: string[], library = templateLibrary(), cover = false) {
  const found = await originTemplate(dir, library);
  if (!found) throw new Error('This project was not made from a template: save it as one first.');
  if (!note.trim()) throw new Error('Say in a line what the episode changes in the template.');
  const { origin, folder, template } = found;
  const handbook = await handbookIn(dir);
  const paths = [...new Set(files.map(projectPath))];
  if (handbook === null && !paths.length && !cover) throw new Error(`The project has no ${HANDBOOK_MD} and names no file to carry back.`);
  const left = paths.find((path) => template.leave.some((leave) => path === leave || path.startsWith(`${leave}/`)));
  if (left) throw new Error(`"${left}" is in what the template leaves to each episode (${template.leave.join(', ')}).`);
  const root = await realpath(dir);
  for (const path of paths) {
    const file = await lstat(join(dir, path)).catch(() => null);
    const real = file?.isFile() ? await realpath(join(dir, path)) : '';
    if (!file?.isFile() || real !== join(root, ...path.split('/'))) throw new Error(`"${path}" is no file in the project.`);
    if (file.size > TEMPLATE_FILE_LIMIT) throw new Error(`"${path}" is over ${TEMPLATE_FILE_LIMIT / 1024 / 1024} MB: a template keeps what every episode shares, not an episode's footage.`);
  }
  return { origin, folder, template, handbook, paths };
}

/** What carrying the project back would write: its handbook's new lessons and chapters, and each file new or changed. */
export async function templateChanges(dir: string, library = templateLibrary()): Promise<TemplateStatus | null> {
  const found = await originTemplate(dir, library).catch(() => null);
  if (!found) return null;
  const { folder, template } = found;
  // Contents are read only where the sizes agree: a file of another size has changed. Two missing files are the same.
  const same = async (a: string, b: string) => {
    const [p, q] = await Promise.all([stat(a).catch(() => null), stat(b).catch(() => null)]);
    if (!p && !q) return true;
    if (!p || !q || p.size !== q.size) return false;
    const [x, y] = await Promise.all([readFile(a).catch(() => null), readFile(b).catch(() => null)]);
    return !!x && !!y && x.equals(y);
  };
  const { files } = await templateFiles(dir, template.leave);
  const changed: string[] = [];
  for (const file of files) if (!(await same(join(dir, file), join(folder, 'files', file)))) changed.push(file);
  const film = await handbookIn(dir);
  const { lessons, chapters } = film === null ? { lessons: 0, chapters: false } : handbookChanges(await handbookOf(folder), film);
  return { template, lessons, chapters, files: changed };
}

/**
 * A new project from a template in the Studio's workspace: named for a built-in template, or for the template and the
 * day for one in My templates (an episode).
 */
export async function templateInWorkspace(workspace: string, source: TemplateSource, library = templateLibrary()): Promise<Project> {
  const { template } = await templateAt(source, library);
  const name = 'from' in source ? template.name : `${template.name} ${today()}`;
  const project = await createInWorkspace(workspace, name.replace(/[\\/:*?"<>|]/g, ' '));
  await newFromTemplate(source, project.path, library, true);
  return projectAt(project.path);
}

/** How a template travels (ADR 0048, 0050): a gzipped tar packed as a film file is, of its template.json, HANDBOOK.md, cover.jpg and files/. */
export const OMT_EXTENSION = '.omt';
/** Most bytes a .omt is, packed: one of openmotion.studio's static files. */
export const OMT_MOST = 24 * 1024 * 1024;
export const TEMPLATE_FILE: PackedKind = { name: 'template file', extension: OMT_EXTENSION, inside: 'template', most: 64 * 1024 * 1024, files: 2_000, requires: [TEMPLATE_JSON] };
/** Most bytes a template's cover is. */
const COVER_MOST = 2 * 1024 * 1024;
/** An id a template travels under: lower case letters, digits and single hyphens. */
const TRAVELLING_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A template's folder as a .omt's bytes: its template.json without what is the person's (origin, history, when it was
 * updated), its handbook whole, lessons and all, its cover and its files/. Refused over OMT_MOST, naming its largest files.
 */
export async function packTemplate(folder: string): Promise<Buffer> {
  const raw = JSON.parse(await readFile(join(folder, TEMPLATE_JSON), 'utf8')) as Record<string, unknown>;
  const { origin: _origin, history: _history, updated: _updated, coverChosen: _chosen, ...kept } = raw;
  const id = TRAVELLING_ID.test(String(kept.id ?? '')) ? String(kept.id) : templateSlug(String(kept.name ?? 'template')).replace(/[^a-z0-9-]/g, '') || 'template';
  const entries: [string, Buffer][] = [
    [TEMPLATE_JSON, Buffer.from(`${JSON.stringify({ ...kept, id, version: Number(kept.version) || 1 }, null, 2)}\n`)],
    [HANDBOOK_MD, Buffer.from(await handbookOf(folder))],
  ];
  const cover = kept.cover === COVER ? await readFile(join(folder, COVER)).catch(() => null) : null;
  if (!cover) throw new Error('The template has no cover: set one on its page before sharing it.');
  entries.push([COVER, cover]);
  const paths = await packedFiles(join(folder, 'files')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const path of paths) entries.push([`files/${path}`, await readFile(join(folder, 'files', path))]);
  const bytes = tarOf(entries);
  if (bytes.length > OMT_MOST) {
    const largest = entries.sort((a, b) => b[1].length - a[1].length).slice(0, 3).map(([path, data]) => `${path} (${(data.length / 1024 / 1024).toFixed(1)} MB)`);
    throw new Error(`The template packs to ${(bytes.length / 1024 / 1024).toFixed(1)} MB, more than ${OMT_MOST / 1024 / 1024} MB: leave its largest media to each film (${largest.join(', ')}).`);
  }
  return bytes;
}

/**
 * Installs a template from a .omt's bytes into My templates, checked as a film file is (relative plain paths, regular
 * files only) and holding nothing but template.json, HANDBOOK.md (or an earlier Studio's SERIES.md), cover.jpg and files/.
 * One from the catalog or a built-in source replaces the template of the same origin there, keeping the chapters the
 * person changed, its lessons and history (handbook.ts makerUpdated); anything else is a new template of
 * the person's own. A template asking for a newer Studio than `studio` is refused. Nothing is left behind on failure.
 */
export async function installTemplate(bytes: Buffer, from: 'catalog' | 'mine', library = templateLibrary(), studio?: string): Promise<Template> {
  return installFiles(await unpackedFiles(bytes, TEMPLATE_FILE), from, library, studio);
}

/** A built-in template's files, as a .omt would hold them, to update a copy of it in My templates. */
async function builtinFiles(id: string): Promise<Map<string, Buffer>> {
  const folder = builtinFolder(id);
  const files = new Map<string, Buffer>([[TEMPLATE_JSON, await readFile(join(folder, TEMPLATE_JSON))], [HANDBOOK_MD, await readFile(join(folder, HANDBOOK_MD))]]);
  await readFile(join(folder, COVER)).then((cover) => files.set(COVER, cover), () => undefined);
  for (const path of await packedFiles(join(folder, 'files'))) files.set(`files/${path}`, await readFile(join(folder, 'files', path)));
  return files;
}

/** Updates the copy in My templates of built-in template `id` to the version this Studio ships, keeping its rules and lessons. */
export async function updateFromBuiltin(id: string, library = templateLibrary()): Promise<Template> {
  if (!BUILTIN_IDS.includes(id as never)) throw new Error(`No built-in template is called "${id}".`);
  return installFiles(await builtinFiles(id), 'builtin', library);
}

/**
 * What an update of the template in My templates named `folder` would do: replace each of its files, and keep the
 * handbook's chapters the person changed since its maker's version (`kept`, none known for a copy of an earlier Studio).
 */
export async function replacedByUpdate(folder: string, library = templateLibrary()): Promise<{ files: string[]; kept: string[] }> {
  const at = join(library, folder);
  const files = await packedFiles(join(at, 'files')).catch(() => []);
  const maker = await textIn(at, MAKER_MD);
  return { files, kept: maker === null ? [] : changedChapters(await handbookOf(at), maker) };
}

async function installFiles(files: Map<string, Buffer>, from: TemplateFrom, library: string, studio?: string): Promise<Template> {
  for (const path of files.keys()) {
    if (path !== TEMPLATE_JSON && path !== HANDBOOK_MD && path !== SERIES_MD && path !== COVER && !path.startsWith('files/')) throw new Error(`The template file holds ${path}, which is not a template's: only template.json, HANDBOOK.md, cover.jpg and files/.`);
  }
  // A template file of an earlier Studio carries SERIES.md: its handbook is built from it.
  const made = files.get(HANDBOOK_MD)?.toString('utf8') ?? (files.has(SERIES_MD) ? handbookFromOld(files.get(SERIES_MD)!.toString('utf8'), '') : null);
  if (made === null) throw new Error(`The template file has no ${HANDBOOK_MD}: every template carries its handbook.`);
  const cover = files.get(COVER);
  if (!cover) throw new Error('The template file has no cover.jpg: every template carries its cover.');
  if (!files.has(`files/${FILM}`)) throw new Error(`The template file has no files/${FILM}: every template carries the film its films start from.`);
  if (cover.length > COVER_MOST || cover[0] !== 0xff || cover[1] !== 0xd8 || cover[2] !== 0xff) throw new Error(`The template file's cover.jpg is not a JPEG of at most ${COVER_MOST / 1024 / 1024} MB.`);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(files.get(TEMPLATE_JSON)!.toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new Error("The template file's template.json does not read.");
  }
  if (typeof raw.id !== 'string' || !TRAVELLING_ID.test(raw.id)) throw new Error("The template file's template.json has no id of lower-case letters, digits and hyphens.");
  if (typeof raw.name !== 'string' || !raw.name.trim()) throw new Error("The template file's template.json has no name.");
  const { coverChosen: _chosen, ...parsed } = templateFrom(raw, raw.id, 'mine');
  const incoming: Template = { ...parsed, cover: COVER };
  if (studio && tooNew(incoming.minStudio, studio)) throw new Error(`“${incoming.name}” needs OpenMotionStudio ${incoming.minStudio} or later.`);
  const existing = from === 'mine' ? undefined : (await listTemplates(library)).find((t) => t.origin.from === from && t.origin.id === incoming.id);
  await mkdir(library, { recursive: true });
  const name = existing?.folder ?? (await freeFolder(library, incoming.id));
  const partial = join(library, `.${name}-${process.pid}`);
  const old = join(library, `.${name}-${process.pid}-old`);
  await rm(partial, { recursive: true, force: true });
  try {
    for (const [path, data] of files) {
      if (path === TEMPLATE_JSON || path === HANDBOOK_MD || path === SERIES_MD) continue;
      await mkdir(dirname(join(partial, path)), { recursive: true });
      await writeFile(join(partial, path), data);
    }
    // The chapters the person changed stay theirs, the rest are the new version's, and the lessons are kept (handbook.ts
    // makerUpdated); the handbook it had is the previous version's. A copy's SERIES.md and LESSONS.md of an earlier
    // Studio stay beside its handbook, never deleted.
    const had = existing ? await handbookOf(join(library, name)) : null;
    await writeHandbook(partial, had === null ? made : makerUpdated(had, made, await textIn(join(library, name), MAKER_MD)));
    if (had !== null) await writeText(partial, PREVIOUS_MD, had);
    if (from !== 'mine') await writeText(partial, MAKER_MD, made);
    if (existing) for (const old of [SERIES_MD, LESSONS_MD]) await cp(join(library, name, old), join(partial, old)).catch(() => undefined);
    // A cover the person chose for their copy stays over the maker's.
    const chosen = existing?.coverChosen && (await cp(join(library, name, COVER), join(partial, COVER)).then(() => true, () => false));
    const origin: TemplateOrigin = from === 'mine' ? { from, id: name, version: incoming.version } : { from, id: incoming.id, version: incoming.version };
    const note = existing ? `Updated to version ${incoming.version}.` : from === 'mine' ? 'Imported from a template file.' : `Downloaded from ${from === 'catalog' ? 'openmotion.studio' : 'the Studio'}.`;
    const template: Template = {
      ...incoming,
      ...(chosen ? { coverChosen: true as const } : {}),
      folder: name,
      ...(from === 'mine' ? { id: name } : {}),
      origin,
      updated: today(),
      history: [...(existing?.history ?? []), { version: incoming.version, date: today(), project: '', note }],
    };
    await writeTemplate(partial, template);
    if (existing) await rename(join(library, name), old);
    await rename(partial, join(library, name));
    return template;
  } catch (error) {
    // The template it would have replaced goes back where it was.
    if (existing && !(await lstat(join(library, name)).catch(() => null)) && (await lstat(old).catch(() => null))) await rename(old, join(library, name));
    throw error;
  } finally {
    await rm(partial, { recursive: true, force: true });
    await rm(old, { recursive: true, force: true });
  }
}
