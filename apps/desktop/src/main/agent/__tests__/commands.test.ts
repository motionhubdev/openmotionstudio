import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commandGuide, skillCommands } from '../commands';
import { readManifest } from '../../plugins/manifest';
import { officialSkills } from '../../skill-catalog';
import { commandDraft, matchCommands } from '../../../shared/skill-commands';
import motion from '../../../../../../skills/oms-motion-extract/oms.json';
import breakdown from '../../../../../../skills/oms-video-breakdown/oms.json';
import recreate from '../../../../../../skills/oms-video-recreate/oms.json';

describe('explicit Studio commands', () => {
  beforeEach(() => {
    const installed = [motion, breakdown, recreate].map(c => ({ ...c, current: c.version }));
    vi.spyOn(officialSkills(), 'commands').mockReturnValue(installed);
    vi.spyOn(officialSkills(), 'guide').mockImplementation(id => installed.some(c => c.id === id) ? `Installed guide for ${id}` : undefined);
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('matches installed commands and activates only their own instructions', () => {
    const all = skillCommands();
    expect(matchCommands(all, '拉片')[0]?.id).toBe('video-breakdown');
    expect(matchCommands(all, 'REMAKE')[0]?.id).toBe('video-recreate');
    expect(matchCommands(all, '提取 Motion')[0]?.id).toBe('motion-extract');
    for (const c of all) {
      const guide = commandGuide(c.id);
      expect(guide).toContain(`Studio activates /${c.id}`);
      expect(guide).toContain(`Installed guide for ${c.id}`);
      expect(guide).toContain('draft_skill');
    }
    expect(commandGuide(undefined)).toBe('');
    expect(() => commandGuide('film')).toThrow();
    expect(() => commandGuide('../video-recreate')).toThrow();
    expect(() => readManifest({ manifest: 0, kind: 'skill', file: 'a.md', activation: 'always', name: 'X', id: 'x', version: '1.0.0' }, 'skill/x')).toThrow();
  });

  it('requires a leading exact command, keeps the text and never expands nested commands', () => {
    const parse = (s: string) => commandDraft(s, skillCommands());
    expect(parse('/').query).toBe('');
    expect(parse('/video-breakdown').id).toBe('video-breakdown');
    expect(parse('/video-recreate /motion-extract @clip')).toMatchObject({ id: 'video-recreate', body: '/motion-extract @clip' });
    for (const s of ['提取 Motion', 'see /video-recreate', '/video-breakdown/clip', '/video', '/film', '/video-recreate-x']) {
      expect(parse(s).id).toBeUndefined();
    }
  });
});
