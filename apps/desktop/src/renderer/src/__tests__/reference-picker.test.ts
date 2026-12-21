import { describe, expect, it } from 'vitest';
import type { Asset, ProjectMotion } from '../../../shared/api';
import type { FilmInfo } from '../../../shared/preview';
import { matchPicks, mentionAt, pickables, skillPicks, slashPicks } from '../reference-picker';
import { BUILTIN_COMMANDS, BUILTIN_GROUPS } from '../../../shared/builtin-commands';
import { commandAvailable, matchCommands, officialTask, resolveCommand } from '../../../shared/skill-commands';
import { readReferences } from '../../../main/agent/references';

const box = { x: 0, y: 0, w: 10, h: 10, z: 0 };
const film: FilmInfo = {
  seconds: 7,
  width: 1920,
  height: 1080,
  fps: 30,
  layers: [{ ...box, id: 'grain' }],
  sounds: [],
  captions: false,
  voice: null,
  narration: [],
  speech: {},
  scenes: [
    { id: 'open', start: 0, duration: 4, layers: [{ ...box, id: 'artwork' }], lines: [{ id: 'title', text: 'MAKE IT MOVE', start: 0, end: 2 }, { id: 'sub', text: 'A few words.', start: 2, end: 4 }] },
    { id: 'close', start: 4, duration: 3, layers: [{ ...box, id: 'closing' }], lines: [{ id: 'end', text: 'Make it yours.', start: 4, end: 7 }] },
  ],
};
const assets: Asset[] = [{ path: 'assets/logo.png', name: 'logo.png', kind: 'image', bytes: 10 }];
const motions: ProjectMotion[] = [
  { id: '@hub/kinetic-title', path: 'motions/@hub/kinetic-title', name: 'Kinetic title', line: 'Words that land', version: '1.0.0', fromHub: true, used: false, poster: null },
];

describe('the slash picker', () => {
  const installed = { id: 'motion-extract', name: 'Extract motion', nameZh: '提取动效', description: 'Use a video', descriptionZh: '使用影片', keywords: [], current: '1.0' };
  const personal = skillPicks([{ name: 'review', description: 'Personal review', bytes: 1, origin: null }], []);
  const browse = (query: string, domain?: string) => slashPicks(BUILTIN_COMMANDS, [installed], personal, query, true, domain);

  it('browses groups first, then shows only actions of the selected group', () => {
    expect(browse('').map(p => p.label)).toEqual([...BUILTIN_GROUPS.map(g => g.nameZh), '提取动效', 'review']);
    expect(browse('', 'Playbook').map(p => p.where)).toEqual(['/playbook-create', '/playbook-update', '/playbook-query']);
  });

  it('matches both languages and keeps sources distinct, ranking exact names above descriptions', () => {
    for (const query of ['MOTION', '动效']) {
      expect(browse(query).map(p => p.where)).toEqual(['/motion-search', '/motion-use', '/motion-extract']);
    }
    expect(matchCommands([{ ...installed, id: 'alias', description: 'motion-extract' }, installed], installed.id)[0]).toBe(installed);
    expect(browse('review').filter(p => 'skill' in p && p.skill === 'review').map(p => p.group)).toEqual(['Built-in commands', 'Skills']);
  });

  it('never chooses the first matching name for a collision and never rebinds a stale queue item', () => {
    expect(resolveCommand('review', BUILTIN_COMMANDS, [], ['review'])).toBe('ambiguous');
    expect(resolveCommand('review', BUILTIN_COMMANDS, [{ ...installed, id: 'review' }], [])).toBe('ambiguous');
    expect(resolveCommand('review', BUILTIN_COMMANDS, [], [])).toEqual({ key: 'builtin:review' });
    const chosen = officialTask(installed);
    expect(commandAvailable(chosen, BUILTIN_COMMANDS, [installed])).toBe(true);
    expect(commandAvailable(chosen, BUILTIN_COMMANDS, [{ ...installed, current: '2.0' }])).toBe(false);
    expect(commandAvailable(chosen, BUILTIN_COMMANDS, [])).toBe(false);
    expect(commandAvailable({ key: 'builtin:playbook-query' }, BUILTIN_COMMANDS.filter(c => !c.requiresPlaybook), [])).toBe(false);
  });
});

describe('the @ picker', () => {
  const picks = pickables(film, assets, motions);

  it('offers the film’s scenes, layers and lines and the project’s assets and motions, as references the IPC takes', () => {
    expect(picks.map((p) => `${p.group}:${p.label}`)).toEqual([
      'Scenes:MAKE IT MOVE',
      'Scenes:Make it yours.',
      'Layers:grain',
      'Layers:artwork',
      'Layers:closing',
      'Lines:MAKE IT MOVE',
      'Lines:A few words.',
      'Lines:Make it yours.',
      'Assets:logo.png',
      'Motions:Kinetic title',
    ]);
    expect(picks.find((p) => p.label === 'artwork')!.ref).toEqual({ kind: 'layer', label: 'artwork', scene: 'open', layer: 'artwork', time: 0.5 });
  });

  it('offers the reference videos the agent can study, by id, and not one whose file has gone', () => {
    const video = { id: '3f9a1c0be2d47a65', name: 'launch.mp4', file: '3f9a1c0be2d47a65.mp4', bytes: 1, seconds: 31.4, width: 1920, height: 1080, fps: 30, audio: true, cuts: [], offset: 0 };
    const withVideos = pickables(null, [], [], [video, { ...video, id: 'aaaaaaaaaaaaaaaa', name: 'gone.mp4', missing: true }]);
    expect(withVideos.map((p) => `${p.group}:${p.label}`)).toEqual(['References:launch.mp4']);
    expect(withVideos[0]!.ref).toMatchObject({ kind: 'reference', label: 'launch.mp4', path: '3f9a1c0be2d47a65' });
    const image = { ...video, id: 'bbbbbbbbbbbbbbbb', kind: 'image' as const, file: 'bbbbbbbbbbbbbbbb.png', name: 'logo.png', seconds: 0 };
    const mixed = pickables(null, [], [], [image, video]);
    expect(mixed.map(p => p.where)).toEqual(['PNG', '31 s']);
    expect(mixed[0]!.ref).toMatchObject({ kind: 'reference', path: image.id, label: 'logo.png' });
    expect(readReferences(mixed.map(p => p.ref))).toEqual(mixed.map(p => p.ref));
    expect(picks.find((p) => p.group === 'Lines' && p.label === 'Make it yours.')!.ref).toMatchObject({ kind: 'line', scene: 'close', line: 'end', time: 4 });
    // What the tray sends is what the main process validates, unchanged.
    for (const at of [0, 8]) {
      const refs = picks.slice(at, at + 8).map((p) => p.ref);
      expect(readReferences(refs)).toEqual(refs);
    }
  });

  it('narrows by every word typed, in its groups’ order, a pick starting with it first', () => {
    // A layer or line matches by its scene's title too.
    expect(matchPicks(picks, 'make').map((p) => `${p.group}:${p.label}`)).toEqual([
      'Scenes:MAKE IT MOVE',
      'Scenes:Make it yours.',
      'Layers:artwork',
      'Layers:closing',
      'Lines:MAKE IT MOVE',
      'Lines:Make it yours.',
      'Lines:A few words.',
    ]);
    expect(matchPicks(picks, 'it yours').map((p) => `${p.group}:${p.label}`)).toEqual(['Scenes:Make it yours.', 'Layers:closing', 'Lines:Make it yours.']);
    expect(matchPicks(picks, 'clos').map((p) => `${p.group}:${p.label}`)).toEqual(['Layers:closing']);
    expect(matchPicks(picks, 'hub').map((p) => p.label)).toEqual(['Kinetic title']);
    expect(matchPicks(picks, 'nothing like it')).toEqual([]);
  });

  it('shows the first few of each group while nothing is typed', () => {
    const many = pickables({ ...film, layers: Array.from({ length: 9 }, (_, i) => ({ ...box, id: `l${i}` })) }, assets, motions);
    expect(matchPicks(many, '').filter((p) => p.group === 'Layers')).toHaveLength(5);
    expect(matchPicks(many, '').filter((p) => p.group === 'Scenes')).toHaveLength(2);
  });

  it('opens on an @ at a word’s start, and reads what follows it up to the caret', () => {
    expect(mentionAt('@', 1)).toEqual({ start: 0, query: '', sign: '@' });
    expect(mentionAt('make @art', 9)).toEqual({ start: 5, query: 'art', sign: '@' });
    expect(mentionAt('make @art bigger', 9)).toEqual({ start: 5, query: 'art', sign: '@' });
    expect(mentionAt('make @art bigger', 16)).toBeNull();
    expect(mentionAt('mail me@example.com', 19)).toBeNull();
  });

  it('opens on a / at a word’s start for a skill, and not in a word or a path', () => {
    expect(mentionAt('/', 1)).toEqual({ start: 0, query: '', sign: '/' });
    expect(mentionAt('make it /bra', 12)).toEqual({ start: 8, query: 'bra', sign: '/' });
    expect(mentionAt('either/or', 9)).toBeNull();
    expect(mentionAt('see /tmp/a', 10)).toBeNull();
  });

  it('offers the skills that can be named, by name and description, after the rest', () => {
    const skills = [
      { name: 'brand-acme', description: 'Acme rules', bytes: 1, origin: null },
      { name: 'explainer', description: 'Films that explain', bytes: 1, origin: null },
      { name: 'broken', description: '', bytes: 0, origin: null, broken: 'It holds no SKILL.md.' },
    ];
    const picks = skillPicks(skills, ['explainer']);
    expect(picks).toEqual([{ group: 'Skills', skill: 'brand-acme', label: 'brand-acme', where: 'Acme rules' }]);
    expect(matchPicks(skillPicks(skills, []), 'explain').map((p) => p.label)).toEqual(['explainer']);
    expect(matchPicks(skillPicks(skills, []), 'acme rules').map((p) => p.label)).toEqual(['brand-acme']);
  });
});
