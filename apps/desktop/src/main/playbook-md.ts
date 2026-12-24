// A playbook's PLAYBOOK.md (ADR 0050, 0052, 0053, 0054): chapters under fixed English `## ` headings, any of which the
// person may change, and the lessons the films learned under `## Lessons`, each with a state, which are the person's
// notes and go to no agent. A playbook keeps its earlier versions' in versions/, to show what changed since.
// Everything here is text in, text out, but `playbookMdIn` and `writePlaybookMd`, which read and write a folder's.

import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PlaybookMdChapter, PlaybookMdLesson, LessonDecision } from '../shared/api';

/** A playbook's PLAYBOOK.md, at the root of its folder: a project made from it reads it there and keeps no copy. */
export const PLAYBOOK_MD = 'PLAYBOOK.md';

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
 * How much of a playbook an agent is given when its session starts (about 1,500 tokens), and the most of the file that
 * is read for it.
 */
export const PLAYBOOK_MD_CHARS = 6 * 1024;
export const PLAYBOOK_MD_BYTES = 64 * 1024;

interface Chapter {
  heading: string;
  body: string;
}

interface Lesson {
  heading: string;
  source?: string;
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

// Only a metadata line directly under the heading identifies a source, never prose in an older lesson.
const SOURCE = 'OMS-Source: ';
const sourceName = (value: string) => {
  const name = value.trim();
  return /[\x00-\x1f\x7f]|^(?:[a-z]:[\\/]|[\\/]|file:)/i.test(name) ? '' : name;
};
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
      const source = entry.lines[0]?.startsWith(SOURCE) ? sourceName(entry.lines.shift()!.slice(SOURCE.length)) : '';
      const state = entry.lines.map((line) => STATE.exec(line.trim())).find(Boolean);
      const body = entry.lines.filter((line) => !STATE.test(line.trim()));
      playbookMd.lessons.push({
        heading: entry.heading,
        ...(source ? { source } : {}),
        status: state ? (state[1]!.toLowerCase() as Lesson['status']) : 'new',
        ...(state?.[2] ? { to: named(state[2]) } : {}),
        body: trimmed(body),
      });
    }
  }
  return playbookMd;
}

const lessonText = (lesson: Lesson) =>
  `### ${lesson.heading}\n${lesson.source ? `${SOURCE}${lesson.source}\n` : ''}${lesson.status === 'new' ? '' : `Status: ${lesson.status}${lesson.to ? ` to ${lesson.to}` : ''}\n`}${lesson.body ? `\n${lesson.body}\n` : ''}`;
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
/** Refuses a chapter's name over two lines or starting a heading of its own, which would write another chapter. */
export function checkChapterName(heading: string): void {
  if (/[\r\n]/.test(heading) || /^\s*#/.test(heading) || !heading.trim()) throw new Error('Name a chapter in one line, without a #.');
}

function withChapter(playbookMd: PlaybookMd, heading: string, body: string): PlaybookMd {
  checkChapterName(heading);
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
  const was = (heading: string) => before?.chapters.find((chapter) => same(chapter.heading, heading))?.body ?? '';
  const ordered = [...all.chapters].sort((a, b) => rank(a.heading) - rank(b.heading));
  const lessonsBefore = new Map(before?.lessons.map((lesson) => [lesson.heading, lesson.status]));
  return {
    title: playbookMd.head.replace(/^#\s+/, '').split('\n')[0]!.trim(),
    chapters: ordered.map((chapter) => ({ heading: chapter.heading, text: chapter.body, ...(before ? { previous: was(chapter.heading) } : {}) })),
    lessons: playbookMd.lessons.map((lesson) => {
      const suggested = SUGGESTED.exec(lesson.body)?.[1];
      const changed = !!before && lessonsBefore.get(lesson.heading) !== lesson.status;
      return { heading: lesson.heading, text: lesson.body, status: lesson.status, ...(lesson.source ? { source: lesson.source } : {}), ...(lesson.to ? { to: lesson.to } : {}), ...(suggested ? { suggested } : {}), changed };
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

/** Most characters of a rule, a lesson's title, or a lesson's text. */
export const RULE_CHARS = 500;
export const LESSON_TITLE_CHARS = 120;
export const LESSON_CHARS = 4096;

/** Text as one line: its whitespace joined, a leading bullet dropped. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/^[-*]\s+/, '');

/** The House rules bullet a rule is written as: the rule, and why after it when given. */
export function ruleBullet(rule: string, because = ''): string {
  const said = oneLine(rule);
  if (!said) throw new Error('Write the rule.');
  if (said.length > RULE_CHARS) throw new Error(`A rule is at most ${RULE_CHARS} characters: keep it to one line.`);
  const why = oneLine(because).slice(0, RULE_CHARS);
  return `- ${said}${why ? ` Why: ${why}` : ''}`;
}

/** A playbook with `bullet` (ruleBullet) at the end of House rules, unless that chapter has the same line already. */
export function addRule(text: string, bullet: string): string {
  const playbookMd = parsePlaybookMd(text);
  const body = playbookMd.chapters.find((chapter) => same(chapter.heading, HOUSE_RULES))?.body ?? '';
  if (body.split('\n').some((line) => line.trim() === bullet)) return text;
  return writtenPlaybookMd(withChapter(playbookMd, HOUSE_RULES, `${body ? `${body}\n` : ''}${bullet}`));
}

/** A playbook without line `bullet` in House rules (its first), for Undo; null where the chapter no longer has it. */
export function removeRule(text: string, bullet: string): string | null {
  const playbookMd = parsePlaybookMd(text);
  const lines = (playbookMd.chapters.find((chapter) => same(chapter.heading, HOUSE_RULES))?.body ?? '').split('\n');
  const at = lines.findIndex((line) => line.trim() === bullet.trim());
  if (at < 0) return null;
  lines.splice(at, 1);
  return writtenPlaybookMd(withChapter(playbookMd, HOUSE_RULES, lines.join('\n')));
}

/** A playbook with House rules line `was` (its first) written as `bullet` in its place; null where the chapter no longer has it. */
export function editRule(text: string, was: string, bullet: string): string | null {
  const playbookMd = parsePlaybookMd(text);
  const lines = (playbookMd.chapters.find((chapter) => same(chapter.heading, HOUSE_RULES))?.body ?? '').split('\n');
  const at = lines.findIndex((line) => line.trim() === was.trim());
  if (at < 0) return null;
  lines[at] = bullet;
  return writtenPlaybookMd(withChapter(playbookMd, HOUSE_RULES, lines.join('\n')));
}

/**
 * A playbook with a new lesson at the end of Lessons: `title` (made unique), `text`, and the rule it suggests. A lesson
 * is the person's note and goes to no agent until they promote it (decideLesson).
 */
export function addLesson(text: string, lesson: { title: string; text: string; rule?: string }, film = ''): string {
  const title = oneLine(lesson.title);
  const body = lesson.text.trim();
  if (!title || !body) throw new Error('A lesson has a title and a text.');
  if (title.length > LESSON_TITLE_CHARS) throw new Error(`A lesson's title is at most ${LESSON_TITLE_CHARS} characters.`);
  if (body.length > LESSON_CHARS) throw new Error(`A lesson is at most ${LESSON_CHARS} characters.`);
  const rule = lesson.rule ? oneLine(lesson.rule) : '';
  if (rule.length > RULE_CHARS) throw new Error(`A suggested rule is at most ${RULE_CHARS} characters.`);
  const playbookMd = parsePlaybookMd(text);
  const taken = new Set(playbookMd.lessons.map((entry) => entry.heading));
  let heading = title;
  for (let n = 2; taken.has(heading); n++) heading = `${title} (${n})`;
  // A line that reads as a heading, a fence or the lesson's state would be taken for one (a `## ` line would make the
  // lesson a chapter every agent reads): each is kept as quoted text.
  const lines = body.split('\n').map((line) => (/^\s*(#|```|~~~)/.test(line) || STATE.test(line.trim()) ? `> ${line}` : line));
  const source = sourceName(film);
  playbookMd.lessons.push({ heading, status: 'new', ...(source ? { source } : {}), body: [...lines, ...(rule ? ['', `Suggested rule: ${rule}`] : [])].join('\n') });
  return writtenPlaybookMd(playbookMd);
}

/**
 * Why a chapter's text would change more than its chapter, or null: a `## ` line outside fenced code starts another
 * chapter, and a fence left open takes in the chapters after it (Lessons among them, which no agent may read).
 */
export function chapterTextProblem(body: string): string | null {
  if (split(body, '## ').parts.length) return 'The text has a line starting "## ", which would start another chapter: use ### for a part of this one.';
  if (body.split('\n').filter((line) => /^\s*(```|~~~)/.test(line)).length % 2) return 'The text leaves a fenced block of code open: close it.';
  return null;
}

/** What a change of a chapter's text does, line by line: the lines it takes out and the lines it puts in. */
export function lineChanges(was: string, now: string): { removed: string[]; added: string[] } {
  const count = (lines: string[]) => lines.reduce((map, line) => map.set(line, (map.get(line) ?? 0) + 1), new Map<string, number>());
  const before = was.split('\n').filter((line) => line.trim());
  const after = now.split('\n').filter((line) => line.trim());
  const left = count(after);
  const removed = before.filter((line) => {
    const n = left.get(line) ?? 0;
    if (n > 0) left.set(line, n - 1);
    return n === 0;
  });
  const kept = count(before);
  const added = after.filter((line) => {
    const n = kept.get(line) ?? 0;
    if (n > 0) kept.set(line, n - 1);
    return n === 0;
  });
  return { removed, added };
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

/** The PLAYBOOK.md in `dir` (a playbook's folder or a project); null where it has none. */
export async function playbookMdIn(dir: string): Promise<string | null> {
  return readFile(join(dir, PLAYBOOK_MD), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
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
 * A playbook as an agent is given it, in `most` characters: its head and chapters, in order, each whole where it fits in
 * what is left, else by its headings (`rest`). Its lessons are the person's notes and are never given: a lesson's rule
 * reaches an agent once the person promotes it into a chapter.
 */
export function playbookMdShare(text: string, most = PLAYBOOK_MD_CHARS): { text: string; rest: string[] } {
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
  return { text: kept.join('\n'), rest };
}

/** The text of a playbook's chapter `heading` as written: "" where it has none. */
export const chapterBody = (text: string, heading: string): string => parsePlaybookMd(text).chapters.find((chapter) => same(chapter.heading, heading))?.body ?? '';

/** The text of a playbook's chapter `heading`, without the comments a scaffold leaves in it: "" where it has none. */
export function chapterOf(text: string, heading: string): string {
  const body = parsePlaybookMd(text).chapters.find((chapter) => same(chapter.heading, heading))?.body ?? '';
  return body.replace(/<!--[\s\S]*?-->/g, '').trim();
}

/** A House rules line that is a rule: a bullet (ruleBullet). */
const RULE_LINE = /^\s*[-*]\s+\S/;
/** The rules in a playbook's House rules, one line each, as written. */
export const houseRules = (text: string): string[] =>
  chapterBody(text, HOUSE_RULES)
    .split('\n')
    .filter((line) => RULE_LINE.test(line))
    .map((line) => line.trim());

/**
 * A playbook without the rules in its House rules, the person's own: the chapter keeps only its comments (a scaffold's
 * guidance), since a rule written as a number, a paragraph or a bullet's second line is as much theirs as a bullet.
 */
export function withoutRules(text: string): string {
  const playbookMd = parsePlaybookMd(text);
  if (!chapterOf(text, HOUSE_RULES)) return text;
  const chapters = playbookMd.chapters.map((chapter) =>
    same(chapter.heading, HOUSE_RULES) ? { ...chapter, body: (chapter.body.match(/<!--[\s\S]*?-->/g) ?? []).join('\n') } : chapter,
  );
  return writtenPlaybookMd({ ...playbookMd, chapters });
}

/** Playbook `text`'s chapters with `lessons`' Lessons: what going back to an earlier version keeps of the person's notes. */
export function withLessonsOf(text: string, lessons: string): string {
  const kept = parsePlaybookMd(lessons);
  return writtenPlaybookMd({ ...parsePlaybookMd(text), lessonsIntro: kept.lessonsIntro, lessons: kept.lessons });
}

/** Even when sharing lessons, their local film names stay on this computer. */
export function withoutLessonSources(text: string): string {
  const book = parsePlaybookMd(text);
  for (const lesson of book.lessons) delete lesson.source;
  return writtenPlaybookMd(book);
}

/** A playbook without its lessons: what an agent may read of it. */
export const withoutLessons = (text: string): string => writtenPlaybookMd({ ...parsePlaybookMd(text), lessonsIntro: '', lessons: [] });

/**
 * The chapters of `now` whose text differs from `was`, each whole as `now` has it (a removed one with no text), for an
 * agent that read `was` when its session started; Lessons are never among them.
 */
export function chaptersSince(was: string, now: string): { heading: string; text: string }[] {
  const after = parsePlaybookMd(now);
  return changedChapters(now, was).map((heading) => ({ heading, text: after.chapters.find((chapter) => same(chapter.heading, heading))?.body ?? '' }));
}
