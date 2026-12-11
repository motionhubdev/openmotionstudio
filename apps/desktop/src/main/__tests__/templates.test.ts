import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { listTemplates, newFromTemplate, projectTemplate, saveTemplate, templateChanges, templateSlug, updateTemplate } from '../templates';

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
  await writeFile(join(episode, 'Weekly 1.mp4'), 'render');
  await writeFile(join(episode, 'film.md'), 'this episode\'s brief');
});
afterEach(() => rm(root, { recursive: true, force: true, maxRetries: 4 }));

it('names a template by a slug of its name', () => {
  expect(templateSlug('AwesomeBuilders Weekly')).toBe('awesomebuilders-weekly');
  expect(templateSlug('每周 精选')).toBe('每周-精选');
  expect(() => templateSlug(' !! ')).toThrow('a letter or a digit');
});

it("saves an episode as a template of what every episode shares, and starts the next from it", async () => {
  const { template, left } = await saveTemplate(episode, 'AwesomeBuilders Weekly', 'Builders of the week', library);
  expect(template).toMatchObject({ slug: 'awesomebuilders-weekly', version: 1, description: 'Builders of the week' });
  expect(left).toEqual(['media/clip.mp4']);
  // The Studio's state, voices, renders, the brief and footage stay with the episode.
  const kept = join(library, 'awesomebuilders-weekly', 'files');
  expect(await readFile(join(kept, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
  for (const gone of ['.oms', 'voice', 'Weekly 1.mp4', 'film.md', 'media/clip.mp4']) await expect(readFile(join(kept, gone))).rejects.toThrow();
  // The episode gets the series' scaffold and counts as made from it.
  expect(await readFile(join(episode, 'SERIES.md'), 'utf8')).toContain('## Lessons');
  expect(await projectTemplate(episode)).toEqual({ template: 'awesomebuilders-weekly', version: 1 });
  await expect(saveTemplate(episode, 'AwesomeBuilders Weekly', '', library)).rejects.toThrow('is there already');

  const next = join(root, 'Weekly 2');
  await newFromTemplate('awesomebuilders-weekly', next, library);
  expect(await readFile(join(next, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v1');
  expect(await readFile(join(next, 'SERIES.md'), 'utf8')).toContain('## Lessons');
  expect(await projectTemplate(next)).toEqual({ template: 'awesomebuilders-weekly', version: 1 });
  expect(await readFile(join(next, '.gitignore'), 'utf8')).toContain('.oms/');
  await expect(newFromTemplate('awesomebuilders-weekly', next, library)).rejects.toThrow('not empty');
  await expect(newFromTemplate('nope', join(root, 'x'), library)).rejects.toThrow('No series template is called "nope": awesomebuilders-weekly');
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
  await newFromTemplate('weekly', next, library);
  await writeFile(join(next, 'SERIES.md'), '# Weekly\n\n## Lessons\n\n- Check every clip loops.\n');
  await writeFile(join(next, 'parts', 'intro.tsx'), 'intro v2');
  await writeFile(join(next, 'parts', 'outro.tsx'), 'outro');
  expect(await templateChanges(next, library)).toMatchObject({ series: true, files: ['parts/intro.tsx', 'parts/outro.tsx'] });
  await expect(updateTemplate(next, 'Loops', ['../secret.txt'], library)).rejects.toThrow('not a file in the project');
  await expect(updateTemplate(next, 'Loops', ['.oms/agent.json'], library)).rejects.toThrow('not a file in the project');
  await expect(updateTemplate(next, ' ', [], library)).rejects.toThrow('in a line');
  const updated = await updateTemplate(next, 'Loops checked; a better intro', ['parts/intro.tsx'], library);
  expect(updated.version).toBe(2);
  expect(updated.history.at(-1)).toMatchObject({ version: 2, project: 'Weekly 2', note: 'Loops checked; a better intro' });
  const third = join(root, 'Weekly 3');
  await newFromTemplate('weekly', third, library);
  expect(await readFile(join(third, 'parts', 'intro.tsx'), 'utf8')).toBe('intro v2');
  expect(await readFile(join(third, 'SERIES.md'), 'utf8')).toContain('Check every clip loops');
  // Not carried back, so not in the template.
  await expect(readFile(join(third, 'parts', 'outro.tsx'))).rejects.toThrow();
  expect((await listTemplates(library)).map((t) => [t.slug, t.version])).toEqual([['weekly', 2]]);
  await expect(updateTemplate(join(root, 'library'), 'x', [], library)).rejects.toThrow('not made from a series template');
});
