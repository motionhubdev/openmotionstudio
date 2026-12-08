import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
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
