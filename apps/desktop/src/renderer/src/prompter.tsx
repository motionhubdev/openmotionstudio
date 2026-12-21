// The prompter (docs/prd/your-own-voice.md, "The Voice view"): the script's place taken by the line to read, large, with
// the one before and after small, the level and a three-beat count-in. A line at a time: Space keeps the take and moves
// on, R takes the line again, P plays the last take, Backspace drops it and goes back to its line, Esc returns to the
// script. A whole take: one recording of the lines in turn, Space marking where each ends, R reading the line again,
// Backspace going back a line; the main process cuts it by those marks into each line's take.

import { Circle, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FilmTakeDone, LineMark, TakeDone } from '../../shared/api';
import { usePreferences } from './preferences';
import { type Capture, type OpenMicrophone, capture, meterFill, microphoneTrouble, openMicrophone } from './recorder';
import { reason } from './reason';
import { silence } from './preview';

/** The count-in's beats, and how long each lasts. */
const BEATS = 3;
const BEAT_MS = 600;

type Phase = { kind: 'ready' } | { kind: 'counting'; beat: number } | { kind: 'recording'; since: number } | { kind: 'saving' } | { kind: 'done' };

export function Prompter({ lines, device, onSaved, onFilmSaved, onChanged, onError, onClose }: {
  /** The lines to read, in order. */
  lines: { id: string; text: string }[];
  device: string | undefined;
  /** A line's take was kept and made its clip. */
  onSaved(done: TakeDone): void;
  onFilmSaved(done: FilmTakeDone): void;
  /** A take was dropped. */
  onChanged(): void;
  onError(message: string): void;
  /** Back to the script, the line last taken lit. */
  onClose(line: string | null): void;
}) {
  const { t: tr } = usePreferences();
  const [whole, setWhole] = useState(false);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: 'ready' });
  const [level, setLevel] = useState(-120);
  const [now, setNow] = useState(Date.now());
  const [last, setLast] = useState<TakeDone | null>(null);
  const [saving, setSaving] = useState(0);
  const microphone = useRef<OpenMicrophone | null>(null);
  const taking = useRef<Capture | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A whole take: when it began, and where each line was read in it.
  const marks = useRef<LineMark[]>([]);
  const began = useRef(0);
  const live = useRef(true);
  const heard = useRef<HTMLAudioElement | null>(null);

  useEffect(() => () => {
    live.current = false;
    if (timer.current) clearTimeout(timer.current);
    taking.current?.cancel();
    microphone.current?.close();
    heard.current?.pause();
  }, []);
  // The level and the clock while the microphone is open.
  useEffect(() => {
    if (phase.kind !== 'recording' && phase.kind !== 'counting') return;
    let frame = 0;
    const read = () => {
      if (microphone.current) setLevel(microphone.current.level().rms);
      setNow(Date.now());
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => cancelAnimationFrame(frame);
  }, [phase.kind]);

  /** Opens the microphone, counts in, and starts a take of the line at `at` (or of the film from it). */
  async function begin(at: number) {
    silence();
    heard.current?.pause();
    let open: OpenMicrophone;
    try {
      open = await openMicrophone(device);
    } catch (error) {
      onError(microphoneTrouble(error));
      return setPhase({ kind: 'ready' });
    }
    if (!live.current) return open.close();
    microphone.current = open;
    setIndex(at);
    const count = (beat: number) => {
      setPhase({ kind: 'counting', beat });
      timer.current = setTimeout(() => (beat > 1 ? count(beat - 1) : record(at, open)), BEAT_MS);
    };
    count(BEATS);
  }

  function record(at: number, open: OpenMicrophone) {
    const line = lines[at]!;
    began.current = performance.now();
    marks.current = whole ? [{ line: line.id, start: 0, end: 0 }] : [];
    taking.current = capture(
      open,
      ({ audio, type, end }) => {
        if (microphone.current === open) microphone.current = null;
        if (end === 'lost') onError('The microphone was disconnected: what was recorded before is kept.');
        if (whole) return saveFilm(audio, type);
        setSaving((n) => n + 1);
        window.studio.recordTake(line.id, audio, type).then(
          (done) => {
            if (!live.current) return;
            setLast(done);
            onSaved(done);
          },
          (error) => live.current && onError(reason(error)),
        ).finally(() => live.current && setSaving((n) => n - 1));
      },
      (error) => {
        if (microphone.current === open) microphone.current = null;
        onError(microphoneTrouble(error));
        setPhase({ kind: 'ready' });
      },
    );
    setPhase({ kind: 'recording', since: Date.now() });
  }

  function saveFilm(audio: Uint8Array, type: string) {
    const kept = marks.current.filter((mark) => mark.end > mark.start);
    if (!kept.length) return setPhase({ kind: 'ready' });
    setPhase({ kind: 'saving' });
    window.studio.recordFilmTake(audio, type, kept).then(
      (done) => {
        if (!live.current) return;
        onFilmSaved(done);
        setPhase({ kind: 'done' });
      },
      (error) => {
        if (!live.current) return;
        onError(reason(error));
        setPhase({ kind: 'ready' });
      },
    );
  }

  /** Where the whole take is now, in seconds. */
  const at = () => (performance.now() - began.current) / 1000;

  /** Space: keep the take and go on (a line at a time), or mark the line read (a whole take); else start. */
  function next() {
    if (phase.kind === 'ready' || phase.kind === 'done') return void begin(phase.kind === 'done' ? 0 : index);
    if (phase.kind !== 'recording') return;
    if (whole) {
      const mark = marks.current.at(-1)!;
      mark.end = at();
      if (index + 1 < lines.length) {
        marks.current.push({ line: lines[index + 1]!.id, start: mark.end, end: 0 });
        setIndex(index + 1);
      } else taking.current?.stop();
      return;
    }
    taking.current?.stop();
    if (index + 1 < lines.length) void begin(index + 1);
    else setPhase({ kind: 'done' });
  }

  /** R: the line again, from now. */
  function again() {
    if (whole && phase.kind === 'recording') {
      marks.current.at(-1)!.start = at();
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    taking.current?.cancel();
    microphone.current?.close();
    microphone.current = null;
    void begin(index);
  }

  /** Backspace: the last take dropped and its line read again (a whole take: back a line). */
  function back() {
    if (whole && phase.kind === 'recording') {
      if (marks.current.length < 2) return;
      marks.current.pop();
      marks.current.at(-1)!.start = at();
      setIndex(index - 1);
      return;
    }
    if (!last) return;
    if (timer.current) clearTimeout(timer.current);
    taking.current?.cancel();
    microphone.current?.close();
    microphone.current = null;
    const was = lines.findIndex((line) => line.id === last.line);
    window.studio.discardTake(last.line, last.take).then(
      () => live.current && onChanged(),
      (error) => onError(reason(error)),
    );
    setLast(null);
    setIndex(Math.max(0, was));
    setPhase({ kind: 'ready' });
  }

  /** P: the last take, as cleaned. */
  async function play() {
    if (!last || phase.kind === 'recording' || phase.kind === 'counting') return;
    try {
      heard.current?.pause();
      heard.current = new Audio(await window.studio.takeAudio(last.line, last.take, 'clean'));
      void heard.current.play();
    } catch (error) {
      onError(reason(error));
    }
  }

  function close() {
    if (timer.current) clearTimeout(timer.current);
    taking.current?.cancel();
    microphone.current?.close();
    onClose(last?.line ?? null);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || document.querySelector('.dialog, .menu')) return;
      if ((event.target as HTMLElement | null)?.closest('input, textarea, select, [role="combobox"]')) return;
      if (event.key === ' ') next();
      else if (event.key === 'r') again();
      else if (event.key === 'p') void play();
      else if (event.key === 'Backspace') back();
      else if (event.key === 'Escape') close();
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  });

  const line = lines[index];
  const running = phase.kind === 'recording' || phase.kind === 'counting';
  return (
    <div className="prompter" data-update-draft={running || phase.kind === 'saving'} aria-live="polite">
      <div className="prompter-head">
        <div className="segmented voice-filter" role="group" aria-label={tr("How to record")}>
          <button type="button" aria-pressed={!whole} disabled={running || phase.kind === 'saving'} onClick={() => setWhole(false)}>{tr("A line at a time")}</button>
          <button type="button" aria-pressed={whole} disabled={running || phase.kind === 'saving'} onClick={() => setWhole(true)}>{tr("Whole take")}</button>
        </div>
        <span className="note">{tr("Line {0} of {1}", { 0: index + 1, 1: lines.length })}</span>
        {saving > 0 && <span className="note">{tr("Saving {0}…", { 0: saving })}</span>}
        <span className="spacer" />
        <button type="button" className="button quiet" onClick={close} data-key="Esc">{tr("Back to the script")}</button>
      </div>
      <div className="prompter-lines">
        <p className="prompter-before">{lines[index - 1]?.text ?? ''}</p>
        <p className="prompter-line">{line?.text}</p>
        <p className="prompter-after">{lines[index + 1]?.text ?? ''}</p>
      </div>
      <div className="prompter-foot">
        {phase.kind === 'counting' ? (
          <span className="prompter-count">{phase.beat}</span>
        ) : phase.kind === 'recording' ? (
          <span className="prompter-clock"><Circle size={12} /> {((now - phase.since) / 1000).toFixed(1)} {tr("s")}</span>
        ) : phase.kind === 'saving' ? (
          <span className="note">{tr("Cutting the take into its lines…")}</span>
        ) : phase.kind === 'done' ? (
          <span className="note">{tr("Every line is read. Space reads them again from the start.")}</span>
        ) : (
          <span className="note">{tr("Space starts, after a count of three.")}</span>
        )}
        <span className="voice-meter prompter-meter" aria-hidden="true"><span style={{ width: `${running ? meterFill(level) * 100 : 0}%` }} /></span>
        <button type="button" className={`button${running ? '' : ' primary'}`} disabled={phase.kind === 'saving'} onClick={next}>
          {running ? <><Square size={13} /> {tr(whole ? (index + 1 < lines.length ? 'Next line' : 'Finish') : 'Keep and go on')}</> : <><Circle size={13} /> {tr("Start")}</>}
        </button>
      </div>
      <p className="prompter-keys note">
        {tr(whole
          ? 'Space: next line · R: read this line again · Backspace: back a line · Esc: stop'
          : 'Space: keep and go on · R: take again · P: play the last take · Backspace: drop it · Esc: back to the script')}
      </p>
    </div>
  );
}
