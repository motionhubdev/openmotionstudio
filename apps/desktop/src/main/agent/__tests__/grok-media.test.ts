import { link, symlink, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { grokAssets, importGrokMedia } from '../grok-media';

vi.mock('node:os', async importOriginal => {
  const os = await importOriginal<typeof import('node:os')>();
  return { ...os, homedir: () => home };
});
vi.mock('electron', () => ({}));

let home: string;
it('accepts only filenames in the project cache and never overwrites a project file', async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'oms-grok-media-')));
  try {
    const dir = join(home, 'project');
    const cache = grokAssets(dir);
    await mkdir(cache, { recursive: true });
    await mkdir(join(dir, 'media'), { recursive: true });
    await writeFile(join(cache, 'boat.jpg'), 'new');
    await writeFile(join(dir, 'media/boat.jpg'), 'original');
    const take = (name: string, active = true) => importGrokMedia(dir, name, '', () => ({ width: 32, height: 16 }), () => active, async () => true);
    for (const name of ['../boat.jpg', 'folder\\boat.jpg', 'file:boat.jpg', '.hidden.png', 'boat.js'])
      await expect(take(name)).rejects.toThrow('filename');
    await link(join(cache,'boat.jpg'), join(cache,'linked.jpg'));
    await expect(take('linked.jpg')).rejects.toThrow('regular file');
    await rm(join(cache,'linked.jpg'));
    if (process.platform !== 'win32') {
      await symlink(join(cache,'boat.jpg'), join(cache,'symbolic.jpg'));
      await expect(take('symbolic.jpg')).rejects.toThrow('regular file');
    }
    await writeFile(join(cache, 'long.jpg'), Buffer.alloc(512 * 1024));
    let checks = 0;
    await expect(importGrokMedia(dir, 'long.jpg', '', () => ({width:32,height:16}), () => ++checks < 6,
      async () => true)).rejects.toThrow('turn ended');
    await expect(readFile(join(dir,'media/long.jpg'))).rejects.toMatchObject({code:'ENOENT'});
    await expect(take('boat.jpg', false)).rejects.toThrow('turn ended');
    // Different project paths can encode to the same cache key.
    expect(grokAssets(join(dir,'a-b'))).toBe(grokAssets(join(dir,'a','b')));
    const request = (confirm: (file: string) => Promise<boolean>) =>
      importGrokMedia(dir, 'boat.jpg', '', () => ({width:32,height:16}), () => true, confirm);
    await expect(request(async () => false)).rejects.toThrow('declined');
    await expect(request(async file => { await writeFile(file,'replaced after approval'); return true; })).rejects.toThrow('changed');
    await writeFile(join(cache, 'boat.jpg'), 'new');
    expect(await take('boat.jpg')).toEqual({ path: 'media/boat-2.jpg', width: 32, height: 16 });
    expect(await readFile(join(dir, 'media/boat.jpg'), 'utf8')).toEqual('original');
    expect(await readFile(join(dir, 'media/boat-2.jpg'), 'utf8')).toEqual('new');
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
