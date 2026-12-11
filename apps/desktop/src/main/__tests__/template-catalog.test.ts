import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { tarOf } from '../oms-file';
import { TEMPLATES_INDEX, catalogEntry, downloadTemplate, forgetTemplateCatalog, knownCatalog, templateCatalog } from '../template-catalog';

let library: string;
beforeEach(async () => {
  library = await mkdtemp(join(tmpdir(), 'oms-catalog-'));
  forgetTemplateCatalog();
});
afterEach(() => rm(library, { recursive: true, force: true }));

const omt = (version: number, film = `film v${version}`) =>
  tarOf([
    ['template.json', Buffer.from(JSON.stringify({ id: 'data-story', name: 'Data story', version }))],
    ['HANDBOOK.md', Buffer.from('# Data story\n')],
    ['cover.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0])],
    ['files/film.tsx', Buffer.from(film)],
  ]);
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const entry = (bytes: Buffer, fields: Record<string, unknown> = {}) => ({
  id: 'data-story',
  version: 1,
  name: 'Data story',
  name_zh: '数据故事',
  summary: 'Figures that land.',
  url: '/templates/data-story-1.omt',
  bytes: bytes.length,
  sha256: digest(bytes),
  poster: '/templates/data-story.webp?v=1',
  preview: '/templates/data-story.mp4?v=1',
  needs: ['voice'],
  ...fields,
});

/** A fake site: the index, and each file by its path. */
function site(index: unknown, files: Record<string, Buffer> = {}, calls: string[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.href === TEMPLATES_INDEX) return new Response(JSON.stringify(index), { headers: { 'content-type': 'application/json' } });
    const file = files[url.pathname];
    return file ? new Response(file) : new Response('not found', { status: 404 });
  }) as typeof fetch;
}

it('keeps only entries on the site under /templates/, within the size, with a digest', () => {
  const bytes = omt(1);
  expect(catalogEntry(entry(bytes))).toMatchObject({ id: 'data-story', url: 'https://openmotion.studio/templates/data-story-1.omt', poster: 'https://openmotion.studio/templates/data-story.webp?v=1', needs: ['voice'] });
  for (const bad of [
    { url: 'https://elsewhere.example/x.omt' },
    { url: '/templates/../secret.omt' },
    { url: '//elsewhere.example/templates/x.omt' },
    { bytes: 25 * 1024 * 1024 },
    { sha256: 'abc' },
    { id: 'Data Story' },
    { version: 0 },
  ])
    expect(catalogEntry(entry(bytes, bad)), JSON.stringify(bad)).toBeUndefined();
  // A poster elsewhere is dropped, not the template.
  expect(catalogEntry(entry(bytes, { poster: 'https://tracker.example/p.webp' }))?.poster).toBeUndefined();
  // A template's example is its own film, played once it is downloaded: a video beside it is not read.
  expect(catalogEntry(entry(bytes))).not.toHaveProperty('preview');
});

it('says why there are no templates when the site cannot be read, and keeps the failure for a while', async () => {
  const calls: string[] = [];
  const down = (async () => {
    calls.push('asked');
    throw new Error('offline');
  }) as typeof fetch;
  const { entries, error } = await templateCatalog(down);
  expect(entries).toEqual([]);
  expect(error).toContain('offline');
  await templateCatalog(down);
  expect(calls).toEqual(['asked']);
  expect(knownCatalog(down)).toEqual([]);
});

it('downloads a template checked against its size and digest, and updates it in place keeping the lessons', async () => {
  const first = omt(1);
  const calls: string[] = [];
  const installed = await downloadTemplate('data-story', '0.3.0', library, site({ templates: [entry(first)] }, { '/templates/data-story-1.omt': first }, calls));
  expect(installed).toMatchObject({ folder: 'data-story', origin: { from: 'catalog', id: 'data-story', version: 1 } });
  expect(calls).toEqual(['/templates/index.json', '/templates/data-story-1.omt']);
  // A copy of an earlier Studio, with LESSONS.md and no handbook: it keeps LESSONS.md, and its lessons go into the handbook.
  await rm(join(library, 'data-story', 'HANDBOOK.md'));
  await writeFile(join(library, 'data-story', 'LESSONS.md'), '## 2026-12-10 — Kept\n\nkept\n');

  forgetTemplateCatalog();
  const second = omt(2);
  const updated = await downloadTemplate('data-story', '0.3.0', library, site({ templates: [entry(second, { version: 2, url: '/templates/data-story-2.omt' })] }, { '/templates/data-story-2.omt': second }));
  expect(updated.version).toBe(2);
  expect(await readFile(join(library, 'data-story', 'files', 'film.tsx'), 'utf8')).toBe('film v2');
  expect(await readFile(join(library, 'data-story', 'LESSONS.md'), 'utf8')).toContain('kept');
  expect(await readFile(join(library, 'data-story', 'HANDBOOK.md'), 'utf8')).toContain('### 2026-12-10 — Kept');
});

it('installs nothing from a download of the wrong size or digest, or one the catalog no longer lists', async () => {
  const bytes = omt(1);
  const other = omt(1, 'tampered!');
  await expect(downloadTemplate('data-story', '0.3.0', library, site({ templates: [entry(bytes)] }, { '/templates/data-story-1.omt': other }))).rejects.toThrow(/digest|incomplete|larger/);
  forgetTemplateCatalog();
  await expect(downloadTemplate('data-story', '0.3.0', library, site({ templates: [entry(bytes, { bytes: bytes.length - 1 })] }, { '/templates/data-story-1.omt': bytes }))).rejects.toThrow('larger than the catalog says');
  forgetTemplateCatalog();
  await expect(downloadTemplate('data-story', '0.3.0', library, site({ templates: [] }))).rejects.toThrow('no longer lists');
  forgetTemplateCatalog();
  await expect(downloadTemplate('data-story', '0.3.0', library, site({ templates: [entry(bytes, { minStudio: '9.0.0' })] }, { '/templates/data-story-1.omt': bytes }))).rejects.toThrow('needs OpenMotionStudio 9.0.0');
  expect(await readdir(library)).toEqual([]);
});
