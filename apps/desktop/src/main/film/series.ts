// What an episode of a series already has, for its agent (ADR 0046): the series' own scenes and pieces, its logos and
// its media's folders, read from the project each time so it never goes stale; and what the episode's code imports that
// the template left to each episode, so the agent replaces it before anything else.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import type { FilmIssue, TemplateFrom } from '../../shared/api';
import { STATE_DIR } from '../project';
import { NOT_SOURCES, SOURCE, files } from './reminders';

/** Where a project made from a template says which (templates.ts, ADR 0047); a function, as project.ts loads this module. */
export const originFile = (dir: string): string => join(dir, STATE_DIR, 'template.json');

/** The template a project was made from: its source and version, and its folder in My templates once it has one. */
export interface ProjectOrigin {
  from: TemplateFrom;
  id: string;
  version: number;
  folder?: string;
}

/**
 * The template a project was made from; null for a project made from none. A record of 0046's ({ template, version }) is
 * a template of the person's own, in the folder it names.
 */
export async function projectTemplate(dir: string): Promise<ProjectOrigin | null> {
  try {
    const raw = JSON.parse(await readFile(originFile(dir), 'utf8')) as Record<string, unknown>;
    const version = Number(raw.version) || 1;
    if (typeof raw.template === 'string') return { from: 'mine', id: raw.template, version, folder: raw.template };
    if ((raw.from !== 'builtin' && raw.from !== 'catalog' && raw.from !== 'mine') || typeof raw.id !== 'string') return null;
    return { from: raw.from, id: raw.id, version, ...(typeof raw.folder === 'string' ? { folder: raw.folder } : {}) };
  } catch {
    return null;
  }
}

/** The most the inventory says, in characters: a few hundred tokens beside SERIES.md. */
const INVENTORY_CHARS = 3 * 1024;
/** Where a series keeps its logos, each the official mark of a tool or model named on screen. */
export const BRAND = 'media/brand';

/** A media file a source imports or names: `media/...` as a string in it, resolved from the file that names it. */
const MEDIA_PATH = /['"`]((?:\.{1,2}\/)*media\/[^'"`\s]+)['"`]/g;

/** Each media file the project's sources name, with the source naming it. */
export async function mediaImports(dir: string): Promise<{ from: string; path: string }[]> {
  const sources = (await files(dir, '', (name) => NOT_SOURCES.has(name))).filter((path) => SOURCE.test(path) && !path.endsWith('.json'));
  const found: { from: string; path: string }[] = [];
  for (const from of sources) {
    // Without its comments: an example path in one is not a file the film uses.
    // A line comment only where a line starts with one, so a '//' in a string is left alone.
    const text = (await readFile(join(dir, from), 'utf8').catch(() => '')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const match of text.matchAll(MEDIA_PATH)) {
      const named = match[1]!;
      const path = named.startsWith('.') ? posix.normalize(posix.join(posix.dirname(from), named)) : named;
      if (path.startsWith('media/')) found.push({ from, path });
    }
  }
  return found;
}

/** The media files the sources name that the project does not have: what a template left to each episode, say. */
export async function missingMedia(dir: string): Promise<{ from: string; path: string }[]> {
  return (await mediaImports(dir)).filter(({ path }) => !existsSync(join(dir, path)));
}

/** An exported component of the series' parts, with the comment above it that says what it is for. */
const EXPORT = /(?:\/\*\*((?:(?!\*\/)[\s\S])*)\*\/[ \t]*\n?[ \t]*|\/\/[ \t]*([^\n]*)\n[ \t]*)?export\s+(?:const|function)\s+([A-Z][A-Za-z0-9]*)/g;

/** The components a source file exports, each with its comment's first line, if it has one. */
export function componentsIn(text: string): { name: string; about?: string }[] {
  return [...text.matchAll(EXPORT)].map((match) => {
    const about = (match[1] ?? match[2] ?? '').replace(/^\s*\*\s?/gm, '').trim().split('\n')[0]?.trim();
    // A rule of dashes is a divider, not a description.
    const said = about && /[A-Za-z]/.test(about) ? (about.length > 90 ? `${about.slice(0, 89)}…` : about) : undefined;
    return { name: match[3]!, ...(said ? { about: said } : {}) };
  }).filter((c) => !/^[A-Z0-9_]+$/.test(c.name));
}

const listed = (items: string[], most: number) => `${items.slice(0, most).join(', ')}${items.length > most ? `, and ${items.length - most} more` : ''}`;

/**
 * What the episode in `dir` already has, as the agent is told it beside SERIES.md: the series' scenes and pieces (each
 * source's exported components), its logos in media/brand, its media's folders, and the media its code names that it
 * does not have. Empty when there is nothing to say.
 */
export async function seriesInventory(dir: string): Promise<string> {
  const lines: string[] = [];
  const sources = (await files(dir, '', (name) => NOT_SOURCES.has(name))).filter((path) => /\.(tsx|jsx)$/.test(path));
  for (const source of sources) {
    const components = componentsIn(await readFile(join(dir, source), 'utf8').catch(() => ''));
    if (components.length) lines.push(`- ${source}: ${components.map((c) => (c.about ? `${c.name} (${c.about})` : c.name)).join(', ')}`);
  }
  const media = await files(dir, 'media', () => false);
  const brand = media.filter((path) => path.startsWith(`${BRAND}/`)).map((path) => posix.basename(path));
  const folders = new Map<string, number>();
  for (const path of media) {
    const folder = path.split('/').slice(0, 2).join('/');
    if (folder.includes('.')) continue;
    folders.set(folder, (folders.get(folder) ?? 0) + 1);
  }
  const missing = await missingMedia(dir);
  const parts: string[] = [];
  // What matters most first: the inventory is cut at its end.
  if (missing.length)
    parts.push(
      `Its code names media this episode does not have, which the series leaves to each episode. Replace these with this episode's own, or drop them, first: ${listed(
        missing.map(({ from, path }) => `${path} (in ${from})`),
        12,
      )}.`,
    );
  if (brand.length) parts.push(`Its logos, in ${BRAND}/: ${listed(brand, 40)}. Draw a tool's or model's logo from there; fetch one only when it is missing, and keep it there.`);
  if (folders.size) parts.push(`Its media's folders: ${[...folders].map(([folder, n]) => `${folder}/ (${n})`).join(', ')}. Keep a new file in the folder of its kind.`);
  if (lines.length) parts.push(`Its scenes and pieces, by the file that exports them. Use these before writing new ones, so the episode looks like the others:\n${lines.join('\n')}`);
  const text = parts.join('\n\n');
  return text.length > INVENTORY_CHARS ? `${text.slice(0, INVENTORY_CHARS)}…` : text;
}

/**
 * A series' own checks of an episode: a logo the film draws from outside media/brand when the series keeps its logos
 * there, which is either a copy of one it has or a mark a tool's own site did not give. Empty for a project of no series.
 */
export async function seriesIssues(dir: string): Promise<FilmIssue[]> {
  if (!existsSync(originFile(dir)) || !existsSync(join(dir, BRAND))) return [];
  const strays = [...new Set((await mediaImports(dir)).map(({ path }) => path).filter((path) => /logo/i.test(posix.basename(path)) && !path.startsWith(`${BRAND}/`)))];
  return strays.map((path) => ({
    id: `logo-${path}`,
    kind: 'layout',
    severity: 'warning',
    text: `${path} is a logo outside ${BRAND}/, where the series keeps the official marks. Use the one there, or put this one there if it is the official mark.`,
  }));
}
