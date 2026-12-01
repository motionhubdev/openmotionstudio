// The Reference view (ADR 0027, docs/tech/reference-remake.md): the reference video the project shows, beside the film
// on the stage and held to the film's time at its offset, for the person to compare a remake with what it remakes. The
// video comes from the preview scheme's reference host, which serves the Studio's window and never a film's page.

import { Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReferenceList, ReferenceVideo } from '../../shared/api';
import { usePreferences } from './preferences';
import { timecode } from './preview';
import { reason } from './reason';
import { Select } from './select';

/** How far the reference may drift from the film's time while both play before it is put back, as footage is. */
const DRIFT = 0.15;

/** The reference the view shows: the one chosen, else the last added. */
export const shownReference = (list: ReferenceList | null): ReferenceVideo | null => {
  const playable = (list?.references ?? []).filter((r) => !r.missing);
  return playable.find((r) => r.id === list?.shown) ?? playable.at(-1) ?? null;
};

/** The reference's time at the film's time `t`, and whether the reference has a frame there. */
export function referenceTime(ref: Pick<ReferenceVideo, 'offset' | 'seconds'>, t: number): { at: number; within: boolean } {
  const at = Math.round((ref.offset + t) * 1000) / 1000;
  return { at, within: at >= 0 && at < ref.seconds };
}

export function ReferencePane({
  list,
  t,
  playing,
  onList,
  onError,
}: {
  list: ReferenceList;
  /** The film's time, which the reference follows. */
  t: number;
  playing: boolean;
  onList(list: ReferenceList): void;
  onError(error: string): void;
}) {
  const { t: tr } = usePreferences();
  const video = useRef<HTMLVideoElement>(null);
  /** A play asked of the video that has not begun yet: it is not seeked again meanwhile. */
  const starting = useRef(false);
  const [sound, setSound] = useState(false);
  const ref = shownReference(list);
  const where = ref ? referenceTime(ref, t) : null;
  /** The offset as it is being typed, written when it is a number. */
  const [typed, setTyped] = useState<string | null>(null);

  // Held to the film's time: moved there when paused or scrubbed, played beside it and put back when it drifts.
  useEffect(() => {
    const v = video.current;
    if (!v || !ref || !where) return;
    if (!where.within) {
      v.pause();
      return;
    }
    if (playing) {
      if (starting.current) return;
      if (Math.abs(v.currentTime - where.at) > DRIFT) v.currentTime = where.at;
      if (v.paused) {
        starting.current = true;
        v.play().catch(() => {}).finally(() => (starting.current = false));
      }
    } else {
      v.pause();
      if (Math.abs(v.currentTime - where.at) > 0.01) v.currentTime = where.at;
    }
  }, [ref?.id, where?.at, where?.within, playing]);

  if (!ref) return null;
  const act = (change: Promise<ReferenceList>) => change.then(onList, (e) => onError(reason(e)));
  return (
    <div className="reference-pane">
      <div className="reference-head">
        {list.references.filter((r) => !r.missing).length > 1 ? (
          <Select
            aria-label={tr("Reference shown")}
            value={ref.id}
            options={list.references.filter((r) => !r.missing).map((r) => ({ value: r.id, label: `${r.name} · ${Math.round(r.seconds)} s` }))}
            onValueChange={(id) => void act(window.studio.showReference(id))}
          />
        ) : (
          <span className="reference-name" title={ref.name}>{ref.name}</span>
        )}
        <span className="mono reference-time">{where?.within ? timecode(where.at) : '—'}</span>
        {ref.audio && (
          <button
            type="button"
            className="icon-button"
            aria-pressed={sound}
            aria-label={sound ? tr("Mute the reference") : tr("Hear the reference")}
            data-tip={sound ? tr("Mute the reference") : tr("Hear the reference")}
            onClick={() => setSound(!sound)}
          >
            {sound ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={tr("Move this reference video to the trash")}
          data-tip={tr("Move this reference video to the trash")}
          onClick={() => void act(window.studio.removeReference(ref.id))}
        >
          <X size={14} />
        </button>
      </div>
      <div className="reference-picture">
        <video key={ref.id} ref={video} src={`oms-preview://reference/${ref.id}`} muted={!sound} playsInline preload="auto" />
        {!where?.within && (
          <p className="reference-outside">{(where?.at ?? 0) < 0 ? tr("The reference starts later") : tr("The reference has ended")}</p>
        )}
      </div>
      <label className="reference-offset">
        <span>{tr("The reference's second at the film's start")}</span>
        <input
          type="number"
          step={0.1}
          className="mono"
          aria-label={tr("Reference at the film's start, in seconds")}
          value={typed ?? String(ref.offset)}
          onChange={(event) => setTyped(event.target.value)}
          // written once, when the person is done with it: Enter or leaving the field
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              setTyped(null);
              event.currentTarget.blur();
            }
          }}
          onBlur={() => {
            const seconds = Number(typed);
            if (typed !== null && typed.trim() && Number.isFinite(seconds) && seconds !== ref.offset) void act(window.studio.setReferenceOffset(ref.id, seconds));
            setTyped(null);
          }}
        />
      </label>
    </div>
  );
}
