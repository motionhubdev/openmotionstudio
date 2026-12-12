import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tarOf, unpackedFiles } from '../oms-file';
import type { LibraryProject } from '../../shared/api';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
import { PLAYBOOK_FILE, builtinFolder, earlierFilms, filesStamp, filmPlaybook, readPlaybookFile, startFromFilm, exampleSource, installPlaybook, listPlaybooks, readPlaybook, settlePlaybook, newFromPlaybook, packPlaybook, projectPlaybook, replacedByUpdate, savePlaybook, playbookChanges, playbookFrom, playbookNeeds, playbookSlug, playbookTexts, tooNew, updateFromBuiltin, updatePlaybook, writePlaybookCover, writePlaybookChapter, decidePlaybookLesson } from '../playbooks';

/** The start of a JPEG: what a cover is checked for. */
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
let root: string;
let library: string;
let episode: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-series-'));
  library = join(root, 'library');
  episode = join(root, 'Weekly 1');
  await mkdir(join(episode, 'parts'), { recursive: true });
  await mkdir(join(episode, 'media'), { recursive: true });
  await mkdir(join(episode, '.oms'), { recursive: true });
  await mkdir(join(episode, 'voice'), { recursive: true });
  await writeFile(join(episode, 'film.tsx'), 'export default () => null;');
  await writeFile(join(episode, 'parts', 'intro.tsx'), 'intro v1');
  await writeFile(join(episode, 'media', 'logo.svg'), '<svg/>');
  await writeFile(join(episode, 'media', 'clip.mp4'), Buffer.alloc(21 * 1024 * 1024));
  await writeFile(join(episode, 'voice', 'l1.mp3'), 'spoken');
  await writeFile(join(episode, '.oms', 'agent.json'), '{}');
  await writeFile(join(episode, '.oms', 'cover.jpg'), JPEG);
  await writeFile(join(episode, 'Weekly 1.mp4'), 'render');
  await writeFile(join(episode, 'film.md'), 'this episode\'s brief');
});
afterEach(() => rm(root, { recursive: true, force: true, maxRetries: 4 }));

/** Adds a lesson at the end of a project's playbook, as an agent does. */
const learn = async (dir: string, heading: string, text: string) => {
  const playbookMd = await readFile(join(dir, 'PLAYBOOK.md'), 'utf8').catch(() => '');
  await writeFile(join(dir, 'PLAYBOOK.md'), `${playbookMd}${playbookMd.includes('## Lessons') ? '' : '\n## Lessons\n'}\n### ${heading}\n\n${text}\n`);
};

it('names a playbook by a slug of its name', () => {
  expect(playbookSlug('AwesomeBuilders Weekly')).toBe('awesomebuilders-weekly');
  expect(playbookSlug('每周 精选')).toBe('每周-精选');
  expect(() => playbookSlug(' !! ')).toThrow('a letter or a digit');
});

it("saves an episode as a playbook of what every episode shares, and starts the next from it", async () => {
  const { playbook, left } = await savePlaybook(episode, 'AwesomeBuilders Weekly', 'Builders of the week', library);
  // Its id is its own, not its name's: a UUID, in the playbook and in the project made from it.
  expect(playbook.id).toMatch(UUID);
  expect(playbook).toMatchObject({ folder: 'awesomebuilders-weekly', version: 1, summary: 'Builders of the week', origin: { from: 'mine', id: playbook.id, version: 1 } });
  expect(left).toEqual(['media/clip.mp4']);
  // The Studio's state, voices, renders, the brief and footage stay with the episode.
  const kept = join(library, 'awesomebuilders-weekly', 'files');
  expect(await readFile(join(kept, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
  for (const gone of ['.oms', 'voice', 'Weekly 1.mp4', 'film.md', 'media/clip.mp4']) await expect(readFile(join(kept, gone))).rejects.toThrow();
  // The playbook gets its scaffold, and the episode keeps no copy of it but counts as made from it.
  expect(await readFile(join(library, 'awesomebuilders-weekly', 'PLAYBOOK.md'), 'utf8')).toContain('## Checklist');
  expect(existsSync(join(episode, 'PLAYBOOK.md'))).toBe(false);
  expect(await projectPlaybook(episode)).toEqual({ from: 'mine', id: playbook.id, name: 'AwesomeBuilders Weekly', version: 1, folder: 'awesomebuilders-weekly' });
  await expect(savePlaybook(episode, 'AwesomeBuilders Weekly', '', library)).rejects.toThrow('is there already');

  const next = join(root, 'Weekly 2');
  await newFromPlaybook({ folder: 'awesomebuilders-weekly' }, next, library);
  expect(await readFile(join(next, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
  expect(existsSync(join(next, 'PLAYBOOK.md'))).toBe(false);
  expect(await projectPlaybook(next)).toEqual({ from: 'mine', id: playbook.id, name: 'AwesomeBuilders Weekly', version: 1, folder: 'awesomebuilders-weekly' });
  expect(await readFile(join(next, '.gitignore'), 'utf8')).toContain('.oms/');
  await expect(newFromPlaybook({ folder: 'awesomebuilders-weekly' }, next, library)).rejects.toThrow('not empty');
  await expect(newFromPlaybook({ folder: 'nope' }, join(root, 'x'), library)).rejects.toThrow('No playbook is called "nope": awesomebuilders-weekly, kinetic');
});

it('leaves the folders a series names to each episode, now and at every update', async () => {
  await mkdir(join(episode, 'media', 'clips'), { recursive: true });
  await writeFile(join(episode, 'media', 'clips', 'builder.mp4'), 'a builder\'s clip');
  await writeFile(join(episode, 'clips.ts'), "import clip from './media/clips/builder.mp4';\nexport default clip;\n");
  await expect(savePlaybook(episode, 'Weekly', '', library, ['media/clip'])).rejects.toThrow('names nothing in the project');
  const { playbook, unmet } = await savePlaybook(episode, 'Weekly', '', library, ['media/clips/']);
  expect(playbook.leave).toEqual(['media/clips']);
  expect(unmet).toEqual(['media/clips/builder.mp4']);
  await expect(readFile(join(library, 'weekly', 'files', 'media', 'clips', 'builder.mp4'))).rejects.toThrow();
  expect(await readFile(join(library, 'weekly', 'files', 'media', 'logo.svg'), 'utf8')).toBe('<svg/>');
  await expect(updatePlaybook(episode, 'clips', ['media/clips/builder.mp4'], library)).rejects.toThrow('leaves to each episode');
  expect((await playbookChanges(episode, library))!.files).not.toContain('media/clips/builder.mp4');
});

it("carries an episode's chosen files back, as the playbook's next version, and never its PLAYBOOK.md", async () => {
  await savePlaybook(episode, 'Weekly', '', library);
  const md = await readFile(join(library, 'weekly', 'PLAYBOOK.md'), 'utf8');
  const next = join(root, 'Weekly 2');
  await newFromPlaybook({ folder: 'weekly' }, next, library);
  // A PLAYBOOK.md an agent wrote into the project is the project's file, and never reaches the playbook.
  await writeFile(join(next, 'PLAYBOOK.md'), '# Weekly\n\n## Checklist\n\n- Stale.\n');
  await writeFile(join(next, 'parts', 'intro.tsx'), 'intro v2');
  await writeFile(join(next, 'parts', 'outro.tsx'), 'outro');
  expect(await playbookChanges(next, library)).toMatchObject({ files: ['parts/intro.tsx', 'parts/outro.tsx'] });
  await expect(updatePlaybook(next, 'Loops', ['../secret.txt'], library)).rejects.toThrow('not a file in the project');
  await expect(updatePlaybook(next, 'Loops', ['.oms/agent.json'], library)).rejects.toThrow('not a file in the project');
  await expect(updatePlaybook(next, ' ', [], library)).rejects.toThrow('in a line');
  await expect(updatePlaybook(next, 'Nothing', [], library)).rejects.toThrow('Name the files');
  const updated = await updatePlaybook(next, 'A better intro', ['parts/intro.tsx'], library);
  expect(updated.version).toBe(2);
  expect(updated.history.at(-1)).toMatchObject({ version: 2, project: 'Weekly 2', note: 'A better intro' });
  expect(await readFile(join(library, 'weekly', 'PLAYBOOK.md'), 'utf8')).toBe(md);
  const third = join(root, 'Weekly 3');
  await newFromPlaybook({ folder: 'weekly' }, third, library);
  expect(await readFile(join(third, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v2');
  // Not carried back, so not in the playbook.
  await expect(readFile(join(third, 'parts', 'outro.tsx'))).rejects.toThrow();
  expect((await listPlaybooks(library)).map((t) => [t.folder, t.version])).toEqual([['weekly', 2]]);
  await expect(updatePlaybook(join(root, 'library'), 'x', [], library)).rejects.toThrow('not made from a playbook');
});

it("copies a built-in playbook into My playbooks for its first film, which carries its files back there", async () => {
  const film = join(root, 'Kinetic');
  await newFromPlaybook({ from: 'builtin', id: 'kinetic' }, film, library);
  const method = await readFile(join(builtinFolder('kinetic'), 'PLAYBOOK.md'), 'utf8');
  const builtFilm = await readFile(join(builtinFolder('kinetic'), 'files', 'film.tsx'), 'utf8');
  await writeFile(join(film, 'film.tsx'), 'short words');
  expect(await projectPlaybook(film)).toEqual({ from: 'builtin', id: 'kinetic', name: 'Kinetic type', version: 1, folder: 'kinetic' });
  expect(await playbookChanges(film, library)).toMatchObject({ playbook: { place: 'mine', origin: { from: 'builtin' } }, files: ['film.tsx'] });
  const updated = await updatePlaybook(film, 'Short words', ['film.tsx'], library);
  // Its maker's version stays; the history says what this film gave it.
  expect(updated).toMatchObject({ place: 'mine', folder: 'kinetic', version: 1, origin: { from: 'builtin', id: 'kinetic', version: 1 } });
  expect(updated.history.map((h) => h.note)).toEqual(['Copied from the built-in playbook.', 'Short words']);
  // The maker's text of its version is kept to merge the next one against.
  expect(await readFile(join(library, 'kinetic', 'PLAYBOOK.maker.md'), 'utf8')).toBe(method);
  // The next film starts from My playbooks' copy; the built-in playbook is unchanged.
  const next = join(root, 'Kinetic 2');
  await newFromPlaybook({ folder: 'kinetic' }, next, library);
  expect(await readFile(join(next, 'film.tsx'), 'utf8')).toBe('short words');
  expect(await readFile(join(builtinFolder('kinetic'), 'files', 'film.tsx'), 'utf8')).toBe(builtFilm);
  // A film started from the built-in playbook again starts from the copy, and goes back to it.
  const other = join(root, 'Kinetic 3');
  await newFromPlaybook({ from: 'builtin', id: 'kinetic' }, other, library);
  expect(await projectPlaybook(other)).toEqual({ from: 'builtin', id: 'kinetic', name: 'Kinetic type', version: 1, folder: 'kinetic' });
  expect(await readFile(join(other, 'film.tsx'), 'utf8')).toBe('short words');
  await writeFile(join(other, 'film.tsx'), 'another');
  expect((await updatePlaybook(other, 'Another', ['film.tsx'], library)).folder).toBe('kinetic');
  expect((await listPlaybooks(library)).map((t) => t.folder)).toEqual(['kinetic']);
});

describe("a later film's agent", () => {
  /** A film made from `folder` as the library lists it. */
  const listed = (path: string, folder: string, modified: number): LibraryProject => ({ path, name: path.split(/[\\/]/).pop()!, display: path, film: true, lastOpened: 0, modified, missing: false, origin: { from: 'mine' as const, id: 'x', name: 'Weekly', version: 1, folder } });

  it('reads the playbook a film was made from in My playbooks, and names one that is not there', async () => {
    expect(await filmPlaybook(episode, library)).toBeNull();
    await savePlaybook(episode, 'Weekly', '', library);
    const found = await filmPlaybook(episode, library);
    expect(found).toMatchObject({ folder: join(library, 'weekly'), playbook: { name: 'Weekly' } });
    expect(found && 'md' in found && found.md).toContain('## Checklist');
    await rm(join(library, 'weekly'), { recursive: true });
    expect(await filmPlaybook(episode, library)).toEqual({ origin: expect.objectContaining({ name: 'Weekly' }) });
  });

  it('lists the earlier films of a playbook, the newest first, each with what its film.md settled', async () => {
    const old = join(root, 'Weekly 0');
    await mkdir(old);
    await writeFile(join(old, 'film.md'), '# Week zero\n\n- Calm, blue.\n');
    const films = await earlierFilms([listed(old, 'weekly', 1), listed(episode, 'weekly', 3), listed(join(root, 'Other'), 'other', 5)], 'weekly', join(root, 'Weekly 2'));
    expect(films.map((f) => [f.n, f.name])).toEqual([[1, 'Weekly 1'], [2, 'Weekly 0']]);
    expect(films[0]!.settled).toBe("this episode's brief");
    expect(films[1]!.settled).toBe('Week zero / Calm, blue.');
    // The film asking is not among its own earlier films.
    expect((await earlierFilms([listed(episode, 'weekly', 3)], 'weekly', episode))).toEqual([]);
  });

  it('reads the playbook and its earlier films, read-only, without lessons, and nothing outside them', async () => {
    await savePlaybook(episode, 'Weekly', '', library);
    await learn(join(library, 'weekly'), '2026-12-10 — Private', 'the person\'s note');
    const folder = join(library, 'weekly');
    const films = await earlierFilms([listed(episode, 'weekly', 3)], 'weekly', join(root, 'Weekly 2'));
    expect(await readPlaybookFile(folder, films, {})).toContain('- files/parts/intro.tsx (8 B)');
    const md = await readPlaybookFile(folder, films, { path: 'PLAYBOOK.md' });
    expect(md).toContain('## Checklist');
    expect(md).not.toContain("the person's note");
    expect(await readPlaybookFile(folder, films, { path: 'files/parts/intro.tsx' })).toContain('intro v1');
    expect(await readPlaybookFile(folder, films, { path: 'files/media/logo.svg' })).toContain('is a svg file of 6 B');
    // A film's files, its film.md first.
    const list = await readPlaybookFile(folder, films, { film: 1 });
    expect(list.split('\n')[1]).toBe('- film.md (20 B)');
    expect(await readPlaybookFile(folder, films, { film: 1, path: 'parts/intro.tsx' })).toContain('intro v1');
    for (const path of ['../secret.txt', '/etc/passwd', '.oms/agent.json'])
      await expect(readPlaybookFile(folder, films, { film: 1, path })).rejects.toThrow('not a file in the project');
    for (const path of ['playbook.json', 'files/../playbook.json', 'files/../PLAYBOOK.md/'])
      await expect(readPlaybookFile(folder, films, { path })).rejects.toThrow(/name one of them|not a file/);
    expect(await readPlaybookFile(folder, films, { path: 'files/../PLAYBOOK.md' })).not.toContain("the person's note");
    await expect(readPlaybookFile(folder, films, { film: 2 })).rejects.toThrow('numbered 1 to 1');
    // An earlier build's copy of PLAYBOOK.md in a film holds lessons, and is never read.
    await writeFile(join(episode, 'PLAYBOOK.md'), '# Old\n\n## Lessons\n\n### 2026-12-01 — Mine\n\nprivate\n');
    await expect(readPlaybookFile(folder, films, { film: 1, path: 'PLAYBOOK.md' })).rejects.toThrow('an old copy');
    expect(await readPlaybookFile(folder, films, { film: 1 })).not.toContain('PLAYBOOK.md');
    // A link in the playbook's files/ is left out of its list, not the reason the list is empty.
    try {
      await symlink(join(root, 'nowhere'), join(folder, 'files', 'linked.tsx'));
      expect(await readPlaybookFile(folder, films, {})).toContain('- files/parts/intro.tsx');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    }
    await writeFile(join(root, 'outside.txt'), 'SECRET');
    try {
      await symlink(join(root, 'outside.txt'), join(episode, 'linked.txt'));
    } catch {
      return; // Windows without the right to make links.
    }
    await expect(readPlaybookFile(folder, films, { film: 1, path: 'linked.txt' })).rejects.toThrow('symbolic link');
  });

  it("starts a film from an earlier one's files through History, deleting nothing, and refuses a change History could not undo", async () => {
    await mkdir(join(episode, 'motions', '@acme', 'title'), { recursive: true });
    await writeFile(join(episode, 'motions', '@acme', 'title', 'motion.json'), '{}');
    await writeFile(join(episode, 'motions.lock.json'), '{}');
    await mkdir(join(episode, 'media', 'clips'), { recursive: true });
    await writeFile(join(episode, 'media', 'clips', 'week1.mp4'), 'week one only');
    const next = join(root, 'Weekly 2');
    await mkdir(join(next, 'parts'), { recursive: true });
    await writeFile(join(next, 'parts', 'intro.tsx'), 'intro v1');
    await writeFile(join(next, 'notes.txt'), 'mine');
    await writeFile(join(next, 'film.md'), 'my brief');
    const films = await earlierFilms([listed(episode, 'weekly', 3)], 'weekly', next);
    const written: string[] = [];
    const write = async (path: string, bytes: Buffer) => {
      written.push(path);
      await mkdir(dirname(join(next, path)), { recursive: true });
      await writeFile(join(next, path), bytes);
    };
    const started = await startFromFilm(next, films, 1, write, ['media/clips']);
    expect(started).toEqual({ written: ['film.tsx', 'media/logo.svg'], same: 1, left: ['media/clip.mp4'], motions: ['@acme/title'] });
    expect(written).toEqual(started.written);
    // Its own brief, its notes, its motions and what each film brings stay the project's.
    expect(await readFile(join(next, 'film.md'), 'utf8')).toBe('my brief');
    expect(await readFile(join(next, 'notes.txt'), 'utf8')).toBe('mine');
    expect(existsSync(join(next, 'motions'))).toBe(false);
    expect(existsSync(join(next, 'media', 'clips'))).toBe(false);
    // A file too large for History to bring back is never written over, and nothing else is either.
    await writeFile(join(next, 'film.tsx'), 'x'.repeat(64));
    written.length = 0;
    await expect(startFromFilm(next, films, 1, write, [], 32)).rejects.toThrow('Nothing was written');
    expect(written).toEqual([]);
    // A write that fails partway says what was written before it.
    await writeFile(join(next, 'film.tsx'), 'changed again');
    await writeFile(join(next, 'media', 'logo.svg'), 'changed');
    const failing = async (path: string, bytes: Buffer) => {
      if (path === 'media/logo.svg') throw new Error('refused');
      await write(path, bytes);
    };
    await expect(startFromFilm(next, films, 1, failing, ['media/clips'])).rejects.toThrow('Wrote film.tsx; then media/logo.svg failed (refused)');
  });

  it("tells a change of a playbook's files from a change of its cover", async () => {
    await savePlaybook(episode, 'Weekly', '', library);
    const folder = join(library, 'weekly');
    const before = await filesStamp(folder);
    await updatePlaybook(episode, 'Cover', [], library, true);
    expect(await filesStamp(folder)).toBe(before);
    await writeFile(join(episode, 'parts', 'intro.tsx'), 'intro v2');
    await updatePlaybook(episode, 'Intro', ['parts/intro.tsx'], library);
    expect(await filesStamp(folder)).not.toBe(before);
  });
});

it('takes a project\'s playbook from outside My playbooks in, and drops one that is nowhere', async () => {
  const origin = (record: object) => writeFile(join(episode, '.oms', 'playbook.json'), JSON.stringify(record));
  // A built-in playbook the project names without a copy: copied in, and the project pointed at the copy.
  await origin({ from: 'builtin', id: 'kinetic', version: 1 });
  expect(await settlePlaybook(episode, library)).toEqual({ imported: 'Kinetic type' });
  expect(await projectPlaybook(episode)).toEqual({ from: 'builtin', id: 'kinetic', name: 'Kinetic type', version: 1, folder: 'kinetic' });
  expect(await settlePlaybook(episode, library)).toBeNull();
  // One that is nowhere: the project no longer names it, says it by the name it had, and keeps its files.
  await origin({ from: 'mine', id: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', name: 'Weekly', version: 1, folder: 'weekly' });
  expect(await settlePlaybook(episode, library)).toEqual({ dropped: 'Weekly' });
  expect(await projectPlaybook(episode)).toBeNull();
  expect(await readFile(join(episode, 'film.tsx'), 'utf8')).toBeTruthy();
});

it("reads a playbook's needs, keeping only what it can name and dropping any other field", () => {
  const needs = playbookNeeds([
    { kind: 'voice', provider: 'minimax', why: 'It is narrated.', key: 'sk-secret' },
    { kind: 'mcp', id: 'figma', why: 'x'.repeat(400) },
    { kind: 'app', id: 'blender', why: 'Its scenes are rendered.', account: 'me@example.com' },
    { kind: 'mcp', id: ' Brave Search ', provider: 'a\nb', why: 'Its search.' },
    { kind: 'printer', why: 'unknown kind' },
    'voice',
    null,
  ]);
  expect(needs).toEqual([
    { kind: 'voice', provider: 'minimax', why: 'It is narrated.' },
    { kind: 'mcp', id: 'figma', why: 'x'.repeat(300) },
    { kind: 'app', id: 'blender', why: 'Its scenes are rendered.' },
    { kind: 'mcp', id: 'Brave Search', why: 'Its search.' },
  ]);
  expect(playbookNeeds(Array.from({ length: 30 }, () => ({ kind: 'voice', why: '' })))).toHaveLength(20);
  expect(playbookNeeds('voice')).toEqual([]);
  expect(playbookFrom({ name: 'N', needs: [{ kind: 'voice', why: 'w', token: 't' }] }, 'n', 'mine').needs).toEqual([{ kind: 'voice', why: 'w' }]);
});

it('refuses a playbook newer than the Studio', () => {
  expect(tooNew(undefined, '0.3.0')).toBe(false);
  expect(tooNew('0.3.0', '0.3.0')).toBe(false);
  expect(tooNew('0.10.0', '0.9.4')).toBe(true);
  expect(tooNew('0.3.1', '0.4.0')).toBe(false);
});

describe('a playbook file (.omp)', () => {
  it('packs the same bytes every time, its playbook whole but without its history, and installs as one of their own', async () => {
    await writeFile(join(episode, 'PLAYBOOK.md'), '# Weekly\n\n## Craft\n\nThe method.\n\n## Lessons\n\n### 2026-12-10 — Private\n\nmine\n');
    const { playbook: saved } = await savePlaybook(episode, 'Weekly', 'A weekly show', library);
    const packed = await packPlaybook(join(library, 'weekly'));
    expect(packed.equals(await packPlaybook(join(library, 'weekly')))).toBe(true);
    const files = await unpackedFiles(packed, PLAYBOOK_FILE);
    expect([...files.keys()].sort()).toEqual(['PLAYBOOK.md', 'cover.jpg', 'files/film.tsx', 'files/media/logo.svg', 'files/parts/intro.tsx', 'playbook.json']);
    expect(files.get('PLAYBOOK.md')!.toString()).toBe('# Weekly\n\n## Craft\n\nThe method.\n\n## Lessons\n\n### 2026-12-10 — Private\n\nmine\n');
    const json = JSON.parse(files.get('playbook.json')!.toString());
    expect(json).toMatchObject({ id: saved.id, name: 'Weekly', summary: 'A weekly show', version: 1 });
    for (const kept of ['origin', 'history', 'updated']) expect(json).not.toHaveProperty(kept);

    const other = join(root, 'other-library');
    const installed = await installPlaybook(packed, 'mine', other);
    // A playbook file of the person's own comes in as a new playbook: a new id, a folder named for its name.
    expect(installed.id).toMatch(UUID);
    expect(installed.id).not.toBe(saved.id);
    expect(installed).toMatchObject({ folder: 'weekly', origin: { from: 'mine', id: installed.id, version: 1 } });
    expect(installed.history.map((h) => h.note)).toEqual(['Imported from a playbook file.']);
    expect(await readFile(join(other, 'weekly', 'files', 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
    // A second import is another playbook of the person's own, never a replacement.
    expect((await installPlaybook(packed, 'mine', other)).folder).toBe('weekly-2');
  });

  it('refuses a file that is not a playbook, or one asking for a newer Studio, and leaves nothing behind', async () => {
    const json = (fields: Record<string, unknown>) => Buffer.from(JSON.stringify({ id: 'show', name: 'Show', version: 1, ...fields }));
    const series = Buffer.from('# Show\n');
    const whole = (fields: Record<string, unknown>): [string, Buffer][] => [['playbook.json', json(fields)], ['PLAYBOOK.md', series], ['cover.jpg', JPEG], ['files/film.tsx', series]];
    await expect(installPlaybook(tarOf(whole({}).filter(([path]) => path !== 'PLAYBOOK.md')), 'mine', library)).rejects.toThrow('no PLAYBOOK.md');
    await expect(installPlaybook(tarOf([...whole({}), ['../escape.txt', series]]), 'mine', library)).rejects.toThrow('outside its playbook');
    await expect(installPlaybook(tarOf([...whole({}), ['LESSONS.md', series]]), 'mine', library)).rejects.toThrow("not a playbook's");
    await expect(installPlaybook(tarOf([...whole({}).filter(([path]) => path !== 'PLAYBOOK.md'), ['SERIES.md', series]]), 'mine', library)).rejects.toThrow("not a playbook's");
    // Every playbook carries its cover and the film its films start from.
    await expect(installPlaybook(tarOf(whole({}).filter(([path]) => path !== 'cover.jpg')), 'mine', library)).rejects.toThrow('no cover.jpg');
    await expect(installPlaybook(tarOf(whole({}).filter(([path]) => path !== 'files/film.tsx')), 'mine', library)).rejects.toThrow('no files/film.tsx');
    await expect(installPlaybook(tarOf(whole({ id: 'Not An Id' })), 'mine', library)).rejects.toThrow('no id');
    await expect(installPlaybook(tarOf(whole({ minStudio: '9.0.0' })), 'mine', library, '0.3.0')).rejects.toThrow('needs OpenMotionStudio 9.0.0');
    await expect(installPlaybook(Buffer.from('not gzip'), 'mine', library)).rejects.toThrow('not a playbook file (.omp)');
    expect(await readdir(library).catch(() => [])).toEqual([]);
  });

  it('updates a catalog playbook in place to a higher version, keeping the chapters the person changed, lessons and history', async () => {
    const version = (v: number, intro: string) =>
      tarOf([
        ['playbook.json', Buffer.from(JSON.stringify({ id: 'data-story', name: 'Data story', version: v }))],
        ['PLAYBOOK.md', Buffer.from(`# Data story v${v}\n\n## Brief\n\nAbout v${v}.\n\n## Craft\n\nCount v${v}.\n`)],
        ['cover.jpg', Buffer.concat([JPEG, Buffer.from(`v${v}`)])],
        ['files/film.tsx', Buffer.from(intro)],
      ]);
    const first = await installPlaybook(version(1, 'v1'), 'catalog', library);
    expect(first).toMatchObject({ folder: 'data-story', origin: { from: 'catalog', id: 'data-story', version: 1 } });
    await writePlaybookChapter({ folder: 'data-story' }, 'House rules', '- Mine.', library);
    await writePlaybookChapter({ folder: 'data-story' }, 'Craft', 'Count my way.', library);
    expect(await replacedByUpdate('data-story', library)).toEqual({ files: ['film.tsx'], kept: ['Craft', 'House rules'] });
    await learn(join(library, 'data-story'), '2026-12-10 — Kept', 'kept');
    const second = await installPlaybook(version(2, 'v2'), 'catalog', library);
    expect(second).toMatchObject({ folder: 'data-story', version: 2, origin: { from: 'catalog', id: 'data-story', version: 2 } });
    expect(second.history.map((h) => h.note)).toEqual(['Downloaded from openmotion.studio.', 'Updated to version 2.']);
    expect(await readFile(join(library, 'data-story', 'files', 'film.tsx'), 'utf8')).toBe('v2');
    expect(await readFile(join(library, 'data-story', 'PLAYBOOK.md'), 'utf8')).toBe('# Data story v2\n\n## Brief\n\nAbout v2.\n\n## Craft\n\nCount my way.\n\n## House rules\n\n- Mine.\n\n## Lessons\n\n### 2026-12-10 — Kept\n\nkept\n');
    // The page compares it with the playbook before the update.
    const page = await playbookTexts({ folder: 'data-story' }, library);
    expect(page.chapters.find((c) => c.heading === 'Brief')).toMatchObject({ text: 'About v2.', previous: 'About v1.' });
    expect(page.chapters.find((c) => c.heading === 'Craft')).toMatchObject({ text: 'Count my way.', previous: 'Count my way.' });
    expect(await readFile(join(library, 'data-story', 'cover.jpg'))).toEqual(Buffer.concat([JPEG, Buffer.from('v2')]));
    expect((await listPlaybooks(library)).map((t) => t.folder)).toEqual(['data-story']);
    // A cover the person chose for their copy stays over the maker's at the next update, and never travels.
    const chosen = Buffer.concat([JPEG, Buffer.from('mine')]);
    expect(await writePlaybookCover('data-story', chosen, library)).toMatchObject({ cover: 'cover.jpg', coverChosen: true });
    expect(JSON.parse((await unpackedFiles(await packPlaybook(join(library, 'data-story')), PLAYBOOK_FILE)).get('playbook.json')!.toString())).not.toHaveProperty('coverChosen');
    expect(await installPlaybook(version(3, 'v3'), 'catalog', library)).toMatchObject({ version: 3, coverChosen: true });
    expect(await readFile(join(library, 'data-story', 'cover.jpg'))).toEqual(chosen);
  });

  it("updates a built-in playbook's copy from the Studio's, keeping its lessons", async () => {
    const film = join(root, 'Music');
    await newFromPlaybook({ from: 'builtin', id: 'music' }, film, library);
    await writeFile(join(film, 'film.tsx'), 'changed');
    await updatePlaybook(film, 'Beat', ['film.tsx'], library);
    await learn(join(library, 'music'), '2026-12-10 — Beat', 'on the beat');
    const updated = await updateFromBuiltin('music', library);
    expect(updated.folder).toBe('music');
    expect(await readFile(join(library, 'music', 'files', 'film.tsx'), 'utf8')).toBe(await readFile(join(builtinFolder('music'), 'files', 'film.tsx'), 'utf8'));
    expect(await readFile(join(library, 'music', 'PLAYBOOK.md'), 'utf8')).toContain('on the beat');
  });
});

it("shows a playbook's PLAYBOOK.md, and writes any chapter of one in My playbooks", async () => {
  await savePlaybook(episode, 'Weekly', '', library);
  await learn(join(library, 'weekly'), '2026-12-10 — Logos', 'from media/brand\nSuggested rule: Logos come from media/brand.');
  const texts = await playbookTexts({ folder: 'weekly' }, library);
  expect(texts.title).toBe('Weekly');
  // A first version has nothing to compare with.
  expect(texts.chapters.map((c) => c.heading)).toEqual(['Brief', 'Inputs', 'Structure', 'Craft', 'Checklist', 'House rules']);
  expect(texts.chapters.every((c) => !('previous' in c))).toBe(true);
  expect(texts.lessons).toEqual([{ heading: '2026-12-10 — Logos', text: 'from media/brand\nSuggested rule: Logos come from media/brand.', status: 'new', suggested: 'Logos come from media/brand.', changed: false }]);
  expect(texts.files).toEqual([
    { path: 'film.tsx', bytes: 26 },
    { path: 'media/logo.svg', bytes: 6 },
    { path: 'parts/intro.tsx', bytes: 8 },
  ]);
  await writePlaybookChapter({ folder: 'weekly' }, 'Craft', 'Method', library);
  const promoted = await decidePlaybookLesson({ folder: 'weekly' }, '2026-12-10 — Logos', { rule: 'Logos come from media/brand.', to: 'Checklist' }, library);
  expect(promoted.chapters.find((c) => c.heading === 'Craft')!.text).toBe('Method');
  expect(promoted.chapters.find((c) => c.heading === 'Checklist')!.text).toMatch(/- Logos come from media\/brand\.$/);
  expect(promoted.lessons[0]).toMatchObject({ status: 'promoted', to: 'Checklist' });
  await expect(decidePlaybookLesson({ folder: 'weekly' }, '2026-12-10 — Logos', { dismiss: true }, library)).rejects.toThrow('promoted already');
  await expect(decidePlaybookLesson({ folder: 'weekly' }, 'x', { rule: 1 }, library)).rejects.toThrow('Promote the lesson');
  // A built-in playbook is the Studio's: its copy in My playbooks is written.
  await expect(writePlaybookChapter({ from: 'builtin', id: 'kinetic' }, 'House rules', 'x', library)).rejects.toThrow("built-in playbook is the Studio's");
  const film = join(root, 'Kinetic');
  await newFromPlaybook({ from: 'builtin', id: 'kinetic' }, film, library);
  const copy = await writePlaybookChapter({ folder: 'kinetic' }, 'Craft', 'mine now', library);
  expect(copy.chapters.find((c) => c.heading === 'Craft')!.text).toBe('mine now');
  expect((await playbookTexts({ from: 'builtin', id: 'kinetic' }, library)).chapters.find((c) => c.heading === 'Craft')!.text).not.toBe('mine now');
});

it("covers a playbook with its film's still, carries the cover in a .omp, a JPEG only, and takes a new one when asked", async () => {
  await rm(join(episode, '.oms', 'cover.jpg'));
  await expect(savePlaybook(episode, 'Covered', '', library)).rejects.toThrow('no cover yet');
  await writeFile(join(episode, '.oms', 'cover.jpg'), JPEG);
  const { playbook } = await savePlaybook(episode, 'Covered', '', library);
  expect(playbook.cover).toBe('cover.jpg');
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(JPEG);
  const packed = await packPlaybook(join(library, 'covered'));
  expect((await unpackedFiles(packed, PLAYBOOK_FILE)).get('cover.jpg')).toEqual(JPEG);
  expect((await installPlaybook(packed, 'mine', join(root, 'elsewhere'))).cover).toBe('cover.jpg');
  const json = Buffer.from(JSON.stringify({ id: 'show', name: 'Show', version: 1, cover: 'cover.jpg' }));
  await expect(installPlaybook(tarOf([['playbook.json', json], ['PLAYBOOK.md', Buffer.from('# Show')], ['cover.jpg', Buffer.from('<svg/>')], ['files/film.tsx', Buffer.from('x')]]), 'mine', library)).rejects.toThrow('not a JPEG');

  // Carried back, the film's still replaces the cover only when the person asks; a playbook of theirs never marks it chosen.
  const later = Buffer.concat([JPEG, Buffer.from('later')]);
  await writeFile(join(episode, '.oms', 'cover.jpg'), later);
  await updatePlaybook(episode, 'Same cover', ['film.tsx'], library);
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(JPEG);
  expect(await updatePlaybook(episode, 'New cover', [], library, true)).not.toHaveProperty('coverChosen');
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(later);

  // One without a cover is not shared until it has one.
  const bare = join(library, 'covered', 'cover.jpg');
  await rm(bare);
  await expect(packPlaybook(join(library, 'covered'))).rejects.toThrow('has no cover');
});

it("plays a playbook's own film as its example, or the newest complete film made from it when it leaves media to each film", async () => {
  await writeFile(join(episode, 'film.tsx'), "export const clip = 'media/clips/builder.mp4';\nexport default () => null;\n");
  await savePlaybook(episode, 'Weekly', '', library);
  expect(await exampleSource({ folder: 'weekly' }, [], library)).toEqual({ dir: join(library, 'weekly', 'files'), unmet: ['media/clips/builder.mp4'] });
  // The newest film that has its media plays: one made and never given its footage does not build either.
  const filled = join(root, 'Weekly 2');
  await newFromPlaybook({ folder: 'weekly' }, filled, library);
  await mkdir(join(filled, 'media', 'clips'), { recursive: true });
  await writeFile(join(filled, 'media', 'clips', 'builder.mp4'), 'clip');
  const empty = join(root, 'Weekly 3');
  await newFromPlaybook({ folder: 'weekly' }, empty, library);
  expect(await exampleSource({ folder: 'weekly' }, [empty, filled, episode], library)).toEqual({ dir: filled, film: filled, unmet: ['media/clips/builder.mp4'] });
  expect(await exampleSource({ folder: 'weekly' }, [empty], library)).toEqual({ dir: join(library, 'weekly', 'files'), unmet: ['media/clips/builder.mp4'] });
  // A playbook with all its film names plays its own, whatever films were made from it.
  expect(await exampleSource({ from: 'builtin', id: 'kinetic' }, [episode], library)).toEqual({ dir: join(builtinFolder('kinetic'), 'files'), unmet: [] });
});
