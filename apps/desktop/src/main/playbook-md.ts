// A playbook's PLAYBOOK.md (ADR 0050, 0052): chapters under fixed English `## ` headings, any of which the person or an
// agent may change, and the lessons the films learned under `## Lessons`, each with a state. A playbook keeps its
// PLAYBOOK.md as it was at its last version beside it, to show what changed since. Everything here is text in, text out,
// but `playbookMdIn`, which reads a folder's PLAYBOOK.md and builds one from the files it replaced.

import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PlaybookMdChapter, PlaybookMdLesson, LessonDecision } from '../shared/api';

/** A playbook's PLAYBOOK.md, at the root of its folder and of every project made from it. */
export const PLAYBOOK_MD = 'PLAYBOOK.md';
/** What the playbook replaced (ADR 0047): read once to build one where there is none, and never deleted. */
export const SERIES_MD = 'SERIES.md';
export const LESSONS_MD = 'LESSONS.md';

export const BRIEF = 'Brief';
/** What each film brings of its own (its data, footage, script or voice), and where it goes. */
export const INPUTS = 'Inputs';
export const STRUCTURE = 'Structure';
export const CRAFT = 'Craft';
export const CHECKLIST = 'Checklist';
export const HOUSE_RULES = 'House rules';
export const LESSONS = 'Lessons';
/** The chapters a playbook always has, in their order: any other sits after Craft, and Lessons is last. */
export const CHAPTERS = [BRIEF, INPUTS, STRUCTURE, CRAFT, CHECKLIST, HOUSE_RULES];

/**
 * How much of a playbook an agent is given at every turn (about 1,500 tokens, as each turn carries it), and the most of
 * the file that is read for it.
 */
export const PLAYBOOK_MD_CHARS = 6 * 1024;
export const PLAYBOOK_MD_BYTES = 64 * 1024;

interface Chapter {
  heading: string;
  body: string;
}

interface Lesson {
  heading: string;
  status: PlaybookMdLesson['status'];
  /** The chapter a promoted lesson's rule went to. */
  to?: string;
  /** Its text, without its state line. */
  body: string;
}

/** A playbook as read: what comes before its first chapter (its title), its chapters in order, and its lessons. */
export interface PlaybookMd {
  head: string;
  chapters: Chapter[];
  lessonsIntro: string;
  lessons: Lesson[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A chapter's fixed name as the playbook spells it, or its own heading. */
const named = (heading: string) => [...CHAPTERS, LESSONS].find((name) => same(name, heading)) ?? heading.trim();
/** Where a chapter goes when it is written into a playbook that lacks it: after Craft for one of its own. */
const rank = (heading: string) => {
  const at = CHAPTERS.indexOf(named(heading));
  return at < 0 ? CHAPTERS.indexOf(CRAFT) + 0.5 : at;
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

export function parsePlaybookMd(text: string): PlaybookMd {
  const { before, parts } = split(text, '## ');
  const playbookMd: PlaybookMd = { head: trimmed(before), chapters: [], lessonsIntro: '', lessons: [] };
  for (const { heading, lines } of parts) {
    if (!same(heading, LESSONS)) {
      const at = playbookMd.chapters.find((chapter) => same(chapter.heading, heading));
      // A chapter written twice reads as one.
      if (at) at.body = [at.body, trimmed(lines)].filter(Boolean).join('\n\n');
      else playbookMd.chapters.push({ heading: named(heading), body: trimmed(lines) });
      continue;
    }
    const entries = split(lines.join('\n'), '### ');
    playbookMd.lessonsIntro = [playbookMd.lessonsIntro, trimmed(entries.before)].filter(Boolean).join('\n\n');
    for (const entry of entries.parts) {
      const state = entry.lines.map((line) => STATE.exec(line.trim())).find(Boolean);
      const body = entry.lines.filter((line) => !STATE.test(line.trim()));
      playbookMd.lessons.push({
        heading: entry.heading,
        status: state ? (state[1]!.toLowerCase() as Lesson['status']) : 'new',
        ...(state?.[2] ? { to: named(state[2]) } : {}),
        body: trimmed(body),
      });
    }
  }
  return playbookMd;
}

const lessonText = (lesson: Lesson) =>
  `### ${lesson.heading}\n${lesson.status === 'new' ? '' : `Status: ${lesson.status}${lesson.to ? ` to ${lesson.to}` : ''}\n`}${lesson.body ? `\n${lesson.body}\n` : ''}`;
const chapterText = (chapter: Chapter) => `## ${chapter.heading}\n${chapter.body ? `\n${chapter.body}\n` : ''}`;

/** A playbook as its file: its head, its chapters in their order, then its lessons. */
export function writtenPlaybookMd(playbookMd: PlaybookMd): string {
  const parts = [playbookMd.head ? `${playbookMd.head}\n` : '', ...playbookMd.chapters.map(chapterText)];
  if (playbookMd.lessons.length || playbookMd.lessonsIntro) {
    parts.push(`## ${LESSONS}\n${playbookMd.lessonsIntro ? `\n${playbookMd.lessonsIntro}\n` : ''}`, ...playbookMd.lessons.map(lessonText));
  }
  return parts.filter(Boolean).join('\n');
}

/** A playbook with chapter `heading`'s text set to `body`: in its place, or where it belongs when the playbook lacks it. */
function withChapter(playbookMd: PlaybookMd, heading: string, body: string): PlaybookMd {
  const name = named(heading);
  const chapters = playbookMd.chapters.map((chapter) => (same(chapter.heading, name) ? { heading: chapter.heading, body: body.trim() } : chapter));
  if (!playbookMd.chapters.some((chapter) => same(chapter.heading, name))) {
    const at = chapters.findIndex((chapter) => rank(chapter.heading) > rank(name));
    chapters.splice(at < 0 ? chapters.length : at, 0, { heading: name, body: body.trim() });
  }
  return { ...playbookMd, chapters };
}

/**
 * A playbook's PLAYBOOK.md as its page shows it: its fixed chapters always (empty where missing), any other after Craft, and
 * any `previous` had that it dropped, each with its text in `previous`, PLAYBOOK.md at the playbook's last version
 * (none where there is no earlier version); and its lessons, with which go to an agent and which are new since `previous`.
 */
export function playbookMdPage(text: string, previous: string | null): { title: string; chapters: PlaybookMdChapter[]; lessons: PlaybookMdLesson[] } {
  const playbookMd = parsePlaybookMd(text);
  const before = previous === null ? null : parsePlaybookMd(previous);
  let all = playbookMd;
  for (const name of [...CHAPTERS, ...(before?.chapters.map((chapter) => chapter.heading) ?? [])]) {
    if (!all.chapters.some((chapter) => same(chapter.heading, name))) all = withChapter(all, name, '');
  }
  const given = new Set(playbookMdShare(text).given);
  const was = (heading: string) => before?.chapters.find((chapter) => same(chapter.heading, heading))?.body ?? '';
  const ordered = [...all.chapters].sort((a, b) => rank(a.heading) - rank(b.heading));
  const lessonsBefore = new Map(before?.lessons.map((lesson) => [lesson.heading, lesson.status]));
  return {
    title: playbookMd.head.replace(/^#\s+/, '').split('\n')[0]!.trim(),
    chapters: ordered.map((chapter) => ({ heading: chapter.heading, text: chapter.body, ...(before ? { previous: was(chapter.heading) } : {}) })),
    lessons: playbookMd.lessons.map((lesson) => {
      const suggested = SUGGESTED.exec(lesson.body)?.[1];
      const changed = !!before && lessonsBefore.get(lesson.heading) !== lesson.status;
      return { heading: lesson.heading, text: lesson.body, status: lesson.status, ...(lesson.to ? { to: lesson.to } : {}), ...(suggested ? { suggested } : {}), given: given.has(lesson.heading), changed };
    }),
  };
}

/** Writes chapter `heading` of a playbook. Lessons are decided, not written. */
export function writeChapter(text: string, heading: string, body: string): string {
  if (same(heading, LESSONS)) throw new Error('Lessons are promoted or dismissed one by one, not written.');
  return writtenPlaybookMd(withChapter(parsePlaybookMd(text), heading, body));
}

/**
 * Decides lesson `heading`, still new: dismissed, or promoted, its rule a bullet at the end of chapter `to` (any but
 * Lessons). The lesson stays, marked, and goes to no agent again.
 */
export function decideLesson(text: string, heading: string, decision: LessonDecision): string {
  let playbookMd = parsePlaybookMd(text);
  const lesson = playbookMd.lessons.find((entry) => entry.heading === heading);
  if (!lesson) throw new Error(`The playbook has no lesson “${heading}”.`);
  if (lesson.status !== 'new') throw new Error(`The lesson “${heading}” was ${lesson.status} already.`);
  if ('dismiss' in decision) lesson.status = 'dismissed';
  else {
    const rule = decision.rule.replace(/\s+/g, ' ').trim();
    if (!rule) throw new Error('Write the rule the lesson becomes.');
    if (same(decision.to, LESSONS) || !decision.to.trim()) throw new Error('A rule goes to one of the playbook’s chapters.');
    const to = named(decision.to);
    const body = playbookMd.chapters.find((chapter) => same(chapter.heading, to))?.body ?? '';
    playbookMd = withChapter(playbookMd, to, `${body ? `${body}\n` : ''}- ${rule}`);
    lesson.status = 'promoted';
    lesson.to = to;
  }
  return writtenPlaybookMd(playbookMd);
}

/** The text of each of a playbook's chapters, by its name. */
const bodies = (playbookMd: PlaybookMd) => new Map(playbookMd.chapters.map((chapter) => [named(chapter.heading).toLowerCase(), chapter.body]));

/** The chapters of `current` that differ from `base`, the maker's text of the version it has: what the person changed. */
export function changedChapters(current: string, base: string): string[] {
  const was = bodies(parsePlaybookMd(base));
  const now = bodies(parsePlaybookMd(current));
  const names = [...parsePlaybookMd(current).chapters, ...parsePlaybookMd(base).chapters].map((chapter) => named(chapter.heading));
  return [...new Set(names)].filter((name) => (now.get(name.toLowerCase()) ?? '') !== (was.get(name.toLowerCase()) ?? ''));
}

/**
 * A copy's playbook after its maker's update (a newer built-in or catalog version), chapter by chapter against `base`, the
 * maker's text of the version the copy had: one the person left as it was is the new version's; one the maker left is
 * the person's; one both changed stays the person's. Its lessons are the copy's, with the new version's it lacks after
 * them. Without a base (a copy of an earlier Studio) every chapter the new version has is the new version's.
 */
export function makerUpdated(current: string, incoming: string, base: string | null): string {
  const kept = parsePlaybookMd(current);
  const made = parsePlaybookMd(incoming);
  const mine = bodies(kept);
  const theirs = bodies(made);
  const was = base === null ? null : bodies(parsePlaybookMd(base));
  const key = (heading: string) => named(heading).toLowerCase();
  const changed = (name: string) => was !== null && (mine.get(name) ?? '') !== (was.get(name) ?? '');
  const chapters: Chapter[] = [];
  for (const chapter of made.chapters) chapters.push(changed(key(chapter.heading)) && mine.has(key(chapter.heading)) ? { heading: chapter.heading, body: mine.get(key(chapter.heading))! } : chapter);
  // A chapter only the copy has stays, unless it is one the maker dropped that the person never changed.
  for (const chapter of kept.chapters) {
    const name = key(chapter.heading);
    if (theirs.has(name)) continue;
    if (was !== null && was.has(name) && !changed(name)) continue;
    const at = chapters.findIndex((other) => rank(other.heading) > rank(chapter.heading));
    chapters.splice(at < 0 ? chapters.length : at, 0, chapter);
  }
  const had = new Set(kept.lessons.map((lesson) => lesson.heading));
  const head = base !== null && kept.head !== parsePlaybookMd(base).head ? kept.head : made.head;
  return writtenPlaybookMd({ head, chapters, lessonsIntro: kept.lessonsIntro || made.lessonsIntro, lessons: [...kept.lessons, ...made.lessons.filter((lesson) => !had.has(lesson.heading))] });
}

/**
 * A playbook's PLAYBOOK.md once a film made from it is carried back: the film's chapters, and its new lessons (by heading)
 * added after the playbook's, whose states stay.
 */
export function carriedBack(playbook: string, film: string): string {
  const into = parsePlaybookMd(playbook);
  const from = parsePlaybookMd(film);
  const had = new Set(into.lessons.map((lesson) => lesson.heading));
  const lessons = [...into.lessons, ...from.lessons.filter((lesson) => !had.has(lesson.heading)).map(({ to: _to, ...lesson }) => ({ ...lesson, status: 'new' as const }))];
  return writtenPlaybookMd({ head: from.head || into.head, chapters: from.chapters, lessonsIntro: into.lessonsIntro || from.lessonsIntro, lessons });
}

/** What carrying film's playbook back would change: how many lessons it adds, and whether its chapters differ. */
export function playbookMdChanges(playbook: string, film: string): { lessons: number; chapters: boolean } {
  const into = parsePlaybookMd(playbook);
  const from = parsePlaybookMd(film);
  const had = new Set(into.lessons.map((lesson) => lesson.heading));
  const rest = (playbookMd: PlaybookMd) => writtenPlaybookMd({ ...playbookMd, lessonsIntro: '', lessons: [] });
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
 * A playbook built from a SERIES.md and a LESSONS.md (ADR 0047): SERIES.md's title its title and the rest of it under
 * Craft, its headings a level down; each dated `## ` section of LESSONS.md a new lesson.
 */
export function playbookMdFromOld(series: string, lessons: string): string {
  const text = series.replace(/\r\n/g, '\n').trim();
  const title = /^# +(.+)$/.exec(text.split('\n')[0] ?? '')?.[1]?.trim();
  const method = title ? text.split('\n').slice(1).join('\n').trim() : text;
  const old = split(lessons, '## ');
  return writtenPlaybookMd({
    head: title ? `# ${title}` : '',
    chapters: method ? [{ heading: CRAFT, body: lowered(method) }] : [],
    lessonsIntro: '',
    lessons: old.parts.map(({ heading, lines }) => ({ heading, status: 'new', body: trimmed(lowered(lines.join('\n')).split('\n')) })),
  });
}

/**
 * The playbook in `dir` (a playbook's folder or a project): PLAYBOOK.md, or one built from its SERIES.md and LESSONS.md
 * and written beside them, which stay; null where it has none of them.
 */
export async function playbookMdIn(dir: string): Promise<string | null> {
  const read = (name: string) =>
    readFile(join(dir, name), 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
      throw error;
    });
  const playbookMd = await read(PLAYBOOK_MD);
  if (playbookMd !== null) return playbookMd;
  const [series, lessons] = await Promise.all([read(SERIES_MD), read(LESSONS_MD)]);
  if (series === null && lessons === null) return null;
  const built = playbookMdFromOld(series ?? '', lessons ?? '');
  await writePlaybookMd(dir, built);
  return built;
}

/** Writes a playbook into `dir` whole, through a partial file. */
export async function writePlaybookMd(dir: string, text: string): Promise<void> {
  const file = join(dir, PLAYBOOK_MD);
  await writeFile(`${file}.partial`, text.endsWith('\n') ? text : `${text}\n`);
  await rename(`${file}.partial`, file);
}

/** The headings an agent is told of where a part is not given: the part's own, and its `###` lines. */
const headingsOf = (prefix: string, heading: string, body: string) => [`${prefix} ${heading}`, ...split(body, '### ').parts.map((part) => `### ${part.heading}`)];

/**
 * A playbook as an agent is given it, in `most` characters: its head and chapters but Lessons, in order, each whole where
 * it fits in what is left, else by its headings (`rest`); then its new lessons, the newest (last) first, whole while they
 * fit (`lessons`, and their headings `given`), and the headings of the new ones after (`older`). Promoted and dismissed
 * lessons are not given: their rules are, in their chapters.
 */
export function playbookMdShare(text: string, most = PLAYBOOK_MD_CHARS): { text: string; rest: string[]; lessons: string; given: string[]; older: string[] } {
  const playbookMd = parsePlaybookMd(text);
  const kept: string[] = [];
  const rest: string[] = [];
  let left = most;
  if (playbookMd.head) {
    kept.push(playbookMd.head.slice(0, left));
    left -= kept[0]!.length;
  }
  for (const chapter of playbookMd.chapters) {
    const whole = chapterText(chapter);
    if (whole.length + 1 <= left) {
      kept.push(whole);
      left -= whole.length + 1;
    } else rest.push(...headingsOf('##', chapter.heading, chapter.body));
  }
  const fresh = playbookMd.lessons.filter((lesson) => lesson.status === 'new').reverse();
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
