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
import type { StudioPreferences, AgentChoice, AgentKind, AgentModel, AgentSettings, McpChoice, McpRuntime, McpServerView, MyVoice, CloneRecord, Protocol, ProviderInput, ProviderView, Providers, VoiceInput, VoiceView } from '../shared/api';
import { checkSettings } from './plugins/manifest';
import { agentPlugin, agentPlugins, mcpPlugin, mcpPlugins, pluginMark, requireVoice, voicePlugin, voicePlugins } from './plugins/registry';
import { mcpOfferIds } from './plugins/installs';
import { findRuntime } from './mcp-stdio';
import { type McpSignIn, type SignInStore, hasSignIn } from './mcp-oauth';
import type { AgentManifest, McpManifest } from '../../../../plugins/sdk/plugin';
import type { VoiceSetup } from './voice';
import { catalogue, offering as wayIn } from './models/catalogue';

/**
 * A provider as settings.json keeps it. One saved before ADR 0031 has `images` too, ignored, and no `offering`: it is
 * read as one added by its address (ADR 0044).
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
  /** The agent the person last chose, in a project or for a new film: a new project talks to it while it can run. */
  lastAgent?: string;
  /**
   * The models each agent that lists its own (Codex, an ACP agent) listed last, by its plugin's id: asking takes seconds
   * (an ACP agent lists them only in a session), so a menu shows these while they are asked again.
   */
  agentModels?: Record<string, AgentModel[]>;
  /**
   * The voice providers set up, by their plugin's id: its settings by the plugin's names (`region`, `groupId`, `model`),
   * their keys in keys.json as `voice:<id>`. An older Studio kept the voice the person chose here as `voiceId`: it is
   * moved into myVoices when read (movedVoiceIds).
   */
  voices?: Record<string, Record<string, string>>;
  /** My voice: the voices the person keeps, their recording, clones and starred AI voices. */
  myVoices?: MyVoice[];
  /** The install's random id for usage statistics (ADR 0025), tied to nothing else. */
  statisticsId?: string;
  /**
   * The person's MCP servers (ADR 0032, 0033), by id: a remote server's address and the names of the headers sent to
   * it, a local one's runtime, arguments and variables' names, or a recommended one's id and settings; and the person's
   * choice for each tool they set. Each header's or variable's value is in keys.json as `mcp:<id>:<name>`, and a
   * sign-in made in the browser as `mcp:<id>:@oauth` (ADR 0034).
   */
  mcp?: Record<string, StoredMcp>;
}

type StoredMcp = CustomMcp | CatalogueMcp;

/** A recommended server installed from the catalogue (its plugin, by the same id): how it is reached is the plugin's. */
interface CatalogueMcp {
  catalogue: true;
  enabled: boolean;
  /** Its plugin's settings, as the person gave them. */
  settings?: Record<string, string>;
  tools?: Record<string, McpChoice>;
}

/** A server the person added: by its address, or as a program started through npx or uvx (ADR 0033). */
type CustomMcp = {
  catalogue?: undefined;
  name: string;
  enabled: boolean;
  tools?: Record<string, McpChoice>;
} & ({ transport: 'http'; url: string; headers: string[] } | { transport: 'stdio'; command: McpRuntime; args: string[]; env: string[] });

/** The names whose values a custom server is given, sealed: a remote one's headers, a local one's variables. */
const fieldsOf = (s: CustomMcp): string[] => (s.transport === 'stdio' ? s.env : s.headers);

/** What a custom server is: its address, or the program and arguments it is started with. A value follows only it. */
const whereOf = (s: CustomMcp): string => (s.transport === 'stdio' ? JSON.stringify([s.command, ...s.args]) : s.url);

/** An MCP server with its values opened, for connecting to it now. */
export type McpConnection = {
  custom?: boolean;
  id: string;
  name: string;
  /** The person's choice for each tool they set. */
  tools: Record<string, McpChoice>;
  /** A recommended server's choice for a tool the person set none for (MiniMax's speech, off). */
  defaults: Record<string, McpChoice>;
  /** Its tools that change something spend the person's credit (a recommended server's `costs`). */
  costs: boolean;
  /** The values it is given that are secret: masked in what it writes to main.log. */
  secrets: string[];
} & ({ transport: 'http'; url: string; headers: Record<string, string>; signIn?: SignInStore } | { transport: 'stdio'; command: McpRuntime; args: string[]; env: Record<string, string> });

/** The name a server's sign-in is sealed under (`mcp:<id>:@oauth`): no header's or variable's name has an `@`. */
const SIGN_IN = '@oauth';

/** The name a recommended server's key is sealed under (`mcp:<id>:<name>`): its header, or its variable. */
const credentialField = (c: NonNullable<McpManifest['credential']>): string => ('header' in c ? c.header : c.env);

/** The most tools a server's choices are kept for. */
const MAX_TOOL_CHOICES = 500;

/** Headers the transport sets itself, or that would make the request another one. */
const OWN_HEADERS = ['accept', 'connection', 'content-length', 'content-type', 'host', 'mcp-protocol-version', 'mcp-session-id', 'origin', 'transfer-encoding'];

/** Each tool's choice as a form gave it, checked; none given is undefined. */
function cleanToolChoices(given: unknown): Record<string, McpChoice> | undefined {
  if (given === undefined) return undefined;
  if (!given || typeof given !== 'object' || Array.isArray(given)) throw new Error('Not a choice for each tool.');
  const entries = Object.entries(given as Record<string, unknown>);
  if (entries.length > MAX_TOOL_CHOICES) throw new Error(`An MCP server keeps choices for up to ${MAX_TOOL_CHOICES} tools.`);
  const tools: Record<string, McpChoice> = {};
  for (const [tool, choice] of entries) {
    // MCP names a tool with up to 128 letters, digits, _ - . and /.
    if (!/^[A-Za-z0-9_./-]{1,128}$/.test(tool) || (choice !== 'allow' && choice !== 'ask' && choice !== 'off')) throw new Error(`Not a choice for ${tool}.`);
    tools[tool] = choice;
  }
  return tools;
}

/** Named values as a form gave them (headers, variables), checked: each name once, in any case. */
function namedValues(list: unknown, max: number, what: string, nameOk: (name: string) => boolean, own: (name: string) => boolean, valueOk: (value: string) => boolean): Record<string, string> {
  const given = Array.isArray(list) ? list : [];
  if (given.length > max) throw new Error(`An MCP server takes up to ${max} ${what}.`);
  const values: Record<string, string> = {};
  for (const entry of given) {
    const e = (entry ?? {}) as Record<string, unknown>;
    const field = typeof e.name === 'string' ? e.name.trim() : '';
    if (!nameOk(field)) throw new Error(`Not a ${what === 'headers' ? 'header' : 'variable'} name: ${field}`);
    if (own(field)) throw new Error(`The Studio sets ${field} itself.`);
    if (Object.keys(values).some((n) => n.toLowerCase() === field.toLowerCase())) throw new Error(`${field} is given twice.`);
    const value = typeof e.value === 'string' ? e.value.trim() : '';
    if (!valueOk(value) || value.length > 4096) throw new Error(`Not a value for ${field}.`);
    values[field] = value;
  }
  return values;
}

/** An MCP server as the form gave it, checked; `taken` is the ids in use, from which a new one's id is kept apart. */
export function cleanMcpServer(input: unknown, taken: string[], reserved: string[] = []): CustomMcp & { id: string; values: Record<string, string> } {
  if (!input || typeof input !== 'object') throw new Error('Not an MCP server.');
  const given = input as Record<string, unknown>;
  const name = typeof given.name === 'string' ? given.name.trim() : '';
  if (!/^[^\u0000-\u001f]{1,60}$/.test(name)) throw new Error('An MCP server needs a name of up to 60 characters.');
  let values: Record<string, string>;
  let reached: { transport: 'http'; url: string; headers: string[] } | { transport: 'stdio'; command: McpRuntime; args: string[]; env: string[] };
  if (given.transport === 'stdio') {
    if (given.command !== 'npx' && given.command !== 'uvx') throw new Error('A local MCP server is started through npx or uvx.');
    const args = Array.isArray(given.args) ? given.args : [];
    if (!args.length || args.length > 40 || args.some((a) => typeof a !== 'string' || !a.trim() || a.length > 1000 || /[\u0000-\u001f]/.test(a))) {
      throw new Error('A local MCP server needs its arguments: up to 40, each one line.');
    }
    values = namedValues(given.env, 20, 'variables', (n) => /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(n), (n) => n.toUpperCase() === 'PATH', (v) => !v.includes('\u0000'));
    reached = { transport: 'stdio', command: given.command, args: (args as string[]).map((a) => a.trim()), env: Object.keys(values) };
  } else {
    let url: URL;
    try {
      url = new URL(String(given.url ?? '').trim());
    } catch {
      throw new Error(`Not an address: ${String(given.url ?? '')}`);
    }
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.includes(url.hostname))) {
      throw new Error('An MCP server is reached over https (http only on this machine).');
    }
    if (url.username || url.password) throw new Error('Put a sign-in in a header, not in the address.');
    values = namedValues(given.headers, 8, 'headers', (n) => /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/.test(n), (n) => OWN_HEADERS.includes(n.toLowerCase()), (v) => !/[\r\n\u0000]/.test(v));
    reached = { transport: 'http', url: url.href, headers: Object.keys(values) };
  }
  const tools = cleanToolChoices(given.tools);
  let id = typeof given.id === 'string' ? given.id : '';
  if (id) {
    if (!taken.includes(id)) throw new Error('That MCP server no longer exists.');
  } else {
    // A new server's id is its name, as agents will see it before its tools' names (`mcp__<id>__<tool>`), and never a
    // recommended server's, installed or not.
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'server';
    id = base;
    for (let n = 2; taken.includes(id) || reserved.includes(id); n++) id = `${base}-${n}`;
  }
  return { id, name, enabled: given.enabled !== false, ...reached, ...(tools ? { tools } : {}), values };
}


/** A voice provider as the form gave it, checked: its plugin's settings as the plugin takes them, and nothing else. */
function cleanVoice(input: unknown): Required<Pick<VoiceInput, 'kind' | 'settings'>> & Pick<VoiceInput, 'key'> {
  if (!input || typeof input !== 'object') throw new Error('Not a voice provider.');
  const given = input as Record<string, unknown>;
  const plugin = requireVoice(given.kind);
  const settings = checkSettings(plugin, given.settings && typeof given.settings === 'object' ? (given.settings as Record<string, unknown>) : {});
  const key = typeof given.key === 'string' && given.key.trim() ? given.key.trim() : undefined;
  return { kind: plugin.id, settings, ...(key ? { key } : {}) };
}

/** A voice as settings.json keeps it, read back: the plugin's own settings only. */
function storedVoice(kind: string, saved: Record<string, string>): { settings: Record<string, string> } {
  const names = Object.keys(requireVoice(kind).settings);
  return { settings: Object.fromEntries(Object.entries(saved).filter(([name, value]) => names.includes(name) && typeof value === 'string')) };
}

/**
 * Settings as an older Studio wrote them, read now: each provider's chosen `voiceId` becomes an AI voice in My voice
 * (in the voice plugins' order, then any other provider's), the first the default when none is, and leaves `voices`.
 * The next write keeps it so; nothing is lost.
 */
export function movedVoiceIds<T extends { voices?: Record<string, Record<string, string>>; myVoices?: MyVoice[] }>(settings: T, order: string[]): T {
  const saved = settings.voices ?? {};
  const kinds = [...order.filter((kind) => kind in saved), ...Object.keys(saved).filter((kind) => !order.includes(kind))];
  if (!kinds.some((kind) => typeof saved[kind]?.voiceId === 'string')) return settings;
  const mine = [...(settings.myVoices ?? [])];
  const voices: Record<string, Record<string, string>> = {};
  for (const kind of kinds) {
    const { voiceId, ...rest } = saved[kind]!;
    voices[kind] = rest;
    if (typeof voiceId !== 'string' || !voiceId.trim()) continue;
    const voice = `${kind}:${voiceId.trim()}`;
    if (!mine.some((m) => m.voice === voice)) mine.push({ voice, source: 'ai', ...(mine.some((m) => m.default) ? {} : { default: true }) });
  }
  return { ...settings, voices, myVoices: mine };
}

/** Whether a clone of My voice is no longer at its provider: deleted there, or dropped there unspoken at its expiry. */
export const cloneGone = (entry: MyVoice, now = new Date()): boolean =>
  !!entry.clone && (!!entry.clone.gone || (!!entry.clone.expires && Date.parse(entry.clone.expires) <= now.getTime()));

/** The most a note in My voice holds. */
const NOTE_LENGTH = 80;

/** A voice as a film may write it for My voice: `recording:<name>`, or a voice plugin's id and a voice id; its source. */
function myVoiceOf(voice: unknown): { voice: string; source: 'recording' | 'ai' } {
  if (typeof voice !== 'string') throw new Error('Not a voice.');
  const [kind, id] = voice.trim().split(/:(.*)/s);
  if (kind === 'recording' && id && /^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) return { voice: voice.trim(), source: 'recording' };
  if (!kind || !voicePlugin(kind) || !id || !/^[^\s\x00-\x1f]{1,200}$/.test(id)) throw new Error(`Not a voice a film can write: ${voice}`);
  return { voice: `${kind}:${id}`, source: 'ai' };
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
 * offers, or the one it was saved with (`before`) where its way in is unchanged (ADR 0044); one added by its address
 * gives its own.
 */
function cleanProvider(input: ProviderInput, before?: StoredProvider): StoredProvider {
  const id = typeof input.id === 'string' && input.id ? input.id : randomUUID();
  const name = cleanText(input.name, 'a name');
  const model = cleanText(input.model, 'a model');
  if (input.offering !== undefined && input.offering !== null && input.offering !== '') {
    const found = wayIn(input.offering);
    if (!found) throw new Error('The Studio offers no such service.');
    const { maker, offering } = found;
    if (maker.local) return { id, name, protocol: offering.protocol, baseUrl: cleanUrl(input.baseUrl), model, offering: offering.id };
    const kept = before?.id === id && before.offering === offering.id && before.model === model ? before : undefined;
    const unknown = `The Studio could not get ${maker.name}'s models from openmotion.studio. Check the connection, then try again.`;
    if (!offering.models.some((m) => m.id === model) && !kept) {
      throw new Error(offering.models.length ? `${maker.name} offers no model by that name that reads images and calls tools.` : unknown);
    }
    const at = offering.baseUrl ? offering : kept;
    if (!at) throw new Error(unknown);
    return { id, name, protocol: at.protocol, baseUrl: at.baseUrl, model, offering: offering.id };
  }
  if (input.protocol !== 'anthropic' && input.protocol !== 'openai') throw new Error('A provider speaks Messages or Chat Completions.');
  return { id, name, protocol: input.protocol, baseUrl: cleanUrl(input.baseUrl), model };
}

/** Whether the catalogue vouches for a provider's model (a way in off this machine), so no picture test is asked. */
export function vouched(p: { offering?: string }): boolean {
  const found = p.offering ? wayIn(p.offering) : undefined;
  return !!found && !found.maker.local;
}

/** The way in a stored provider is on, if it names one the catalogue has. */
const wayOf = (p: StoredProvider) => (p.offering ? wayIn(p.offering) : undefined);

/**
 * Whether a provider's model is not known to read images and call tools (ADR 0031, 0044): one on a catalogue way in
 * was vouched for when it was saved; a server on this machine or one added by its address, by the picture test it
 * answered.
 */
function needsModel(p: StoredProvider): boolean {
  const found = wayOf(p);
  if (found && !found.maker.local) return false;
  return p.pictureChecked !== true;
}

/** The providers as the renderer may see them: no key, only whether one is set. */
/** A microphone as the preferences keep it: a device id of the browser's and a floor in dBFS, each optional. */
function isMicrophone(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { device, floor, ...rest } = value as Record<string, unknown>;
  return !Object.keys(rest).length
    && (device === undefined || (typeof device === 'string' && device.length <= 512))
    && (floor === undefined || (typeof floor === 'number' && Number.isFinite(floor) && floor <= 0 && floor >= -120));
}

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

  private async settings() {
    return movedVoiceIds(await readJson<Settings>(this.settingsFile, { providers: [], active: null }), voicePlugins().map((p) => p.id));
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
    if (Object.keys(value).some(key => key !== 'theme' && key !== 'language' && key !== 'onboardingComplete' && key !== 'backgroundNoticeSeen' && key !== 'editorBackgroundNoticeSeen' && key !== 'checkUpdatesAutomatically' && key !== 'shareUsageStatistics' && key !== 'microphone') ||
        ('microphone' in value && !isMicrophone(value.microphone)) ||
        ('checkUpdatesAutomatically' in value && typeof value.checkUpdatesAutomatically !== 'boolean') ||
        ('shareUsageStatistics' in value && typeof value.shareUsageStatistics !== 'boolean') ||
        ('editorBackgroundNoticeSeen' in value && typeof value.editorBackgroundNoticeSeen !== 'boolean') ||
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

  async list(retry?: boolean | 'wait'): Promise<Providers> {
    const [settings, keys, known] = await Promise.all([this.settings(), this.keys(), catalogue(undefined, retry)]);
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
    return { providers, active: settings.active, weakKeyStorage: weakKeyStorage(), catalogue: known.makers, ...(known.refreshing ? { catalogueRefreshing: true } : {}), ...(known.error ? { catalogueError: known.error } : {}) };
  }

  /**
   * Adds a provider (no id) or changes one; a key, when given, replaces the stored one. `pictureChecked` is whether its
   * model answered the picture test now (workspace.ts asks it for one off the catalogue); a change that keeps its model
   * and address keeps the verdict it had.
   */
  async save(input: ProviderInput, pictureChecked = false): Promise<Providers> {
    return this.change(async () => {
      const settings = await this.settings();
      await catalogue();
      const at = typeof input.id === 'string' && input.id ? settings.providers.findIndex((p) => p.id === input.id) : -1;
      if (input.id && at < 0) throw new Error('That provider no longer exists.');
      const before = at >= 0 ? settings.providers[at] : undefined;
      const provider = cleanProvider(input, before);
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

  /** The agent the person last chose, while its plugin is installed; none before their first choice. */
  async lastAgent(): Promise<AgentKind | undefined> {
    const last = (await this.settings()).lastAgent;
    return last === 'built-in' || agentPlugin(last) ? (last as AgentKind) : undefined;
  }

  /** Keeps the agent the person chose as the one a new project talks to, unless it is kept already. */
  async saveLastAgent(kind: AgentKind): Promise<void> {
    await this.change(async () => {
      const settings = await this.settings();
      if (settings.lastAgent === kind) return;
      settings.lastAgent = kind;
      await writeJson(this.settingsFile, settings);
    });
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

  /** The models an agent listed last, as it named them; none before its first listing. */
  async listedModels(kind: string): Promise<AgentModel[]> {
    const listed = (await this.settings()).agentModels?.[kind];
    return Array.isArray(listed) ? listed.flatMap(listedModel) : [];
  }

  /** Keeps the models an agent listed, unless they are none or the same as kept. */
  async saveListedModels(kind: string, models: AgentModel[]): Promise<void> {
    if (!models.length || !agentPlugin(kind)) return;
    await this.change(async () => {
      const settings = await this.settings();
      if (JSON.stringify(settings.agentModels?.[kind]) === JSON.stringify(models)) return;
      settings.agentModels = { ...settings.agentModels, [kind]: models };
      await writeJson(this.settingsFile, settings);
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
      const { kind, key, settings: chosen } = cleanVoice(input);
      const settings = await this.settings();
      const keys = await this.keys();
      if (key) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('This system has no keychain to keep a key in.');
        keys[`voice:${kind}`] = safeStorage.encryptString(key).toString('base64');
        await writeJson(this.keysFile, keys);
      } else if (!(`voice:${kind}` in keys)) {
        throw new Error(`${requireVoice(kind).name} needs its key.`);
      }
      settings.voices = { ...settings.voices, [kind]: chosen };
      await writeJson(this.settingsFile, settings);
      return this.voices();
    });
  }

  /** My voice: the voices the person keeps, in the order they were kept. */
  async myVoices(): Promise<MyVoice[]> {
    return (await this.settings()).myVoices ?? [];
  }

  /**
   * Keeps a voice in My voice, or changes the note or the default of one kept: a recording or an AI voice (a clone
   * joins only by being made). Making one the default makes it the only one.
   */
  async saveMyVoice(input: unknown): Promise<MyVoice[]> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Not a voice.');
    const given = input as Record<string, unknown>;
    if (given.note !== undefined && (typeof given.note !== 'string' || given.note.length > NOTE_LENGTH)) throw new Error(`A note is at most ${NOTE_LENGTH} characters.`);
    if (given.default !== undefined && typeof given.default !== 'boolean') throw new Error('Not a voice.');
    return this.change(async () => {
      const settings = await this.settings();
      const mine = [...(settings.myVoices ?? [])];
      const { voice, source } = mine.find((m) => m.voice === given.voice) ?? myVoiceOf(given.voice);
      let entry = mine.find((m) => m.voice === voice);
      if (!entry) mine.push((entry = { voice, source }));
      const note = typeof given.note === 'string' ? given.note.trim() : undefined;
      if (note !== undefined) {
        if (note) entry.note = note;
        else delete entry.note;
      }
      if (given.default === true) for (const m of mine) if (m !== entry) delete m.default;
      if (given.default !== undefined) {
        if (given.default) entry.default = true;
        else delete entry.default;
      }
      settings.myVoices = mine;
      await writeJson(this.settingsFile, settings);
      return mine;
    });
  }

  /** Keeps a recording in My voice once a take of it is made, the default when none is; a recording kept is left as it is. */
  async keepRecording(voice: string): Promise<void> {
    if ((await this.myVoices()).some((m) => m.voice === voice)) return;
    await this.change(async () => {
      const settings = await this.settings();
      const mine = settings.myVoices ?? [];
      if (mine.some((m) => m.voice === voice)) return;
      settings.myVoices = [...mine, { ...myVoiceOf(voice), ...(mine.some((m) => m.default) ? {} : { default: true }) }];
      await writeJson(this.settingsFile, settings);
    });
  }

  /**
   * Takes a recording or an AI voice out of My voice; a clone is forgotten at its provider instead (forgetClone), unless
   * the provider no longer holds it.
   */
  async removeMyVoice(voice: unknown, now = new Date()): Promise<MyVoice[]> {
    return this.change(async () => {
      const settings = await this.settings();
      const mine = settings.myVoices ?? [];
      const entry = mine.find((m) => m.voice === voice);
      if (!entry) throw new Error('That voice is not in My voice.');
      if (entry.source === 'clone' && !cloneGone(entry, now)) throw new Error('A clone is removed by forgetting it at its provider: choose Forget.');
      settings.myVoices = mine.filter((m) => m !== entry);
      await writeJson(this.settingsFile, settings);
      return settings.myVoices;
    });
  }

  /** A clone just made kept in My voice: the default when none is. */
  async keepClone(clone: CloneRecord): Promise<MyVoice[]> {
    const voice = `${clone.provider}:${clone.voiceId}`;
    myVoiceOf(voice);
    return this.change(async () => {
      const settings = await this.settings();
      const mine = (settings.myVoices ?? []).filter((m) => m.voice !== voice);
      settings.myVoices = [...mine, { voice, source: 'clone', clone, ...(mine.some((m) => m.default) ? {} : { default: true }) }];
      await writeJson(this.settingsFile, settings);
      return settings.myVoices;
    });
  }

  /** A clone of My voice, or an error when there is none by that voice. */
  async myClone(voice: unknown): Promise<MyVoice & { clone: CloneRecord }> {
    const entry = (await this.myVoices()).find((m) => m.voice === voice);
    if (!entry?.clone) throw new Error('That clone is not in My voice.');
    return entry as MyVoice & { clone: CloneRecord };
  }

  /** A clone forgotten at its provider taken out of My voice. */
  async dropClone(voice: string): Promise<MyVoice[]> {
    return this.change(async () => {
      const settings = await this.settings();
      settings.myVoices = (settings.myVoices ?? []).filter((m) => !(m.voice === voice && m.source === 'clone'));
      await writeJson(this.settingsFile, settings);
      return settings.myVoices;
    });
  }

  /** A clone its provider no longer holds marked so: it stays listed, to be removed, and fills no more. */
  async markCloneGone(voice: string): Promise<void> {
    await this.change(async () => {
      const settings = await this.settings();
      for (const m of settings.myVoices ?? []) if (m.voice === voice && m.clone) m.clone.gone = true;
      await writeJson(this.settingsFile, settings);
    });
  }

  /** A clone has spoken: its provider keeps it now, so it no longer expires. Any other voice is left as it is. */
  async spoke(voice: string): Promise<void> {
    if (!(await this.myVoices()).some((m) => m.voice === voice && m.clone?.expires)) return;
    await this.change(async () => {
      const settings = await this.settings();
      for (const m of settings.myVoices ?? []) if (m.voice === voice && m.clone) delete m.clone.expires;
      await writeJson(this.settingsFile, settings);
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

  /**
   * The person's MCP servers (ADR 0032, 0033), without their values: each recommended server installed, whether it was
   * saved yet or not, then those they added.
   */
  async mcpServers(): Promise<McpServerView[]> {
    const [settings, keys, npx, uvx] = await Promise.all([this.settings(), this.keys(), findRuntime('npx'), findRuntime('uvx')]);
    const found: Record<McpRuntime, boolean> = { npx: !!npx, uvx: !!uvx };
    const saved = settings.mcp ?? {};
    const stored = (id: string, field: string) => `mcp:${id}:${field}` in keys;
    const signed = (id: string, url: string) => hasSignIn(this.openSignIn(keys, id), url);
    const recommended = mcpPlugins().map((plugin): McpServerView => {
      const s = saved[plugin.id];
      const c = plugin.credential;
      const own = !!c && stored(plugin.id, credentialField(c));
      const keyed = !c || own || c.optional === true || (!!c && 'shares' in c && !!c.shares && c.shares in keys);
      const reached = plugin.stdio
        ? { transport: 'stdio' as const, url: '', headers: [], command: plugin.stdio.runtime, args: [plugin.stdio.package, ...(plugin.stdio.args ?? [])], env: c && 'env' in c ? [c.env] : [] }
        : { transport: 'http' as const, url: plugin.url!, headers: c && 'header' in c ? [c.header] : [] };
      return {
        id: plugin.id,
        name: plugin.name,
        enabled: s?.catalogue ? s.enabled : false,
        ...reached,
        ...(plugin.settings ? { settings: (s?.catalogue && s.settings) || {} } : {}),
        tools: (s?.catalogue && s.tools) || {},
        catalogue: true,
        needs: !keyed ? 'key' : plugin.oauth && !signed(plugin.id, plugin.url!) ? 'sign-in' : plugin.stdio && !found[plugin.stdio.runtime] ? plugin.stdio.runtime : null,
        signedIn: !!plugin.url && signed(plugin.id, plugin.url),
        keyStored: own,
        mark: pluginMark(plugin),
      };
    });
    const custom = Object.entries(saved).flatMap(([id, s]): McpServerView[] => {
      if (s.catalogue) return [];
      const needs = !fieldsOf(s).every((field) => stored(id, field)) ? 'key' : s.transport === 'stdio' && !found[s.command] ? s.command : null;
      const reached = s.transport === 'stdio' ? { transport: s.transport, url: '', headers: [], command: s.command, args: s.args, env: s.env } : { transport: s.transport, url: s.url, headers: s.headers };
      const signedIn = s.transport === 'http' && signed(id, s.url);
      return [{ id, name: s.name, enabled: s.enabled, ...reached, tools: s.tools ?? {}, catalogue: false, needs, signedIn, keyStored: false, mark: null }];
    });
    return [...recommended, ...custom];
  }

  /**
   * Adds an MCP server or changes one. Each header's or variable's value is sealed as a key is; one left empty keeps
   * the value stored for it, which a new one, or a server at a new address or started with new arguments, does not
   * have. A recommended server takes only its switch, its settings, its key and its tools' choices: the rest is its
   * plugin's.
   */
  async saveMcpServer(input: unknown): Promise<McpServerView[]> {
    if ((input as { catalogue?: unknown } | null)?.catalogue === true) return this.saveRecommendedMcp(input as Record<string, unknown>);
    return this.change(async () => {
      const settings = await this.settings();
      const saved = settings.mcp ?? {};
      const custom = Object.keys(saved).filter((id) => !saved[id]!.catalogue);
      const { id, values, ...server } = cleanMcpServer(input, custom, [...mcpOfferIds(), ...Object.keys(saved)]);
      const keys = await this.keys();
      const was = saved[id];
      const before = was && !was.catalogue ? was : undefined;
      const same = !!before && whereOf(before) === whereOf(server);
      for (const [field, value] of Object.entries(values)) {
        if (value) continue;
        if (!before || !fieldsOf(before).includes(field) || !(`mcp:${id}:${field}` in keys)) throw new Error(`Give ${field} a value.`);
        if (!same) throw new Error(server.transport === 'stdio' ? `Give ${field} its value again for the new arguments.` : `Give ${field} its value again for the new address.`);
      }
      if (Object.values(values).some(Boolean) && !safeStorage.isEncryptionAvailable()) throw new Error('This system has no keychain to keep a key in.');
      // A value no longer named goes, and a sign-in goes with the address it was made for.
      for (const key of Object.keys(keys)) {
        const field = key.slice(`mcp:${id}:`.length);
        if (key.startsWith(`mcp:${id}:`) && !fieldsOf(server).includes(field) && !(field === SIGN_IN && same)) delete keys[key];
      }
      for (const [field, value] of Object.entries(values)) if (value) keys[`mcp:${id}:${field}`] = safeStorage.encryptString(value).toString('base64');
      await writeJson(this.keysFile, keys);
      // Choices not given are kept; a server at a new address, or started otherwise, may offer other tools, so its choices start again.
      const tools = server.tools ?? (same ? before!.tools : undefined);
      settings.mcp = { ...saved, [id]: { ...server, ...(tools ? { tools } : {}) } };
      await writeJson(this.settingsFile, settings);
      return this.mcpServers();
    });
  }

  private async saveRecommendedMcp(given: Record<string, unknown>): Promise<McpServerView[]> {
    return this.change(async () => {
      const plugin = mcpPlugin(given.id);
      if (!plugin) throw new Error('That MCP server is not installed.');
      const settings = await this.settings();
      const saved = settings.mcp ?? {};
      const before = saved[plugin.id];
      if (before && !before.catalogue) throw new Error('That MCP server no longer exists.');
      const enabled = given.enabled !== false;
      const tools = cleanToolChoices(given.tools) ?? before?.tools;
      const chosen = given.settings && typeof given.settings === 'object' ? (given.settings as Record<string, unknown>) : before?.settings;
      const values = plugin.settings ? checkSettings(plugin, chosen ?? {}) : undefined;
      const keys = await this.keys();
      const c = plugin.credential;
      const field = c && credentialField(c);
      // A key pasted with its scheme is the key all the same.
      const key = typeof given.key === 'string' ? given.key.trim().replace(/^(Bearer|Key)\s+/i, '') : '';
      if (key) {
        if (!field) throw new Error(`${plugin.name} takes no key.`);
        if (/[\s\u0000-\u001f]/.test(key) || key.length > 4096) throw new Error(`Not a key for ${plugin.name}.`);
        if (!safeStorage.isEncryptionAvailable()) throw new Error('This system has no keychain to keep a key in.');
        keys[`mcp:${plugin.id}:${field}`] = safeStorage.encryptString(key).toString('base64');
        await writeJson(this.keysFile, keys);
      } else if (c && field && enabled && !c.optional && !(`mcp:${plugin.id}:${field}` in keys) && !('shares' in c && c.shares && c.shares in keys)) {
        throw new Error(`Give ${plugin.name} its key.`);
      }
      settings.mcp = { ...saved, [plugin.id]: { catalogue: true, enabled, ...(values ? { settings: values } : {}), ...(tools ? { tools } : {}) } };
      await writeJson(this.settingsFile, settings);
      return this.mcpServers();
    });
  }

  /**
   * Removes an MCP server, and its values with it. A recommended one installed is left as if never saved (its plugin
   * is uninstalled after: workspace.ts).
   */
  async removeMcpServer(id: unknown): Promise<McpServerView[]> {
    return this.change(async () => {
      const settings = await this.settings();
      if (typeof id !== 'string' || (!settings.mcp?.[id] && !mcpPlugin(id))) throw new Error('That MCP server no longer exists.');
      if (settings.mcp?.[id]) {
        delete settings.mcp[id];
        await writeJson(this.settingsFile, settings);
      }
      const keys = await this.keys();
      for (const key of Object.keys(keys)) if (key.startsWith(`mcp:${id}:`)) delete keys[key];
      await writeJson(this.keysFile, keys);
      return this.mcpServers();
    });
  }

  /**
   * MCP servers with their values opened, for connecting now: those turned on, or the one named. A recommended server
   * is connected only while its plugin is installed, and not before its key is given (unless it works without one, or
   * shares a key the person gave another of the Studio's services).
   */
  /** The token the person gave GitHub's recommended MCP server, opened for the Studio's own clone of a repository (ADR 0060). */
  async githubToken(): Promise<string | undefined> {
    const c = mcpPlugin('github')?.credential;
    const sealed = c && (await this.keys())[`mcp:github:${credentialField(c)}`];
    return sealed ? safeStorage.decryptString(Buffer.from(sealed, 'base64')) : undefined;
  }

  async mcpConnections(only?: string): Promise<McpConnection[]> {
    const [settings, keys] = await Promise.all([this.settings(), this.keys()]);
    const opened = (name: string) => {
      const sealed = keys[name];
      return sealed ? safeStorage.decryptString(Buffer.from(sealed, 'base64')) : undefined;
    };
    return Object.entries(settings.mcp ?? {})
      .filter(([id, s]) => (only === undefined ? s.enabled : id === only))
      .flatMap(([id, s]): McpConnection[] => {
        if (!s.catalogue) {
          const values = Object.fromEntries(fieldsOf(s).flatMap((field) => {
            const value = opened(`mcp:${id}:${field}`);
            return value ? [[field, value]] : [];
          }));
          const common = { id, name: s.name, tools: s.tools ?? {}, defaults: {}, costs: false, secrets: Object.values(values) };
          if (s.transport === 'stdio') return [{ ...common, transport: 'stdio', command: s.command, args: s.args, env: values }];
          return [{ ...common, custom: true, transport: 'http', url: s.url, headers: values, ...(hasSignIn(this.openSignIn(keys, id), s.url) ? { signIn: this.signInStore(id) } : {}) }];
        }
        const plugin = mcpPlugin(id);
        if (!plugin) return [];
        const c = plugin.credential;
        const key = c && (opened(`mcp:${id}:${credentialField(c)}`) ?? ('shares' in c && c.shares ? opened(c.shares) : undefined));
        if (c && !key && !c.optional) return [];
        // One signed in to in the browser waits for the person's sign-in, as one with a key waits for its key.
        if (plugin.oauth && !hasSignIn(this.openSignIn(keys, id), plugin.url!)) return [];
        const common = { id, name: plugin.name, tools: s.tools ?? {}, defaults: plugin.tools ?? {}, costs: plugin.costs === true, secrets: key ? [key] : [] };
        if (!plugin.stdio) {
          const headers: Record<string, string> = c && 'header' in c && key ? { [c.header]: c.scheme ? `${c.scheme} ${key}` : key } : {};
          return [{ ...common, transport: 'http', url: plugin.url!, headers, ...(plugin.oauth ? { signIn: this.signInStore(id) } : {}) }];
        }
        let values: Record<string, string>;
        try {
          values = checkSettings(plugin, s.settings ?? {});
        } catch {
          return [];
        }
        // A setting reaches the server as its variable, or in its arguments as {settings.<name>}.
        const env = Object.fromEntries(Object.entries(plugin.settings ?? {}).flatMap(([name, setting]) => (setting.env && values[name] ? [[setting.env, values[name]!]] : [])));
        const args = (plugin.stdio.args ?? []).map((arg) => arg.replace(/\{settings\.([A-Za-z0-9]+)\}/g, (_all, name: string) => values[name] ?? ''));
        return [{ ...common, transport: 'stdio', command: plugin.stdio.runtime, args: [plugin.stdio.package, ...args], env: { ...plugin.stdio.env, ...env, ...(c && 'env' in c && key ? { [c.env]: key } : {}) } }];
      });
  }

  /** A server's sign-in as keys.json holds it, opened; one that cannot be read counts as none. */
  private openSignIn(keys: Record<string, string>, id: string): McpSignIn | undefined {
    const sealed = keys[`mcp:${id}:${SIGN_IN}`];
    if (!sealed) return undefined;
    try {
      return JSON.parse(safeStorage.decryptString(Buffer.from(sealed, 'base64'))) as McpSignIn;
    } catch {
      return undefined;
    }
  }

  /** Stable identity across windows for refresh coordination. These handles never cache credentials. */
  private readonly signIns = new Map<string, SignInStore>();

  signInStore(id: string): SignInStore {
    const existing = this.signIns.get(id);
    if (existing) return existing;
    const store: SignInStore = {
      read: async () => this.openSignIn(await this.keys(), id),
      write: (signIn, expected) =>
        this.change(async () => {
          const keys = await this.keys();
          if (expected) {
            const current = this.openSignIn(keys, id);
            if (current?.url !== expected.url || current.tokens?.access_token !== expected.tokens?.access_token || current.tokens?.refresh_token !== expected.tokens?.refresh_token) return;
          }
          if (signIn) {
            if (!safeStorage.isEncryptionAvailable()) throw new Error('This system has no keychain to keep a key in.');
            keys[`mcp:${id}:${SIGN_IN}`] = safeStorage.encryptString(JSON.stringify(signIn)).toString('base64');
          } else delete keys[`mcp:${id}:${SIGN_IN}`];
          await writeJson(this.keysFile, keys);
        }),
    };
    this.signIns.set(id, store);
    return store;
  }

  /** A voice provider with its key opened, for one call; the form's own, not saved, when given (a sample before saving). */
  async voiceSetup(kind: unknown, draft?: unknown): Promise<VoiceSetup> {
    const voice = draft !== undefined ? cleanVoice(draft) : undefined;
    if (voice?.key) return { kind: voice.kind, ...voice.settings, key: voice.key };
    const plugin = requireVoice(voice?.kind ?? kind);
    const saved = (await this.settings()).voices?.[plugin.id];
    const sealed = (await this.keys())[`voice:${plugin.id}`];
    if (!saved || !sealed) throw new Error(`${plugin.name} is not set up: add its key in Settings, under Voice.`);
    return { kind: plugin.id, ...(voice?.settings ?? storedVoice(plugin.id, saved).settings), key: safeStorage.decryptString(Buffer.from(sealed, 'base64')) };
  }

  /** The active provider with its key opened, for one call. */
  async active(): Promise<Provider> {
    const settings = await this.settings();
    const provider = settings.providers.find((p) => p.id === settings.active);
    if (!provider) throw new Error('No model is set up: add a provider in Settings.');
    if (needsModel(provider)) throw new Error(`${provider.name} needs a model that reads images and calls tools: choose one in Settings, under Assistants.`);
    return this.opened(provider, undefined);
  }

  /**
   * A provider as the form describes it, not saved, with a key for one call: the one typed, else
   * the one stored for it, else none for a server on this machine. For a connection test.
   */
  async draft(input: ProviderInput): Promise<Provider> {
    await catalogue();
    const saved = (await this.settings()).providers.find((p) => p.id === input.id);
    const provider = cleanProvider(input, saved);
    const typed = typeof input.key === 'string' && input.key.trim() ? input.key.trim() : undefined;
    if (!typed && !isLocal(provider.baseUrl) && !(await this.keys())[provider.id]) throw new Error(`Type ${provider.name}'s key to test it.`);
    // A stored key goes only where it was saved for: at a new address, it is typed again.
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

/** The language the person uses the Studio in, as a tag: what an agent replies to them in. */
export async function studioLanguage(): Promise<'en' | 'zh-CN'> {
  // Preferences that cannot be read, or no locale (outside Electron), leave the agent in English.
  try {
    const { language } = await providers().preferences();
    return (language === 'system' ? app.getLocale() : language).toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  } catch {
    return 'en';
  }
}

/** Native dialogs use the same preference as every renderer window. */
export async function studioTranslator(): Promise<(text: string, values?: MessageValues) => string> {
  const { language } = await providers().preferences();
  const chinese = (language === 'system' ? app.getLocale() : language).toLowerCase().startsWith('zh');
  return (text, values) => translate(text, chinese, values);
}

/** A kept model as settings.json holds it, read back: one with no id or name is dropped. */
function listedModel(value: unknown): AgentModel[] {
  const m = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  if (typeof m.id !== 'string' || typeof m.name !== 'string') return [];
  const efforts = Array.isArray(m.efforts) ? m.efforts.filter((e): e is string => typeof e === 'string') : [];
  return [{ id: m.id, name: m.name, efforts, ...(typeof m.effort === 'string' ? { effort: m.effort } : {}), ...(m.default === true ? { default: true } : {}) }];
}
