// Settings, a page over Home or the editor: General (theme, language, launch at login), the model providers, the
// person's own coding agents (ADR 0008), the voice providers (ADR 0012), and the workspace.
// Provider secrets remain in the main process and are never read back.

import { SystemMessage, Translated, usePreferences } from './preferences';
import { UpdateSettings } from './updates';
import { flushSync } from 'react-dom';
import { Dialog } from './dialog';
import { Select } from './select';
import { ArrowLeft, Check, ChevronRight, ExternalLink, Folder, KeyRound, Loader, Plus, RefreshCw, Volume2 } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import type {
  Maker,
  Marked,
  PluginListing,
  AgentModel,
  AgentChoice,
  AgentSettings,
  Agents,
  HarnessState,
  HarnessView,
  ProviderInput,
  ProviderTest,
  Providers,
  ProviderView,
  VoiceChoice,
  VoiceInput,
  VoiceKind,
  VoiceView,
  WorkspaceSettings,
} from '../../shared/api';
import { reason } from './reason';
import { ServiceMark } from './provider-logo';
import { Toast } from './toast';
import { pluginText, type VoiceManifest } from '../../../../../plugins/sdk/plugin';
import { BY_ADDRESS, ServiceFields, ServiceTiles, WayChoice, fromView, fromWay, makerName, makerNote, wayOf } from './model-service';


const SAMPLE = { zh: '热量从高处流向低处，除非你推它一把。', en: 'Heat moves downhill, unless you push it.' };

/** A plugin's settings as the form starts them: the person's saved ones, else each one's default. */
const startSettings = (plugin: VoiceManifest, view: VoiceView | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(plugin.settings).map(([name, s]) => [name, view?.settings[name] ?? s.default ?? '']));

/** A voice provider (its plugin): how to get its key, the key and what else it needs, a voice to hear, and what a film writes for it. */
function VoicePane({
  plugin,
  view,
  onVoices,
}: {
  plugin: Marked<VoiceManifest>;
  view: VoiceView | undefined;
  onVoices(voices: VoiceView[]): void;
  onClose(): void;
}) {
  const { t: tr, chinese } = usePreferences();
  const pt = (text: string) => pluginText(plugin, text, chinese);
  const kind = plugin.id;
  const [draft, setDraft] = useState<Required<Pick<VoiceInput, 'kind' | 'settings'>> & { key: string }>({ kind, settings: startSettings(plugin, view), key: '' });
  const [choices, setChoices] = useState<VoiceChoice[] | null>(null);
  const [voice, setVoice] = useState(view?.voiceId ?? '');
  const [sample, setSample] = useState<string | null>(null);
  const [busy, setBusy] = useState<'saving' | 'listing' | 'speaking' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceDirty, setVoiceDirty] = useState(false);
  const edit = (change: Partial<typeof draft>) => {
    setVoiceDirty(true);
    setDraft((d) => ({ ...d, ...change }));
  };
  const setSetting = (name: string, value: string) => edit({ settings: { ...draft.settings, [name]: value } });
  async function act<T>(what: 'saving' | 'listing' | 'speaking', work: () => Promise<T>): Promise<T | null> {
    setBusy(what);
    setError(null);
    try {
      return await work();
    } catch (e) {
      setError(reason(e));
      return null;
    } finally {
      setBusy(null);
    }
  }
  const chosen = choices?.find((c) => c.id === voice);
  /** Where the key is made: the chosen value's own page where a choice names one (a site per region), else the guide's. */
  const keyPage =
    Object.entries(plugin.settings)
      .map(([name, s]) => s.enum?.find((e) => e.value === draft.settings[name])?.link)
      .find(Boolean) ?? plugin.guide.link;
  const sampleText = (chosen?.language ?? voice).toLowerCase().startsWith('zh') ? SAMPLE.zh : SAMPLE.en;
  return (
    <div data-update-draft={voiceDirty} className="provider-form agent-pane voice-pane">
      <div className="panel-head">
        <h2>{plugin.name}</h2>

      </div>
      <p className="note">{tr("Speaks a film’s lines into the project’s voice/, kept with the film; a line is spoken again only when its words change.")}</p>
      <ol className="guide">
        {plugin.guide.steps.map((step) => (
          <li key={step}>{pt(step)}</li>
        ))}
      </ol>
      <div className="fields">
        {Object.entries(plugin.settings).map(([name, s]) =>
          s.enum ? (
            // A choice among a few values as a row of buttons, as a model service's region and billing are.
            <div key={name} className="field-choice">
              <span>{pt(s.label)}</span>
              <span className="way-choice" role="radiogroup" aria-label={pt(s.label)}>
                {s.enum.map((e) => {
                  const on = (draft.settings[name] ?? '') === e.value;
                  return (
                    <button key={e.value} type="button" role="radio" aria-checked={on} className={on ? 'selected' : ''} data-value={e.value} onClick={() => !on && setSetting(name, e.value)}>
                      {pt(e.label)}
                    </button>
                  );
                })}
              </span>
            </div>
          ) : (
            <label key={name}>
              {pt(s.label)}
              <input type="text" className="mono" value={draft.settings[name] ?? ''} placeholder={s.placeholder} onChange={(e) => setSetting(name, e.target.value)} />
            </label>
          ),
        )}
        <label className="wide">
          <Translated text="Key" />
          <input
            type="password"
            value={draft.key}
            autoComplete="off"
            placeholder={view?.hasKey ? tr("Stored: leave empty to keep it") : tr("Your {0} key", {0: plugin.name})}
            onChange={(e) => edit({ key: e.target.value })}
          />
          <span className="hint">
            <KeyRound size={12} /> {tr("Sealed with this computer’s keychain. The Studio never shows it again.")}
          </span>
        </label>
        <label className="wide">
          <Translated text="Voice" />
          <span className="voice-pick">
            <Select
              editable
              aria-label={tr('Voice')}
              className="mono"
              value={voice}
              placeholder={choices ? tr('{0} voices: type to search', { 0: choices.length }) : tr('List the voices first')}
              options={(choices ?? []).map((c) => ({ value: c.id, label: c.language ? `${c.name} · ${c.language}` : c.name }))}
              onValueChange={(next) => {
                setVoice(next);
                setVoiceDirty(true);
                setSample(null);
              }}
            />
            <button
              type="button"
              className="button"
              disabled={busy !== null}
              onClick={() => void act('listing', () => window.studio.voiceChoices(draft)).then((found) => found && setChoices(found))}
            >
              {busy === 'listing' && <Loader size={14} className="spin" />}
              {tr("List voices")}
            </button>
          </span>

        </label>
      </div>
      {voice && (
        <div className="voice-sample">
          <button
            type="button"
            className="button"
            disabled={busy !== null}
            onClick={() => void act('speaking', () => window.studio.sampleVoice(draft, voice, sampleText)).then((url) => url && setSample(url))}
          >
            {busy === 'speaking' ? <Loader size={14} className="spin" /> : <Volume2 size={14} />}
            {tr("Hear it")}
          </button>
          {sample && <audio src={sample} controls autoPlay />}
          <p className="hint">
            {tr("Save this voice, then generate the film’s narration from Voice in the top bar.")}
          </p>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          <SystemMessage text={error} error />
        </p>
      )}
      <div className="actions">
        {view && (
          <button
            type="button"
            className="quiet"
            disabled={busy !== null}
            onClick={() => void act('saving', () => window.studio.removeVoice(kind)).then((next) => next && onVoices(next))}
          >
            <Translated text="Remove" />
          </button>
        )}
        <a className="button" href={keyPage} target="_blank" rel="noreferrer">
          <ExternalLink size={14} />
          {pt(plugin.guide.linkLabel)}
        </a>
        <span className="spacer" />
        <button
          type="button"
          className="button primary"
          data-action="save"
          disabled={busy !== null}
          onClick={() =>
            void act('saving', () => window.studio.saveVoice({ ...draft, voiceId: voice.trim() })).then((next) => {
              if (!next) return;
              setDraft(d => ({ ...d, key: '' }));
              setVoiceDirty(false);
              onVoices(next);

            })
          }
        >
          {busy === 'saving' && <Loader size={14} className="spin" />}
          {tr("Save")}
        </button>
      </div>
    </div>
  );
}

/** What each state of a coding agent is called. */
const STATES: Record<HarnessState, string> = { unknown: 'Status unavailable', missing: 'Not installed', old: 'Needs an update', 'signed-out': 'Not signed in', ready: 'Ready' };

type OutsideKind = HarnessView['kind'];

/** The models a coding agent offers, asked of it when shown: null while it is asked, empty when it could not say. */
export function useAgentModels(kind: OutsideKind | null): { models: AgentModel[] | null; error: string | null } {
  const [found, setFound] = useState<{ kind: OutsideKind; models: AgentModel[]; error: string | null } | null>(null);
  useEffect(() => {
    if (!kind) return;
    let live = true;
    window.studio.agentModels(kind).then(
      (models) => live && setFound({ kind, models, error: null }),
      (e) => live && setFound({ kind, models: [], error: reason(e) }),
    );
    return () => {
      live = false;
    };
  }, [kind]);
  return found && found.kind === kind ? found : { models: null, error: null };
}

/** The efforts a model takes; for the agent's own default model, any its models take. */
const effortsOf = (models: AgentModel[], model: string) =>
  models.find((m) => m.id === model)?.efforts ?? [...new Set(models.flatMap((m) => m.efforts))];

/**
 * A coding agent's model and effort. Claude Code takes a full model name as well as its aliases, so in Models
 * (`freeModel`) its model is typed, with the aliases offered.
 */
function ModelEffort({
  name,
  models,
  value,
  onChange,
  freeModel = false,
}: {
  /** The agent's name, as its default is called. */
  name: string;
  models: AgentModel[];
  value: { model: string; effort: string };
  onChange(change: { model?: string; effort?: string }): void;
  freeModel?: boolean;
}) {
  const { t, t: tr } = usePreferences();
  const efforts = effortsOf(models, value.model);
  return (
    <>
      <label>
        {tr("Model")}
        <Select aria-label={tr("Model")} editable={freeModel} className={freeModel ? 'mono' : ''} value={value.model} placeholder={tr("{0}'s default", {0: name})} onValueChange={model => onChange({ model })} options={[
          { value: '', label: t('Default') },
          ...models.map(model => ({ value: model.id, label: model.name })),
          ...(value.model && !models.some(model => model.id === value.model) ? [{ value: value.model, label: value.model }] : []),
        ]} />
      </label>
      {/* An agent that takes no effort of the Studio's choosing (its models say none) is not offered one. */}
      {(efforts.length > 0 || value.effort) && (
        <label>
          <Translated text="Effort" />
          <Select aria-label={t('Effort')} value={value.effort} onValueChange={effort => onChange({ effort })} options={[
            { value: '', label: t('Default') },
            ...efforts.map(effort => ({ value: effort, label: tr(effort) })),
            ...(value.effort && !efforts.includes(value.effort) ? [{ value: value.effort, label: value.effort }] : []),
          ]} />
        </label>
      )}
    </>
  );
}

/**
 * How a ready coding agent runs: its model and effort, and for Claude Code its fallback model and cap per turn. Claude
 * Code takes a full model name as well as its aliases, so its model is typed, with the aliases offered.
 */
function AgentSettingsFields({
  harness,
  value,
  onChange,
}: {
  harness: HarnessView;
  value: AgentChoice;
  onChange(next: AgentChoice): void;
}) {
  const { t: tr } = usePreferences();
  const { models, error } = useAgentModels(harness.kind);
  const claude = harness.protocol === 'claude-stream';
  return (
    <div className="fields">
      <ModelEffort name={harness.name} models={models ?? []} value={value} freeModel={claude} onChange={(change) => onChange({ ...value, ...change })} />
      {claude && (
        <>
          <label>
            <Translated text="Fallback model" />
            <input
              type="text"
              className="mono"
              list="claude-models"
              value={value.fallbackModel ?? ''}
              placeholder={tr("None")}
              onChange={(e) => onChange({ ...value, fallbackModel: e.target.value })}
            />
            <span className="hint">{tr("When its own model is overloaded.")}</span>
          </label>
          <label>
            {tr("Cap per turn, US$")}
            <input
              type="number"
              min="0.01"
              step="0.5"
              value={value.budgetUsd ?? ''}
              placeholder={tr("No cap")}
              onChange={(e) => onChange({ ...value, budgetUsd: e.target.value === '' ? null : Number(e.target.value) })}
            />
            <span className="hint">{tr("A turn stops when it has spent this much.")}</span>
          </label>
        </>
      )}
      {harness.protocol === 'acp' && !models?.length && !error && (
        <p className="hint wide">{tr("{0} lists its models once a project has talked to it.", { 0: harness.name })}</p>
      )}
      {error && <p className="hint wide"><SystemMessage text={error} error /></p>}
    </div>
  );
}

/** One of the person's own coding agents: where it stands, the one thing to do about it, and, ready, how it runs. */
function AgentPane({
  onSaved,
  harness,
  settings,
  onAgents,
}: {
  harness: HarnessView;
  settings: AgentSettings;
  onSaved(): void;
  onAgents(agents: Agents): void;
  onClose(): void;
}) {
  const { t: tr, system } = usePreferences();
  const [busy, setBusy] = useState<'checking' | 'signing-in' | 'saving' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<AgentChoice>(settings[harness.kind] ?? { model: '', effort: '' });
  const [dismissedStatus, setDismissedStatus] = useState(false);
  const [saved, setSaved] = useState(false);
  // Codex alone signs in through the Studio; every other agent with its own command, in a terminal.
  const signsInHere = harness.protocol === 'codex-app-server';
  async function act(kind: 'checking' | 'signing-in' | 'saving') {
    setDismissedStatus(false);
    setBusy(kind);
    setError(null);
    setSaved(false);
    try {
      onAgents(
        kind === 'signing-in'
          ? await window.studio.signInAgent(harness.kind)
          : kind === 'saving'
            ? await window.studio.saveAgentSettings(harness.kind, draft)
            : await window.studio.agents(),
      );
      if (kind === 'saving') { setSaved(true); onSaved(); }
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="provider-form agent-pane" data-update-draft={!saved && JSON.stringify(draft) !== JSON.stringify(settings[harness.kind])}>
      <div className="local-agent-heading">
        <h2>{tr('{0} settings', {0: harness.name})}</h2>
        <button type="button" className="button" disabled={busy !== null} onClick={() => void act('checking')}>
          {busy === 'checking' ? <Loader size={14} className="spin" /> : <RefreshCw size={14} />}
          {tr("Check again")}
        </button>
      </div>
      {harness.state === 'unknown' ? !dismissedStatus && (
        <div className="callout" role="status">
          <span>{tr('Could not read the status of {0}.', {0: harness.name})}</span>
          {harness.hint && <details><summary>{tr('Technical details')}</summary><pre>{harness.hint}</pre></details>}
          <button type="button" className="quiet" onClick={() => setDismissedStatus(true)}>{tr('Close')}</button>
        </div>
      ) : (
      <p className="note">
        {harness.state === 'ready'
          ? harness.protocol === 'acp'
            ? tr("Your own {0}, on its own sign-in and plan. Pick it for a project at the top of the assistant; the Studio gives it the film's tools, does its file work inside the project and asks you before it runs a command.", {0: harness.name})
            : tr("Your own {0}, on its own sign-in and plan. Pick it for a project at the top of the assistant; the Studio gives it the film's tools and asks you before it goes beyond its sandbox.", {0: harness.name})
          : harness.state === 'signed-out'
            ? signsInHere
              ? tr("{0} is installed. Sign in through it: your browser opens its sign-in, and the Studio never sees your account's credentials.", {0: harness.name})
              : tr("{0} is installed. {1}: it signs in on its own, and the Studio never sees your account's credentials.", {0: harness.name, 1: system(harness.hint ?? '')})
            : tr("{0}. The Studio looks for it where its installer puts it, never in a project.", {0: system(harness.hint ?? '')})}
      </p>
      )}
      {harness.state === 'ready' && (
        <AgentSettingsFields
          harness={harness}
          value={draft}
          onChange={(next) => {
            setDraft(next);
            setSaved(false);
          }}
        />
      )}
      {busy === 'signing-in' && <p className="note">{tr("Finish signing in in your browser; this waits for it.")}</p>}
      {saved && (
        <p className="test good" role="status">
          {harness.protocol === 'claude-stream'
            ? tr("Saved. {0} starts on it at your next message, in the same conversation.", {0: harness.name})
            : tr("Saved. {0} runs on it from your next message.", {0: harness.name})}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          <SystemMessage text={error} error />
        </p>
      )}
      <div className="actions">
        <span className="spacer" />

        {harness.link && (harness.state === 'missing' || harness.state === 'old') && (
          <a className="button primary" href={harness.link} target="_blank" rel="noreferrer">
            <ExternalLink size={14} />
            {harness.state === 'old' ? tr("Update") : tr("Install")} {harness.name}
          </a>
        )}
        {harness.state === 'signed-out' && signsInHere && (
          <button type="button" className="button primary" disabled={busy !== null} onClick={() => void act('signing-in')}>
            {busy === 'signing-in' && <Loader size={14} className="spin" />}
            {tr("Sign in")}
          </button>
        )}
        {harness.state === 'ready' && (
          <button type="button" className="button primary" disabled={busy !== null} data-action="save" onClick={() => void act('saving')}>
            {busy === 'saving' && <Loader size={14} className="spin" />}
            {tr("Save")}
          </button>
        )}
      </div>
    </div>
  );
}

function WorkspacePane() {
  const { t: tr } = usePreferences();
  const [workspace, setWorkspace] = useState<WorkspaceSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    window.studio.workspace().then(setWorkspace, (e) => setError(reason(e)));
  }, []);
  async function choose() {
    setBusy(true);
    setError(null);
    try {
      const next = await window.studio.chooseWorkspace();
      if (next) setWorkspace(next);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="provider-form agent-pane workspace-pane">
      <div className="panel-head">
        <h2><Translated text="Workspace" /></h2>

      </div>
      <p className="note"><Translated text="New films and copies of templates get their own folders here." /></p>
      <div className="fields">
        <label className="wide">
          <Translated text="Default workspace" />
          <input type="text" className="mono" readOnly aria-label={tr("Default workspace")} value={workspace?.path ?? ''} placeholder={tr("Loading…")} title={workspace?.path} />
        </label>
      </div>
      <div className="actions">
        <button type="button" className="button" disabled={busy} onClick={() => void choose()}>
          {busy ? <Loader size={14} className="spin" /> : <Folder size={14} />} {tr("Change folder")}
        </button>
      </div>
      <p className="note"><Translated text="Changes are saved immediately and apply to new projects. Existing projects stay where they are." /></p>
      {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}

    </div>
  );
}

/** The app-wide preferences: each choice is saved the moment it is made and applies to every window. */
function GeneralPane() {
  const { preferences, ready, save, t } = usePreferences();
  const [startup, setStartup] = useState<{ supported: boolean; enabled: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** When it last saved: each save a toast of its own. */
  const [saved, setSaved] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    const refresh = () =>
      window.studio.systemStartup().then(
        (next) => live && setStartup(next),
        (e) => live && setError(reason(e)),
      );
    void refresh();
    const stop = window.studio.onPreferencesChanged(() => void refresh());
    window.addEventListener('focus', refresh);
    return () => {
      live = false;
      stop();
      window.removeEventListener('focus', refresh);
    };
  }, []);
  async function update(work: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    setSaved(null);
    try {
      await work();
      setSaved(Date.now());
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="provider-form general-settings" aria-labelledby="general-heading">
      <h2 id="general-heading">{t('General')}</h2>
      <p className="note">{t('Preferences apply to all OpenMotionStudio windows and are saved immediately.')}</p>
      <label className="preference-row">
        <span>
          <strong>{t('Theme')}</strong>
          <span className="note">{t('Choose how OpenMotionStudio looks.')}</span>
        </span>
        <Select
          aria-label={t('Theme')}
          disabled={!ready || busy}
          value={preferences.theme}
          onValueChange={(theme) => void update(() => save({ theme: theme as typeof preferences.theme }))}
          options={[
            { value: 'system', label: t('Follow system') },
            { value: 'light', label: t('Light') },
            { value: 'dark', label: t('Dark') },
          ]}
        />
      </label>
      <label className="preference-row">
        <span>
          <strong>{t('Language')}</strong>
          <span className="note">{t('Interface language. Film content and model responses are not changed.')}</span>
        </span>
        <Select
          aria-label={t('Language')}
          disabled={!ready || busy}
          value={preferences.language}
          onValueChange={(language) => void update(() => save({ language: language as typeof preferences.language }))}
          options={[
            { value: 'system', label: t('Follow system') },
            { value: 'en', label: 'English' },
            { value: 'zh-CN', label: '简体中文' },
          ]}
        />
      </label>
      <label className="preference-row">
        <span>
          <strong>{t('Launch at login')}</strong>
          <span className="note">{t('Automatically start OpenMotionStudio when you sign in to your computer.')}</span>
          {startup && !startup.supported && <span className="note">{t('Available in installed Windows and macOS builds.')}</span>}
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          aria-label={t('Launch at login')}
          checked={startup?.enabled ?? false}
          disabled={!startup?.supported || busy}
          onChange={(event) => {
            const enabled = event.target.checked;
            void update(async () => setStartup(await window.studio.setSystemStartup(enabled)));
          }}
        />
      </label>
      <label className="preference-row">
        <span>
          <strong>{t('Share anonymous usage statistics')}</strong>
          <span className="note">{t('Counts which features are used, such as exports and agent turns, to improve OpenMotionStudio. Never your files, prompts, replies or keys.')}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          aria-label={t('Share anonymous usage statistics')}
          checked={preferences.shareUsageStatistics !== false}
          disabled={!ready || busy}
          onChange={(event) => {
            const enabled = event.target.checked;
            void update(() => save({ shareUsageStatistics: enabled }));
          }}
        />
      </label>
      {saved !== null && (
        <Toast key={saved} duration={2500} onClose={() => setSaved(null)}>
          {t('Settings saved.')}
        </Toast>
      )}
      {error && (
        <Toast tone="error" onClose={() => setError('')}>
          <SystemMessage text={error} error />
        </Toast>
      )}
    </section>
  );
}

/** The Plugins page's tabs, in the order Settings lists them: each kind of plugin, and the model services the Studio has. */
type PluginTab = PluginListing['kind'] | 'model';
const PLUGIN_KINDS: [PluginTab, string][] = [
  ['agent', 'Local Agents'],
  ['model', 'Model Providers'],
  ['voice', 'Voice Services'],
  ['skill', 'Skills'],
];

/**
 * The plugins the Studio offers (ADR 0029): installed ones and the rest, each installed or uninstalled by the mechanism a
 * downloaded plugin will use. A voice the person set up is uninstalled with its settings and key once they confirm; a
 * required plugin is part of the Studio. `onChanged` hears that the Studio's plugins changed, for what Settings shows.
 */
function PluginsPane({ tab, onTab, catalogue, services, harnesses, voices, onSetUp, onChanged }: {
  /** The tab open, kept by Settings so it is the one shown again on coming back. */
  tab: PluginTab;
  onTab(tab: PluginTab): void;
  catalogue: Maker[];
  /** The model services set up, to tell which makers have one. */
  services: ProviderView[];
  /** The coding agents as Settings found them, for each installed one's state. */
  harnesses: HarnessView[];
  /** The voice providers set up, for each installed voice's state. */
  voices: VoiceView[];
  /**
   * Opens a service's own page: a coding agent's, a voice provider's, a model service set up (its provider's id), or
   * adding one on a maker.
   */
  onSetUp(target: { agent: OutsideKind } | { voice: VoiceKind } | { provider: string } | { maker: string }): void;
  onChanged(): void;
}) {
  const { t: tr, chinese } = usePreferences();
  /** A maker's services set up, by the ways in they were made from. */
  const setUpOn = (maker: Maker) => services.filter((p) => maker.offerings.some((o) => o.id === p.offering));
  const [plugins, setPlugins] = useState<PluginListing[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<PluginListing | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  /** The arrow keys move between the tabs, Home and End to the first and last, as a tab list's do. */
  function key(event: KeyboardEvent<HTMLButtonElement>, at: number) {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: PLUGIN_KINDS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = (to + PLUGIN_KINDS.length) % PLUGIN_KINDS.length;
    onTab(PLUGIN_KINDS[next]![0]);
    tabs.current[next]?.focus();
  }
  useEffect(() => {
    let live = true;
    const read = () => window.studio.plugins().then((found) => live && setPlugins(found), (e) => live && setError(reason(e)));
    void read();
    const stop = window.studio.onSettingsChanged(() => void read());
    return () => {
      live = false;
      stop();
    };
  }, []);
  async function act(plugin: PluginListing, install: boolean) {
    setConfirm(null);
    setBusy(`${plugin.kind}/${plugin.id}`);
    setError(null);
    try {
      setPlugins(await (install ? window.studio.installPlugin(plugin.kind, plugin.id) : window.studio.uninstallPlugin(plugin.kind, plugin.id)));
      onChanged();
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(null);
    }
  }
  const text = (plugin: PluginListing, words: string) => (chinese && plugin.translations[words]) || words;
  return (
    <div className="provider-form agent-pane plugins-pane">
      <div className="panel-head">
        <h2><Translated text="Plugins" /></h2>
      </div>
      <p className="note"><Translated text="Install what the Studio offers, or uninstall what you do not use. A plugin's code runs apart from your projects and reaches only its own service." /></p>
      {error && <p className="error" role="alert"><SystemMessage text={error} error /></p>}
      {!plugins ? (
        !error && <p className="note"><Loader size={12} className="spin" /> <Translated text="Loading plugins…" /></p>
      ) : (
        <>
          <div className="tabs plugin-tabs" role="tablist" aria-label={tr('Plugins')}>
            {PLUGIN_KINDS.map(([kind, label], at) => (
              <button
                key={kind}
                ref={(node) => {
                  tabs.current[at] = node;
                }}
                type="button"
                role="tab"
                id={`plugin-tab-${kind}`}
                data-kind={kind}
                aria-selected={tab === kind}
                aria-controls={`plugin-panel-${kind}`}
                tabIndex={tab === kind ? 0 : -1}
                onClick={() => onTab(kind)}
                onKeyDown={(event) => key(event, at)}
              >
                {tr(label)}
                <span className="count">
                  {kind === 'model'
                    ? `${catalogue.filter((m) => setUpOn(m).length > 0).length}/${catalogue.length}`
                    : `${plugins.filter((p) => p.kind === kind && p.installed).length}/${plugins.filter((p) => p.kind === kind).length}`}
                </span>
              </button>
            ))}
          </div>
          {tab === 'model' && (
            // The model services come with the Studio, from its catalogue (ADR 0031): nothing to install. A maker with a
            // service set up says so, with that service's state, and opens its page; one without opens adding one on it.
            <section className="plugin-kind" role="tabpanel" id="plugin-panel-model" aria-labelledby="plugin-tab-model">
              <ul>
                {catalogue.map((maker) => {
                  const set = setUpOn(maker);
                  const first = set[0];
                  return (
                    <li key={maker.id} className="plugin-row" data-plugin={`model/${maker.id}`}>
                      <ServiceMark mark={maker.mark} name={maker.name} className="avatar" />
                      <span className="who">
                        <strong>{makerName(maker, chinese)}</strong>
                        <span className="mono">{first ? set.map((p) => p.name).join(' · ') : makerNote(maker, tr)}</span>
                      </span>
                      {first ? (
                        <>
                          <span className="plugin-state">
                            <span className={`state-dot${first.ready ? ' ready' : first.needsModel ? ' old' : ''}`} aria-hidden="true" />
                            {first.ready || first.needsModel ? tr('Configured') : tr('No key')}
                          </span>
                          <button type="button" className="quiet" data-action="open" onClick={() => onSetUp({ provider: first.id })}>
                            {tr('Settings')}
                          </button>
                        </>
                      ) : (
                        <button type="button" className="button" data-action="set-up" onClick={() => onSetUp({ maker: maker.id })}>
                          {tr('Set up')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {PLUGIN_KINDS.filter(([kind]) => kind === tab && kind !== 'model').map(([kind]) => {
          const ofKind = plugins.filter((p) => p.kind === kind);
          return (
            <section key={kind} className="plugin-kind" role="tabpanel" id={`plugin-panel-${kind}`} aria-labelledby={`plugin-tab-${kind}`}>
              <ul>
                {ofKind.map((plugin) => {
                  const name = `${plugin.kind}/${plugin.id}`;
                  // An agent installed: its state as the Local Agents list says it, and the way to its page.
                  const harness = plugin.kind === 'agent' && plugin.installed ? harnesses.find((h) => h.kind === plugin.id) : undefined;
                  // A voice installed: set up (its settings saved) or not, as the Voice Services list says, and the way to its page.
                  const voice = plugin.kind === 'voice' && plugin.installed ? { set: voices.some((v) => v.kind === plugin.id) } : undefined;
                  return (
                    <li key={name} className="plugin-row" data-plugin={name}>
                      <ServiceMark mark={plugin.mark} name={plugin.name} className="avatar" />
                      <span className="who">
                        <strong>{plugin.name}</strong>
                        <span className="mono">{plugin.note ? `${text(plugin, plugin.note)} · ` : ''}{plugin.version}</span>
                      </span>
                      {harness && (
                        <>
                          <span className="plugin-state">
                            <span className={`state-dot ${harness.state}`} aria-hidden="true" />
                            {tr(STATES[harness.state])}
                          </span>
                          <button type="button" className="quiet" data-action="open" onClick={() => onSetUp({ agent: harness.kind })}>
                            {tr('Settings')}
                          </button>
                        </>
                      )}
                      {voice && (
                        <>
                          <span className="plugin-state">
                            <span className={`state-dot${voice.set ? ' ready' : ''}`} aria-hidden="true" />
                            {voice.set ? tr('Configured') : tr('Not set up')}
                          </span>
                          <button type="button" className="quiet" data-action="open" onClick={() => onSetUp({ voice: plugin.id })}>
                            {tr('Settings')}
                          </button>
                        </>
                      )}
                      {plugin.kind === 'skill' && plugin.installed && (
                        // A skill installed is given to every agent at the start of its session (filmSkill): it has
                        // nothing to set up, only that it is in use.
                        <span className="plugin-state">
                          <span className="state-dot ready" aria-hidden="true" />
                          {tr('In use')}
                        </span>
                      )}
                      {plugin.required ? (
                        <span className="hint">{tr('Part of the Studio')}</span>
                      ) : (
                        <button
                          type="button"
                          className={plugin.installed ? 'quiet' : 'button'}
                          disabled={busy !== null}
                          data-action={plugin.installed ? 'uninstall' : 'install'}
                          onClick={() => (plugin.installed && plugin.setUp ? setConfirm(plugin) : void act(plugin, !plugin.installed))}
                        >
                          {busy === name && <Loader size={14} className="spin" />}
                          {plugin.installed ? tr('Uninstall') : tr('Install')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
          })}
        </>
      )}
      {confirm && (
        <Dialog label={tr('Uninstall {0}?', { 0: confirm.name })} onClose={() => setConfirm(null)}>
          <h2>{tr('Uninstall {0}?', { 0: confirm.name })}</h2>
          <p>{tr('Its settings and its key are removed with it. A film that speaks in one of its voices keeps the speech it has, and cannot be voiced again until you choose another voice or install {0} again.', { 0: confirm.name })}</p>
          <div className="actions">
            <button type="button" className="quiet" onClick={() => setConfirm(null)}>{tr('Cancel')}</button>
            <button type="button" className="button primary" data-action="confirm-uninstall" onClick={() => void act(confirm, false)}>{tr('Uninstall')}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** Settings' sections, in the order a sidebar lists them. */
export const SETTINGS_SECTIONS = [
  ['general', 'General'],
  ['agents', 'Local Agents'],
  ['models', 'Model Providers'],
  ['voices', 'Voice Services'],
  ['plugins', 'Plugins'],
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number][0];

/**
 * What Settings opens on: a section, or one coding agent, voice or model service (a provider's id) in it, or a new
 * model service on one maker of the catalogue (its id).
 */
export type SettingsTarget = { models?: boolean; workspace?: boolean; agent?: OutsideKind; voice?: VoiceKind; provider?: string; maker?: string; plugins?: PluginTab };

/** The section a target opens on. */
export const sectionOf = (target: SettingsTarget): SettingsSection =>
  target.agent ? 'agents' : target.voice ? 'voices' : target.models || target.provider || target.maker ? 'models' : target.plugins ? 'plugins' : 'general';

export function Settings({
  providers,
  target,
  embedded,
  back = false,
  onTarget,
  onChange,
  onClose,
}: {
  providers: Providers;
  /** What it opens on. */
  target: SettingsTarget;
  /**
   * The section shown when Settings is one of Home's pages: no header or sidebar of its own, Home's sidebar choosing
   * the section, and leaving by that sidebar asking first about unsaved edits, as leaving by its own would.
   */
  embedded?: SettingsSection;
  /** Within Home, opened from something the person was doing (a setup step, Ctrl/⌘ ,), so it offers the way back. */
  back?: boolean;
  /**
   * Within Home, opens Settings on another target, Home's sidebar following it, and where its way back leads (the
   * Plugins tab it was opened from); without, Settings goes there itself.
   */
  onTarget?(target: SettingsTarget, returnTo: SettingsTarget): void;
  onChange(p: Providers): void;
  onClose(): void;
}) {
  const { agent, provider, voice, workspace, maker } = target;
  const { t, t: tr, chinese } = usePreferences();
  const page = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  function setDirty(value: boolean) {
    dirty.current = value;
    if (page.current) page.current.dataset.updateDraft = String(value);
  }
  const continuation = useRef<(() => void) | null>(null);
  const [pending, setPending] = useState<HTMLElement | null>(null);
  /** What Settings says over the page, a new one each time it is said (so a second "Settings saved." shows again). */
  const [notice, setNotice] = useState<{ text: string; n: number } | null>(null);
  const [reload, setReload] = useState(0);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  useEffect(() => window.studio.onSettingsChanged(external => {
    if (external) {
      setNotice({ text: "Settings changed in another window. Your input has been kept. Reload to use the latest settings.", n: Date.now() });
    }
  }), []);
  function markSaved() {
    setDirty(false);
    setNotice({ text: "Settings saved.", n: Date.now() });
    continuation.current?.();
    continuation.current = null;
  }
  useEffect(() => {
    if (embedded) return () => { continuation.current = null; };
    const previous = document.activeElement as HTMLElement | null;
    // The heading, not the back button: a screen reader hears where it is, and no focus ring greets a click.
    page.current?.querySelector<HTMLElement>('.settings-header h1')?.focus();
    return () => { continuation.current = null; previous?.focus(); };
  }, []);
  // Within Home, its sidebar and header lead away: a click there with edits unsaved is held, as one on the sidebar here is.
  useEffect(() => {
    if (!embedded) return;
    const hold = (event: MouseEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('.home-nav button, .home-header button');
      if (!target || !dirty.current || page.current?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      setPending(target);
    };
    document.addEventListener('click', hold, true);
    return () => document.removeEventListener('click', hold, true);
  }, [!!embedded]);
  function continueNavigation(target: HTMLElement) {
    setDirty(false);
    flushSync(() => setPending(null));
    target.click();
  }
  /** The person's own coding agents, and which one is open in the right pane, if any. */
  const [agents, setAgents] = useState<Agents | null>(null);
  const [shown, setShown] = useState<OutsideKind | null>(agent ?? null);
  /** The voice providers set up, and which one is open in the right pane, if any. */
  const [voices, setVoices] = useState<VoiceView[] | null>(null);
  const [voicePlugins, setVoicePlugins] = useState<Marked<VoiceManifest>[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [agentError, setAgentError] = useState('');
  const [voiceShown, setVoiceShown] = useState<VoiceKind | null>(voice ?? null);
  const [section, setSection] = useState<SettingsSection>(() => embedded ?? sectionOf(target));
  /**
   * A section of services is a list, and one opened from it is its own page (its details, or a new one being added),
   * with the way back to the list at its top. Opened on one, Settings starts on its page; asked for the model services
   * while there are none, on adding one.
   */
  const [opened, setOpened] = useState(() => !!(agent || voice || provider || maker || (target.models && providers.providers.length === 0)));
  /**
   * Within Home, opened on one service's page from something the person was doing: the one way back from it is to
   * where they came from (the header's arrow), not to its list. Once they move within Settings, its list is.
   */
  const [cameFrom, setCameFrom] = useState<false | 'elsewhere' | 'plugins'>(() => (embedded && back && opened ? 'elsewhere' : false));
  /** The Plugins tab open, kept here so coming back to Plugins shows it again. */
  const [pluginTab, setPluginTab] = useState<PluginTab>(target.plugins ?? 'agent');
  const openedOn = useRef({ section, opened });
  useEffect(() => {
    if (section !== openedOn.current.section || opened !== openedOn.current.opened) setCameFrom(false);
  }, [section, opened]);
  // Asked for the workspace, General opens on it: its pane is the last of General's.
  useEffect(() => {
    if (workspace) page.current?.querySelector('.workspace-pane')?.scrollIntoView({ block: 'start' });
  }, []);
  useEffect(() => {
    let live = true;
    setAgentError('');
    window.studio.agents().then(
      (found) => live && setAgents(found),
      (e) => live && setAgentError(reason(e)),
    );
    Promise.all([window.studio.voices(), window.studio.voicePlugins()]).then(
      ([found, plugins]) => {
        if (!live) return;
        setVoices(found);
        setVoicePlugins(plugins);
      },
      (e) => live && setVoiceError(reason(e)),
    );
    return () => {
      live = false;
    };
  }, [reload]);
  const shownVoice = voicePlugins.find((p) => p.id === voiceShown);
  const harness = agents?.harnesses.find((h) => h.kind === shown) ?? (section === 'agents' ? agents?.harnesses[0] : undefined);
  const first = providers.providers.find((p) => p.id === provider) ?? providers.providers.find((p) => p.id === providers.active) ?? providers.providers[0];
  /** A new provider's form: on the maker named, else the catalogue's first, on its first way in. */
  const newForm = (id?: string): ProviderInput => {
    const chosen = providers.catalogue.find((m) => m.id === id) ?? providers.catalogue[0];
    return chosen?.offerings[0] ? fromWay(chosen, chosen.offerings[0], chinese) : BY_ADDRESS;
  };
  const [form, setForm] = useState<ProviderInput>(maker ? newForm(maker) : first ? fromView(first, providers.catalogue) : newForm());
  const [error, setError] = useState<string | null>(null);
  const [test, setTest] = useState<ProviderTest | 'testing' | null>(null);

  function select(next: ProviderInput) {
    setShown(null);
    setVoiceShown(null);
    setConfirmRemove(false);
    setForm(next);
    setError(null);
    setTest(null);
  }

  function edit(change: Partial<ProviderInput>) {
    setForm((f) => ({ ...f, ...change }));
    setTest(null);
  }

  async function run(action: () => Promise<Providers>): Promise<Providers | null> {
    setError(null);
    try {
      const next = await action();
      onChange(next);
      return next;
    } catch (e) {
      setError(reason(e));
      return null;
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const before = new Set(providers.providers.map((p) => p.id));
    const next = await run(() => window.studio.saveProvider(form));
    // a new provider is the one id that was not there before; keep it selected, its key now stored
    const saved = next?.providers.find((p) => (form.id ? p.id === form.id : !before.has(p.id)));
    if (saved) { setForm(fromView(saved, providers.catalogue)); markSaved(); }
  }

  async function remove(id: string) {
    const next = await run(() => window.studio.removeProvider(id));
    if (next) {
      const other = next.providers.find((p) => p.id === next.active) ?? next.providers[0];
      select(other ? fromView(other, providers.catalogue) : newForm());
      setOpened(false);
    }
  }

  async function testConnection() {
    setError(null);
    setTest('testing');
    try {
      setTest(await window.studio.testProvider(form));
    } catch (e) {
      setTest({ ok: false, error: reason(e) });
    }
  }

  const stored = providers.providers.find((p) => p.id === form.id);
  /** The maker and way in the form is on; none for a service by its address. */
  const current = wayOf(providers.catalogue, form);
  const sections = SETTINGS_SECTIONS;

  function open(id: SettingsSection) {
    setSection(id);
    setOpened(false);
    setShown(id === 'agents' ? (agents?.harnesses[0]?.kind ?? null) : null);
    setVoiceShown(id === 'voices' ? (voicePlugins[0]?.id ?? null) : null);
  }

  // Home's sidebar chooses the section of Settings within it: a click on it, even on the section shown, opens that
  // section's list (each click is a new target). The target Settings was opened with is not one: it may be one
  // service's page. Kept by the target itself, not by whether this ran before, since React runs it twice on mounting
  // in development.
  const openedWith = useRef(target);
  useEffect(() => {
    if (target === openedWith.current) return;
    openedWith.current = target;
    if (embedded) open(embedded);
  }, [embedded, target]);

  function saveAndContinue(target: HTMLElement) {
    flushSync(() => setPending(null));
    const buttons = Array.from(page.current?.querySelectorAll<HTMLButtonElement>('.provider-form button') ?? []);
    const saveButton = buttons.find((button) => button.dataset.action === 'save');
    if (saveButton && !saveButton.disabled) {
      continuation.current = () => continueNavigation(target);
      saveButton.click();
    }
  }

  function discardAndContinue(target: HTMLElement) {
    const saved = providers.providers.find((p) => p.id === form.id);
    setForm(saved ? fromView(saved, providers.catalogue) : newForm());
    setReload((n) => n + 1);
    continueNavigation(target);
  }

  function reloadSettings() {
    setDirty(false);
    setReload((n) => n + 1);
    setNotice(null);
    const current = providers.providers.find((p) => p.id === form.id);
    if (current) setForm(fromView(current, providers.catalogue));
  }

  return (
    <div
      className={`studio-settings${embedded ? ' embedded' : ''}`}
      ref={page}
      onInputCapture={() => {
        if (section === 'general') return;
        continuation.current = null;
        setDirty(true);
        setNotice(null);
      }}
      onClickCapture={(event) => {
        // Leaving a form with edits asks first: the click is held until the person chooses.
        const target = (event.target as HTMLElement).closest<HTMLElement>('.settings-nav button, .settings-services button, .settings-header button, .settings-crumb button, .presets button[aria-pressed="false"]');
        if (target && dirty.current) {
          event.preventDefault();
          event.stopPropagation();
          setPending(target);
        }
      }}
    >
      {/* Within Home each pane's own heading names the page: the head holds only the way back, when there is one. */}
      {/* One way back at a time within Home: on a service's page its list's, unless the person came straight to it. */}
      {(!embedded || (back && (!opened || cameFrom === 'elsewhere'))) && (
        <header className="settings-header">
          <button type="button" className="icon-button" aria-label={t('Back to previous page')} onClick={onClose}>
            <ArrowLeft size={20} />
          </button>
          {!embedded && <h1 tabIndex={-1}>{t('Settings')}</h1>}
        </header>
      )}
      {pending && (
        <Dialog label={t('You have unsaved changes.')} onClose={() => setPending(null)}>
          <h2>{t('You have unsaved changes.')}</h2>
          <p className="confirmation-detail">{t('Discarding will restore the last saved settings.')}</p>
          <div className="dialog-actions">
            <button
              className="quiet"
              onClick={() => {
                setPending(null);
                continuation.current = null;
              }}
            >
              {t('Keep editing')}
            </button>
            <button className="button" onClick={() => discardAndContinue(pending)}>
              {t('Discard changes')}
            </button>
            <button className="button primary" onClick={() => saveAndContinue(pending)}>
              {t('Save and continue')}
            </button>
          </div>
        </Dialog>
      )}
      {confirmReload && (
        <Dialog label={t('You have unsaved changes.')} onClose={() => setConfirmReload(false)}>
          <h2>{t('You have unsaved changes.')}</h2>
          <div className="dialog-actions">
            <button className="button" onClick={() => setConfirmReload(false)}>{t('Keep editing')}</button>
            <button className="button primary" onClick={() => { setConfirmReload(false); reloadSettings(); }}>
              {t('Reload settings (discard edits)')}
            </button>
          </div>
        </Dialog>
      )}
      {notice && (
        <Toast
          key={notice.n}
          // Saved, it says so and goes; changed elsewhere, it waits for the person to reload or dismiss it.
          duration={notice.text.startsWith('Settings changed') ? undefined : 2500}
          onClose={() => setNotice(null)}
          actions={
            notice.text.startsWith('Settings changed') && (
              <button className="button" onClick={() => (dirty.current ? setConfirmReload(true) : reloadSettings())}>
                {t('Reload settings (discard edits)')}
              </button>
            )
          }
        >
          {t(notice.text)}
        </Toast>
      )}
      <div className="settings-layout">
        {!embedded && (
          <nav className="settings-nav" aria-label={t('Settings categories')}>
            {sections.map(([id, label]) => (
              <button
                key={id}
                className={`provider-row${section === id ? ' selected' : ''}`}
                aria-current={section === id ? 'page' : undefined}
                onClick={() => open(id)}
              >
                {t(label)}
              </button>
            ))}
          </nav>
        )}
        <main className="settings-content">
        {section === 'general' ? (
          <>
            <GeneralPane />
            <UpdateSettings />
            <WorkspacePane key={reload} />
          </>
        ) : section === 'plugins' ? (
          // A preset or a voice installed or uninstalled: the providers' presets and the voices are read again.
          <PluginsPane
            tab={pluginTab}
            onTab={setPluginTab}
            catalogue={providers.catalogue}
            services={providers.providers}
            harnesses={agents?.harnesses ?? []}
            voices={voices ?? []}
            // A row's Set up or Settings: that coding agent's page, a model service's, or adding one on a maker.
            onSetUp={(to) => {
              // Its way back is to this tab: Home keeps it; here, the page's link says Plugins.
              if (onTarget) return onTarget(to, { plugins: pluginTab });
              openedOn.current = { section: 'agent' in to ? 'agents' : 'voice' in to ? 'voices' : 'models', opened: true };
              setCameFrom('plugins');
              if ('agent' in to) {
                open('agents');
                setShown(to.agent);
                setOpened(true);
                return;
              }
              if ('voice' in to) {
                open('voices');
                setVoiceShown(to.voice);
                setOpened(true);
                return;
              }
              const stored = 'provider' in to ? providers.providers.find((p) => p.id === to.provider) : undefined;
              open('models');
              select(stored ? fromView(stored, providers.catalogue) : newForm('maker' in to ? to.maker : undefined));
              setOpened(true);
            }}
            onChanged={() => { setReload((n) => n + 1); void window.studio.providers().then(onChange, () => {}); }} />
        ) : <>
        {!opened ? (
        <div className="settings-services">
          {section === 'models' && <>
          <h2><Translated text="Model Providers" /></h2>
          <p className="note"><Translated text="The agent runs on the one marked. Keys stay in this computer's keychain." /></p>
          <ul>
            {providers.providers.map((p) => (
              <li key={p.id}>
                <button type="button" className="provider-row" data-provider={p.id} onClick={() => { select(fromView(p, providers.catalogue)); setOpened(true); }}>
                  <ServiceMark mark={p.mark} name={p.name} className="avatar" />
                  <span className="who">
                    <strong>{p.name}</strong>
                    <span className="mono">{p.needsModel ? tr("{0} · needs a model that reads images", {0: p.model}) : p.ready ? p.model : tr("{0} · no key", {0: p.model})}</span>
                  </span>
                  {p.id === providers.active && <span className="badge"><Translated text="Active" /></span>}
                  <span className={`state-dot${p.ready ? ' ready' : p.needsModel ? ' old' : ''}`} aria-hidden="true" />
                  <ChevronRight size={16} className="row-next" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="button add-service" onClick={() => { select(newForm()); setOpened(true); }}>
            <Plus size={14} /> <Translated text="Add a provider" />
          </button>
          </>}
          {section === 'agents' && <>
          <h2><Translated text="Local Agents" /></h2>
          <p className="note"><Translated text="An agent you already use, on its own sign-in and plan." /></p>
          {!agents ? (agentError ? (
            <div className="agent-discovery" role="alert">
              <SystemMessage text={agentError} error />
              <button className="button" onClick={() => setReload(n => n + 1)}>{tr('Retry')}</button>
            </div>
          ) : (
            <div className="agent-discovery" role="status">
              <Loader size={16} className="spin" aria-hidden="true" />
              {tr('Loading local agent status…')}
            </div>
          )
          ) : agents.harnesses.length === 0 ? (
            <p className="note">{tr("No coding agents available.")}</p>
          ) : (
            <ul>
              {agents.harnesses.map((h) => (
                <li key={h.kind}>
                  <button
                    type="button"
                    className="provider-row"
                    data-agent={h.kind}
                    onClick={() => {
                      setVoiceShown(null);
                      setShown(h.kind);
                      setOpened(true);
                    }}
                  >
                    <ServiceMark mark={h.mark} name={h.name} />
                    <span className="who">
                      <strong>{h.name}</strong>
                      <span className="mono">{h.version ? `${tr(STATES[h.state])} · ${h.version}` : tr(STATES[h.state])}</span>
                    </span>
                    <span className={`state-dot ${h.state}`} aria-hidden="true" />
                    <ChevronRight size={16} className="row-next" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          </>}
          {section === 'voices' && <>
          <h2><Translated text="Voice Services" /></h2>
          <p className="note"><Translated text="Speaks a film’s lines, with each word’s time for its captions." /></p>
          <ul>
            {voicePlugins.map((plugin) => {
              const kind = plugin.id;
              const set = voices?.find((v) => v.kind === kind);
              const detail = set && (Object.values(set.settings).find(Boolean) ?? tr("Set up"));
              return (
                <li key={kind}>
                  <button
                    type="button"
                    className="provider-row"
                    data-voice={kind}
                    onClick={() => {
                      setShown(null);
                      setVoiceShown(kind);
                      setOpened(true);
                    }}
                  >
                    <ServiceMark mark={plugin.mark} name={plugin.name} className="avatar" />
                    <span className="who">
                      <strong>{plugin.name}</strong>
                      <span className="mono">{detail ?? tr("Not set up")}</span>
                    </span>
                    <span className={`state-dot${set ? ' ready' : ''}`} aria-hidden="true" />
                    <ChevronRight size={16} className="row-next" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          </>}
        </div>
        ) : (<>
        <nav className="settings-crumb" aria-label={tr("Back")}>
          {cameFrom === 'plugins' ? (
            <button type="button" className="quiet" data-action="back-to-plugins" onClick={() => open('plugins')}>
              <ArrowLeft size={14} /> {tr('Plugins')}
            </button>
          ) : (
            !cameFrom && (
              <button type="button" className="quiet" data-action="back-to-list" onClick={() => setOpened(false)}>
                <ArrowLeft size={14} /> {tr(SETTINGS_SECTIONS.find(([id]) => id === section)?.[1] ?? 'Settings')}
              </button>
            )
          )}
        </nav>
        {voiceShown ? (
          voices && shownVoice ? (
            <VoicePane key={`${voiceShown}-${reload}`} plugin={shownVoice} view={voices.find((v) => v.kind === voiceShown)} onVoices={next => { setVoices(next); markSaved(); }} onClose={onClose} />
          ) : (
            <div className="provider-form agent-pane">
              <div className="panel-head">
                <h2>{shownVoice?.name ?? voiceShown}</h2>

              </div>
              {voiceError ? (
                <p className="error" role="alert"><SystemMessage text={voiceError} error /></p>
              ) : (
                <p className="note"><Loader size={12} className="spin" /> <Translated text="Loading voice settings…" /></p>
              )}
            </div>
          )
        ) : section === 'agents' && !harness ? (
          <p className="note"><Loader size={12} className="spin" /> {tr('Loading local agent status…')}</p>
        ) : harness ? (
          <AgentPane key={`${harness.kind}-${reload}`} harness={harness} settings={agents!.settings} onAgents={next => { setAgents(next); }} onSaved={markSaved} onClose={onClose} />
        ) : (
        <form className="provider-form" onSubmit={save}>
          <div className="panel-head">
            <h2>{stored ? stored.name : tr("Add a provider")}</h2>

          </div>
          {providers.weakKeyStorage && (
            <p className="error">{tr("This system has no keychain, so keys are kept with a fixed secret any program on it could open.")}</p>
          )}

          {!form.id && (
            <ServiceTiles
              catalogue={providers.catalogue}
              chosen={wayOf(providers.catalogue, form)?.maker.id ?? 'address'}
              onChoose={(maker) => select(maker?.offerings[0] ? fromWay(maker, maker.offerings[0], chinese) : BY_ADDRESS)}
            />
          )}
          {!form.id && current && <WayChoice maker={current.maker} way={current.way} onWay={(way) => select({ ...fromWay(current.maker, way, chinese), key: form.key })} />}
          <ServiceFields key={form.id ?? form.offering ?? 'address'} form={form} edit={edit} stored={stored} maker={current?.maker ?? null} way={current?.way ?? null} />

          {test && test !== 'testing' && (
            <p className={test.ok ? 'test good' : 'test bad'} role="status">
              {test.ok
                ? <>
                    {tr("Connected: {0} answered{1} in {2} s.", {0: form.model, 1: test.calledTool ? tr(" and called a tool") : tr(", but did not call a tool, which the agent needs"), 2: (test.ms / 1000).toFixed(1)})}
                    {test.sawPicture !== undefined && ' ' + (test.sawPicture ? tr("It named the colour of a picture.") : tr("It could not say what colour a picture is: the Studio needs a model that reads images."))}
                  </>
                : <SystemMessage text={test.error} error />}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              <SystemMessage text={error} error />
            </p>
          )}

          {confirmRemove && stored && (
            <Dialog label={tr('Remove {0}?', { 0: stored.name })} onClose={() => setConfirmRemove(false)}>
              <h2>{tr('Remove {0}?', { 0: stored.name })}</h2>
              <div className="dialog-actions">
                <button type="button" className="quiet" onClick={() => setConfirmRemove(false)}>
                  {tr('Cancel')}
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    setConfirmRemove(false);
                    void remove(stored.id);
                  }}
                >
                  {tr('Confirm remove')}
                </button>
              </div>
            </Dialog>
          )}
          <div className="actions">
            {stored && (
              <button type="button" className="quiet" onClick={() => setConfirmRemove(true)}>
                <Translated text="Remove" />
              </button>
            )}
            {stored && stored.id !== providers.active && (
              <button type="button" className="quiet" onClick={() => void run(() => window.studio.activateProvider(stored.id))}>
                <Check size={14} /> <Translated text="Use this one" />
              </button>
            )}
            <span className="spacer" />
            <button type="button" className="button" onClick={testConnection} disabled={test === 'testing'}>
              {test === 'testing' && <Loader size={14} className="spin" />}
              {tr("Test connection")}
            </button>
            <button type="submit" data-action="save" className="button primary">
              <Translated text="Save" />
            </button>
          </div>
        </form>
        )}
        </>)}
        </>}
        </main>
      </div>
    </div>
  );
}
