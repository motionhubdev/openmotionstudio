import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The home folder the module sees: by default one the temporary folders are not in (on many machines the real one
// holds them, and a project there is shown with ~), and the test's own folder where ~ is what is tested.
const home = vi.hoisted(() => ({ dir: '' }));
vi.mock('node:os', async (original) => ({ ...(await original<typeof import('node:os')>()), homedir: () => home.dir }));
import {
  COVER,
  STATE_DIR,
  createProject,
  createInWorkspace,
  duplicateProject,
  folderName,
  renameProject,
  saveProvisionalTitle,
  titled,
  forgetProject,
  ignore,
  inLibrary,
  openProject,
  projectAt,
  projectLibrary,
  rememberProject,
  checkTitle,
  fileNameOf,
  proposedTitles,
  readTitle,
  titleIn,
  withTitle,
} from '../project';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-project-'));
  home.dir = resolve('/oms-no-such-home');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('openProject', () => {
  it('shows a folder under the home folder with ~, and others as they are', async () => {
    home.dir = root;
    const inside = join(root, 'films', 'one');
    await mkdir(inside, { recursive: true });
    expect((await openProject(inside)).display).toBe(join('~', 'films', 'one'));
    expect((await openProject(root)).display).toBe('~');
    home.dir = join(root, 'films', 'on');
    expect((await openProject(inside)).display).toBe(inside);
  });

  it('opens a folder without writing to it', async () => {
    await writeFile(join(root, 'index.html'), '');
    const project = await openProject(root);
    expect(project.path).toBe(root);
    await expect(stat(join(root, '.oms'))).rejects.toThrow();
    await expect(stat(join(root, '.gitignore'))).rejects.toThrow();
  });

  it('refuses a path that is not a folder', async () => {
    await writeFile(join(root, 'file.txt'), '');
    await expect(openProject(join(root, 'file.txt'))).rejects.toThrow('Not a folder');
    await expect(openProject(join(root, 'missing'))).rejects.toThrow('Not a folder');
  });
});

describe('createProject', () => {
  it('makes a new folder a project, with its state ignored by git', async () => {
    const dir = join(root, 'new', 'film');
    const project = await createProject(dir);
    expect(project).toEqual({ name: 'film', path: dir, display: dir, film: false });
    expect((await stat(join(dir, '.oms'))).isDirectory()).toBe(true);
    expect(await readFile(join(dir, '.gitignore'), 'utf8')).toBe('.oms/\n');
  });

  it('knows a folder holds a film by its film.tsx', async () => {
    const dir = join(root, 'with-film');
    await createProject(dir);
    expect(projectAt(dir).film).toBe(false);
    await writeFile(join(dir, 'film.tsx'), 'export default function Film() { return null; }');
    expect(projectAt(dir).film).toBe(true);
  });

  it('accepts an empty folder, ignoring what an OS leaves in one', async () => {
    await writeFile(join(root, '.DS_Store'), '');
    await expect(createProject(root)).resolves.toMatchObject({ path: root });
  });

  it('refuses a folder that holds anything else, and writes nothing to it', async () => {
    await writeFile(join(root, 'notes.md'), '');
    await expect(createProject(root)).rejects.toThrow('not empty');
    await expect(stat(join(root, '.oms'))).rejects.toThrow();
  });
});

describe('createInWorkspace', () => {
  it('creates a workspace and an initialized project without reusing an existing folder or file', async () => {
    const workspace = join(root, 'Workspace');
    const first = await createInWorkspace(workspace, 'A film');
    await writeFile(join(first.path, 'film.tsx'), 'keep my film');
    await writeFile(join(workspace, 'A film 2'), 'keep my file');
    const next = await createInWorkspace(workspace, 'A film');
    expect(next.path).toBe(join(workspace, 'A film 3'));
    expect((await stat(join(next.path, '.oms'))).isDirectory()).toBe(true);
    expect(await readFile(join(first.path, 'film.tsx'), 'utf8')).toBe('keep my film');
    expect(await readFile(join(workspace, 'A film 2'), 'utf8')).toBe('keep my file');
  });

  it('numbers new blank and prompted films together by local day, even across simultaneous windows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 0, 7, 23, 59));
      const made = await Promise.all([createInWorkspace(root), createInWorkspace(root, { brief: 'New idea' }), createInWorkspace(root)]);
      expect(made.map(p => p.name).sort()).toEqual(['OMS-20260107-01', 'OMS-20260107-02', 'OMS-20260107-03']);
      expect(made[0]!.provisionalTitle).toBe('');
      expect(made[1]!.provisionalTitle).toBe('New idea');
      await writeFile(join(root, 'OMS-20260107-99'), 'keep');
      expect((await createInWorkspace(root)).name).toBe('OMS-20260107-100');
      expect((await createInWorkspace(root, { playbook: 'A/B: 动画' })).name).toBe('A-B-动画-20260107-01');
      expect((await createInWorkspace(root, { playbook: 'A  B--动画' })).name).toBe('A-B-动画-20260107-02');
      vi.setSystemTime(new Date(2026, 0, 8, 0, 1));
      expect((await createInWorkspace(root)).name).toBe('OMS-20260108-01');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reserves different folders for simultaneous creations', async () => {
    const projects = await Promise.all(Array.from({ length: 4 }, () => createInWorkspace(root, 'A film')));
    expect(new Set(projects.map((p) => p.path)).size).toBe(4);
    expect(projects.map((p) => p.name).sort()).toEqual(['A film', 'A film 2', 'A film 3', 'A film 4']);
  });

  it('rejects names that escape the workspace and a workspace that is a file', async () => {
    for (const name of ['', '.', '..', '../outside', 'a/b', 'a\\b']) {
      await expect(createInWorkspace(root, name)).rejects.toThrow('single folder name');
    }
    const file = join(root, 'file');
    await writeFile(file, 'keep');
    await expect(createInWorkspace(file)).rejects.toThrow();
    expect(await readFile(file, 'utf8')).toBe('keep');
  });
});

describe('working titles', () => {
  it('keeps a short topic without a URL, slash command or prompt boilerplate', async () => {
    const from = async (brief: string) => (await createInWorkspace(root, { brief })).provisionalTitle;
    expect(await from('/video-breakdown https://x.com/clip?token=secret\n请帮我做一段东北虎音乐短片。')).toBe('东北虎音乐短片');
    expect(await from('/video-breakdown https://x.com/EianLu/status/123?token=secret')).toBe('EianLu');
    expect(await from('https://x.com/EianLu/status/123\n用浏览器打开，下载这个视频')).toBe('EianLu');
    expect(await from('https://user:pw@www.example.org/private?token=secret')).toBe('example.org');
    expect(await from('http://localhost:1234/private?token=secret')).toBe('');
    expect(await from('Please create a product teaser')).toBe('product teaser');
    expect(await from('A thirty second explainer on how solar panels turn light into power')).toBe('A thirty second explainer on how solar');
  });

  it('bounds and sanitizes only the playbook prefix, with OMS for an empty slug', async () => {
    const playbook = '../\\ /: *? | ---' + '字'.repeat(50);
    const project = await createInWorkspace(root, { playbook });
    expect(project.name).toMatch(/^字{40}-\d{8}-01$/);
    expect(project.provisionalTitle).toBe(playbook);
    expect((await createInWorkspace(root, { playbook: '../?' })).name).toMatch(/^OMS-\d{8}-01$/);
  });

  it('restores the working title in Home and the editor only until film.md takes precedence', async () => {
    const library = join(root, 'library.json');
    const project = await createInWorkspace(root);
    await rememberProject(library, project);
    expect(await titled(projectAt(project.path))).toMatchObject({ provisionalTitle: '' });
    await saveProvisionalTitle(project.path, 'Tiger');
    expect(await titled(project)).toMatchObject({ provisionalTitle: 'Tiger' });
    expect((await projectLibrary(library))[0]).toMatchObject({ provisionalTitle: 'Tiger' });
    expect(fileNameOf(await titled(project))).toBe(project.name);
    await writeFile(join(project.path, 'film.md'), '# Tiger Groove');
    expect(await titled(project)).not.toHaveProperty('provisionalTitle');
    const [recent] = await projectLibrary(library);
    expect(recent).toMatchObject({ title: 'Tiger Groove' });
    expect(recent).not.toHaveProperty('provisionalTitle');
    expect(await titled(await createInWorkspace(root, 'Existing'))).not.toHaveProperty('provisionalTitle');
  });
});

describe("a film's title in film.md", () => {
  it('is the first line that is not blank, when it is a # heading', () => {
    expect(titleIn('# Morning light\n- For: a café\n')).toBe('Morning light');
    expect(titleIn('\uFEFF\r\n\n#   晨光里的第一杯  #\r\n')).toBe('晨光里的第一杯');
    expect(titleIn('- For: a café\n# Later heading\n')).toBeUndefined();
    expect(titleIn('## A section\n')).toBeUndefined();
    expect(titleIn('#\n')).toBeUndefined();
    expect(titleIn('')).toBeUndefined();
    expect([...titleIn(`# ${'长'.repeat(100)}`)!]).toHaveLength(80);
  });

  it('is written in place of that line, or on top, keeping the rest of the file byte for byte', () => {
    expect(withTitle('# Old\r\n- For: a café\r\n', 'New')).toBe('# New\r\n- For: a café\r\n');
    expect(withTitle('- For: a café\n', 'New')).toBe('# New\n\n- For: a café\n');
    expect(withTitle('', 'New')).toBe('# New\n');
    expect(withTitle('\uFEFF# Old\n', '新')).toBe('\uFEFF# 新\n');
    expect(titleIn(withTitle('notes\n', 'Morning light'))).toBe('Morning light');
  });

  it('is taken out with the blank line after it, and an untitled file is left as it is', () => {
    expect(withTitle('# Old\n\n- For: a café\n', undefined)).toBe('- For: a café\n');
    expect(withTitle('# Old\n', undefined)).toBe('');
    expect(withTitle('- For: a café\n', undefined)).toBe('- For: a café\n');
  });

  it('is one line of at most 80 characters, and an empty one is none', () => {
    expect(checkTitle('  Morning light ')).toBe('Morning light');
    expect(checkTitle('   ')).toBeUndefined();
    expect(() => checkTitle('one\ntwo')).toThrow('one line');
    expect(() => checkTitle('x'.repeat(81))).toThrow('at most 80');
    expect(checkTitle('长'.repeat(80))).toBe('长'.repeat(80));
    expect(() => checkTitle(3)).toThrow();
  });

  it("an agent proposes as one to three titles, checked as the person's, without repeats or the title the film has", () => {
    expect(proposedTitles([' Morning light ', 'Morning light', 'The first cup'], undefined)).toEqual(['Morning light', 'The first cup']);
    expect(proposedTitles(['Old', 'New'], 'Old')).toEqual(['New']);
    expect(() => proposedTitles(['Old'], 'Old')).toThrow('titled "Old" already');
    expect(() => proposedTitles('Morning light', undefined)).toThrow('one to three');
    expect(() => proposedTitles([], undefined)).toThrow('one to three');
    expect(() => proposedTitles(['a', 'b', 'c', 'd'], undefined)).toThrow('one to three');
    expect(() => proposedTitles([''], undefined)).toThrow('empty');
    expect(() => proposedTitles(['one\ntwo'], undefined)).toThrow('one line');
  });

  it('is read from the project, and a film.md that is missing or not a file gives none', async () => {
    expect(await readTitle(root)).toBeUndefined();
    await writeFile(join(root, 'film.md'), '# Morning light\n');
    expect(await readTitle(root)).toBe('Morning light');
    const other = join(root, 'other');
    await mkdir(join(other, 'film.md'), { recursive: true });
    expect(await readTitle(other)).toBeUndefined();
  });

  it('names what is made of the project, as a file name can hold it, else by its folder', () => {
    const project = { name: 'film-abc123', path: root, display: root, film: true };
    expect(fileNameOf({ ...project, title: 'Launch: v2.4 / "beta"...' })).toBe('Launch v2.4 beta');
    expect(fileNameOf({ ...project, title: 'con' })).toBe('film-abc123');
    expect(fileNameOf(project)).toBe('film-abc123');
  });
});

describe('folderName', () => {
  it('keeps a name every system can hold, trimmed', () => {
    expect(folderName('  Launch teaser  ')).toBe('Launch teaser');
    expect(folderName('产品介绍 · 第二版')).toBe('产品介绍 · 第二版');
  });
  it('refuses a separator, a character Windows refuses, a device name or a trailing dot', () => {
    for (const name of ['', '  ', '.', '..', 'a/b', 'a\\b', 'a:b', 'what?', 'CON', 'nul', 'name.', 42])
      expect(() => folderName(name), String(name)).toThrow('single folder name');
  });
});

describe('renameProject', () => {
  it('renames the folder in place and keeps every file', async () => {
    const project = await createInWorkspace(root, 'Film');
    await writeFile(join(project.path, 'film.tsx'), 'the film');
    const renamed = await renameProject(project.path, 'Launch teaser');
    expect(renamed.path).toBe(join(root, 'Launch teaser'));
    expect(await readFile(join(renamed.path, 'film.tsx'), 'utf8')).toBe('the film');
    await expect(stat(project.path)).rejects.toThrow();
  });
  it('refuses a name another folder beside it has, and changes nothing', async () => {
    const one = await createInWorkspace(root, 'One');
    await createInWorkspace(root, 'Two');
    await expect(renameProject(one.path, 'Two')).rejects.toThrow('already a folder named Two');
    expect((await stat(one.path)).isDirectory()).toBe(true);
  });
  it('takes the same name as nothing to do', async () => {
    const one = await createInWorkspace(root, 'One');
    expect((await renameProject(one.path, ' One ')).path).toBe(one.path);
  });
});

describe('duplicateProject', () => {
  it('copies every file beside it as a new project, none of the Studio state', async () => {
    const project = await createInWorkspace(root, 'Film');
    await writeFile(join(project.path, 'film.tsx'), 'the film');
    await mkdir(join(project.path, 'media'));
    await writeFile(join(project.path, 'media', 'a.png'), 'png');
    await writeFile(join(project.path, '.oms', 'agent.json'), '{"thread":"mine"}');
    await writeFile(join(project.path, '.gitignore'), 'node_modules/\n');
    const copy = await duplicateProject(project.path);
    expect(copy.name).toBe('Film copy');
    expect(await readFile(join(copy.path, 'film.tsx'), 'utf8')).toBe('the film');
    expect(await readFile(join(copy.path, 'media', 'a.png'), 'utf8')).toBe('png');
    await expect(stat(join(copy.path, '.oms', 'agent.json'))).rejects.toThrow();
    expect(await readFile(join(copy.path, '.gitignore'), 'utf8')).toContain('.oms/');
    expect((await duplicateProject(project.path)).name).toBe('Film copy 2');
    expect(await readFile(join(project.path, '.oms', 'agent.json'), 'utf8')).toContain('mine');
  });
});

describe('ignore', () => {
  it('appends to an existing .gitignore on a line of its own', async () => {
    await writeFile(join(root, '.gitignore'), 'node_modules');
    await ignore(root, ['.oms/']);
    expect(await readFile(join(root, '.gitignore'), 'utf8')).toBe('node_modules\n.oms/\n');
  });

  it('adds only the entries a .gitignore lacks', async () => {
    await writeFile(join(root, '.gitignore'), '/node_modules\n');
    await ignore(root, ['node_modules/', 'out/']);
    expect(await readFile(join(root, '.gitignore'), 'utf8')).toBe('/node_modules\nout/\n');
  });

  it('leaves a .gitignore that already ignores the state directory', async () => {
    for (const line of ['.oms', '/.oms/']) {
      await writeFile(join(root, '.gitignore'), `dist\r\n${line}\r\n`);
      await ignore(root, ['.oms/']);
      expect(await readFile(join(root, '.gitignore'), 'utf8')).toBe(`dist\r\n${line}\r\n`);
    }
  });
});

describe('the project library', () => {
  const file = () => join(root, 'projects.json');

  async function folder(name: string) {
    const path = join(root, name);
    await mkdir(path);
    return { name, path, display: path, film: false };
  }

  it('keeps projects opened by several windows at the same time', async () => {
    const projects = await Promise.all(['one', 'two', 'three'].map(folder));
    await Promise.all(projects.map((project) => rememberProject(file(), project)));
    expect((await projectLibrary(file())).map((p) => p.name).sort()).toEqual(['one', 'three', 'two']);
  });

  it('says which playbook each project was made from', async () => {
    const made = await folder('made');
    const plain = await folder('plain');
    await mkdir(join(made.path, '.oms'));
    await writeFile(join(made.path, '.oms', 'playbook.json'), JSON.stringify({ from: 'builtin', id: 'kinetic', version: 1, folder: 'kinetic' }));
    await rememberProject(file(), made);
    await rememberProject(file(), plain);
    const listed = await projectLibrary(file());
    expect(listed.find((p) => p.name === 'made')?.origin).toEqual({ from: 'builtin', id: 'kinetic', version: 1, folder: 'kinetic' });
    expect(listed.find((p) => p.name === 'plain')).not.toHaveProperty('origin');
  });

  it("shows each film by its title, film.md's first heading, and one without by its folder alone", async () => {
    const titled = await folder('titled');
    const plain = await folder('plain');
    await writeFile(join(titled.path, 'film.md'), '# Morning light\n- For: a café\n');
    await rememberProject(file(), titled);
    await rememberProject(file(), plain);
    const listed = await projectLibrary(file());
    expect(listed.find((p) => p.name === 'titled')?.title).toBe('Morning light');
    expect(listed.find((p) => p.name === 'plain')).not.toHaveProperty('title');
  });

  it('is empty when nothing was stored or the file is corrupt', async () => {
    expect(await projectLibrary(file())).toEqual([]);
    await writeFile(file(), '{not json');
    expect(await projectLibrary(file())).toEqual([]);
  });

  it('keeps every project, the most recently opened first, once each', async () => {
    const projects = [];
    for (let i = 0; i < 12; i++) projects.push(await folder(`p${i}`));
    for (const project of projects) await rememberProject(file(), project);
    await rememberProject(file(), projects[5]!);
    const library = await projectLibrary(file());
    expect(library).toHaveLength(12);
    expect(library[0]).toMatchObject({ ...projects[5], missing: false });
    expect(library[1]?.path).toBe(projects[11]!.path);
    expect(library[0]!.lastOpened).toBeGreaterThanOrEqual(library[1]!.lastOpened);
  });

  it('keeps a folder that is gone, marked missing, so it can be located again', async () => {
    const gone = await folder('gone');
    await rememberProject(file(), gone);
    await rm(gone.path, { recursive: true });
    expect(await projectLibrary(file())).toMatchObject([{ path: gone.path, missing: true, film: false }]);
    expect(await inLibrary(file(), gone.path)).toBe(true);
  });

  it('answers only for paths in it, and forgetting one never touches its folder', async () => {
    const kept = await folder('kept');
    await rememberProject(file(), kept);
    expect(await inLibrary(file(), kept.path)).toBe(true);
    expect(await inLibrary(file(), join(root, 'elsewhere'))).toBe(false);
    await forgetProject(file(), kept.path);
    expect(await inLibrary(file(), kept.path)).toBe(false);
    expect((await stat(kept.path)).isDirectory()).toBe(true);
  });

  it('reads a cover from the project, never from the library file', async () => {
    const project = await createInWorkspace(root, 'Film');
    await rememberProject(file(), project);
    expect((await projectLibrary(file()))[0]?.cover).toBeUndefined();
    await writeFile(join(project.path, STATE_DIR, COVER), Buffer.from('AAAA', 'base64'));
    expect((await projectLibrary(file()))[0]?.cover).toBe('data:image/jpeg;base64,AAAA');
    expect(await readFile(file(), 'utf8')).not.toContain('base64');
  });
});
