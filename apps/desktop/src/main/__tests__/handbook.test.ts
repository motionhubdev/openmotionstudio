import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { carriedBack, decideLesson, handbookChanges, handbookFromOld, handbookIn, handbookPage, handbookShare, makerUpdated, packedHandbook, parseHandbook, writeChapter, writtenHandbook } from '../handbook';

const BOOK = `# Kinetic type

## Brief

Twenty seconds of words.

## Structure

1. whisper
2. shout

## Craft

Keep the beat.

### Weight

Thin, then black.

## Checklist

- On the beat.

## House rules

- Credit the track in the corner.

## Lessons

### 2026-12-01 — A slow track needs longer words
Status: promoted to House rules

Long words at 90 bpm.

### 2026-12-02 — The accent fights the ground
Status: dismissed

It did not.

### 2026-12-03 — Hold the last word a bar

The close cut too soon.
Suggested rule: Hold the closing word for a whole bar.
`;

describe('a handbook', () => {
  let dir = '';
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = '';
  });

  it('reads as chapters and lessons with their states, and is written back as it was', () => {
    const handbook = parseHandbook(BOOK);
    expect(handbook.head).toBe('# Kinetic type');
    expect(handbook.chapters.map((c) => c.heading)).toEqual(['Brief', 'Structure', 'Craft', 'Checklist', 'House rules']);
    expect(handbook.chapters[2]!.body).toContain('### Weight');
    expect(handbook.lessons.map((l) => [l.status, l.to])).toEqual([['promoted', 'House rules'], ['dismissed', undefined], ['new', undefined]]);
    expect(writtenHandbook(handbook)).toBe(BOOK);
  });

  it('keeps a heading inside fenced code in its chapter, and reads a chapter by its name in any case', () => {
    const handbook = parseHandbook('## brief\n\n```md\n## Not a chapter\n```\n');
    expect(handbook.chapters).toEqual([{ heading: 'Brief', body: '```md\n## Not a chapter\n```' }]);
  });

  it('gives an agent its chapters and only its new lessons, the newest first', () => {
    const share = handbookShare(BOOK);
    expect(share.text).toContain('## House rules');
    expect(share.lessons).toContain('Hold the last word a bar');
    expect(share.lessons).not.toContain('slow track');
    expect(share.lessons).not.toContain('accent fights');
    expect(share.given).toEqual(['2026-12-03 — Hold the last word a bar']);
  });

  it('gives a chapter that does not fit by its headings, and still the smaller ones after it', () => {
    const long = BOOK.replace('Keep the beat.', 'Keep the beat. '.repeat(40));
    const share = handbookShare(long, 400);
    expect(share.rest).toEqual(['## Craft', '### Weight']);
    expect(share.text).toContain('## Checklist');
    expect(share.text).toContain('## House rules');
  });

  it('gives the newest new lessons that fit, and names the others', () => {
    const many = `${BOOK}\n### 2026-12-04 — Fourth\n\n${'x'.repeat(200)}\n\n### 2026-12-05 — Fifth\n\nShort.\n`;
    const room = handbookShare(many).text.length + 60;
    const share = handbookShare(many, room);
    expect(share.given).toEqual(['2026-12-05 — Fifth']);
    expect(share.older).toEqual(['### 2026-12-04 — Fourth', '### 2026-12-03 — Hold the last word a bar']);
  });

  it("shows the person's chapters as theirs, every fixed chapter, and the lesson's suggested rule", () => {
    const page = handbookPage('# T\n\n## Craft\n\nx\n\n## Motion\n\ny\n\n## Lessons\n\n### 2026-12-03 — z\n\nSuggested rule: Do z.\n', false);
    expect(page.title).toBe('T');
    expect(page.chapters.map((c) => [c.heading, c.owner])).toEqual([['Brief', 'maker'], ['Structure', 'maker'], ['Craft', 'maker'], ['Motion', 'maker'], ['Checklist', 'maker'], ['House rules', 'person']]);
    expect(page.lessons[0]).toMatchObject({ status: 'new', suggested: 'Do z.', given: true });
    expect(handbookPage(BOOK, true).chapters.every((c) => c.owner === 'person')).toBe(true);
  });

  it("writes the person's chapters and refuses the maker's on a copy", () => {
    expect(() => writeChapter(BOOK, 'Craft', 'mine', false)).toThrow(/maker's/);
    expect(() => writeChapter(BOOK, 'Lessons', 'x', true)).toThrow(/promoted or dismissed/);
    const written = writeChapter('# T\n\n## Craft\n\nx\n\n## Lessons\n\n### a\n\nb\n', 'House rules', '- Mine.', false);
    expect(parseHandbook(written).chapters.map((c) => c.heading)).toEqual(['Craft', 'House rules']);
    expect(written.indexOf('## House rules')).toBeLessThan(written.indexOf('## Lessons'));
    expect(parseHandbook(writeChapter(BOOK, 'Craft', 'Faster.', true)).chapters[2]!.body).toBe('Faster.');
  });

  it('promotes a lesson into House rules on a copy, and into a chapter the person chooses on their own', () => {
    const lesson = '2026-12-03 — Hold the last word a bar';
    const copy = parseHandbook(decideLesson(BOOK, lesson, { rule: 'Hold the closing word for a whole bar.', to: 'House rules' }, false));
    expect(copy.chapters[4]!.body).toBe('- Credit the track in the corner.\n- Hold the closing word for a whole bar.');
    expect(copy.lessons[2]).toMatchObject({ status: 'promoted', to: 'House rules' });
    expect(() => decideLesson(BOOK, lesson, { rule: 'x', to: 'Checklist' }, false)).toThrow(/House rules/);
    const own = parseHandbook(decideLesson(BOOK, lesson, { rule: 'Hold it.', to: 'Checklist' }, true));
    expect(own.chapters[3]!.body).toBe('- On the beat.\n- Hold it.');
    expect(parseHandbook(decideLesson(BOOK, lesson, { dismiss: true }, false)).lessons[2]!.status).toBe('dismissed');
    expect(() => decideLesson(BOOK, '2026-12-02 — The accent fights the ground', { dismiss: true }, false)).toThrow(/dismissed already/);
  });

  it("takes the maker's chapters from an update and keeps House rules and Lessons", () => {
    const updated = parseHandbook(makerUpdated(BOOK, '# Kinetic type 2\n\n## Brief\n\nThirty seconds.\n\n## House rules\n\n- The maker’s.\n\n## Lessons\n\n### x\n\ny\n'));
    expect(updated.head).toBe('# Kinetic type 2');
    expect(updated.chapters).toEqual([
      { heading: 'Brief', body: 'Thirty seconds.' },
      { heading: 'House rules', body: '- Credit the track in the corner.' },
    ]);
    expect(updated.lessons).toHaveLength(3);
  });

  it("packs the maker's chapters, folding the person's House rules into Craft on their own template", () => {
    const copy = parseHandbook(packedHandbook(BOOK, false));
    expect(copy.chapters.map((c) => c.heading)).toEqual(['Brief', 'Structure', 'Craft', 'Checklist']);
    expect(copy.lessons).toEqual([]);
    const own = parseHandbook(packedHandbook(BOOK, true));
    expect(own.chapters.map((c) => c.heading)).toEqual(['Brief', 'Structure', 'Craft', 'Checklist']);
    expect(own.chapters[2]!.body).toMatch(/### House rules\n\n- Credit the track in the corner\.$/);
  });

  it("carries a film's new lessons back with the template's states, and its chapters only to the person's own", () => {
    const film = `${BOOK.replace('Keep the beat.', 'Keep the beat, always.').replace('Status: dismissed\n', '')}\n### 2026-12-09 — New\n\nFrom the film.\n`;
    expect(handbookChanges(BOOK, film)).toEqual({ lessons: 1, chapters: true });
    const copy = parseHandbook(carriedBack(BOOK, film, false));
    expect(copy.chapters[2]!.body).toContain('Keep the beat.');
    expect(copy.lessons.map((l) => l.status)).toEqual(['promoted', 'dismissed', 'new', 'new']);
    expect(parseHandbook(carriedBack(BOOK, film, true)).chapters[2]!.body).toContain('Keep the beat, always.');
    expect(handbookChanges(BOOK, BOOK)).toEqual({ lessons: 0, chapters: false });
  });

  it('is built from SERIES.md and LESSONS.md, which stay', async () => {
    const built = handbookFromOld('# Data\n\nA chart.\n\n## Method\n\n1. Count.\n', '# Lessons\n\n## 2026-11-01 — Round\n\nRound to one place.\n\n### Why\n\nReadable.\n');
    const handbook = parseHandbook(built);
    expect(handbook.head).toBe('# Data');
    expect(handbook.chapters).toEqual([{ heading: 'Craft', body: 'A chart.\n\n### Method\n\n1. Count.' }]);
    expect(handbook.lessons).toEqual([{ heading: '2026-11-01 — Round', status: 'new', body: 'Round to one place.\n\n#### Why\n\nReadable.' }]);

    dir = await mkdtemp(join(tmpdir(), 'oms-handbook-'));
    expect(await handbookIn(dir)).toBeNull();
    await writeFile(join(dir, 'SERIES.md'), '# Data\n\nA chart.\n');
    expect(await handbookIn(dir)).toBe('# Data\n\n## Craft\n\nA chart.\n');
    expect(await readFile(join(dir, 'HANDBOOK.md'), 'utf8')).toBe('# Data\n\n## Craft\n\nA chart.\n');
    expect(await readFile(join(dir, 'SERIES.md'), 'utf8')).toBe('# Data\n\nA chart.\n');
  });
});
