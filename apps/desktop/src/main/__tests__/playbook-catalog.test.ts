import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { tarOf } from '../oms-file';
import { PLAYBOOKS_INDEX, catalogEntry, downloadPlaybook, forgetPlaybookCatalog, knownCatalog, playbookCatalog, restorePlaybookCatalog } from '../playbook-catalog';

let library: string;
beforeEach(async () => {
  library = await mkdtemp(join(tmpdir(), 'oms-catalog-'));
  forgetPlaybookCatalog();
});
afterEach(() => rm(library, { recursive: true, force: true }));

const omp = (version: number, film = `film v${version}`) =>
  tarOf([
    ['playbook.json', Buffer.from(JSON.stringify({ id: 'data-story', name: 'Data story', version }))],
    ['PLAYBOOK.md', Buffer.from('# Data story\n')],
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
  url: '/playbooks/data-story-1.omp',
  bytes: bytes.length,
  sha256: digest(bytes),
  poster: '/playbooks/data-story.webp?v=1',
  preview: '/playbooks/data-story.mp4?v=1',
  needs: [{ kind: 'voice', why: 'It is narrated.' }],
  ...fields,
});

/** A fake site: the index, and each file by its path. */
function site(index: unknown, files: Record<string, Buffer> = {}, calls: string[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.href === PLAYBOOKS_INDEX) return new Response(JSON.stringify(index), { headers: { 'content-type': 'application/json' } });
    const file = files[url.pathname];
    return file ? new Response(file) : new Response('not found', { status: 404 });
  }) as typeof fetch;
}

it('keeps only entries on the site under /playbooks/, within the size, with a digest', () => {
  const bytes = omp(1);
  expect(catalogEntry(entry(bytes))).toMatchObject({ id: 'data-story', url: 'https://openmotion.studio/playbooks/data-story-1.omp', poster: 'https://openmotion.studio/playbooks/data-story.webp?v=1', needs: [{ kind: 'voice', why: 'It is narrated.' }] });
  for (const bad of [
    { url: 'https://elsewhere.example/x.omp' },
    { url: '/playbooks/../secret.omp' },
    { url: '//elsewhere.example/playbooks/x.omp' },
    { bytes: 25 * 1024 * 1024 },
    { sha256: 'abc' },
    { id: 'Data Story' },
    { version: 0 },
  ])
    expect(catalogEntry(entry(bytes, bad)), JSON.stringify(bad)).toBeUndefined();
  // A poster elsewhere is dropped, not the playbook.
  expect(catalogEntry(entry(bytes, { poster: 'https://tracker.example/p.webp' }))?.poster).toBeUndefined();
  // A playbook's example is its own film, played once it is downloaded: a video beside it is not read.
  expect(catalogEntry(entry(bytes))).not.toHaveProperty('preview');
});

it('says why there are no playbooks when the site cannot be read, and keeps the failure for a while', async () => {
  const calls: string[] = [];
  const down = (async () => {
    calls.push('asked');
    throw new Error('offline');
  }) as typeof fetch;
  const { entries, error } = await playbookCatalog(down);
  expect(entries).toEqual([]);
  expect(error).toContain('offline');
  await playbookCatalog(down);
  expect(calls).toEqual(['asked']);
  expect(knownCatalog(down)).toEqual([]);
});

it('restores only validated public metadata across restarts and preserves it until a valid refresh', async () => {
  await restorePlaybookCatalog(library);
  const first = entry(omp(1), { url: '/playbooks/data-story-1.omp?v=1', other: 'not cached' });
  const answer = await playbookCatalog(site({ playbooks: [first] }));
  const file = join(library, 'playbook-catalog.json');
  const saved = await readFile(file, 'utf8');
  expect(saved).not.toContain('not cached');
  forgetPlaybookCatalog();
  await restorePlaybookCatalog(library);
  const broken = site({ playbooks: [{ ...first, url: 'https://elsewhere.example/package' }] });
  expect((await playbookCatalog(broken)).entries).toEqual(answer.entries);
  const stale = await playbookCatalog(broken, 'wait');
  expect(stale.entries).toEqual(answer.entries);
  expect(stale.error).toContain('Invalid playbook catalog');
  expect(await readFile(file, 'utf8')).toBe(saved);
  expect(await playbookCatalog(site({ playbooks: [] }), true)).toEqual({ entries: [] });
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ playbooks: [] });
});

it('downloads a playbook checked against its size and digest, and updates it in place keeping the lessons', async () => {
  const first = omp(1);
  const calls: string[] = [];
  const installed = await downloadPlaybook('data-story', '0.3.0', library, site({ playbooks: [entry(first)] }, { '/playbooks/data-story-1.omp': first }, calls));
  expect(installed).toMatchObject({ folder: 'data-story', origin: { from: 'catalog', id: 'data-story', version: 1 } });
  expect(calls).toEqual(['/playbooks/index.json', '/playbooks/data-story-1.omp']);
  // A file of an earlier Studio beside it is kept through the update, never read.
  await writeFile(join(library, 'data-story', 'LESSONS.md'), '## 2026-12-10 — Kept\n\nkept\n');

  forgetPlaybookCatalog();
  const second = omp(2);
  const updated = await downloadPlaybook('data-story', '0.3.0', library, site({ playbooks: [entry(second, { version: 2, url: '/playbooks/data-story-2.omp' })] }, { '/playbooks/data-story-2.omp': second }));
  expect(updated.version).toBe(2);
  expect(await readFile(join(library, 'data-story', 'files', 'film.tsx'), 'utf8')).toBe('film v2');
  expect(await readFile(join(library, 'data-story', 'LESSONS.md'), 'utf8')).toContain('kept');
  expect(await readFile(join(library, 'data-story', 'PLAYBOOK.md'), 'utf8')).not.toContain('Kept');
});

it('installs nothing from a download of the wrong size or digest, or one the catalog no longer lists', async () => {
  const bytes = omp(1);
  const other = omp(1, 'tampered!');
  await expect(downloadPlaybook('data-story', '0.3.0', library, site({ playbooks: [entry(bytes)] }, { '/playbooks/data-story-1.omp': other }))).rejects.toThrow(/digest|incomplete|larger/);
  forgetPlaybookCatalog();
  await expect(downloadPlaybook('data-story', '0.3.0', library, site({ playbooks: [entry(bytes, { bytes: bytes.length - 1 })] }, { '/playbooks/data-story-1.omp': bytes }))).rejects.toThrow('larger than the catalog says');
  forgetPlaybookCatalog();
  await expect(downloadPlaybook('data-story', '0.3.0', library, site({ playbooks: [] }))).rejects.toThrow('no longer lists');
  forgetPlaybookCatalog();
  await expect(downloadPlaybook('data-story', '0.3.0', library, site({ playbooks: [entry(bytes, { minStudio: '9.0.0' })] }, { '/playbooks/data-story-1.omp': bytes }))).rejects.toThrow('needs OpenMotionStudio 9.0.0');
  expect(await readdir(library)).toEqual([]);
});
