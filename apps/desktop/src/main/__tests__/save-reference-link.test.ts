import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { saveLink } from '../mcp';
import { referenceList } from '../references';

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' }, safeStorage: {}, nativeImage: {} }));
const input = { name: 'work', url: 'https://cdn.example/work.mp4' };
let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'oms-study-test-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

it('probes an approved direct link and returns a study ID without creating film assets or credits', async () => {
  const ffmpeg = (await import('ffmpeg-static')).default!;
  const file = join(dir, 'source.mp4');
  await promisify(execFile)(ffmpeg, ['-f', 'lavfi', '-i', 'color=s=160x90:d=1', '-c:v', 'libx264', file]);
  const bytes = await readFile(file);
  const get = vi.fn(async () => new Response(bytes));
  const ask = vi.fn(async () => 'once' as const);
  const result = await saveLink({ dir, links: new Set(), ask }, input, { get, studyOnly: true, ffmpeg: () => ffmpeg });
  expect(ask).toHaveBeenCalledOnce();
  expect(get).toHaveBeenCalledWith(input.url, expect.objectContaining({ redirect: 'error', credentials: 'omit' }));
  const { references } = await referenceList(dir);
  expect(references).toMatchObject([{ name: 'work.mp4', width: 160, height: 90 }]);
  expect(result[0]).toContain(references[0]!.id);
  expect(await readdir(dir)).not.toContain('media');
});

it('never downloads a denied reference, even for a remembered link', async () => {
  const get = vi.fn(async () => new Response());
  const result = await saveLink({ dir, links: new Set([input.url]), ask: async () => 'deny' }, input, { get, studyOnly: true });
  expect(result[0]).toContain('declined');
  expect(get).toHaveBeenCalledOnce();
  expect(get).toHaveBeenCalledWith(input.url, expect.objectContaining({ method: 'HEAD', redirect: 'error' }));
  expect(await readdir(dir)).toEqual([]);
});

it('rejects local files, private links, credentials and cuts before network access', async () => {
  const get = vi.fn(async () => new Response());
  for (const change of [{ url: join(dir, 'file.png') }, { url: 'https://localhost./x' }, { url: 'https://u:p@cdn.example/x' }, { seconds: 2 }]) {
    await expect(saveLink({ dir, links: new Set(), ask: async () => 'once' }, { ...input, ...change }, { get, studyOnly: true })).rejects.toThrow();
  }
  expect(get).not.toHaveBeenCalled();
});
