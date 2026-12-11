// What a check reminds the person of and cannot judge for them: files the film uses that did not come from the media
// library (whose licence and credit are theirs to confirm), and the numbers it shows or says (whose sources are theirs to
// check). A reminder is a warning of kind `reminder`; once confirmed it is kept in .oms/acknowledged.json, a file by its
// size and modification time and the numbers by the list of them, so it comes back only when what it is about changes.

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, posix, relative, sep } from 'node:path';
import type { FilmIssue } from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import { CREDITS, NOT_STATED, type Credit, readCredits } from '../media';

const ACKNOWLEDGED = join('.oms', 'acknowledged.json');
/** The project's own folders that hold no source of the film. */
export const NOT_SOURCES = new Set(['node_modules', '.oms', '.git', 'voice', 'build', 'out', 'dist', 'media']);
/** The files that can load media: not notes, which may name a file the film never uses. */
export const SOURCE = /\.(tsx?|jsx?|mjs|css|json)$/;
/** At most this many of a reminder's items are named in it. */
const NAMED = 8;

interface Acknowledged {
  /** Each confirmed file, by its path in the project, as its size and modification time then. */
  licence?: Record<string, string>;
  /** The numbers confirmed, as the hash of their list. */
  numbers?: string[];
}

const hash = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex').slice(0, 16);

async function readAcknowledged(dir: string): Promise<Acknowledged> {
  try {
    return JSON.parse(await readFile(join(dir, ACKNOWLEDGED), 'utf8')) as Acknowledged;
  } catch {
    return {};
  }
}

/** The files under `under` in the project, by their paths in it, leaving out dot names and what `skip` names. */
export async function files(dir: string, under: string, skip: (name: string) => boolean): Promise<string[]> {
  const found: string[] = [];
  const walk = async (folder: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || skip(entry.name)) continue;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) found.push(relative(dir, path).split(sep).join(posix.sep));
    }
  };
  await walk(join(dir, under));
  return found.sort();
}

/**
 * The files in media/ the film's sources name (by their path or their file name) that are not in media/credits.json: what
 * the person brought, generated or downloaded themselves. A face `oms font` cut (media/fonts/) carries its own licence.
 */
export async function unlistedMedia(dir: string): Promise<{ path: string; hash: string }[]> {
  const media = (await files(dir, 'media', () => false)).filter((path) => path !== CREDITS && !path.startsWith('media/fonts/'));
  if (!media.length) return [];
  const credited = await readCredits(dir).catch(() => ({}) as Record<string, Credit>);
  // A work fetched with its source is credited, but its licence, which its author did not state, is still the person's to confirm.
  const settled = (path: string) => path in credited && credited[path]?.licence !== NOT_STATED;
  const sources = await Promise.all(
    (await files(dir, '', (name) => NOT_SOURCES.has(name))).filter((path) => SOURCE.test(path)).map((path) => readFile(join(dir, path), 'utf8').catch(() => '')),
  );
  const text = sources.join('\n');
  const used = media.filter((path) => !settled(path) && (text.includes(path) || text.includes(posix.basename(path))));
  // A file as it is now by its size and when it was written: a clip of 160 MB is not read on every check.
  return Promise.all(
    used.map(async (path) => {
      const { size, mtimeMs } = await stat(join(dir, path));
      return { path, hash: `${size}-${Math.round(mtimeMs)}` };
    }),
  );
}

/** Seconds as a clock writes them (1:05, 0:02:30), not numbers a source vouches for. */
const CLOCK = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const NUMBER = /[$€£¥]?\s?\d+(?:[.,]\d+)*(?:\s?(?:%|[KMB](?![A-Za-z])|万|亿))?/g;

/**
 * The numbers in `texts` a source would vouch for: a figure of two digits or more, or one with a currency, a decimal, a
 * percentage or a magnitude. A single digit, a count such as 01, and a time on a clock are left out.
 */
export function numbersIn(texts: string[]): string[] {
  const found = new Set<string>();
  for (const text of texts)
    for (const match of text.replace(CLOCK, ' ').matchAll(NUMBER)) {
      const number = match[0].trim();
      const digits = number.replace(/\D/g, '');
      const marked = /[$€£¥%KMB万亿]/.test(number) || /\d[.,]\d/.test(number);
      if ((digits.length >= 2 || marked) && !/^0\d$/.test(number)) found.add(number);
    }
  return [...found];
}

const listed = (items: string[]): string => `${items.slice(0, NAMED).join(', ')}${items.length > NAMED ? `, and ${items.length - NAMED} more` : ''}`;

/**
 * The film's reminders, those not yet confirmed: `licence` for the media files not from the library it uses, and
 * `numbers-<hash>` for the numbers its lines say and its frames (`texts`, what a check read off them) show.
 */
export async function reminders(dir: string, film: Pick<FilmInfo, 'scenes'>, texts: string[]): Promise<FilmIssue[]> {
  const acknowledged = await readAcknowledged(dir);
  const issues: FilmIssue[] = [];
  const unconfirmed = (await unlistedMedia(dir)).filter((file) => acknowledged.licence?.[file.path] !== file.hash);
  if (unconfirmed.length)
    issues.push({
      id: 'licence',
      kind: 'reminder',
      severity: 'warning',
      text: `The film uses ${unconfirmed.length === 1 ? 'a file' : `${unconfirmed.length} files`} not taken from the media library (${listed(unconfirmed.map((f) => f.path))}). Confirm you may use ${unconfirmed.length === 1 ? 'it' : 'them'}, and credit ${unconfirmed.length === 1 ? 'it' : 'them'} as the terms ask.`,
    });
  const numbers = numbersIn([...film.scenes.flatMap((scene) => scene.lines.map((line) => line.text)), ...texts]).sort();
  const key = hash(numbers.join('\n'));
  if (numbers.length && !acknowledged.numbers?.includes(key))
    issues.push({
      id: `numbers-${key}`,
      kind: 'reminder',
      severity: 'warning',
      text: `The film shows or says ${numbers.length === 1 ? 'a number' : `${numbers.length} numbers`} (${listed(numbers)}). Check ${numbers.length === 1 ? 'it' : 'each'} against its source.`,
    });
  return issues;
}

/** Keeps a reminder confirmed: `licence`, every file it is about as it is now; `numbers-<hash>`, that list of numbers. */
export async function confirmReminder(dir: string, id: string): Promise<void> {
  const acknowledged = await readAcknowledged(dir);
  if (id === 'licence') {
    acknowledged.licence = { ...acknowledged.licence, ...Object.fromEntries((await unlistedMedia(dir)).map((file) => [file.path, file.hash])) };
  } else if (/^numbers-[0-9a-f]{16}$/.test(id)) {
    acknowledged.numbers = [...new Set([...(acknowledged.numbers ?? []), id.slice('numbers-'.length)])].slice(-50);
  } else {
    throw new Error(`No reminder is called "${id}": confirm licence, or the numbers-… one a check names.`);
  }
  await mkdir(join(dir, '.oms'), { recursive: true });
  await writeFile(join(dir, ACKNOWLEDGED), `${JSON.stringify(acknowledged, null, 2)}\n`);
}
