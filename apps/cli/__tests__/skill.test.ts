import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { skill } from '../../desktop/src/main/plugins/registry';

const root = new URL('../../../skills/', import.meta.url);
const at = (path: string) => readFile(new URL(path, root), 'utf8');

it('builds Film from the same format an agent installs', async () => {
  expect(skill('film')).toContain((await at('oms/film-format.md')).trimEnd());
  expect(skill('film')).not.toContain('<!-- film-format -->');
});

it('keeps provisional labels out of confirmed film headings in both workflows', async () => {
  const studio = skill('film');
  for (const instructions of [studio, await at('oms/SKILL.md')]) {
    expect(instructions).toContain('provisional title');
    expect(instructions).toContain('preserve a confirmed title');
  }
  expect(studio).toContain('call `propose_title` once');
  expect(studio).toContain('Do not repeat an unanswered or declined proposal');
});

it('ships independent skill packages with working relative links and shared workflows', async () => {
  const exporter = fileURLToPath(new URL('../scripts/skill-site/studio.mjs', root));
  const guides = JSON.parse(execFileSync(process.execPath, [exporter], { encoding: 'utf8' }));
  const folders = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory());
  expect(folders.map((d) => d.name).sort()).toEqual(['oms', 'oms-motion-extract', 'oms-video-breakdown', 'oms-video-recreate']);
  for (const { name } of folders) {
    const md = await at(name + '/SKILL.md');
    expect(md).toContain('name: ' + name + '\n');
    const linked = [...md.matchAll(/\]\(((?!https?:)[^)#]+)\)/g)].map((match) => match[1]!);
    for (const path of linked) {
      expect(path).not.toContain('..');
      expect((await at(name + '/' + path)).trim()).toBeTruthy();
    }
    if (name === 'oms') continue;
    const guide = guides[name.slice(4)];
    expect(guide).toContain(md.split('\n## Workflow\n')[1]!.trim());
    expect(guide).toContain('study_reference({name:"media/clip.mp4"})');
    expect(guide).toContain('study_reference({})');
    expect(guide).toContain('chat upload');
    expect(guide).toContain('save_media');
    expect(guide).toContain('browse_open');
    expect(guide).toContain('returned reference ID');
    expect(await at(name + '/references/cli.md')).toContain('local path of an authorized download');
    expect(guide).toContain('scan:true');
    expect(guide).toContain('track:[');
    expect(guide).toContain('detail:true');
    expect(guide).toContain('Select the renderer by layer');
    expect(await at(name + '/references/cli.md')).toContain('--detail');
    expect(await at(name + '/references/cli.md')).toContain('--track');
    expect(Buffer.byteLength(guide)).toBeLessThan(32000);
    expect(await at(name + '/references/cli.md')).toContain('oms reference');
    expect(guide).not.toContain('references/cli.md');
    expect(await at(name + '/references/cli.md')).toContain('ffprobe');
  }
});
