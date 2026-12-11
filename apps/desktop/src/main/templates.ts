// Series templates (ADR 0046): a film made again and again, an episode at a time, kept as a starting point that learns.
// A template is a folder in the person's series library (~/.oms/series/<slug>/): template.json (its name, version and
// history), SERIES.md (the series' method, its checklist and the lessons of each episode, which the agent is given in
// every project made from it) and files/ (the project files an episode starts from: film.tsx, parts/, shared media).
// A project made from one records it in .oms/template.json; when the episode is done, the person (or the agent, with
// their approval) carries its SERIES.md and the files that improved back, and the template's version goes up.

import { cp, lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, normalize, posix, relative, sep } from 'node:path';
import { SERIES_MD } from './film/film';
import { mediaImports } from './film/series';
import { STATE_DIR, createInWorkspace, projectAt, requireEmpty } from './project';
import type { Project } from '../shared/api';

/** The project file that carries a series' method and lessons, at its root. */
export { SERIES_MD };
/** Where a project made from a template says which, and at which version. */
const ORIGIN = join(STATE_DIR, 'template.json');
/** A media file larger than this is an episode's own footage, not the series': a template leaves it out. */
export const TEMPLATE_FILE_LIMIT = 20 * 1024 * 1024;
/** What a project holds that is never a template's: the Studio's state, renders, voices, builds and dependencies. */
const NOT_TEMPLATE = new Set(['node_modules', 'voice', 'build', 'out', 'dist', 'film.md']);
const RENDER = /\.(mp4|srt|png|mov|webm)$/i;

export interface TemplateHistory {
  version: number;
  /** YYYY-MM-DD. */
  date: string;
  /** The project it was made or updated from, by its folder's name. */
  project: string;
  /** What changed, in a line. */
  note: string;
}

export interface Template {
  slug: string;
  name: string;
  description: string;
  version: number;
  updated: string;
  history: TemplateHistory[];
  /** Folders and files of an episode the template never keeps, by their path in it: its own footage, as media/clips. */
  leave: string[];
}

/** The person's series library: OMS_SERIES_DIR, else ~/.oms/series. */
export const seriesLibrary = (): string => process.env.OMS_SERIES_DIR || join(homedir(), '.oms', 'series');

const today = (): string => new Date().toISOString().slice(0, 10);

/** A template's folder name from its name: lower case, letters, digits and hyphens. */
export function templateSlug(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!slug) throw new Error('A series template needs a name with a letter or a digit in it.');
  return slug;
}

async function readTemplate(folder: string, slug: string): Promise<Template> {
  const raw = JSON.parse(await readFile(join(folder, 'template.json'), 'utf8')) as Partial<Template>;
  return {
    slug,
    name: String(raw.name ?? slug),
    description: String(raw.description ?? ''),
    version: Number(raw.version) || 1,
    updated: String(raw.updated ?? ''),
    history: Array.isArray(raw.history) ? raw.history : [],
    leave: Array.isArray(raw.leave) ? raw.leave.map(String) : [],
  };
}

const writeTemplate = (folder: string, template: Template) => {
  const { slug: _slug, ...kept } = template;
  return writeFile(join(folder, 'template.json'), `${JSON.stringify(kept, null, 2)}\n`);
};

/** The series templates in the library, the latest updated first. A folder that is no template is left out. */
export async function listTemplates(library = seriesLibrary()): Promise<Template[]> {
  const entries = await readdir(library, { withFileTypes: true }).catch(() => []);
  const found: Template[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    try {
      found.push(await readTemplate(join(library, entry.name), entry.name));
    } catch {
      // Not a template: no template.json, or one that does not read.
    }
  }
  return found.sort((a, b) => b.updated.localeCompare(a.updated) || a.name.localeCompare(b.name));
}

async function templateAt(slug: string, library: string): Promise<{ folder: string; template: Template }> {
  if (!/^[\p{L}\p{N}-]+$/u.test(slug)) throw new Error(`No series template is called "${slug}".`);
  const folder = join(library, slug);
  try {
    return { folder, template: await readTemplate(folder, slug) };
  } catch {
    const known = (await listTemplates(library)).map((t) => t.slug);
    throw new Error(`No series template is called "${slug}"${known.length ? `: ${known.join(', ')}` : '; save a project as one first'}.`);
  }
}

/**
 * The project's files a template keeps, by their path in it: everything but the Studio's state, dot-folders, renders at
 * its root, voices, builds and dependencies, links, its SERIES.md (kept apart) and media over TEMPLATE_FILE_LIMIT, which
 * `left` lists.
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
      if (folder === dir && (RENDER.test(entry.name) || entry.name === SERIES_MD)) continue;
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

/** A SERIES.md to start a series with: where its method, checklist and lessons go. */
const seriesScaffold = (name: string): string => `# ${name}

What every episode of this series is, how it is made, and what each one taught. The Studio gives this file to the agent
in every project made from the template; update it when an episode is done, and carry it back to the template.

## The series

<!-- Its audience, length, voice, look and the parts every episode has. -->

## How an episode is made

<!-- The steps, in order: research, script, voice, scenes, review, export. -->

## Checklist before export

- [ ] Every number shown or said checked against its source.
- [ ] Every file not from the media library cleared for use, and credited.

## Lessons

<!-- Newest first: what went wrong or took long in an episode, and what to do instead. -->
`;

/**
 * Saves a project as a new series template named `name`: its files (templateFiles), its SERIES.md or a scaffold for one,
 * at version 1. The project then counts as made from it, so its later lessons go back with updateTemplate.
 */
export async function saveTemplate(
  dir: string,
  name: string,
  description = '',
  library = seriesLibrary(),
  leaving: string[] = [],
): Promise<{ template: Template; left: string[]; unmet: string[] }> {
  const slug = templateSlug(name);
  const folder = join(library, slug);
  if (await stat(folder).then(() => true, () => false)) throw new Error(`A series template called "${slug}" is there already: update it, or choose another name.`);
  // An episode's own footage, named by its folders: left out now and at every update.
  const leave = [...new Set(leaving.map((path) => projectPath(path.replace(/[\\/]+$/, ''))))];
  for (const path of leave) if (!(await lstat(join(dir, path)).catch(() => null))) throw new Error(`"${path}" names nothing in the project to leave out.`);
  const { files, left } = await templateFiles(dir, leave);
  if (!files.includes('film.tsx')) throw new Error('The project has no film.tsx to start an episode from.');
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
    const series = await readFile(join(dir, SERIES_MD), 'utf8').catch(() => seriesScaffold(name));
    await writeFile(join(partial, SERIES_MD), series);
    const template: Template = { slug, name, description, version: 1, updated: today(), history: [{ version: 1, date: today(), project: projectName(dir), note: 'Saved as a series template.' }], leave };
    await writeTemplate(partial, template);
    await mkdir(library, { recursive: true });
    await rename(partial, folder);
    // The project now has the series' SERIES.md, and counts as made from the template.
    if (!(await stat(join(dir, SERIES_MD)).then(() => true, () => false))) await writeFile(join(dir, SERIES_MD), series);
    await markOrigin(dir, slug, 1);
    return { template, left, unmet };
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
}

const projectName = (dir: string): string => normalize(dir).split(sep).filter(Boolean).pop() ?? dir;

async function markOrigin(dir: string, slug: string, version: number): Promise<void> {
  await mkdir(join(dir, STATE_DIR), { recursive: true });
  await writeFile(join(dir, ORIGIN), `${JSON.stringify({ template: slug, version }, null, 2)}\n`);
}

/** The template a project was made from, and the version it started from; null for a project made from none. */
export async function projectTemplate(dir: string): Promise<{ template: string; version: number } | null> {
  try {
    const raw = JSON.parse(await readFile(join(dir, ORIGIN), 'utf8')) as { template?: unknown; version?: unknown };
    return typeof raw.template === 'string' ? { template: raw.template, version: Number(raw.version) || 1 } : null;
  } catch {
    return null;
  }
}

/**
 * Makes a new episode's project in `dir` from template `slug`: its files and its SERIES.md. The folder is empty or new,
 * or (`made`) one the Studio has just made a project in, holding only its state.
 */
export async function newFromTemplate(slug: string, dir: string, library = seriesLibrary(), made = false): Promise<Template> {
  const { folder, template } = await templateAt(slug, library);
  if (!made) await requireEmpty(dir);
  await mkdir(dir, { recursive: true });
  await cp(join(folder, 'files'), dir, { recursive: true, verbatimSymlinks: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  await cp(join(folder, SERIES_MD), join(dir, SERIES_MD)).catch(() => undefined);
  // What oms init ignores, where the template gives no .gitignore of its own: renders at the root, and the Studio's state.
  if (!made) await writeFile(join(dir, '.gitignore'), '/*.mp4\n/*.srt\n/*.png\n.oms/\n', { flag: 'wx' }).catch(() => undefined);
  await markOrigin(dir, slug, template.version);
  return template;
}

/**
 * Carries an episode back to the template it was made from: the project's SERIES.md, and `files` (paths in the project)
 * as they now are, replacing the template's; the version goes up and `note` is its history's line. A file not in the
 * project, in a dot-folder, or over TEMPLATE_FILE_LIMIT is refused, and nothing is changed.
 */
export async function updateTemplate(dir: string, note: string, files: string[] = [], library = seriesLibrary()): Promise<Template> {
  const { folder, template, series, paths } = await checkUpdate(dir, note, files, library);
  for (const path of paths) {
    await mkdir(dirname(join(folder, 'files', path)), { recursive: true });
    await cp(join(dir, path), join(folder, 'files', path));
  }
  await writeFile(join(folder, SERIES_MD), series);
  const version = template.version + 1;
  const updated: Template = {
    ...template,
    version,
    updated: today(),
    history: [...template.history, { version, date: today(), project: projectName(dir), note: note.trim().slice(0, 300) }],
  };
  await writeTemplate(folder, updated);
  await markOrigin(dir, template.slug, version);
  return updated;
}

/**
 * What an update would carry, checked before anything is asked or written: the project's template, its SERIES.md, and
 * `files` as paths in the project, each a plain file in it (through no linked folder) and not over TEMPLATE_FILE_LIMIT.
 */
export async function checkUpdate(dir: string, note: string, files: string[], library = seriesLibrary()) {
  const origin = await projectTemplate(dir);
  if (!origin) throw new Error('This project was not made from a series template: save it as one first.');
  if (!note.trim()) throw new Error('Say in a line what the episode changes in the template.');
  const { folder, template } = await templateAt(origin.template, library);
  const series = await readFile(join(dir, SERIES_MD), 'utf8').catch(() => {
    throw new Error(`The project has no ${SERIES_MD} to carry back.`);
  });
  const paths = [...new Set(files.map(projectPath))];
  const left = paths.find((path) => template.leave.some((leave) => path === leave || path.startsWith(`${leave}/`)));
  if (left) throw new Error(`"${left}" is in what the template leaves to each episode (${template.leave.join(', ')}).`);
  const root = await realpath(dir);
  for (const path of paths) {
    const found = await lstat(join(dir, path)).catch(() => null);
    const real = found?.isFile() ? await realpath(join(dir, path)) : '';
    if (!found?.isFile() || real !== join(root, ...path.split('/'))) throw new Error(`"${path}" is no file in the project.`);
    if (found.size > TEMPLATE_FILE_LIMIT) throw new Error(`"${path}" is over ${TEMPLATE_FILE_LIMIT / 1024 / 1024} MB: a template keeps what every episode shares, not an episode's footage.`);
  }
  return { folder, template, series, paths };
}

/** What a change to the template would carry: its SERIES.md against the template's, and each file new or changed. */
export async function templateChanges(dir: string, library = seriesLibrary()): Promise<{ template: Template; series: boolean; files: string[] } | null> {
  const origin = await projectTemplate(dir);
  if (!origin) return null;
  const { folder, template } = await templateAt(origin.template, library);
  // Contents are read only where the sizes agree: a file of another size has changed.
  const same = async (a: string, b: string) => {
    const [p, q] = await Promise.all([stat(a).catch(() => null), stat(b).catch(() => null)]);
    if (!p || !q || p.size !== q.size) return false;
    const [x, y] = await Promise.all([readFile(a).catch(() => null), readFile(b).catch(() => null)]);
    return !!x && !!y && x.equals(y);
  };
  const { files } = await templateFiles(dir, template.leave);
  const changed: string[] = [];
  for (const file of files) if (!(await same(join(dir, file), join(folder, 'files', file)))) changed.push(file);
  return { template, series: !(await same(join(dir, SERIES_MD), join(folder, SERIES_MD))), files: changed };
}

/** A new episode of series `slug` in the Studio's workspace: a project named for the series and the day, made from it. */
export async function episodeInWorkspace(workspace: string, slug: unknown, library = seriesLibrary()): Promise<Project> {
  if (typeof slug !== 'string') throw new Error('Choose a series template.');
  const { template } = await templateAt(slug, library);
  const project = await createInWorkspace(workspace, `${template.name} ${today()}`.replace(/[\\/:*?"<>|]/g, ' '));
  await newFromTemplate(slug, project.path, library, true);
  return projectAt(project.path);
}
