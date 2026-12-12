import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { carriedBack, changedChapters, decideLesson, playbookMdChanges, playbookMdFromOld, playbookMdIn, playbookMdPage, playbookMdShare, makerUpdated, parsePlaybookMd, writeChapter, writtenPlaybookMd } from '../playbook-md';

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

describe('a playbook', () => {
  let dir = '';
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = '';
  });

  it('reads as chapters and lessons with their states, and is written back as it was', () => {
    const playbookMd = parsePlaybookMd(BOOK);
    expect(playbookMd.head).toBe('# Kinetic type');
    expect(playbookMd.chapters.map((c) => c.heading)).toEqual(['Brief', 'Structure', 'Craft', 'Checklist', 'House rules']);
    expect(playbookMd.chapters[2]!.body).toContain('### Weight');
    expect(playbookMd.lessons.map((l) => [l.status, l.to])).toEqual([['promoted', 'House rules'], ['dismissed', undefined], ['new', undefined]]);
    expect(writtenPlaybookMd(playbookMd)).toBe(BOOK);
  });

  it('keeps a heading inside fenced code in its chapter, and reads a chapter by its name in any case', () => {
    const playbookMd = parsePlaybookMd('## brief\n\n```md\n## Not a chapter\n```\n');
    expect(playbookMd.chapters).toEqual([{ heading: 'Brief', body: '```md\n## Not a chapter\n```' }]);
  });

  it('gives an agent its chapters and only its new lessons, the newest first', () => {
    const share = playbookMdShare(BOOK);
    expect(share.text).toContain('## House rules');
    expect(share.lessons).toContain('Hold the last word a bar');
    expect(share.lessons).not.toContain('slow track');
    expect(share.lessons).not.toContain('accent fights');
    expect(share.given).toEqual(['2026-12-03 — Hold the last word a bar']);
  });

  it('gives a chapter that does not fit by its headings, and still the smaller ones after it', () => {
    const long = BOOK.replace('Keep the beat.', 'Keep the beat. '.repeat(40));
    const share = playbookMdShare(long, 400);
    expect(share.rest).toEqual(['## Craft', '### Weight']);
    expect(share.text).toContain('## Checklist');
    expect(share.text).toContain('## House rules');
  });

  it('gives the newest new lessons that fit, and names the others', () => {
    const many = `${BOOK}\n### 2026-12-04 — Fourth\n\n${'x'.repeat(200)}\n\n### 2026-12-05 — Fifth\n\nShort.\n`;
    const room = playbookMdShare(many).text.length + 60;
    const share = playbookMdShare(many, room);
    expect(share.given).toEqual(['2026-12-05 — Fifth']);
    expect(share.older).toEqual(['### 2026-12-04 — Fourth', '### 2026-12-03 — Hold the last word a bar']);
  });

  it('shows every fixed chapter, what changed since the last version, and the lesson\'s suggested rule', () => {
    const text = '# T\n\n## Craft\n\nx\n\n## Motion\n\ny\n\n## Lessons\n\n### 2026-12-03 — z\n\nSuggested rule: Do z.\n';
    const page = playbookMdPage(text, null);
    expect(page.title).toBe('T');
    expect(page.chapters.map((c) => c.heading)).toEqual(['Brief', 'Inputs', 'Structure', 'Craft', 'Motion', 'Checklist', 'House rules']);
    expect(page.chapters.every((c) => !('previous' in c))).toBe(true);
    expect(page.lessons[0]).toMatchObject({ status: 'new', suggested: 'Do z.', given: true, changed: false });
    // Against the last version: each chapter's text then, one it dropped still listed, and the lessons added since.
    const since = playbookMdPage(text, '# T\n\n## Craft\n\nw\n\n## Sound\n\nloud\n');
    expect(since.chapters.find((c) => c.heading === 'Craft')).toEqual({ heading: 'Craft', text: 'x', previous: 'w' });
    expect(since.chapters.find((c) => c.heading === 'Motion')!.previous).toBe('');
    expect(since.chapters.find((c) => c.heading === 'Sound')).toEqual({ heading: 'Sound', text: '', previous: 'loud' });
    expect(since.lessons[0]!.changed).toBe(true);
    expect(playbookMdPage(text, text).lessons[0]!.changed).toBe(false);
  });

  it('writes any chapter but Lessons', () => {
    expect(() => writeChapter(BOOK, 'Lessons', 'x')).toThrow(/promoted or dismissed/);
    const written = writeChapter('# T\n\n## Craft\n\nx\n\n## Lessons\n\n### a\n\nb\n', 'House rules', '- Mine.');
    expect(parsePlaybookMd(written).chapters.map((c) => c.heading)).toEqual(['Craft', 'House rules']);
    expect(written.indexOf('## House rules')).toBeLessThan(written.indexOf('## Lessons'));
    expect(parsePlaybookMd(writeChapter(BOOK, 'Craft', 'Faster.')).chapters[2]!.body).toBe('Faster.');
  });

  it('promotes a lesson into the chapter the person chooses, or dismisses it', () => {
    const lesson = '2026-12-03 — Hold the last word a bar';
    const rules = parsePlaybookMd(decideLesson(BOOK, lesson, { rule: 'Hold the closing word for a whole bar.', to: 'House rules' }));
    expect(rules.chapters[4]!.body).toBe('- Credit the track in the corner.\n- Hold the closing word for a whole bar.');
    expect(rules.lessons[2]).toMatchObject({ status: 'promoted', to: 'House rules' });
    const checklist = parsePlaybookMd(decideLesson(BOOK, lesson, { rule: 'Hold it.', to: 'Checklist' }));
    expect(checklist.chapters[3]!.body).toBe('- On the beat.\n- Hold it.');
    expect(() => decideLesson(BOOK, lesson, { rule: 'x', to: 'Lessons' })).toThrow(/chapters/);
    expect(parsePlaybookMd(decideLesson(BOOK, lesson, { dismiss: true })).lessons[2]!.status).toBe('dismissed');
    expect(() => decideLesson(BOOK, '2026-12-02 — The accent fights the ground', { dismiss: true })).toThrow(/dismissed already/);
  });

  it("merges a maker's update chapter by chapter, keeping what the person changed and every lesson", () => {
    const base = '# Kinetic type\n\n## Brief\n\nTwenty seconds.\n\n## Craft\n\nKeep the beat.\n\n## Checklist\n\n- On the beat.\n\n## Sound\n\nQuiet.\n';
    const current = `${base.replace('Keep the beat.', 'Keep the beat, always.').replace('- On the beat.', '- On the beat, mine.')}\n## House rules\n\n- Mine.\n\n## Lessons\n\n### a\n\nb\n`;
    const incoming = '# Kinetic type 2\n\n## Brief\n\nThirty seconds.\n\n## Craft\n\nKeep the beat.\n\n## Checklist\n\n- On every beat.\n\n## Lessons\n\n### a\n\nb\n\n### c\n\nd\n';
    expect(changedChapters(current, base)).toEqual(['Craft', 'Checklist', 'House rules']);
    const updated = parsePlaybookMd(makerUpdated(current, incoming, base));
    expect(updated.head).toBe('# Kinetic type 2');
    expect(updated.chapters).toEqual([
      // The maker changed it, the person did not: theirs.
      { heading: 'Brief', body: 'Thirty seconds.' },
      // The person changed it, the maker did not: the person's.
      { heading: 'Craft', body: 'Keep the beat, always.' },
      // Both changed it: the person's.
      { heading: 'Checklist', body: '- On the beat, mine.' },
      // The person's own chapter stays; Sound, which the maker dropped and the person never changed, goes.
      { heading: 'House rules', body: '- Mine.' },
    ]);
    expect(updated.lessons.map((l) => l.heading)).toEqual(['a', 'c']);
    // A copy of an earlier Studio has no base: every chapter the new version has is its.
    expect(parsePlaybookMd(makerUpdated(current, incoming, null)).chapters.map((c) => c.body)).toEqual(['Thirty seconds.', 'Keep the beat.', 'Quiet.', '- On every beat.', '- Mine.']);
  });

  it("carries a film's chapters and new lessons back, with the playbook's states", () => {
    const film = `${BOOK.replace('Keep the beat.', 'Keep the beat, always.').replace('Status: dismissed\n', '')}\n### 2026-12-09 — New\n\nFrom the film.\n`;
    expect(playbookMdChanges(BOOK, film)).toEqual({ lessons: 1, chapters: true });
    const back = parsePlaybookMd(carriedBack(BOOK, film));
    expect(back.chapters[2]!.body).toContain('Keep the beat, always.');
    expect(back.lessons.map((l) => l.status)).toEqual(['promoted', 'dismissed', 'new', 'new']);
    expect(playbookMdChanges(BOOK, BOOK)).toEqual({ lessons: 0, chapters: false });
  });

  it('is built from SERIES.md and LESSONS.md, which stay', async () => {
    const built = playbookMdFromOld('# Data\n\nA chart.\n\n## Method\n\n1. Count.\n', '# Lessons\n\n## 2026-11-01 — Round\n\nRound to one place.\n\n### Why\n\nReadable.\n');
    const playbookMd = parsePlaybookMd(built);
    expect(playbookMd.head).toBe('# Data');
    expect(playbookMd.chapters).toEqual([{ heading: 'Craft', body: 'A chart.\n\n### Method\n\n1. Count.' }]);
    expect(playbookMd.lessons).toEqual([{ heading: '2026-11-01 — Round', status: 'new', body: 'Round to one place.\n\n#### Why\n\nReadable.' }]);

    dir = await mkdtemp(join(tmpdir(), 'oms-playbook-'));
    expect(await playbookMdIn(dir)).toBeNull();
    await writeFile(join(dir, 'SERIES.md'), '# Data\n\nA chart.\n');
    expect(await playbookMdIn(dir)).toBe('# Data\n\n## Craft\n\nA chart.\n');
    expect(await readFile(join(dir, 'PLAYBOOK.md'), 'utf8')).toBe('# Data\n\n## Craft\n\nA chart.\n');
    expect(await readFile(join(dir, 'SERIES.md'), 'utf8')).toBe('# Data\n\nA chart.\n');
  });
});
