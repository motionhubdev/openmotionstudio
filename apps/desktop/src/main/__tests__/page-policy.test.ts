import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** The renderer's Content-Security-Policy, as its page (src/renderer/index.html) declares it. */
const policy = (): Map<string, string[]> => {
  const html = readFileSync(join(__dirname, '..', '..', 'renderer', 'index.html'), 'utf8');
  const content = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1];
  if (!content) throw new Error('index.html declares no Content-Security-Policy');
  return new Map(content.split(';').map((part) => part.trim().split(/\s+/)).map(([name, ...sources]) => [name!, sources]));
};

it('plays a voice sample, which comes as data: audio, and lets media reach only the template previews on openmotion.studio', () => {
  const media = policy().get('media-src') ?? [];
  expect(media).toContain('data:');
  expect(media.filter((source) => /^(https?:|\*)/.test(source))).toEqual(['https://openmotion.studio']);
});

it("shows pictures from the network only as motionhub.dev's posters and openmotion.studio's template posters (ADR 0048)", () => {
  const images = policy().get('img-src') ?? [];
  expect(images.filter((source) => /^(https?:|\*)/.test(source))).toEqual(['https://motionhub.dev', 'https://openmotion.studio']);
});
