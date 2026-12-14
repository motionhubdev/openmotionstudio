// My voice (docs/prd/your-own-voice.md): the voices the person keeps, at the top of Settings' Voice Services. Each with
// its source as a tag, its note, Hear, Make default and Remove; a voice is starred into it from a provider's voices.

import { Loader, Star, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MyVoice, VoiceKind, VoiceView } from '../../shared/api';
import { SystemMessage, usePreferences } from './preferences';
import { reason } from './reason';
import { Toast } from './toast';

/** What each source is called as a tag. */
export const SOURCE_LABEL: Record<MyVoice['source'], string> = { recording: 'Recording', clone: 'Clone', ai: 'AI voice' };

/** A sentence a voice says when heard, in the language its id suggests. */
export const heardSentence = (voice: string): string =>
  /(^|[:_-])zh|chinese|mandarin|cantonese/i.test(voice) ? '热量从高处流向低处，除非你推它一把。' : 'Heat moves downhill, unless you push it.';

/** The provider of a voice as a film writes it, `provider:id`, and its id; null for a recording. */
export function providerOf(voice: string): { kind: VoiceKind; id: string } | null {
  const [kind, id] = voice.split(/:(.*)/s);
  return kind && kind !== 'recording' && id ? { kind: kind as VoiceKind, id } : null;
}

/** Whether a voice is in My voice, and a star that keeps it there or takes it out. */
export function StarVoice({ voice, mine, onMine, onError }: {
  voice: string;
  mine: MyVoice[];
  onMine(next: MyVoice[]): void;
  onError(message: string): void;
}) {
  const { t: tr } = usePreferences();
  const kept = mine.find((m) => m.voice === voice);
  const [busy, setBusy] = useState(false);
  // A clone joins and leaves by being made and forgotten, not by its star.
  if (kept?.source === 'clone') return null;
  return (
    <button
      type="button"
      className={`icon-button voice-star${kept ? ' on' : ''}`}
      aria-pressed={!!kept}
      aria-label={kept ? tr("Take out of My voice") : tr("Keep in My voice")}
      data-tip={kept ? tr("Take out of My voice") : tr("Keep in My voice")}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          onMine(kept ? await window.studio.removeMyVoice(voice) : await window.studio.saveMyVoice({ voice }));
        } catch (e) {
          onError(reason(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Star size={14} fill={kept ? 'currentColor' : 'none'} />
    </button>
  );
}

/**
 * The list of My voice: each voice the person keeps, its tag, provider and note, heard through its provider, made the
 * default (the voice a film with none is offered first) or removed.
 */
export function MyVoiceList({ mine, voices, names, onMine }: {
  mine: MyVoice[] | null;
  /** The providers set up, to hear a voice through. */
  voices: VoiceView[];
  /** The voice plugins' names, by id. */
  names: Record<string, string>;
  onMine(next: MyVoice[]): void;
}) {
  const { t: tr } = usePreferences();
  const [error, setError] = useState<string | null>(null);
  const [hearing, setHearing] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => audio.current?.pause(), []);
  async function change(work: () => Promise<MyVoice[]>) {
    setError(null);
    try {
      onMine(await work());
    } catch (e) {
      setError(reason(e));
    }
  }
  async function hear(voice: string) {
    const provider = providerOf(voice);
    const setup = provider && voices.find((v) => v.kind === provider.kind);
    if (!provider || !setup) return;
    audio.current?.pause();
    setError(null);
    setHearing(voice);
    try {
      audio.current = new Audio(await window.studio.sampleVoice({ kind: setup.kind, settings: setup.settings }, provider.id, heardSentence(voice)));
      await audio.current.play();
    } catch (e) {
      setError(reason(e));
    } finally {
      setHearing(null);
    }
  }
  return (
    <section className="my-voice" aria-label={tr("My voice")}>
      <h3>{tr("My voice")}</h3>
      {mine === null ? (
        <p className="note">
          <Loader size={12} className="spin" /> {tr("Loading…")}
        </p>
      ) : !mine.length ? (
        <p className="note">{tr("The voices you use: your recording, your clones, and the AI voices you star. The agent offers them first.")}</p>
      ) : (
        <ul className="my-voice-list">
          {mine.map((m) => {
            const provider = providerOf(m.voice);
            const set = provider && voices.some((v) => v.kind === provider.kind);
            return (
              <li key={m.voice} className="my-voice-row" data-voice={m.voice}>
                <span className={`voice-tag ${m.source}`}>{tr(SOURCE_LABEL[m.source])}</span>
                <span className="who">
                  <strong className="mono">{m.voice}</strong>
                  <span className="note">
                    {provider ? (names[provider.kind] ?? provider.kind) : tr("Recorded in the Voice view")}
                    {m.clone?.owner ? ` · ${tr("the voice of {0}", { 0: m.clone.owner })}` : ''}
                    {m.clone?.gone ? ` · ${tr("No longer at its provider")}` : ''}
                  </span>
                </span>
                <input
                  type="text"
                  className="my-voice-note"
                  defaultValue={m.note ?? ''}
                  maxLength={80}
                  placeholder={tr("A note, as “product”")}
                  aria-label={tr("Note for {0}", { 0: m.voice })}
                  onBlur={(e) => {
                    if (e.target.value.trim() !== (m.note ?? '')) void change(() => window.studio.saveMyVoice({ voice: m.voice, note: e.target.value }));
                  }}
                />
                {!provider && <span />}
                {provider && (
                  <button type="button" className="icon-button" aria-label={tr("Hear {0}", { 0: m.voice })} data-tip={set ? tr("Hear it") : tr("Set up {0} to hear it", { 0: names[provider.kind] ?? provider.kind })} disabled={!set || hearing !== null} onClick={() => void hear(m.voice)}>
                    {hearing === m.voice ? <Loader size={14} className="spin" /> : <Volume2 size={14} />}
                  </button>
                )}
                {m.default ? (
                  <span className="motion-state used">{tr("Default")}</span>
                ) : (
                  <button type="button" className="quiet" onClick={() => void change(() => window.studio.saveMyVoice({ voice: m.voice, default: true }))}>
                    {tr("Make default")}
                  </button>
                )}
                {(m.source !== 'clone' || m.clone?.gone) && (
                  <button type="button" className="quiet" onClick={() => void change(() => window.studio.removeMyVoice(m.voice))}>
                    {tr("Remove")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <Toast tone="error" onClose={() => setError(null)}>
          <SystemMessage text={error} error />
        </Toast>
      )}
    </section>
  );
}
