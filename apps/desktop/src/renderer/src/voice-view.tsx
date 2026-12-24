// The film's voice (ADR 0012), a view of its own across the workspace beside the assistant, in place of the stage, the
// timeline and the project tools. Until it can speak: which provider to speak through, each opening its guide in
// Settings; then the film's voice, which the agent writes (the Studio never edits film.tsx). Then the script read
// straight through, a card for each scene and a row for each line, voiced or waiting, each played in place (the film
// stays loaded out of sight) and each to be pointed at in the next message; and beside it, what the voice still needs,
// or the voice and voicing the lines waiting with its progress line by line; a film in the person's own voice records
// each line from the microphone instead. Only lines whose words changed are spoken, and paid for, again. A
// line's words are the film's own and are never translated.

import { SystemMessage, Translated, usePreferences } from './preferences';
import { ArrowLeft, AtSign, Check, Circle, FileAudio, FolderOpen, Loader, Mic, MoreHorizontal, Play, Search, Settings, Square, Star, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FilmTakeDone, LineTakes, RecordedFilm, Marked, MyVoice, Microphone, Reference, RoomMeasure, VoiceChoice, VoicedFilm, VoiceKind, VoiceView as VoiceSetUp } from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import { onSilence } from './preview';
import { reason } from './reason';
import { Toast } from './toast';
import { Select } from './select';
import { Prompter } from './prompter';
import { CleaningCard, FindingsCard, LineTakesPanel, STATE_LABEL, anIssue, clock, lineStateOf, toDo } from './voice-takes';
import { type MicrophoneDevice, type Taken, meterFill, microphoneTrouble, microphones, openMicrophone, recordFor, useRecorder } from './recorder';
import { ServiceMark } from './provider-logo';
import { StarVoice, providerOf } from './my-voice';
import { pluginText, type VoiceManifest } from '../../../../../plugins/sdk/plugin';

/** What a voice says when heard: the film's own first line, cut short, else a sentence in its language. */
export function sampleText(lines: { text: string }[], language?: string): string {
  const first = lines.find((line) => line.text.trim())?.text.trim();
  if (first) return first.length > 120 ? `${first.slice(0, 120)}…` : first;
  return language?.toLowerCase().startsWith('zh') ? '热量从高处流向低处，除非你推它一把。' : 'Heat moves downhill, unless you push it.';
}

/** The name of the person's own recording a film's voice names (`recording:<name>`), or null for a provider's voice. */
export function recordingOf(voice: string | null | undefined): string | null {
  return voice?.startsWith('recording:') ? voice.slice('recording:'.length) : null;
}

/** The voices a provider offers whose name, language or id hold the words typed. */
export function voicesFound(choices: VoiceChoice[], words: string): VoiceChoice[] {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  return choices.filter((c) => wanted.every((w) => `${c.name} ${c.language ?? ''} ${c.id}`.toLowerCase().includes(w)));
}

/**
 * The voices of the providers set up, to choose the film's from without leaving it: a provider, its voices searched,
 * each heard saying the film's own first line, and the one chosen used through the agent, which writes the film's
 * voice and speaks its lines again. Keys and new providers stay in Settings.
 */
function VoicePicker({
  plugins,
  providers,
  current,
  sample,
  canGenerate,
  mine,
  onMine,
  onUse,
  onSetUp,
}: {
  providers: VoiceSetUp[];
  /** My voice, offered first and starred into. */
  mine: MyVoice[];
  onMine(next: MyVoice[]): void;
  /** The voice plugins, for their names. */
  plugins: Marked<VoiceManifest>[];
  /** The film's voice as it writes it, `provider:voice`, if it has one. */
  current: string | undefined;
  sample: string;
  canGenerate: boolean;
  /** Has the agent give the film this voice and speak its lines again. */
  onUse(voice: string): void;
  onSetUp(kind: VoiceKind): void;
}) {
  const { t: tr } = usePreferences();
  const [currentKind, currentId] = current ? (current.split(/:(.*)/s) as [VoiceKind, string]) : [undefined, undefined];
  const [kind, setKind] = useState<VoiceKind>(providers.find((p) => p.kind === currentKind)?.kind ?? providers[0]!.kind);
  const [choices, setChoices] = useState<Record<string, VoiceChoice[] | 'loading' | string>>({});
  const [words, setWords] = useState('');
  const [chosen, setChosen] = useState<string | null>(kind === currentKind ? (currentId ?? null) : null);
  const [hearing, setHearing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const setup = providers.find((p) => p.kind === kind)!;
  const input = { kind, settings: setup.settings };
  useEffect(() => {
    if (choices[kind]) return;
    setChoices((c) => ({ ...c, [kind]: 'loading' }));
    window.studio.voiceChoices(input).then(
      (found) => setChoices((c) => ({ ...c, [kind]: found })),
      (e) => setChoices((c) => ({ ...c, [kind]: reason(e) })),
    );
  }, [kind]);
  // The sample is held outside the page, so leaving the page or the window stops it here.
  useEffect(() => {
    const stop = onSilence(() => audio.current?.pause());
    return () => {
      stop();
      audio.current?.pause();
    };
  }, []);
  const listed = choices[kind];
  const found = Array.isArray(listed) ? voicesFound(listed, words).slice(0, 200) : [];

  async function hear(id: string) {
    audio.current?.pause();
    setError(null);
    setHearing(id);
    try {
      const url = await window.studio.sampleVoice(input, id, sample);
      audio.current = new Audio(url);
      await audio.current.play();
    } catch (e) {
      setError(reason(e));
    } finally {
      setHearing(null);
    }
  }
  function use() {
    if (!chosen) return;
    setError(null);
    onUse(`${kind}:${chosen}`);
  }

  const isCurrent = (id: string) => kind === currentKind && id === currentId;
  // My voice's voices of the providers set up, offered first: a clone, or a voice starred, with its note.
  const kept = mine.flatMap((m) => {
    const of = providerOf(m.voice);
    return of && !m.clone?.gone && providers.some((p) => p.kind === of.kind) ? [{ ...m, ...of }] : [];
  });
  return (
    <section className="voice-card voice-picker" aria-label={tr("Choose a voice")}>
      <span className="eyebrow">{tr("Choose a voice")}</span>
      {kept.length > 0 && (
        <ul className="voice-choices voice-mine" role="listbox" aria-label={tr("My voice")}>
          {kept.map((m) => (
            <li key={m.voice} role="option" aria-selected={kind === m.kind && chosen === m.id} className={kind === m.kind && chosen === m.id ? 'chosen' : undefined}>
              <button
                type="button"
                className="voice-choice"
                onClick={() => {
                  setKind(m.kind);
                  setChosen(m.id);
                }}
              >
                <strong>
                  <Star size={12} fill="currentColor" /> {m.note || m.id}
                  {m.source === 'clone' && <span className="voice-tag clone">{tr("Clone")}</span>}
                </strong>
                <span className="mono">{m.voice}</span>
              </button>
              {kind === m.kind && isCurrent(m.id) && <span className="motion-state used">{tr("In use")}</span>}
            </li>
          ))}
        </ul>
      )}
      {providers.length > 1 && (
        <div className="voice-kinds" role="group" aria-label={tr("Voice provider")}>
          {providers.map((p) => (
            <button
              key={p.kind}
              type="button"
              className="chip"
              aria-pressed={kind === p.kind}
              onClick={() => {
                setKind(p.kind);
                setChosen(p.kind === currentKind ? (currentId ?? null) : null);
                setWords('');
              }}
            >
              <ServiceMark mark={plugins.find((known) => known.id === p.kind)?.mark} name={plugins.find((known) => known.id === p.kind)?.name ?? p.kind} className="chip-mark" />
              {plugins.find((known) => known.id === p.kind)?.name ?? p.kind}
            </button>
          ))}
        </div>
      )}
      <label className="library-search voice-search">
        <Search size={14} />
        <input type="search" value={words} placeholder={tr("Search voices")} aria-label={tr("Search voices")} onChange={(e) => setWords(e.target.value)} />
      </label>
      {listed === 'loading' || listed === undefined ? (
        <p className="note">
          <Loader size={12} className="spin" /> {tr("Listing the voices…")}
        </p>
      ) : typeof listed === 'string' ? (
        <p className="error">
          <SystemMessage text={listed} error />
        </p>
      ) : (
        <ul className="voice-choices" role="listbox" aria-label={tr("Voices")}>
          {found.map((c) => (
            <li key={c.id} role="option" aria-selected={chosen === c.id} className={chosen === c.id ? 'chosen' : undefined}>
              <button type="button" className="voice-choice" onClick={() => setChosen(c.id)}>
                <strong>{c.name}</strong>
                <span className="mono">{c.language ? `${c.language} · ${c.id}` : c.id}</span>
              </button>
              {isCurrent(c.id) && <span className="motion-state used">{tr("In use")}</span>}
              <StarVoice voice={`${kind}:${c.id}`} mine={mine} onMine={onMine} onError={setError} />
              <button
                type="button"
                className="icon-button"
                aria-label={tr("Hear {0}", {0: c.name})}
                data-tip={tr("Hear it say the first line")}
                disabled={hearing !== null}
                onClick={() => void hear(c.id)}
              >
                {hearing === c.id ? <Loader size={14} className="spin" /> : <Volume2 size={14} />}
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="note">{tr("No voice has all of those words.")}</li>}
        </ul>
      )}
      {error && (
        <Toast tone="error" onClose={() => setError(null)}>
          <SystemMessage text={error} error />
        </Toast>
      )}
      <p className="note">{tr("Hearing a voice uses a little of your provider’s allowance.")}</p>
      <div className="voice-actions">
        <button
          type="button"
          className="button primary"
          disabled={!chosen || isCurrent(chosen) || !canGenerate}
          data-tip={canGenerate ? tr("The agent changes the film’s voice and speaks its lines again") : tr("Waits until the agent is ready")}
          onClick={use}
        >
          <Mic size={14} />
          {tr("Use this voice")}
        </button>
        <button type="button" className="button quiet" onClick={() => onSetUp(kind)}>
          <Settings size={14} /> {tr("Keys and providers")}
        </button>
      </div>
    </section>
  );
}

/** A scene's lines that say something, by scene, for the script. */
export function scriptOf(film: FilmInfo) {
  return film.scenes
    .map((scene, index) => ({ scene, index, lines: scene.lines.filter((line) => line.text.trim()) }))
    .filter((entry) => entry.lines.length);
}

export function VoiceView({
  focusTarget,
  film,
  t,
  playing,
  canGenerate,
  busy,
  onSetUp,
  onGenerate,
  onOwnVoice,
  onPlay,
  onReference,
  onClose,
}: {
  focusTarget?: { id: string };
  film: FilmInfo;
  /** Where the film is, and whether it plays, to light the line being said. */
  t: number;
  playing: boolean;
  /** Whether the project's agent is connected and idle, to apply a voice. */
  canGenerate: boolean;
  /** Something else is changing the film (a turn, an import, a check, an export): voicing waits for it. */
  busy: boolean;
  /** Opens Settings on a voice provider. */
  onSetUp(kind: VoiceKind): void;
  /** Asks the project's agent to apply a voice (or choose one) and synthesize the narration. */
  onGenerate(voice?: string): void;
  /** Asks the project's agent to make the film's voice the person's own recording, to record its lines here. */
  onOwnVoice(): void;
  /** Plays the film from one moment to another, where a line or a scene is said. */
  onPlay(start: number, end: number): void;
  /** Points at a line in the next message. */
  onReference(ref: Reference): void;
  /** Back to the picture. */
  onClose(): void;
}) {
  const { t: tr, chinese, preferences, save } = usePreferences();
  const [voices, setVoices] = useState<VoiceSetUp[] | null>(null);
  const [mine, setMine] = useState<MyVoice[]>([]);
  const [plugins, setPlugins] = useState<Marked<VoiceManifest>[]>([]);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [voiced, setVoiced] = useState<VoicedFilm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState<Taken | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** What a whole take, an imported recording or imported clips came to. */
  const [filmTaken, setFilmTaken] = useState<(FilmTakeDone & { clips?: boolean; missing?: string[]; asides?: RecordedFilm['asides'] }) | null>(null);
  const [takeList, setTakeList] = useState<LineTakes[]>([]);
  const [filter, setFilter] = useState<'all' | 'todo' | 'issues'>('all');
  const [opened, setOpened] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  /** The prompter, in the script's place: the lines it reads. */
  const [prompting, setPrompting] = useState<{ id: string; text: string }[] | null>(null);
  /** The clone chosen to fill lines (else My voice's default clone, or its first), and the lines it is filling. */
  const [fillClone, setFillClone] = useState<string | null>(null);
  const [lastFill, setLastFill] = useState<string | null>(null);
  const [filling, setFilling] = useState<string[] | null>(null);
  const recordingFilm = recordingOf(film.voice) !== null;
  // A film in the person's own voice: each line's takes, read again whenever the film is built or a take changes.
  const readTakeList = useCallback(() => {
    if (!recordingFilm) return;
    window.studio.takes().then(setTakeList, (e: unknown) => setError(reason(e)));
    window.studio.fillClone().then(setLastFill, (e: unknown) => setError(reason(e)));
  }, [recordingFilm]);
  useEffect(readTakeList, [readTakeList, film]);
  const take = useRecorder(preferences.microphone?.device, {
    onSaved: (done) => {
      setTaken(done);
      readTakeList();
    },
    onError: setError,
    onNotice: setNotice,
  });
  // The providers are read again whenever Settings changes, so setting one up shows at once.
  useEffect(() => {
    let live = true;
    const read = () =>
      Promise.all([window.studio.voices(), window.studio.voicePlugins(), window.studio.myVoices()]).then(
        ([found, known, kept]) => {
          if (!live) return;
          setPlugins(known);
          setVoices(found);
          setMine(kept);
        },
        (e) => live && setError(reason(e)),
      );
    void read();
    const stop = window.studio.onSettingsChanged(() => void read());
    return () => {
      live = false;
      stop();
    };
  }, []);
  useEffect(() => window.studio.onVoiceProgress(setProgress), []);
  // Esc goes back to the picture, unless a dialog or a menu is open over the view.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.dialog, .menu') || prompting) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="combobox"]')) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'Escape') {
        // Esc drops a take being recorded, then closes a line opened, then leaves the view.
        if (taking) taking();
        else if (opened) setOpened(null);
        else onClose();
        return;
      }
      // J and K move between the lines shown, Enter opens one, R records it (or stops the take).
      const ids = shownIds.current;
      const at = focused ? ids.indexOf(focused) : -1;
      if (event.key === 'j' || event.key === 'k') {
        const next = ids[Math.min(ids.length - 1, Math.max(0, at + (event.key === 'j' ? 1 : -1)))];
        if (next) {
          setFocused(next);
          document.getElementById(`voice-line-${next}`)?.scrollIntoView({ block: 'nearest' });
        }
      } else if (event.key === 'Enter' && focused && recordingFilm) setOpened((was) => (was === focused ? null : focused));
      else if (event.key === 'r' && recordingFilm) {
        if (take.take && !take.take.saving) take.stop();
        else if (!take.take && focused && !busy) void take.start(focused);
      } else if (event.key === 'f' && recordingFilm && focused && canFill.current(focused)) void fill.current([focused]);
      else return;
      event.preventDefault();
    };
    const taking = take.take && !take.take.saving ? take.cancel : null;
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose, take, opened, focused, recordingFilm, busy, prompting]);
  const shownIds = useRef<string[]>([]);
  // The F key reads the latest of these, without the handler being added again for each render.
  const canFill = useRef<(line: string) => boolean>(() => false);
  const fill = useRef<(lines: string[]) => Promise<void>>(async () => {});

  const script = scriptOf(film);
  const lines = script.flatMap((entry) => entry.lines);
  const waiting = lines.filter((line) => !film.speech[line.id]);
  const characters = waiting.reduce((sum, line) => sum + line.text.length, 0);
  // A recording of the person's own is no provider's: nothing here speaks over it; each line is recorded here, a take each.
  const recording = recordingFilm;
  // A film in the person's own voice: each line's state from its takes, the filter, and what is left to record.
  const takesBy = new Map(takeList.map((entry) => [entry.line, entry]));
  const stateOf = (line: { id: string; text: string }) => lineStateOf(line.text, takesBy.get(line.id));
  const shown = (line: { id: string; text: string }) =>
    !recording || filter === 'all' || (filter === 'todo' ? toDo(stateOf(line)) : anIssue(stateOf(line)));
  shownIds.current = lines.filter(shown).map((line) => line.id);
  // A request during a take waits for the script to return, without interrupting the prompter.
  const [pendingFocus, setPendingFocus] = useState(focusTarget);
  useEffect(() => setPendingFocus(focusTarget), [focusTarget]);
  useEffect(() => {
    if (!pendingFocus || prompting) return;
    const { id } = pendingFocus;
    const line = lines.find((entry) => entry.id === id);
    if (!line) {
      setNotice(tr("Voice line not found: {0}", { 0: id }));
    } else if (!shown(line)) {
      setFilter('all');
      return;
    } else {
      setFocused(id);
      document.getElementById(`voice-line-${id}`)?.scrollIntoView({ block: 'center' });
    }
    setPendingFocus(undefined);
  }, [pendingFocus, prompting, filter]);
  const toRecord = lines.filter((line) => toDo(stateOf(line)));
  const filledCount = lines.filter((line) => stateOf(line) === 'filled').length;
  // A line with no usable take may be filled by a clone of the person's voice: one alone, or all at once.
  const fillable = (line: { id: string; text: string }) => { const state = stateOf(line); return toDo(state) || state === 'filled'; };
  const clones = mine.filter((m) => m.clone && !m.clone.gone && !(m.clone.expires && Date.parse(m.clone.expires) <= Date.now()));
  // The clone chosen here, else the one that last filled the film, else My voice's default clone, else the first.
  const chosenClone = [fillClone, lastFill].map((voice) => clones.find((m) => m.voice === voice)).find(Boolean)?.voice
    ?? (clones.find((m) => m.default) ?? clones[0])?.voice;
  const fillBlocked = busy || !!take.take || !!prompting || !!filling || !chosenClone;
  canFill.current = (id) => {
    const line = lines.find((l) => l.id === id);
    return !!line && fillable(line) && !fillBlocked;
  };
  fill.current = async (ids) => {
    setError(null);
    setFilling(ids);
    try {
      setVoiced(await window.studio.fillLines(ids, chosenClone));
    } catch (e) {
      setError(reason(e));
    } finally {
      setFilling(null);
      readTakeList();
    }
  };
  const spoken = lines.reduce((sum, line) => sum + (film.speech[line.id]?.seconds ?? 0), 0);
  /** The prompter, on the lines left to record. */
  function recordNext() {
    if (toRecord.length) setPrompting(toRecord);
  }
  const kind = film.voice?.split(':')[0] as VoiceKind | undefined;
  const provider = plugins.find((p) => p.id === kind);
  const ready = voices?.some((v) => v.kind === kind);
  // The default of My voice, what a film with none is offered: a provider's voice once that provider is set up.
  const preferred = mine.find((m) => m.default && !m.clone?.gone);
  const preferredOf = preferred && providerOf(preferred.voice);
  const selectedVoice = preferredOf && voices?.some((v) => v.hasKey && v.kind === preferredOf.kind) ? preferred!.voice : undefined;
  const ownFirst = !!preferred && !preferredOf;

  async function voice() {
    setError(null);
    setVoiced(null);
    setProgress({ done: 0, of: lines.length });
    try {
      setVoiced(await window.studio.voiceFilm());
    } catch (e) {
      setError(reason(e));
    } finally {
      setProgress(null);
    }
  }

  // Recording the lines in the person's own voice, offered beside the AI voices to a film with none.
  const ownVoice = !film.voice && (
    <button type="button" className="button" onClick={onOwnVoice} disabled={!canGenerate}
      data-tip={tr("The agent sets the film’s voice to your recording; you record each line here")}>
      <Circle size={14} /> {tr("Use my own voice")}
    </button>
  );

  /** What stands between the film and its voice, or null once it can speak. */
  function setup() {
    if (!voices) {
      return error ? (
        <p className="error" role="alert">
          <SystemMessage text={error} error />
        </p>
      ) : (
        <p className="note">
          <Loader size={12} className="spin" /> {tr("Looking at your voice providers…")}
        </p>
      );
    }
    if (!voices.length) {
      return (
        <>
          <p className="note">{tr("Choose a provider to speak the film’s lines. Models shows how to get its key; it stays in this computer’s keychain.")}</p>
          {ownVoice && <div className="voice-actions">{ownVoice}</div>}
          <div className="presets voice-providers">
            {plugins.map((p) => (
              <button key={p.id} type="button" className="preset" onClick={() => onSetUp(p.id)}>
                <span className="preset-name">
                  <ServiceMark mark={p.mark} name={p.name} className="preset-mark" />
                  <strong>{p.name}</strong>
                </span>
                <span>{pluginText(p, p.note, chinese)}</span>
              </button>
            ))}
          </div>
        </>
      );
    }
    if (!film.voice) {
      return (
        <>
          <p className="note">
            {ownFirst
              ? tr("Your default voice is your own: record the lines here once the agent sets it as the film’s voice.")
              : selectedVoice
              ? tr("Your default voice is {0}. The agent will apply it to this film and generate the narration.", {0: selectedVoice})
              : tr("No narration voice is selected for this film. Star one in My voice, or let the agent choose a voice that suits the script.")}
            {' '}
            {tr("Generating speech may use your provider’s paid allowance.")}
          </p>
          {!canGenerate && <p className="note">{tr("The agent must be connected and idle to generate narration.")}</p>}
          <div className="voice-actions">
            {ownFirst && ownVoice}
            <button type="button" className={ownFirst ? 'button' : 'button primary'} onClick={() => onGenerate(selectedVoice)} disabled={!canGenerate}>
              <Mic size={14} /> {tr("Generate with agent")}
            </button>
            {!ownFirst && ownVoice}
          </div>
        </>
      );
    }
    if (!provider) {
      return (
        <p className="error">
          {tr("The film’s voice,")} <code className="mono">{film.voice}</code>
          {tr(", is not one the Studio speaks through: ask the agent to choose a voice from {0}.", { 0: plugins.map((p) => p.name).join(', ') })}
        </p>
      );
    }
    if (!ready) {
      return (
        <>
          <p className="note">
            {tr("The film speaks in")} <code className="mono">{film.voice}</code>
            {tr("; set")} {provider.name} {tr("up to voice it.")}
          </p>
          <div className="voice-actions">
            <button type="button" className="button primary" onClick={() => onSetUp(provider.id)}>
              {tr("Set up")} {provider.name}
            </button>
          </div>
        </>
      );
    }
    return null;
  }

  const blocked = setup();
  const keyed = useMemo(() => (voices ?? []).filter((v) => v.hasKey), [voices]);
  const picker = keyed.length > 0 && (
    <VoicePicker
      plugins={plugins}
      providers={keyed}
      current={film.voice ?? undefined}
      sample={sampleText(lines, film.voice?.split(':')[1])}
      canGenerate={canGenerate}
      mine={mine}
      onMine={setMine}
      onUse={onGenerate}
      onSetUp={onSetUp}
    />
  );
  return (
    <div className="centre-view centre-wide voice-view" data-recording={!!take.take || !!prompting || undefined}>
      <div className="library-head">
        <button type="button" className="button quiet" onClick={onClose} data-tip={tr("Back to the picture")} data-key="Esc">
          <ArrowLeft size={14} />
          {tr("Picture")}
        </button>
        <h2>
          <Translated text="Voice" />
        </h2>
        {lines.length > 0 && !recording && (
          <span className="note">{tr("{0} lines · {1} voiced · {2} waiting", {0: lines.length, 1: lines.length - waiting.length, 2: waiting.length})}</span>
        )}
        {lines.length > 0 && recording && (
          <>
            <span className="note">
              {filledCount
                ? tr("{0} lines · {1} recorded · {2} filled by AI · {3} to record · {4}", { 0: lines.length, 1: lines.length - toRecord.length - filledCount, 2: filledCount, 3: toRecord.length, 4: clock(spoken) })
                : tr("{0} lines · {1} recorded · {2} to record · {3}", { 0: lines.length, 1: lines.length - toRecord.length, 2: toRecord.length, 3: clock(spoken) })}
            </span>
            <span className="spacer" />
            <div className="segmented voice-filter" role="group" aria-label={tr("Show")}>
              {(['all', 'todo', 'issues'] as const).map((which) => (
                <button key={which} type="button" aria-pressed={filter === which} onClick={() => setFilter(which)}>
                  {tr(which === 'all' ? 'All' : which === 'todo' ? 'To do' : 'Issues')}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="voice-body" data-update-draft={!!take.take}>
        {/* The script, read straight through: a card for each scene, a row for each line; or the prompter. */}
        <div className="voice-script">
          {prompting ? (
            <Prompter
              lines={prompting}
              device={preferences.microphone?.device}
              onSaved={(done) => {
                if (done.warning) setNotice(done.warning);
                readTakeList();
              }}
              onFilmSaved={(done) => {
                setFilmTaken(done);
                readTakeList();
              }}
              onChanged={readTakeList}
              onError={setError}
              onClose={(line) => {
                setPrompting(null);
                readTakeList();
                if (line) {
                  setFocused(line);
                  requestAnimationFrame(() => document.getElementById(`voice-line-${line}`)?.scrollIntoView({ block: 'nearest' }));
                }
              }}
            />
          ) : lines.length ? (
            <ol className="voice-scenes">
              {script.filter((entry) => entry.lines.some(shown)).map(({ scene, index, lines: said }) => (
                <li key={scene.id} className="voice-scene-card">
                  <div className="voice-scene-head">
                    <span className="eyebrow">{tr("Scene {0}", {0: index + 1})}</span>
                    <span className="mono note">
                      {scene.start.toFixed(1)}–{(scene.start + scene.duration).toFixed(1)} {tr("s")}
                    </span>
                    <span className="spacer" />
                    <button type="button" className="button quiet" onClick={() => onPlay(scene.start, scene.start + scene.duration)}>
                      <Play size={13} />
                      {tr("Play this scene")}
                    </button>
                  </div>
                  <ol>
                    {said.filter(shown).map((line) => {
                      const speech = film.speech[line.id];
                      const state = recording ? stateOf(line) : null;
                      const lineTakes = takesBy.get(line.id);
                      const now = playing && t >= line.start && t < line.end;
                      const taking = take.take?.line === line.id ? take.take : null;
                      return (
                        <li
                          key={line.id}
                          id={`voice-line-${line.id}`}
                          className={`voice-line${recording ? ' recorded' : ''}${speech ? ' voiced' : ' waiting'}${now ? ' now' : ''}${taking ? ' taking' : ''}${focused === line.id ? ' focused' : ''}`}
                          onClick={() => setFocused(line.id)}
                        >
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={tr("Play this line in the film")}
                            data-tip={tr("Play this line in the film")}
                            onClick={() => onPlay(line.start, line.end)}
                          >
                            <Play size={14} />
                          </button>
                          <span className="voice-text">{line.text}</span>
                          <span className="voice-state">
                            {taking
                              ? taking.saving ? tr("Saving…") : (
                                <>
                                  <span className="voice-meter" aria-hidden="true"><span style={{ width: `${meterFill(take.level) * 100}%` }} /></span>
                                  {`● ${take.seconds.toFixed(1)} ${tr("s")}`}
                                </>
                              )
                              : state ? (
                                <>
                                  <span className={`voice-tag ${state}`}>{tr(STATE_LABEL[state])}</span>
                                  {state === 'filled' && (
                                    <span className="voice-tag ai" data-tip={tr("Said by your clone {0}: an export with it is labelled as holding AI speech", { 0: lineTakes!.filled! })}>
                                      {tr("AI")}
                                    </span>
                                  )}
                                  {speech && state !== 'words-changed' ? ` ${speech.seconds.toFixed(1)} ${tr("s")}` : ''}
                                </>
                              )
                              : speech ? `${speech.seconds.toFixed(1)} ${tr("s")}` : tr("Waiting")}
                          </span>
                          {recording && (
                            <button
                              type="button"
                              className="icon-button voice-open"
                              aria-label={tr("This line’s takes")}
                              aria-expanded={opened === line.id}
                              data-tip={tr("This line’s takes")}
                              data-key="Enter"
                              disabled={!lineTakes}
                              onClick={() => setOpened(opened === line.id ? null : line.id)}
                            >
                              <MoreHorizontal size={14} />
                            </button>
                          )}
                          {recording && (
                            <button
                              type="button"
                              className={`icon-button voice-record${taking ? ' on' : ''}`}
                              aria-label={taking ? tr("Stop recording") : tr("Record this line")}
                              data-tip={taking ? tr("Stop recording") : busy ? tr("Record when the agent has finished its turn") : tr("Record this line")}
                              disabled={(!!take.take && !taking) || !!taking?.saving || (busy && !taking)}
                              onClick={() => (taking ? take.stop() : void take.start(line.id))}
                            >
                              {taking?.saving ? <Loader size={14} className="spin" /> : taking ? <Square size={12} /> : <Circle size={12} />}
                            </button>
                          )}
                          {recording && (
                            <button
                              type="button"
                              className="icon-button voice-fill"
                              aria-label={tr("Fill this line with your clone")}
                              data-tip={
                                !clones.length ? tr("Clone your voice in Settings, under Voice, to fill the lines you do not record.")
                                : !fillable(line) ? tr("This line has its take")
                                : busy ? tr("Fill when the agent has finished its turn")
                                : tr("Fill this line with your clone")
                              }
                              data-key="F"
                              disabled={fillBlocked || !fillable(line)}
                              onClick={() => void fill.current([line.id])}
                            >
                              {filling?.includes(line.id) ? <Loader size={14} className="spin" /> : <Volume2 size={14} />}
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-button voice-ask"
                            aria-label={tr("Ask about {0}", {0: line.text})}
                            data-tip={tr("Add to your message")}
                            onClick={() => onReference({ kind: 'line', label: line.text, scene: scene.id, line: line.id, time: scene.start })}
                          >
                            <AtSign size={14} />
                          </button>
                          {opened === line.id && lineTakes && (
                            <LineTakesPanel line={line.id} takes={lineTakes} busy={busy || !!take.take} onChanged={readTakeList} onError={setError} />
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </li>
              ))}
            </ol>
          ) : (
            <p className="note">{tr("The film has no lines to speak yet: ask the agent to write what each scene says as its <Line>s.")}</p>
          )}
        </div>
        {/* The voice and the voicing beside the script, always in reach; until the film can speak, what it needs. */}
        <aside className="voice-side">
          {recording ? (
            <section className="voice-card" aria-label={tr("The film’s voice")}>
              <span className="eyebrow">{tr("The film’s voice")}</span>
              <strong className="mono">{film.voice}</strong>
              <span className="note">{tr("Your own voice: a take of each line, recorded here and cut to its speech. The Studio does not speak over it.")}</span>
            </section>
          ) : null}
          {recording && <MicrophoneCard microphone={preferences.microphone} busy={!!take.take} onChange={(microphone) => void save({ microphone })} onError={setError} />}
          {recording && (
            <section className="voice-card voice-generate" aria-label={tr("Record the lines")}>
              {toRecord.length ? (
                <>
                  <p className="note">
                    {clones.length
                      ? tr("{0} lines to record. R records the line chosen, F fills it with your clone, J and K move between lines.", { 0: toRecord.length })
                      : tr("{0} lines to record. R records the line chosen, J and K move between lines.", { 0: toRecord.length })}
                  </p>
                  <button type="button" className="button primary" disabled={!!take.take || busy || !!prompting} onClick={recordNext}
                    data-tip={busy ? tr("Record when the agent has finished its turn") : undefined}>
                    <Circle size={14} /> {tr("Record {0} lines", { 0: toRecord.length })}
                  </button>
                </>
              ) : (
                <p className="voice-done">
                  <Check size={14} /> {tr("Every line is recorded")}
                </p>
              )}
            </section>
          )}
          {recording && (
            <FillCard
              lines={lines.filter(fillable).map((line) => line.id)}
              clones={clones}
              chosen={chosenClone}
              filling={!!filling}
              busy={busy || !!take.take || !!prompting}
              onChoose={setFillClone}
              onFill={(ids) => void fill.current(ids)}
            />
          )}
          {recording && (
            <ImportCard
              firstLine={lines[0]?.id}
              busy={busy || !!take.take || !!prompting}
              onDone={(done, clips) => {
                setFilmTaken({ ...done, ...(clips ? { clips } : {}) });
                readTakeList();
              }}
              onError={setError}
            />
          )}
          {recording && <CleaningCard busy={busy || !!take.take} onChanged={readTakeList} onError={setError} />}
          {recording && (
            <FindingsCard
              lines={lines}
              takes={takeList}
              onOpen={(id) => {
                setFilter('all');
                setFocused(id);
                setOpened(id);
                requestAnimationFrame(() => document.getElementById(`voice-line-${id}`)?.scrollIntoView({ block: 'nearest' }));
              }}
            />
          )}
          {recording ? null : blocked ? (
            <>
              <section className="voice-card voice-setup">{blocked}</section>
              {!film.voice && picker}
            </>
          ) : (
            <>
            <section className="voice-card" aria-label={tr("The film’s voice")}>
              <span className="eyebrow">{tr("The film’s voice")}</span>
              <strong className="mono">{film.voice}</strong>
              <span className="note">
                <Check size={12} /> {provider!.name} ·{' '}
                {tr(film.captions ? (film.captions === 'words' ? 'Captions follow each word' : 'Captions show each line') : 'No captions in the picture')}
              </span>
            </section>
            {picker}
            <section className="voice-card voice-generate" aria-label={tr("Voice the film")}>
              {progress ? (
                <p className="note" role="status">
                  <Loader size={12} className="spin" /> {tr("Speaking line")} {Math.min(progress.done + 1, progress.of)} {tr("of")} {progress.of}…
                </p>
              ) : waiting.length ? (
                <p className="note">{tr("About {0} characters; your provider may charge for them.", {0: characters})}</p>
              ) : null}
              {waiting.length || progress ? (
                <button
                  type="button"
                  className="button primary"
                  disabled={!!progress || busy || !waiting.length}
                  data-tip={busy ? tr("Voice the film when the agent has finished its turn") : undefined}
                  onClick={() => void voice()}
                >
                  {progress ? <Loader size={14} className="spin" /> : <Mic size={14} />}
                  {tr("Voice {0} lines", {0: waiting.length})}
                </button>
              ) : (
                <p className="voice-done">
                  <Check size={14} /> {tr("Every line is voiced")}
                </p>
              )}
            </section>
            </>
          )}
        </aside>
      </div>
      {voiced && voiced.recorded !== undefined && (
        <Toast duration={6000} onClose={() => setVoiced(null)}>
          {tr("Filled {0} lines with your clone ({1} spoken now); {2} keep your recording. A take you record later replaces a fill.", { 0: voiced.spoken + voiced.kept, 1: voiced.spoken, 2: voiced.recorded })}
        </Toast>
      )}
      {voiced && voiced.recorded === undefined && (
        <Toast duration={6000} onClose={() => setVoiced(null)}>
          {voiced.spoken
            ? tr("Spoke {0} line{1}: {2} characters, {3} s of speech.", {0: voiced.spoken, 1: voiced.spoken === 1 ? '' : 's', 2: voiced.characters, 3: voiced.seconds.toFixed(1)})
            : tr("Nothing changed: every line was spoken already.")}
          {voiced.kept ? tr(" Kept {0}.", {0: voiced.kept}) : ''} {tr("The film plays with it now.")}
        </Toast>
      )}
      {taken && (
        <Toast duration={taken.clipped || taken.end !== 'stopped' ? 8000 : 4000} tone={taken.clipped ? 'error' : undefined} onClose={() => setTaken(null)}>
          {tr("Recorded: {0} s. The film plays with it now.", {0: taken.done.seconds.toFixed(1)})}
          {taken.end === 'lost' && <> {tr("The microphone was disconnected: what was recorded before is kept.")}</>}
          {taken.end === 'longest' && <> {tr("The take reached its longest and stopped.")}</>}
          {taken.clipped && <> {tr("It clipped: move back from the microphone or turn its input down, and record it again.")}</>}
        </Toast>
      )}
      {filmTaken && (
        <Toast duration={8000} tone={filmTaken.failed.length ? 'error' : undefined} onClose={() => setFilmTaken(null)}>
          {filmTaken.clips ? tr("Took {0} clips as the lines’ takes.", { 0: filmTaken.lines.length }) : tr("The take was cut into {0} lines.", { 0: filmTaken.lines.length })}
          {filmTaken.failed.map((failed) => (
            <span key={failed.line} className="voice-failed">“{lines.find((l) => l.id === failed.line)?.text ?? failed.line}” <SystemMessage text={failed.reason} error /></span>
          ))}
          {filmTaken.missing?.length ? <span> {tr("No clip for {0} lines in the folder: they keep what they had.", { 0: filmTaken.missing.length })}</span> : null}
          {filmTaken.asides?.length ? (
            <span> {tr("Said between the lines, and in no clip:")} {filmTaken.asides.map((aside) => `“${aside.text}” ${clock(aside.at)}`).join(', ')}</span>
          ) : null}
        </Toast>
      )}
      {notice && (
        <Toast duration={6000} onClose={() => setNotice(null)}>
          <SystemMessage text={notice} />
        </Toast>
      )}
      {error && (voices || recording) && (
        <Toast tone="error" onClose={() => setError(null)}>
          <SystemMessage text={error} error />
        </Toast>
      )}
    </div>
  );
}

/**
 * A narration made elsewhere, taken as the lines' takes and cleaned as a recorded one: a recording of the lines read in
 * turn (matched to them by its words, so it needs a transcriber), or a folder of clips named by the lines' ids.
 */
/**
 * The lines left to record said by a clone of the person's voice instead, each marked Filled until a take replaces it:
 * the clone chosen among My voice's (the default first), each line paid for at its provider.
 */
function FillCard({ lines, clones, chosen, filling, busy, onChoose, onFill }: {
  /** The lines with no usable take, filled or not. */
  lines: string[];
  /** My voice's clones still at their providers, and the one that fills. */
  clones: MyVoice[];
  chosen: string | undefined;
  /** Lines are being filled, from here or from a line's own button. */
  filling: boolean;
  busy: boolean;
  onChoose(clone: string): void;
  onFill(lines: string[]): void;
}) {
  const { t: tr } = usePreferences();
  if (!lines.length) return null;
  return (
    <section className="voice-card" aria-label={tr("Fill with your clone")}>
      <span className="eyebrow">{tr("Fill with your clone")}</span>
      {clones.length ? (
        <>
          <span className="note">{tr("Lines you do not record are said by your clone and marked Filled; a take you record later replaces a fill. Each line is paid for at its provider.")}</span>
          {clones.length > 1 && (
            <Select aria-label={tr("The clone that fills")} value={chosen ?? ''} options={clones.map((m) => ({ value: m.voice, label: m.note ? `${m.note} · ${m.voice}` : m.voice }))} onValueChange={onChoose} />
          )}
          <button type="button" className="button" disabled={busy || filling || !chosen} onClick={() => onFill(lines)}>
            {filling ? <Loader size={14} className="spin" /> : <Volume2 size={14} />} {tr("Fill {0} lines", { 0: lines.length })}
          </button>
        </>
      ) : (
        <span className="note">{tr("Clone your voice in Settings, under Voice, to fill the lines you do not record.")}</span>
      )}
    </section>
  );
}

function ImportCard({ firstLine, busy, onDone, onError }: {
  firstLine: string | undefined;
  busy: boolean;
  onDone(done: FilmTakeDone, clips: boolean): void;
  onError(message: string): void;
}) {
  const { t: tr } = usePreferences();
  const [importing, setImporting] = useState<'take' | 'clips' | null>(null);
  const bring = async (what: 'take' | 'clips') => {
    setImporting(what);
    try {
      const done = what === 'take' ? await window.studio.importTake() : await window.studio.importClips();
      if (done) onDone(done, what === 'clips');
    } catch (e) {
      onError(reason(e));
    } finally {
      setImporting(null);
    }
  };
  return (
    <section className="voice-card" aria-label={tr("Made elsewhere")}>
      <span className="eyebrow">{tr("Made elsewhere")}</span>
      <p className="note">
        {tr("A recording of the lines read in turn is matched to them by its words. Clips are one a line, each named by its line’s id, as {0}.mp3.", { 0: firstLine ?? 'line' })}
      </p>
      <div className="voice-import">
        <button type="button" className="button" disabled={busy || !!importing} onClick={() => void bring('take')}>
          {importing === 'take' ? <Loader size={14} className="spin" /> : <FileAudio size={14} />} {tr("Import a recording")}
        </button>
        <button type="button" className="button" disabled={busy || !!importing} onClick={() => void bring('clips')}>
          {importing === 'clips' ? <Loader size={14} className="spin" /> : <FolderOpen size={14} />} {tr("Import clips")}
        </button>
      </div>
    </section>
  );
}

/**
 * The microphone a film in the person's own voice is recorded from: which one (the system's default unless chosen; the
 * names show once the Studio may use one), its level live, and the room measured for denoising.
 */
export function MicrophoneCard({ microphone, busy, onChange, onError }: {
  microphone: Microphone | undefined;
  /** A take is being recorded: the card waits. */
  busy: boolean;
  onChange(microphone: Microphone): void;
  onError(message: string): void;
}) {
  const { t: tr } = usePreferences();
  const [devices, setDevices] = useState<MicrophoneDevice[]>([]);
  const [measuring, setMeasuring] = useState<number | null>(null);
  const [measured, setMeasured] = useState<RoomMeasure | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => void microphones().then((found) => live && setDevices(found), () => {});
    read();
    navigator.mediaDevices.addEventListener('devicechange', read);
    return () => {
      live = false;
      navigator.mediaDevices.removeEventListener('devicechange', read);
    };
  }, [measuring]);
  const chosen = microphone?.device && devices.some((d) => d.id === microphone.device) ? microphone.device : '';

  async function measure() {
    setMeasured(null);
    let open;
    try {
      open = await openMicrophone(microphone?.device);
    } catch (error) {
      onError(microphoneTrouble(error));
      return;
    }
    const until = Date.now() + 5000;
    setMeasuring(5);
    const tick = setInterval(() => setMeasuring(Math.max(1, Math.ceil((until - Date.now()) / 1000))), 250);
    try {
      const { audio, type } = await recordFor(open, 5);
      const room = await window.studio.measureRoom(audio, type);
      setMeasured(room);
      onChange({ ...microphone, floor: room.floor });
    } catch (error) {
      onError(reason(error));
    } finally {
      clearInterval(tick);
      setMeasuring(null);
    }
  }

  return (
    <section className="voice-card voice-microphone" aria-label={tr("Microphone")}>
      <span className="eyebrow">{tr("Microphone")}</span>
      <Select
        aria-label={tr("Microphone")}
        value={chosen}
        disabled={busy || measuring !== null}
        options={[{ value: '', label: tr("The system’s default") }, ...devices.map((d, i) => ({ value: d.id, label: d.label || tr("Microphone {0}", { 0: i + 1 }) }))]}
        onValueChange={(device) => onChange({ ...microphone, device: device || undefined, floor: device === (microphone?.device ?? '') ? microphone?.floor : undefined })}
      />
      {microphone?.device && !chosen && devices.length > 0 && <p className="note">{tr("The chosen microphone is not connected: recording from the system’s default.")}</p>}
      <span className="note">
        {microphone?.floor !== undefined
          ? tr("The room’s floor: {0} dB.", { 0: microphone.floor.toFixed(1) })
          : tr("Measure the room once, in silence, so noise can be told from your voice.")}
      </span>
      {measured?.warnings.map((warning) => (
        <p key={warning} className="note voice-warning">{tr(warning)}</p>
      ))}
      <button type="button" className="button" disabled={busy || measuring !== null} onClick={() => void measure()}>
        {measuring !== null ? <><Loader size={14} className="spin" /> {tr("Stay silent… {0}", { 0: measuring })}</> : tr("Measure the room")}
      </button>
    </section>
  );
}
