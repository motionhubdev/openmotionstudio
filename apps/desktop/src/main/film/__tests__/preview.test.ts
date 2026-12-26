import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { filmMayNavigate, servePreview } from '../preview';
import { SEEK_FORMAT, byteRange, filmFile, filmPolicy, MODEL_PAGE, safePreviewFile, within } from '../serve';

vi.mock('electron', () => ({ app: { getAppPath: () => tmpdir() }, protocol: {} }));

it('keeps historical overlays, the example and the current preview on independent origins', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oms-history-host-'));
  try {
    await writeFile(join(root, 'title.txt'), 'live');
    await writeFile(join(root, 'clip.mov'), '0123456789');
    const handle = vi.fn();
    const shown = { dir: root, output: root, key: 2, assets: new Map([['/build/asset-0.mov', '/project/clip.mov']]) };
    const files = new Map<string, Buffer | null>([['title.txt', Buffer.from('old')], ['absent.txt', null]]);
    await writeFile(join(root, 'absent.txt'), 'not in this version');
    servePreview({ protocol: { handle } } as never, () => root, () => shown, () => ({ ...shown, files }));
    const get = (path: string): Promise<Response> => handle.mock.calls[0]![1](new Request('oms-preview://' + path, { headers: { range: 'bytes=3-5' } }));
    const old = await get('history-2/project/title.txt');
    expect(await old.text()).toBe('old');
    expect(old.headers.get('content-security-policy')).toBe(filmPolicy('oms-preview://history-2'));
    expect((await get('history-2/project/absent.txt')).status).toBe(404);
    expect(await (await get('history-2/project/clip.mov')).text()).toBe('345');
    expect(await (await get('history-2/build/asset-0.mov')).text()).toBe('345');
    expect((await get('history-1/project/title.txt')).status).toBe(404);
    expect(await (await get('film/project/title.txt')).text()).toBe('live');
    expect(await (await get('example-2/project/title.txt')).text()).toBe('live');
    for (const host of ['example-2', 'history-1', 'film', 'catalogue']) {
      expect(filmMayNavigate(`oms-preview://${host}/`, 'oms-preview://history-2/')).toBe(false);
    }
    expect(filmMayNavigate('https://example.com', 'about:blank', 'oms-preview://history-2/')).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

describe('within', () => {
  const root = join('/projects', 'film', '.oms', 'build');

  it('maps a URL path to a file under the root', () => {
    expect(within(root, 'film.js')).toBe(join(root, 'film.js'));
    expect(within(root, 'img/logo%20big.png')).toBe(join(root, 'img', 'logo big.png'));
  });

  it('refuses a path that would leave the root, however it is spelled', () => {
    for (const path of ['../film.tsx', '%2e%2e/film.tsx', 'a/../../x', '..%2F..%2Fsecret', '..\\x', '']) {
      expect(within(root, path)).toBeNull();
    }
  });
});

it('keeps checkpoint state and external symlinks out of film code', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oms-preview-'));
  try {
    const project = join(root, 'project');
    await mkdir(join(project, '.oms'), { recursive: true });
    await writeFile(join(project, '.oms', 'history.json'), 'private');
    await writeFile(join(root, 'outside.txt'), 'outside');
    await symlink(join(root, 'outside.txt'), join(project, 'outside'));
    await symlink(join(project, '.oms', 'history.json'), join(project, 'inside'));
    expect(await safePreviewFile(project, '.oms/history.json', true)).toBeNull();
    expect(await safePreviewFile(project, 'inside', true)).toBeNull();
    expect(await safePreviewFile(project, 'outside', true)).toBeNull();
    await writeFile(join(project, 'logo.svg'), 'image');
    await mkdir(join(project, '.GIT'));
    await writeFile(join(project, '.GIT', 'config'), 'private');
    expect(await safePreviewFile(project, '.GIT/config', true)).toBeNull();
    // the file as resolved: on macOS the temporary directory is itself behind a symlink (/var → /private/var)
    expect(await safePreviewFile(project, 'logo.svg', true)).toBe(await realpath(join(project, 'logo.svg')));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('serves a model the film imports as glTF binary, which three.js may fetch from the film\'s own host', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oms-preview-'));
  try {
    const build = join(root, '.oms', 'build');
    await mkdir(build, { recursive: true });
    await writeFile(join(build, 'ship-AB12.glb'), 'glTF');
    expect(await filmFile(root, build, join(root, 'studio'), '/build/ship-AB12.glb')).toEqual({ body: Buffer.from('glTF'), type: 'model/gltf-binary' });
    expect(filmPolicy('oms-preview://film')).toContain('connect-src oms-preview://film');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps a film on its own host, where nothing reaches the network', () => {
  const film = 'oms-preview://film/';
  const example = 'oms-preview://example-1/';
  expect(filmMayNavigate(example, 'about:blank', 'file:///app/index.html')).toBe(true);
  expect(filmMayNavigate(`${example}?v=1`, example)).toBe(true);
  expect(filmMayNavigate(film, example)).toBe(false);
  expect(filmMayNavigate(example, film)).toBe(false);
  expect(filmMayNavigate('oms-preview://example-2/', example)).toBe(false);
  expect(filmMayNavigate(film, 'about:blank', example)).toBe(false);
  expect(filmMayNavigate('https://example.com/', example)).toBe(false);
  expect(filmPolicy('oms-preview://example-1')).not.toContain('oms-preview://film');
  // the catalogue host is fetched from motionhub.dev by the main process: a film there could send what it read in the URL
  expect(filmMayNavigate('oms-preview://catalogue/play/secret.js', film)).toBe(false);
  // the reference host serves the Studio's Reference view; a film's page may never load or fetch from it
  expect(filmPolicy('oms-preview://film')).not.toContain('reference');
  expect(filmMayNavigate('oms-preview://reference/3f9a1c0be2d47a65', film)).toBe(false);
  expect(filmMayNavigate('oms-preview://catalogue/play/secret.js', 'about:blank', `${film}?render=1`)).toBe(false);
  expect(filmMayNavigate('https://example.com/', film)).toBe(false);
  expect(filmMayNavigate(`${film}?render=1&v=2`, film)).toBe(true);
  // the Studio itself opens a film, and a catalogue frame's own pages
  expect(filmMayNavigate(film, 'about:blank', 'file:///app/index.html')).toBe(true);
  expect(filmMayNavigate('oms-preview://catalogue/play/x/', undefined, 'file:///app/index.html')).toBe(true);
});

it('serves the model viewer and its script, and the project\'s GLB under the film\'s own policy, and nothing new beyond them', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oms-preview-'));
  try {
    const studio = join(root, 'studio');
    await mkdir(studio);
    await writeFile(join(studio, 'model.js'), 'viewer');
    await mkdir(join(root, 'parts'));
    await writeFile(join(root, 'parts', 'robot.glb'), 'glTF');
    await mkdir(join(root, '.oms'));
    await writeFile(join(root, '.oms', 'session.json'), 'private');
    const serve = (path: string) => filmFile(root, join(root, '.oms', 'build'), studio, path);
    expect(await serve('/model')).toEqual({ body: MODEL_PAGE, type: 'text/html' });
    // the page loads only the Studio's own script, by a path relative to the film's host
    expect(MODEL_PAGE.match(/src="[^"]*"/g)).toEqual(['src="studio/model.js"']);
    expect(await serve('/studio/model.js')).toEqual({ body: Buffer.from('viewer'), type: 'text/javascript' });
    expect(await serve('/project/parts/robot.glb')).toEqual({ body: Buffer.from('glTF'), type: 'model/gltf-binary' });
    // the viewer is one page, not a folder, and the project's state stays out of it as out of the film
    for (const path of ['/model/', '/model/parts/robot.glb', '/model.js', '/project/.oms/session.json']) expect(await serve(path)).toBeNull();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

describe('byteRange', () => {
  it('reads one range of a body, its end clipped, and none it cannot answer', () => {
    expect(byteRange('bytes=0-99', 1000)).toEqual([0, 99]);
    expect(byteRange('bytes=900-', 1000)).toEqual([900, 999]);
    expect(byteRange('bytes=900-5000', 1000)).toEqual([900, 999]);
    expect(byteRange(undefined, 1000)).toBeNull();
    expect(byteRange('bytes=1000-', 1000)).toBeNull();
    expect(byteRange('bytes=0-9,20-29', 1000)).toBeNull();
    expect(byteRange('bytes=-100', 1000)).toBeNull();
  });
});

it("draws an export's clip from its copy to seek in, and the rest from the build", async () => {
  const root = await mkdtemp(join(tmpdir(), 'oms-preview-'));
  try {
    const build = join(root, '.oms', 'build');
    await mkdir(join(build, 'seek'), { recursive: true });
    await writeFile(join(build, 'clip-AB12.mp4'), 'recorded');
    await writeFile(join(build, 'seek', SEEK_FORMAT + 'clip-AB12.mp4'), 'seekable');
    await writeFile(join(build, 'other-CD34.mp4'), 'no copy');
    const serve = (name: string, seek: boolean) =>
      filmFile(root, build, join(root, 'studio'), `/build/${name}`, seek ? { seeks: join(build, 'seek') } : {}).then((found) => found?.body.toString());
    expect(await serve('clip-AB12.mp4', true)).toBe('seekable');
    expect(await serve('other-CD34.mp4', true)).toBe('no copy');
    await writeFile(join(build, 'seek', 'other-CD34.mp4'), 'old timing');
    expect(await serve('other-CD34.mp4', true)).toBe('no copy');
    // The preview plays the clip as it was recorded.
    expect(await serve('clip-AB12.mp4', false)).toBe('recorded');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('reads only the part of a clip a request asks for', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oms-preview-'));
  try {
    const build = join(root, '.oms', 'build');
    await mkdir(build, { recursive: true });
    await writeFile(join(build, 'clip-AB12.mp4'), '0123456789');
    const serve = (range?: string) => filmFile(root, build, join(root, 'studio'), '/build/clip-AB12.mp4', { range });
    expect(await serve('bytes=2-5')).toEqual({ body: Buffer.from('2345'), type: 'video/mp4', part: { first: 2, last: 5, size: 10 } });
    expect((await serve('bytes=7-'))?.part).toEqual({ first: 7, last: 9, size: 10 });
    // A range it cannot answer, and no range, are answered whole.
    expect(await serve('bytes=20-')).toEqual({ body: Buffer.from('0123456789'), type: 'video/mp4' });
    expect(await serve()).toEqual({ body: Buffer.from('0123456789'), type: 'video/mp4' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});


it('streams only the requested bytes of a project clip under the film origin', async () => {
  const root = await mkdtemp(join(tmpdir(), 'oms-clip-preview-'));
  try {
    await mkdir(join(root, 'media'));
    await writeFile(join(root, 'media', 'my film.MOV'), '0123456789');
    const handle = vi.fn();
    servePreview({ protocol: { handle } } as never, () => root, () => null);
    const request = (path: string, range: string): Promise<Response> => handle.mock.calls[0]![1](new Request('oms-preview://' + path, { headers: { range } }));
    const part = await request('film/project/media/my%20film.MOV', 'bytes=2-5');
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(part.headers.get('content-type')).toBe('video/mp4');
    expect(await part.text()).toBe('2345');
    expect((await request('film/project/media/my%20film.MOV', 'bytes=30-')).status).toBe(416);
    expect((await request('example-1/project/media/my%20film.MOV', 'bytes=1-')).status).toBe(404);
    await mkdir(join(root, '.oms'));
    await writeFile(join(root, '.oms', 'hidden.mp4'), 'hidden');
    expect((await request('film/project/.oms/hidden.mp4', 'bytes=1-')).status).toBe(404);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
