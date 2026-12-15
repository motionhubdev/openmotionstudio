// A film in the person's own voice, in the Voice view (docs/prd/your-own-voice.md, "The Voice view"): each line's state,
// a line opened on its takes (the one used marked, heard as recorded or cleaned, over a waveform marked where the
// cleaning cut, each cut put back on its own), the film's cleaning, and what the takes found. The takes are the main
// process's (`recording.ts`); this only shows them and asks for changes.

import { Check, FolderOpen, Loader, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Cleaning, LineTakes, TakeCut } from '../../shared/api';
import { usePreferences } from './preferences';
import { onSilence } from './preview';
import { reason } from './reason';

/** Under this share of a line heard as written, its take was read otherwise (HEARD_ENOUGH in recording.ts). */
const HEARD_ENOUGH = 0.75;

/** What a line of a film in the person's own voice needs, as its tag says. */
export type LineState = 'take' | 'filled' | 'to-record' | 'words-changed' | 'read-otherwise';

/** A line's state from its takes: none, taken of other words, heard less than as written, a take, or filled by a clone. */
export function lineStateOf(text: string, takes: LineTakes | undefined): LineState {
  const chosen = takes?.takes.find((take) => take.hash === takes.chosen);
  if (takes?.filled && chosen?.text !== text) return 'filled';
  if (!chosen) return 'to-record';
  if (chosen.text !== text) return 'words-changed';
  if (chosen.heard !== undefined && chosen.heard < HEARD_ENOUGH) return 'read-otherwise';
  return 'take';
}

/** Whether a state is still to do (To do), or something to look at (Issues). */
export const toDo = (state: LineState) => state === 'to-record' || state === 'words-changed';
export const anIssue = (state: LineState) => state === 'read-otherwise' || state === 'words-changed';

export const STATE_LABEL: Record<LineState, string> = {
  take: 'Take',
  filled: 'Filled',
  'to-record': 'To record',
  'words-changed': 'Words changed',
  'read-otherwise': 'Read otherwise',
};

/** Minutes and seconds, as the head shows the narration's length. */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

/** The loudest sample in each of `count` stretches of a decoded take, 0 to 1. */
export function peaksOf(samples: Float32Array, count: number): number[] {
  const step = Math.max(1, Math.floor(samples.length / count));
  const peaks: number[] = [];
  for (let i = 0; i < count; i++) {
    let peak = 0;
    for (let j = i * step; j < Math.min(samples.length, (i + 1) * step); j++) peak = Math.max(peak, Math.abs(samples[j]!));
    peaks.push(peak);
  }
  return peaks;
}

/** A data URL's bytes. */
function bytesOf(url: string): ArrayBuffer {
  const text = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes.buffer;
}

/** One sound heard at a time from this view: a take raw or clean; the film's or another's stops it. */
function usePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => {
    const stop = onSilence(() => audio.current?.pause());
    return () => {
      stop();
      audio.current?.pause();
    };
  }, []);
  function play(id: string, url: string) {
    audio.current?.pause();
    const next = new Audio(url);
    audio.current = next;
    next.onended = next.onpause = () => setPlaying((was) => (was === id ? null : was));
    setPlaying(id);
    void next.play().catch(() => setPlaying(null));
  }
  function stop() {
    audio.current?.pause();
    setPlaying(null);
  }
  return { playing, play, stop };
}

/**
 * A line opened on its takes: each take (the one used marked), heard as recorded or as cleaned, the take used drawn with
 * its cuts, each put back or taken out again, and the raw take shown in its folder or dropped from the list.
 */
export function LineTakesPanel({ line, takes, busy, onChanged, onError }: {
  line: string;
  takes: LineTakes;
  /** A take is being recorded or saved, or the film is changing: changes wait. */
  busy: boolean;
  /** Something changed the line's clip or its takes: read them again. */
  onChanged(): void;
  onError(message: string): void;
}) {
  const { t: tr } = usePreferences();
  const player = usePlayer();
  const [working, setWorking] = useState(false);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  const chosen = takes.takes.find((take) => take.hash === takes.chosen);

  // The take used, drawn: decoded here from its raw bytes.
  useEffect(() => {
    if (!chosen) return setPeaks(null);
    let live = true;
    window.studio.takeAudio(line, chosen.hash, 'raw').then(async (url) => {
      const context = new AudioContext();
      try {
        const decoded = await context.decodeAudioData(bytesOf(url));
        if (live) setPeaks(peaksOf(decoded.getChannelData(0), 160));
      } finally {
        void context.close();
      }
    }).catch((e: unknown) => live && onError(reason(e)));
    return () => {
      live = false;
    };
  }, [line, chosen?.hash]);

  async function act(work: () => Promise<unknown>) {
    setWorking(true);
    try {
      await work();
      onChanged();
    } catch (e) {
      onError(reason(e));
    } finally {
      setWorking(false);
    }
  }
  async function hear(hash: string, version: 'raw' | 'clean') {
    const id = `${hash}:${version}`;
    if (player.playing === id) return player.stop();
    try {
      player.play(id, await window.studio.takeAudio(line, hash, version));
    } catch (e) {
      onError(reason(e));
    }
  }
  const waiting = busy || working;
  const cuts = takes.cuts.filter((cut) => cut.kind !== 'end');

  return (
    <div className="voice-takes">
      {chosen && (
        <Waveform peaks={peaks} seconds={chosen.seconds} cuts={takes.cuts} />
      )}
      {cuts.length > 0 && (
        <ul className="voice-cuts" aria-label={tr("What the cleaning cut")}>
          {cuts.map((cut) => (
            <li key={cut.at} className={`voice-cut ${cut.kind}${cut.restored ? ' restored' : ''}`}>
              <span>
                {tr(cut.kind === 'filler' ? 'Filler' : 'Pause')}
                {cut.heard ? ` “${cut.heard}”` : ''} · {cut.seconds.toFixed(2)} {tr("s")} {tr("at")} {cut.at.toFixed(2)} {tr("s")}
              </span>
              <button
                type="button"
                className="button quiet"
                disabled={waiting}
                onClick={() => void act(() => window.studio.restoreCut(line, chosen!.hash, cut.at, !cut.restored))}
              >
                {cut.restored ? tr("Cut it again") : <><RotateCcw size={12} /> {tr("Put back")}</>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <ol className="voice-take-list">
        {[...takes.takes].reverse().map((take, i) => {
          const used = take.hash === takes.chosen;
          return (
            <li key={take.hash} className={used ? 'used' : undefined}>
              <span className="voice-take-name">
                {used && <Check size={12} />} {tr("Take {0}", { 0: takes.takes.length - i })} · {take.seconds.toFixed(1)} {tr("s")}
                {take.heard !== undefined && take.heard < HEARD_ENOUGH && <span className="voice-tag issue">{tr("Read otherwise")} {Math.round(take.heard * 100)}%</span>}
              </span>
              {take.said && take.heard !== undefined && take.heard < HEARD_ENOUGH && <span className="note voice-said">{tr("Heard:")} {take.said}</span>}
              <span className="voice-take-actions">
                <button type="button" className="button quiet" onClick={() => void hear(take.hash, 'raw')}>
                  {player.playing === `${take.hash}:raw` ? <Square size={12} /> : <Play size={12} />} {tr("Original")}
                </button>
                {used && (
                  <button type="button" className="button quiet" onClick={() => void hear(take.hash, 'clean')}>
                    {player.playing === `${take.hash}:clean` ? <Square size={12} /> : <Play size={12} />} {tr("Cleaned")}
                  </button>
                )}
                {!used && (
                  <button type="button" className="button quiet" disabled={waiting} onClick={() => void act(() => window.studio.useTake(line, take.hash))}>
                    {tr("Use this take")}
                  </button>
                )}
                <button type="button" className="icon-button" aria-label={tr("Show the raw take in its folder")} data-tip={tr("Show the raw take in its folder")} onClick={() => void window.studio.showTake(line, take.hash).catch((e: unknown) => onError(reason(e)))}>
                  <FolderOpen size={13} />
                </button>
                <button type="button" className="icon-button" aria-label={tr("Drop this take")} data-tip={tr("Drop this take (its file stays in .oms/takes/)")} disabled={waiting} onClick={() => void act(() => window.studio.discardTake(line, take.hash))}>
                  <Trash2 size={13} />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      {working && <p className="note" role="status"><Loader size={12} className="spin" /> {tr("Cutting the take…")}</p>}
    </div>
  );
}

/** A take's waveform over its whole length, marked where the cleaning cut it: the ends, fillers and pauses. */
function Waveform({ peaks, seconds, cuts }: { peaks: number[] | null; seconds: number; cuts: TakeCut[] }) {
  const width = 640;
  const height = 48;
  return (
    <svg className="voice-wave" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {cuts.map((cut) => (
        <rect
          key={`${cut.kind}${cut.at}`}
          className={`voice-wave-cut ${cut.kind}${cut.restored ? ' restored' : ''}`}
          x={(cut.at / seconds) * width}
          width={Math.max(1, (cut.seconds / seconds) * width)}
          y={0}
          height={height}
        />
      ))}
      {peaks?.map((peak, i) => {
        const bar = Math.max(1, peak * (height - 4));
        return <rect key={i} className="voice-wave-bar" x={(i / peaks.length) * width} width={width / peaks.length - 1} y={(height - bar) / 2} height={bar} />;
      })}
    </svg>
  );
}

/** How the film's takes are cleaned: each switch cuts every take again from its raw file. */
export function CleaningCard({ busy, onChanged, onError }: { busy: boolean; onChanged(): void; onError(message: string): void }) {
  const { t: tr } = usePreferences();
  const [cleaning, setCleaning] = useState<Cleaning | null>(null);
  const [working, setWorking] = useState(false);
  useEffect(() => {
    window.studio.cleaning().then(setCleaning, (e: unknown) => onError(reason(e)));
  }, []);
  async function turn(name: keyof Cleaning, on: boolean) {
    setWorking(true);
    try {
      setCleaning(await window.studio.setCleaning({ [name]: on }));
      onChanged();
    } catch (e) {
      onError(reason(e));
    } finally {
      setWorking(false);
    }
  }
  const switches: { name: keyof Cleaning; label: string; note: string }[] = [
    { name: 'pauses', label: 'Shorten long pauses', note: 'A pause over 0.8 s keeps half a second.' },
    { name: 'fillers', label: 'Remove fillers', note: 'Um, uh, 嗯, 呃: needs a voice provider that transcribes.' },
    { name: 'denoise', label: 'Reduce noise', note: 'Takes the room’s measured floor for noise.' },
  ];
  return (
    <section className="voice-card voice-cleaning" aria-label={tr("Cleaning")}>
      <span className="eyebrow">{tr("Cleaning")}</span>
      {switches.map(({ name, label, note }) => (
        <label key={name} className="voice-switch">
          <input type="checkbox" checked={!!cleaning?.[name]} disabled={!cleaning || busy || working} onChange={(e) => void turn(name, e.target.checked)} />
          <span>
            <strong>{tr(label)}</strong>
            <span className="note">{tr(note)}</span>
          </span>
        </label>
      ))}
      {working && <p className="note" role="status"><Loader size={12} className="spin" /> {tr("Cutting every take again…")}</p>}
    </section>
  );
}

/** What the takes found: lines read otherwise, lines whose words changed since, and the fillers cut; each opens its line. */
export function FindingsCard({ lines, takes, onOpen }: { lines: { id: string; text: string }[]; takes: LineTakes[]; onOpen(line: string): void }) {
  const { t: tr } = usePreferences();
  const by = new Map(takes.map((entry) => [entry.line, entry]));
  const found = lines
    .map((line) => ({ line, state: lineStateOf(line.text, by.get(line.id)) }))
    .filter(({ state }) => anIssue(state));
  const fillers = takes.reduce((n, entry) => n + entry.cuts.filter((cut) => cut.kind === 'filler' && !cut.restored).length, 0);
  if (!found.length && !fillers) return null;
  return (
    <section className="voice-card voice-findings" aria-label={tr("Findings")}>
      <span className="eyebrow">{tr("Findings")}</span>
      {found.map(({ line, state }) => (
        <button key={line.id} type="button" className="voice-finding" onClick={() => onOpen(line.id)}>
          <span className={`voice-tag ${state === 'read-otherwise' ? 'issue' : 'todo'}`}>{tr(STATE_LABEL[state])}</span>
          <span className="voice-finding-text">{line.text}</span>
        </button>
      ))}
      {fillers > 0 && <p className="note">{tr("{0} fillers cut from the takes.", { 0: fillers })}</p>}
    </section>
  );
}
