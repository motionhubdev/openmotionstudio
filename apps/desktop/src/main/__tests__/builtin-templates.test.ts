import { mkdtemp, readFile, readdir, writeFile, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BUILTIN_IDS, builtinFolder, builtinTemplates, templateInWorkspace, templateSource } from '../templates';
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

it('describes every built-in template in both languages, with its method', async () => {
  const templates = await builtinTemplates();
  expect(templates.map((t) => t.id)).toEqual([...BUILTIN_IDS]);
  for (const template of templates) {
    expect(template, template.id).toMatchObject({ place: 'builtin', folder: template.id, origin: { from: 'builtin', id: template.id, version: template.version } });
    for (const field of ['name', 'name_zh', 'summary', 'summary_zh'] as const) expect(template[field], `${template.id} ${field}`).toBeTruthy();
    expect(template.seconds).toBeGreaterThan(0);
    const handbook = await readFile(join(builtinFolder(template.id), 'HANDBOOK.md'), 'utf8');
    for (const chapter of ['## Brief', '## Structure', '## Craft', '## Checklist']) expect(handbook).toContain(`\n${chapter}\n`);
    expect(handbook).not.toContain('## Lessons');
  }
});

it('builds every built-in template as a normal film, at the 16:9 frame Home says it has', async () => {
  for (const id of BUILTIN_IDS) {
    const project = await templateInWorkspace(dir, { from: 'builtin', id }, library);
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

it('copies a built-in template into My templates once, and each click into a fresh project from that copy', async () => {
  const first = await templateInWorkspace(dir, { from: 'builtin', id: 'kinetic' }, library);
  await writeFile(join(first.path, 'film.tsx'), 'mine');
  const second = await templateInWorkspace(dir, { from: 'builtin', id: 'kinetic' }, library);
  expect(second.path).not.toBe(first.path);
  expect(second.name).toBe(`${first.name} 2`);
  expect(await readFile(join(first.path, 'film.tsx'), 'utf8')).toBe('mine');
  const files = join(builtinFolder('kinetic'), 'files');
  expect(await readFile(join(second.path, 'film.tsx'), 'utf8')).toBe(await readFile(join(files, 'film.tsx'), 'utf8'));
  const copied = (await filesOf(second.path)).filter((file) => !file.startsWith('.oms/') && file !== '.gitignore' && file !== 'HANDBOOK.md');
  expect(copied).toEqual(await filesOf(files));
  expect(await readFile(join(second.path, 'HANDBOOK.md'), 'utf8')).toBe(await readFile(join(builtinFolder('kinetic'), 'HANDBOOK.md'), 'utf8'));
  expect(JSON.parse(await readFile(join(second.path, '.oms', 'template.json'), 'utf8'))).toEqual({ from: 'builtin', id: 'kinetic', version: 1, folder: 'kinetic' });
  expect(await readdir(library)).toEqual(['kinetic']);
  expect(() => templateSource({ from: 'builtin', id: '../escape' })).toThrow('Choose one of the templates');
  expect(() => templateSource({ folder: '../escape' })).toThrow('Choose one of the templates');
});

it('ships a licence beside every face and track a template plays', async () => {
  for (const id of BUILTIN_IDS) {
    const files = await filesOf(join(builtinFolder(id), 'files'));
    for (const file of files.filter((f) => /^media\/.*\.(woff2|ttf|otf|mp3|wav|m4a|ogg)$/.test(f))) {
      // Its licence starts with its name, less a weight (`fonts/ma-shan-zheng-400.ttf`: `fonts/ma-shan-zheng-LICENSE.txt`).
      const stem = file.replace(/\.[^.]+$/, '').replace(/-\d{3}$/, '');
      expect(files.some((f) => f !== file && f.startsWith(stem) && f.endsWith('.txt')), `${id}/${file}`).toBe(true);
    }
  }
});

it("has each template's cover taken from its current files", async () => {
  const manifest = JSON.parse(await readFile(fileURLToPath(new URL('../../../scripts/template-covers.json', import.meta.url)), 'utf8')) as Record<string, { seconds: number; files: string }>;
  expect(Object.keys(manifest).sort()).toEqual([...BUILTIN_IDS].sort());
  for (const template of await builtinTemplates()) {
    // The same hash render-templates.mjs takes: each file's path and bytes, in path order.
    const hash = createHash('sha256');
    const root = join(builtinFolder(template.id), 'files');
    for (const file of await filesOf(root)) hash.update(`${file}\0`).update(await readFile(join(root, file))).update('\0');
    // Changed a template's files? Run `pnpm templates` to take its cover again.
    expect(manifest[template.id], template.id).toEqual({ seconds: template.seconds, files: hash.digest('hex') });
    // Every template carries its cover, named in its template.json; its example is its own film.
    expect(template.cover, template.id).toBe('cover.jpg');
    expect((await stat(join(builtinFolder(template.id), 'cover.jpg'))).size).toBeGreaterThan(0);
  }
});
