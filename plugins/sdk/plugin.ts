// The Studio's plugins (ADR 0028, docs/tech/plugins.md): what a plugin's oms.json says, what a voice plugin's code
// answers, and the messages between a plugin's page and its host. Manifest version 0 is not a contract: every plugin is
// in this repository and changes with it. The plugins' SDK: shared by the plugins, the main process, oms, the plugin
// page and the renderer, and depending on none of them.

/**
 * A plugin's mark: an SVG in its folder, drawn white on `background` wherever the plugin is shown (Settings' lists, the
 * model menu). An SVG with a script, an event handler, an outside link or an entity is refused (registry.ts).
 */
export interface PluginIcon {
  file: string;
  /** Its brand colour, as #RRGGBB. */
  background: string;
}

/** The only manifest version there is. */
export const MANIFEST_VERSION = 0;

/**
 * What a voice plugin's code can do: every one speaks and lists voices; some transcribe a recording; some write a pause
 * into a line in their own markup (`speakParts`). A line with pauses spoken through any other is spoken a stretch at a
 * time and joined with silence by the host. Some clone a voice from a sample the person gives, and forget it again.
 */
export type VoiceCapability = 'speak' | 'voices' | 'transcribe' | 'pause' | 'clone';

/** One setting a person gives a plugin beside its key: a choice among values, or text matching a pattern. */
export interface PluginSetting {
  label: string;
  /**
   * The values it may take, each with what the form shows and, where the key is made on a page of its own for that
   * value (a site per region), that page: the guide's link while it is chosen.
   */
  enum?: { value: string; label: string; link?: string }[];
  /** What text it must match, whole (a RegExp source). */
  pattern?: string;
  optional?: boolean;
  /** Its value when the person gives none. */
  default?: string;
  /** What the empty field shows, as an example. */
  placeholder?: string;
  /** What the person is told when a setting that is not optional is missing. */
  missing?: string;
  /** The environment variable oms reads it from. */
  env?: string;
}

/** How a plugin's key reaches its hosts: the header its host sets, with `Bearer ` before it or not. */
export interface PluginCredential {
  header: string;
  scheme?: 'Bearer';
  /** The environment variable oms reads the key from. */
  env: string;
}

export interface VoiceManifest {
  manifest: typeof MANIFEST_VERSION;
  kind: 'voice';
  id: string;
  version: string;
  /** A product name: never translated. */
  name: string;
  icon?: PluginIcon;
  note: string;
  /** Where it sits among its kind's plugins in a list. */
  order: number;
  /** Its code, a path inside its folder. */
  main: string;
  /** The hosts it may reach, and the only ones its key is sent to: names, or `*.` and a name. */
  hosts: string[];
  credential: PluginCredential;
  settings: Record<string, PluginSetting>;
  capabilities: VoiceCapability[];
  /** For a plugin that clones: what a clone costs and what the person's plan needs, said before they clone. */
  cloning?: string;
  /** How a person gets its key: steps, and a link to the page where they do. */
  guide: { steps: string[]; link: string; linkLabel: string };
  /** The Chinese of every English string above a person reads, keyed by the English. */
  translations: { zh: Record<string, string> };
}

/**
 * A skill (docs/tech/plugins.md, slice 4): Markdown an agent is given, under ADR 0026's split between what may change
 * a film's look and what holds in every film. Data: read by the main process when the plugins are read.
 */
export interface SkillManifest {
  manifest: typeof MANIFEST_VERSION;
  kind: 'skill';
  activation?: 'always' | 'command';
  description?: string;
  nameZh?: string;
  descriptionZh?: string;
  keywords?: string[];
  id: string;
  version: string;
  name: string;
  icon?: PluginIcon;
  /** What it teaches, in a line Settings shows beside it; its Chinese in `translations.zh`. */
  note?: string;
  translations?: { zh: Record<string, string> };
  /** Its text, a Markdown file inside its folder. */
  file: string;
}

/** The protocols a coding agent is driven through: the Studio's own code, not plugins (ADR 0030). */
export type AgentProtocol = 'claude-stream' | 'codex-app-server' | 'acp';

/**
 * Where an agent's installer puts it: a program, or a Node script and the node beside it (an npm install). `~/` starts
 * at the home folder and `%NAME%` is an environment variable; a place naming one that is not set is passed over.
 */
export type AgentPlace = string | { node: string; script: string };

/** A model an agent takes, named in its plugin where its protocol does not list them (Claude Code's aliases). */
export interface AgentManifestModel {
  id: string;
  name: string;
  efforts: string[];
}

/**
 * A coding agent the person installed and signed in to themselves (ADR 0008, ADR 0030), as data: where its vendor's
 * installer puts it, the version the Studio was tested with, and the protocol it is driven through.
 */
export interface AgentManifest {
  manifest: typeof MANIFEST_VERSION;
  kind: 'agent';
  id: string;
  version: string;
  /** A product name: never translated. */
  name: string;
  icon?: PluginIcon;
  note: string;
  order: number;
  protocol: AgentProtocol;
  /** Where it is looked for, on each platform, in order; never along PATH or in a project. */
  places: Record<'win32' | 'darwin' | 'linux', AgentPlace[]>;
  /** What starts it speaking an ACP server (`acp`, `--acp`); Claude Code's and Codex's modules give their own. */
  args: string[];
  /** The oldest version the Studio was tested with, as `<program> --version` says it. */
  minVersion: string;
  /** The vendor's own page for installing or updating it. */
  install: string;
  /** The command the person runs in a terminal to sign in. */
  signIn: string;
  /**
   * ACP: the agent does not read the project's AGENTS.md itself, so the Studio gives it after the skill when its session
   * opens. Codex, Kimi Code and Antigravity CLI read it; the Studio gives it to Claude Code and the built-in agent.
   */
  agentsMd?: 'studio';
  /**
   * How long the agent waits for one MCP tool call before it gives up, in seconds, when it has such a limit the Studio
   * cannot raise (Kimi Code's 60): a call still running near it is answered as a job, and the Studio's `wait` tool gives
   * its result (ADR 0032).
   */
  mcpTimeout?: number;
  /**
   * ACP: files in which the agent's own settings trust folders to be written without asking (Gemini's
   * `trustedFolders.json`, a map of folders, or a settings file's `trustedWorkspaces`): a project inside one is said.
   */
  trust?: string[];
  models?: AgentManifestModel[];
  translations: { zh: Record<string, string> };
}

/** Every plugin the registry reads. */
/** What a recommended MCP server is for, as Settings groups them. */
export type McpCategory = 'media' | '3d' | 'research' | 'data';

/** A local MCP server's program (ADR 0033): its vendor's package at a pinned version, started through npx or uvx. */
export interface McpStdio {
  runtime: 'npx' | 'uvx';
  /** `name@1.2.3`, as npx and uvx take it. */
  package: string;
  /** What follows the package; `{settings.<name>}` is a setting's value. */
  args?: string[];
  /** Variables it is always started with, beside its settings' and its key's. */
  env?: Record<string, string>;
}

/**
 * How the person's key reaches a recommended server: a remote one's header, with `Bearer ` or `Key ` before it or
 * nothing, or a local one's variable. Optional when the server also works without one (at a free rate). A local one may
 * share a key the person gave another of the Studio's services (`voice:minimax`), used while it has none of its own.
 */
export type McpCredential = { header: string; scheme?: 'Bearer' | 'Key'; optional?: boolean } | { env: string; optional?: boolean; shares?: string };

/**
 * An MCP server the Studio recommends (docs/tech/mcp-servers.md, ADR 0032, 0033), as data: where its vendor runs it,
 * or the vendor's package the Studio starts, and how its key is given. Installing it puts it among the person's
 * servers; the Studio is its one client.
 */
export interface McpManifest {
  manifest: typeof MANIFEST_VERSION;
  kind: 'mcp';
  id: string;
  version: string;
  /** A product name: never translated. */
  name: string;
  icon?: PluginIcon;
  note: string;
  order: number;
  category: McpCategory;
  /** A remote server, over Streamable HTTP: an https address its vendor runs. Exactly one of `url` and `stdio`. */
  url?: string;
  /** A local server, a program the Studio starts. */
  stdio?: McpStdio;
  /** None for a server that takes no key. */
  credential?: McpCredential;
  /** A remote server the person signs in to in the browser instead of giving a key (ADR 0034). */
  oauth?: true;
  /** What the person gives it beside its key (a region, an app id): each reaches it as its `env`, or in `stdio.args`. */
  settings?: Record<string, PluginSetting>;
  /** A tool's choice where the person set none, when its annotations are not enough: MiniMax's speech, off. */
  tools?: Record<string, 'allow' | 'ask' | 'off'>;
  /** Its tools that change something spend the person's credit with the vendor: each asks first, and the card says so. */
  costs?: boolean;
  /** How a person gets its key or signs in: steps, and a link to the page where they do. */
  guide: { steps: string[]; link: string; linkLabel: string };
  translations: { zh: Record<string, string> };
}

export type AnyManifest = VoiceManifest | SkillManifest | AgentManifest | McpManifest;

/** A plugin's string as the person reads it: its Chinese when the interface is Chinese and the plugin has one. */
export const pluginText = (plugin: { translations: { zh: Record<string, string> } }, text: string, chinese: boolean): string =>
  (chinese && plugin.translations.zh[text]) || text;

// What a voice plugin's code is given and answers.

export interface Word {
  text: string;
  start: number;
  end: number;
}

export interface PluginSpeech {
  audio: Uint8Array;
  words: Word[];
  /** Words the provider says it read otherwise than written, where it says what it read. */
  misread?: { written: string; said: string }[];
}

/** As much of a WebSocket as a plugin uses. In a page, it is the host's socket, relayed. */
export interface SocketLike {
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  send(data: string): void;
  close(): void;
}

/** What a plugin reaches the network through: in a page the host's `fetch` and sockets, in a test its fakes. */
export interface PluginIo {
  fetch: typeof fetch;
  socket(url: string): SocketLike;
}

/** A voice plugin's settings as the person saved them; never its key. */
export type PluginSetup = Record<string, string | undefined>;

/**
 * A stretch of a line's speech (the runtime's `SpeechPart`): words as they are said, or a pause in seconds between two
 * stretches. A line's parts start and end with words, and no two pauses are next to each other.
 */
export type SpeechPart = { text: string } | { pause: number };

export interface VoicePlugin {
  speak(setup: PluginSetup, voice: string, text: string, speed: number, io: PluginIo): Promise<PluginSpeech>;
  /** A line with pauses, each written in the provider's own markup: for a plugin with the capability `pause`. */
  speakParts?(setup: PluginSetup, voice: string, parts: SpeechPart[], speed: number, io: PluginIo): Promise<PluginSpeech>;
  voices(setup: PluginSetup, io: PluginIo): Promise<{ id: string; name: string; language?: string }[]>;
  transcribe?(setup: PluginSetup, flac: Uint8Array, language: string, io: PluginIo): Promise<Word[]>;
  /** A voice made from the person's sample at their provider: for a plugin with the capability `clone`. */
  clone?(setup: PluginSetup, input: CloneRequest, io: PluginIo): Promise<CloneAnswer>;
  /** A clone deleted at the provider; one the provider no longer holds is no error. */
  forget?(setup: PluginSetup, voiceId: string, io: PluginIo): Promise<void>;
}

/** What a clone is made from: the sample (MP3 at 192 kbit/s, mono, 10 s to 5 min), what to call it, and the voice id the Studio chose. */
export interface CloneRequest {
  sample: Uint8Array;
  /** The name the provider lists it by. */
  name: string;
  /** `oms` and 8 lower-case letters and digits: the id, where the provider takes one from the caller. */
  voiceId: string;
  /** A language code, as zh or en. */
  language: string;
  /** Whether the provider reduces the sample's noise first. */
  denoise: boolean;
}

/** A clone made: its id as a film writes it after the provider's, and when the provider drops it unless it speaks. */
export interface CloneAnswer {
  voiceId: string;
  /** ISO time. */
  expires?: string;
}

// The bridge: one port between a plugin's page and its host. Every message is JSON, bytes packed as base64, so the
// same messages cross Electron's MessagePort and oms's DevTools binding.

export type HostMessage =
  | { t: 'call'; id: number; method: string; args: unknown[] }
  | { t: 'socket'; sid: number; event: 'open' }
  | { t: 'socket'; sid: number; event: 'message'; data: unknown }
  | { t: 'socket'; sid: number; event: 'error' }
  | { t: 'socket'; sid: number; event: 'close'; code: number; reason: string };

export type PageMessage =
  | { t: 'ready' }
  | { t: 'result'; id: number; value: unknown }
  | { t: 'error'; id: number; message: string }
  | { t: 'socket-open'; sid: number; url: string }
  | { t: 'socket-send'; sid: number; data: string }
  | { t: 'socket-close'; sid: number };

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += BASE64[(n >> 18) & 63]! + BASE64[(n >> 12) & 63]! + (i + 1 < bytes.length ? BASE64[(n >> 6) & 63]! : '=') + (i + 2 < bytes.length ? BASE64[n & 63]! : '=');
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[\s=]/g, '');
  if (/[^A-Za-z0-9+/]/.test(clean)) throw new Error('Not base64.');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const c of clean) {
    value = (value << 6) | BASE64.indexOf(c);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (value >> bits) & 255;
    }
  }
  return out;
}

/** A value with its bytes as `{ $bytes: base64 }`, for a message. */
export function pack(value: unknown): unknown {
  if (value instanceof Uint8Array) return { $bytes: toBase64(value) };
  if (value instanceof ArrayBuffer) return { $bytes: toBase64(new Uint8Array(value)) };
  if (Array.isArray(value)) return value.map(pack);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, pack(v)]));
  return value;
}

/** A message's value with its bytes back as Uint8Array. */
export function unpack(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(unpack);
  if (value && typeof value === 'object') {
    const bytes = (value as { $bytes?: unknown }).$bytes;
    if (typeof bytes === 'string' && Object.keys(value).length === 1) return fromBase64(bytes);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unpack(v)]));
  }
  return value;
}
