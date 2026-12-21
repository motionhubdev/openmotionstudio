// My voice (docs/prd/your-own-voice.md): the voices the person keeps, at the top of Settings' Voice Services. Each with
// its source as a tag, its note, Hear, Make default and Remove; a voice is starred into it from a provider's voices.
// Below it, a voice cloned in five steps (ADR 0058), the samples clones are made from, and Delete everything.

import { Loader, Mic, Square, Star, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CONSENT_MINE, CONSENT_OTHER, CONSENT_SAID_BY_OTHER, type Marked, type MyVoice, type VoiceKind, type VoiceSample, type VoiceView } from '../../shared/api';
import { pluginText, type VoiceManifest } from '../../../../../plugins/sdk/plugin';
import { Dialog } from './dialog';
import { SystemMessage, usePreferences } from './preferences';
import { type Capture, type OpenMicrophone, capture, meterFill, microphoneTrouble, openMicrophone } from './recorder';
import { reason } from './reason';
import { Toast, useToast } from './toast';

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

/** Whether a clone is no longer at its provider: deleted there, or dropped unspoken at its expiry. */
const gone = (m: MyVoice): boolean => !!m.clone && (!!m.clone.gone || (!!m.clone.expires && Date.parse(m.clone.expires) <= Date.now()));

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
                    {m.clone && gone(m) ? ` · ${tr("No longer at its provider")}` : ''}
                    {m.clone?.expires && !gone(m) ? ` · ${tr("Hear it before {0}, or its provider drops it", { 0: new Date(m.clone.expires).toLocaleDateString() })}` : ''}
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
                {m.clone && !gone(m) && (
                  <button type="button" className="quiet" onClick={() => void change(() => window.studio.forgetClone(m.voice))}>
                    {tr("Forget")}
                  </button>
                )}
                {(m.source !== 'clone' || gone(m)) && (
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

/** The passage a sample is read from, after its consent: about a minute at an easy pace, every kind of sentence. */
export const PASSAGE =
  'Every film begins with a single line. I read this at an easy pace, the way I would tell a friend about something I care about. Some sentences are short. Others wander a little further before they reach their end, and that is fine. Numbers matter too: three, seventeen, two thousand and twenty-six. So do questions: did the light change, or did I? Now I lower my voice, almost to a whisper, and then I bring it back to where it began. The morning was cold and bright, the river ran fast under the bridge, and somewhere a bell rang twice. That is the end of the passage.';

type Step = 'provider' | 'whose' | 'sample' | 'send' | 'hear';

/**
 * Clone a voice, in Settings alone: the provider (set up, and saying what a clone costs), whose voice, the consent
 * ticked, a sample read (the consent first) or chosen and checked, what leaves the computer, then the clone heard and
 * kept. The main process checks the consent again and keeps it with the clone.
 */
export function CloneVoice({ plugins, voices, samples, onSamples, onMine, onClose }: {
  plugins: Marked<VoiceManifest>[];
  voices: VoiceView[];
  samples: VoiceSample[];
  onSamples(next: VoiceSample[]): void;
  onMine(next: MyVoice[]): void;
  onClose(): void;
}) {
  const { t: tr, chinese, preferences } = usePreferences();
  const cloners = plugins.filter((p) => p.capabilities.includes('clone'));
  const [step, setStep] = useState<Step>('provider');
  const [provider, setProvider] = useState<string | null>(cloners.find((p) => voices.some((v) => v.kind === p.id))?.id ?? null);
  const [someoneElse, setSomeoneElse] = useState(false);
  const [owner, setOwner] = useState('');
  const [consented, setConsented] = useState(false);
  const [sample, setSample] = useState<VoiceSample | null>(null);
  const [name, setName] = useState('');
  const [denoise, setDenoise] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<MyVoice | null>(null);
  const [recording, setRecording] = useState<{ since: number; level: number } | null>(null);
  const live = useRef<{ capture: Capture; microphone: OpenMicrophone } | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => {
    live.current?.capture.cancel();
    audio.current?.pause();
  }, []);
  useEffect(() => {
    if (!recording) return;
    let frame = 0;
    const read = () => {
      const current = live.current;
      if (current) setRecording((was) => (was ? { ...was, level: current.microphone.level().rms } : was));
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => cancelAnimationFrame(frame);
  }, [recording !== null]);

  const plugin = cloners.find((p) => p.id === provider);
  const who = someoneElse ? owner.trim() : '';
  const consent = who ? tr(CONSENT_OTHER, { 0: who }) : tr(CONSENT_MINE);
  const said = who ? tr(CONSENT_SAID_BY_OTHER, { 0: who }) : tr(CONSENT_MINE);
  const chosen = sample && samples.some((s) => s.hash === sample.hash) ? sample : null;

  async function work<T>(what: string, task: () => Promise<T>): Promise<T | undefined> {
    setBusy(what);
    setError(null);
    try {
      return await task();
    } catch (e) {
      setError(reason(e));
      return undefined;
    } finally {
      setBusy(null);
    }
  }
  async function record() {
    setError(null);
    let microphone: OpenMicrophone;
    try {
      microphone = await openMicrophone(preferences.microphone?.device);
    } catch (e) {
      setError(microphoneTrouble(e));
      return;
    }
    const taking = capture(
      microphone,
      ({ audio: bytes, type }) => {
        live.current = null;
        setRecording(null);
        void work('keeping', async () => {
          const kept = await window.studio.recordSample(bytes, type);
          setSample(kept);
          onSamples(await window.studio.voiceSamples());
        });
      },
      (e) => {
        live.current = null;
        setRecording(null);
        setError(microphoneTrouble(e));
      },
    );
    live.current = { capture: taking, microphone };
    setRecording({ since: Date.now(), level: -120 });
  }
  async function choose() {
    await work('keeping', async () => {
      const kept = await window.studio.importSample();
      if (!kept) return;
      setSample(kept);
      onSamples(await window.studio.voiceSamples());
    });
  }
  async function clone() {
    if (!plugin || !chosen) return;
    const mine = await work('cloning', () =>
      window.studio.cloneVoice({
        provider: plugin.id,
        sample: chosen.hash,
        name: name.trim() || (who || tr('My voice')),
        owner: who || null,
        language: chinese ? 'zh' : 'en',
        denoise,
        consent: { accepted: consented, text: consent },
      }),
    );
    if (!mine) return;
    onMine(mine);
    setMade(mine.at(-1) ?? null);
    setStep('hear');
  }
  async function hear() {
    const setup = made && plugin && voices.find((v) => v.kind === plugin.id);
    const id = made && providerOf(made.voice)?.id;
    if (!setup || !id) return;
    await work('hearing', async () => {
      audio.current?.pause();
      audio.current = new Audio(await window.studio.sampleVoice({ kind: setup.kind, settings: setup.settings }, id, chinese ? '这是我克隆出来的声音，听起来像我吗？' : 'This is my cloned voice. Does it sound like me?'));
      await audio.current.play();
      onMine(await window.studio.myVoices());
    });
  }
  async function forget() {
    if (!made) return;
    const mine = await work('forgetting', () => window.studio.forgetClone(made.voice));
    if (mine) {
      onMine(mine);
      onClose();
    }
  }

  const seconds = recording ? Math.floor((Date.now() - recording.since) / 1000) : 0;
  return (
    <Dialog label={tr("Clone a voice")} onClose={() => !busy && !recording && onClose()} dismissible={!busy && !recording}>
      <div className="clone-flow" data-update-draft={!!(busy || recording || (!made && (name || owner || sample)))}>
        <h2>{tr("Clone a voice")}</h2>
        <ol className="clone-steps" aria-label={tr("Steps")}>
          {(['provider', 'whose', 'sample', 'send', 'hear'] as Step[]).map((s, i) => (
            <li key={s} className={s === step ? 'on' : ''}>{i + 1}</li>
          ))}
        </ol>
        {step === 'provider' && (
          <section>
            <h3>{tr("Where to clone it")}</h3>
            {!cloners.length && <p className="note">{tr("No voice service you can add clones a voice.")}</p>}
            {cloners.map((p) => {
              const set = voices.some((v) => v.kind === p.id);
              return (
                <label key={p.id} className={`clone-choice${set ? '' : ' off'}`}>
                  <input type="radio" name="clone-provider" checked={provider === p.id} disabled={!set} onChange={() => setProvider(p.id)} />
                  <span>
                    <strong>{p.name}</strong>
                    <span className="note">{set ? (p.cloning ? pluginText(p, p.cloning, chinese) : '') : tr("Set up {0} in Settings, under Voice, first.", { 0: p.name })}</span>
                  </span>
                </label>
              );
            })}
            <div className="dialog-actions">
              <button type="button" className="quiet" onClick={onClose}>{tr("Cancel")}</button>
              <button type="button" className="button primary" disabled={!plugin} onClick={() => setStep('whose')}>{tr("Next")}</button>
            </div>
          </section>
        )}
        {step === 'whose' && (
          <section>
            <h3>{tr("Whose voice")}</h3>
            <label className="clone-choice">
              <input type="radio" name="clone-whose" checked={!someoneElse} onChange={() => { setSomeoneElse(false); setConsented(false); }} />
              <span><strong>{tr("Mine")}</strong></span>
            </label>
            <label className="clone-choice">
              <input type="radio" name="clone-whose" checked={someoneElse} onChange={() => { setSomeoneElse(true); setConsented(false); }} />
              <span>
                <strong>{tr("Someone else’s, whose written permission I hold")}</strong>
                {someoneElse && (
                  <input type="text" value={owner} maxLength={60} placeholder={tr("Their name")} aria-label={tr("Their name")} onChange={(e) => { setOwner(e.target.value); setConsented(false); }} />
                )}
              </span>
            </label>
            <label className="clone-consent">
              <input type="checkbox" checked={consented} disabled={someoneElse && !who} onChange={(e) => setConsented(e.target.checked)} />
              <span>{consent}</span>
            </label>
            <div className="dialog-actions">
              <button type="button" className="quiet" onClick={() => setStep('provider')}>{tr("Back")}</button>
              <button type="button" className="button primary" disabled={!consented || (someoneElse && !who)} onClick={() => setStep('sample')}>{tr("Next")}</button>
            </div>
          </section>
        )}
        {step === 'sample' && (
          <section>
            <h3>{tr("The sample")}</h3>
            <p className="note">{who ? tr("{0} reads this aloud, about a minute, in a quiet room:", { 0: who }) : tr("Read this aloud, about a minute, in a quiet room:")}</p>
            <blockquote className="clone-passage">
              <strong>{said}</strong> {tr(PASSAGE)}
            </blockquote>
            <div className="clone-record">
              {recording ? (
                <>
                  <button type="button" className="button" onClick={() => live.current?.capture.stop()}>
                    <Square size={14} /> {tr("Stop · {0} s", { 0: seconds })}
                  </button>
                  <span className="voice-meter" aria-hidden="true"><span style={{ width: `${meterFill(recording.level) * 100}%` }} /></span>
                </>
              ) : (
                <>
                  <button type="button" className="button" disabled={busy !== null} onClick={() => void record()}>
                    <Mic size={14} /> {tr("Record")}
                  </button>
                  <button type="button" className="quiet" disabled={busy !== null} onClick={() => void choose()}>{tr("Choose a file…")}</button>
                  {busy === 'keeping' && <Loader size={14} className="spin" />}
                </>
              )}
            </div>
            {chosen && <p className="note">{tr("Sample checked: {0} s.", { 0: Math.round(chosen.seconds) })}</p>}
            <div className="dialog-actions">
              <button type="button" className="quiet" disabled={!!recording} onClick={() => setStep('whose')}>{tr("Back")}</button>
              <button type="button" className="button primary" disabled={!chosen || !!recording || busy !== null} onClick={() => setStep('send')}>{tr("Next")}</button>
            </div>
          </section>
        )}
        {step === 'send' && plugin && chosen && (
          <section>
            <h3>{tr("What leaves this computer")}</h3>
            <p>{tr("The sample ({0} s) goes to {1}, under your account, and is cloned there. The Studio keeps the sample here until you delete it.", { 0: Math.round(chosen.seconds), 1: plugin.name })}</p>
            {plugin.cloning && <p className="note">{pluginText(plugin, plugin.cloning, chinese)}</p>}
            <label className="clone-name">
              <span>{tr("Name at {0}", { 0: plugin.name })}</span>
              <input type="text" value={name} maxLength={40} placeholder={who || tr('My voice')} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="clone-consent">
              <input type="checkbox" checked={denoise} onChange={(e) => setDenoise(e.target.checked)} />
              <span>{tr("Reduce the sample’s noise")}</span>
            </label>
            <div className="dialog-actions">
              <button type="button" className="quiet" disabled={busy !== null} onClick={() => setStep('sample')}>{tr("Back")}</button>
              <button type="button" className="button primary" disabled={busy !== null} onClick={() => void clone()}>
                {busy === 'cloning' ? <Loader size={14} className="spin" /> : null} {tr("Clone")}
              </button>
            </div>
          </section>
        )}
        {step === 'hear' && made && (
          <section>
            <h3>{tr("Hear it")}</h3>
            <p>{tr("{0} is in My voice.", { 0: made.voice })}</p>
            {made.clone?.expires && <p className="note">{tr("Hear it now: its provider keeps a clone once it has spoken, and charges for it then.")}</p>}
            <div className="dialog-actions">
              <button type="button" className="quiet" disabled={busy !== null} onClick={() => void forget()}>{tr("Forget it")}</button>
              <button type="button" className="button" disabled={busy !== null} onClick={() => void hear()}>
                {busy === 'hearing' ? <Loader size={14} className="spin" /> : <Volume2 size={14} />} {tr("Hear it")}
              </button>
              <button type="button" className="button primary" disabled={busy !== null} onClick={onClose}>{tr("Keep")}</button>
            </div>
          </section>
        )}
        {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}
      </div>
    </Dialog>
  );
}

/**
 * The samples clones were made from, each heard, saved as a copy or deleted (asking first when a clone was made from
 * it); Clone a voice; and Delete everything about my voice, saying what stays on this computer.
 */
export function MyVoiceClones({ plugins, voices, mine, onMine }: {
  plugins: Marked<VoiceManifest>[];
  voices: VoiceView[];
  mine: MyVoice[];
  onMine(next: MyVoice[]): void;
}) {
  const { t: tr } = usePreferences();
  const [samples, setSamples] = useState<VoiceSample[]>([]);
  const [cloning, setCloning] = useState(false);
  const [asking, setAsking] = useState<'sample' | 'all' | null>(null);
  const [doomed, setDoomed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { notify, toast } = useToast();
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    window.studio.voiceSamples().then(setSamples, (e) => setError(reason(e)));
    return () => audio.current?.pause();
  }, []);
  async function run(task: () => Promise<void>) {
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(reason(e));
    }
  }
  const usedBy = (hash: string) => mine.some((m) => m.clone?.sample === hash && !gone(m));
  const remove = (hash: string, confirmed: boolean) => run(async () => setSamples(await window.studio.removeSample(hash, confirmed)));
  return (
    <section className="my-voice-clones" aria-label={tr("Samples")}>
      <div className="my-voice-actions">
        <button type="button" className="button" onClick={() => setCloning(true)}>{tr("Clone a voice")}</button>
        {(samples.length > 0 || mine.some((m) => m.clone)) && (
          <button type="button" className="quiet" onClick={() => setAsking('all')}>{tr("Delete everything about my voice")}</button>
        )}
      </div>
      {samples.length > 0 && (
        <>
          <h3>{tr("Samples")}</h3>
          <ul className="my-voice-list">
            {samples.map((s) => (
              <li key={s.hash} className="my-voice-row sample-row">
                <span className="voice-tag clone">{tr("Sample")}</span>
                <span className="who">
                  <strong>{new Date(s.at).toLocaleString()}</strong>
                  <span className="note">{tr("{0} s", { 0: Math.round(s.seconds) })}{usedBy(s.hash) ? ` · ${tr("a clone was made from it")}` : ''}</span>
                </span>
                <button type="button" className="icon-button" aria-label={tr("Hear the sample")} data-tip={tr("Hear the sample")} onClick={() => void run(async () => {
                  audio.current?.pause();
                  audio.current = new Audio(await window.studio.sampleAudio(s.hash));
                  await audio.current.play();
                })}>
                  <Volume2 size={14} />
                </button>
                <button type="button" className="quiet" onClick={() => void run(async () => {
                  if (await window.studio.saveSampleCopy(s.hash)) notify(tr("Saved a copy of the sample."));
                })}>{tr("Save a copy")}</button>
                <button type="button" className="quiet" onClick={() => (usedBy(s.hash) ? (setDoomed(s.hash), setAsking('sample')) : void remove(s.hash, false))}>{tr("Delete")}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {cloning && <CloneVoice plugins={plugins} voices={voices} samples={samples} onSamples={setSamples} onMine={onMine} onClose={() => setCloning(false)} />}
      {asking === 'sample' && doomed && (
        <Dialog label={tr("Delete this sample?")} onClose={() => setAsking(null)}>
          <h2>{tr("Delete this sample?")}</h2>
          <p className="confirmation-detail">{tr("A clone was made from it. The clone stays at its provider; only the recording here is deleted.")}</p>
          <div className="dialog-actions">
            <button type="button" className="quiet" onClick={() => setAsking(null)}>{tr("Cancel")}</button>
            <button type="button" className="button primary" onClick={() => { setAsking(null); void remove(doomed, true); }}>{tr("Delete")}</button>
          </div>
        </Dialog>
      )}
      {asking === 'all' && (
        <Dialog label={tr("Delete everything about my voice?")} onClose={() => setAsking(null)}>
          <h2>{tr("Delete everything about my voice?")}</h2>
          <p className="confirmation-detail">{tr("Every clone is deleted at its provider and every sample here. What stays on this computer: the takes in your projects (each project's .oms/takes/), their clips in voice/, and any copies of samples you saved.")}</p>
          <div className="dialog-actions">
            <button type="button" className="quiet" onClick={() => setAsking(null)}>{tr("Cancel")}</button>
            <button type="button" className="button primary" onClick={() => {
              setAsking(null);
              void run(async () => {
                const { failed } = await window.studio.forgetMyVoice();
                setSamples(await window.studio.voiceSamples());
                onMine(await window.studio.myVoices());
                if (failed.length) setError(failed.map((f) => `${f.voice}: ${f.reason}`).join('\n'));
                else notify(tr("Every clone and sample is deleted."));
              });
            }}>{tr("Delete everything")}</button>
          </div>
        </Dialog>
      )}
      {toast}
      {error && (
        <Toast tone="error" onClose={() => setError(null)}>
          <SystemMessage text={error} error />
        </Toast>
      )}
    </section>
  );
}
