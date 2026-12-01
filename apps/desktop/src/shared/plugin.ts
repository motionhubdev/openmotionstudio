// The Studio's plugins (ADR 0028, docs/tech/plugins.md): what a plugin's oms.json says, what a voice plugin's code
// answers, and the messages between a plugin's page and its host. Manifest version 0 is not a contract: every plugin is
// in this repository and changes with it. Shared by the main process, oms, the plugin page and the renderer.

/** The only manifest version there is. */
export const MANIFEST_VERSION = 0;

import type { Protocol } from './api';

/** The kinds built so far: a kind exists only with the plugins it already has (ADR 0028). */
export type PluginKind = 'voice' | 'model' | 'protocol' | 'skill';

/** What a voice plugin's code can do: every one speaks and lists voices; some transcribe a recording. */
export type VoiceCapability = 'speak' | 'voices' | 'transcribe';

/** One setting a person gives a plugin beside its key: a choice among values, or text matching a pattern. */
export interface PluginSetting {
  label: string;
  /** The values it may take, each with what the form shows. */
  enum?: { value: string; label: string }[];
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
  /** The environment variable oms reads the key from (a voice's: oms runs no model). */
  env?: string;
}

/** What a plugin whose code runs in a page says, which its host needs: its code, its hosts, how its key is sent. */
export interface CodeManifest {
  kind: 'voice' | 'protocol';
  id: string;
  name: string;
  main: string;
  /** The hosts it may reach and its key is sent to; a protocol names none, and reaches its provider's alone. */
  hosts: string[];
  credential: PluginCredential;
}

export interface VoiceManifest extends CodeManifest {
  manifest: typeof MANIFEST_VERSION;
  kind: 'voice';
  id: string;
  version: string;
  /** A product name: never translated. */
  name: string;
  note: string;
  /** Where it sits among its kind's plugins in a list. */
  order: number;
  /** Its code, a path inside its folder. */
  main: string;
  credential: PluginCredential & { env: string };
  settings: Record<string, PluginSetting>;
  capabilities: VoiceCapability[];
  /** How a person gets its key: steps, and a link to the page where they do. */
  guide: { steps: string[]; link: string; linkLabel: string };
  /** The Chinese of every English string above a person reads, keyed by the English. */
  translations: { zh: Record<string, string> };
}

/**
 * A model preset (docs/tech/plugins.md, slice 2): where a service is reached and over which protocol, as data. It is
 * copied into settings.json when the person adds a provider from it, and is theirs from then on.
 */
export interface ModelManifest {
  manifest: typeof MANIFEST_VERSION;
  kind: 'model';
  id: string;
  version: string;
  /** The service's name, given to the provider made from it: never translated. */
  name: string;
  /** What the preset's button says beneath its name. */
  note: string;
  order: number;
  protocol: Protocol;
  baseUrl: string;
  /** The model it starts with; empty where the service renames its models often, for the person to name. */
  model: string;
  /** Whether its models read pictures. */
  images: boolean;
  translations: { zh: Record<string, string> };
}

/**
 * A model protocol (docs/tech/plugins.md, slice 3): the code that speaks Anthropic's Messages or OpenAI's Chat
 * Completions to a provider. It reaches only the address of the provider it is called for, its key added by the host.
 */
export interface ProtocolManifest extends CodeManifest {
  manifest: typeof MANIFEST_VERSION;
  kind: 'protocol';
  version: string;
  note: string;
  order: number;
  hosts: [];
  translations: { zh: Record<string, string> };
}

/** One call to a model through a protocol plugin: the conversation in the Messages shape, whatever it speaks. */
export interface ProtocolRequest {
  baseUrl: string;
  model: string;
  /** Whether the model reads pictures. */
  images: boolean;
  system: string;
  /** Anthropic's tool definitions: name, description, input_schema. */
  tools: { name: string; description?: string; input_schema: unknown }[];
  /** The conversation, as Anthropic's MessageParam. */
  messages: unknown[];
}

/** What a call to a page is given beside its arguments: a way to send text as it comes, and its cancelling. */
export interface CallContext {
  emit(event: unknown): void;
  signal: AbortSignal;
}

/**
 * A skill (docs/tech/plugins.md, slice 4): Markdown an agent is given, under ADR 0026's split between what may change
 * a film's look and what holds in every film. Data: read by the main process when the plugins are read.
 */
export interface SkillManifest {
  manifest: typeof MANIFEST_VERSION;
  kind: 'skill';
  id: string;
  version: string;
  name: string;
  /** Its text, a Markdown file inside its folder. */
  file: string;
}

/** Every plugin the registry reads. */
export type AnyManifest = VoiceManifest | ModelManifest | ProtocolManifest | SkillManifest;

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

export interface VoicePlugin {
  speak(setup: PluginSetup, voice: string, text: string, speed: number, io: PluginIo): Promise<PluginSpeech>;
  voices(setup: PluginSetup, io: PluginIo): Promise<{ id: string; name: string; language?: string }[]>;
  transcribe?(setup: PluginSetup, flac: Uint8Array, language: string, io: PluginIo): Promise<Word[]>;
}

// The bridge: one port between a plugin's page and its host. Every message is JSON, bytes packed as base64, so the
// same messages cross Electron's MessagePort and oms's DevTools binding.

export type HostMessage =
  | { t: 'call'; id: number; method: string; args: unknown[] }
  | { t: 'cancel'; id: number }
  | { t: 'socket'; sid: number; event: 'open' }
  | { t: 'socket'; sid: number; event: 'message'; data: unknown }
  | { t: 'socket'; sid: number; event: 'error' }
  | { t: 'socket'; sid: number; event: 'close'; code: number; reason: string };

export type PageMessage =
  | { t: 'ready' }
  | { t: 'event'; id: number; event: unknown }
  | { t: 'result'; id: number; value: unknown }
  /** A failure; `status`, where the provider answered with one (401, 429). */
  | { t: 'error'; id: number; message: string; status?: number }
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
