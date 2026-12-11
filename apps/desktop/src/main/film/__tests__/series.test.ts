import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { componentsIn, missingMedia, seriesInventory, seriesIssues } from '../series';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-series-'));
  await mkdir(join(dir, 'parts'), { recursive: true });
  await mkdir(join(dir, 'media', 'brand'), { recursive: true });
  await writeFile(join(dir, 'media', 'brand', 'suno.svg'), '<svg/>');
  await writeFile(
    join(dir, 'parts', 'scenes.tsx'),
    [
      '/** A note about the file. */',
      "const helper = 1;",
      '/** The work\'s video full frame, author and tools in the lower third. */',
      'export const FeatureScene = () => null;',
      '// ------------------------------------------ the stack',
      'export function StackScene() { return null; }',
      'export const FPS = 24;',
    ].join('\n'),
  );
  await writeFile(
    join(dir, 'parts', 'files.ts'),
    ["import music from '../media/audio/ep02/music.mp3';", "import logo from '../media/brand/suno.svg';", '// e.g. media/c_123.mp4', "const s = 'https://x.example/media/a.png'; const t = '//'; import x from '../media/gone.png';"].join('\n'),
  );
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it('says each exported component with the comment right above it, and not one further up', () => {
  expect(componentsIn("/** Far. */\nconst a = 1;\n/** Near. */\nexport const Near = 1;\nexport function Bare() {}")).toEqual([{ name: 'Near', about: 'Near.' }, { name: 'Bare' }]);
});

it('finds the media the code names that the episode does not have, leaving out comments', async () => {
  expect(await missingMedia(dir)).toEqual([
    { from: 'parts/files.ts', path: 'media/audio/ep02/music.mp3' },
    { from: 'parts/files.ts', path: 'media/gone.png' },
  ]);
});

it("tells the agent the series' scenes, logos, folders and missing media, the missing first", async () => {
  const text = await seriesInventory(dir);
  expect(text.indexOf('media/audio/ep02/music.mp3 (in parts/files.ts)')).toBeLessThan(text.indexOf('suno.svg'));
  expect(text).toContain("FeatureScene (The work's video full frame, author and tools in the lower third.)");
  expect(text).toContain('StackScene');
  expect(text).not.toContain('FPS');
  expect(text).not.toContain('A note about the file');
  expect(text).toContain('media/brand/ (1)');
});

it('warns of a logo drawn from outside media/brand in a series that keeps its logos there', async () => {
  await writeFile(join(dir, 'media', 'muse-logo.jpg'), 'x');
  await writeFile(join(dir, 'parts', 'logos.ts'), "import muse from '../media/muse-logo.jpg';\nimport suno from '../media/brand/suno.svg';\n");
  expect(await seriesIssues(dir)).toEqual([]);
  await mkdir(join(dir, '.oms'), { recursive: true });
  await writeFile(join(dir, '.oms', 'template.json'), '{"template":"weekly","version":1}');
  expect((await seriesIssues(dir)).map((issue) => issue.id)).toEqual(['logo-media/muse-logo.jpg']);
  await rm(join(dir, 'media', 'brand'), { recursive: true });
  expect(await seriesIssues(dir)).toEqual([]);
});

it('tells the agent to reply in the Studio language, the film keeping its own', async () => {
  const { replyLanguage } = await import('../film');
  expect(replyLanguage('zh-CN')).toContain('Simplified Chinese');
  expect(replyLanguage('en')).toContain('in English, even where');
  expect(replyLanguage('en')).toContain("film's own words");
});

it('gives a long SERIES.md whole sections up to its share, cut at a heading, and the headings of the rest', async () => {
  const { seriesShare } = await import('../film');
  expect(seriesShare('# Short\nall of it')).toEqual({ text: '# Short\nall of it', rest: [] });
  const long = `# Weekly\n\n## Method\n${'m'.repeat(4000)}\n\n## Checklist\n${'c'.repeat(3000)}\n\n## Lessons\n### Episode 2\n- a\n`;
  const share = seriesShare(long);
  expect(share.text.endsWith('m'.repeat(10))).toBe(true);
  expect(share.rest).toEqual(['  - Checklist', '  - Lessons', '    - Episode 2']);
});

it('gives LESSONS.md newest section first, whole, in what SERIES.md left, and the headings of older ones', async () => {
  const { lessonsShare } = await import('../film');
  const lessons = `# Lessons\n\n## 2026-12-01 — First\n${'a'.repeat(300)}\n\n## 2026-12-02 — Second\n${'b'.repeat(300)}\n\n## 2026-12-03 — Third\nshort\n`;
  const share = lessonsShare(lessons, 400);
  expect(share.text.startsWith('## 2026-12-03 — Third\nshort\n\n## 2026-12-02 — Second')).toBe(true);
  expect(share.rest).toEqual(['- 2026-12-01 — First']);
  expect(lessonsShare(lessons, 0)).toEqual({ text: '', rest: ['- 2026-12-03 — Third', '- 2026-12-02 — Second', '- 2026-12-01 — First'] });
});
