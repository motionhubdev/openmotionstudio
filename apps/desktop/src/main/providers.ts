// The model providers a person has set up: where each is, which model it runs, and its key.
// Settings live in the app's userData as settings.json; a key never does. Each key is sealed
// with Electron's safeStorage (the OS keychain's secret) and kept as ciphertext in keys.json,
// opened only at the moment of a call, and never sent to the renderer, written to a log or
// put in an error (CLAUDE.md, "Architecture rules").

import { translate, type MessageValues } from '../shared/i18n';
import { app, safeStorage } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import type { StudioPreferences, AgentChoice, AgentSettings, Protocol, ProviderInput, ProviderView, Providers, VoiceInput, VoiceView } from '../shared/api';
import { checkSettings } from './plugins/manifest';
import { agentPlugin, agentPlugins, requireVoice, voicePlugins } from './plugins/registry';
import type { AgentManifest } from '../../../../plugins/sdk/plugin';
import type { VoiceSetup } from './voice';
import { catalogue, offering as wayIn, wayAt } from './models/catalogue';

/**
 * A provider as settings.json keeps it. One saved before ADR 0031 has `images` too, ignored, and no `offering`: it is
 * read as the way in at its address, if the catalogue has one there.
 */
interface StoredProvider {
  id: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  model: string;
  /** The catalogue's way in it was made from (a models.dev id). */
  offering?: string;
  /** Added by its address (or on this machine): its model answered the picture test with this model and address. */
  pictureChecked?: boolean;
}

interface Settings {
  preferences?: StudioPreferences;
  workspace?: string;
  providers: StoredProvider[];
  active: string | null;
  agents?: Record<string, Partial<AgentChoice>>;
  /**
   * The voice providers set up, by their plugin's id: its settings by the plugin's names (`region`, `groupId`, `model`),
   * and the voice the person chose; their keys are in keys.json as `voice:<id>`.
   */
  voices?: Record<string, Record<string, string>>;
  /** The install's random id for usage statistics (ADR 0025), tied to nothing else. */
  statisticsId?: string;
}


/** A voice provider as the form gave it, checked: its plugin's settings as the plugin takes them, and nothing else. */
function cleanVoice(input: unknown): Required<Pick<VoiceInput, 'kind' | 'settings'>> & Pick<VoiceInput, 'key' | 'voiceId'> {
  if (!input || typeof input !== 'object') throw new Error('Not a voice provider.');
  const given = input as Record<string, unknown>;
  const plugin = requireVoice(given.kind);
  const settings = checkSettings(plugin, given.settings && typeof given.settings === 'object' ? (given.settings as Record<string, unknown>) : {});
  const key = typeof given.key === 'string' && given.key.trim() ? given.key.trim() : undefined;
  let voiceId: string | undefined;
  if (given.voiceId !== undefined && given.voiceId !== null && given.voiceId !== '') {
    if (typeof given.voiceId !== 'string' || !/^[^\s\x00-\x1f]{1,200}$/.test(given.voiceId.trim())) throw new Error('Not a voice id.');
    voiceId = given.voiceId.trim();
  }
  return { kind: plugin.id, settings, ...(key ? { key } : {}), ...(voiceId ? { voiceId } : {}) };
}

/** A voice as settings.json keeps it, read back: the voice chosen, and the plugin's own settings only. */
function storedVoice(kind: string, saved: Record<string, string>): { voiceId?: string; settings: Record<string, string> } {
  const names = Object.keys(requireVoice(kind).settings);
  const settings = Object.fromEntries(Object.entries(saved).filter(([name, value]) => names.includes(name) && typeof value === 'string'));
  return { ...(typeof saved.voiceId === 'string' && saved.voiceId ? { voiceId: saved.voiceId } : {}), settings };
}

/** An agent's settings when the person set none: its own default model and effort, and Claude Code's no cap. */
const noChoice = (plugin: AgentManifest): AgentChoice =>
  plugin.protocol === 'claude-stream' ? { model: '', effort: '', fallbackModel: '', budgetUsd: null } : { model: '', effort: '' };

/**
 * A model or effort as a CLI argument takes it: empty (the agent's own default) or a name with no space and no
 * leading dash, so it can never read as another flag. An ACP agent takes its choice as a value in JSON, never on its
 * command line, so its own model names (`kimi-code/kimi-for-coding,thinking`) pass as they are, without control
 * characters.
 */
function cleanName(value: unknown, what: string, plugin: AgentManifest): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new Error(`Not ${what}.`);
  const name = value.trim();
  const fits = plugin.protocol === 'acp' ? /^[^\u0000-\u001f]{1,200}$/ : /^[A-Za-z0-9][\w.:/[\]-]*$/;
  if (name && !fits.test(name)) throw new Error(`Not ${what}: ${name}`);
  return name;
}

/** One coding agent's settings as the form gave them, checked against its plugin. */
export function cleanAgentSettings(plugin: AgentManifest, input: unknown): AgentChoice {
  if (!input || typeof input !== 'object') throw new Error('Not an agent’s settings.');
  const given = input as Record<string, unknown>;
  const model = cleanName(given.model, 'a model', plugin);
  const effort = cleanName(given.effort, 'an effort', plugin);
  const efforts = [...new Set(plugin.models?.flatMap((m) => m.efforts) ?? [])];
  if (effort && efforts.length && !efforts.includes(effort)) throw new Error(`${plugin.name} takes an effort of ${efforts.join(', ')}.`);
  if (plugin.protocol !== 'claude-stream') return { model, effort };
  const fallbackModel = cleanName(given.fallbackModel, 'a fallback model', plugin);
  if (fallbackModel && fallbackModel === model) throw new Error(`The fallback model has to be another model than the one ${plugin.name} runs on.`);
  const budget = given.budgetUsd;
  if (budget !== null && budget !== undefined && (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0)) {
    throw new Error('A cap per turn is an amount above zero, in dollars.');
  }
  return { model, effort, fallbackModel, budgetUsd: typeof budget === 'number' ? budget : null };
}

export interface Provider extends StoredProvider {
  /** The key, opened from its seal for this call; '' for a server on this machine that needs none. */
  key: string;
}

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];
const isLocal = (url: string): boolean => LOCAL.includes(new URL(url).hostname);

async function readJson<T>(file: string, empty: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty;
    throw new Error(`${file} could not be read: ${(error as Error).message}`);
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

/** Whether this machine seals keys with a real secret. Linux without a keyring falls back to a fixed one. */
export function weakKeyStorage(): boolean {
  return process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text';
}

function cleanUrl(value: unknown): string {
  if (typeof value !== 'string') throw new Error('A provider needs an address.');
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`Not an address: ${value}`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.includes(url.hostname))) {
    throw new Error('A provider is reached over https (http only on this machine).');
  }
  return url.href.replace(/\/+$/, '');
}

function cleanText(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`A provider needs ${what}.`);
  return value.trim();
}

/**
 * A provider as the form gave it, checked; a new one is given an id. One from the catalogue takes its way in's protocol
 * and address (a server on this machine keeps the address given, which may be another port), and a model the way in
 * offers; one added by its address gives its own.
 */
function cleanProvider(input: ProviderInput): StoredProvider {
  const id = typeof input.id === 'string' && input.id ? input.id : randomUUID();
  const name = cleanText(input.name, 'a name');
  const model = cleanText(input.model, 'a model');
  if (input.offering !== undefined && input.offering !== null && input.offering !== '') {
    const found = wayIn(input.offering);
    if (!found) throw new Error('The Studio offers no such service.');
    const { maker, offering } = found;
    if (!maker.local && !offering.models.some((m) => m.id === model)) throw new Error(`${maker.name} offers no model by that name that reads images and calls tools.`);
    return { id, name, protocol: offering.protocol, baseUrl: maker.local ? cleanUrl(input.baseUrl) : offering.baseUrl, model, offering: offering.id };
  }
  if (input.protocol !== 'anthropic' && input.protocol !== 'openai') throw new Error('A provider speaks Messages or Chat Completions.');
  return { id, name, protocol: input.protocol, baseUrl: cleanUrl(input.baseUrl), model };
}

/** Whether the catalogue vouches for a provider's model (a way in off this machine), so no picture test is asked. */
export function vouched(p: { offering?: string }): boolean {
  const found = p.offering ? wayIn(p.offering) : undefined;
  return !!found && !found.maker.local;
}

/** The way in a stored provider is on: the one it names, else the one at its address. */
const wayOf = (p: StoredProvider) => (p.offering ? wayIn(p.offering) : wayAt(p.baseUrl));

/**
 * Whether a provider's model is not known to read images and call tools (ADR 0031): a catalogue way in decides by its
 * list; a server on this machine or one added by its address, by the picture test it answered.
 */
function needsModel(p: StoredProvider): boolean {
  const found = wayOf(p);
  if (found && !found.maker.local) return !found.offering.models.some((m) => m.id === p.model);
  return p.pictureChecked !== true;
}

/** The providers as the renderer may see them: no key, only whether one is set. */
export class ProviderStore {
  constructor(private readonly dir: string) {}

  private changes: Promise<unknown> = Promise.resolve();

  /** All windows share this store; serialize read-modify-write operations so one save cannot erase another. */
  private change<T>(work: () => Promise<T>): Promise<T> {
    const next = this.changes.then(work);
    this.changes = next.catch(() => {});
    return next;
  }

  private get settingsFile() {
    return join(this.dir, 'settings.json');
  }

  private get keysFile() {
    return join(this.dir, 'keys.json');
  }

  private settings() {
    return readJson<Settings>(this.settingsFile, { providers: [], active: null });
  }

  private keys() {
    return readJson<Record<string, string>>(this.keysFile, {});
  }

  async preferences(): Promise<StudioPreferences> {
    return { theme: 'system', language: 'system', ...(await this.settings()).preferences };
  }

  async savePreferences(input: unknown): Promise<StudioPreferences> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid preferences.');
    const value = input as Record<string, unknown>;
    if (Object.keys(value).some(key => key !== 'theme' && key !== 'language' && key !== 'onboardingComplete' && key !== 'backgroundNoticeSeen' && key !== 'checkUpdatesAutomatically' && key !== 'shareUsageStatistics') ||
        ('checkUpdatesAutomatically' in value && typeof value.checkUpdatesAutomatically !== 'boolean') ||
        ('shareUsageStatistics' in value && typeof value.shareUsageStatistics !== 'boolean') ||
        ('backgroundNoticeSeen' in value && typeof value.backgroundNoticeSeen !== 'boolean') ||
        ('onboardingComplete' in value && typeof value.onboardingComplete !== 'boolean') ||
        ('theme' in value && !['system', 'light', 'dark'].includes(value.theme as string)) ||
        ('language' in value && !['system', 'en', 'zh-CN'].includes(value.language as string))) throw new Error('Invalid preferences.');
    return this.change(async () => {
      const settings = await this.settings();
      const next = { theme: 'system', language: 'system', ...settings.preferences, ...value } as StudioPreferences;
      settings.preferences = next;
      await writeJson(this.settingsFile, settings);
      return next;
    });
  }

  /** The install's id for usage statistics: random, made the first time it is asked for, and kept. */
  async statisticsId(): Promise<string> {
    const kept = (await this.settings()).statisticsId;
    if (kept) return kept;
    return this.change(async () => {
      const settings = await this.settings();
      settings.statisticsId ??= randomUUID();
      await writeJson(this.settingsFile, settings);
      return settings.statisticsId;
    });
  }

  async workspace(defaultPath: string): Promise<{ path: string }> {
    const path = (await this.settings()).workspace ?? defaultPath;
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw new Error('Choose an absolute workspace folder in Settings.');
    return { path: resolve(path) };
  }

  async setWorkspace(path: string): Promise<{ path: string }> {
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw new Error('Choose an absolute workspace folder.');
    return this.change(async () => {
      const settings = await this.settings();
      settings.workspace = resolve(path);
      await writeJson(this.settingsFile, settings);
      return { path: settings.workspace };
    });
  }

  async list(): Promise<Providers> {
    const [settings, keys] = await Promise.all([this.settings(), this.keys()]);
    const providers: ProviderView[] = settings.providers.map((p) => {
      const needs = needsModel(p);
      return {
        id: p.id,
        name: p.name,
        protocol: p.protocol,
        baseUrl: p.baseUrl,
        model: p.model,
        ...(p.offering ? { offering: p.offering } : {}),
        hasKey: p.id in keys,
        ready: (p.id in keys || isLocal(p.baseUrl)) && !needs,
        needsModel: needs,
        mark: wayOf(p)?.maker.mark ?? null,
      };
    });
    return { providers, active: settings.active, weakKeyStorage: weakKeyStorage(), catalogue: catalogue() };
  }

  /**
   * Adds a provider (no id) or changes one; a key, when given, replaces the stored one. `pictureChecked` is whether its
   * model answered the picture test now (workspace.ts asks it for one off the catalogue); a change that keeps its model
   * and address keeps the verdict it had.
   */
  async save(input: ProviderInput, pictureChecked = false): Promise<Providers> {
    return this.change(async () => {
      const settings = await this.settings();
      const provider = cleanProvider(input);
      const at = settings.providers.findIndex((p) => p.id === provider.id);
      if (input.id && at < 0) throw new Error('That provider no longer exists.');
      const before = at >= 0 ? settings.providers[at] : undefined;
      if (pictureChecked || (before?.pictureChecked && before.model === provider.model && before.baseUrl === provider.baseUrl)) provider.pictureChecked = true;
      if (at >= 0) settings.providers[at] = provider;
      else settings.providers.push(provider);
      settings.active ??= provider.id;
      if (typeof input.key === 'string' && input.key.trim()) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('This system has no keychain to keep a key in.');
        const keys = await this.keys();
        keys[provider.id] = safeStorage.encryptString(input.key.trim()).toString('base64');
        await writeJson(this.keysFile, keys);
      }
      await writeJson(this.settingsFile, settings);
      return this.list();
    });
  }

  async remove(id: unknown): Promise<Providers> {
    return this.change(async () => {
      const settings = await this.settings();
      settings.providers = settings.providers.filter((p) => p.id !== id);
      if (settings.active === id) settings.active = settings.providers[0]?.id ?? null;
      const keys = await this.keys();
      if (typeof id === 'string' && id in keys) {
        delete keys[id];
        await writeJson(this.keysFile, keys);
      }
      await writeJson(this.settingsFile, settings);
      return this.list();
    });
  }

  async activate(id: unknown): Promise<Providers> {
    return this.change(async () => {
      const settings = await this.settings();
      if (!settings.providers.some((p) => p.id === id)) throw new Error('That provider no longer exists.');
      settings.active = id as string;
      await writeJson(this.settingsFile, settings);
      return this.list();
    });
  }

  /** How the person runs their own coding agents; what was never set is the agent's own default. */
  async agentSettings(): Promise<AgentSettings> {
    const saved = (await this.settings()).agents ?? {};
    return Object.fromEntries(agentPlugins().map((plugin) => [plugin.id, { ...noChoice(plugin), ...saved[plugin.id] }]));
  }

  async saveAgentSettings(kind: unknown, input: unknown): Promise<AgentSettings> {
    const plugin = agentPlugin(kind);
    if (!plugin) throw new Error('Choose an agent.');
    return this.change(async () => {
      const cleaned = cleanAgentSettings(plugin, input);
      const settings = await this.settings();
      settings.agents = { ...settings.agents, [plugin.id]: cleaned };
      await writeJson(this.settingsFile, settings);
      return this.agentSettings();
    });
  }

  /** The voice providers set up (ADR 0012), without their keys: only whether one is stored. */
  async voices(): Promise<VoiceView[]> {
    const [settings, keys] = await Promise.all([this.settings(), this.keys()]);
    return voicePlugins().flatMap(({ id }) => {
      const saved = settings.voices?.[id];
      return saved ? [{ kind: id, ...storedVoice(id, saved), hasKey: `voice:${id}` in keys }] : [];
    });
  }

  /** Sets a voice provider up, or changes it; a key, when given, replaces the stored one, sealed as a model provider's is. */
  async saveVoice(input: unknown): Promise<VoiceView[]> {
    return this.change(async () => {
      const { kind, key, voiceId, settings: chosen } = cleanVoice(input);
      const settings = await this.settings();
      const keys = await this.keys();
      if (key) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('This system has no keychain to keep a key in.');
        keys[`voice:${kind}`] = safeStorage.encryptString(key).toString('base64');
        await writeJson(this.keysFile, keys);
      } else if (!(`voice:${kind}` in keys)) {
        throw new Error(`${requireVoice(kind).name} needs its key.`);
      }
      settings.voices = { ...settings.voices, [kind]: { ...chosen, ...(voiceId ? { voiceId } : {}) } };
      await writeJson(this.settingsFile, settings);
      return this.voices();
    });
  }

  async removeVoice(kind: unknown): Promise<VoiceView[]> {
    return this.change(async () => {
      const { id } = requireVoice(kind);
      const settings = await this.settings();
      if (settings.voices) delete settings.voices[id];
      await writeJson(this.settingsFile, settings);
      const keys = await this.keys();
      if (`voice:${id}` in keys) {
        delete keys[`voice:${id}`];
        await writeJson(this.keysFile, keys);
      }
      return this.voices();
    });
  }

  /** A voice provider with its key opened, for one call; the form's own, not saved, when given (a sample before saving). */
  async voiceSetup(kind: unknown, draft?: unknown): Promise<VoiceSetup> {
    const voice = draft !== undefined ? cleanVoice(draft) : undefined;
    if (voice?.key) return { kind: voice.kind, ...voice.settings, key: voice.key };
    const plugin = requireVoice(voice?.kind ?? kind);
    const saved = (await this.settings()).voices?.[plugin.id];
    const sealed = (await this.keys())[`voice:${plugin.id}`];
    if (!saved || !sealed) throw new Error(`${plugin.name} is not set up: add it in Models, under Voices.`);
    return { kind: plugin.id, ...(voice?.settings ?? storedVoice(plugin.id, saved).settings), key: safeStorage.decryptString(Buffer.from(sealed, 'base64')) };
  }

  /** The active provider with its key opened, for one call. */
  async active(): Promise<Provider> {
    const settings = await this.settings();
    const provider = settings.providers.find((p) => p.id === settings.active);
    if (!provider) throw new Error('No model is set up: add a provider in Settings.');
    if (needsModel(provider)) throw new Error(`${provider.name} needs a model that reads images and calls tools: choose one in Models.`);
    return this.opened(provider, undefined);
  }

  /**
   * A provider as the form describes it, not saved, with a key for one call: the one typed, else
   * the one stored for it, else none for a server on this machine. For a connection test.
   */
  async draft(input: ProviderInput): Promise<Provider> {
    const provider = cleanProvider(input);
    const typed = typeof input.key === 'string' && input.key.trim() ? input.key.trim() : undefined;
    if (!typed && !isLocal(provider.baseUrl) && !(await this.keys())[provider.id]) throw new Error(`Type ${provider.name}'s key to test it.`);
    // A stored key goes only where it was saved for: at a new address, it is typed again.
    const saved = (await this.settings()).providers.find((p) => p.id === provider.id);
    if (!typed && saved && saved.baseUrl !== provider.baseUrl && !isLocal(provider.baseUrl)) throw new Error(`Type ${provider.name}'s key again for its new address.`);
    return this.opened(provider, typed);
  }

  private async opened(provider: StoredProvider, typed: string | undefined): Promise<Provider> {
    if (typed) return { ...provider, key: typed };
    const sealed = (await this.keys())[provider.id];
    if (sealed) return { ...provider, key: safeStorage.decryptString(Buffer.from(sealed, 'base64')) };
    if (isLocal(provider.baseUrl)) return { ...provider, key: '' };
    throw new Error(`${provider.name} has no key: add one in Settings.`);
  }
}

/** One app-wide settings store serializes saves from the main window and every project view. */
let sharedStore: ProviderStore | null = null;
export const providers = (): ProviderStore => (sharedStore ??= new ProviderStore(app.getPath('userData')));

/** Native dialogs use the same preference as every renderer window. */
export async function studioTranslator(): Promise<(text: string, values?: MessageValues) => string> {
  const { language } = await providers().preferences();
  const chinese = (language === 'system' ? app.getLocale() : language).toLowerCase().startsWith('zh');
  return (text, values) => translate(text, chinese, values);
}
