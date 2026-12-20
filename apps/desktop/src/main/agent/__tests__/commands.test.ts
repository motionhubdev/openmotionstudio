import { describe, expect, it } from 'vitest';
import { commandGuide, skillCommands } from '../commands';
import { readManifest } from '../../plugins/manifest';
import { skill } from '../../plugins/registry';
import { commandDraft, matchCommands } from '../../../shared/skill-commands';

describe('explicit Studio commands', () => {
  it('offers the required commands without exposing their instructions or Film', () => {
    const all = skillCommands();
    expect(all.map((c) => c.id)).toEqual(['motion-extract', 'video-breakdown', 'video-recreate']);
    expect(all.every((c) => !('file' in c))).toBe(true);
    expect(matchCommands(all, '拉片')[0]?.id).toBe('video-breakdown');
    expect(matchCommands(all, 'REMAKE')[0]?.id).toBe('video-recreate');
    expect(matchCommands(all, '提取 Motion')[0]?.id).toBe('motion-extract');
    for (const c of all) expect(commandGuide(c.id)).toContain(skill(c.id));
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
