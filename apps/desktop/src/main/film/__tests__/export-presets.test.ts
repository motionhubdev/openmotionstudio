import { expect, it } from 'vitest';
import { defaultPreferences, estimateMB, frameRates, readPreferences, resolutionPresets, resolveExport } from '../../../shared/export-presets';

const film = { width: 1920, height: 1080, fps: 29.97 };

it('keeps native dimensions and fractional timing by default; stored preferences follow the next film', () => {
  expect(resolveExport(film, defaultPreferences)).toEqual({
    ...film, quality: 'high', codec: 'h264', muted: false, subtitles: 'both', preset: 'original',
  });
  const saved = { ...defaultPreferences, resolution: '1080', quality: 'ultra', codec: 'hevc', muted: true, subtitles: 'srt', preset: 'web' };
  const prefs = readPreferences(JSON.parse(JSON.stringify(saved)));
  expect(prefs).toEqual(saved);
  expect(resolveExport({ width: 720, height: 1280, fps: 24 }, prefs)).toEqual({
    width: 1080, height: 1920, fps: 24, quality: 'ultra', codec: 'hevc', muted: true, subtitles: 'srt', preset: 'web',
  });
});

it('fits the short edge, rounding only the derived dimension to an even pixel', () => {
  for (const resolution of resolutionPresets) {
    const prefs = { ...defaultPreferences, resolution };
    const short = Number(resolution);
    const long = short * 16 / 9;
    expect(resolveExport(film, prefs)).toMatchObject({ width: long, height: short });
    expect(resolveExport({ ...film, width: 1080, height: 1920 }, prefs)).toMatchObject({ width: short, height: long });
    expect(resolveExport({ ...film, width: 1080 }, prefs)).toMatchObject({ width: short, height: short });
  }
  for (const fps of frameRates) {
    expect(resolveExport(film, { ...defaultPreferences, fps, resolution: 'custom', customWidth: 1000 }))
      .toMatchObject({ width: 1000, height: 562, fps });
  }
});

it('rejects malformed requests instead of silently exporting something different', () => {
  for (const patch of [
    { fps: '24' }, { fps: 120 }, { fps: NaN }, { resolution: 720 }, { customWidth: 1 }, { customWidth: 33 },
    { customWidth: 18.5 }, { customWidth: Infinity }, { customWidth: 8194 }, { muted: 1 }, { codec: 'x264' },
    { preset: 'bogus' }, { quality: 'lossless' }, { subtitles: 'burn' }, { width: 500 }, { height: 400 },
  ]) {
    const value = { ...defaultPreferences, quality: 'standard', ...patch };
    expect(() => resolveExport(film, value)).toThrow();
    expect(readPreferences(value)).toEqual(defaultPreferences);
  }
  for (const value of [undefined, null, {}, [], 'original']) expect(() => resolveExport(film, value)).toThrow();
  for (const patch of [{ fps: 0 }, { fps: NaN }, { width: 0 }, { height: 303 }, { height: 8 }, { height: 8192, width: 8192 }])
    expect(() => resolveExport({ ...film, ...patch }, defaultPreferences)).toThrow();
  expect(() => resolveExport({ ...film, width: 1080, height: 1920 }, { ...defaultPreferences, resolution: 'custom', customWidth: 6000 })).toThrow();
});

it('avoids duplicate subtitles on painted scenes and keeps the requested sidecar', () => {
  for (const captions of [false, true, 'words'] as const) {
    for (const subtitles of ['both', 'srt', 'track', 'none'] as const) {
      const prefs = { ...defaultPreferences, subtitles };
      const expected = { both: 'srt', srt: 'srt', track: 'none', none: 'none' };
      expect(resolveExport({ ...film, captions }, prefs).subtitles).toBe(captions ? expected[subtitles] : subtitles);
      expect(prefs.subtitles).toBe(subtitles);
    }
  }
});

it('estimates picture and audible audio separately and reflects size, frame rate, quality, codec and duration', () => {
  const settings = resolveExport(film, defaultPreferences);
  const picture = estimateMB(settings, 10, false);
  expect(estimateMB(settings, 10, true) - picture).toBeCloseTo(0.24);
  expect(estimateMB({ ...settings, muted: true }, 10, true)).toBe(picture);
  expect(estimateMB({ ...settings, quality: 'standard' }, 10, false)).toBeLessThan(picture);
  expect(estimateMB({ ...settings, quality: 'ultra' }, 10, false)).toBeGreaterThan(picture);
  expect(estimateMB({ ...settings, codec: 'hevc' }, 10, false)).toBeLessThan(picture);
  expect(estimateMB({ ...settings, width: 960, height: 540 }, 10, false)).toBeCloseTo(picture / 4);
  expect(estimateMB({ ...settings, fps: 60 }, 10, false)).toBeGreaterThan(picture);
  expect(estimateMB(settings, 20, false)).toBeCloseTo(2 * picture);
});
