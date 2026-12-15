// The voices a film's lines are spoken in (ADR 0011, 0012), each a voice plugin (ADR 0028, plugins/voice/): its code
// runs in the plugin host the process set up (the Studio's sandboxed pages, or oms's headless Chrome), never here.
// This is the call into it: the person's settings and key in, the plugin's answer checked and read into one shape out:
// an MP3 and its words, each with when it is said.

import type { VoiceChoice } from '../shared/api';
import type { CloneAnswer, CloneRequest, SpeechPart, Word } from '../../../../plugins/sdk/plugin';
import type { PluginHost } from './plugins/bridge';
import { checkSettings } from './plugins/manifest';
import { requireVoice, transcribers, voicePlugins } from './plugins/registry';

export type { CloneAnswer, CloneRequest, SpeechPart, Word };

/** A line spoken: its MP3, and its words in seconds into it. */
export interface Speech {
  audio: Buffer;
  words: Word[];
  /** Words the provider says it read otherwise than written, where it says what it read. */
  misread?: { written: string; said: string }[];
}

/** A provider as the person set it up: its plugin's id, its settings, and its key opened for the call. */
export interface VoiceSetup {
  kind: string;
  key: string;
  model?: string;
  [setting: string]: string | undefined;
}

/** How long a line, a list of voices, a recording's transcription, a clone and forgetting one may take. */
const LINE_MS = 120_000;
const LIST_MS = 60_000;
const TRANSCRIBE_MS = 10 * 60_000;
const CLONE_MS = 5 * 60_000;
const FORGET_MS = 60_000;
/** The largest clip a plugin may answer with. */
const MAX_AUDIO = 50 * 1024 * 1024;

let host: PluginHost | null = null;

/** The host this process runs plugins in: the Studio's or oms's, set at start. */
export function usePluginHost(next: PluginHost): void {
  host = next;
}

function current(): PluginHost {
  if (!host) throw new Error('No plugin host is running: the voices start with the Studio.');
  return host;
}

/** The plugin, its settings as it takes them (never the key), and the key. */
function split(setup: VoiceSetup) {
  const plugin = requireVoice(setup.kind);
  const { kind: _kind, key, ...given } = setup;
  return { plugin, settings: checkSettings(plugin, given), key };
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

function words(value: unknown, who: string): Word[] {
  if (!Array.isArray(value)) throw new Error(`${who} answered without its words.`);
  return value.map((w) => {
    const word = w as Partial<Word>;
    if (typeof word?.text !== 'string' || !finite(word.start) || !finite(word.end)) throw new Error(`${who} answered with a word that has no time.`);
    return { text: word.text, start: word.start, end: word.end };
  });
}

/** Speaks `text` in `voice` (the provider's own name for it) at `speed` (1 is its own pace) through the provider set up. */
export async function speak(setup: VoiceSetup, voice: string, text: string, speed = 1, via: PluginHost = current()): Promise<Speech> {
  if (!text.trim()) throw new Error('A line with no words has nothing to say.');
  const { plugin, settings, key } = split(setup);
  return heard(plugin.name, await via.call(plugin, 'speak', [settings, voice, text, speed], key, LINE_MS));
}

/** Whether the provider set up writes a line's pauses in its own markup; a line with pauses through any other is joined. */
export const writesPauses = (kind: string): boolean => requireVoice(kind).capabilities.includes('pause');

/** Speaks a line with pauses, each in the provider's own markup: for a provider that `writesPauses`. */
export async function speakParts(setup: VoiceSetup, voice: string, parts: SpeechPart[], speed = 1, via: PluginHost = current()): Promise<Speech> {
  const { plugin, settings, key } = split(setup);
  if (!plugin.capabilities.includes('pause')) throw new Error(`${plugin.name} writes no pauses: speak the line a stretch at a time.`);
  return heard(plugin.name, await via.call(plugin, 'speakParts', [settings, voice, parts, speed], key, LINE_MS));
}

/** A plugin's speech checked and read into one shape. */
function heard(who: string, answer: unknown): Speech {
  const value = answer as Record<string, unknown> | null;
  const audio = value?.audio;
  if (!(audio instanceof Uint8Array) || !audio.length || audio.length > MAX_AUDIO) throw new Error(`${who} answered with no speech it could keep.`);
  const misread = Array.isArray(value?.misread)
    ? value.misread.filter((m): m is { written: string; said: string } => typeof m?.written === 'string' && typeof m?.said === 'string').map(({ written, said }) => ({ written, said }))
    : undefined;
  return { audio: Buffer.from(audio), words: words(value?.words, who), ...(misread ? { misread } : {}) };
}

/** The voices a provider offers the person, for Models' picker. */
export async function voicesOf(setup: VoiceSetup, via: PluginHost = current()): Promise<VoiceChoice[]> {
  const { plugin, settings, key } = split(setup);
  const list = await via.call(plugin, 'voices', [settings], key, LIST_MS);
  if (!Array.isArray(list)) throw new Error(`${plugin.name} answered without its voices.`);
  return list.flatMap((v) => {
    const choice = v as Partial<VoiceChoice>;
    if (typeof choice?.id !== 'string' || !choice.id) return [];
    return [{ id: choice.id, name: typeof choice.name === 'string' ? choice.name : choice.id, ...(typeof choice.language === 'string' ? { language: choice.language } : {}) }];
  });
}

/** A stretch of a recording, as FLAC at 16 kHz mono, transcribed with each word's time (seconds into the stretch). */
export async function transcribe(setup: VoiceSetup, flac: Buffer, language: string, via: PluginHost = current()): Promise<Word[]> {
  const { plugin, settings, key } = split(setup);
  if (!plugin.capabilities.includes('transcribe')) throw new Error(`${plugin.name} does not transcribe a recording here: use ${transcribers().map((p) => p.name).join(', ')}.`);
  return words(await via.call(plugin, 'transcribe', [settings, new Uint8Array(flac), language], key, TRANSCRIBE_MS), plugin.name);
}

/** A voice id the Studio makes for a clone: `oms` and 8 random lower-case letters and digits. */
export function cloneId(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return `oms${[...random(8)].map((b) => letters[b % letters.length]).join('')}`;
}

/**
 * A voice cloned from `request.sample` at the provider set up, through its plugin: its id (at most 200 printable
 * characters, no blanks) and its expiry (an ISO time) checked as its speech is.
 */
export async function cloneVoice(setup: VoiceSetup, request: CloneRequest, via: PluginHost = current()): Promise<CloneAnswer> {
  const { plugin, settings, key } = split(setup);
  if (!plugin.capabilities.includes('clone')) throw new Error(`${plugin.name} does not clone a voice here: use ${voicePlugins().filter((p) => p.capabilities.includes('clone')).map((p) => p.name).join(', ')}.`);
  const answer = (await via.call(plugin, 'clone', [settings, request], key, CLONE_MS)) as Partial<CloneAnswer> | null;
  if (typeof answer?.voiceId !== 'string' || !/^[^\s\x00-\x1f]{1,200}$/.test(answer.voiceId)) throw new Error(`${plugin.name} answered without the clone's voice id.`);
  if (answer.expires !== undefined && (typeof answer.expires !== 'string' || Number.isNaN(Date.parse(answer.expires)))) throw new Error(`${plugin.name} answered with an expiry that is not a time.`);
  return { voiceId: answer.voiceId, ...(answer.expires ? { expires: new Date(answer.expires).toISOString() } : {}) };
}

/** A clone deleted at the provider set up. */
export async function forgetClone(setup: VoiceSetup, voiceId: string, via: PluginHost = current()): Promise<void> {
  const { plugin, settings, key } = split(setup);
  if (!plugin.capabilities.includes('clone')) throw new Error(`${plugin.name} does not clone a voice here.`);
  await via.call(plugin, 'forget', [settings, voiceId], key, FORGET_MS);
}
