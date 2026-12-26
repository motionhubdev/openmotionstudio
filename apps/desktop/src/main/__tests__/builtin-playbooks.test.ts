import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, writeFile, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BUILTIN_IDS, builtinFolder, builtinPlaybooks, playbookInWorkspace, playbookSource } from '../playbooks';
import { watchFilm } from '../film/film';
vi.mock('electron', () => ({}));
let dir: string;
let library: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-builtin-'));
  library = join(dir, 'library');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A folder's files by path (with `/`), sorted. */
async function filesOf(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).split('\\').join('/'))
    .sort();
}

it('describes every built-in playbook in both languages, with its method', async () => {
  const playbooks = await builtinPlaybooks();
  expect(playbooks.map((t) => t.id)).toEqual([...BUILTIN_IDS]);
  for (const playbook of playbooks) {
    expect(playbook, playbook.id).toMatchObject({ place: 'builtin', folder: playbook.id, origin: { from: 'builtin', id: playbook.id, version: playbook.version } });
    for (const field of ['name', 'name_zh', 'summary', 'summary_zh'] as const) expect(playbook[field], `${playbook.id} ${field}`).toBeTruthy();
    expect(playbook.seconds).toBeGreaterThan(0);
    const playbookMd = await readFile(join(builtinFolder(playbook.id), 'PLAYBOOK.md'), 'utf8');
    for (const chapter of ['## Brief', '## Inputs', '## Structure', '## Craft', '## Checklist']) expect(playbookMd).toContain(`\n${chapter}\n`);
    expect(playbookMd).not.toContain('## Lessons');
  }
});

it('builds every built-in playbook as a normal film, at the 16:9 frame Home says it has', async () => {
  for (const id of BUILTIN_IDS) {
    const project = await playbookInWorkspace(dir, { from: 'builtin', id }, library);
    let built!: (ok: boolean) => void;
    const result = new Promise<boolean>((resolve) => {
      built = resolve;
    });
    const context = await watchFilm(project.path, (r) => built(r.ok));
    try {
      expect(await result, id).toBe(true);
    } finally {
      await context.dispose();
    }
    const source = await readFile(join(project.path, 'film.tsx'), 'utf8');
    expect(source, id).toContain('width: 1920, height: 1080');
  }
});

it('copies a built-in playbook into My playbooks once, and each click into a fresh project from that copy', async () => {
  const first = await playbookInWorkspace(dir, { from: 'builtin', id: 'kinetic' }, library);
  await writeFile(join(first.path, 'film.tsx'), 'mine');
  const second = await playbookInWorkspace(dir, { from: 'builtin', id: 'kinetic' }, library);
  expect(second.path).not.toBe(first.path);
  // Named for the playbook and the day, as a film of one of My playbooks is; the second of a day numbered.
  expect(first.name).toMatch(/^Kinetic-type-\d{8}-01$/);
  expect(second.name).toBe(`${first.name.slice(0, -2)}02`);
  expect(second.provisionalTitle).toBe('Kinetic type');
  expect(await readFile(join(first.path, 'film.tsx'), 'utf8')).toBe('mine');
  const files = join(builtinFolder('kinetic'), 'files');
  expect(await readFile(join(second.path, 'film.tsx'), 'utf8')).toBe(await readFile(join(files, 'film.tsx'), 'utf8'));
  const copied = (await filesOf(second.path)).filter((file) => !file.startsWith('.oms/') && file !== '.gitignore');
  expect(copied).toEqual(await filesOf(files));
  // The playbook's PLAYBOOK.md stays in My playbooks, which the film's agent reads: the project keeps no copy.
  expect(existsSync(join(second.path, 'PLAYBOOK.md'))).toBe(false);
  expect(await readFile(join(library, 'kinetic', 'PLAYBOOK.md'), 'utf8')).toBe(await readFile(join(builtinFolder('kinetic'), 'PLAYBOOK.md'), 'utf8'));
  expect(JSON.parse(await readFile(join(second.path, '.oms', 'playbook.json'), 'utf8'))).toEqual({ from: 'builtin', id: 'kinetic', name: 'Kinetic type', version: 1, folder: 'kinetic' });
  expect(await readdir(library)).toEqual(['kinetic']);
  expect(() => playbookSource({ from: 'builtin', id: '../escape' })).toThrow('Choose one of the playbooks');
  expect(() => playbookSource({ folder: '../escape' })).toThrow('Choose one of the playbooks');
});

it('uses the actual editable playbook name, not its original name or library slug', async () => {
  const source = { from: 'builtin', id: 'kinetic' } as const;
  await playbookInWorkspace(dir, source, library);
  const file = join(library, 'kinetic', 'playbook.json');
  const name = '产品 / Launch: 3D';
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), name }));
  const first = await playbookInWorkspace(dir, source, library);
  const next = await playbookInWorkspace(dir, { folder: 'kinetic' }, library);
  expect(first.name).toMatch(/^产品-Launch-3D-\d{8}-01$/);
  expect(first.provisionalTitle).toBe(name);
  expect(next.name).toBe(first.name.slice(0, -2) + '02');
  expect(next.provisionalTitle).toBe(name);
});

it('ships a licence beside every face and track a playbook plays', async () => {
  for (const id of BUILTIN_IDS) {
    const files = await filesOf(join(builtinFolder(id), 'files'));
    for (const file of files.filter((f) => /^media\/.*\.(woff2|ttf|otf|mp3|wav|m4a|ogg)$/.test(f))) {
      // Its licence starts with its name, less a weight (`fonts/ma-shan-zheng-400.ttf`: `fonts/ma-shan-zheng-LICENSE.txt`).
      const stem = file.replace(/\.[^.]+$/, '').replace(/-\d{3}$/, '');
      expect(files.some((f) => f !== file && f.startsWith(stem) && f.endsWith('.txt')), `${id}/${file}`).toBe(true);
    }
  }
});

it("has each playbook's cover taken from its current files", async () => {
  const manifest = JSON.parse(await readFile(fileURLToPath(new URL('../../../scripts/playbook-covers.json', import.meta.url)), 'utf8')) as Record<string, { seconds: number; files: string }>;
  expect(Object.keys(manifest).sort()).toEqual([...BUILTIN_IDS].sort());
  for (const playbook of await builtinPlaybooks()) {
    // The same hash render-playbooks.mjs takes: each file's path and bytes, in path order.
    const hash = createHash('sha256');
    const root = join(builtinFolder(playbook.id), 'files');
    for (const file of await filesOf(root)) hash.update(`${file}\0`).update(await readFile(join(root, file))).update('\0');
    // Changed a playbook's files? Run `pnpm playbooks` to take its cover again.
    expect(manifest[playbook.id], playbook.id).toEqual({ seconds: playbook.seconds, files: hash.digest('hex') });
    // Every playbook carries its cover, named in its playbook.json; its example is its own film.
    expect(playbook.cover, playbook.id).toBe('cover.jpg');
    expect((await stat(join(builtinFolder(playbook.id), 'cover.jpg'))).size).toBeGreaterThan(0);
  }
});
