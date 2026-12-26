import ffmpeg from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { link, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addReferences, findReference, referenceFile, referenceList, saveReferenceNotes, studyList } from '../references';

let dir: string;
const clip = { path: 'media/downloads/mv.mp4', name: 'mv.mp4', kind: 'clip', bytes: 10 } as const;
const study = (name: string) => studyList(dir, () => ffmpeg!, name, [clip]);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-study-media-'));
  await mkdir(join(dir, 'media/downloads'), { recursive: true });
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

it('lists without probing, then studies a nested video in place by name or path, outside the attachment manifest', async () => {
  const file = join(dir, clip.path);
  await promisify(execFile)(ffmpeg!, ['-f', 'lavfi', '-i', 'color=s=160x90:d=1', file]);
  const bin = vi.fn(() => ffmpeg!);
  expect((await studyList(dir, bin, '', [clip])).references[0]?.id).toBe(clip.path);
  expect(bin).not.toHaveBeenCalled();
  const ref = findReference(await study(clip.name), clip.name)!;
  expect(ref).toMatchObject({ seconds: 1, width: 160, height: 90 });
  expect(referenceFile(dir, ref)).toBe(file);
  expect(await readdir(dir)).toEqual(['media']);
  await saveReferenceNotes(dir, ref.id, 0, 'Opening shot');
  await expect(saveReferenceNotes(dir, ref.id, 0, 'Stale')).rejects.toThrow(/revision/);
  expect(findReference(await study(clip.path), clip.path)?.notes).toEqual({ revision: 1, observations: 'Opening shot' });
  expect(await referenceList(dir)).toEqual({ references: [] });
  expect(await readdir(join(dir, '.oms'))).toEqual([expect.stringMatching(/^media-notes-.*\.json$/)]);
  const attached = (await addReferences(dir, ffmpeg!, [file])).references[0]!;
  await expect(study(clip.name)).rejects.toThrow(/More than one/);
  const stored = `.oms/references/${attached.file}`;
  expect(findReference(await study(stored), stored)?.id).toBe(attached.id);
  expect(findReference(await study(clip.path), clip.path)?.id).toBe(clip.path);
});

it('does not resolve traversal or read hard-linked assets', async () => {
  await writeFile(join(dir, 'outside.mp4'), 'not a clip');
  await link(join(dir, 'outside.mp4'), join(dir, clip.path));
  await expect(study(clip.path)).rejects.toThrow(/linked/);
  await expect(saveReferenceNotes(dir, clip.path, 0, 'no')).rejects.toThrow(/linked/);
  const path = 'media/../outside.mp4';
  expect((await studyList(dir, () => ffmpeg!, path, [{ ...clip, path }])).references).toEqual([]);
});
