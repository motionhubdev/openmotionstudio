import { useEffect, useRef, useState } from 'react';
import type { WorkspaceRequest } from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import { filmChanges } from './activity';
import type { Player } from './preview';

type Cue = NonNullable<WorkspaceRequest['preview']>;

/** Only replay changes we can locate in the new film, never guess from a file name. */
export function changedPreview(before: FilmInfo, film: FilmInfo): Cue | undefined {
  const changes = filmChanges(before, film).filter(c => c.change !== 'removed');
  const ref = (changes.find(c => c.ref.kind === 'layer') ?? changes[0])?.ref;
  if (!ref) return;
  const scene = film.scenes.find(s => s.id === ref.scene);
  const layer = (scene?.layers ?? film.layers).find(l => l.id === ref.layer);
  const time = scene?.start ?? 0;
  const to = Math.min(film.seconds, time + Math.min(5, scene?.duration ?? film.seconds));
  if (to <= time) return;
  const cue: Cue = { time, to };
  if (layer) {
    const x = Math.max(0, layer.x / film.width), y = Math.max(0, layer.y / film.height);
    const width = Math.min(1, (layer.x + layer.w) / film.width) - x;
    const height = Math.min(1, (layer.y + layer.h) / film.height) - y;
    if (width > 0 && height > 0) cue.region = { x, y, width, height };
  }
  return cue;
}

export function usePreviewFollow(player: Player, blocked: boolean, busy: boolean) {
  const [following, onFollow] = useState(true);
  const [preview, show] = useState<Cue | null>(null);
  const [pending, queue] = useState<WorkspaceRequest | null>(null);
  const before = useRef<FilmInfo | null>(null);
  const next = useRef(0);
  const dragging = useRef(false);
  const pausedUntil = useRef(0);
  const { film, ready, playing, tool, solo } = player;
  const unavailable = !following || blocked || !!tool || !!solo || !!player.error;

  useEffect(() => {
    const yieldControl = () => {
      pausedUntil.current = Date.now() + 2000;
      queue(null);
      show(null);
    };
    const down = (event: PointerEvent) => {
      dragging.current = true;
      if ((event.target as Element).closest?.('.stage, .timeline-sheet, .outline')) yieldControl();
    };
    const up = () => { dragging.current = false; };
    const key = (event: KeyboardEvent) => {
      if ([' ', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) yieldControl();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    document.addEventListener('keydown', key, true);
    document.addEventListener('input', yieldControl, true);
    window.addEventListener('blur', up);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('input', yieldControl, true);
      window.removeEventListener('blur', up);
    };
  }, []);

  useEffect(() => {
    if (busy) {
      before.current ??= film;
    } else if (ready && film && before.current) {
      const cue = changedPreview(before.current, film);
      before.current = null;
      if (cue && !unavailable && !playing) queue({ workspace: 'edit', participation: false, preview: cue });
    }
  }, [busy, ready, film, unavailable, playing]);

  useEffect(() => {
    if (unavailable) { queue(null); show(null); return; }
    if (!pending) return;
    if (playing) { queue(null); return; }
    if (!ready || !film) {
      const expiry = setTimeout(() => queue(null), 5000);
      return () => clearTimeout(expiry);
    }
    const scene = film.scenes.find(s => s.id === pending.target);
    const cue: Cue | undefined = pending.preview ?? (scene && { time: scene.start });
    if (!cue || cue.time >= film.seconds) { queue(null); return; }
    // Coalesce rapid frame inspections, retaining the last requested frame.
    const timer = setTimeout(() => {
      queue(null);
      if (dragging.current || Date.now() < pausedUntil.current || document.querySelector(
        'dialog[open], [role=dialog], [role=menu], .menu, .studio-settings, .project-drop'
      )) return;
      next.current = Date.now() + 650;
      const to = cue.to === undefined ? undefined : Math.min(cue.to, film.seconds);
      if (to !== undefined) player.playRange(cue.time, to);
      else player.seek(cue.time);
      show({ ...cue, to });
    }, Math.max(0, next.current - Date.now()));
    return () => clearTimeout(timer);
  }, [pending, unavailable, playing, ready, film]);

  useEffect(() => {
    if (!preview) return;
    const timer = setTimeout(() => show(null), preview.to ? (preview.to - preview.time) * 1000 : 2400);
    return () => clearTimeout(timer);
  }, [preview]);
  return { following, onFollow, preview, queue };
}
