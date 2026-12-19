// Settings, a page over Home or the editor: General (theme, language, launch at login), the model providers, the
// person's own coding agents (ADR 0008), the voice providers (ADR 0012), and the workspace.
// Provider secrets remain in the main process and are never read back.

import { SystemMessage, Translated, usePreferences } from './preferences';
import { UpdateSettings } from './updates';
import { flushSync } from 'react-dom';
import { Dialog } from './dialog';
import { Select } from './select';
import { ArrowLeft, BookOpen, Check, ChevronRight, ClipboardPaste, ExternalLink, Folder, KeyRound, Loader, LogIn, Mic, Plus, RefreshCw, SlidersHorizontal, Sparkles, Volume2, Wrench, X } from 'lucide-react';
import { type FormEvent, useContext, useEffect, useRef, useState } from 'react';
import { ModelCatalogue, ModelCatalogueNotice } from './catalogue';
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
  McpCatalogueInput,
  McpServerInput,
  McpRuntime,
  McpChoice,
  McpServerView,
  McpToolView,
  MyVoice,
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
import { MyVoiceClones, MyVoiceList, StarVoice } from './my-voice';
import { MicrophoneCard } from './voice-view';
import { ServiceMark } from './provider-logo';
import { Toast } from './toast';
import { MySkills, useSkillLibrary } from './skill-panel';
import { pluginText, type VoiceManifest } from '../../../../../plugins/sdk/plugin';
import { BY_ADDRESS, ServiceFields, ServiceTiles, WayChoice, fromView, fromWay, wayOf } from './model-service';


const SAMPLE = { zh: '热量从高处流向低处，除非你推它一把。', en: 'Heat moves downhill, unless you push it.' };

/** A plugin's settings as the form starts them: the person's saved ones, else each one's default. */
const startSettings = (plugin: VoiceManifest, view: VoiceView | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(plugin.settings).map(([name, s]) => [name, view?.settings[name] ?? s.default ?? '']));

/** A voice provider (its plugin): how to get its key, the key and what else it needs, a voice to hear, and what a film writes for it. */
function VoicePane({
  plugin,
  view,
  onVoices,
  mine,
  onMine,
}: {
  plugin: Marked<VoiceManifest>;
  view: VoiceView | undefined;
  onVoices(voices: VoiceView[]): void;
  /** My voice, to star a voice of this provider's into. */
  mine: MyVoice[];
  onMine(next: MyVoice[]): void;
  onClose(): void;
}) {
  const { t: tr, chinese } = usePreferences();
  const pt = (text: string) => pluginText(plugin, text, chinese);
  const kind = plugin.id;
  const [draft, setDraft] = useState<Required<Pick<VoiceInput, 'kind' | 'settings'>> & { key: string }>({ kind, settings: startSettings(plugin, view), key: '' });
  const [choices, setChoices] = useState<VoiceChoice[] | null>(null);
  const [voice, setVoice] = useState('');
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
  const keyField = useRef<HTMLInputElement>(null);
  /** No key typed and none stored: nothing to list the voices with yet. */
  const keyless = !draft.key.trim() && !view?.hasKey;
  /** Where the key is made: the chosen value's own page where a choice names one (a site per region), else the guide's. */
  const keyPage =
    Object.entries(plugin.settings)
      .map(([name, s]) => s.enum?.find((e) => e.value === draft.settings[name])?.link)
      .find(Boolean) ?? plugin.guide.link;
  const sampleText = (chosen?.language ?? voice).toLowerCase().startsWith('zh') ? SAMPLE.zh : SAMPLE.en;
  return (
    <div data-update-draft={voiceDirty} className="provider-form agent-pane voice-pane">
      {/* Headed as an assistant's page is: its mark, its name over what it does, its state as a tag. */}
      <div className="local-agent-heading">
        <ServiceMark mark={plugin.mark} name={plugin.name} className="agent-mark" />
        <div className="agent-title">
          <h2 className="page-title">{plugin.name}</h2>
          <p className="note">{tr("Speaks a film’s lines into the project’s voice/, kept with the film; a line is spoken again only when its words change.")}</p>
        </div>
        <StatusTag tone={view ? 'good' : 'quiet'}>{tr(view ? 'Ready' : 'Not set up')}</StatusTag>
      </div>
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
            ref={keyField}
            value={draft.key}
            autoComplete="off"
            required={!view?.hasKey}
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
              placeholder={choices ? tr('{0} voices: type to search', { 0: choices.length }) : keyless ? tr('Paste the key to list its voices') : tr('List the voices first')}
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
              disabled={busy !== null || keyless}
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
          {view && <StarVoice voice={`${kind}:${voice.trim()}`} mine={mine} onMine={onMine} onError={setError} />}
          {sample && <audio src={sample} controls autoPlay />}
          <p className="hint">
            {view ? tr("Star a voice to keep it in My voice: the Voice view and the agent offer it first.") : tr("Save the provider, then star a voice to keep it in My voice.")}
          </p>
        </div>
      )}
      {error && (
        <Toast tone="error" onClose={() => setError(null)}>
          <SystemMessage text={error} error />
        </Toast>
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
            // No key to save with: said at its field, as a model service's form says it.
            keyField.current && !keyField.current.reportValidity() ? undefined :
            void act('saving', () => window.studio.saveVoice(draft)).then((next) => {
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
/** How each coding agent's state reads on its tag: ready in green, one the person has to fix in red, the rest quiet. */
const TONES: Record<HarnessState, StatusTone> = { unknown: 'quiet', missing: 'quiet', old: 'bad', 'signed-out': 'bad', ready: 'good' };

type StatusTone = 'good' | 'bad' | 'quiet';

/** A service's state as a word on a tint, so it reads without its colour; every list in Settings says it this way. */
function StatusTag({ tone, children }: { tone: StatusTone; children: string }) {
  return <span className={`status-tag ${tone}`}>{children}</span>;
}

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
  models,
  value,
  onChange,
  freeModel = false,
}: {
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
        <Select aria-label={tr("Model")} editable={freeModel} className={freeModel ? 'mono' : ''} value={value.model} placeholder={tr("Choose a model")} onValueChange={model => onChange({ model })} options={[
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
      <ModelEffort models={models ?? []} value={value} freeModel={claude} onChange={(change) => onChange({ ...value, ...change })} />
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
      {harness.protocol === 'acp' && !models && !error && (
        <p className="hint wide">
          <Loader size={12} className="spin" /> {tr('Asking it for its models…')}
        </p>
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
  /** A check made from this page has answered: the step that waits says so, or a check that found nothing new looks like none. */
  const [rechecked, setRechecked] = useState(false);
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
            : await window.studio.agents(true),
      );
      if (kind === 'saving') { setSaved(true); onSaved(); }
      if (kind === 'checking') setRechecked(true);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(null);
    }
  }
  // Not ready yet, the person goes off to install it or sign in elsewhere: coming back to the window checks again.
  const waiting = harness.state === 'missing' || harness.state === 'old' || harness.state === 'signed-out';
  const idle = busy === null;
  useEffect(() => {
    if (!waiting || !idle) return;
    const check = () => void act('checking');
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [waiting, idle, harness.kind]);
  const installed = harness.state === 'signed-out';
  return (
    <div className="provider-form agent-pane" data-update-draft={!saved && JSON.stringify(draft) !== JSON.stringify(settings[harness.kind])}>
      <div className="local-agent-heading">
        <ServiceMark mark={harness.mark} name={harness.name} className="agent-mark" />
        <div className="agent-title">
          <h2 className="page-title">{harness.state === 'ready' ? tr('{0} settings', {0: harness.name}) : harness.name}</h2>
          {harness.state !== 'unknown' && (
            <p className="note">
              {harness.state === 'ready'
                ? harness.protocol === 'acp'
                  ? tr("Your own {0}, on its own sign-in and plan. Pick it for a project at the top of the assistant; the Studio gives it the film's tools, does its file work inside the project and asks you before it runs a command.", {0: harness.name})
                  : tr("Your own {0}, on its own sign-in and plan. Pick it for a project at the top of the assistant; the Studio gives it the film's tools and asks you before it goes beyond its sandbox.", {0: harness.name})
                : tr("It runs on your own sign-in and plan: the Studio never sees your account's credentials, and looks for {0} where its installer puts it, never in a project.", {0: harness.name})}
            </p>
          )}
        </div>
        <StatusTag tone={TONES[harness.state]}>{tr(STATES[harness.state])}</StatusTag>
        {!waiting && (
          <button type="button" className="button" disabled={busy !== null} onClick={() => void act('checking')}>
            {busy === 'checking' ? <Loader size={14} className="spin" /> : <RefreshCw size={14} />}
            {tr("Check again")}
          </button>
        )}
      </div>
      {harness.state === 'unknown' && !dismissedStatus && (
        <div className="callout" role="status">
          <span>{tr('Could not read the status of {0}.', {0: harness.name})}</span>
          {harness.hint && <details><summary>{tr('Technical details')}</summary><pre>{harness.hint}</pre></details>}
          <button type="button" className="quiet" onClick={() => setDismissedStatus(true)}>{tr('Close')}</button>
        </div>
      )}
      {waiting && (
        // What to do, in order: the step to take now in ink, the one done ticked, the rest waiting.
        <ol className="agent-steps">
          <li className={installed ? 'done' : 'now'}>
            <span className="step-mark" aria-hidden="true">{installed ? <Check size={13} /> : 1}</span>
            <span className="step-text">
              <strong>{harness.state === 'old' ? tr('Update {0}', {0: harness.name}) : tr('Install {0}', {0: harness.name})}</strong>
              <span className="note">{tr('Follow its own instructions; there is no need to restart the Studio.')}</span>
            </span>
            {!installed && harness.link && (
              <a className="button" href={harness.link} target="_blank" rel="noreferrer">
                <ExternalLink size={14} />
                {tr('Open the instructions')}
              </a>
            )}
          </li>
          <li className={installed ? 'now' : 'later'}>
            <span className="step-mark" aria-hidden="true">2</span>
            <span className="step-text">
              <strong>{tr('Sign in')}</strong>
              <span className="note">
                {installed && signsInHere
                  ? tr('Your browser opens its sign-in page.')
                  : installed && harness.hint
                    ? system(harness.hint)
                    : tr('Run it in a terminal and sign in with your own account.')}
              </span>
            </span>
            {installed && signsInHere && (
              <button type="button" className="button primary" disabled={busy !== null} onClick={() => void act('signing-in')}>
                {busy === 'signing-in' && <Loader size={14} className="spin" />}
                {tr("Sign in")}
              </button>
            )}
          </li>
          <li className="later">
            <span className="step-mark" aria-hidden="true">3</span>
            <span className="step-text">
              <strong>{tr('Come back here')}</strong>
              <span className="note" role="status">
                {!rechecked
                  ? tr('The Studio checks again when its window comes back into focus.')
                  : harness.state === 'signed-out'
                    ? tr('Checked just now: installed, not signed in yet.')
                    : harness.state === 'old'
                      ? tr('Checked just now: still the old version.')
                      : tr('Checked just now: not found yet.')}
              </span>
            </span>
            <button type="button" className="button" disabled={busy !== null} onClick={() => void act('checking')}>
              {busy === 'checking' && <Loader size={14} className="spin" />}
              {tr(busy === 'checking' ? 'Checking…' : 'Check now')}
            </button>
          </li>
        </ol>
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
        <Toast duration={4000} onClose={() => setSaved(false)}>
          {harness.protocol === 'claude-stream'
            ? tr("Saved. {0} starts on it at your next message, in the same conversation.", {0: harness.name})
            : tr("Saved. {0} runs on it from your next message.", {0: harness.name})}
        </Toast>
      )}
      {error && (
        <Toast tone="error" onClose={() => setError(null)}>
          <SystemMessage text={error} error />
        </Toast>
      )}
      <div className="actions">
        <span className="spacer" />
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
      <p className="note"><Translated text="New films and copies of playbooks get their own folders here." /></p>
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
      {error && <Toast tone="error" onClose={() => setError(null)}><SystemMessage text={error} error /></Toast>}

    </div>
  );
}

/** What the MCP form's empty fields show: an address and a header's name, which are not words to translate. */
const MCP_URL_EXAMPLE = 'https://mcp.example.com/mcp';
const MCP_HEADER_EXAMPLE = 'Authorization';
const MCP_VARIABLE_EXAMPLE = 'API_KEY';

/**
 * An MCP server as its form holds it: a header's value, or a recommended server's key, is empty while the stored one
 * is kept; its tools, once listed.
 */
type McpForm = {
  id?: string;
  /** A recommended server's listing: how it is reached is its plugin's; its key and settings are typed. */
  offer?: PluginListing;
  name: string;
  /** Reached at an address, or started on this computer through npx or uvx. */
  transport: 'http' | 'stdio';
  url: string;
  enabled: boolean;
  headers: { name: string; value: string; stored: boolean }[];
  command: McpRuntime;
  /** A local server's arguments, one a line. */
  args: string;
  /** A local server's variables: like a header's, a value is typed once and kept in the keychain. */
  env: { name: string; value: string; stored: boolean }[];
  /** A recommended server's settings. */
  settings: Record<string, string>;
  /** A recommended server's key, as typed. */
  key: string;
  /** Its tools are not listed: a server not saved yet, or a recommended one without its key. */
  unlisted?: boolean;
  tools?: McpToolView[] | { error: string };
  /** Where its tools were listed (its address, or what it is started with): their choices are saved only for it. */
  listedAt?: string;
};

/** A configuration another client wrote, being read: what it holds, each server ready to add or saying why not. */
type McpPaste = { text: string; found?: { name: string; line: string; input?: McpServerInput; error?: string; added?: boolean }[] };

/** Where a server's tools come from: its address, or what it is started with. */
const reachOf = (f: Pick<McpForm, 'transport' | 'url' | 'command' | 'args'>) => (f.transport === 'stdio' ? `${f.command} ${f.args.split('\n').map((a) => a.trim()).filter(Boolean).join(' ')}` : f.url);

/** A new server's form. */
const NEW_MCP: McpForm = { name: '', transport: 'http', url: '', enabled: true, headers: [], command: 'npx', args: '', env: [], settings: {}, key: '' };

/** What a runtime is part of, as the person installs it. */
const RUNTIME_OF: Record<McpRuntime, string> = { npx: 'Node.js', uvx: 'uv' };
const RUNTIME_PAGE: Record<McpRuntime, string> = { npx: 'https://nodejs.org/en/download', uvx: 'https://docs.astral.sh/uv/getting-started/installation/' };

/**
 * The servers in a configuration Claude Code, Claude Desktop, Cursor or VS Code wrote (`{"mcpServers": {...}}`, or
 * VS Code's `servers`): each as the form would give it, or why the Studio cannot start it. The main process checks
 * each again when it is added.
 */
function readMcpConfig(text: string): NonNullable<McpPaste['found']> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('That is not JSON.');
  }
  const root = (json ?? {}) as Record<string, unknown>;
  const servers = (root.mcpServers ?? root.servers ?? root) as Record<string, unknown>;
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) throw new Error('No MCP servers in it.');
  const found = Object.entries(servers).map(([name, raw]) => {
    const v = (raw ?? {}) as Record<string, unknown>;
    const pairs = (given: unknown) => Object.entries(given && typeof given === 'object' ? (given as Record<string, unknown>) : {}).map(([n, value]) => ({ name: n, value: String(value) }));
    const url = typeof v.url === 'string' ? v.url : typeof v.serverUrl === 'string' ? v.serverUrl : undefined;
    if (url) return { name, line: url, input: { name, enabled: true, transport: 'http' as const, url, headers: pairs(v.headers) } };
    if (typeof v.command !== 'string') return { name, line: '', error: 'It has no address and no command.' };
    let args = Array.isArray(v.args) ? v.args.map(String) : [];
    let command = v.command.split(/[\\/]/).pop()!.toLowerCase().replace(/\.(cmd|exe)$/, '');
    // Windows configurations start npx through cmd: `cmd /c npx …`.
    if (command === 'cmd' && /^\/c$/i.test(args[0] ?? '') && args[1]) [command, args] = [args[1].toLowerCase().replace(/\.(cmd|exe)$/, ''), args.slice(2)];
    const line = [command, ...args].join(' ');
    if (command !== 'npx' && command !== 'uvx') return { name, line, error: 'The Studio starts a local server through npx or uvx only.' };
    // The Studio says yes to npx itself.
    if (command === 'npx') args = args.filter((a) => a !== '-y' && a !== '--yes');
    return { name, line, input: { name, enabled: true, transport: 'stdio' as const, command: command as McpRuntime, args, env: pairs(v.env) } };
  });
  if (!found.length) throw new Error('No MCP servers in it.');
  return found;
}

/** What each tool may do, in the order a tool's row offers them. */
const MCP_CHOICES = [
  ['allow', 'Allow'],
  ['ask', 'Ask'],
  ['off', 'Off'],
] as const;

/** What the recommended servers are for, in the order Settings offers them to filter by. */
const MCP_CATEGORIES = [
  ['media', 'Video and images'],
  ['3d', '3D'],
  ['research', 'Research'],
  ['data', 'Data'],
] as const;

/** What a recommended server needs, as its card says it. */
const MCP_KEYS = { required: 'Needs a key', optional: 'Key optional', none: 'No key needed', 'sign-in': 'Sign in in the browser' } as const;

/** What a server needs before it connects, as the dot beside its name says it. */
const needsText = (needs: NonNullable<McpServerView['needs']>, tr: (text: string, values?: Record<string, unknown>) => string) =>
  needs === 'key' ? tr('Needs its key') : needs === 'sign-in' ? tr('Needs a sign-in') : tr('Needs {0}', { 0: RUNTIME_OF[needs] });

/**
 * The person's MCP servers (ADR 0032): the ones installed, then the servers the Studio recommends. Every agent is given
 * their tools, through the Studio, which asks before each call unless the person allowed the tool here. A key or a
 * header's value is typed once and kept in the keychain; the form never shows it again.
 */
function McpPane() {
  const { t: tr, chinese } = usePreferences();
  const [servers, setServers] = useState<McpServerView[] | null>(null);
  const [offers, setOffers] = useState<PluginListing[] | null>(null);
  const [form, setForm] = useState<McpForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tested, setTested] = useState<{ name: string; ok: boolean; text: string } | null>(null);
  const [removing, setRemoving] = useState<McpServerView | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [runtimes, setRuntimes] = useState<Record<McpRuntime, boolean> | null>(null);
  const [paste, setPaste] = useState<McpPaste | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  /** The form open has edits the person made: leaving it asks first, as a provider's or a voice's form does. */
  const [edited, setEdited] = useState(false);
  const formKey = form ? (form.offer?.id ?? form.id ?? 'new') : null;
  useEffect(() => setEdited(false), [formKey]);
  const mcpOffers = (all: PluginListing[]) => all.filter((p) => p.kind === 'mcp');
  useEffect(() => {
    window.studio.mcpServers().then(setServers, (e) => setError(reason(e)));
    window.studio.plugins().then((all) => setOffers(mcpOffers(all)), (e) => setError(reason(e)));
    window.studio.mcpRuntimes().then(setRuntimes, (e) => setError(reason(e)));
  }, []);
  async function act(work: () => Promise<McpServerView[]>, then?: (servers: McpServerView[]) => void) {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      setServers(next);
      then?.(next);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  /** A recommended server's words as the person reads them: its plugin's Chinese when the interface is Chinese. */
  const pt = (offer: PluginListing | undefined, words: string) => (chinese && offer?.translations[words]) || words;
  const offerOf = (id: string) => offers?.find((o) => o.id === id);
  const input = (f: McpForm): McpServerInput | McpCatalogueInput => {
    // A tool keeps a choice only where the person moved it from its default; a server's tools never listed keep theirs.
    const tools = Array.isArray(f.tools) && reachOf(f) === f.listedAt ? { tools: Object.fromEntries(f.tools.filter((t) => t.choice !== (t.readOnly ? 'allow' : 'ask')).map((t) => [t.name, t.choice])) } : {};
    if (f.offer) return { id: f.offer.id, catalogue: true, enabled: f.enabled, ...(f.key.trim() ? { key: f.key } : {}), ...(f.offer.mcp?.settings ? { settings: f.settings } : {}), ...tools };
    const named = (rows: McpForm['headers']) => rows.filter((h) => h.name.trim() || h.value.trim()).map(({ name, value }) => ({ name, value }));
    return {
      ...(f.id ? { id: f.id } : {}),
      name: f.name,
      enabled: f.enabled,
      ...(f.transport === 'stdio'
        ? { transport: 'stdio' as const, command: f.command, args: f.args.split('\n').map((a) => a.trim()).filter(Boolean), env: named(f.env) }
        : { transport: 'http' as const, url: f.url, headers: named(f.headers) }),
      ...tools,
    };
  };
  /** Opens a server's form, and lists its tools in it when it can be reached; one just installed is turned on. */
  function edit(s: McpServerView, installed = false) {
    setTested(null);
    const unlisted = installed || s.needs !== null;
    const offer = s.catalogue ? offerOf(s.id) : undefined;
    const stdio = { transport: s.transport, url: s.url, command: s.command ?? 'npx', args: (s.args ?? []).join('\n') };
    // A setting not saved yet shows its default.
    const defaults = Object.fromEntries(Object.entries(offer?.mcp?.settings ?? {}).flatMap(([name, setting]) => (setting.default ? [[name, setting.default]] : [])));
    setForm({
      id: s.id,
      ...(offer ? { offer } : {}),
      name: s.name,
      ...stdio,
      enabled: installed || s.enabled,
      headers: s.headers.map((name) => ({ name, value: '', stored: true })),
      env: (s.env ?? []).map((name) => ({ name, value: '', stored: !s.catalogue })),
      settings: { ...defaults, ...s.settings },
      key: '',
      unlisted,
      listedAt: reachOf(stdio),
    });
    if (unlisted) return;
    window.studio.testMcpServer(s.id).then(
      (tools) => setForm((f) => (f?.id === s.id ? { ...f, tools } : f)),
      (e) => setForm((f) => (f?.id === s.id ? { ...f, tools: { error: reason(e) } } : f)),
    );
  }
  /** Installs a recommended server, then opens its form for its key. */
  async function install(offer: PluginListing) {
    setBusy(true);
    setError(null);
    try {
      setOffers(mcpOffers(await window.studio.installPlugin('mcp', offer.id)));
      const next = await window.studio.mcpServers();
      setServers(next);
      const added = next.find((s) => s.id === offer.id);
      if (added) edit(added, true);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  /** Uninstalls a recommended server, with its key; removes one added by address, with its headers' values. */
  async function remove(s: McpServerView) {
    setRemoving(null);
    setForm(null);
    await act(async () => {
      if (!s.catalogue) return window.studio.removeMcpServer(s.id);
      setOffers(mcpOffers(await window.studio.uninstallPlugin('mcp', s.id)));
      return window.studio.mcpServers();
    });
  }
  const choose = (name: string, choice: McpChoice) => {
    setEdited(true);
    setForm((f) => (f && Array.isArray(f.tools) ? { ...f, tools: f.tools.map((t) => (t.name === name ? { ...t, choice } : t)) } : f));
  };
  const turn = (s: McpServerView, enabled: boolean): McpServerInput | McpCatalogueInput =>
    s.catalogue
      ? { id: s.id, catalogue: true, enabled }
      : s.transport === 'stdio'
        ? { id: s.id, name: s.name, enabled, transport: 'stdio', command: s.command, args: s.args, env: (s.env ?? []).map((name) => ({ name, value: '' })) }
        : { id: s.id, name: s.name, url: s.url, enabled, headers: s.headers.map((name) => ({ name, value: '' })) };
  /** Reads a pasted configuration into the servers it holds. */
  function read(text: string) {
    try {
      setPaste({ text, found: readMcpConfig(text) });
      setError(null);
    } catch (e) {
      setPaste({ text });
      setError(reason(e));
    }
  }
  /** Adds each server a pasted configuration holds that the Studio can start; those it cannot say why. */
  async function addPasted() {
    if (!paste?.found) return;
    setBusy(true);
    setError(null);
    const found = [...paste.found];
    for (const [at, f] of found.entries()) {
      if (!f.input || f.added) continue;
      try {
        setServers(await window.studio.saveMcpServer(f.input));
        found[at] = { ...f, added: true };
      } catch (e) {
        found[at] = { ...f, error: reason(e) };
      }
    }
    setBusy(false);
    // Left open while any server was not added, so the person reads why.
    if (found.every((f) => f.added)) setPaste(null);
    else setPaste({ ...paste, found });
  }
  /**
   * Saves the form, then signs in to its server in the browser (ADR 0034): what was typed is kept whether the sign-in
   * finishes or not, so a second try changes the same server.
   */
  async function signInTo(f: McpForm) {
    setSigningIn(true);
    setError(null);
    try {
      const saved = await window.studio.saveMcpServer(input(f));
      const id = f.id ?? saved.find((s) => !servers?.some((before) => before.id === s.id))?.id;
      setServers(saved);
      if (!id) return;
      setForm((now) => (now === f ? { ...f, id, headers: f.headers.map((h) => ({ ...h, value: '', stored: true })), key: '' } : now));
      const next = await window.studio.signInMcpServer(id);
      setServers(next);
      const signed = next.find((s) => s.id === id);
      if (signed) edit(signed);
    } catch (e) {
      setError(reason(e));
    } finally {
      setSigningIn(false);
    }
  }
  async function test(id: string) {
    const name = servers?.find((s) => s.id === id)?.name ?? id;
    setTested(null);
    setBusy(true);
    try {
      const tools = await window.studio.testMcpServer(id);
      setTested({ name, ok: true, text: tools.length ? tr('{0} answered, with {1} tools.', { 0: name, 1: tools.length }) : tr('{0} answered, with no tools.', { 0: name }) });
    } catch (e) {
      setTested({ name, ok: false, text: reason(e) });
    } finally {
      setBusy(false);
    }
  }
  const change = (next: Partial<McpForm>) => {
    setEdited(true);
    setForm((f) => (f ? { ...f, ...next } : f));
  };
  const header = (at: number, next: Partial<McpForm['headers'][number]>) => change({ headers: form!.headers.map((h, i) => (i === at ? { ...h, ...next } : h)) });
  const variable = (at: number, next: Partial<McpForm['env'][number]>) => change({ env: form!.env.map((v, i) => (i === at ? { ...v, ...next } : v)) });
  /** Whether a runtime is on this computer, and where to get it when not. */
  const runtimeNote = (runtime: McpRuntime) =>
    runtimes?.[runtime] === false ? (
      <p className="note error-note wide">
        {tr('{0} is not on this computer: the Studio starts this server through {1}.', { 0: RUNTIME_OF[runtime], 1: runtime })}{' '}
        <a href={RUNTIME_PAGE[runtime]} target="_blank" rel="noreferrer">{tr('Get {0}', { 0: RUNTIME_OF[runtime] })}</a>
      </p>
    ) : null;
  const needle = search.trim().toLowerCase();
  const shown = (offers ?? []).filter(
    (o) => (!category || o.mcp?.category === category) && (!needle || [o.name, o.note ?? '', pt(o, o.note ?? '')].some((words) => words.toLowerCase().includes(needle))),
  );
  const offer = form?.offer;
  const keyed = offer?.mcp && offer.mcp.key !== 'none' && offer.mcp.key !== 'sign-in';
  const saved = form?.id ? servers?.find((s) => s.id === form.id) : undefined;
  /** The server the form is for, once it is installed or added: it is taken out at the foot of its page. */
  const installed = servers?.find((s) => s.id === (form?.id ?? form?.offer?.id));
  /** A remote server's sign-in in the browser: a recommended one that takes one, or any the person added by address. */
  const signInRow = form && form.transport === 'http' && (offer ? offer.mcp?.key === 'sign-in' : true) && (
    <div className="mcp-sign-in wide">
      <span className="note">
        {saved?.signedIn && saved.url === form.url ? (
          <><Check size={13} /> {tr('Signed in in the browser.')}</>
        ) : offer ? (
          tr('Sign in to {0} in your browser to give its tools to the agents.', { 0: offer.name })
        ) : (
          tr('If the server asks you to sign in, sign in in the browser instead of giving it a header.')
        )}
      </span>
      <button type="button" className="button" data-action="sign-in" disabled={busy || signingIn || !form.url.trim()} onClick={() => void signInTo(form)}>
        {signingIn ? <Loader size={14} className="spin" /> : <LogIn size={14} />}{' '}
        {tr(saved?.signedIn && saved.url === form.url ? 'Sign in again' : 'Sign in')}
      </button>
      {signingIn && <p className="note wide">{tr('Finish signing in in your browser; this waits for it.')}</p>}
    </div>
  );
  return (
    <div className="provider-form agent-pane mcp-pane" data-update-draft={!!form && edited}>
      {(form || paste) && (
        <nav className="settings-crumb" aria-label={tr('Back')}>
          <button type="button" className="quiet" data-action="back-to-list" aria-keyshortcuts="Escape" onClick={() => { setForm(null); setPaste(null); }}>
            <ArrowLeft size={14} /> {tr('MCP Tools')}
          </button>
        </nav>
      )}
      {!form && !paste && (
        <>
          <div className="panel-head local-agent-heading">
            <h2 className="page-title"><Translated text="MCP Tools" /></h2>
            <span className="mcp-head-actions">
              <button type="button" className="button" onClick={() => { setError(null); setPaste({ text: '' }); }}>
                <ClipboardPaste size={14} /> <Translated text="Paste a configuration" />
              </button>
              <button type="button" className="button" onClick={() => { setTested(null); setForm(NEW_MCP); }}>
                <Plus size={14} /> <Translated text="Add an MCP server" />
              </button>
            </span>
          </div>
          <p className="note"><Translated text="An MCP server gives every agent more tools: the built-in one and your coding agents. The Studio connects to it, and asks you before a call unless you allowed its tool. Keys stay in this computer's keychain." /></p>
        </>
      )}
      {paste ? (
        <>
        <h2 className="page-title"><Translated text="Paste a configuration" /></h2>
        <form
          className="mcp-paste"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            if (paste.found) void addPasted();
            else read(paste.text);
          }}
        >
          <p className="note"><Translated text="Paste the MCP servers from Claude Code, Claude Desktop, Cursor or VS Code: the JSON with mcpServers in it. Each server it holds is listed before anything is added." /></p>
          <textarea
            className="mono"
            rows={10}
            value={paste.text}
            spellCheck={false}
            placeholder={'{\n  "mcpServers": {\n    "brave": { "command": "npx", "args": ["-y", "@brave/brave-search-mcp-server"] }\n  }\n}'}
            onChange={(e) => setPaste({ text: e.target.value })}
          />
          {paste.found && (
            <ul className="mcp-found">
              {paste.found.map((f) => (
                <li key={f.name} className={f.error ? 'bad' : f.added ? 'good' : undefined}>
                  <strong>{f.name}</strong>
                  <span className="mono">{f.line}</span>
                  {f.error ? <span><SystemMessage text={f.error} error /></span> : f.added ? <span><Check size={13} /> {tr('Added')}</span> : null}
                </li>
              ))}
            </ul>
          )}
          {paste.found?.some((f) => f.input?.transport === 'stdio') && (
            <p className="note"><Translated text="A local server is a program from npm or PyPI that runs on this computer with your rights. Add only a package you trust." /></p>
          )}
          <div className="actions">
            <span className="spacer" />
            <button type="button" className="quiet" onClick={() => setPaste(null)}><Translated text="Cancel" /></button>
            <button type="submit" className="button primary" disabled={busy || !paste.text.trim() || (!!paste.found && !paste.found.some((f) => f.input && !f.added))}>
              {busy ? <Loader size={14} className="spin" /> : <Check size={14} />}{' '}
              {paste.found ? tr('Add {0}', { 0: paste.found.filter((f) => f.input && !f.added).length }) : tr('List its servers')}
            </button>
          </div>
        </form>
        </>
      ) : form ? (
        <>
        <h2 className="page-title">{offer ? offer.name : form.id ? (servers?.find((s) => s.id === form.id)?.name ?? form.name) : tr('Add an MCP server')}</h2>
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            // A server saved before its tools were listed stays open, listing them: what each may do is chosen in one go.
            const listed = !!form.id && !form.unlisted && Array.isArray(form.tools);
            void act(() => window.studio.saveMcpServer(input(form)), (next) => {
              const saved = listed ? undefined : next.find((s) => s.id === (form.id ?? form.offer?.id)) ?? next.find((s) => !servers?.some((o) => o.id === s.id));
              if (saved && saved.needs === null) edit(saved);
              else setForm(null);
            });
          }}
        >
          {offer ? (
            <>
              <div className="mcp-offer-head">
                <ServiceMark mark={offer.mark} name={offer.name} className="avatar" />
                <span className="who">
                  <span className="mono">{reachOf(form)}</span>
                </span>
              </div>
              {offer.mcp?.local && runtimeNote(offer.mcp.local)}
              {offer.mcp && (
                <ol className="guide">
                  {offer.mcp.steps.map((step) => <li key={step}>{pt(offer, step)}</li>)}
                </ol>
              )}
              <div className="fields">
                {Object.entries(offer.mcp?.settings ?? {}).map(([name, setting]) =>
                  setting.enum ? (
                    <div key={name} className="field-choice wide">
                      <span>{pt(offer, setting.label)}</span>
                      <span className="way-choice" role="radiogroup" aria-label={pt(offer, setting.label)}>
                        {setting.enum.map((e) => {
                          const on = (form.settings[name] ?? '') === e.value;
                          return (
                            <button key={e.value} type="button" role="radio" aria-checked={on} className={on ? 'selected' : ''} onClick={() => change({ settings: { ...form.settings, [name]: e.value } })}>
                              {pt(offer, e.label)}
                            </button>
                          );
                        })}
                      </span>
                    </div>
                  ) : (
                    <label key={name}>
                      {pt(offer, setting.label)}
                      <input type="text" className="mono" value={form.settings[name] ?? ''} placeholder={setting.placeholder} onChange={(e) => change({ settings: { ...form.settings, [name]: e.target.value } })} />
                    </label>
                  ),
                )}
                {signInRow}
                {keyed && (
                  <label className="wide">
                    <Translated text="Key" />
                    <input
                      type="password"
                      className="mono"
                      autoComplete="off"
                      value={form.key}
                      onChange={(e) => change({ key: e.target.value })}
                      placeholder={servers?.find((s) => s.id === offer.id)?.keyStored ? tr('Stored. Type to replace it.') : offer.mcp?.key === 'optional' ? tr('Optional') : ''}
                    />
                  </label>
                )}
                <label className="check wide">
                  <input type="checkbox" role="switch" className="switch" checked={form.enabled} onChange={(e) => change({ enabled: e.target.checked })} />
                  <Translated text="Give its tools to every agent" />
                </label>
              </div>
            </>
          ) : (
            <div className="fields">
              <div className="field-choice wide">
                <span><Translated text="Where it runs" /></span>
                <span className="way-choice" role="radiogroup" aria-label={tr('Where it runs')}>
                  {([['http', 'Remote, at an address'], ['stdio', 'A program on this computer']] as const).map(([transport, label]) => (
                    <button key={transport} type="button" role="radio" aria-checked={form.transport === transport} className={form.transport === transport ? 'selected' : ''} onClick={() => change({ transport })}>
                      {tr(label)}
                    </button>
                  ))}
                </span>
              </div>
              <label className={form.transport === 'stdio' ? 'wide' : undefined}>
                <Translated text="Name" />
                <input type="text" value={form.name} maxLength={60} required onChange={(e) => change({ name: e.target.value })} />
              </label>
              {form.transport === 'stdio' ? (
                <>
                  <div className="field-choice wide">
                    <span><Translated text="Started through" /></span>
                    <span className="way-choice" role="radiogroup" aria-label={tr('Started through')}>
                      {(['npx', 'uvx'] as const).map((runtime) => (
                        <button key={runtime} type="button" role="radio" aria-checked={form.command === runtime} className={form.command === runtime ? 'selected' : ''} onClick={() => change({ command: runtime })}>
                          {runtime} ({RUNTIME_OF[runtime]})
                        </button>
                      ))}
                    </span>
                  </div>
                  {runtimeNote(form.command)}
                  <label className="wide">
                    <Translated text="Arguments, one a line" />
                    <textarea className="mono" rows={4} spellCheck={false} value={form.args} required onChange={(e) => change({ args: e.target.value })} placeholder={form.command === 'npx' ? '@brave/brave-search-mcp-server@2.2.0\n--transport\nstdio' : 'mcp-server-fetch@2025.4.7'} />
                  </label>
                  {form.env.map((v, at) => (
                    <div key={at} className="wide mcp-header">
                      <label>
                        <Translated text="Variable" />
                        <input type="text" className="mono" value={v.name} disabled={v.stored} onChange={(e) => variable(at, { name: e.target.value })} placeholder={MCP_VARIABLE_EXAMPLE} />
                      </label>
                      <label>
                        <Translated text="Value" />
                        <input type="password" className="mono" autoComplete="off" value={v.value} onChange={(e) => variable(at, { value: e.target.value })} placeholder={v.stored ? tr('Stored. Type to replace it.') : ''} />
                      </label>
                      <button type="button" className="quiet" aria-label={tr('Remove this variable')} onClick={() => change({ env: form.env.filter((_, i) => i !== at) })}>
                        <Translated text="Remove" />
                      </button>
                    </div>
                  ))}
                  <p className="note wide"><Translated text="A local server is a program from npm or PyPI that runs on this computer with your rights. Add only a package you trust. Each variable's value is kept in the keychain." /></p>
                </>
              ) : (
              <>
              <label>
                <Translated text="Address" />
                <input type="url" className="mono" value={form.url} required onChange={(e) => change({ url: e.target.value })} placeholder={MCP_URL_EXAMPLE} />
              </label>
              {form.headers.map((h, at) => (
                <div key={at} className="wide mcp-header">
                  <label>
                    <Translated text="Header" />
                    <input type="text" className="mono" value={h.name} disabled={h.stored} onChange={(e) => header(at, { name: e.target.value })} placeholder={MCP_HEADER_EXAMPLE} />
                  </label>
                  <label>
                    <Translated text="Value" />
                    <input
                      type="password"
                      className="mono"
                      autoComplete="off"
                      value={h.value}
                      onChange={(e) => header(at, { value: e.target.value })}
                      placeholder={h.stored ? tr('Stored. Type to replace it.') : 'Bearer …'}
                    />
                  </label>
                  <button type="button" className="quiet" aria-label={tr('Remove this header')} onClick={() => change({ headers: form.headers.filter((_, i) => i !== at) })}>
                    <Translated text="Remove" />
                  </button>
                </div>
              ))}
              {signInRow}
              </>
              )}
              <label className="check wide">
                <input type="checkbox" role="switch" className="switch" checked={form.enabled} onChange={(e) => change({ enabled: e.target.checked })} />
                <Translated text="Give its tools to every agent" />
              </label>
            </div>
          )}
          <section className="mcp-tools" aria-label={tr('MCP Tools')}>
            <h3><Translated text="MCP Tools" /></h3>
            <p className="note"><Translated text="Allow runs a tool without asking; Ask shows a card before each call; Off keeps it from every agent. A tool its server says only reads is allowed unless you choose otherwise." /></p>
            {!form.id || form.unlisted ? (
              <p className="note"><Translated text="Save the server to list its tools here." /></p>
            ) : !form.tools ? (
              <p className="note"><Loader size={13} className="spin" /> <Translated text="Listing its tools…" /></p>
            ) : 'error' in form.tools ? (
              <p className="error" role="alert"><SystemMessage text={form.tools.error} error /></p>
            ) : (
              <ul>
                {form.tools.map((tool) => (
                  <li key={tool.name}>
                    <span className="who">
                      <strong className="mono">{tool.name}</strong>
                      {tool.description && <span>{tool.description}</span>}
                    </span>
                    <span className="way-choice" role="radiogroup" aria-label={tool.name}>
                      {MCP_CHOICES.map(([choice, label]) => (
                        <button key={choice} type="button" role="radio" aria-checked={tool.choice === choice} className={tool.choice === choice ? 'selected' : ''} onClick={() => choose(tool.name, choice)}>
                          {tr(label)}
                        </button>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <div className="actions">
            {offer?.mcp ? (
              <>
                <a className="button" href={offer.mcp.link} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} />
                  {pt(offer, offer.mcp.linkLabel)}
                </a>
              </>
            ) : (
              <>
              {form.transport === 'stdio' ? (
                <button type="button" className="button" disabled={form.env.length >= 20} onClick={() => change({ env: [...form.env, { name: '', value: '', stored: false }] })}>
                  <Plus size={14} /> <Translated text="Add a variable" />
                </button>
              ) : (
                <button type="button" className="button" disabled={form.headers.length >= 8} onClick={() => change({ headers: [...form.headers, { name: '', value: '', stored: false }] })}>
                  <Plus size={14} /> <Translated text="Add a header" />
                </button>
              )}
              </>
            )}
            <span className="spacer" />
            <button type="button" className="quiet" onClick={() => setForm(null)}><Translated text="Cancel" /></button>
            <button type="submit" className="button primary" disabled={busy || signingIn}>
              {busy ? <Loader size={14} className="spin" /> : <Check size={14} />} <Translated text="Save" />
            </button>
          </div>
        </form>
        {/* Taken out at the foot of its page, as an assistant or a voice is: apart from the form's own actions. */}
        {installed && (
          <RemoveFromStudio
            lead="Not using it? Once removed, no agent is given its tools."
            kept={installed.catalogue ? 'Your account with it is not closed.' : 'The server itself is not changed.'}
            after={installed.catalogue ? 'Install it again from Recommended.' : 'Add it again with Add an MCP server.'}
            busy={busy}
            onRemove={() => setRemoving(installed)}
          />
        )}
        </>
      ) : (
        <>
          <h3 className="mcp-heading"><Translated text="Installed" /></h3>
          {servers && !servers.length && <p className="note"><Translated text="No MCP servers yet." /></p>}
          {!!servers?.length && <ul className="mcp-servers">
            {servers.map((s) => (
              <li key={s.id} data-mcp={s.id}>
                <ServiceMark mark={s.mark} name={s.name} className="avatar" />
                <span className="who">
                  <strong>
                    {s.name}
                  </strong>
                  <span className={s.catalogue ? undefined : 'mono'}>{s.catalogue ? `${tr('Recommended')} · ${pt(offerOf(s.id), offerOf(s.id)?.note ?? '')}` : `${tr('Custom')} · ${reachOf({ transport: s.transport, url: s.url, command: s.command ?? 'npx', args: (s.args ?? []).join('\n') })}`}</span>
                </span>
                {s.needs && <StatusTag tone="bad">{needsText(s.needs, tr)}</StatusTag>}
                <input
                  type="checkbox"
                  role="switch"
                  className="switch"
                  checked={s.enabled}
                  disabled={busy}
                  aria-label={tr('Give its tools to every agent')}
                  title={tr('Give its tools to every agent')}
                  onChange={(e) => void act(() => window.studio.saveMcpServer(turn(s, e.target.checked)))}
                />
                <button type="button" className="button" disabled={busy || s.needs !== null} onClick={() => void test(s.id)}><RefreshCw size={14} /> <Translated text="Test" /></button>
                <button type="button" className="button" onClick={() => edit(s)}>
                  <Translated text="Set up" />
                </button>
              </li>
            ))}
          </ul>}
          <section className="mcp-catalogue" aria-label={tr('Recommended')}>
            <div className="mcp-catalogue-head">
              <h3 className="mcp-heading"><Translated text="Recommended" /></h3>
              <input type="search" placeholder={tr('Find a server')} value={search} onChange={(e) => setSearch(e.target.value)} />
              <div className="library-tags mcp-categories">
                {[[null, 'All'] as const, ...MCP_CATEGORIES.filter(([c]) => offers?.some((o) => o.mcp?.category === c))].map(([c, label]) => (
                  <button key={label} type="button" className="chip" aria-pressed={category === c} onClick={() => setCategory(c)}>
                    {tr(label)}
                  </button>
                ))}
              </div>
            </div>
            {offers && !shown.length && <p className="note"><Translated text="No server matches." /></p>}
            <ul className="mcp-offers">
              {shown.map((o) => (
                <li key={o.id} data-offer={o.id}>
                  <ServiceMark mark={o.mark} name={o.name} className="avatar" />
                  <span className="who">
                    <strong>{o.name}</strong>
                    <span>{pt(o, o.note ?? '')}</span>
                    {o.mcp && <span className="needs">{[tr(MCP_KEYS[o.mcp.key]), ...(o.mcp.local ? [tr('Runs on this computer')] : []), ...(o.mcp.costs ? [tr('Paid by use')] : [])].join(' · ')}</span>}
                  </span>
                  {o.installed ? (
                    <span className="hint"><Check size={13} /> <Translated text="Installed" /></span>
                  ) : (
                    <button type="button" className="button" disabled={busy} onClick={() => void install(o)}>
                      <Translated text="Install" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {error && <Toast tone="error" onClose={() => setError(null)}><SystemMessage text={error} error /></Toast>}
      {tested && (
        <Toast tone={tested.ok ? 'info' : 'error'} duration={tested.ok ? 4000 : undefined} onClose={() => setTested(null)}>
          {tested.ok ? tested.text : <>{tr('{0} did not answer:', { 0: tested.name })} <SystemMessage text={tested.text} error /></>}
        </Toast>
      )}
      {removing && (
        <Dialog label={tr(removing.catalogue ? 'Uninstall {0}?' : 'Remove {0}?', { 0: removing.name })} onClose={() => setRemoving(null)}>
          <h2>{tr(removing.catalogue ? 'Uninstall {0}?' : 'Remove {0}?', { 0: removing.name })}</h2>
          <p><Translated text={removing.catalogue ? 'Its key is removed from the keychain with it, and no agent is given its tools.' : 'Its header values are removed from the keychain with it, and no agent is given its tools.'} /></p>
          <div className="actions">
            <button type="button" className="quiet" onClick={() => setRemoving(null)}><Translated text="Cancel" /></button>
            <button type="button" className="button primary" onClick={() => void remove(removing)}>
              <Translated text={removing.catalogue ? 'Uninstall' : 'Remove'} />
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** The app-wide preferences: each choice is saved the moment it is made and applies to every window. */
function GeneralPane() {
  const { preferences, ready, save, t } = usePreferences();
  const [startup, setStartup] = useState<{ supported: boolean; enabled: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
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
    // A choice here shows itself as it is made (the switch moves, the page turns dark): only a failure is said.
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="provider-form general-settings" aria-labelledby="general-heading">
      <h2 className="page-title" id="general-heading">{t('General')}</h2>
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
      {/* Offered only where it can be had: an installed Windows or macOS build. */}
      {startup?.supported && <label className="preference-row">
        <span>
          <strong>{t('Launch at login')}</strong>
          <span className="note">{t('Automatically start OpenMotionStudio when you sign in to your computer.')}</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="switch"
          aria-label={t('Launch at login')}
          checked={startup.enabled}
          disabled={busy}
          onChange={(event) => {
            const enabled = event.target.checked;
            void update(async () => setStartup(await window.studio.setSystemStartup(enabled)));
          }}
        />
      </label>}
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
      {error && (
        <Toast tone="error" onClose={() => setError('')}>
          <SystemMessage text={error} error />
        </Toast>
      )}
    </section>
  );
}

/** Skills (ADR 0065): the person's own, then the Studio's, which every agent is given without being named. */
function SkillsPane({ plugins }: { plugins: PluginListing[] | null }) {
  const { t: tr, chinese } = usePreferences();
  const library = useSkillLibrary();
  const builtIn = (plugins ?? []).filter((p) => p.kind === 'skill' && p.installed);
  return (
    <div className="provider-form agent-pane skills-pane">
      <MySkills skills={library.skills} error={library.error} />
      {builtIn.length > 0 && (
        <section className="built-in-skills" aria-labelledby="built-in-skills-head">
          <h3 id="built-in-skills-head">{tr('Built into the Studio')} <span className="note">{tr('Given to every agent as it starts, without being named.')}</span></h3>
          <ul>
            {builtIn.map((plugin) => (
              <li key={plugin.id} className="skill-row" data-plugin={`skill/${plugin.id}`}>
                <span className="skill-name">{plugin.id}</span>
                <span className="skill-text">{plugin.note && ((chinese && plugin.translations[plugin.note]) || plugin.note)}</span>
                <StatusTag tone="quiet">{tr('In use')}</StatusTag>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/**
 * The Studio's plugins of one kind not yet added (ADR 0029), each with Add: the same install a plugin downloaded will
 * use. Settings offers them where the kind is listed, in its Add dialog (ADR 0067).
 */
function PluginOffers({ plugins, busy, onAdd }: { plugins: PluginListing[]; busy: string | null; onAdd(plugin: PluginListing): void }) {
  const { t: tr, chinese } = usePreferences();
  return (
    <ul className="plugin-offers">
      {plugins.map((plugin) => (
        <li key={plugin.id} className="plugin-row" data-plugin={`${plugin.kind}/${plugin.id}`}>
          <ServiceMark mark={plugin.mark} name={plugin.name} className="avatar" />
          <span className="who">
            <strong>{plugin.name}</strong>
            {plugin.note && <span className="detail">{(chinese && plugin.translations[plugin.note]) || plugin.note}</span>}
          </span>
          <button type="button" className="button" data-action="add" disabled={busy !== null} onClick={() => onAdd(plugin)}>
            {busy === `${plugin.kind}/${plugin.id}` && <Loader size={14} className="spin" />}
            {tr('Add')}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * At the foot of a coding agent's or a voice service's page: taking its plugin out of the Studio. The program or the
 * account it stands for is the person's and stays as it is; the plugin can be added again.
 */
function RemoveFromStudio({ lead, kept, after, busy, onRemove }: { lead: string; kept: string; after: string; busy: boolean; onRemove(): void }) {
  const { t: tr } = usePreferences();
  return (
    <div className="remove-from-studio">
      <p className="note">{tr(lead)} <strong>{tr(kept)}</strong> {tr(after)}</p>
      <button type="button" className="quiet danger" data-action="remove-plugin" disabled={busy} onClick={onRemove}>
        {busy && <Loader size={14} className="spin" />}
        {tr('Remove from the Studio')}
      </button>
    </div>
  );
}

/** Settings' sections, in the order a sidebar lists them: by what the person comes to do (ADR 0067). */
export const settingsSections = (chinese: boolean) => [
  ['general', 'General', SlidersHorizontal],
  ['assistants', 'Assistants', Sparkles],
  ['voices', chinese ? 'Voice services' : 'Voice', Mic],
  ['tools', 'MCP Tools', Wrench],
  ['skills', 'Skills', BookOpen],
] as const;
export type SettingsSection = ReturnType<typeof settingsSections>[number][0];

/**
 * What Settings opens on: a section, or one coding agent, voice or model service (a provider's id) in it, or a new
 * model service on one maker of the catalogue (its id).
 */
export type SettingsTarget = { models?: boolean; workspace?: boolean; agent?: OutsideKind; voice?: VoiceKind; provider?: string; maker?: string };

/** The section a target opens on. */
export const sectionOf = (target: SettingsTarget): SettingsSection =>
  target.agent || target.models || target.provider || target.maker ? 'assistants' : target.voice ? 'voices' : 'general';

export function Settings({
  providers,
  target,
  embedded,
  back = false,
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
  onChange(p: Providers): void;
  onClose(): void;
}) {
  const { agent, provider, voice, workspace, maker } = target;
  const { t, t: tr, chinese, preferences, save: savePreferences } = usePreferences();
  const page = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const passing = useRef(false);
  function setDirty(value: boolean) {
    dirty.current = value;
    if (page.current) page.current.dataset.updateDraft = String(value);
  }
  // A field a save needs is said empty under it, in the Studio's language, not in the browser's bubble: the field is
  // marked, its label carries the words, the first one is focused; typing in it clears the mark.
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    let first = true;
    const invalid = (event: Event) => {
      const field = event.target as HTMLInputElement;
      event.preventDefault();
      field.closest('label')?.setAttribute('data-invalid', t('Fill this in to save.'));
      if (first) field.focus();
      first = false;
      setTimeout(() => (first = true));
    };
    const input = (event: Event) => (event.target as HTMLElement).closest('label')?.removeAttribute('data-invalid');
    root.addEventListener('invalid', invalid, true);
    root.addEventListener('input', input, true);
    return () => {
      root.removeEventListener('invalid', invalid, true);
      root.removeEventListener('input', input, true);
    };
  }, [t]);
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
  // A section's list and one item's page in it (a service, an agent, a server): the page opens at its top, the way
  // back returns to the list where the person left it, and Esc or Cmd/Ctrl+[ takes that way back.
  const listScroll = useRef(0);
  function scroller(): HTMLElement | null {
    // In the editor Settings scrolls itself; within Home, Home's content does.
    for (let at = page.current?.querySelector<HTMLElement>('.settings-content') ?? null; at; at = at.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
    }
    return null;
  }
  const backToList = () => page.current?.querySelector<HTMLButtonElement>('[data-action="back-to-list"]') ?? null;
  function keepPlace(button: HTMLElement) {
    const box = scroller();
    if (!box) return;
    if (button.dataset.action === 'back-to-list') {
      const top = listScroll.current;
      requestAnimationFrame(() => { box.scrollTop = top; });
    } else if (!backToList()) {
      listScroll.current = box.scrollTop;
      requestAnimationFrame(() => { if (backToList()) box.scrollTop = 0; });
    }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' && !((event.metaKey || event.ctrlKey) && event.key === '[')) return;
      // A menu or a dialog takes Esc first; a select's own Esc never reaches here.
      if (event.defaultPrevented || document.querySelector('dialog[open], .menu')) return;
      const back = backToList();
      if (!back) return;
      event.preventDefault();
      back.click();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  function continueNavigation(target: HTMLElement) {
    setDirty(false);
    flushSync(() => setPending(null));
    // The click the person chose to go on with: let through, whatever a pane still says of its edits.
    passing.current = true;
    try {
      target.click();
    } finally {
      passing.current = false;
    }
  }
  /** The person's own coding agents, and which one is open in the right pane, if any. */
  const [agents, setAgents] = useState<Agents | null>(null);
  const [shown, setShown] = useState<OutsideKind | null>(agent ?? null);
  /** The voice providers set up, and which one is open in the right pane, if any. */
  const [voices, setVoices] = useState<VoiceView[] | null>(null);
  const [mine, setMine] = useState<MyVoice[] | null>(null);
  const [voicePlugins, setVoicePlugins] = useState<Marked<VoiceManifest>[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  /** Why the microphone could not be opened or the room measured: said under its card, on the list. */
  const [microphoneError, setMicrophoneError] = useState<string | null>(null);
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
  const [cameFrom, setCameFrom] = useState<false | 'elsewhere'>(() => (embedded && back && opened ? 'elsewhere' : false));
  /**
   * The Studio's plugins (ADR 0029): an Add dialog offers those of its kind not added yet, a page removes its own, and
   * Skills lists the Studio's own.
   */
  const [plugins, setPlugins] = useState<PluginListing[] | null>(null);
  const models = useContext(ModelCatalogue);
  const [adding, setAdding] = useState<'assistant' | 'voice' | null>(null);
  const [pluginBusy, setPluginBusy] = useState<string | null>(null);
  const [pluginError, setPluginError] = useState<string | null>(null);
  /** A voice service set up, about to be removed with its settings and key: asked first. */
  const [removing, setRemoving] = useState<PluginListing | null>(null);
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
    Promise.all([window.studio.voices(), window.studio.voicePlugins(), window.studio.myVoices()]).then(
      ([found, plugins, kept]) => {
        if (!live) return;
        setVoices(found);
        setVoicePlugins(plugins);
        setMine(kept);
      },
      (e) => live && setVoiceError(reason(e)),
    );
    window.studio.plugins().then(
      (found) => live && setPlugins(found),
      (e) => live && setPluginError(reason(e)),
    );
    return () => {
      live = false;
    };
  }, [reload]);
  // Added or removed in another window, or here: what each list offers is read again.
  useEffect(() => window.studio.onSettingsChanged(() => void window.studio.plugins().then(setPlugins, () => {})), []);
  /** Adds a plugin, or takes one out, then reads again what depends on it: the agents, voices and model services. */
  async function changePlugin(plugin: PluginListing, add: boolean): Promise<boolean> {
    setRemoving(null);
    setPluginBusy(`${plugin.kind}/${plugin.id}`);
    setPluginError(null);
    try {
      setPlugins(await (add ? window.studio.installPlugin(plugin.kind, plugin.id) : window.studio.uninstallPlugin(plugin.kind, plugin.id)));
      setReload((n) => n + 1);
      void models?.load();
      return true;
    } catch (e) {
      setPluginError(reason(e));
      return false;
    } finally {
      setPluginBusy(null);
    }
  }
  const listing = (kind: PluginListing['kind'], id: string | null) => plugins?.find((p) => p.kind === kind && p.id === id);
  const offered = (kind: PluginListing['kind']) => (plugins ?? []).filter((p) => p.kind === kind && !p.installed);
  const shownVoice = voicePlugins.find((p) => p.id === voiceShown);
  const harness = agents?.harnesses.find((h) => h.kind === shown);
  const first = providers.providers.find((p) => p.id === provider) ?? providers.providers.find((p) => p.id === providers.active) ?? providers.providers[0];
  /** A new provider's form: on the maker named, else the catalogue's first, on its first way in. */
  const newForm = (id?: string): ProviderInput => {
    const chosen = providers.catalogue.find((m) => m.id === id) ?? providers.catalogue[0];
    return chosen?.offerings[0] ? fromWay(chosen, chosen.offerings[0], chinese) : BY_ADDRESS;
  };
  const [form, setForm] = useState<ProviderInput>(maker ? newForm(maker) : first ? fromView(first) : newForm());
  const [error, setError] = useState<string | null>(null);
  const [test, setTest] = useState<ProviderTest | 'testing' | null>(null);
  /** Adding a service before one is chosen: the tiles alone, none marked, until the person picks one. */
  const [unchosen, setUnchosen] = useState(() => !maker && !provider && !!target.models && providers.providers.length === 0);

  function select(next: ProviderInput) {
    setShown(null);
    setVoiceShown(null);
    setConfirmRemove(false);
    setForm(next);
    setError(null);
    setTest(null);
    setUnchosen(false);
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
    if (!saved) return;
    const tried = form;
    setForm(fromView(saved));
    markSaved();
    // A key just given is tried at once, its answer under the form: the person learns it works before a film needs it.
    if (tried.key) await testConnection({ ...tried, id: saved.id, key: undefined });
  }

  async function remove(id: string) {
    const next = await run(() => window.studio.removeProvider(id));
    if (next) {
      const other = next.providers.find((p) => p.id === next.active) ?? next.providers[0];
      select(other ? fromView(other) : newForm());
      setOpened(false);
    }
  }

  async function testConnection(input: ProviderInput = form) {
    setError(null);
    setTest('testing');
    try {
      setTest(await window.studio.testProvider(input));
    } catch (e) {
      setTest({ ok: false, error: reason(e) });
    }
  }

  const stored = providers.providers.find((p) => p.id === form.id);
  /** The maker and way in the form is on; none for a service by its address. */
  const current = wayOf(providers.catalogue, form);
  // A service can be chosen before its defaults arrive. Keep the key and all edits made while waiting.
  useEffect(() => {
    if (form.id || form.model || !current || current.maker.local || !current.way.models.length) return;
    const way = current.way;
    setForm((draft) => draft.offering === way.id && !draft.id && !draft.model
      ? { ...draft, model: way.models[0]!.id, baseUrl: draft.baseUrl || way.baseUrl, protocol: draft.baseUrl ? draft.protocol : way.protocol }
      : draft);
  }, [current?.way, form.id, form.model]);
  const sections = settingsSections(chinese);

  function open(id: SettingsSection) {
    setSection(id);
    setOpened(false);
    setShown(null);
    setVoiceShown(null);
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
    setForm(saved ? fromView(saved) : newForm());
    setReload((n) => n + 1);
    continueNavigation(target);
  }

  function reloadSettings() {
    setDirty(false);
    setReload((n) => n + 1);
    setNotice(null);
    const current = providers.providers.find((p) => p.id === form.id);
    if (current) setForm(fromView(current));
  }

  return (
    <div
      className={`studio-settings${embedded ? ' embedded' : ''}`}
      ref={page}
      onInputCapture={() => {
        if (section === 'general' || section === 'tools' || section === 'skills') return;
        continuation.current = null;
        setDirty(true);
        setNotice(null);
      }}
      onClickCapture={(event) => {
        // Leaving a form with edits asks first: the click is held until the person chooses.
        const target = (event.target as HTMLElement).closest<HTMLElement>('.settings-nav button, .settings-services button, .settings-header button, .settings-crumb button, .presets button[aria-pressed="false"]');
        // Tools keeps its own form's edits (a search or a switch on its list is no edit): its pane says when it has them.
        const edited = dirty.current || !!page.current?.querySelector('.mcp-pane[data-update-draft="true"]');
        if (target && edited && !passing.current) {
          event.preventDefault();
          event.stopPropagation();
          setPending(target);
          return;
        }
        const button = (event.target as HTMLElement).closest<HTMLElement>('button');
        if (button) keepPlace(button);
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
            {/* Offered only where the form has a save of its own to go through first: Tools' form leaves by its Save. */}
            {page.current?.querySelector('.provider-form button[data-action="save"]:not(:disabled)') && (
              <button className="button primary" onClick={() => saveAndContinue(pending)}>
                {t('Save and continue')}
              </button>
            )}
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
            {sections.map(([id, label, Icon]) => (
              <button key={id} aria-current={section === id ? 'page' : undefined} onClick={() => open(id)}>
                <Icon size={17} aria-hidden="true" />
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
        ) : section === 'tools' ? (
          <McpPane />
        ) : section === 'skills' ? (
          <SkillsPane plugins={plugins} />
        ) : <>
        {!opened ? (
        <div className="settings-services">
          {section === 'assistants' && <>
          <h2 className="page-title"><Translated text="Assistants" /></h2>
          <p className="note"><Translated text="A film is made by one assistant: a coding agent on this computer, or the built-in agent on a model service's API key. A project can switch at any time." /></p>
          <section className="assistant-group" aria-labelledby="coding-agents-head">
          <h3 id="coding-agents-head"><Translated text="Coding agents on this computer" /> <span className="note"><Translated text="On your own sign-in and plan, paid its own way." /></span></h3>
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
                    <ServiceMark mark={h.mark} name={h.name} className="avatar" />
                    <span className="who">
                      <strong>{h.name}</strong>
                      {h.version && <span className="mono">{h.version}</span>}
                    </span>
                    <StatusTag tone={TONES[h.state]}>{tr(STATES[h.state])}</StatusTag>
                    <ChevronRight size={16} className="row-next" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          </section>
          <section className="assistant-group" aria-labelledby="model-services-head">
          <h3 id="model-services-head"><Translated text="Model services" /> <span className="note"><Translated text="An API key runs the built-in agent, paid by use." /></span></h3>
          {adding !== 'assistant' && <ModelCatalogueNotice />}
          {providers.providers.length ? (
            <ul>
              {providers.providers.map((p) => (
                <li key={p.id}>
                  <button type="button" className="provider-row" data-provider={p.id} onClick={() => { select(fromView(p)); setOpened(true); }}>
                    <ServiceMark mark={p.mark} name={p.name} className="avatar" />
                    <span className="who">
                      <strong>{p.name}</strong>
                      <span className="mono">{p.model}</span>
                    </span>
                    {p.id === providers.active && <span className="badge"><Translated text="Active" /></span>}
                    {p.needsModel ? (
                      <StatusTag tone="bad">{tr('Needs a model that reads images')}</StatusTag>
                    ) : (
                      <StatusTag tone={p.ready ? 'good' : 'bad'}>{tr(p.ready ? 'Ready' : 'No key')}</StatusTag>
                    )}
                    <ChevronRight size={16} className="row-next" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note"><Translated text="No model service yet." /></p>
          )}
          </section>
          <button type="button" className="button add-service" data-action="add-assistant" onClick={() => setAdding('assistant')}>
            <Plus size={14} /> <Translated text="Add an assistant" />
          </button>
          {adding === 'assistant' && (
            <Dialog label={tr('Add an assistant')} onClose={() => setAdding(null)}>
              <div className="add-plugins">
                <div className="add-plugins-head">
                  <div>
                    <h2><Translated text="Add an assistant" /></h2>
                    <p className="note"><Translated text="Those already added are in the list, where you manage them." /></p>
                  </div>
                  <button type="button" className="icon-button" data-action="close-dialog" aria-label={tr('Close')} onClick={() => setAdding(null)}>
                    <X size={16} />
                  </button>
                </div>
                {pluginError && <p className="error" role="alert"><SystemMessage text={pluginError} error /></p>}
                {offered('agent').length > 0 && (
                  <section aria-labelledby="add-agents-head">
                    <h3 id="add-agents-head"><Translated text="Coding agents on this computer" /> <span className="note"><Translated text="Once added, the Studio looks for it where its installer puts it; if it is not there, its page says how to install it." /></span></h3>
                    <PluginOffers
                      plugins={offered('agent')}
                      busy={pluginBusy}
                      onAdd={(plugin) =>
                        void changePlugin(plugin, true).then((added) => {
                          if (!added) return;
                          setAdding(null);
                          setVoiceShown(null);
                          setShown(plugin.id as OutsideKind);
                          setOpened(true);
                        })
                      }
                    />
                  </section>
                )}
                <section aria-labelledby="add-services-head">
                  <h3 id="add-services-head"><Translated text="Model services" /> <span className="note"><Translated text="Choose a service, then paste its key. Keys stay in this computer's keychain." /></span></h3>
                  <ModelCatalogueNotice />
                  <ServiceTiles
                    catalogue={providers.catalogue}
                    chosen=""
                    added={providers.catalogue.filter((maker) => maker.offerings.some((way) => providers.providers.some((p) => p.offering === way.id))).map((maker) => maker.id)}
                    onChoose={(maker) => {
                      setAdding(null);
                      select(maker?.offerings[0] ? fromWay(maker, maker.offerings[0], chinese) : BY_ADDRESS);
                      setOpened(true);
                    }}
                  />
                </section>
              </div>
            </Dialog>
          )}
          </>}
          {section === 'voices' && <>
          <h2 className="page-title">{chinese ? t('Voice services') : t('Voice')}</h2>
          <p className="note"><Translated text="Speaks a film’s lines, with each word’s time for its captions." /></p>
          {/* The providers first: a voice of the person's own is cloned on one of them. */}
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
                      {detail && <span className="mono">{detail}</span>}
                    </span>
                    <StatusTag tone={set ? 'good' : 'quiet'}>{tr(set ? 'Ready' : 'Not set up')}</StatusTag>
                    <ChevronRight size={16} className="row-next" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
          {offered('voice').length > 0 && (
            <button type="button" className="button add-service" data-action="add-voice" onClick={() => setAdding('voice')}>
              <Plus size={14} /> <Translated text="Add a voice service" />
            </button>
          )}
          {adding === 'voice' && (
            <Dialog label={tr('Add a voice service')} onClose={() => setAdding(null)}>
              <div className="add-plugins">
                <div className="add-plugins-head">
                  <div>
                    <h2><Translated text="Add a voice service" /></h2>
                    <p className="note"><Translated text="Those already added are in the list, where you manage them." /></p>
                  </div>
                  <button type="button" className="icon-button" data-action="close-dialog" aria-label={tr('Close')} onClick={() => setAdding(null)}>
                    <X size={16} />
                  </button>
                </div>
                {pluginError && <p className="error" role="alert"><SystemMessage text={pluginError} error /></p>}
                <PluginOffers
                  plugins={offered('voice')}
                  busy={pluginBusy}
                  onAdd={(plugin) =>
                    void changePlugin(plugin, true).then((added) => {
                      if (!added) return;
                      setAdding(null);
                      setShown(null);
                      setVoiceShown(plugin.id as VoiceKind);
                      setOpened(true);
                    })
                  }
                />
              </div>
            </Dialog>
          )}
          <MyVoiceList mine={mine} voices={voices ?? []} names={Object.fromEntries(voicePlugins.map((p) => [p.id, p.name]))} onMine={setMine} />
          <MyVoiceClones plugins={voicePlugins} voices={voices ?? []} mine={mine ?? []} onMine={setMine} />
          <MicrophoneCard microphone={preferences.microphone} busy={false} onChange={(microphone) => { setMicrophoneError(null); void savePreferences({ microphone }); }} onError={setMicrophoneError} />
          {microphoneError && <p className="error" role="alert"><SystemMessage text={microphoneError} error /></p>}
          </>}
        </div>
        ) : (<>
        {!cameFrom && (
          <nav className="settings-crumb" aria-label={tr("Back")}>
            <button type="button" className="quiet" data-action="back-to-list" aria-keyshortcuts="Escape" onClick={() => setOpened(false)}>
              <ArrowLeft size={14} /> {tr(sections.find(([id]) => id === section)?.[1] ?? 'Settings')}
            </button>
          </nav>
        )}
        {voiceShown ? (
          voices && shownVoice ? (
            <>
            <VoicePane key={`${voiceShown}-${reload}`} plugin={shownVoice} view={voices.find((v) => v.kind === voiceShown)} onVoices={next => { setVoices(next); markSaved(); }} mine={mine ?? []} onMine={setMine} onClose={onClose} />
            {listing('voice', voiceShown) && !listing('voice', voiceShown)!.required && (
              <RemoveFromStudio
                lead="Not using it? Once removed, it is no longer offered for a film's voice."
                kept="Your account with it is not closed."
                after="Add it back with Add a voice service."
                busy={pluginBusy !== null}
                onRemove={() => {
                  const plugin = listing('voice', voiceShown)!;
                  if (plugin.setUp) return setRemoving(plugin);
                  void changePlugin(plugin, false).then((done) => done && (setVoiceShown(null), setOpened(false)));
                }}
              />
            )}
            {removing && (
              <Dialog label={tr('Remove {0}?', { 0: removing.name })} onClose={() => setRemoving(null)}>
                <h2>{tr('Remove {0}?', { 0: removing.name })}</h2>
                <p>{tr('Its settings and its key are removed with it. A film that speaks in one of its voices keeps the speech it has, and cannot be voiced again until you choose another voice or add {0} again.', { 0: removing.name })}</p>
                <div className="dialog-actions">
                  <button type="button" className="quiet" onClick={() => setRemoving(null)}>{tr('Cancel')}</button>
                  <button type="button" className="button primary" data-action="confirm-remove" onClick={() => void changePlugin(removing, false).then((done) => done && (setVoiceShown(null), setOpened(false)))}>
                    {tr('Remove')}
                  </button>
                </div>
              </Dialog>
            )}
            {pluginError && <Toast tone="error" onClose={() => setPluginError(null)}><SystemMessage text={pluginError} error /></Toast>}
            </>
          ) : (
            <div className="provider-form agent-pane">
              <div className="panel-head">
                <h2 className="page-title">{shownVoice?.name ?? voiceShown}</h2>

              </div>
              {voiceError ? (
                <p className="error" role="alert"><SystemMessage text={voiceError} error /></p>
              ) : (
                <p className="note"><Loader size={12} className="spin" /> <Translated text="Loading voice settings…" /></p>
              )}
            </div>
          )
        ) : shown && !harness ? (
          agents ? <p className="note">{tr("No coding agents available.")}</p> : <p className="note"><Loader size={12} className="spin" /> {tr('Loading local agent status…')}</p>
        ) : harness ? (
          <>
          <AgentPane key={`${harness.kind}-${reload}`} harness={harness} settings={agents!.settings} onAgents={next => { setAgents(next); }} onSaved={markSaved} onClose={onClose} />
          {listing('agent', harness.kind) && !listing('agent', harness.kind)!.required && (
            <RemoveFromStudio
              lead="Not using it? Once removed, it is no longer in the list or the agent menu."
              kept="The program on your computer is not uninstalled."
              after="Add it back with Add an assistant."
              busy={pluginBusy !== null}
              onRemove={() => void changePlugin(listing('agent', harness.kind)!, false).then((done) => done && (setShown(null), setOpened(false)))}
            />
          )}
          {pluginError && <Toast tone="error" onClose={() => setPluginError(null)}><SystemMessage text={pluginError} error /></Toast>}
          </>
        ) : (
        <>
        <form className="provider-form" onSubmit={save}>
          {stored ? (
            <div className="local-agent-heading">
              <ServiceMark mark={stored.mark} name={stored.name} className="agent-mark" />
              <div className="agent-title">
                <h2 className="page-title">{stored.name}</h2>
                <p className="note mono">{stored.model}</p>
              </div>
              {stored.needsModel ? (
                <StatusTag tone="bad">{tr('Needs a model that reads images')}</StatusTag>
              ) : (
                <StatusTag tone={stored.ready ? 'good' : 'bad'}>{tr(stored.ready ? 'Ready' : 'No key')}</StatusTag>
              )}
            </div>
          ) : (
            <h2 className="page-title">{tr("Add a model service")}</h2>
          )}
          {providers.weakKeyStorage && (
            <p className="error">{tr("This system has no keychain, so keys are kept with a fixed secret any program on it could open.")}</p>
          )}

          {!form.id && (
            <ServiceTiles
              catalogue={providers.catalogue}
              chosen={unchosen ? '' : (wayOf(providers.catalogue, form)?.maker.id ?? 'address')}
              onChoose={(maker) => select(maker?.offerings[0] ? fromWay(maker, maker.offerings[0], chinese) : BY_ADDRESS)}
            />
          )}
          {(unchosen || (current && !current.maker.local)) && <ModelCatalogueNotice />}
          {!unchosen && <>
          {!form.id && current && <WayChoice maker={current.maker} way={current.way} onWay={(way) => select({ ...fromWay(current.maker, way, chinese), key: form.key })} />}
          <ServiceFields key={form.id ?? form.offering ?? 'address'} form={form} edit={edit} stored={stored} maker={current?.maker ?? null} way={current?.way ?? null} />

          {/* The test's answer stays under the form, where the key was typed, until the form changes. */}
          {test && (
            <p className={`test-result${test === 'testing' ? '' : test.ok && test.calledTool && test.sawPicture !== false ? ' good' : ' bad'}`} role="status">
              {test === 'testing' ? (
                <><Loader size={14} className="spin" aria-hidden="true" /> {tr('Testing the connection…')}</>
              ) : test.ok ? (
                <>
                  {tr("Connected: {0} answered{1} in {2} s.", {0: form.model, 1: test.calledTool ? tr(" and called a tool") : tr(", but did not call a tool, which the agent needs"), 2: (test.ms / 1000).toFixed(1)})}
                  {test.sawPicture !== undefined && ' ' + (test.sawPicture ? tr("It named the colour of a picture.") : tr("It could not say what colour a picture is: the Studio needs a model that reads images."))}
                </>
              ) : (
                <SystemMessage text={test.error} error />
              )}
            </p>
          )}
          {error && (
            <Toast tone="error" onClose={() => setError(null)}>
              <SystemMessage text={error} error />
            </Toast>
          )}

          {confirmRemove && stored && (
            <Dialog label={tr('Remove {0}?', { 0: stored.name })} onClose={() => setConfirmRemove(false)}>
              <h2>{tr('Remove {0}?', { 0: stored.name })}</h2>
              <p>{tr('Its key is removed from the keychain with it; to use it again, paste the key again.')}</p>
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
            {stored && stored.id !== providers.active && (
              <button type="button" className="quiet" onClick={() => void run(() => window.studio.activateProvider(stored.id))}>
                <Check size={14} /> <Translated text="Use this one" />
              </button>
            )}
            <span className="spacer" />
            <button type="button" className="button" onClick={() => void testConnection()} disabled={test === 'testing'}>
              {test === 'testing' && <Loader size={14} className="spin" />}
              {tr("Test connection")}
            </button>
            <button type="submit" data-action="save" className="button primary">
              <Translated text="Save" />
            </button>
          </div>
          </>}
        </form>
        {/* Taken out at the foot of its page, as an agent, a voice or a server is: apart from the form's actions. */}
        {stored && (
          <RemoveFromStudio
            lead="Not using it? Once removed, it is no longer in the list or the agent menu."
            kept="Your account with it is not closed."
            after="Add it back with Add an assistant."
            busy={false}
            onRemove={() => setConfirmRemove(true)}
          />
        )}
        </>
        )}
        </>)}
        </>}
        </main>
      </div>
    </div>
  );
}
