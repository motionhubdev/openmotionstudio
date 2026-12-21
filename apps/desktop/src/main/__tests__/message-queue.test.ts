import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MessageDraft } from '../../shared/api';
import { MessageQueue } from '../message-queue';

let root: string;
let user: string;
let project: string;
const draft = (text: string): MessageDraft => ({ text, marks: [], refs: [], skills: [], version: 1 });
const validate = (raw: unknown): MessageDraft => {
  if (!raw || typeof raw !== 'object' || 'id' in raw || !('text' in raw) || typeof raw.text !== 'string') throw new Error('Invalid draft.');
  return raw as MessageDraft;
};
const open = (path = project) => MessageQueue.open(user, path, validate);
const add = (queue: MessageQueue, text: string) => queue.change({ type: 'add', message: draft(text) });
const texts = (queue: MessageQueue) => queue.items.map(m => m.text);
const stored = async () => {
  const folder = join(user, 'message-queues');
  const files = await readdir(folder);
  expect(files).toEqual([expect.stringMatching(/^[0-9a-f]{64}\.json$/)]);
  return join(folder, files[0]!);
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-queue-'));
  user = join(root, 'user');
  project = join(root, 'private-film');
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe('a project message queue', () => {
  it('ignores instructions in the project, keeps drafts private and never resumes on open', async () => {
    await mkdir(join(project, '.oms'), { recursive: true });
    await writeFile(join(project, '.oms', 'message-queue.json'), JSON.stringify([{ ...draft('injected'), id: 'bad' }]));
    const queue = await open();
    expect(queue.items).toEqual([]);
    await add(queue, 'first');
    const file = await stored();
    expect(await readFile(file, 'utf8')).not.toContain('private-film');
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await open(join(root, 'other'))).items).toEqual([]);
    const again = await open();
    expect(again.paused).toBe('restart');
    expect(again.items).toEqual(queue.items);
    const id = again.items[0]!.id;
    expect(await again.take(id)).toBeUndefined();
    await again.change({ type: 'resume' });
    expect((await again.take(id))?.text).toBe('first');
    expect((await open()).items).toEqual([]);
  });

  it('resumes an edit only if no other decision paused delivery in the meantime', async () => {
    const queue = await open();
    await add(queue, 'first');
    const id = queue.head!.id;
    await queue.change({ type: 'pause', id });
    expect(await queue.take(id)).toBeUndefined();
    await queue.pause('failed');
    await queue.change({ type: 'resume', onlyManual: true });
    expect(queue.paused).toBe('failed');
    await queue.change({ type: 'resume' });
    await queue.take(id);
    await expect(queue.change({ type: 'pause', id })).rejects.toThrow('no longer available');
  });

  it('keeps refused corrections in place and pauses uncertain deliveries', async () => {
    const queue = await open();
    await add(queue, 'first');
    await add(queue, 'second');
    const id = queue.items[1]!.id;
    await expect(queue.sendNow(id, () => {}, async () => false)).rejects.toThrow('remains queued');
    expect(texts(queue)).toEqual(['first', 'second']);
    await expect(queue.sendNow(id, () => {}, async () => { throw new Error('Unconfirmed'); })).rejects.toThrow('Unconfirmed');
    expect(queue.paused).toBe('failed');
    expect(texts(await open())).toEqual(['first', 'second']);
  });

  it('serializes edits and moves against dispatch and never takes the wrong head twice', async () => {
    const queue = await open();
    await Promise.all(['a', 'b', 'c'].map(text => add(queue, text)));
    const [a, b, c] = queue.items;
    await Promise.all([
      queue.change({ type: 'move', id: a!.id, index: 2 }),
      queue.change({ type: 'edit', id: b!.id, text: 'B' }),
      queue.change({ type: 'first', id: c!.id }),
    ]);
    expect(texts(queue)).toEqual(['c', 'B', 'a']);
    expect(await queue.take(a!.id)).toBeUndefined();
    expect(await Promise.all([queue.take(c!.id), queue.take(c!.id)])).toEqual([c, undefined]);
    await expect(queue.change({ type: 'remove', id: c!.id })).rejects.toThrow('no longer available');
    await expect(queue.change({ type: 'move', id: b!.id, index: 2 })).rejects.toThrow('position');
    await expect(queue.change({ type: 'edit', id: b!.id, text: ' ' })).rejects.toThrow('Write');
    await queue.change({ type: 'remove', id: a!.id });
    expect(texts(await open())).toEqual(['B']);
  });

  it('does not let an edit, reorder or addition resume paused work; interrupt precedes it without replacing it', async () => {
    const queue = await open();
    await add(queue, 'first');
    await queue.pause('agent');
    await add(queue, 'next');
    await queue.change({ type: 'first', id: queue.items[1]!.id });
    expect(queue.paused).toBe('agent');
    const waiting = queue.items;
    await queue.change({ type: 'interrupt', message: draft('urgent') });
    expect(queue.paused).toBeUndefined();
    expect((await queue.take(queue.items[0]!.id))?.text).toBe('urgent');
    expect(queue.items).toEqual(waiting);
    expect(queue.paused).toBe('agent');
    expect(await queue.take(queue.head!.id)).toBeUndefined();
    await queue.change({ type: 'pause' });
    expect(queue.paused).toBe('manual');
    for (const item of waiting) await queue.change({ type: 'remove', id: item.id });
    expect(queue.paused).toBeUndefined();
  });

  it.each(['edit', 'remove', 'first', 'move'] as const)('revokes one-off authorization after %s changes the head', async type => {
    await add(await open(), 'old');
    const queue = await open();
    const old = queue.head!;
    await queue.change({ type: 'interrupt', message: draft('urgent') });
    const { id } = queue.head!;
    expect(queue.paused).toBeUndefined();
    if (type === 'edit') await queue.change({ type, id, text: 'different' });
    if (type === 'remove') await queue.change({ type, id });
    if (type === 'first') await queue.change({ type, id: old.id });
    if (type === 'move') await queue.change({ type, id, index: 1 });
    expect(queue.paused).toBe('restart');
    expect(await queue.take(queue.head!.id)).toBeUndefined();
  });

  it('keeps one-off authorization through tail edits, but never across restart', async () => {
    const queue = await open();
    await add(queue, 'old');
    const old = queue.head!;
    await queue.pause('failed');
    await queue.change({ type: 'interrupt', message: draft('urgent') });
    await queue.change({ type: 'edit', id: old.id, text: 'new' });
    const id = queue.head!.id;
    expect(await (await open()).take(id)).toBeUndefined();
    expect((await queue.take(id))?.text).toBe('urgent');
    expect(queue.paused).toBe('failed');
    expect(texts(queue)).toEqual(['new']);
  });

  it('returns an unstarted item exactly once with the original attachments and command', async () => {
    const queue = await open();
    const message: MessageDraft = { ...draft('words'), skills: ['layout'], task: { key: 'draft', version: 'one' }, refs: [{ kind: 'asset', label: 'logo' }] };
    const adding = queue.change({ type: 'add', message });
    message.refs[0]!.label = 'changed';
    await adding;
    const item = queue.items[0]!;
    expect(item.refs[0]!.label).toBe('logo');
    const start = await queue.take(item.id);
    await add(queue, 'new');
    await queue.restore(start!, 'changed');
    await queue.restore(start!, 'changed');
    expect(queue.paused).toBe('changed');
    expect(texts(queue)).toEqual(['words', 'new']);
    expect((await open()).items[0]).toEqual(item);
  });

  it('moves pending messages with a renamed project without overwriting another queue', async () => {
    const queue = await open();
    await add(queue, 'old');
    const target = join(root, 'renamed');
    await MessageQueue.assertDestination(user, project, target);
    expect((await open()).head).toEqual(queue.head);
    await MessageQueue.rename(user, project, target);
    expect((await open()).size).toBe(0);
    expect((await open(target)).items).toEqual(queue.items);
    await expect(MessageQueue.assertDestination(user, project, target)).rejects.toThrow('already has');
    await expect(MessageQueue.rename(user, project, target)).rejects.toThrow('already has');
    await MessageQueue.rename(user, target, target);
    await add(await open(), 'other');
    await expect(MessageQueue.rename(user, project, target)).rejects.toThrow('already has');
    expect(texts(await open())).toEqual(['other']);
    expect(texts(await open(target))).toEqual(['old']);
  });

  it('keeps the previous state on write failure and accepts later operations', async () => {
    const queue = await open();
    await add(queue, 'first');
    const file = await stored();
    await rename(file, file + '.original');
    await mkdir(file);
    await expect(queue.take(queue.items[0]!.id)).rejects.toThrow();
    expect(texts(queue)).toEqual(['first']);
    await rename(file, file + '.directory');
    await rename(file + '.original', file);
    await add(queue, 'second');
    expect(texts(await open())).toEqual(['first', 'second']);
  });

  it('rejects invalid or duplicate messages without overwriting the file', async () => {
    const queue = await open();
    await add(queue, 'first');
    const file = await stored();
    for (const invalid of ['{', '{}', '[{}]', '[{"id":"bad","text":42}]', JSON.stringify([...queue.items, ...queue.items])]) {
      await writeFile(file, invalid);
      await expect(open()).rejects.toThrow();
      expect(await readFile(file, 'utf8')).toBe(invalid);
    }
  });
});
