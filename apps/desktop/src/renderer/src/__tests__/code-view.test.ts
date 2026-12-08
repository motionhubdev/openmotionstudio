import { expect, it } from 'vitest';
import { codeReference, fileReference, shownFiles, treeOf } from '../code-view';
import { fileKind, isManaged } from '../../../shared/api';
import { describeReferences, readReferences } from '../../../main/agent/references';

it('lays the project’s files out as a tree, folders before files, each by name', () => {
  const file = (path: string) => ({ path, bytes: 1, text: true });
  const tree = treeOf([file('film.tsx'), file('parts/title.tsx'), file('parts/a/b.tsx'), file('README.md')]);
  expect(tree.map((n) => n.name)).toEqual(['parts', 'film.tsx', 'README.md']);
  expect(tree[0]!.children.map((n) => n.name)).toEqual(['a', 'title.tsx']);
  expect(tree[0]!.children[0]!.children[0]!.path).toBe('parts/a/b.tsx');
});

it('sends picked lines with where they are and what they say', () => {
  const text = ['one', 'two', 'three', 'four'].join('\n');
  expect(codeReference('parts/title.tsx', text, 2, 3)).toEqual({
    kind: 'code',
    label: 'parts/title.tsx:2-3',
    path: 'parts/title.tsx',
    source: 'parts/title.tsx:2-3',
    detail: 'Lines 2-3 of parts/title.tsx:\ntwo\nthree',
  });
  expect(codeReference('film.tsx', text, 4, 4).label).toBe('film.tsx:4');
});

it('recognises Blender’s source, its scripts, a GLB model and a clip, and nothing else by a guess', () => {
  expect(fileKind('blender/scene.blend')).toBe('blend');
  expect(fileKind('Scene.BLEND')).toBe('blend');
  expect(fileKind('blender/scripts/build.py')).toBe('script');
  expect(fileKind('tools/build.py')).toBeNull(); // a script is Blender's only under blender/
  expect(fileKind('parts/scene.glb')).toBe('model');
  expect(fileKind('media/scene.mp4')).toBe('clip');
  expect(fileKind('media/take.mov')).toBe('clip');
  for (const other of ['film.tsx', 'previews/style.png', 'blender/scene.blend1', 'media/bed.mp3', 'README', 'blender/build']) expect(fileKind(other)).toBeNull();
});

it('folds away only the Studio’s managed intermediates, never a person’s file by its name or extension', () => {
  const file = (path: string) => ({ path, bytes: 1, text: false });
  const own = ['previews/style.png', 'previews/f0001.png', 'media/scene.mp4', 'parts/scene.glb', 'blender/scene.blend', 'jobs/f0001.png', 'renders/frame.exr'];
  const managed = ['.oms/jobs/a1/f0001.png', '.oms/jobs/a1/render.txt', '.oms/jobs/a1/scene.mp4'];
  for (const path of own) expect(isManaged(path), path).toBe(false);
  for (const path of managed) expect(isManaged(path), path).toBe(true);
  const files = [...own, ...managed].map(file);
  expect(shownFiles(files, false).map((f) => f.path)).toEqual(own);
  expect(shownFiles(files, true)).toEqual(files);
});

it('adds a model or a clip to the message as its path in the project, which every agent is given, not its bytes', () => {
  const model = fileReference('parts/scene.glb');
  expect(model).toEqual({ kind: 'asset', label: 'scene.glb', path: 'parts/scene.glb', detail: 'Use this local model: parts/scene.glb' });
  expect(fileReference('media/scene.mp4')).toMatchObject({ kind: 'asset', path: 'media/scene.mp4', detail: 'Use this local clip: media/scene.mp4' });
  // only a person's model or clip: not a script, a scene, or a managed intermediate
  for (const path of ['blender/scene.blend', 'blender/build.py', 'film.tsx', '.oms/jobs/a1/scene.mp4']) expect(fileReference(path)).toBeNull();
  // what the main process takes from the renderer and what the agent then reads
  const text = describeReferences(readReferences([model]), 3);
  expect(JSON.parse(text.split('\n')[1]!)).toEqual({ refs: [model], version: 3 });
  for (const path of ['/Users/me/scene.glb', 'C:\\scene.glb', '../scene.glb', 'parts/../../scene.glb', 'parts\\scene.glb', ''])
    expect(() => readReferences([{ ...model, path }]), path).toThrow('path in the project');
});
