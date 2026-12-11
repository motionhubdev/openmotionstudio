// A template's handbook (ADR 0050): HANDBOOK.md, in chapters under fixed English `## ` headings, each written by the
// template's maker or by the person, and the lessons the person's films learned under `## Lessons`, each with a state.
// Everything here is text in, text out, but `handbookIn`, which reads a folder's handbook and builds one from the files it
// replaces.

import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HandbookChapter, HandbookLesson, LessonDecision } from '../shared/api';

/** A template's handbook, at the root of its folder and of every project made from it. */
export const HANDBOOK_MD = 'HANDBOOK.md';
/** What the handbook replaced (ADR 0047): read once to build one where there is none, and never deleted. */
export const SERIES_MD = 'SERIES.md';
export const LESSONS_MD = 'LESSONS.md';

export const BRIEF = 'Brief';
export const STRUCTURE = 'Structure';
export const CRAFT = 'Craft';
export const CHECKLIST = 'Checklist';
export const HOUSE_RULES = 'House rules';
export const LESSONS = 'Lessons';
/** The maker's chapters, in their order. Any other chapter but House rules and Lessons counts as Craft. */
export const MAKER_CHAPTERS = [BRIEF, STRUCTURE, CRAFT, CHECKLIST];

/**
 * How much of a handbook an agent is given at every turn (about 1,500 tokens, as each turn carries it), and the most of
 * the file that is read for it.
 */
export const HANDBOOK_CHARS = 6 * 1024;
export const HANDBOOK_BYTES = 64 * 1024;

interface Chapter {
  heading: string;
  body: string;
}

interface Lesson {
  heading: string;
  status: HandbookLesson['status'];
  /** The chapter a promoted lesson's rule went to. */
  to?: string;
  /** Its text, without its state line. */
  body: string;
}

/** A handbook as read: what comes before its first chapter (its title), its chapters in order, and its lessons. */
export interface Handbook {
  head: string;
  chapters: Chapter[];
  lessonsIntro: string;
  lessons: Lesson[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A chapter's fixed name as the handbook spells it, or its own heading. */
const named = (heading: string) => [...MAKER_CHAPTERS, HOUSE_RULES, LESSONS].find((name) => same(name, heading)) ?? heading.trim();
/** Where a chapter goes when it is written into a handbook that lacks it: Craft's place for one of the maker's own. */
const rank = (heading: string) => {
  const at = [BRIEF, STRUCTURE, CRAFT, CHECKLIST, HOUSE_RULES].indexOf(named(heading));
  return at < 0 ? 2.5 : at;
};
const trimmed = (lines: string[]) => lines.join('\n').replace(/^\s*\n/, '').trimEnd();

/** Splits text at lines that start with `prefix`, outside fenced code: the text before the first, and each part. */
function split(text: string, prefix: string): { before: string[]; parts: { heading: string; lines: string[] }[] } {
  const before: string[] = [];
  const parts: { heading: string; lines: string[] }[] = [];
  let fenced = false;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && line.startsWith(prefix) && line.slice(prefix.length).trim()) parts.push({ heading: line.slice(prefix.length).trim(), lines: [] });
    else (parts.length ? parts[parts.length - 1]!.lines : before).push(line);
  }
  return { before, parts };
}

const STATE = /^Status:\s*(promoted|dismissed)\b(?:\s+to\s+(.+?))?\s*\.?\s*$/i;
const SUGGESTED = /^Suggested rule:\s*(.+?)\s*$/im;

export function parseHandbook(text: string): Handbook {
  const { before, parts } = split(text, '## ');
  const handbook: Handbook = { head: trimmed(before), chapters: [], lessonsIntro: '', lessons: [] };
  for (const { heading, lines } of parts) {
    if (!same(heading, LESSONS)) {
      const at = handbook.chapters.find((chapter) => same(chapter.heading, heading));
      // A chapter written twice reads as one.
      if (at) at.body = [at.body, trimmed(lines)].filter(Boolean).join('\n\n');
      else handbook.chapters.push({ heading: named(heading), body: trimmed(lines) });
      continue;
    }
    const entries = split(lines.join('\n'), '### ');
    handbook.lessonsIntro = [handbook.lessonsIntro, trimmed(entries.before)].filter(Boolean).join('\n\n');
    for (const entry of entries.parts) {
      const state = entry.lines.map((line) => STATE.exec(line.trim())).find(Boolean);
      const body = entry.lines.filter((line) => !STATE.test(line.trim()));
      handbook.lessons.push({
        heading: entry.heading,
        status: state ? (state[1]!.toLowerCase() as Lesson['status']) : 'new',
        ...(state?.[2] ? { to: named(state[2]) } : {}),
        body: trimmed(body),
      });
    }
  }
  return handbook;
}

const lessonText = (lesson: Lesson) =>
  `### ${lesson.heading}\n${lesson.status === 'new' ? '' : `Status: ${lesson.status}${lesson.to ? ` to ${lesson.to}` : ''}\n`}${lesson.body ? `\n${lesson.body}\n` : ''}`;
const chapterText = (chapter: Chapter) => `## ${chapter.heading}\n${chapter.body ? `\n${chapter.body}\n` : ''}`;

/** A handbook as its file: its head, its chapters in their order, then its lessons. */
export function writtenHandbook(handbook: Handbook): string {
  const parts = [handbook.head ? `${handbook.head}\n` : '', ...handbook.chapters.map(chapterText)];
  if (handbook.lessons.length || handbook.lessonsIntro) {
    parts.push(`## ${LESSONS}\n${handbook.lessonsIntro ? `\n${handbook.lessonsIntro}\n` : ''}`, ...handbook.lessons.map(lessonText));
  }
  return parts.filter(Boolean).join('\n');
}

/** A handbook with chapter `heading`'s text set to `body`: in its place, or where it belongs when the handbook lacks it. */
function withChapter(handbook: Handbook, heading: string, body: string): Handbook {
  const name = named(heading);
  const chapters = handbook.chapters.map((chapter) => (same(chapter.heading, name) ? { heading: chapter.heading, body: body.trim() } : chapter));
  if (!handbook.chapters.some((chapter) => same(chapter.heading, name))) {
    const at = chapters.findIndex((chapter) => rank(chapter.heading) > rank(name));
    chapters.splice(at < 0 ? chapters.length : at, 0, { heading: name, body: body.trim() });
  }
  return { ...handbook, chapters };
}

/** Is chapter `heading` the person's, in a template whose origin is `from`: House rules always, and all of their own. */
export const personsChapter = (heading: string, mine: boolean) => mine || same(heading, HOUSE_RULES);

/**
 * A template's handbook as its page shows it: the maker's four chapters and House rules always (empty where missing),
 * any other chapter of the maker's after Craft, each with whose it is, and its lessons with which go to an agent.
 */
export function handbookPage(text: string, mine: boolean): { title: string; chapters: HandbookChapter[]; lessons: HandbookLesson[] } {
  const handbook = parseHandbook(text);
  let all = handbook;
  for (const name of [...MAKER_CHAPTERS, HOUSE_RULES]) if (!all.chapters.some((chapter) => same(chapter.heading, name))) all = withChapter(all, name, '');
  const given = new Set(handbookShare(text).given);
  const ordered = [...all.chapters].sort((a, b) => rank(a.heading) - rank(b.heading));
  return {
    title: handbook.head.replace(/^#\s+/, '').split('\n')[0]!.trim(),
    chapters: ordered.map((chapter) => ({ heading: chapter.heading, text: chapter.body, owner: personsChapter(chapter.heading, mine) ? 'person' : 'maker' })),
    lessons: handbook.lessons.map((lesson) => {
      const suggested = SUGGESTED.exec(lesson.body)?.[1];
      return { heading: lesson.heading, text: lesson.body, status: lesson.status, ...(lesson.to ? { to: lesson.to } : {}), ...(suggested ? { suggested } : {}), given: given.has(lesson.heading) };
    }),
  };
}

/** Writes chapter `heading` of a handbook, refused where it is not the person's. Lessons are decided, not written. */
export function writeChapter(text: string, heading: string, body: string, mine: boolean): string {
  if (same(heading, LESSONS)) throw new Error('Lessons are promoted or dismissed one by one, not written.');
  if (!personsChapter(heading, mine)) throw new Error(`“${named(heading)}” is the template's maker's: write your own rules under ${HOUSE_RULES}.`);
  return writtenHandbook(withChapter(parseHandbook(text), heading, body));
}

/**
 * Decides lesson `heading`, still new: dismissed, or promoted, its rule a bullet at the end of chapter `to` (House rules,
 * or on a template of the person's own any of its chapters). The lesson stays, marked, and goes to no agent again.
 */
export function decideLesson(text: string, heading: string, decision: LessonDecision, mine: boolean): string {
  let handbook = parseHandbook(text);
  const lesson = handbook.lessons.find((entry) => entry.heading === heading);
  if (!lesson) throw new Error(`The handbook has no lesson “${heading}”.`);
  if (lesson.status !== 'new') throw new Error(`The lesson “${heading}” was ${lesson.status} already.`);
  if ('dismiss' in decision) lesson.status = 'dismissed';
  else {
    const rule = decision.rule.replace(/\s+/g, ' ').trim();
    if (!rule) throw new Error('Write the rule the lesson becomes.');
    if (same(decision.to, LESSONS) || !personsChapter(decision.to, mine)) throw new Error(`A rule goes to ${HOUSE_RULES}${mine ? ' or one of the template’s chapters' : ''}.`);
    const to = named(decision.to);
    const body = handbook.chapters.find((chapter) => same(chapter.heading, to))?.body ?? '';
    handbook = withChapter(handbook, to, `${body ? `${body}\n` : ''}- ${rule}`);
    lesson.status = 'promoted';
    lesson.to = to;
  }
  return writtenHandbook(handbook);
}

/** The maker's part of a handbook: its head and every chapter but House rules and Lessons. */
const makersPart = (handbook: Handbook): Handbook => ({ head: handbook.head, chapters: handbook.chapters.filter((c) => !same(c.heading, HOUSE_RULES)), lessonsIntro: '', lessons: [] });
const houseRules = (handbook: Handbook) => handbook.chapters.filter((c) => same(c.heading, HOUSE_RULES));

/**
 * A copy's handbook after its maker's update (a newer built-in or catalog version): the maker's chapters from `incoming`,
 * House rules and Lessons kept from `current`.
 */
export function makerUpdated(current: string, incoming: string): string {
  const kept = parseHandbook(current);
  const made = makersPart(parseHandbook(incoming));
  return writtenHandbook({ ...made, chapters: [...made.chapters, ...houseRules(kept)], lessonsIntro: kept.lessonsIntro, lessons: kept.lessons });
}

/**
 * A handbook as a .omt carries it: the maker's chapters, never Lessons. On a template of the person's own, its House rules
 * are its method too, folded into the end of Craft.
 */
export function packedHandbook(text: string, mine: boolean): string {
  const handbook = parseHandbook(text);
  const made = makersPart(handbook);
  const rules = houseRules(handbook)[0]?.body ?? '';
  if (!mine || !rules) return writtenHandbook(made);
  const craft = made.chapters.find((chapter) => same(chapter.heading, CRAFT))?.body ?? '';
  return writtenHandbook(withChapter(made, CRAFT, `${craft ? `${craft}\n\n` : ''}### ${HOUSE_RULES}\n\n${rules}`));
}

/**
 * A template's handbook once a film made from it is carried back: the film's new lessons (by heading) added after the
 * template's, whose states stay; the film's other chapters too where the template is the person's own (`mine`).
 */
export function carriedBack(template: string, film: string, mine: boolean): string {
  const into = parseHandbook(template);
  const from = parseHandbook(film);
  const had = new Set(into.lessons.map((lesson) => lesson.heading));
  const lessons = [...into.lessons, ...from.lessons.filter((lesson) => !had.has(lesson.heading)).map(({ to: _to, ...lesson }) => ({ ...lesson, status: 'new' as const }))];
  const base = mine ? from : into;
  return writtenHandbook({ head: base.head, chapters: base.chapters, lessonsIntro: into.lessonsIntro || from.lessonsIntro, lessons });
}

/** What carrying film's handbook back would change: how many lessons it adds, and whether its other chapters differ. */
export function handbookChanges(template: string, film: string): { lessons: number; chapters: boolean } {
  const into = parseHandbook(template);
  const from = parseHandbook(film);
  const had = new Set(into.lessons.map((lesson) => lesson.heading));
  const rest = (handbook: Handbook) => writtenHandbook({ ...handbook, lessonsIntro: '', lessons: [] });
  return { lessons: from.lessons.filter((lesson) => !had.has(lesson.heading)).length, chapters: rest(into) !== rest(from) };
}

/** Moves every Markdown heading in `text` down a level, so it sits inside a chapter. */
const lowered = (text: string) => {
  let fenced = false;
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      return !fenced && /^#{1,5} /.test(line) ? `#${line}` : line;
    })
    .join('\n');
};

/**
 * A handbook built from a SERIES.md and a LESSONS.md (ADR 0047): SERIES.md's title its title and the rest of it under
 * Craft, its headings a level down; each dated `## ` section of LESSONS.md a new lesson.
 */
export function handbookFromOld(series: string, lessons: string): string {
  const text = series.replace(/\r\n/g, '\n').trim();
  const title = /^# +(.+)$/.exec(text.split('\n')[0] ?? '')?.[1]?.trim();
  const method = title ? text.split('\n').slice(1).join('\n').trim() : text;
  const old = split(lessons, '## ');
  return writtenHandbook({
    head: title ? `# ${title}` : '',
    chapters: method ? [{ heading: CRAFT, body: lowered(method) }] : [],
    lessonsIntro: '',
    lessons: old.parts.map(({ heading, lines }) => ({ heading, status: 'new', body: trimmed(lowered(lines.join('\n')).split('\n')) })),
  });
}

/**
 * The handbook in `dir` (a template's folder or a project): HANDBOOK.md, or one built from its SERIES.md and LESSONS.md
 * and written beside them, which stay; null where it has none of them.
 */
export async function handbookIn(dir: string): Promise<string | null> {
  const read = (name: string) =>
    readFile(join(dir, name), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    });
  const handbook = await read(HANDBOOK_MD);
  if (handbook !== null) return handbook;
  const [series, lessons] = await Promise.all([read(SERIES_MD), read(LESSONS_MD)]);
  if (series === null && lessons === null) return null;
  const built = handbookFromOld(series ?? '', lessons ?? '');
  await writeHandbook(dir, built);
  return built;
}

/** Writes a handbook into `dir` whole, through a partial file. */
export async function writeHandbook(dir: string, text: string): Promise<void> {
  const file = join(dir, HANDBOOK_MD);
  await writeFile(`${file}.partial`, text.endsWith('\n') ? text : `${text}\n`);
  await rename(`${file}.partial`, file);
}

/** The headings an agent is told of where a part is not given: the part's own, and its `###` lines. */
const headingsOf = (prefix: string, heading: string, body: string) => [`${prefix} ${heading}`, ...split(body, '### ').parts.map((part) => `### ${part.heading}`)];

/**
 * A handbook as an agent is given it, in `most` characters: its head and chapters but Lessons, in order, each whole where
 * it fits in what is left, else by its headings (`rest`); then its new lessons, the newest (last) first, whole while they
 * fit (`lessons`, and their headings `given`), and the headings of the new ones after (`older`). Promoted and dismissed
 * lessons are not given: their rules are, in their chapters.
 */
export function handbookShare(text: string, most = HANDBOOK_CHARS): { text: string; rest: string[]; lessons: string; given: string[]; older: string[] } {
  const handbook = parseHandbook(text);
  const kept: string[] = [];
  const rest: string[] = [];
  let left = most;
  if (handbook.head) {
    kept.push(handbook.head.slice(0, left));
    left -= kept[0]!.length;
  }
  for (const chapter of handbook.chapters) {
    const whole = chapterText(chapter);
    if (whole.length + 1 <= left) {
      kept.push(whole);
      left -= whole.length + 1;
    } else rest.push(...headingsOf('##', chapter.heading, chapter.body));
  }
  const fresh = handbook.lessons.filter((lesson) => lesson.status === 'new').reverse();
  const given: string[] = [];
  const lessons: string[] = [];
  let i = 0;
  for (; i < fresh.length; i++) {
    const whole = lessonText(fresh[i]!);
    if (whole.length + 1 > left) break;
    lessons.push(whole);
    given.push(fresh[i]!.heading);
    left -= whole.length + 1;
  }
  return { text: kept.join('\n'), rest, lessons: lessons.join('\n'), given, older: fresh.slice(i).map((lesson) => `### ${lesson.heading}`) };
}
