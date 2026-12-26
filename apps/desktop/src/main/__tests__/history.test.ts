import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectHistory, changesBetween, noteFiles, putBack, recordAround } from '../history';
vi.mock('electron', () => ({}));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return { ...real, rename: vi.fn(real.rename) };
});
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-history-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
it("keeps an agent's working files in .oms/scratch/ out of every checkpoint", async () => {
  const history = new ProjectHistory(dir, 'Scratch');
  await history.write('.oms/scratch/notes.md', 'one');
  await history.write('.oms/scratch/notes.md', 'two');
  expect(await readFile(join(dir, '.oms', 'scratch', 'notes.md'), 'utf8')).toBe('two');
  expect(await history.list()).toEqual([]);
});
it('previews the net restore across turns without writing files or appending history', async () => {
  const original = Buffer.from([0, 255, 10]);
  await writeFile(join(dir, 'film.tsx'), 'original');
  await writeFile(join(dir, 'old.bin'), original);
  const first = new ProjectHistory(dir, 'First');
  await first.write('film.tsx', 'one');
  await first.write('temporary.ts', 'temporary');
  const second = new ProjectHistory(dir, 'Second');
  await recordAround(dir, second, async () => {
    await rm(join(dir, 'temporary.ts'));
    await rm(join(dir, 'old.bin'));
    await writeFile(join(dir, 'film.tsx'), 'two');
    await mkdir(join(dir, 'parts'));
    await writeFile(join(dir, 'parts', 'new.tsx'), 'new');
  });
  const history = await first.list();
  const added = join('parts', 'new.tsx');
  const preview = await first.preview(first.checkpoint!);
  expect(preview.files).toEqual(new Map<string, Buffer | null>([
    ['film.tsx', Buffer.from('original')], ['old.bin', original], [added, null],
  ]));
  expect(preview.changes.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
    { path: 'film.tsx', kind: 'modified' }, { path: 'old.bin', kind: 'added' }, { path: added, kind: 'removed' },
  ]);
  expect(await first.list()).toEqual(history);
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('two');
  expect(await readFile(join(dir, added), 'utf8')).toBe('new');
  await expect(stat(join(dir, 'old.bin'))).rejects.toMatchObject({ code: 'ENOENT' });
  await first.restore(first.checkpoint!);
  expect(await first.preview(first.checkpoint!)).toEqual({ files: new Map(), changes: [] });
  const undo = await first.preview((await first.list())[0]!.id);
  expect(undo.files.get('film.tsx')).toEqual(Buffer.from('two'));
  expect(undo.files.get(added)).toEqual(Buffer.from('new'));
  expect(undo.files.get('old.bin')).toBeNull();
});
it('restores multiple agent turns and can undo the restoration', async () => {
  await writeFile(join(dir, 'film.tsx'), 'original');
  const first = new ProjectHistory(dir, 'First');
  await first.write('film.tsx', 'one');
  await first.write('film.tsx', 'two');
  await new ProjectHistory(dir, 'Second').write('film.tsx', 'three');
  await first.restore((await first.list())[1]!.id);
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('original');
  await first.restore((await first.list())[0]!.id);
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('three');
});
it('restores a checkpoint older than a hand edit, and keeps the hand edit recoverable', async () => {
  await writeFile(join(dir, 'film.tsx'), 'original');
  await new ProjectHistory(dir, 'First').write('film.tsx', 'one');
  await writeFile(join(dir, 'film.tsx'), 'mine');
  const second = new ProjectHistory(dir, 'Second');
  await second.write('film.tsx', 'two');
  const [turn2, turn1] = await second.list();
  expect((await second.preview(turn2!.id)).files.get('film.tsx')).toEqual(Buffer.from('mine'));
  await second.restore(turn1!.id);
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('original');
  await second.restore((await second.list())[0]!.id); // undo the restoration
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('two');
  await second.restore(turn2!.id);
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('mine');
});
it('preflights every file and never overwrites external edits or unrelated assets', async () => {
  const history = new ProjectHistory(dir, 'Title');
  await history.write('film.tsx', 'agent');
  await history.write('part.tsx', 'part');
  await writeFile(join(dir, 'part.tsx'), 'outside');
  await writeFile(join(dir, 'asset.png'), 'mine');
  await expect(history.preview(history.checkpoint!)).rejects.toThrow('outside');
  await expect(history.restore((await history.list())[0]!.id)).rejects.toThrow('outside');
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('agent');
  expect(await readFile(join(dir, 'asset.png'), 'utf8')).toBe('mine');
});
it('removes only newly created agent files and preserves their contents for undo', async () => {
  const history = new ProjectHistory(dir, 'New part');
  await history.write('parts/title.tsx', 'title');
  await history.restore((await history.list())[0]!.id);
  await expect(readFile(join(dir, 'parts/title.tsx'))).rejects.toMatchObject({ code: 'ENOENT' });
  await history.restore((await history.list())[0]!.id);
  expect(await readFile(join(dir, 'parts/title.tsx'), 'utf8')).toBe('title');
});
it('rejects unsafe stored paths before previewing or restoring', async () => {
  const history = new ProjectHistory(dir);
  await history.write('film.tsx', 'current');
  const index = join(dir, '.oms', 'history', 'entries.json');
  const entries = JSON.parse(await readFile(index, 'utf8'));
  for (const path of [join(dir, 'film.tsx'), 'parts/../film.tsx', join('.oms', 'scratch', 'work')]) {
    entries[0].changes[0].path = path;
    await writeFile(index, JSON.stringify(entries));
    await expect(history.preview(history.checkpoint!)).rejects.toThrow('Invalid checkpoint path');
    await expect(history.restore(history.checkpoint!)).rejects.toThrow('Invalid checkpoint path');
    expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('current');
  }
});
it('refuses symbolic links and protected paths', async () => {
  const history = new ProjectHistory(dir, 'Bad');
  await symlink(join(dir, 'target'), join(dir, 'link'));
  await expect(history.write('link', 'bad')).rejects.toThrow('symbolic link');
  await expect(history.write('../escape', 'bad')).rejects.toThrow();
  await expect(history.write('.oms/session.json', 'bad')).rejects.toThrow();
});
it('detects external edits between writes in a turn', async () => {
  const history = new ProjectHistory(dir, 'Edit');
  await history.write('film.tsx', 'one');
  await writeFile(join(dir, 'film.tsx'), 'external');
  await expect(history.write('film.tsx', 'two')).rejects.toThrow('outside');
});

it('refuses a stale exact edit without recording or overwriting the external version', async () => {
  const history = new ProjectHistory(dir, 'Edit');
  await writeFile(join(dir, 'film.tsx'), 'external version');
  await expect(history.write('film.tsx', 'agent edit', 'old version')).rejects.toThrow('changed while');
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('external version');
  expect(await history.list()).toEqual([]);
});

describe('an outside agent’s turn', () => {
  it('records the files that changed between two notes as one checkpoint that restores', async () => {
    await writeFile(join(dir, 'film.tsx'), 'one');
    await writeFile(join(dir, 'old.txt'), 'gone soon');
    await mkdir(join(dir, 'motions', '@hub', 'look'), { recursive: true });
    await writeFile(join(dir, 'motions', '@hub', 'look', 'MOTION.md'), 'hub');
    const before = await noteFiles(dir);
    expect([...before.keys()].sort()).toEqual(['film.tsx', 'old.txt']);
    await writeFile(join(dir, 'film.tsx'), 'two');
    await writeFile(join(dir, 'new.txt'), 'new');
    await rm(join(dir, 'old.txt'));
    const changes = changesBetween(before, await noteFiles(dir));
    expect(changes.map((c) => [c.path, c.before !== null, c.after !== null])).toEqual([
      ['film.tsx', true, true],
      ['new.txt', false, true],
      ['old.txt', true, false],
    ]);
    const history = new ProjectHistory(dir, 'Make it two');
    const id = await history.record(changes);
    expect(await history.record([])).toBeUndefined();
    await history.restore(id!);
    expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('one');
    expect(await readFile(join(dir, 'old.txt'), 'utf8')).toBe('gone soon');
    await expect(readFile(join(dir, 'new.txt'))).rejects.toThrow();
  });
});

it('notes the motions from motionhub on their own, and puts back what changed in them', async () => {
  await mkdir(join(dir, 'motions', '@hub', 'look'), { recursive: true });
  await mkdir(join(dir, 'motions', 'mine'), { recursive: true });
  await writeFile(join(dir, 'motions', '@hub', 'look', 'tokens.json'), '{"a":1}');
  await writeFile(join(dir, 'motions', 'mine', 'tokens.json'), 'own');
  await writeFile(join(dir, 'film.tsx'), 'film');
  const published = await noteFiles(dir, true);
  expect([...published.keys()]).toEqual(['motions/@hub/look/tokens.json']);
  await writeFile(join(dir, 'motions', '@hub', 'look', 'tokens.json'), '{"a":2}');
  await writeFile(join(dir, 'motions', '@hub', 'look', 'extra.css'), 'x');
  await putBack(dir, changesBetween(published, await noteFiles(dir, true)));
  expect(await readFile(join(dir, 'motions', '@hub', 'look', 'tokens.json'), 'utf8')).toBe('{"a":1}');
  await expect(readFile(join(dir, 'motions', '@hub', 'look', 'extra.css'))).rejects.toThrow();
  expect(await readFile(join(dir, 'motions', 'mine', 'tokens.json'), 'utf8')).toBe('own');
});

it('names an outside agent’s files in the project, whichever slash it wrote, and leaves other paths whole', async () => {
  const { inProject } = await import('../history');
  const dir = String.raw`C:\Users\me\films\heat`;
  expect(inProject(String.raw`Editing C:\Users\me\films\heat\parts\gauge.tsx`, dir)).toBe(String.raw`Editing parts\gauge.tsx`);
  expect(inProject('Reading C:/Users/me/films/heat/film.tsx', dir)).toBe('Reading film.tsx');
  expect(inProject(String.raw`Reading C:\Users\me\films\heat-old\film.tsx`, dir)).toBe(String.raw`Reading C:\Users\me\films\heat-old\film.tsx`);
  expect(inProject('Running ls /home/me/films/heat/parts', '/home/me/films/heat')).toBe('Running ls parts');
});

describe('History’s storage', () => {
  const history = () => join(dir, '.oms', 'history');
  const blobs = async () => (await readdir(join(history(), 'blobs'))).filter((name) => !name.endsWith('.tmp'));

  // Some 50 MB written and fsynced as blobs: seconds on a slow CI disk, so it has a limit of its own.
  it('keeps many binary files across turns as blobs, with no string holding their contents, and restores them', async () => {
    const turns: Buffer[][] = [];
    const stringify = vi.spyOn(JSON, 'stringify');
    for (let turn = 0; turn < 3; turn++) {
      const before = await noteFiles(dir);
      const files = Array.from({ length: 4 }, () => randomBytes(2 * 1024 * 1024));
      for (const [i, bytes] of files.entries()) await writeFile(join(dir, `render-${i}.bin`), bytes);
      turns.push(files);
      expect(await new ProjectHistory(dir, `Render ${turn}`).record(changesBetween(before, await noteFiles(dir)))).toBeDefined();
    }
    // Each JSON written names the contents by digest: the largest is a few kilobytes, not 24 MiB of base64.
    expect(Math.max(...stringify.mock.results.map((r) => String(r.value ?? '').length))).toBeLessThan(16 * 1024);
    stringify.mockRestore();
    expect((await stat(join(history(), 'entries.json'))).size).toBeLessThan(16 * 1024);
    expect(await blobs()).toHaveLength(12);
    const list = new ProjectHistory(dir);
    await list.restore((await list.list())[1]!.id); // back to after the first turn
    for (const [i, bytes] of turns[0]!.entries()) expect((await readFile(join(dir, `render-${i}.bin`))).equals(bytes)).toBe(true);
    await list.restore((await list.list())[0]!.id); // undo the restoration
    for (const [i, bytes] of turns[2]!.entries()) expect((await readFile(join(dir, `render-${i}.bin`))).equals(bytes)).toBe(true);
    await list.restore((await list.list()).at(-1)!.id); // back to before any turn
    for (let i = 0; i < 4; i++) await expect(readFile(join(dir, `render-${i}.bin`))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await blobs()).toHaveLength(12);
  }, 30_000);

  it('round-trips binary bytes that are not text', async () => {
    const original = Buffer.from([0, 255, 0xc3, 0x28, 10, 13, 0]);
    await writeFile(join(dir, 'still.png'), original);
    const before = await noteFiles(dir);
    await writeFile(join(dir, 'still.png'), Buffer.from([1, 2, 3]));
    const h = new ProjectHistory(dir, 'Still');
    await h.restore((await h.record(changesBetween(before, await noteFiles(dir))))!);
    expect((await readFile(join(dir, 'still.png'))).equals(original)).toBe(true);
    await h.restore((await h.list())[0]!.id);
    expect((await readFile(join(dir, 'still.png'))).equals(Buffer.from([1, 2, 3]))).toBe(true);
  });

  it('keeps identical contents once', async () => {
    const h = new ProjectHistory(dir, 'Same');
    await h.write('a.txt', 'same');
    await h.write('b.txt', 'same');
    await new ProjectHistory(dir, 'Again').write('c.txt', 'same');
    expect(await blobs()).toHaveLength(1);
  });

  it('stays valid when the app stops between keeping the blobs and saving the entry', async () => {
    await writeFile(join(dir, 'film.tsx'), 'original');
    await new ProjectHistory(dir, 'First').write('film.tsx', 'one');
    const listed = await new ProjectHistory(dir).list();
    const realRename = vi.mocked(fs.rename).getMockImplementation()!;
    const crash = () =>
      vi.mocked(fs.rename).mockImplementation(async (from, to) => {
        if (!String(to).endsWith('entries.json')) return realRename(from, to);
        vi.mocked(fs.rename).mockImplementation(realRename);
        throw Object.assign(new Error('crash'), { code: 'EIO' });
      });
    // A built-in agent's write: the entry is not saved, so the source file is not touched.
    crash();
    await expect(new ProjectHistory(dir, 'Lost').write('film.tsx', 'two')).rejects.toThrow('crash');
    expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('one');
    // An outside agent's turn: its blobs are kept, its entry is not.
    const before = await noteFiles(dir);
    await writeFile(join(dir, 'film.tsx'), 'three');
    crash();
    await expect(new ProjectHistory(dir, 'Lost').record(changesBetween(before, await noteFiles(dir)))).rejects.toThrow('crash');
    expect(await new ProjectHistory(dir).list()).toEqual(listed);
    const { createHash } = await import('node:crypto');
    const digest = (text: string) => createHash('sha256').update(text).digest('hex');
    expect(await blobs()).toEqual(expect.arrayContaining([digest('two'), digest('three')]));
    // History still records and restores.
    await writeFile(join(dir, 'film.tsx'), 'one');
    const h = new ProjectHistory(dir, 'Next');
    await h.write('film.tsx', 'four');
    await h.restore((await h.list()).at(-1)!.id);
    expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('original');
  });

  it('refuses to restore when History’s copy of a file is missing or damaged, before touching any file', async () => {
    await writeFile(join(dir, 'a.txt'), 'a0');
    await writeFile(join(dir, 'b.txt'), 'b0');
    const h = new ProjectHistory(dir, 'Both');
    await h.write('a.txt', 'a1');
    await h.write('b.txt', 'b1');
    const { createHash } = await import('node:crypto');
    const b0 = createHash('sha256').update('b0').digest('hex');
    await writeFile(join(history(), 'blobs', b0), 'not b0');
    await expect(h.preview(h.checkpoint!)).rejects.toThrow('missing or damaged');
    await expect(h.restore((await h.list())[0]!.id)).rejects.toThrow('missing or damaged');
    expect(await readFile(join(dir, 'a.txt'), 'utf8')).toBe('a1');
    expect(await readFile(join(dir, 'b.txt'), 'utf8')).toBe('b1');
    expect(await h.list()).toHaveLength(1);
  });

  it('leaves an earlier release’s history.json untouched and unread', async () => {
    await mkdir(join(dir, '.oms'), { recursive: true });
    await writeFile(join(dir, '.oms', 'history.json'), '[{"id":"old","label":"Old","changes":[]}]');
    const h = new ProjectHistory(dir, 'New');
    await expect(h.preview('old')).rejects.toThrow('no longer exists');
    expect(await readdir(join(dir, '.oms'))).toEqual(['history.json']);
    expect(await h.list()).toEqual([]);
    await h.write('film.tsx', 'new');
    expect(await readFile(join(dir, '.oms', 'history.json'), 'utf8')).toBe('[{"id":"old","label":"Old","changes":[]}]');
  });
});

it("records what a command changed in the turn's one entry, beside the agent's own writes", async () => {
  await writeFile(join(dir, 'film.tsx'), 'one');
  const history = new ProjectHistory(dir, 'Encode it');
  await history.write('film.tsx', 'two');
  await recordAround(dir, history, async () => {
    await writeFile(join(dir, 'film.tsx'), 'three');
    await writeFile(join(dir, 'clip.txt'), 'new');
  });
  const [entry, ...rest] = await history.list();
  expect(rest).toEqual([]);
  expect(entry!.id).toBe(history.checkpoint);
  expect(entry!.files).toEqual([{ path: 'film.tsx', kind: 'modified' }, { path: 'clip.txt', kind: 'added' }]);
  // The agent writes on after the command, from what the command left.
  await history.write('film.tsx', 'four');
  await history.restore(entry!.id);
  expect(await readFile(join(dir, 'film.tsx'), 'utf8')).toBe('one');
  await expect(readFile(join(dir, 'clip.txt'))).rejects.toThrow();
});

/** Sets a file's times an hour back: written long before any note, as most of a project's files are. */
const settle = (path: string) => utimes(path, new Date(Date.now() - 3_600_000), new Date(Date.now() - 3_600_000));

it('reads again only the files whose stat changed since an earlier note, and still sees a rewrite of the same size', async () => {
  await writeFile(join(dir, 'a.txt'), 'aaaa');
  await writeFile(join(dir, 'b.txt'), 'bbbb');
  await settle(join(dir, 'a.txt'));
  await settle(join(dir, 'b.txt'));
  const before = await noteFiles(dir);
  await writeFile(join(dir, 'a.txt'), 'AAAA');
  const read = vi.spyOn(fs, 'readFile');
  const after = await noteFiles(dir, false, before);
  const reads = read.mock.calls.map(([file]) => String(file));
  read.mockRestore();
  expect(reads.some((file) => file.endsWith('a.txt'))).toBe(true);
  expect(reads.some((file) => file.endsWith('b.txt'))).toBe(false);
  expect(changesBetween(before, after).map((c) => [c.path, c.after?.toString()])).toEqual([['a.txt', 'AAAA']]);
});

it('reads again a file written just before the earlier note, even when its stat is just as that note found it', async () => {
  // A same-size rewrite within one tick of a coarse clock (Windows's 15.6 ms) leaves the whole stat as it was: here lstat
  // gives the second note exactly what it gave the first, so only when the file was written can tell.
  await writeFile(join(dir, 'a.txt'), 'aaaa');
  await writeFile(join(dir, 'b.txt'), 'bbbb');
  await settle(join(dir, 'b.txt'));
  const seen = new Map<string, unknown>();
  const real = fs.lstat;
  const lstat = vi.spyOn(fs, 'lstat').mockImplementation((async (path: string, options?: unknown) => {
    const found = seen.get(String(path)) ?? (await (real as (p: string, o?: unknown) => Promise<unknown>)(path, options));
    seen.set(String(path), found);
    return found;
  }) as typeof fs.lstat);
  try {
    const before = await noteFiles(dir);
    await writeFile(join(dir, 'a.txt'), 'AAAA');
    const read = vi.spyOn(fs, 'readFile');
    const after = await noteFiles(dir, false, before);
    const reads = read.mock.calls.map(([file]) => String(file));
    read.mockRestore();
    expect(reads.some((file) => file.endsWith('a.txt'))).toBe(true);
    // a file written long before the note still keeps its bytes from it
    expect(reads.some((file) => file.endsWith('b.txt'))).toBe(false);
    expect(changesBetween(before, after).map((c) => [c.path, c.after?.toString()])).toEqual([['a.txt', 'AAAA']]);
  } finally {
    lstat.mockRestore();
  }
});
