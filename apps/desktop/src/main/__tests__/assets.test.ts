import ffmpeg from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { addReferences, referenceList } from '../references';
import { mkdtemp, readFile, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkAssetFiles, importAssets, projectAssets, renameAsset, trashAsset } from '../assets';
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
  await expect(checkAssetFiles([logo], ffmpeg!)).resolves.toBeUndefined();
  await expect(checkAssetFiles([logo, notes], ffmpeg!)).rejects.toThrow('notes.exe is not a video, image, font or sound');
  await expect(checkAssetFiles([join(root, 'source', 'gone.png')], ffmpeg!)).rejects.toThrow();
  await expect(importAssets(join(root, 'project'), [logo, notes], ffmpeg!)).rejects.toThrow('notes.exe');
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
it('takes music and sound effects beside images and fonts', async () => {
  const dir = join(root, 'project');
  const files = ['bed.mp3', 'hit.WAV', 'voice.m4a', 'loop.ogg'].map((name) => join(root, 'source', name));
  for (const file of files) await writeFile(file, 'sound');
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
  for (const file of files) await writeFile(file, file);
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
