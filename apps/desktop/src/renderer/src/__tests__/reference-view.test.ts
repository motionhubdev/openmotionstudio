import { describe, expect, it } from 'vitest';
import type { ReferenceVideo } from '../../../shared/api';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReferencePane, referenceTime, shownReference } from '../reference-view';
import { referenceLane } from '../timeline';

const video = (id: string, more: Partial<ReferenceVideo> = {}): ReferenceVideo => ({
  id, name: `${id}.mp4`, file: `${id}.mp4`, bytes: 1, seconds: 30, width: 1920, height: 1080, fps: 30, audio: true, cuts: [], offset: 0, ...more,
});

describe('the Reference view', () => {
  it('shows the reference chosen, else the last added, never one whose file has gone', () => {
    const a = video('a'.repeat(16));
    const b = video('b'.repeat(16));
    expect(shownReference({ references: [a, b] })).toBe(b);
    expect(shownReference({ shown: a.id, references: [a, b] })).toBe(a);
    expect(shownReference({ references: [a, { ...b, missing: true }] })).toBe(a);
    expect(shownReference({ references: [] })).toBeNull();
    expect(shownReference(null)).toBeNull();
  });

  it('previews each input by type and reserves film timing controls for video, including legacy entries', () => {
    const pane = (entry: ReferenceVideo) => renderToStaticMarkup(createElement(ReferencePane, {
      list: { references: [entry] }, t: 1, playing: false, onList() {}, onError() {},
    }));
    const clip = video('e'.repeat(16));
    for (const kind of [undefined, 'clip'] as const) {
      const html = pane({ ...clip, kind });
      expect(html).toContain('<video');
      expect(html).toContain('reference-offset');
      expect(html).toContain('Hear the reference');
    }
    for (const [kind, ext, tag] of [['image', 'png', '<img'], ['audio', 'wav', '<audio'], ['font', 'woff2', 'WOFF2']] as const) {
      const html = pane({ ...clip, kind, file: `${clip.id}.${ext}`, name: `sample.${ext}`, seconds: 0 });
      expect(html).toContain(tag);
      expect(html).not.toMatch(/<video|reference-offset|Hear the reference|reference has ended/);
      if (kind === 'font') expect(html).not.toContain('oms-preview:');
      else expect(html).toContain(`oms-preview://reference/${clip.id}`);
    }
  });

  it("holds the reference to the film's time at its offset, and says when it has no frame there", () => {
    expect(referenceTime({ offset: 12, seconds: 30 }, 3)).toEqual({ at: 15, within: true });
    expect(referenceTime({ offset: -2, seconds: 30 }, 1)).toEqual({ at: -1, within: false });
    expect(referenceTime({ offset: 25, seconds: 30 }, 5)).toEqual({ at: 30, within: false });
  });
});

describe("the reference's lane", () => {
  it("lies under the film's time at the offset, its cuts in film seconds", () => {
    const lane = referenceLane({ name: 'r.mp4', offset: 12, seconds: 30, cuts: [10, 13.5, 20, 29], peaks: [] }, 15, 10)!;
    expect(lane).toMatchObject({ from: 0, to: 15, shape: [] });
    // 10 s is before the film starts and 29 s after it ends; 13.5 s and 20 s fall at 1.5 s and 8 s of the film
    expect(lane.cuts).toEqual([1.5, 8]);
  });

  it('starts where the reference does when it begins after the film, and is absent when none of it falls in the film', () => {
    expect(referenceLane({ name: 'r.mp4', offset: -4, seconds: 6, cuts: [], peaks: [] }, 20, 10)).toMatchObject({ from: 4, to: 10 });
    expect(referenceLane({ name: 'r.mp4', offset: 40, seconds: 30, cuts: [], peaks: [] }, 20, 10)).toBeNull();
  });

  it('draws its sound on the decibel scale the sound lanes use', () => {
    const lane = referenceLane({ name: 'r.mp4', offset: 0, seconds: 2, cuts: [], peaks: [...Array(50).fill(1), ...Array(50).fill(0)] }, 2, 4)!;
    expect(lane.shape).toEqual([1, 1, 0, 0]);
  });
});
