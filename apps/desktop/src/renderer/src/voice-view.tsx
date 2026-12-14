// The film's voice (ADR 0012), a view of its own across the workspace beside the assistant, in place of the stage, the
// timeline and the project tools. Until it can speak: which provider to speak through, each opening its guide in
// Settings; then the film's voice, which the agent writes (the Studio never edits film.tsx). Then the script read
// straight through, a card for each scene and a row for each line, voiced or waiting, each played in place (the film
// stays loaded out of sight) and each to be pointed at in the next message; and beside it, what the voice still needs,
// or the voice and voicing the lines waiting with its progress line by line; a film in the person's own voice records
// each line from the microphone instead. Only lines whose words changed are spoken, and paid for, again. A
// line's words are the film's own and are never translated.

import { SystemMessage, Translated, usePreferences } from './preferences';
import { ArrowLeft, AtSign, Check, Circle, Loader, Mic, Play, Search, Settings, Square, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Marked, Reference, TakeDone, VoiceChoice, VoicedFilm, VoiceKind, VoiceView as VoiceSetUp } from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import { onSilence } from './preview';
import { reason } from './reason';
import { Toast } from './toast';
import { ServiceMark } from './provider-logo';
import { pluginText, type VoiceManifest } from '../../../../../plugins/sdk/plugin';

/** A take stops by itself at this length, under what the Studio keeps of one line (MAX_TAKE in recording.ts). */
const LONGEST_TAKE = 290_000;

/** Why the microphone gave no sound, in words the person can act on. */
export function microphoneTrouble(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'The Studio may not use the microphone. Allow OpenMotionStudio in your system’s privacy settings for the microphone, then record again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone is connected.';
  if (name === 'NotReadableError') return 'The microphone is in use by another app, or the system could not open it.';
  return reason(error);
}

/**
 * Recording a take of one line at a time, from the default microphone, as it gives it (no noise suppression, gain or
 * echo cancellation: the raw take is kept and cleaned later); stopping it sends it to be made the line's clip.
 */
function useRecorder(onDone: (done: TakeDone) => void, onError: (message: string) => void) {
  const [take, setTake] = useState<{ line: string; since: number; saving: boolean } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!take || take.saving) return;
    const tick = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(tick);
  }, [take]);
  // Leaving the view, or recording another line, drops a take not yet stopped.
  useEffect(() => () => {
    const live = recorder.current;
    recorder.current = null;
    if (live && live.state !== 'inactive') live.stop();
  }, []);

  const start = useCallback(async (line: string) => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      onError(microphoneTrouble(e));
      return;
    }
    const type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    const live = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 256_000 });
    const chunks: Blob[] = [];
    live.ondataavailable = (event) => event.data.size && chunks.push(event.data);
    live.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      if (recorder.current !== live) return;
      recorder.current = null;
      setTake((was) => (was ? { ...was, saving: true } : was));
      void new Blob(chunks, { type: live.mimeType })
        .arrayBuffer()
        .then((audio) => window.studio.recordTake(line, new Uint8Array(audio), live.mimeType))
        .then(onDone, (e) => onError(reason(e)))
        .finally(() => setTake(null));
    };
    const last = recorder.current;
    recorder.current = live;
    if (last && last.state !== 'inactive') last.stop();
    live.start(1000);
    setTake({ line, since: Date.now(), saving: false });
    setNow(Date.now());
    setTimeout(() => recorder.current === live && live.state === 'recording' && live.stop(), LONGEST_TAKE);
  }, [onDone, onError]);
  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);
  return { take, seconds: take ? Math.max(0, (now - take.since) / 1000) : 0, start, stop };
}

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
  onUse,
  onSetUp,
}: {
  providers: VoiceSetUp[];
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
  async function use() {
    if (!chosen) return;
    setError(null);
    try {
      // Remembered as the provider's chosen voice, as Settings remembers one, then given to the film by the agent.
      await window.studio.saveVoice({ ...input, voiceId: chosen });
      onUse(`${kind}:${chosen}`);
    } catch (e) {
      setError(reason(e));
    }
  }

  const isCurrent = (id: string) => kind === currentKind && id === currentId;
  return (
    <section className="voice-card voice-picker" aria-label={tr("Choose a voice")}>
      <span className="eyebrow">{tr("Choose a voice")}</span>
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
          onClick={() => void use()}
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
  film,
  t,
  playing,
  canGenerate,
  busy,
  onSetUp,
  onGenerate,
  onPlay,
  onReference,
  onClose,
}: {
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
  /** Plays the film from one moment to another, where a line or a scene is said. */
  onPlay(start: number, end: number): void;
  /** Points at a line in the next message. */
  onReference(ref: Reference): void;
  /** Back to the picture. */
  onClose(): void;
}) {
  const { t: tr, chinese } = usePreferences();
  const [voices, setVoices] = useState<VoiceSetUp[] | null>(null);
  const [plugins, setPlugins] = useState<Marked<VoiceManifest>[]>([]);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [voiced, setVoiced] = useState<VoicedFilm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState<TakeDone | null>(null);
  const take = useRecorder(setTaken, setError);
  // The providers are read again whenever Settings changes, so setting one up shows at once.
  useEffect(() => {
    let live = true;
    const read = () =>
      Promise.all([window.studio.voices(), window.studio.voicePlugins()]).then(
        ([found, known]) => {
          if (!live) return;
          setPlugins(known);
          setVoices(found);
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
      if (event.key === 'Escape' && !document.querySelector('.dialog, .menu')) onClose();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  const script = scriptOf(film);
  const lines = script.flatMap((entry) => entry.lines);
  const waiting = lines.filter((line) => !film.speech[line.id]);
  const characters = waiting.reduce((sum, line) => sum + line.text.length, 0);
  // A recording of the person's own is no provider's: nothing here speaks over it; each line is recorded here, a take each.
  const recording = recordingOf(film.voice) !== null;
  const kind = film.voice?.split(':')[0] as VoiceKind | undefined;
  const provider = plugins.find((p) => p.id === kind);
  const ready = voices?.some((v) => v.kind === kind);
  const selected = voices?.find((v) => v.hasKey && v.voiceId);
  const selectedVoice = selected ? `${selected.kind}:${selected.voiceId}` : undefined;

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
            {selected
              ? tr("Your selected voice is {0}:{1}. The agent will apply it to this film and generate the narration.", {0: selected.kind, 1: selected.voiceId})
              : tr("No narration voice is selected for this film. Choose one in Voice settings, or let the agent choose a voice that suits the script.")}
            {' '}
            {tr("Generating speech may use your provider’s paid allowance.")}
          </p>
          {!canGenerate && <p className="note">{tr("The agent must be connected and idle to generate narration.")}</p>}
          <div className="voice-actions">
            <button type="button" className="button primary" onClick={() => onGenerate(selectedVoice)} disabled={!canGenerate}>
              <Mic size={14} /> {tr("Generate with agent")}
            </button>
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
      onUse={onGenerate}
      onSetUp={onSetUp}
    />
  );
  return (
    <div className="centre-view centre-wide voice-view">
      <div className="library-head">
        <button type="button" className="button quiet" onClick={onClose} data-tip={tr("Back to the picture")} data-key="Esc">
          <ArrowLeft size={14} />
          {tr("Picture")}
        </button>
        <h2>
          <Translated text="Voice" />
        </h2>
        {lines.length > 0 && (
          <span className="note">{tr("{0} lines · {1} voiced · {2} waiting", {0: lines.length, 1: lines.length - waiting.length, 2: waiting.length})}</span>
        )}
      </div>
      <div className="voice-body">
        {/* The script, read straight through: a card for each scene, a row for each line. */}
        <div className="voice-script">
          {lines.length ? (
            <ol className="voice-scenes">
              {script.map(({ scene, index, lines: said }) => (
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
                    {said.map((line) => {
                      const speech = film.speech[line.id];
                      const now = playing && t >= line.start && t < line.end;
                      const taking = take.take?.line === line.id ? take.take : null;
                      return (
                        <li key={line.id} className={`voice-line${recording ? ' recorded' : ''}${speech ? ' voiced' : ' waiting'}${now ? ' now' : ''}${taking ? ' taking' : ''}`}>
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
                              ? taking.saving ? tr("Saving…") : `● ${take.seconds.toFixed(1)} ${tr("s")}`
                              : speech ? `${speech.seconds.toFixed(1)} ${tr("s")}` : tr("Waiting")}
                          </span>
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
                          <button
                            type="button"
                            className="icon-button voice-ask"
                            aria-label={tr("Ask about {0}", {0: line.text})}
                            data-tip={tr("Add to your message")}
                            onClick={() => onReference({ kind: 'line', label: line.text, scene: scene.id, line: line.id, time: scene.start })}
                          >
                            <AtSign size={14} />
                          </button>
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
              {waiting.length ? (
                <p className="note">{tr("{0} lines are not recorded yet: record each with its ● button.", {0: waiting.length})}</p>
              ) : (
                <p className="voice-done">
                  <Check size={14} /> {tr("Every line is voiced")}
                </p>
              )}
            </section>
          ) : blocked ? (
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
      {voiced && (
        <Toast duration={6000} onClose={() => setVoiced(null)}>
          {voiced.spoken
            ? tr("Spoke {0} line{1}: {2} characters, {3} s of speech.", {0: voiced.spoken, 1: voiced.spoken === 1 ? '' : 's', 2: voiced.characters, 3: voiced.seconds.toFixed(1)})
            : tr("Nothing changed: every line was spoken already.")}
          {voiced.kept ? tr(" Kept {0}.", {0: voiced.kept}) : ''} {tr("The film plays with it now.")}
        </Toast>
      )}
      {taken && (
        <Toast duration={4000} onClose={() => setTaken(null)}>
          {tr("Recorded: {0} s. The film plays with it now.", {0: taken.seconds.toFixed(1)})}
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
