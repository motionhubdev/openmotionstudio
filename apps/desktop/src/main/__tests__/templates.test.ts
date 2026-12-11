import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tarOf, unpackedFiles } from '../oms-file';
import { TEMPLATE_FILE, builtinFolder, exampleSource, installTemplate, listTemplates, readTemplate, settleTemplate, newFromTemplate, packTemplate, projectTemplate, replacedByUpdate, saveTemplate, templateChanges, templateFrom, templateSlug, templateTexts, tooNew, updateFromBuiltin, updateTemplate, writeTemplateCover, writeTemplateChapter, decideTemplateLesson } from '../templates';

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

/** Adds a lesson at the end of a project's handbook, as an agent does. */
const learn = async (dir: string, heading: string, text: string) => {
  const handbook = await readFile(join(dir, 'HANDBOOK.md'), 'utf8').catch(() => '');
  await writeFile(join(dir, 'HANDBOOK.md'), `${handbook}${handbook.includes('## Lessons') ? '' : '\n## Lessons\n'}\n### ${heading}\n\n${text}\n`);
};

it('names a template by a slug of its name', () => {
  expect(templateSlug('AwesomeBuilders Weekly')).toBe('awesomebuilders-weekly');
  expect(templateSlug('每周 精选')).toBe('每周-精选');
  expect(() => templateSlug(' !! ')).toThrow('a letter or a digit');
});

it("saves an episode as a template of what every episode shares, and starts the next from it", async () => {
  const { template, left } = await saveTemplate(episode, 'AwesomeBuilders Weekly', 'Builders of the week', library);
  expect(template).toMatchObject({ folder: 'awesomebuilders-weekly', version: 1, summary: 'Builders of the week', origin: { from: 'mine', id: 'awesomebuilders-weekly', version: 1 } });
  expect(left).toEqual(['media/clip.mp4']);
  // The Studio's state, voices, renders, the brief and footage stay with the episode.
  const kept = join(library, 'awesomebuilders-weekly', 'files');
  expect(await readFile(join(kept, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
  for (const gone of ['.oms', 'voice', 'Weekly 1.mp4', 'film.md', 'media/clip.mp4']) await expect(readFile(join(kept, gone))).rejects.toThrow();
  // The episode gets the template's scaffold and counts as made from it.
  expect(await readFile(join(episode, 'HANDBOOK.md'), 'utf8')).toContain('## Checklist');
  expect(await projectTemplate(episode)).toEqual({ from: 'mine', id: 'awesomebuilders-weekly', version: 1, folder: 'awesomebuilders-weekly' });
  await expect(saveTemplate(episode, 'AwesomeBuilders Weekly', '', library)).rejects.toThrow('is there already');

  const next = join(root, 'Weekly 2');
  await newFromTemplate({ folder: 'awesomebuilders-weekly' }, next, library);
  expect(await readFile(join(next, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
  expect(await readFile(join(next, 'HANDBOOK.md'), 'utf8')).toContain('## Checklist');
  expect(await projectTemplate(next)).toEqual({ from: 'mine', id: 'awesomebuilders-weekly', version: 1, folder: 'awesomebuilders-weekly' });
  expect(await readFile(join(next, '.gitignore'), 'utf8')).toContain('.oms/');
  await expect(newFromTemplate({ folder: 'awesomebuilders-weekly' }, next, library)).rejects.toThrow('not empty');
  await expect(newFromTemplate({ folder: 'nope' }, join(root, 'x'), library)).rejects.toThrow('No template is called "nope": awesomebuilders-weekly, kinetic');
});

it('leaves the folders a series names to each episode, now and at every update', async () => {
  await mkdir(join(episode, 'media', 'clips'), { recursive: true });
  await writeFile(join(episode, 'media', 'clips', 'builder.mp4'), 'a builder\'s clip');
  await writeFile(join(episode, 'clips.ts'), "import clip from './media/clips/builder.mp4';\nexport default clip;\n");
  await expect(saveTemplate(episode, 'Weekly', '', library, ['media/clip'])).rejects.toThrow('names nothing in the project');
  const { template, unmet } = await saveTemplate(episode, 'Weekly', '', library, ['media/clips/']);
  expect(template.leave).toEqual(['media/clips']);
  expect(unmet).toEqual(['media/clips/builder.mp4']);
  await expect(readFile(join(library, 'weekly', 'files', 'media', 'clips', 'builder.mp4'))).rejects.toThrow();
  expect(await readFile(join(library, 'weekly', 'files', 'media', 'logo.svg'), 'utf8')).toBe('<svg/>');
  await expect(updateTemplate(episode, 'clips', ['media/clips/builder.mp4'], library)).rejects.toThrow('leaves to each episode');
  expect((await templateChanges(episode, library))!.files).not.toContain('media/clips/builder.mp4');
});

it("carries an episode's lessons and chosen files back, as the template's next version", async () => {
  await saveTemplate(episode, 'Weekly', '', library);
  const next = join(root, 'Weekly 2');
  await newFromTemplate({ folder: 'weekly' }, next, library);
  await writeFile(join(next, 'HANDBOOK.md'), '# Weekly\n\n## Checklist\n\n- Check every clip loops.\n');
  await learn(next, '2026-12-10 — Loops', 'A clip that does not loop shows its seam.');
  await writeFile(join(next, 'parts', 'intro.tsx'), 'intro v2');
  await writeFile(join(next, 'parts', 'outro.tsx'), 'outro');
  expect(await templateChanges(next, library)).toMatchObject({ lessons: 1, chapters: true, files: ['parts/intro.tsx', 'parts/outro.tsx'] });
  await expect(updateTemplate(next, 'Loops', ['../secret.txt'], library)).rejects.toThrow('not a file in the project');
  await expect(updateTemplate(next, 'Loops', ['.oms/agent.json'], library)).rejects.toThrow('not a file in the project');
  await expect(updateTemplate(next, ' ', [], library)).rejects.toThrow('in a line');
  const updated = await updateTemplate(next, 'Loops checked; a better intro', ['parts/intro.tsx'], library);
  expect(updated.version).toBe(2);
  expect(updated.history.at(-1)).toMatchObject({ version: 2, project: 'Weekly 2', note: 'Loops checked; a better intro' });
  const third = join(root, 'Weekly 3');
  await newFromTemplate({ folder: 'weekly' }, third, library);
  expect(await readFile(join(third, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v2');
  expect(await readFile(join(third, 'HANDBOOK.md'), 'utf8')).toMatch(/Check every clip loops[\s\S]*shows its seam/);
  // Not carried back, so not in the template.
  await expect(readFile(join(third, 'parts', 'outro.tsx'))).rejects.toThrow();
  expect((await listTemplates(library)).map((t) => [t.folder, t.version])).toEqual([['weekly', 2]]);
  // The page compares the handbook with the one it had before version 2.
  const texts = await templateTexts({ folder: 'weekly' }, library);
  expect(texts.chapters.find((c) => c.heading === 'Checklist')).toMatchObject({ text: '- Check every clip loops.', previous: expect.stringContaining('What every film is checked for') });
  expect(texts.lessons[0]!.changed).toBe(true);
  await expect(updateTemplate(join(root, 'library'), 'x', [], library)).rejects.toThrow('not made from a template');
});

it('copies a built-in template into My templates for its first film, which carries its handbook back there', async () => {
  const film = join(root, 'Kinetic');
  await newFromTemplate({ from: 'builtin', id: 'kinetic' }, film, library);
  const method = await readFile(join(builtinFolder('kinetic'), 'HANDBOOK.md'), 'utf8');
  await writeFile(join(film, 'HANDBOOK.md'), method.replace('## Craft\n', '## Craft\n\nmy own method\n'));
  await learn(film, '2026-12-10 — Short words', 'One syllable reads on a half beat.');
  expect(await projectTemplate(film)).toEqual({ from: 'builtin', id: 'kinetic', version: 1, folder: 'kinetic' });
  expect(await templateChanges(film, library)).toMatchObject({ template: { place: 'mine', origin: { from: 'builtin' } }, lessons: 1, chapters: true, files: [] });
  const updated = await updateTemplate(film, 'Short words', [], library);
  // Its maker's version stays; the history says what this film taught.
  expect(updated).toMatchObject({ place: 'mine', folder: 'kinetic', version: 1, origin: { from: 'builtin', id: 'kinetic', version: 1 } });
  expect(updated.history.map((h) => h.note)).toEqual(['Copied from the built-in template.', 'Short words']);
  // The film's chapters and its lesson go back; the maker's text of its version is kept to merge the next one against.
  const copy = await readFile(join(library, 'kinetic', 'HANDBOOK.md'), 'utf8');
  expect(copy).toContain('my own method');
  expect(copy).toContain('### 2026-12-10 — Short words');
  expect(await readFile(join(library, 'kinetic', 'HANDBOOK.maker.md'), 'utf8')).toBe(method);
  expect(await readFile(join(library, 'kinetic', 'HANDBOOK.previous.md'), 'utf8')).toBe(method);
  expect(await projectTemplate(film)).toEqual({ from: 'builtin', id: 'kinetic', version: 1, folder: 'kinetic' });
  // The next film starts from My templates' copy, lessons and all; the built-in template is unchanged.
  const next = join(root, 'Kinetic 2');
  await newFromTemplate({ folder: 'kinetic' }, next, library);
  expect(await readFile(join(next, 'HANDBOOK.md'), 'utf8')).toContain('half beat');
  expect(await readFile(join(builtinFolder('kinetic'), 'HANDBOOK.md'), 'utf8')).toBe(method);
  // A film started from the built-in template again starts from the copy, lessons and all, and goes back to it.
  const other = join(root, 'Kinetic 3');
  await newFromTemplate({ from: 'builtin', id: 'kinetic' }, other, library);
  expect(await projectTemplate(other)).toEqual({ from: 'builtin', id: 'kinetic', version: 1, folder: 'kinetic' });
  expect(await readFile(join(other, 'HANDBOOK.md'), 'utf8')).toContain('half beat');
  await learn(other, '2026-12-11 — Another', 'x');
  expect((await updateTemplate(other, 'Another', [], library)).folder).toBe('kinetic');
  expect(await readFile(join(library, 'kinetic', 'HANDBOOK.md'), 'utf8')).toMatch(/half beat[\s\S]*Another/);
  expect((await listTemplates(library)).map((t) => t.folder)).toEqual(['kinetic']);
});

it('takes a project\'s template from outside My templates in, and drops one that is nowhere', async () => {
  const origin = (record: object) => writeFile(join(episode, '.oms', 'template.json'), JSON.stringify(record));
  // A built-in template the project names without a copy: copied in, and the project pointed at the copy.
  await origin({ from: 'builtin', id: 'kinetic', version: 1 });
  expect(await settleTemplate(episode, library)).toEqual({ imported: 'Kinetic type' });
  expect(await projectTemplate(episode)).toEqual({ from: 'builtin', id: 'kinetic', version: 1, folder: 'kinetic' });
  expect(await settleTemplate(episode, library)).toBeNull();
  // A series of 0046 still in ~/.oms/series/ (beside the library): copied in as the person's own.
  const series = join(dirname(library), 'series', 'weekly');
  await mkdir(join(series, 'files'), { recursive: true });
  await writeFile(join(series, 'template.json'), JSON.stringify({ name: 'Weekly', version: 2 }));
  await writeFile(join(series, 'SERIES.md'), '# Weekly');
  await origin({ template: 'weekly', version: 2 });
  expect(await settleTemplate(episode, library)).toEqual({ imported: 'Weekly' });
  expect(await projectTemplate(episode)).toEqual({ from: 'mine', id: 'weekly', version: 2, folder: 'weekly' });
  expect((await readTemplate(join(library, 'weekly'), 'weekly', 'mine')).origin).toEqual({ from: 'mine', id: 'weekly', version: 2 });
  expect(await readFile(join(series, 'SERIES.md'), 'utf8')).toBe('# Weekly');
  // One that is nowhere: the project no longer names it, and keeps its files.
  await origin({ from: 'mine', id: 'gone', version: 1, folder: 'gone' });
  expect(await settleTemplate(episode, library)).toEqual({ dropped: 'gone' });
  expect(await projectTemplate(episode)).toBeNull();
  expect(await readFile(join(episode, 'film.tsx'), 'utf8')).toBeTruthy();
});

it('reads a template and a project record of 0046 as the person\'s own', async () => {
  expect(templateFrom({ name: 'Weekly', description: 'old', version: 3 }, 'weekly', 'mine')).toMatchObject({ id: 'weekly', summary: 'old', origin: { from: 'mine', id: 'weekly', version: 3 } });
  await writeFile(join(episode, '.oms', 'template.json'), JSON.stringify({ template: 'weekly', version: 2 }));
  expect(await projectTemplate(episode)).toEqual({ from: 'mine', id: 'weekly', version: 2, folder: 'weekly' });
});

it('refuses a template newer than the Studio', () => {
  expect(tooNew(undefined, '0.3.0')).toBe(false);
  expect(tooNew('0.3.0', '0.3.0')).toBe(false);
  expect(tooNew('0.10.0', '0.9.4')).toBe(true);
  expect(tooNew('0.3.1', '0.4.0')).toBe(false);
});

describe('a template file (.omt)', () => {
  it('packs the same bytes every time, its handbook whole but without its history, and installs as one of their own', async () => {
    // An episode of an earlier Studio: its handbook is built from its SERIES.md and LESSONS.md.
    await writeFile(join(episode, 'SERIES.md'), '# Weekly\n\nThe method.\n');
    await writeFile(join(episode, 'LESSONS.md'), '## 2026-12-10 — Private\n\nmine\n');
    await saveTemplate(episode, 'Weekly', 'A weekly show', library);
    expect(await readFile(join(episode, 'SERIES.md'), 'utf8')).toBe('# Weekly\n\nThe method.\n');
    const packed = await packTemplate(join(library, 'weekly'));
    expect(packed.equals(await packTemplate(join(library, 'weekly')))).toBe(true);
    const files = await unpackedFiles(packed, TEMPLATE_FILE);
    expect([...files.keys()].sort()).toEqual(['HANDBOOK.md', 'cover.jpg', 'files/film.tsx', 'files/media/logo.svg', 'files/parts/intro.tsx', 'template.json']);
    expect(files.get('HANDBOOK.md')!.toString()).toBe('# Weekly\n\n## Craft\n\nThe method.\n\n## Lessons\n\n### 2026-12-10 — Private\n\nmine\n');
    const json = JSON.parse(files.get('template.json')!.toString());
    expect(json).toMatchObject({ id: 'weekly', name: 'Weekly', summary: 'A weekly show', version: 1 });
    for (const kept of ['origin', 'history', 'updated']) expect(json).not.toHaveProperty(kept);

    const other = join(root, 'other-library');
    const installed = await installTemplate(packed, 'mine', other);
    expect(installed).toMatchObject({ folder: 'weekly', origin: { from: 'mine', id: 'weekly', version: 1 } });
    expect(installed.history.map((h) => h.note)).toEqual(['Imported from a template file.']);
    expect(await readFile(join(other, 'weekly', 'files', 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
    // A second import is another template of the person's own, never a replacement.
    expect((await installTemplate(packed, 'mine', other)).folder).toBe('weekly-2');
  });

  it('refuses a file that is not a template, or one asking for a newer Studio, and leaves nothing behind', async () => {
    const json = (fields: Record<string, unknown>) => Buffer.from(JSON.stringify({ id: 'show', name: 'Show', version: 1, ...fields }));
    const series = Buffer.from('# Show\n');
    const whole = (fields: Record<string, unknown>): [string, Buffer][] => [['template.json', json(fields)], ['HANDBOOK.md', series], ['cover.jpg', JPEG], ['files/film.tsx', series]];
    await expect(installTemplate(tarOf(whole({}).filter(([path]) => path !== 'HANDBOOK.md')), 'mine', library)).rejects.toThrow('no HANDBOOK.md');
    await expect(installTemplate(tarOf([...whole({}), ['../escape.txt', series]]), 'mine', library)).rejects.toThrow('outside its template');
    await expect(installTemplate(tarOf([...whole({}), ['LESSONS.md', series]]), 'mine', library)).rejects.toThrow("not a template's");
    // Every template carries its cover and the film its films start from.
    await expect(installTemplate(tarOf(whole({}).filter(([path]) => path !== 'cover.jpg')), 'mine', library)).rejects.toThrow('no cover.jpg');
    await expect(installTemplate(tarOf(whole({}).filter(([path]) => path !== 'files/film.tsx')), 'mine', library)).rejects.toThrow('no files/film.tsx');
    await expect(installTemplate(tarOf(whole({ id: 'Not An Id' })), 'mine', library)).rejects.toThrow('no id');
    await expect(installTemplate(tarOf(whole({ minStudio: '9.0.0' })), 'mine', library, '0.3.0')).rejects.toThrow('needs OpenMotionStudio 9.0.0');
    await expect(installTemplate(Buffer.from('not gzip'), 'mine', library)).rejects.toThrow('not a template file (.omt)');
    expect(await readdir(library).catch(() => [])).toEqual([]);
  });

  it("installs an earlier Studio's file, with SERIES.md, its method under Craft", async () => {
    const json = Buffer.from(JSON.stringify({ id: 'show', name: 'Show', version: 1 }));
    await installTemplate(tarOf([['template.json', json], ['SERIES.md', Buffer.from('# Show\n\nThe method.\n')], ['cover.jpg', JPEG], ['files/film.tsx', Buffer.from('x')]]), 'mine', library);
    expect(await readFile(join(library, 'show', 'HANDBOOK.md'), 'utf8')).toBe('# Show\n\n## Craft\n\nThe method.\n');
    await expect(readFile(join(library, 'show', 'SERIES.md'))).rejects.toThrow();
  });

  it('updates a catalog template in place to a higher version, keeping the chapters the person changed, lessons and history', async () => {
    const version = (v: number, intro: string) =>
      tarOf([
        ['template.json', Buffer.from(JSON.stringify({ id: 'data-story', name: 'Data story', version: v }))],
        ['HANDBOOK.md', Buffer.from(`# Data story v${v}\n\n## Brief\n\nAbout v${v}.\n\n## Craft\n\nCount v${v}.\n`)],
        ['cover.jpg', Buffer.concat([JPEG, Buffer.from(`v${v}`)])],
        ['files/film.tsx', Buffer.from(intro)],
      ]);
    const first = await installTemplate(version(1, 'v1'), 'catalog', library);
    expect(first).toMatchObject({ folder: 'data-story', origin: { from: 'catalog', id: 'data-story', version: 1 } });
    await writeTemplateChapter({ folder: 'data-story' }, 'House rules', '- Mine.', library);
    await writeTemplateChapter({ folder: 'data-story' }, 'Craft', 'Count my way.', library);
    expect(await replacedByUpdate('data-story', library)).toEqual({ files: ['film.tsx'], kept: ['Craft', 'House rules'] });
    await learn(join(library, 'data-story'), '2026-12-10 — Kept', 'kept');
    const second = await installTemplate(version(2, 'v2'), 'catalog', library);
    expect(second).toMatchObject({ folder: 'data-story', version: 2, origin: { from: 'catalog', id: 'data-story', version: 2 } });
    expect(second.history.map((h) => h.note)).toEqual(['Downloaded from openmotion.studio.', 'Updated to version 2.']);
    expect(await readFile(join(library, 'data-story', 'files', 'film.tsx'), 'utf8')).toBe('v2');
    expect(await readFile(join(library, 'data-story', 'HANDBOOK.md'), 'utf8')).toBe('# Data story v2\n\n## Brief\n\nAbout v2.\n\n## Craft\n\nCount my way.\n\n## House rules\n\n- Mine.\n\n## Lessons\n\n### 2026-12-10 — Kept\n\nkept\n');
    // The page compares it with the handbook before the update.
    const page = await templateTexts({ folder: 'data-story' }, library);
    expect(page.chapters.find((c) => c.heading === 'Brief')).toMatchObject({ text: 'About v2.', previous: 'About v1.' });
    expect(page.chapters.find((c) => c.heading === 'Craft')).toMatchObject({ text: 'Count my way.', previous: 'Count my way.' });
    expect(await readFile(join(library, 'data-story', 'cover.jpg'))).toEqual(Buffer.concat([JPEG, Buffer.from('v2')]));
    expect((await listTemplates(library)).map((t) => t.folder)).toEqual(['data-story']);
    // A cover the person chose for their copy stays over the maker's at the next update, and never travels.
    const chosen = Buffer.concat([JPEG, Buffer.from('mine')]);
    expect(await writeTemplateCover('data-story', chosen, library)).toMatchObject({ cover: 'cover.jpg', coverChosen: true });
    expect(JSON.parse((await unpackedFiles(await packTemplate(join(library, 'data-story')), TEMPLATE_FILE)).get('template.json')!.toString())).not.toHaveProperty('coverChosen');
    expect(await installTemplate(version(3, 'v3'), 'catalog', library)).toMatchObject({ version: 3, coverChosen: true });
    expect(await readFile(join(library, 'data-story', 'cover.jpg'))).toEqual(chosen);
  });

  it("updates a built-in template's copy from the Studio's, keeping its lessons", async () => {
    const film = join(root, 'Music');
    await newFromTemplate({ from: 'builtin', id: 'music' }, film, library);
    await learn(film, '2026-12-10 — Beat', 'on the beat');
    await writeFile(join(film, 'film.tsx'), 'changed');
    await updateTemplate(film, 'Beat', ['film.tsx'], library);
    const updated = await updateFromBuiltin('music', library);
    expect(updated.folder).toBe('music');
    expect(await readFile(join(library, 'music', 'files', 'film.tsx'), 'utf8')).toBe(await readFile(join(builtinFolder('music'), 'files', 'film.tsx'), 'utf8'));
    expect(await readFile(join(library, 'music', 'HANDBOOK.md'), 'utf8')).toContain('on the beat');
  });
});

it("shows a template's handbook, and writes any chapter of one in My templates", async () => {
  await saveTemplate(episode, 'Weekly', '', library);
  await learn(join(library, 'weekly'), '2026-12-10 — Logos', 'from media/brand\nSuggested rule: Logos come from media/brand.');
  const texts = await templateTexts({ folder: 'weekly' }, library);
  expect(texts.title).toBe('Weekly');
  // A first version has nothing to compare with.
  expect(texts.chapters.map((c) => c.heading)).toEqual(['Brief', 'Structure', 'Craft', 'Checklist', 'House rules']);
  expect(texts.chapters.every((c) => !('previous' in c))).toBe(true);
  expect(texts.lessons).toEqual([{ heading: '2026-12-10 — Logos', text: 'from media/brand\nSuggested rule: Logos come from media/brand.', status: 'new', suggested: 'Logos come from media/brand.', given: true, changed: false }]);
  expect(texts.files).toEqual([
    { path: 'film.tsx', bytes: 26 },
    { path: 'media/logo.svg', bytes: 6 },
    { path: 'parts/intro.tsx', bytes: 8 },
  ]);
  await writeTemplateChapter({ folder: 'weekly' }, 'Craft', 'Method', library);
  const promoted = await decideTemplateLesson({ folder: 'weekly' }, '2026-12-10 — Logos', { rule: 'Logos come from media/brand.', to: 'Checklist' }, library);
  expect(promoted.chapters.find((c) => c.heading === 'Craft')!.text).toBe('Method');
  expect(promoted.chapters.find((c) => c.heading === 'Checklist')!.text).toMatch(/- Logos come from media\/brand\.$/);
  expect(promoted.lessons[0]).toMatchObject({ status: 'promoted', to: 'Checklist', given: false });
  await expect(decideTemplateLesson({ folder: 'weekly' }, '2026-12-10 — Logos', { dismiss: true }, library)).rejects.toThrow('promoted already');
  await expect(decideTemplateLesson({ folder: 'weekly' }, 'x', { rule: 1 }, library)).rejects.toThrow('Promote the lesson');
  // A built-in template is the Studio's: its copy in My templates is written.
  await expect(writeTemplateChapter({ from: 'builtin', id: 'kinetic' }, 'House rules', 'x', library)).rejects.toThrow("built-in template is the Studio's");
  const film = join(root, 'Kinetic');
  await newFromTemplate({ from: 'builtin', id: 'kinetic' }, film, library);
  const copy = await writeTemplateChapter({ folder: 'kinetic' }, 'Craft', 'mine now', library);
  expect(copy.chapters.find((c) => c.heading === 'Craft')!.text).toBe('mine now');
  expect((await templateTexts({ from: 'builtin', id: 'kinetic' }, library)).chapters.find((c) => c.heading === 'Craft')!.text).not.toBe('mine now');
});

it("covers a template with its film's still, carries the cover in a .omt, a JPEG only, and takes a new one when asked", async () => {
  await rm(join(episode, '.oms', 'cover.jpg'));
  await expect(saveTemplate(episode, 'Covered', '', library)).rejects.toThrow('no cover yet');
  await writeFile(join(episode, '.oms', 'cover.jpg'), JPEG);
  const { template } = await saveTemplate(episode, 'Covered', '', library);
  expect(template.cover).toBe('cover.jpg');
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(JPEG);
  const packed = await packTemplate(join(library, 'covered'));
  expect((await unpackedFiles(packed, TEMPLATE_FILE)).get('cover.jpg')).toEqual(JPEG);
  expect((await installTemplate(packed, 'mine', join(root, 'elsewhere'))).cover).toBe('cover.jpg');
  const json = Buffer.from(JSON.stringify({ id: 'show', name: 'Show', version: 1, cover: 'cover.jpg' }));
  await expect(installTemplate(tarOf([['template.json', json], ['HANDBOOK.md', Buffer.from('# Show')], ['cover.jpg', Buffer.from('<svg/>')], ['files/film.tsx', Buffer.from('x')]]), 'mine', library)).rejects.toThrow('not a JPEG');

  // Carried back, the film's still replaces the cover only when the person asks; a template of theirs never marks it chosen.
  const later = Buffer.concat([JPEG, Buffer.from('later')]);
  await writeFile(join(episode, '.oms', 'cover.jpg'), later);
  await updateTemplate(episode, 'Same cover', [], library);
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(JPEG);
  expect(await updateTemplate(episode, 'New cover', [], library, true)).not.toHaveProperty('coverChosen');
  expect(await readFile(join(library, 'covered', 'cover.jpg'))).toEqual(later);

  // One without a cover is not shared until it has one.
  const bare = join(library, 'covered', 'cover.jpg');
  await rm(bare);
  await expect(packTemplate(join(library, 'covered'))).rejects.toThrow('has no cover');
});

it("plays a template's own film as its example, or the newest complete film made from it when it leaves media to each film", async () => {
  await writeFile(join(episode, 'film.tsx'), "export const clip = 'media/clips/builder.mp4';\nexport default () => null;\n");
  await saveTemplate(episode, 'Weekly', '', library);
  expect(await exampleSource({ folder: 'weekly' }, [], library)).toEqual({ dir: join(library, 'weekly', 'files'), unmet: ['media/clips/builder.mp4'] });
  // The newest film that has its media plays: one made and never given its footage does not build either.
  const filled = join(root, 'Weekly 2');
  await newFromTemplate({ folder: 'weekly' }, filled, library);
  await mkdir(join(filled, 'media', 'clips'), { recursive: true });
  await writeFile(join(filled, 'media', 'clips', 'builder.mp4'), 'clip');
  const empty = join(root, 'Weekly 3');
  await newFromTemplate({ folder: 'weekly' }, empty, library);
  expect(await exampleSource({ folder: 'weekly' }, [empty, filled, episode], library)).toEqual({ dir: filled, film: filled, unmet: ['media/clips/builder.mp4'] });
  expect(await exampleSource({ folder: 'weekly' }, [empty], library)).toEqual({ dir: join(library, 'weekly', 'files'), unmet: ['media/clips/builder.mp4'] });
  // A template with all its film names plays its own, whatever films were made from it.
  expect(await exampleSource({ from: 'builtin', id: 'kinetic' }, [episode], library)).toEqual({ dir: join(builtinFolder('kinetic'), 'files'), unmet: [] });
});
