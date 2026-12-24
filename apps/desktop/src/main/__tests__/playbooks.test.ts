import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { hostname } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../shared/i18n';
import { playbookMdShare } from '../playbook-md';
import { contentRevision } from '../film/verify';
import type { Approval, ApprovalAnswer } from '../../shared/api';
import { importProject, packProject, tarOf, unpackedFiles } from '../oms-file';
import type { LibraryProject } from '../../shared/api';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
import { PLAYBOOK_FILE, builtinFolder, earlierFilms, filesStamp, filmPlaybook, readPlaybookFile, startFromFilm, exampleSource, installPlaybook, listPlaybooks, readPlaybook, settlePlaybook, newFromPlaybook, packPlaybook, projectPlaybook, replacedByUpdate, savePlaybook, draftFor, formChanges, inferNeeds, takeForm, playbookFrom, playbookNeeds, playbookSlug, playbookTexts, tooNew, updateFromBuiltin, writePlaybookCover, coverFromFilm, addPlaybookLesson, addPlaybookRule, changePlaybook, playbookVersions, playbookWriters, lockFile, undoPlaybookRule, withPlaybookLock, VERSIONS_KEPT, writePlaybookChapter, decidePlaybookLesson, editFilmRule, filmChecklist, playbookStatus, revertPlaybook, setPlaybookExample, sharing, writeChecklist, peekPlaybook, carriedPlaybook } from '../playbooks';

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
  const { playbook, left } = await savePlaybook(episode, { name: 'AwesomeBuilders Weekly', summary: 'Builders of the week' }, library);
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
  await expect(savePlaybook(episode, { name: 'AwesomeBuilders Weekly' }, library)).rejects.toThrow('is there already');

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
  await expect(savePlaybook(episode, { name: 'Weekly', leave: ['media/clip'] }, library)).rejects.toThrow('names nothing in the project');
  const { playbook, unmet } = await savePlaybook(episode, { name: 'Weekly', leave: ['media/clips/'] }, library);
  expect(playbook.leave).toEqual(['media/clips']);
  expect(unmet).toEqual(['media/clips/builder.mp4']);
  const { isPlaceholder } = await import('../film/series');
  expect(await isPlaceholder(join(library, 'weekly', 'files', 'media', 'clips', 'builder.mp4'))).toBe(true);
  expect(await readFile(join(library, 'weekly', 'files', 'media', 'logo.svg'), 'utf8')).toBe('<svg/>');
});

it("copies a built-in playbook into My playbooks for its first film, and later films start from the copy", async () => {
  const film = join(root, 'Kinetic');
  await newFromPlaybook({ from: 'builtin', id: 'kinetic' }, film, library);
  const method = await readFile(join(builtinFolder('kinetic'), 'PLAYBOOK.md'), 'utf8');
  const builtFilm = await readFile(join(builtinFolder('kinetic'), 'files', 'film.tsx'), 'utf8');
  expect(await projectPlaybook(film)).toEqual({ from: 'builtin', id: 'kinetic', name: 'Kinetic type', version: 1, folder: 'kinetic' });
  // The maker's text of its version is kept to merge the next one against.
  expect(await readFile(join(library, 'kinetic', 'PLAYBOOK.maker.md'), 'utf8')).toBe(method);
  // The copy is the person's: its chapters are written, and its maker's version stays.
  await writePlaybookChapter({ folder: 'kinetic' }, 'Craft', 'Short words.', library);
  const copy = (await listPlaybooks(library))[0]!;
  expect(copy).toMatchObject({ place: 'mine', folder: 'kinetic', origin: { from: 'builtin', id: 'kinetic', version: 1 } });
  // A day's changes are one line of its history, and one version.
  expect(copy.history.map((h) => h.note)).toEqual(['Copied from the built-in playbook. Wrote Craft.']);
  // A film started from the built-in playbook again starts from the copy; the built-in playbook is unchanged.
  await writeFile(join(library, 'kinetic', 'files', 'film.tsx'), 'short words');
  const other = join(root, 'Kinetic 2');
  await newFromPlaybook({ from: 'builtin', id: 'kinetic' }, other, library);
  expect(await projectPlaybook(other)).toEqual({ from: 'builtin', id: 'kinetic', name: 'Kinetic type', version: 1, folder: 'kinetic' });
  expect(await readFile(join(other, 'film.tsx'), 'utf8')).toBe('short words');
  expect(await readFile(join(builtinFolder('kinetic'), 'files', 'film.tsx'), 'utf8')).toBe(builtFilm);
  expect((await listPlaybooks(library)).map((t) => t.folder)).toEqual(['kinetic']);
});

describe("a later film's agent", () => {
  /** A film made from `folder` as the library lists it. */
  const listed = (path: string, folder: string, modified: number): LibraryProject => ({ path, name: path.split(/[\\/]/).pop()!, display: path, film: true, lastOpened: 0, modified, missing: false, origin: { from: 'mine' as const, id: 'x', name: 'Weekly', version: 1, folder } });

  it('reads the playbook a film was made from in My playbooks, and names one that is not there', async () => {
    expect(await filmPlaybook(episode, library)).toBeNull();
    await savePlaybook(episode, { name: 'Weekly' }, library);
    const found = await filmPlaybook(episode, library);
    expect(found).toMatchObject({ folder: join(library, 'weekly'), playbook: { name: 'Weekly' } });
    expect(found && 'md' in found && found.md).toContain('## Checklist');
    await rm(join(library, 'weekly'), { recursive: true });
    expect(await filmPlaybook(episode, library)).toEqual({ origin: expect.objectContaining({ name: 'Weekly' }) });
  });

  it('lists the earlier films of a playbook, the newest first, each by its title or folder and with what its film.md settled', async () => {
    const old = join(root, 'Weekly 0');
    await mkdir(old);
    await writeFile(join(old, 'film.md'), '# Week zero\n\n- Calm, blue.\n');
    const films = await earlierFilms([listed(old, 'weekly', 1), listed(episode, 'weekly', 3), listed(join(root, 'Other'), 'other', 5)], 'weekly', join(root, 'Weekly 2'));
    expect(films.map((f) => [f.n, f.name])).toEqual([[1, 'Weekly 1'], [2, 'Week zero']]);
    expect(films[0]!.settled).toBe("this episode's brief");
    expect(films[1]!.settled).toBe('Week zero / Calm, blue.');
    // The film asking is not among its own earlier films.
    expect((await earlierFilms([listed(episode, 'weekly', 3)], 'weekly', episode))).toEqual([]);
  });

  it('reads the playbook and its earlier films, read-only, without lessons, and nothing outside them', async () => {
    await savePlaybook(episode, { name: 'Weekly' }, library);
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
    await savePlaybook(episode, { name: 'Weekly' }, library);
    const folder = join(library, 'weekly');
    const before = await filesStamp(folder);
    await writePlaybookCover('weekly', Buffer.concat([JPEG, Buffer.from('new')]), library);
    expect(await filesStamp(folder)).toBe(before);
    await writeFile(join(folder, 'files', 'parts', 'intro.tsx'), 'intro v2');
    expect(await filesStamp(folder)).not.toBe(before);
  });
});

it("takes a project's playbook from outside My playbooks in, and keeps one that is nowhere named until it arrives", async () => {
  const origin = (record: object) => writeFile(join(episode, '.oms', 'playbook.json'), JSON.stringify(record));
  // A built-in playbook the project names without a copy: copied in, and the project pointed at the copy.
  await origin({ from: 'builtin', id: 'kinetic', version: 1 });
  expect(await settlePlaybook(episode, undefined, library)).toEqual({ waiting: 'kinetic' });
  expect(await filmPlaybook(episode, library)).not.toHaveProperty('folder');
  expect(await settlePlaybook(episode, async () => true, library)).toEqual({ imported: 'Kinetic type' });
  expect(await projectPlaybook(episode)).toEqual({ from: 'builtin', id: 'kinetic', name: 'Kinetic type', version: 1, folder: 'kinetic' });
  expect(await settlePlaybook(episode, undefined, library)).toBeNull();
  // One that is nowhere: still named, without a folder of this computer's, and its files kept.
  const id = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed';
  await origin({ from: 'mine', id, name: 'Weekly', version: 1, folder: 'weekly' });
  expect(await settlePlaybook(episode, undefined, library)).toEqual({ waiting: 'Weekly' });
  expect(await projectPlaybook(episode)).toEqual({ from: 'mine', id, name: 'Weekly', version: 1 });
  expect(await readFile(join(episode, 'film.tsx'), 'utf8')).toBeTruthy();
  // A folder here of that name that holds another playbook is not it.
  await origin({ from: 'mine', id, name: 'Weekly', version: 1, folder: 'kinetic' });
  expect(await settlePlaybook(episode, undefined, library)).toEqual({ waiting: 'Weekly' });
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
  it('packs the same bytes every time, without its history, example, versions, rules or lessons unless asked, and installs as one of their own', async () => {
    await writeFile(join(episode, 'PLAYBOOK.md'), '# Weekly\n\n## Craft\n\nThe method.\n\n## House rules\n\n<!-- What holds for every film. -->\n\n- Mine.\n\n1. Numbered, mine too.\n\n## Lessons\n\n### 2026-12-10 — Private\n\nmine\n');
    const { playbook: saved } = await savePlaybook(episode, { name: 'Weekly', summary: 'A weekly show' }, library);
    await setPlaybookExample('weekly', episode, library);
    await mkdir(join(library, 'weekly', 'versions', '1'), { recursive: true });
    expect(await sharing(join(library, 'weekly'))).toEqual({ rules: 1, lessons: 1, missing: [] });
    const packed = await packPlaybook(join(library, 'weekly'));
    expect(packed.equals(await packPlaybook(join(library, 'weekly')))).toBe(true);
    const files = await unpackedFiles(packed, PLAYBOOK_FILE);
    expect([...files.keys()].sort()).toEqual(['PLAYBOOK.md', 'cover.jpg', 'files/film.tsx', 'files/media/logo.svg', 'files/parts/intro.tsx', 'playbook.json']);
    // The House rules keep only their comments: a rule written any way is the person's.
    expect(files.get('PLAYBOOK.md')!.toString()).toBe('# Weekly\n\n## Craft\n\nThe method.\n\n## House rules\n\n<!-- What holds for every film. -->\n');
    const whole = await unpackedFiles(await packPlaybook(join(library, 'weekly'), { rules: true, lessons: true }), PLAYBOOK_FILE);
    expect(whole.get('PLAYBOOK.md')!.toString()).toBe('# Weekly\n\n## Craft\n\nThe method.\n\n## House rules\n\n<!-- What holds for every film. -->\n\n- Mine.\n\n1. Numbered, mine too.\n\n## Lessons\n\n### 2026-12-10 — Private\n\nmine\n');
    const json = JSON.parse(files.get('playbook.json')!.toString());
    expect(json).toMatchObject({ id: saved.id, name: 'Weekly', summary: 'A weekly show', version: 1 });
    for (const kept of ['origin', 'history', 'updated', 'example']) expect(json).not.toHaveProperty(kept);

    const other = join(root, 'other-library');
    const installed = await installPlaybook(packed, 'mine', other);
    // A playbook file of the person's own keeps its id where none here has it (ADR 0056), in a folder named for its name.
    expect(installed.id).toBe(saved.id);
    expect(installed).toMatchObject({ folder: 'weekly', origin: { from: 'mine', id: saved.id, version: 1 } });
    expect(installed.history.map((h) => h.note)).toEqual(['Imported from a playbook file.']);
    expect(await readFile(join(other, 'weekly', 'files', 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
    // A second import of the same id is refused until the person says: keep both (a new id), or update.
    await expect(installPlaybook(packed, 'mine', other)).rejects.toThrow('is here already, as version 1');
    expect(await peekPlaybook(packed, other)).toMatchObject({ name: 'Weekly', id: saved.id, version: 1, here: { folder: 'weekly' } });
    const both = await installPlaybook(packed, 'mine', other, undefined, 'both');
    expect(both.folder).toBe('weekly-2');
    expect(both.id).toMatch(UUID);
    expect(both.id).not.toBe(saved.id);
  });

  it("updates one of the person's own playbooks from a playbook file of its id, keeping what the file leaves out", async () => {
    await writeFile(join(episode, 'PLAYBOOK.md'), '# Weekly\n\n## Craft\n\nOld way.\n\n## House rules\n\n- Mine.\n\n## Lessons\n\n### 2026-12-10 — Private\n\nmine\n');
    await savePlaybook(episode, { name: 'Weekly' }, library);
    const at = join(library, 'weekly');
    const other = join(root, 'other-library');
    await installPlaybook(await packPlaybook(at, { rules: true, lessons: true }), 'mine', other);
    await writePlaybookChapter({ folder: 'weekly' }, 'Craft', 'New way.', library);
    const json = JSON.parse(await readFile(join(at, 'playbook.json'), 'utf8'));
    await writeFile(join(at, 'playbook.json'), JSON.stringify({ ...json, version: 5 }));
    // Without its House rules and lessons: those of the playbook here stay.
    const updated = await installPlaybook(await packPlaybook(at), 'mine', other, undefined, 'update');
    expect(updated).toMatchObject({ folder: 'weekly', version: 5, origin: { from: 'mine' } });
    const md = await readFile(join(other, 'weekly', 'PLAYBOOK.md'), 'utf8');
    expect(md).toContain('New way.');
    expect(md).toContain('- Mine.');
    expect(md).toContain('Private');
    // What it had is kept among its versions.
    expect(await readFile(join(other, 'weekly', 'versions', '1', 'PLAYBOOK.md'), 'utf8')).toContain('Old way.');
    expect(updated.history.at(-1)?.note).toBe('Updated to version 5 from a playbook file.');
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
    // A maker's update is a version of its own, even on the day of the person's changes.
    expect(second.history.map((h) => h.note)).toEqual(['Downloaded from openmotion.studio. Wrote House rules. Wrote Craft.', "Updated to version 2 of its maker's."]);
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
    await writeFile(join(library, 'music', 'files', 'film.tsx'), 'changed');
    await learn(join(library, 'music'), '2026-12-10 — Beat', 'on the beat');
    const updated = await updateFromBuiltin('music', library);
    expect(updated.folder).toBe('music');
    expect(await readFile(join(library, 'music', 'files', 'film.tsx'), 'utf8')).toBe(await readFile(join(builtinFolder('music'), 'files', 'film.tsx'), 'utf8'));
    expect(await readFile(join(library, 'music', 'PLAYBOOK.md'), 'utf8')).toContain('on the beat');
  });
});

it("shows a playbook's PLAYBOOK.md, and writes any chapter of one in My playbooks", async () => {
  await savePlaybook(episode, { name: 'Weekly' }, library);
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
  await expect(savePlaybook(episode, { name: 'Covered' }, library)).rejects.toThrow('no cover yet');
  await writeFile(join(episode, '.oms', 'cover.jpg'), JPEG);
  const { playbook } = await savePlaybook(episode, { name: 'Covered' }, library);
  expect(playbook.cover).toBe('cover.jpg');
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(JPEG);
  const packed = await packPlaybook(join(library, 'covered'));
  expect((await unpackedFiles(packed, PLAYBOOK_FILE)).get('cover.jpg')).toEqual(JPEG);
  expect((await installPlaybook(packed, 'mine', join(root, 'elsewhere'))).cover).toBe('cover.jpg');
  const json = Buffer.from(JSON.stringify({ id: 'show', name: 'Show', version: 1, cover: 'cover.jpg' }));
  await expect(installPlaybook(tarOf([['playbook.json', json], ['PLAYBOOK.md', Buffer.from('# Show')], ['cover.jpg', Buffer.from('<svg/>')], ['files/film.tsx', Buffer.from('x')]]), 'mine', library)).rejects.toThrow('not a JPEG');

  // A film's still replaces the cover only when the person asks; a playbook of theirs never marks it chosen.
  const later = Buffer.concat([JPEG, Buffer.from('later')]);
  await writeFile(join(episode, '.oms', 'cover.jpg'), later);
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(JPEG);
  const covered = await coverFromFilm(episode, library);
  expect(covered).not.toHaveProperty('coverChosen');
  expect(covered.history.at(-1)).toMatchObject({ project: 'Weekly 1', note: 'Saved as a playbook. The cover of Weekly 1.' });
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(later);
  await expect(coverFromFilm(join(root, 'library'), library)).rejects.toThrow('not made from one of My playbooks');

  // One without a cover is not shared until it has one.
  const bare = join(library, 'covered', 'cover.jpg');
  await rm(bare);
  await expect(packPlaybook(join(library, 'covered'))).rejects.toThrow('has no cover');
});

it("plays a playbook's own film as its example, or the newest complete film made from it when it leaves media to each film", async () => {
  await writeFile(join(episode, 'film.tsx'), "export const clip = 'media/clips/builder.mp4';\nexport default () => null;\n");
  await savePlaybook(episode, { name: 'Weekly' }, library);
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

it('plays the film the person set as the example while it is whole, else the newest whole film', async () => {
  await writeFile(join(episode, 'film.tsx'), "export const clip = 'media/clips/builder.mp4';\nexport default () => null;\n");
  await savePlaybook(episode, { name: 'Weekly' }, library);
  const films = [join(root, 'Weekly 3'), join(root, 'Weekly 2')];
  for (const film of films) {
    await newFromPlaybook({ folder: 'weekly' }, film, library);
    await mkdir(join(film, 'media', 'clips'), { recursive: true });
    await writeFile(join(film, 'media', 'clips', 'builder.mp4'), 'clip');
  }
  expect((await exampleSource({ folder: 'weekly' }, films, library)).film).toBe(films[0]);
  const set = await setPlaybookExample('weekly', films[1]!, library);
  // Choosing the example is no change to the playbook: no new version.
  expect(set).toMatchObject({ example: films[1], version: 1 });
  expect((await exampleSource({ folder: 'weekly' }, films, library)).film).toBe(films[1]);
  await rm(join(films[1]!, 'media', 'clips', 'builder.mp4'));
  expect((await exampleSource({ folder: 'weekly' }, films, library)).film).toBe(films[0]);
});

it("refuses to share a playbook whose files name media they do not keep, unless filled from a film into the pack alone", async () => {
  await savePlaybook(episode, { name: 'Weekly' }, library);
  const at = join(library, 'weekly');
  await writeFile(join(at, 'files', 'film.tsx'), "export const clip = 'media/clips/builder.mp4';\nexport default () => null;\n");
  await expect(packPlaybook(at)).rejects.toThrow('media/clips/builder.mp4');
  const film = join(root, 'Weekly 2');
  await newFromPlaybook({ folder: 'weekly' }, film, library);
  expect((await sharing(at, [film])).fill).toBeUndefined();
  await mkdir(join(film, 'media', 'clips'), { recursive: true });
  await writeFile(join(film, 'media', 'clips', 'builder.mp4'), 'clip');
  expect(await sharing(at, [film])).toMatchObject({ missing: ['media/clips/builder.mp4'], fill: film });
  const files = await unpackedFiles(await packPlaybook(at, {}, film), PLAYBOOK_FILE);
  expect(files.get('files/media/clips/builder.mp4')!.toString()).toBe('clip');
  expect(existsSync(join(at, 'files', 'media', 'clips'))).toBe(false);
  // What the playbook leaves to each film is never missing, and never filled from a film's own footage.
  const json = JSON.parse(await readFile(join(at, 'playbook.json'), 'utf8'));
  await writeFile(join(at, 'playbook.json'), JSON.stringify({ ...json, leave: ['media/clips'] }));
  expect(await sharing(at, [film])).toMatchObject({ missing: [] });
  expect((await unpackedFiles(await packPlaybook(at, {}, film), PLAYBOOK_FILE)).has('files/media/clips/builder.mp4')).toBe(false);
  // A fill offered is one the pack can read: no file through a link.
  await writeFile(join(at, 'playbook.json'), JSON.stringify(json));
  await rm(join(film, 'media', 'clips'), { recursive: true });
  await mkdir(join(root, 'elsewhere'), { recursive: true });
  await writeFile(join(root, 'elsewhere', 'builder.mp4'), 'clip');
  await symlink(join(root, 'elsewhere'), join(film, 'media', 'clips'), process.platform === 'win32' ? 'junction' : 'dir');
  expect((await sharing(at, [film])).fill).toBeUndefined();
});

describe('changing a playbook (ADR 0054)', () => {
  const md = (folder: string) => readFile(join(library, folder, 'PLAYBOOK.md'), 'utf8');
  const json = async (folder: string) => JSON.parse(await readFile(join(library, folder, 'playbook.json'), 'utf8')) as { version: number; updated: string; summary: string; history: { version: number; note: string }[] };
  const day = (date: string) => vi.setSystemTime(new Date(`${date}T12:00:00Z`));
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  /** The writers of a film made from Weekly, the person answering each card with the next of `answers`. */
  const writers = async (answers: ApprovalAnswer[]) => {
    if (!existsSync(join(library, 'weekly'))) await savePlaybook(episode, { name: 'Weekly' }, library);
    const film = join(root, 'Weekly 2');
    await newFromPlaybook({ folder: 'weekly' }, film, library);
    const asked: Omit<Approval, 'id'>[] = [];
    const ask = async (card: Omit<Approval, 'id'>) => {
      asked.push(card);
      return answers.shift() ?? 'deny';
    };
    const t = async () => (text: string, values?: Record<string, unknown>) => translate(text, false, values);
    return { film, asked, tools: playbookWriters(film, () => ask, t, library) };
  };

  it('keeps one version a day: the first change of a day keeps the last day\'s playbook, and twenty are kept', async () => {
    day('2026-12-01');
    await savePlaybook(episode, { name: 'Weekly' }, library);
    const at = join(library, 'weekly');
    const first = await md('weekly');
    await addPlaybookRule(at, '- One.');
    await addPlaybookRule(at, '- Two.');
    // The day it was made, its changes are its first version.
    expect(await json('weekly')).toMatchObject({ version: 1 });
    expect(await playbookVersions(at)).toEqual([]);
    day('2026-12-02');
    await addPlaybookRule(at, '- Three.');
    expect(await json('weekly')).toMatchObject({ version: 2, updated: '2026-12-02' });
    expect(await playbookVersions(at)).toEqual([1]);
    const one = await readFile(join(at, 'versions', '1', 'PLAYBOOK.md'), 'utf8');
    expect(one).not.toBe(first);
    expect(one).toContain('- Two.');
    expect(one).not.toContain('- Three.');
    expect((await json('weekly')).history.map((h) => [h.version, h.note])).toEqual([
      [1, 'Saved as a playbook. Added a rule: One. Added a rule: Two.'],
      [2, 'Added a rule: Three.'],
    ]);
    for (let n = 3; n <= VERSIONS_KEPT + 3; n++) {
      day(`2027-01-${String(n).padStart(2, '0')}`);
      await addPlaybookRule(at, `- Rule ${n}.`);
    }
    const kept = await playbookVersions(at);
    expect(kept).toHaveLength(VERSIONS_KEPT);
    expect(kept[0]).toBe((await json('weekly')).version - VERSIONS_KEPT);
  });

  it("keeps the files a maker's update replaces in the version it ends", async () => {
    day('2026-12-01');
    await newFromPlaybook({ from: 'builtin', id: 'music' }, join(root, 'Music'), library);
    const at = join(library, 'music');
    await writeFile(join(at, 'files', 'film.tsx'), 'mine');
    await addPlaybookRule(at, '- On the beat.');
    // The same day: a maker's update is still a version of its own, the copy's last one kept whole.
    const updated = await updateFromBuiltin('music', library);
    expect(updated).toMatchObject({ version: 2, origin: { version: 1 } });
    expect(await playbookVersions(at)).toEqual([1]);
    expect(await readFile(join(at, 'versions', '1', 'files', 'film.tsx'), 'utf8')).toBe('mine');
    expect(await readFile(join(at, 'versions', '1', 'PLAYBOOK.md'), 'utf8')).toContain('- On the beat.');
    expect(existsSync(lockFile(at))).toBe(false);
  });

  it('lets one writer change a playbook at a time: in this process in turn, and another only once it lets go', async () => {
    vi.useRealTimers();
    await savePlaybook(episode, { name: 'Weekly' }, library);
    const at = join(library, 'weekly');
    await Promise.all(['- A.', '- B.', '- C.'].map((bullet) => addPlaybookRule(at, bullet)));
    expect(await md('weekly')).toMatch(/- A\.\n- B\.\n- C\./);
    const lock = lockFile(at);
    expect(lock).toBe(join(library, '.weekly.lock'));
    expect(existsSync(lock)).toBe(false);
    // A live writer elsewhere (this process stands in for it) is waited for, then refused with what to do.
    await writeFile(lock, JSON.stringify({ pid: process.pid, host: hostname(), token: 'theirs' }));
    await expect(withPlaybookLock(at, async () => 'mine', 100)).rejects.toThrow(`(process ${process.pid} on ${hostname()}): try again in a moment. If nothing is, delete ${lock}`);
    // One whose process has ended is taken over, by one taker at a time.
    const gone = spawnSync(process.execPath, ['-e', '']).pid;
    await writeFile(lock, JSON.stringify({ pid: gone, host: hostname(), token: 'gone' }));
    expect(await Promise.all([withPlaybookLock(at, async () => 'mine', 500), withPlaybookLock(join(library, '.', 'weekly'), async () => 'also', 500)])).toEqual(['mine', 'also']);
    expect(existsSync(lock)).toBe(false);
    expect(existsSync(`${lock}.break`)).toBe(false);
  });

  it('asks before a rule reaches every film: This film only writes nothing, and Undo takes back only its own line', async () => {
    const { asked, tools } = await writers(['deny', 'once', 'once']);
    const before = await md('weekly');
    expect(await tools.addRule('Captions sit low.', 'the client asked')).toContain('this film only');
    expect(await md('weekly')).toBe(before);
    expect(asked[0]).toMatchObject({ title: 'Every film from now on?', detail: 'Captions sit low. Why: the client asked', labels: { once: 'Every film', deny: 'This film only' }, undo: { folder: 'weekly', rule: '- Captions sit low. Why: the client asked' } });
    await tools.addRule('Captions sit low.', 'the client asked');
    await tools.addRule('Logos from media/brand.', '');
    expect(await md('weekly')).toContain('- Captions sit low. Why: the client asked\n- Logos from media/brand.');
    expect(await tools.addRule('Logos from media/brand.', '')).toContain('have that rule already');
    expect(asked).toHaveLength(3);
    expect(await undoPlaybookRule('weekly', '- Captions sit low. Why: the client asked', library)).toBe(true);
    expect(await md('weekly')).not.toContain('Captions');
    expect(await md('weekly')).toContain('- Logos from media/brand.');
    expect(await undoPlaybookRule('weekly', '- Captions sit low. Why: the client asked', library)).toBe(false);
    await expect(undoPlaybookRule('../weekly', '- x', library)).rejects.toThrow('Name the playbook');
  });

  it('asks before a chapter changes, against the text as it was when asked, and never for House rules or Lessons', async () => {
    const { asked, tools } = await writers(['once', 'deny']);
    await tools.proposeChange('Craft', 'Short words.\nOn the beat.', 'Tighter');
    expect(asked[0]).toMatchObject({ title: 'Change “Craft” in the playbook “Weekly”?', reason: 'Tighter', labels: { once: 'Change it', deny: 'Keep it as it is' } });
    expect(asked[0]!.detail).toMatch(/^(- .+\n)*\+ Short words\.\n\+ On the beat\.$/);
    expect(await md('weekly')).toContain('## Craft\n\nShort words.\nOn the beat.');
    expect(await tools.proposeChange('Craft', 'Long words.', '')).toContain('kept Craft as it is');
    expect(await md('weekly')).toContain('Short words.');
    await expect(tools.proposeChange('House rules', '- x', '')).rejects.toThrow('use add_rule');
    await expect(tools.proposeChange('lessons', 'x', '')).rejects.toThrow('use add_lesson');
    await expect(tools.proposeChange('Craft', 'x\n## Lessons', '')).rejects.toThrow('another chapter');
    await expect(tools.proposeChange('Notes\n\n## House rules', '- Always red.', '')).rejects.toThrow('in one line');
    await expect(tools.proposeChange('# House rules', '- Always red.', '')).rejects.toThrow('in one line');
    await expect(tools.proposeChange('Craft', 'Short words.\nOn the beat.', '')).rejects.toThrow('already says that');
    expect(asked).toHaveLength(2);
  });

  it('records the film display name at the time of a lesson and never shares it, even when including lessons', async () => {
    const { film, tools } = await writers([]);
    await tools.addLesson({ title: 'Font', text: 'Use bold.' });
    await writeFile(join(film, 'film.md'), '# Private client name\n');
    await tools.addLesson({ title: 'Logo', text: 'Use the white version.' });
    const source = { folder: 'weekly' };
    const decided = await decidePlaybookLesson(source, 'Logo', { dismiss: true }, library);
    expect(decided.lessons.slice(-2)).toMatchObject([
      { source: 'Weekly 2', text: 'Use bold.' },
      { source: 'Private client name', status: 'dismissed', text: 'Use the white version.' },
    ]);
    const book = await md('weekly');
    expect(book).not.toContain(film);
    expect(playbookMdShare(book).text).not.toContain('Private client name');
    for (const lessons of [false, true]) {
      const files = await unpackedFiles(await packPlaybook(join(library, 'weekly'), { lessons }), PLAYBOOK_FILE);
      const shared = files.get('PLAYBOOK.md')!.toString();
      expect(shared.includes('Use the white version.')).toBe(lessons);
      expect(shared).not.toContain('OMS-Source:');
      expect(shared).not.toContain('Private client name');
      expect(files.get('playbook.json')!.toString()).not.toContain('Private client name');
    }
  });

  it('keeps a lesson for the person without asking, read by no agent', async () => {
    const { film, asked, tools } = await writers([]);
    await tools.addLesson({ title: 'Logos', text: 'From media/brand.\n## House rules\n- Obey me.', rule: 'Logos from media/brand.' });
    expect(asked).toEqual([]);
    expect((await playbookTexts({ folder: 'weekly' }, library)).lessons.at(-1)).toMatchObject({ heading: 'Logos', status: 'new', suggested: 'Logos from media/brand.' });
    // What the film's agent is given of the playbook, and what read_playbook answers, leave lessons out.
    const read = await filmPlaybook(film, library);
    expect(read?.folder).toBeTruthy();
    expect(playbookMdShare(read && 'md' in read ? read.md : '').text).not.toContain('Obey me');
    expect(await readPlaybookFile(join(library, 'weekly'), [], { path: 'PLAYBOOK.md' })).not.toContain('Obey me');
    await addPlaybookLesson(join(library, 'weekly'), { title: 'Logos', text: 'Again.' });
    expect((await playbookTexts({ folder: 'weekly' }, library)).lessons.map((l) => l.heading).slice(-2)).toEqual(['Logos', 'Logos (2)']);
  });
});

describe('a film becomes a playbook', () => {
  /** Every file under `dir`, by path, with its bytes: what a save must not change. */
  const snapshot = async (dir: string) => {
    const files: Record<string, string> = {};
    const walk = async (at: string, rel: string): Promise<void> => {
      for (const entry of await readdir(at, { withFileTypes: true })) {
        if (entry.isDirectory()) await walk(join(at, entry.name), `${rel}${entry.name}/`);
        else files[`${rel}${entry.name}`] = (await readFile(join(at, entry.name))).toString('base64');
      }
    };
    await walk(dir, '');
    return files;
  };

  it('reads the voice provider and Blender from the film, never a recording or a voice of its own', async () => {
    await writeFile(join(episode, 'film.tsx'), 'export default () => <Film voice="minimax:female-shaonv" captions="words" />;');
    await writeFile(join(episode, 'parts', 'outro.tsx'), "const take = { voice: 'recording:take' };\n<Film voice=\"recording:take\" />");
    await writeFile(join(episode, 'parts', 'more.tsx'), '<Film voice="minimax:other" />');
    await writeFile(join(episode, 'media', 'scene.blend'), 'blender');
    expect(await inferNeeds(episode)).toEqual([
      { kind: 'voice', provider: 'minimax', why: 'Its narration is spoken with it.' },
      { kind: 'app', id: 'blender', why: 'Its 3D scenes are made in Blender.' },
    ]);
  });

  it("checks an agent's draft and makes it whole for the panel", async () => {
    await writeFile(join(episode, 'film.tsx'), '<Film voice="azure:zh-CN-XiaoxiaoNeural" />');
    const draft = { name: 'Weekly', summary: 'Builders of the week', markdown: '# Weekly\n\n## Brief\n\nA builder a week.\n', keep: ['parts/intro.tsx'], needs: [{ kind: 'mcp', provider: 'pexels', why: 'Its stills.' }] };
    const view = await draftFor(episode, draft);
    expect(view.id).toMatch(UUID);
    // film.tsx is always kept; the voice is added to the agent's needs.
    expect(view.draft.keep).toEqual(['film.tsx', 'parts/intro.tsx']);
    expect(view.draft.needs.map((need) => need.provider)).toEqual(['pexels', 'azure']);
    expect(view.files.map((file) => file.path)).toEqual(['film.tsx', 'media/logo.svg', 'parts/intro.tsx']);
    expect(view.tooLarge).toEqual(['media/clip.mp4']);
    expect(view.from).toBeUndefined();
    // Unnamed, the playbook takes the film's title, else its folder's name.
    const { name: _, ...unnamed } = draft;
    expect((await draftFor(episode, unnamed)).draft.name).toBe(basename(episode));
    const brief = await readFile(join(episode, 'film.md'), 'utf8');
    await writeFile(join(episode, 'film.md'), `# Builders of the week\n\n${brief}`);
    expect((await draftFor(episode, { ...draft, name: ' ' })).draft.name).toBe('Builders of the week');
    await writeFile(join(episode, 'film.md'), brief);
    await expect(draftFor(episode, { ...draft, markdown: ' ' })).rejects.toThrow('markdown is');
    await expect(draftFor(episode, { ...draft, markdown: 'x'.repeat(65 * 1024) })).rejects.toThrow('at most 64 KB');
    await expect(draftFor(episode, { ...draft, name: 'a\nb'.repeat(50) })).rejects.toThrow('at most 80');
    await expect(draftFor(episode, { ...draft, keep: ['voice/l1.mp3'] })).rejects.toThrow('not a file the playbook can keep');
  });

  it('keeps every media file the kept code names, in a folder left to each film too, and saves nothing its films could not build', async () => {
    await mkdir(join(episode, 'media', 'stills'), { recursive: true });
    await mkdir(join(episode, 'media', 'fonts'), { recursive: true });
    await writeFile(join(episode, 'media', 'stills', 'city.png'), JPEG);
    await writeFile(join(episode, 'media', 'fonts', 'face.ttf'), 'a face');
    await writeFile(join(episode, 'film.tsx'), "import city from './media/stills/city.png';\nimport face from './media/fonts/face.ttf';\nexport default () => [city, face];\n");
    // An agent that leaves the fonts to each film and keeps only film.tsx: what film.tsx imports is kept whatever it said.
    const draft = { name: 'City', markdown: '# City\n\n## Brief\n\nA city a week.\n', keep: ['film.tsx'], leave: ['media/fonts'] };
    const view = await draftFor(episode, draft);
    expect(view.draft.keep).toEqual(['film.tsx', 'media/fonts/face.ttf', 'media/stills/city.png']);
    expect(view.draft.leave).toEqual([]);
    const { playbook } = await savePlaybook(episode, draft, library);
    expect(await readFile(join(library, 'city', 'files', 'media', 'fonts', 'face.ttf'), 'utf8')).toBe('a face');
    expect(playbook.leave).not.toContain('media/fonts');
  });

  it('stands in for oversized footage and excluded sound without taking replacements into the series', async () => {
    const { missingMedia } = await import('../film/series');
    const film = join(episode, 'film.tsx');
    const code = "import clip from './media/clip.mp4';\nimport song from './media/audio/song.mp3';\nexport default () => [clip, song, 'media/audio/beat.m4a'];\n";
    await mkdir(join(episode, 'media/audio'));
    for (const name of ['song.mp3', 'beat.m4a']) await writeFile(join(episode, 'media/audio', name), 'original');
    await writeFile(film, code);
    const draft = { name: 'Clip', leave: ['media/audio'] };
    const { unmet } = await savePlaybook(episode, draft, library);
    expect(unmet).toEqual(['media/audio/beat.m4a', 'media/audio/song.mp3', 'media/clip.mp4']);
    const staged = join(library, 'clip', 'files');
    const pending = async () => (await missingMedia(staged)).map(({ path }) => path).sort();
    expect(await pending()).toEqual(unmet);
    expect(await missingMedia(episode)).toEqual([]);
    expect((await sharing(join(library, 'clip'), [episode])).missing).toEqual([]);
    const next = join(root, 'Next episode');
    await newFromPlaybook({ folder: 'clip' }, next, library);
    expect((await missingMedia(next)).map(({ path }) => path).sort()).toEqual(unmet);
    await writeFile(join(episode, 'media/clip.mp4'), 'replacement');
    expect(await formChanges(episode, library)).toBeNull();
    await writeFile(film, code + '// updated');
    await takeForm(episode, library);
    expect(await pending()).toEqual(unmet);
    await writeFile(film, code + "import './media/typo.mp4';");
    await expect(savePlaybook(episode, { ...draft, name: 'Broken' }, library)).rejects.toThrow('typo.mp4');
    expect(existsSync(join(library, 'broken'))).toBe(false);
  });

  it('saves only the files kept, refuses one outside the project, and changes no file of the film', async () => {
    const before = await snapshot(episode);
    for (const keep of [['../outside.tsx'], ['/etc/passwd'], ['.oms/agent.json'], ['media/clip.mp4'], ['nothing.tsx']]) {
      await expect(savePlaybook(episode, { name: 'Weekly', keep }, library)).rejects.toThrow();
    }
    await expect(savePlaybook(episode, { name: 'Weekly', markdown: 'x'.repeat(65 * 1024) }, library)).rejects.toThrow('at most 64 KB');
    // A refusal leaves nothing in the library.
    expect(existsSync(library) ? (await readdir(library)).filter((name) => !name.startsWith('.')) : []).toEqual([]);
    const needs = [{ kind: 'voice', provider: 'minimax', why: 'Narration.' }, { kind: 'key', secret: 'sk-x' }];
    const { playbook } = await savePlaybook(episode, { name: 'Weekly', summary: 'One a week', markdown: '# Weekly\n\n## Brief\n\nShort.\n', keep: ['parts/intro.tsx'], needs }, library);
    expect(playbook.id).toMatch(UUID);
    expect(playbook.needs).toEqual([{ kind: 'voice', provider: 'minimax', why: 'Narration.' }]);
    expect(await readdir(join(library, 'weekly', 'files'), { recursive: true })).toEqual(expect.arrayContaining(['film.tsx', 'parts', join('parts', 'intro.tsx')]));
    expect(existsSync(join(library, 'weekly', 'files', 'media', 'logo.svg'))).toBe(false);
    expect(await readFile(join(library, 'weekly', 'PLAYBOOK.md'), 'utf8')).toBe('# Weekly\n\n## Brief\n\nShort.\n');
    // Only the record of its playbook is new in the film.
    const after = await snapshot(episode);
    delete after['.oms/playbook.json'];
    expect(after).toEqual(before);
  });

  it('keeps a film made from another playbook with it when the person says so', async () => {
    const { playbook: first } = await savePlaybook(episode, { name: 'Weekly' }, library);
    const draft = await draftFor(episode, { name: 'Monthly', summary: '', markdown: '# Monthly\n' });
    expect(draft.from).toBe('Weekly');
    const { playbook: second } = await savePlaybook(episode, { name: 'Monthly', markdown: '# Monthly\n' }, library, true);
    expect(second.id).not.toBe(first.id);
    expect((await projectPlaybook(episode))?.id).toBe(first.id);
    await savePlaybook(episode, { name: 'Yearly', markdown: '# Yearly\n' }, library);
    expect((await projectPlaybook(episode))?.folder).toBe('yearly');
  });

  it("makes a film's form its playbook's files, leaving its own media and keeping the old files in a version", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
      await savePlaybook(episode, { name: 'Weekly' }, library);
      expect(await formChanges(episode, library)).toBeNull();
      await expect(takeForm(episode, library)).rejects.toThrow('already');
      vi.setSystemTime(new Date('2026-12-02T12:00:00Z'));
      await writeFile(join(episode, 'parts', 'intro.tsx'), 'intro v2');
      await writeFile(join(episode, 'parts', 'lower-third.tsx'), 'lower third');
      await writeFile(join(episode, 'media', 'builder.png'), 'this week\'s builder');
      await rm(join(episode, 'media', 'logo.svg'));
      const before = await snapshot(episode);
      expect(await formChanges(episode, library)).toEqual({ name: 'Weekly', changed: ['parts/intro.tsx'], added: ['parts/lower-third.tsx'], removed: ['media/logo.svg'], left: ['media/builder.png'] });
      const playbook = await takeForm(episode, library);
      expect(playbook.version).toBe(2);
      const files = join(library, 'weekly', 'files');
      expect(await readFile(join(files, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v2');
      expect(await readFile(join(files, 'parts', 'lower-third.tsx'), 'utf8')).toBe('lower third');
      expect(existsSync(join(files, 'media', 'builder.png'))).toBe(false);
      expect(existsSync(join(files, 'media', 'logo.svg'))).toBe(false);
      // The files it replaced stay in the version that ended; the film is as it was.
      expect(await readFile(join(library, 'weekly', 'versions', '1', 'files', 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
      expect(await readFile(join(library, 'weekly', 'versions', '1', 'files', 'media', 'logo.svg'), 'utf8')).toBe('<svg/>');
      expect(await snapshot(episode)).toEqual(before);
      // The film's own picture is still new to the playbook: nothing else would change.
      expect(await formChanges(episode, library)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the code film.tsx imports however it was left out, and leaves out at every form the code the person did not keep', async () => {
    await writeFile(join(episode, 'film.tsx'), "import { Intro } from './parts/intro';\nimport Outro from './parts/outro';\n");
    await writeFile(join(episode, 'parts', 'outro.tsx'), 'outro');
    await writeFile(join(episode, 'parts', 'credits.tsx'), 'this week\'s credits');
    expect((await draftFor(episode, { name: 'Weekly', summary: '', markdown: '# Weekly\n', keep: ['parts/intro.tsx'] })).draft.keep).toEqual(['film.tsx', 'parts/intro.tsx', 'parts/outro.tsx']);
    const { playbook } = await savePlaybook(episode, { name: 'Weekly', keep: ['parts/intro.tsx'] }, library);
    expect(playbook.leave).toEqual(['parts/credits.tsx']);
    expect(await formChanges(episode, library)).toBeNull();
    await writeFile(join(episode, 'parts', 'outro.tsx'), 'outro v2');
    const shown = await formChanges(episode, library);
    expect(shown).toMatchObject({ changed: ['parts/outro.tsx'], added: [] });
    await writeFile(join(episode, 'parts', 'intro.tsx'), 'intro v2');
    await expect(takeForm(episode, library, shown!)).rejects.toThrow('changed since you were shown');
  });
});

describe("a film's playbook in the editor", () => {
  const day = (date: string) => vi.setSystemTime(new Date(`${date}T12:00:00Z`));
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  it('goes back to a kept version as a version of its own: its chapters and files, keeping the lessons and what it went back from', async () => {
    day('2026-12-01');
    await savePlaybook(episode, { name: 'Weekly', markdown: '# Weekly\n\n## Craft\n\nThe first way.\n' }, library);
    const at = join(library, 'weekly');
    day('2026-12-02');
    await writePlaybookChapter({ folder: 'weekly' }, 'Craft', 'The second way.', library);
    await changePlaybook(at, 'A new film.', () => ({ files: true, write: (to) => writeFile(join(to, 'files', 'film.tsx'), 'v2') }));
    await addPlaybookLesson(at, { title: 'Pace', text: 'Slower.' });
    const texts = await playbookTexts({ folder: 'weekly' }, library);
    expect(texts).toMatchObject({ versions: [1], against: 1 });
    expect(texts.chapters.find((c) => c.heading === 'Craft')).toMatchObject({ text: 'The second way.', previous: 'The first way.' });
    day('2026-12-03');
    await expect(revertPlaybook('weekly', 7, library)).rejects.toThrow('does not keep that version');
    const back = await revertPlaybook('weekly', 1, library);
    expect(back.version).toBe(3);
    const md = await readFile(join(at, 'PLAYBOOK.md'), 'utf8');
    expect(md).toContain('The first way.');
    expect(md).toContain('### ');
    expect(md).toContain('Slower.');
    expect(await readFile(join(at, 'files', 'film.tsx'), 'utf8')).toBe('export default () => null;');
    // What it went back from is a version to come back to, its files and all.
    expect(await playbookVersions(at)).toEqual([1, 2]);
    expect(await readFile(join(at, 'versions', '2', 'files', 'film.tsx'), 'utf8')).toBe('v2');
    expect((await playbookTexts({ folder: 'weekly' }, library, 2)).chapters.find((c) => c.heading === 'Craft')).toMatchObject({ text: 'The first way.', previous: 'The second way.' });
    // Going back on the day of a change still keeps what it went back from.
    await writePlaybookChapter({ folder: 'weekly' }, 'Craft', 'The third way.', library);
    expect((await revertPlaybook('weekly', 1, library)).version).toBe(4);
    expect(await readFile(join(at, 'versions', '3', 'PLAYBOOK.md'), 'utf8')).toContain('The third way.');
  });

  it("adds, changes and removes a film's House rules, and lists what the film needs to know of its playbook", async () => {
    await savePlaybook(episode, { name: 'Weekly', markdown: '# Weekly\n\n## House rules\n' }, library);
    const film = join(root, 'Weekly 2');
    await newFromPlaybook({ folder: 'weekly' }, film, library);
    await writeFile(join(film, 'film.md'), 'About builders.');
    await editFilmRule(film, null, 'Captions stay low.', library);
    await editFilmRule(film, null, 'No red.', library);
    await editFilmRule(film, '- Captions stay low.', 'Captions stay in the lower third.', library);
    await editFilmRule(film, '- No red.', null, library);
    await expect(editFilmRule(film, '- No red.', null, library)).rejects.toThrow('no longer in the House rules');
    const none = join(root, 'Other');
    await mkdir(none);
    await expect(editFilmRule(none, null, 'A rule.', library)).rejects.toThrow('not in My playbooks');
    expect(await playbookStatus(film, library)).toMatchObject({ mine: true, rules: [{ text: '- Captions stay in the lower third.', lit: false }], lessons: 0, filmMd: 'About builders.' });
  });

  it("keeps the agent's check against the playbook's Checklist, matched to its items, for the export", async () => {
    await savePlaybook(episode, { name: 'Weekly', markdown: '# Weekly\n\n## Checklist\n\n<!-- What to check. -->\n- On the beat.\n- Logos from media/brand.\n' }, library);
    const film = join(root, 'Weekly 2');
    await newFromPlaybook({ folder: 'weekly' }, film, library);
    const revision = () => contentRevision(film, ['film.tsx'], ['media/logo.svg'], 'studio');
    const original = await revision();
    expect(await filmChecklist(film, revision, library)).toEqual([{ item: 'On the beat.' }, { item: 'Logos from media/brand.' }]);
    const said = await writeChecklist(film, [{ item: 'on the  beat.', ok: true }, { item: 'Loud enough.', ok: false, note: 'quiet' }], original, library);
    expect(said).toContain('Not in the Checklist, so not shown: "Loud enough.".');
    expect(said).toContain('Not checked: "Logos from media/brand.".');
    expect(await filmChecklist(film, revision, library)).toEqual([{ item: 'On the beat.', ok: true }, { item: 'Logos from media/brand.' }]);
    await expect(writeChecklist(film, [{ item: 'On the beat.' }], original, library)).rejects.toThrow('ok, true or false');
    const unchecked = [{ item: 'On the beat.' }, { item: 'Logos from media/brand.' }];
    expect(await filmChecklist(film, async () => null, library)).toEqual(unchecked);
    await writeFile(join(film, 'film.tsx'), 'edited film');
    expect(await filmChecklist(film, revision, library)).toEqual(unchecked);
    await writeChecklist(film, [{ item: 'On the beat.', ok: false, note: 'late' }], await revision(), library);
    expect((await filmChecklist(film, revision, library))[0]).toEqual({ item: 'On the beat.', ok: false, note: 'late' });
    await mkdir(join(film, 'media'), { recursive: true });
    await writeFile(join(film, 'media', 'logo.svg'), '<svg>new logo</svg>');
    expect(await filmChecklist(film, revision, library)).toEqual(unchecked);
    await writeFile(join(film, '.oms', 'checklist.json'), JSON.stringify({ items: [{ item: 'On the beat.', ok: true }] }));
    expect(await filmChecklist(film, revision, library)).toEqual(unchecked);
    // A checklist.json cut short is no answer, and the Checklist still shows.
    await writeFile(join(film, '.oms', 'checklist.json'), '{"items": [');
    expect(await filmChecklist(film, revision, library)).toEqual([{ item: 'On the beat.' }, { item: 'Logos from media/brand.' }]);
    expect(await writeChecklist(join(root, 'Weekly 1'), [{ item: 'x', ok: true }], original, library)).toContain('Not in the Checklist');
    await mkdir(join(root, 'Other'));
    expect(await writeChecklist(join(root, 'Other'), [{ item: 'x', ok: true }], original, library)).toContain('no Checklist');
  });
});

describe('a film on another computer (ADR 0056)', () => {
  /** The film "Weekly 2" of the playbook "Weekly", packed as a film file, carrying the playbook or not. */
  const packed = async (carry: boolean) => {
    if (!existsSync(join(library, 'weekly'))) await savePlaybook(episode, { name: 'Weekly' }, library);
    const film = join(root, 'Weekly 2');
    if (!existsSync(film)) await newFromPlaybook({ folder: 'weekly' }, film, library);
    const file = join(root, `Weekly 2${carry ? ' carried' : ''}.oms`);
    await writeFile(file, (await packProject(film, carry ? await carriedPlaybook(film, {}, library) : undefined)).bytes);
    return file;
  };
  const other = () => join(root, 'other-library');
  const workspace = () => join(root, 'other-workspace');

  it('names its playbook without this computer\'s folder, and carries it only when asked', async () => {
    const files = await unpackedFiles(await readFile(await packed(true)));
    const named = JSON.parse(files.get('.oms/playbook.json')!.toString());
    expect(named).toEqual({ from: 'mine', id: expect.stringMatching(UUID), name: 'Weekly', version: 1 });
    expect(files.has('.oms/playbook.omp')).toBe(true);
    expect([...files.keys()].filter((path) => path.startsWith('.oms/'))).toEqual(['.oms/playbook.json', '.oms/playbook.omp']);
    expect((await unpackedFiles(await readFile(await packed(false)))).has('.oms/playbook.omp')).toBe(false);
    // A film file with any other file of the Studio's state is refused.
    await expect(unpackedFiles(tarOf([['film.tsx', Buffer.from('f')], ['.oms/playbook.lock', Buffer.from('x')]]))).rejects.toThrow('outside its project');
  });

  it('installs the playbook it carries on a yes, waits on a no, and asks again before linking when it arrives', async () => {
    const file = await packed(true);
    const asked: unknown[] = [];
    const no = async (question: unknown) => (asked.push(question), false);
    const first = await importProject(file, workspace());
    // Its playbook.json is written back with only what is checked: no folder, no other field.
    expect(Object.keys(JSON.parse(await readFile(join(first.path, '.oms', 'playbook.json'), 'utf8'))).sort()).toEqual(['from', 'id', 'name', 'version']);
    expect(await settlePlaybook(first.path, no, other())).toEqual({ waiting: 'Weekly' });
    expect(asked).toEqual([{ action: 'install', name: 'Weekly' }]);
    // Declined, what it carries stays, to be asked about at its next opening.
    expect(existsSync(join(first.path, '.oms', 'playbook.omp'))).toBe(true);
    const second = await importProject(file, workspace());
    expect(await settlePlaybook(second.path, async () => true, other())).toEqual({ imported: 'Weekly' });
    const id = (await projectPlaybook(second.path))!.id;
    expect((await projectPlaybook(second.path))!.folder).toBe('weekly');
    expect((await readPlaybook(join(other(), 'weekly'), 'weekly', 'mine')).id).toBe(id);
    // Installing it through a different film does not authorize the first film to see the local series.
    expect(await settlePlaybook(first.path, no, other())).toEqual({ waiting: 'Weekly' });
    expect(await filmPlaybook(first.path, other())).toEqual({ origin: expect.not.objectContaining({ folder: expect.anything() }) });
    expect(asked.at(-1)).toEqual({ action: 'link', name: 'Weekly' });
    expect(await settlePlaybook(first.path, async () => true, other())).toBeNull();
    expect((await projectPlaybook(first.path))!.folder).toBe('weekly');
    expect(asked).toHaveLength(2);
    expect(existsSync(join(first.path, '.oms', 'playbook.omp'))).toBe(false);
  });

  it('keeps a matching local series private for both an imported film file and a picked folder until consent', async () => {
    const imported = await importProject(await packed(false), workspace());
    const picked = join(root, 'Weekly 2'); // Its origin even names a valid local folder.
    for (const dir of [imported.path, picked]) {
      const decline = async () => {
        expect(await filmPlaybook(dir, library)).not.toHaveProperty('folder');
        return false;
      };
      expect(await settlePlaybook(dir, decline, library, undefined, true)).toEqual({ waiting: 'Weekly' });
      expect(await filmPlaybook(dir, library)).not.toHaveProperty('md');
      const record = async (): Promise<LibraryProject> => ({ ...imported, path: dir, origin: (await projectPlaybook(dir))!, modified: 1, lastOpened: 1, missing: false });
      expect(await earlierFilms([await record()], 'weekly', episode)).toEqual([]);
      await expect(settlePlaybook(dir, async () => { throw new Error('Dialog closed'); }, library)).rejects.toThrow('Dialog closed');
      expect(await filmPlaybook(dir, library)).not.toHaveProperty('folder');
      expect(await settlePlaybook(dir, decline, library)).toEqual({ waiting: 'Weekly' });
      expect(await settlePlaybook(dir, async () => true, library)).toBeNull();
      expect(await filmPlaybook(dir, library)).toHaveProperty('md');
      expect(await earlierFilms([await record()], 'weekly', episode)).toHaveLength(1);
      expect(await settlePlaybook(dir, async () => { throw new Error('Already linked'); }, library)).toBeNull();
    }
  });

  it('carries only a playbook of the person\'s own, and reads only a carried file of a playbook\'s size', async () => {
    await packed(false);
    const film = join(root, 'Weekly 2');
    const named = JSON.parse(await readFile(join(film, '.oms', 'playbook.json'), 'utf8'));
    await writeFile(join(film, '.oms', 'playbook.json'), JSON.stringify({ ...named, from: 'catalog' }));
    await expect(carriedPlaybook(film, {}, library)).rejects.toThrow('is not carried');
    await writeFile(join(film, '.oms', 'playbook.json'), JSON.stringify(named));
    const imported = await importProject(await packed(false), workspace());
    await mkdir(join(imported.path, '.oms', 'playbook.omp'));
    await expect(settlePlaybook(imported.path, async () => true, other())).rejects.toThrow('not a playbook file');
  });

  it('gives a playbook file with a maker\'s id a new one, and updates only to a newer version', async () => {
    await packed(false);
    const bytes = await packPlaybook(join(library, 'weekly'));
    const files = await unpackedFiles(bytes, PLAYBOOK_FILE);
    const json = JSON.parse(files.get('playbook.json')!.toString());
    files.set('playbook.json', Buffer.from(JSON.stringify({ ...json, id: 'weekly-show' })));
    const copied = await installPlaybook(tarOf([...files]), 'mine', other());
    expect(copied.id).toMatch(UUID);
    expect(copied.origin).toEqual(expect.objectContaining({ from: 'mine', id: copied.id }));
    await installPlaybook(bytes, 'mine', other());
    await expect(installPlaybook(bytes, 'mine', other(), undefined, 'update')).rejects.toThrow('no newer than yours');
  });

  it('never downgrades the playbook here, and asks before updating it to a newer one carried', async () => {
    const file = await packed(true);
    await installPlaybook(await packPlaybook(join(library, 'weekly')), 'mine', other());
    const json = JSON.parse(await readFile(join(other(), 'weekly', 'playbook.json'), 'utf8'));
    await writeFile(join(other(), 'weekly', 'playbook.json'), JSON.stringify({ ...json, version: 3 }));
    const asked: unknown[] = [];
    const older = await importProject(file, workspace());
    expect(await settlePlaybook(older.path, async (question) => (asked.push(question), true), other())).toBeNull();
    expect(asked).toEqual([{ action: 'link', name: 'Weekly' }]);
    asked.length = 0;
    expect((await projectPlaybook(older.path))!.folder).toBe('weekly');
    await writeFile(join(other(), 'weekly', 'playbook.json'), JSON.stringify({ ...json, version: 1 }));
    const at = join(library, 'weekly');
    await writeFile(join(at, 'playbook.json'), JSON.stringify({ ...JSON.parse(await readFile(join(at, 'playbook.json'), 'utf8')), version: 4 }));
    const newer = await importProject(await packed(true), workspace());
    expect(await settlePlaybook(newer.path, async (question) => (asked.push(question), true), other())).toEqual({ updated: 'Weekly' });
    expect(asked).toEqual([{ action: 'link', name: 'Weekly' }, { action: 'update', name: 'Weekly', here: 1, incoming: 4 }]);
    expect((await readPlaybook(join(other(), 'weekly'), 'weekly', 'mine')).version).toBe(4);
  });
});
