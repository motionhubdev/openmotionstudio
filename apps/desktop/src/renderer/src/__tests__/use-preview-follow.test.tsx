// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { Player } from '../preview';
import { changedPreview, usePreviewFollow } from '../use-preview-follow';

const film = {
  seconds: 8, width: 100, height: 50, fps: 30, layers: [], sounds: [], captions: false,
  voice: null, narration: [], speech: {},
  scenes: [{ id: 'end', start: 6, duration: 2, lines: [], layers: [] }],
};

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('replays a changed layer in its scene with a clipped normalized box', () => {
  const layers = [{ id: 'logo', x: -5, y: 20, w: 30, h: 10, z: 1 }];
  expect(changedPreview(film, { ...film, scenes: [{ ...film.scenes[0]!, layers }] })).toEqual({
    time: 6, to: 8, region: { x: 0, y: 0.4, width: 0.25, height: expect.closeTo(0.2) },
  });
  expect(changedPreview(film, film)).toBeUndefined();
});

it('follows by default, coalesces stills and yields to manual control and opt-out', () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const player = { film, ready: true, seek: vi.fn(), playRange: vi.fn() } as unknown as Player;
  let follow: ReturnType<typeof usePreviewFollow>;
  function Probe() { follow = usePreviewFollow(player, false, false); return null; }
  const root = createRoot(document.createElement('div'));
  const cue = (time: number, to?: number) => act(() => {
    follow.queue({ workspace: 'edit', participation: false, preview: { time, to } });
  });
  const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  act(() => root.render(<Probe />));
  cue(1); tick(0); cue(2); cue(3); tick(650);
  expect(player.seek).toHaveBeenCalledTimes(2);
  expect(player.seek).toHaveBeenLastCalledWith(3);
  cue(4); act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); });
  tick(2200);
  expect(player.seek).toHaveBeenCalledTimes(2);
  cue(6, 10); tick(0);
  expect(player.playRange).toHaveBeenCalledWith(6, 8);
  act(() => follow.onFollow(false));
  cue(5); tick(1000);
  expect(player.seek).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
});
