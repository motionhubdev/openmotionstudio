import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { confirmReminder, idleMedia, numbersIn, reminders, unlistedMedia } from '../reminders';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-reminders-'));
  await mkdir(join(dir, 'media', 'fonts'), { recursive: true });
});
afterEach(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }));

const film = (...texts: string[]) => ({ scenes: [{ id: 'a', start: 0, duration: 4, layers: [], lines: texts.map((text, i) => ({ id: `l${i}`, text, start: 0, end: 1 })) }] });

it('takes the figures a source vouches for, not counts, single digits or a clock', () => {
  expect(numbersIn(['Episode 02 · 1:05', 'Qwen 3.5 has 128K context, $2.50 a million, up 34%', 'in 7 days, 2026 for 12 万 users'])).toEqual([
    '3.5',
    '128K',
    '$2.50',
    '34%',
    '2026',
    '12 万',
  ]);
});

it('reminds of media files the film uses that are not from the library, until each is confirmed as it is', async () => {
  await writeFile(join(dir, 'media', 'logo.png'), 'one');
  await writeFile(join(dir, 'media', 'stock.jpg'), 'library');
  await writeFile(join(dir, 'media', 'unused.png'), 'never named');
  await writeFile(join(dir, 'media', 'fonts', 'Inter.woff2'), 'cut by oms font');
  await writeFile(join(dir, 'media', 'credits.json'), JSON.stringify({ 'media/stock.jpg': { title: 'Stock', licence: 'CC0' } }));
  await writeFile(join(dir, 'film.tsx'), "const a = 'media/logo.png'; const b = 'stock.jpg'; const c = 'media/fonts/Inter.woff2';");
  expect((await unlistedMedia(dir)).map((file) => file.path)).toEqual(['media/logo.png']);
  const [licence] = await reminders(dir, film(), []);
  expect(licence).toMatchObject({ id: 'licence', kind: 'reminder', severity: 'warning' });
  expect(licence!.text).toContain('media/logo.png');
  await confirmReminder(dir, 'licence');
  expect(await reminders(dir, film(), [])).toEqual([]);
  // A file replaced is a new file to confirm.
  await writeFile(join(dir, 'media', 'logo.png'), 'a new logo');
  expect((await reminders(dir, film(), [])).map((issue) => issue.id)).toEqual(['licence']);
});

it('reminds of the numbers said and shown until that list is confirmed, and again when it changes', async () => {
  const [numbers] = await reminders(dir, film('It scored 91.2 on the test'), ['1,240 works']);
  expect(numbers).toMatchObject({ kind: 'reminder', text: expect.stringContaining('91.2') });
  expect(numbers!.text).toContain('1,240');
  await confirmReminder(dir, numbers!.id);
  expect(await reminders(dir, film('It scored 91.2 on the test'), ['1,240 works'])).toEqual([]);
  expect((await reminders(dir, film('It scored 92.4 on the test'), ['1,240 works'])).map((issue) => issue.kind)).toEqual(['reminder']);
  await expect(confirmReminder(dir, 'overlap-a-b')).rejects.toThrow('No reminder');
});

it('leaves out the digits of handles, links, dates, versions and ids, which no source vouches for', () => {
  expect(numbersIn(['@7998l201 made 12 songs', 'awesomebuilders.dev/daily/20261201 on 2026-12-10', 'v1.2 and gpt4o and c_2127625082738708703', 'ACE Step 1.5 XL: 30 s in 1.66 s, 4K, 30M views'])).toEqual([
    '12',
    '1.5',
    '30',
    '1.66',
    '4K',
    '30M',
  ]);
});

it('names big media no source uses, and pictures or clips loose at the root', async () => {
  await mkdir(join(dir, 'media', 'brand'), { recursive: true });
  await writeFile(join(dir, 'media', 'used.mp4'), Buffer.alloc(2 * 1024 * 1024));
  await writeFile(join(dir, 'media', 'whole.mp4'), Buffer.alloc(2 * 1024 * 1024));
  await writeFile(join(dir, 'media', 'small.png'), 'x');
  await writeFile(join(dir, 'media', 'brand', 'big-logo.png'), Buffer.alloc(2 * 1024 * 1024));
  await writeFile(join(dir, 'excerpt-review.jpg'), 'x');
  await writeFile(join(dir, 'film.tsx'), "import clip from './media/used.mp4';\n");
  const issues = await idleMedia(dir);
  expect(issues.map((issue) => issue.text)).toEqual([expect.stringMatching(/^media\/whole\.mp4 is in media\//), expect.stringMatching(/^excerpt-review\.jpg is at the project's root/)]);
  await rm(join(dir, 'media', 'whole.mp4'));
  await rm(join(dir, 'excerpt-review.jpg'));
  expect(await idleMedia(dir)).toEqual([]);
});
