import ffmpeg from 'ffmpeg-static';
import { EventEmitter } from 'node:events';
import type { WebContents } from 'electron';
import type { MediaImportEvent } from '../../shared/api';
import { respondMediaImport } from '../media-import';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { addReferences, referenceList } from '../references';
import { mkdtemp, readFile, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { importAssets, projectAssets, renameAsset, trashAsset } from '../assets';
vi.mock('electron', () => ({}));
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-assets-'));
  await mkdir(join(root, 'project'));
  await mkdir(join(root, 'source'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
it('copies assets without overwriting existing names or changing originals', async () => {
  const source = join(root, 'source', 'logo.svg');
  await writeFile(source, 'one');
  const dir = join(root, 'project');
  await importAssets(dir, [source], ffmpeg!);
  await writeFile(source, 'two');
  const { assets } = await importAssets(dir, [source], ffmpeg!);
  expect(assets.map((a) => a.path)).toEqual(['media/logo-2.svg', 'media/logo.svg']);
  expect(await readFile(join(dir, 'media/logo.svg'), 'utf8')).toBe('one');
  expect(await readFile(source, 'utf8')).toBe('two');
});
it("refuses a file it does not take before writing any", async () => {
  const logo = join(root, 'source', 'logo.png');
  const notes = join(root, 'source', 'notes.exe');
  await writeFile(logo, 'png');
  await writeFile(notes, 'exe');
  await expect(importAssets(join(root, 'project'), [join(root, 'source', 'gone.png')], ffmpeg!)).rejects.toThrow();
  await expect(importAssets(join(root, 'project'), [logo, notes], ffmpeg!)).rejects.toThrow('notes.exe is not a video, image, font or sound');
  expect(await projectAssets(join(root, 'project'))).toEqual([]);
});
it('does not follow a symlink out of the project', async () => {
  const dir = join(root, 'project');
  await symlink(join(root, 'source'), join(dir, 'media'), process.platform === 'win32' ? 'junction' : 'dir');
  await expect(projectAssets(dir)).rejects.toThrow('symbolic link');
});
it('rejects unsupported files before importing any selection', async () => {
  const dir = join(root, 'project');
  const image = join(root, 'source', 'a.png');
  await writeFile(image, 'image');
  await expect(importAssets(dir, [image, join(root, 'source', 'bad.exe')], ffmpeg!)).rejects.toThrow('the Studio takes');
  expect(await projectAssets(dir)).toEqual([]);
});
it('asks once for long files only and preserves the batch order across trim, skip and full import', async () => {
  const dir = join(root, 'project');
  const paths = [599, 600, 601, 602, 603].map(seconds => join(root, 'source', `${seconds}.wav`));
  for (const [i, path] of paths.entries()) {
    await promisify(execFile)(ffmpeg!, ['-f', 'lavfi', '-i', `anullsrc=r=8000:cl=mono:d=${599 + i}`, path]);
  }
  const events: MediaImportEvent[] = [];
  const sender = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    send(_channel: string, event: MediaImportEvent) {
      events.push(event);
      if (event.type !== 'choose') return;
      expect(event.error).toBeUndefined();
      expect(event.files.map(file => file.seconds)).toEqual([601, 602, 603]);
      respondMediaImport({} as WebContents, event.id, []);
      respondMediaImport(sender, event.id, ['trim', 'skip', 'full']);
    },
  }) as unknown as WebContents;
  const { taken } = await importAssets(dir, paths, ffmpeg!, sender);
  // The trimmed silence has the same content as the original 600s file and can be deduplicated.
  expect(taken.slice(0, 2)).toEqual(['media/599.wav', 'media/600.wav']);
  expect(taken[2]).toMatch(/^media\/(600|601_0-10min)\.wav$/);
  expect(taken.slice(3)).toEqual(['media/603.wav']);
  expect(events.filter(event => event.type === 'choose')).toHaveLength(1);
  expect(events.at(-1)?.type).toBe('done');
}, 30_000);

it('takes music and sound effects beside images and fonts', async () => {
  const dir = join(root, 'project');
  const files = ['bed.mp3', 'hit.WAV', 'voice.m4a', 'loop.ogg'].map((name) => join(root, 'source', name));
  for (const file of files) await promisify(execFile)(ffmpeg!, ['-f', 'lavfi', '-i', 'anullsrc=d=0.1', file]);
  const { assets } = await importAssets(dir, files, ffmpeg!);
  expect(assets.map((a) => [a.path, a.kind])).toEqual([
    ['media/bed.mp3', 'audio'],
    ['media/hit.WAV', 'audio'],
    ['media/loop.ogg', 'audio'],
    ['media/voice.m4a', 'audio'],
  ]);
});
it('says a file is used when the film’s own code names its path', async () => {
  const dir = join(root, 'project');
  const files = ['logo.png', 'bed.mp3'].map((name) => join(root, 'source', name));
  await writeFile(files[0]!, 'logo');
  await promisify(execFile)(ffmpeg!, ['-f', 'lavfi', '-i', 'anullsrc=d=0.1', files[1]!]);
  await importAssets(dir, files, ffmpeg!);
  await writeFile(join(dir, 'film.tsx'), `const logo = 'media/logo.png';`);
  expect((await projectAssets(dir)).map((a) => [a.name, a.used])).toEqual([
    ['bed.mp3', false],
    ['logo.png', true],
  ]);
});
it('renames a file the video does not use, keeping its extension, and refuses the rest', async () => {
  const dir = join(root, 'project');
  const files = ['logo.png', 'used.png', 'other.png'].map((name) => join(root, 'source', name));
  for (const file of files) await writeFile(file, file);
  await importAssets(dir, files, ffmpeg!);
  await writeFile(join(dir, 'film.tsx'), `const used = 'media/used.png';`);
  expect((await renameAsset(dir, 'media/logo.png', 'brand')).map((a) => a.name)).toEqual(['brand.png', 'other.png', 'used.png']);
  expect(await readFile(join(dir, 'media', 'brand.png'), 'utf8')).toBe(files[0]);
  await expect(renameAsset(dir, 'media/brand.png', 'brand.jpg')).rejects.toThrow('Keep the .png');
  await expect(renameAsset(dir, 'media/brand.png', 'other.png')).rejects.toThrow('already a file');
  await expect(renameAsset(dir, 'media/brand.png', '../escape.png')).rejects.toThrow('single folder name');
  await expect(renameAsset(dir, 'media/used.png', 'x')).rejects.toThrow('The video uses used.png');
  await expect(renameAsset(dir, 'film.tsx', 'x')).rejects.toThrow('not among');
});
it('moves a file the video does not use to the trash, never one it uses', async () => {
  const dir = join(root, 'project');
  const files = ['logo.png', 'used.png'].map((name) => join(root, 'source', name));
  for (const file of files) await writeFile(file, file);
  await importAssets(dir, files, ffmpeg!);
  await writeFile(join(dir, 'film.tsx'), `const used = 'media/used.png';`);
  const trashed: string[] = [];
  const trash = async (file: string) => {
    trashed.push(file);
    await rm(file);
  };
  expect((await trashAsset(dir, 'media/logo.png', trash)).map((a) => a.name)).toEqual(['used.png']);
  expect(trashed).toEqual([join(dir, 'media', 'logo.png')]);
  await expect(trashAsset(dir, 'media/used.png', trash)).rejects.toThrow('The video uses');
  await expect(trashAsset(dir, '../outside.png', trash)).rejects.toThrow('not among');
  expect(trashed).toHaveLength(1);
});


it('returns actual paths in selection order, including duplicates and collisions', async () => {
  const dir = join(root, 'project');
  const logo = join(root, 'source', 'logo.png');
  const copy = join(root, 'source', 'copy.png');
  await writeFile(logo, 'one');
  await importAssets(dir, [logo], ffmpeg!);
  await writeFile(logo, 'two');
  await writeFile(copy, 'one');
  const { assets, taken } = await importAssets(dir, [logo, copy, logo], ffmpeg!);
  expect(taken).toEqual(['media/logo-2.png', 'media/logo.png', 'media/logo-2.png']);
  expect(assets).toHaveLength(2);
  expect(assets[0]!.importedAt).toBeGreaterThan(0);
});

it('checks videos before copying anything, retaining a single authorized path for an explicitly imported reference', async () => {
  const dir = join(root, 'project');
  const clip = join(root, 'source', 'test.mp4');
  const image = join(root, 'source', 'cover.png');
  await writeFile(image, 'cover');
  await writeFile(clip, 'not a video');
  await expect(importAssets(dir, [image, clip], ffmpeg!)).rejects.toThrow('not a video');
  expect(await projectAssets(dir)).toEqual([]);
  await promisify(execFile)(ffmpeg!, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:s=64x64:d=1', clip]);
  await addReferences(dir, ffmpeg!, [clip]);
  const { assets, taken } = await importAssets(dir, [clip], ffmpeg!);
  expect(assets).toMatchObject([{ path: 'media/test.mp4', kind: 'clip' }]);
  expect(taken).toEqual(['media/test.mp4']);
  const approved = async () => (await referenceList(dir)).references[0]!.mediaPath;
  expect(await approved()).toBe(taken[0]);
  await renameAsset(dir, taken[0], 'new');
  expect(await approved()).toBe('media/new.mp4');
  expect((await importAssets(dir, [clip], ffmpeg!)).taken).toEqual(['media/new.mp4']);
  await trashAsset(dir, 'media/new.mp4', file => rm(file));
  expect(await approved()).toBeUndefined();
});

it('preflights a whole batch and trashes each unused asset only once', async () => {
  const dir = join(root, 'project');
  const files = ['a.png', 'b.png', 'c.png'].map(name => join(root, 'source', name));
  for (const file of files) await writeFile(file, file);
  const { taken } = await importAssets(dir, files, ffmpeg!);
  await writeFile(join(dir, 'film.tsx'), `const logo = 'media/c.png';`);
  const trash = vi.fn((file: string) => rm(file));
  await expect(trashAsset(dir, taken, trash)).rejects.toThrow('video uses');
  expect(trash).not.toHaveBeenCalled();
  const left = await trashAsset(dir, [taken[0], taken[1], taken[0]], trash);
  expect(trash).toHaveBeenCalledTimes(2);
  expect(left.map(asset => asset.name)).toEqual(['c.png']);
});
