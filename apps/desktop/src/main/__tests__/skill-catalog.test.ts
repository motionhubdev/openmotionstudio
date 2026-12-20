import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { SkillCatalog } from '../skill-catalog';
import { skillPlugins } from '../plugins/registry';

let dir: string;
const index = 'https://openmotion.studio/skills/index.json';
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'command-test-')); });
afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

function release(version = '1.0.0', id = 'video-breakdown') {
  const manifest = { ...skillPlugins().find(p => p.id === 'video-breakdown')!, id, version };
  const text = 'Study shots · ' + version;
  const sha256 = createHash('sha256').update(text).digest('hex');
  const url = '/skills/' + id + '/guide-' + version + '-' + sha256.slice(0, 12) + '.md';
  const studio = { manifest, sha256, url, bytes: Buffer.byteLength(text) };
  const item = { id, version, studio };
  const serve = vi.fn(async (address: string) => {
    if (address === index) return Response.json({ schema: 1, skills: [{ id: 'oms' }, item] });
    expect(address).toBe(new URL(url, index).href);
    return new Response(text);
  });
  vi.stubGlobal('fetch', serve);
  return { studio, text, serve };
}

it('installs, persists offline, updates numerically and restores the bundled guide', async () => {
  const id = 'video-breakdown';
  const catalog = new SkillCatalog(dir, index);
  const first = release();
  expect((await catalog.list()).offline).toBe(false);
  await catalog.list();
  expect(first.serve).toHaveBeenCalledTimes(1);
  await catalog.change(id, first.studio.sha256);
  expect(catalog.guide(id)).toBe(first.text);
  for (const v of ['1.2.0', '1.10.0']) {
    const next = release(v);
    expect((await catalog.list(true)).items.find(p => p.id === id)?.latest).toBe(v);
    await catalog.change(id, next.studio.sha256);
    expect(catalog.guide(id)).toBe(next.text);
  }
  const old = release('1.3.0');
  await catalog.list(true);
  await expect(catalog.change(id, old.studio.sha256)).rejects.toThrow('Older');
  const restarted = new SkillCatalog(dir, index);
  old.serve.mockRejectedValue(new Error('offline'));
  expect((await restarted.list()).offline).toBe(true);
  expect(restarted.guide(id)).toContain('1.10.0');
  await restarted.change(id, null);
  expect(restarted.guide(id)).toBeUndefined();
  expect(restarted.commands().some(c => c.id === id)).toBe(true);
});

it('keeps a catalog-only command until explicitly removed and refuses a damaged update', async () => {
  const id = 'storyboard';
  const catalog = new SkillCatalog(dir, index);
  const first = release('1.0.0', id);
  await catalog.list();
  expect(catalog.commands().some(c => c.id === id)).toBe(false);
  await catalog.change(id, first.studio.sha256);
  expect(catalog.commands().some(c => c.id === id)).toBe(true);
  const next = release('2.0.0', id);
  await catalog.list(true);
  await expect(catalog.change(id, first.studio.sha256)).rejects.toThrow('Refresh');
  for (const body of [next.text.replace('2', '3'), 'short', next.text + '!']) {
    next.serve.mockResolvedValueOnce(new Response(body));
    await expect(catalog.change(id, next.studio.sha256)).rejects.toThrow();
    expect(new SkillCatalog(dir, index).guide(id)).toBe(first.text);
  }
  await catalog.change(id, null);
  expect(catalog.commands().some(c => c.id === id)).toBe(false);
});

it('rejects foreign URLs, Film, traversal and corrupt local data', async () => {
  const catalog = new SkillCatalog(dir, index);
  for (const id of ['film', '../x', 'bad-url']) {
    const { studio, serve } = release('1.0.0', id);
    if (id === 'bad-url') studio.url = 'https://example.org/file';
    expect((await catalog.list(true)).offline).toBe(true);
    await expect(catalog.change(id, studio.sha256)).rejects.toThrow();
    expect(serve).toHaveBeenCalledTimes(1);
  }
  await writeFile(join(dir, 'video-breakdown.json'), '{');
  expect(new SkillCatalog(dir, index).guide('video-breakdown')).toBeUndefined();
});
