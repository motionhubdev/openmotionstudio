import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BUILTIN_COMMANDS } from '../../../shared/builtin-commands';
import { builtinGuide } from '../builtin-guides';

const film = readFileSync(new URL('../../../../../../skills/oms/references/studio.md', import.meta.url), 'utf8');

it('routes only built-in IDs in Film and loads their full instructions separately', () => {
  const route = film.split(/\r?\n/).find(line => line.includes('`read_command`'))!;
  const ids = Array.from(route.matchAll(/`([a-z-]+)`/g), match => match[1]).filter(id => id !== 'id');
  expect(ids.sort(), 'Update the standalone task list in the Studio Film guide to match the registry.').toEqual(
    BUILTIN_COMMANDS.map(command => command.id).sort(),
  );
  for (const command of BUILTIN_COMMANDS) {
    const guide = builtinGuide(command.id);
    expect(guide.trim()).not.toBe('');
    expect(film).not.toContain(guide);
    expect(guide).not.toContain('read_command');
  }
  expect(film).toContain('Never select an installed or personal skill yourself');
  expect(film).toContain('Ordinary filmmaking and incidental steps need no command');
});

it('keeps search, consultation and planning separate from edits or paid actions', () => {
  for (const id of ['motion-search', 'media-search', 'voice-search', 'playbook-query', 'storyboard'] as const) {
    expect(builtinGuide(id)).toContain('Read only');
  }
  expect(builtinGuide('playbook-create')).toContain('draft_playbook');
  expect(builtinGuide('playbook-update')).toContain('propose_change');
  expect(builtinGuide('motion-use')).toContain('use_motion');
  expect(builtinGuide('voice-generate')).toContain('{"lines":"all"}');
  expect(builtinGuide('voice-update')).toContain('never "all"');
  expect(builtinGuide('review')).toContain('Do not edit the film or call export_film');
  expect(builtinGuide('review')).toContain('call checklist');
  for (const guide of [film, builtinGuide('review')]) {
    expect(guide).toContain('ok: false');
    expect(guide).toContain('evidence');
  }
  expect(builtinGuide('export')).toContain('verify_film if the current revision is not already verified');
  expect(builtinGuide('export')).not.toMatch(/checklist|run check/i);
  expect(builtinGuide('export')).toContain('export_film');
});
