// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { FilmReview } from '../../../shared/api';
import { useFilmCheck } from '../use-film-check';

it('shares a check across dialogs, waits for edits to settle and ignores late results', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const calls: ((value: FilmReview) => void)[] = [];
  const reviewFilm = vi.fn(() => new Promise<FilmReview>(resolve => calls.push(resolve)));
  vi.stubGlobal('studio', { reviewFilm });
  const root = createRoot(document.createElement('div'));
  let check!: ReturnType<typeof useFilmCheck>;
  function Probe({ version, paused, open }: { version: number; paused: boolean; open: boolean }) {
    check = useFilmCheck(version, paused, open);
    return null;
  }
  const render = async (version: number, paused = false, open = false) => {
    await act(async () => root.render(<Probe version={version} paused={paused} open={open} />));
    await act(async () => vi.advanceTimersByTime(600));
  };
  const finish = async (version: number) => act(async () => calls[version - 1]!({ version, issues: [], checkedFrames: 1 }));
  try {
    await render(1, true);
    expect(reviewFilm).not.toHaveBeenCalled();
    await render(1);
    await render(1, false, true);
    expect(reviewFilm).toHaveBeenCalledOnce();
    await render(2);
    await finish(1);
    expect(check.review).toBeNull();
    await finish(2);
    await render(2, false, true);
    expect(check.review?.version).toBe(2);
    expect(reviewFilm).toHaveBeenCalledTimes(2);
    await act(async () => check.recheck());
    await act(async () => vi.advanceTimersByTime(1));
    expect(reviewFilm).toHaveBeenLastCalledWith(true);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
