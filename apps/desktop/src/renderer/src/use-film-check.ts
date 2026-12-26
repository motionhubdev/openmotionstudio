import { useEffect, useRef, useState } from 'react';
import type { FilmReview } from '../../shared/api';
import { reason } from './reason';

/** A dialog brings a scheduled check forward; opening or closing it never restarts one. */
export function useFilmCheck(version: number | undefined, paused: boolean, immediate: boolean) {
  const [result, setResult] = useState<{ version: number; review?: FilmReview; error?: string }>();
  const current = result?.version === version ? result : undefined;
  const force = useRef(false);
  const running = useRef<number | undefined>(undefined);
  const pending = !current && !paused && version !== undefined;
  useEffect(() => {
    if (!pending || running.current === version) return;
    const timer = setTimeout(async () => {
      running.current = version;
      try {
        const recheck = force.current;
        force.current = false;
        const review = await window.studio.reviewFilm(recheck);
        if (running.current === version && review.version === version) setResult({ version, review });
      } catch (error) {
        if (running.current === version) setResult({ version, error: reason(error) });
      } finally {
        if (running.current === version) running.current = undefined;
      }
    }, immediate ? 0 : 500);
    return () => clearTimeout(timer);
  }, [pending, immediate, version]);
  return { review: current?.review ?? null, checkError: current?.error ?? '', checking: pending, recheck: () => { force.current = true; setResult(undefined); } };
}
