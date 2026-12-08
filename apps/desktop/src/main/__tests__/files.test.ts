import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fileKind, isManaged } from '../../shared/api';
import { openProjectFile, projectFiles, projectFileToShow, readProjectFile, runsWhenOpened } from '../files';

vi.mock('electron', () => ({}));

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-files-'));
  await mkdir(join(dir, 'parts'));
  await mkdir(join(dir, 'media'));
  await mkdir(join(dir, '.oms'));
  await mkdir(join(dir, 'node_modules', 'react'), { recursive: true });
  await writeFile(join(dir, 'film.tsx'), 'export default 1;');
  await writeFile(join(dir, 'parts', 'title.tsx'), 'export const Title = 1;');
  await writeFile(join(dir, 'media', 'logo.png'), 'png');
  await writeFile(join(dir, '.oms', 'session.json'), '{}');
  await writeFile(join(dir, 'node_modules', 'react', 'index.js'), '');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it('lists the project’s files, code as text and media as not, without dot folders or node_modules', async () => {
  expect(await projectFiles(dir)).toEqual([
    { path: 'film.tsx', bytes: 17, text: true },
    { path: 'media/logo.png', bytes: 3, text: false },
    { path: 'parts/title.tsx', bytes: 23, text: true },
  ]);
});

it('reads a text file of the project, and nothing outside it, in a dot folder or that is not text', async () => {
  expect(await readProjectFile(dir, 'parts/title.tsx')).toBe('export const Title = 1;');
  await expect(readProjectFile(dir, '../outside.tsx')).rejects.toThrow('outside the project');
  await expect(readProjectFile(dir, '.oms/session.json')).rejects.toThrow('not one of the project');
  await expect(readProjectFile(dir, 'node_modules/react/index.js')).rejects.toThrow('not one of the project');
  await expect(readProjectFile(dir, 'media/logo.png')).rejects.toThrow('not a text file');
  await expect(readProjectFile(dir, 'parts')).rejects.toThrow('not a file');
  await writeFile(join(dir, 'big.json'), 'x'.repeat(1024 * 1024 + 1));
  await expect(readProjectFile(dir, 'big.json')).rejects.toThrow('larger than 1 MB');
  expect(await projectFileToShow(dir, 'media/logo.png')).toBe(join(dir, 'media', 'logo.png'));
});

it('never reads through a symbolic link', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'oms-outside-'));
  await writeFile(join(outside, 'secret.ts'), 'secret');
  try {
    await symlink(outside, join(dir, 'linked'), 'junction');
  } catch {
    return; // this system will not make a link here
  }
  await expect(readProjectFile(dir, 'linked/secret.ts')).rejects.toThrow('symbolic link');
  expect((await projectFiles(dir)).some((f) => f.path.startsWith('linked'))).toBe(false);
  await rm(outside, { recursive: true, force: true });
});

it('lists the managed .oms/jobs/ after the person’s files, and opens and shows nothing else of .oms', async () => {
  await mkdir(join(dir, '.oms', 'jobs', 'a1', '.partial'), { recursive: true });
  await writeFile(join(dir, '.oms', 'jobs', 'a1', 'f0001.png'), 'png');
  await writeFile(join(dir, '.oms', 'jobs', 'a1', '.partial', 'f0002.png'), 'png');
  await writeFile(join(dir, '.oms', 'jobs', 'a1', 'render.txt'), 'log');
  expect((await projectFiles(dir)).map((f) => f.path)).toEqual(['.oms/jobs/a1/f0001.png', '.oms/jobs/a1/render.txt', 'film.tsx', 'media/logo.png', 'parts/title.tsx']);
  expect(await readProjectFile(dir, '.oms/jobs/a1/render.txt')).toBe('log');
  expect(await projectFileToShow(dir, '.oms/jobs/a1/f0001.png')).toBe(join(dir, '.oms', 'jobs', 'a1', 'f0001.png'));
  await expect(projectFileToShow(dir, '.oms/jobs/a1/.partial/f0002.png')).rejects.toThrow('not one of the project');
  await expect(projectFileToShow(dir, '.oms/jobs/../session.json')).rejects.toThrow('not one of the project');
  await expect(projectFileToShow(dir, '.oms/session.json')).rejects.toThrow('not one of the project');
});

it('opens a file in its own program, and says why when none opens it, naming Blender for a .blend', async () => {
  await mkdir(join(dir, 'blender'));
  await writeFile(join(dir, 'blender', 'scene.blend'), 'BLENDER');
  const opened: string[] = [];
  await openProjectFile(dir, 'blender/scene.blend', async (full) => (opened.push(full), ''));
  expect(opened).toEqual([join(dir, 'blender', 'scene.blend')]);
  const none = async () => 'No application is associated with the specified file for this operation.';
  await expect(openProjectFile(dir, 'blender/scene.blend', none)).rejects.toThrow(
    'Blender did not open scene.blend: No application is associated with the specified file for this operation. Install Blender, or make it the program that opens .blend files.',
  );
  await expect(openProjectFile(dir, 'media/logo.png', none)).rejects.toThrow('No program opened logo.png: No application is associated');
  // nothing outside the project reaches the system's opener
  await expect(openProjectFile(dir, '../scene.blend', none)).rejects.toThrow('outside the project');
  expect(opened).toHaveLength(1);
});

it('never hands Windows a file it would run instead of opening, on every platform the test runs on', async () => {
  await mkdir(join(dir, 'blender'));
  for (const name of ['build.py', 'run.js', 'go.cmd', 'go.bat', 'x.vbs', 'x.ps1', 'x.hta', 'x.exe', 'x.lnk', 'x.custom', 'scene.blend'])
    await writeFile(join(dir, 'blender', name), '');
  const opened: string[] = [];
  const open = async (full: string) => (opened.push(full), '');
  for (const name of ['build.py', 'run.js', 'go.cmd', 'go.bat', 'x.vbs', 'x.ps1', 'x.hta', 'x.exe', 'x.lnk'])
    await expect(openProjectFile(dir, `blender/${name}`, open, 'win32', undefined)).rejects.toThrow(`Windows would run ${name} instead of opening it`);
  // the machine's own PATHEXT adds to the list, and its case does not matter
  await expect(openProjectFile(dir, 'blender/x.custom', open, 'win32', '.COM;.EXE;.CUSTOM')).rejects.toThrow('Windows would run x.custom');
  expect(opened).toEqual([]);
  // a scene, media and code Windows does not run still open; elsewhere a script opens as before
  await openProjectFile(dir, 'blender/scene.blend', open, 'win32', '.COM;.EXE');
  await openProjectFile(dir, 'media/logo.png', open, 'win32', undefined);
  await openProjectFile(dir, 'film.tsx', open, 'win32', undefined);
  await openProjectFile(dir, 'blender/build.py', open, 'darwin', undefined);
  await openProjectFile(dir, 'blender/run.js', open, 'linux', undefined);
  expect(opened.map((f) => f.slice(dir.length + 1).replaceAll('\\', '/'))).toEqual(['blender/scene.blend', 'media/logo.png', 'film.tsx', 'blender/build.py', 'blender/run.js']);
  expect(runsWhenOpened('C:\\p\\scene.mp4', 'win32', undefined)).toBe(false);
  expect(runsWhenOpened('C:\\p\\README', 'win32', undefined)).toBe(false);
});

it('lists a render job’s folder as managed, and the verify scratch not at all; the published clip is the person’s', async () => {
  const job = join(dir, '.oms', 'jobs', '0a1b2c3d');
  await mkdir(join(job, 'frames'), { recursive: true });
  await mkdir(join(dir, '.oms', 'verify'));
  for (const [file, text] of [['job.json', '{}'], ['log.txt', 'frame 1'], ['frames/000001.png', 'png'], ['out.mp4', 'mp4']] as const)
    await writeFile(join(job, ...file.split('/')), text);
  await writeFile(join(dir, '.oms', 'verify', 'smoke.mp4'), 'mp4');
  await writeFile(join(dir, 'media', 'orbit.mp4'), 'mp4');
  const listed = await projectFiles(dir);
  const paths = listed.map((f) => f.path);
  expect(paths.filter((p) => p.startsWith('.oms/'))).toEqual(['.oms/jobs/0a1b2c3d/frames/000001.png', '.oms/jobs/0a1b2c3d/job.json', '.oms/jobs/0a1b2c3d/log.txt', '.oms/jobs/0a1b2c3d/out.mp4']);
  expect(paths.every((p) => !p.startsWith('.oms/') || isManaged(p))).toBe(true);
  expect(listed.find((f) => f.path.endsWith('job.json'))?.text).toBe(true);
  expect(isManaged('media/orbit.mp4')).toBe(false);
  expect(fileKind('media/orbit.mp4')).toBe('clip');
  expect(await projectFileToShow(dir, '.oms/jobs/0a1b2c3d/out.mp4')).toBe(join(job, 'out.mp4'));
  await expect(projectFileToShow(dir, '.oms/verify/smoke.mp4')).rejects.toThrow('not one of the project');
  const opened: string[] = [];
  await openProjectFile(dir, 'media/orbit.mp4', async (full) => (opened.push(full), ''), 'win32', undefined);
  expect(opened).toEqual([join(dir, 'media', 'orbit.mp4')]);
});

/** A GLB of a JSON chunk alone (glTF 2.0's binary container), naming `generator` in its asset. */
function glb(generator?: string): Buffer {
  const text = Buffer.from(JSON.stringify({ asset: { version: '2.0', ...(generator ? { generator } : {}) } }));
  const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + json.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([head, json]);
}

it('links a GLB Blender exported to the .blend of its name in blender/, outdated once the scene is newer; else its source is unknown', async () => {
  await mkdir(join(dir, 'blender'));
  await writeFile(join(dir, 'blender', 'scene.blend'), 'BLENDER');
  await writeFile(join(dir, 'blender', 'robot.blend'), 'BLENDER');
  await writeFile(join(dir, 'parts', 'scene.glb'), glb('Khronos glTF Blender I/O v4.2.70'));
  // the same name, written by another exporter: not Blender's, so not taken for the scene's
  await writeFile(join(dir, 'parts', 'robot.glb'), glb('THREE.GLTFExporter r187'));
  // Blender's, with no scene of its name
  await writeFile(join(dir, 'media', 'orbit.glb'), glb('Khronos glTF Blender I/O v4.2.70'));
  // not a GLB at all
  await writeFile(join(dir, 'blender', 'broken.blend'), 'BLENDER');
  await writeFile(join(dir, 'parts', 'broken.glb'), 'not a model');
  const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds));
  await utimes(join(dir, 'blender', 'scene.blend'), at(0), at(0));
  await utimes(join(dir, 'parts', 'scene.glb'), at(10), at(10));
  const model = async (path: string) => (await projectFiles(dir)).find((f) => f.path === path)?.model;

  expect(await model('parts/scene.glb')).toEqual({ modified: at(10).getTime(), source: 'blender/scene.blend', outdated: false });
  // the scene saved after the export: the GLB no longer shows it
  await utimes(join(dir, 'blender', 'scene.blend'), at(20), at(20));
  expect(await model('parts/scene.glb')).toEqual({ modified: at(10).getTime(), source: 'blender/scene.blend', outdated: true });
  // exported again
  await utimes(join(dir, 'parts', 'scene.glb'), at(30), at(30));
  expect((await model('parts/scene.glb'))?.outdated).toBe(false);

  for (const unknown of ['parts/robot.glb', 'media/orbit.glb', 'parts/broken.glb']) expect(await model(unknown)).toMatchObject({ source: null, outdated: false });
  // only a GLB carries it
  expect((await projectFiles(dir)).filter((f) => f.model).map((f) => f.path)).toEqual(['media/orbit.glb', 'parts/broken.glb', 'parts/robot.glb', 'parts/scene.glb']);
});
