// MiniMax (ADR 0012): `t2a_v2` with word subtitles, whose audio and subtitles come back as links to fetch; its system
// voices and the account's clones; `speech_to_text` for a person's own recording; and a clone made from the person's
// sample (`files/upload`, `voice_clone`) or deleted (`delete_voice`). The key is never here: the host adds it as a Bearer token
// to MiniMax's own hosts, and fetches the links it answered with, keyless (docs/tech/plugins.md).

import type { CloneAnswer, CloneRequest, PluginIo, PluginSetup, PluginSpeech, SpeechPart, VoicePlugin, Word } from '../../sdk/plugin';
import { answer, groupWords, marked, round, secondsText } from '../../sdk/words';

/** A pause as MiniMax writes it in a line: `<#0.45#>`, 0.01 to 99.99 seconds. */
export const miniMaxText = (parts: SpeechPart[]): string => marked(parts, (s) => `<#${secondsText(Math.min(99.99, Math.max(0.01, s)))}#>`);
const PAUSE = /^\s*<#[\d.]+#>\s*$/;

const base = (setup: PluginSetup) => (setup.region === 'china' ? 'https://api.minimaxi.com' : 'https://api.minimax.io');
/** The account's group id on a call that names it, as speech does. */
const grouped = (setup: PluginSetup) => (setup.groupId ? `?GroupId=${encodeURIComponent(setup.groupId)}` : '');

interface MiniMaxEntry {
  word: string;
  time_begin: number;
  time_end: number;
  word_begin?: number;
  word_end?: number;
  pronounce_word?: string;
}

/**
 * MiniMax's subtitle entries (a syllable, a character, or the blank between two words, in milliseconds), each piece of
 * the written text once: MiniMax gives a written word again for each piece it says it as ("29.5" for each of
 * "twenty", "nine", "point", "five"), and those are one piece, from the first's start to the last's end.
 */
function miniMaxPieces(subtitles: unknown): { text: string; start: number; end: number; said: string }[] {
  const entries = (Array.isArray(subtitles) ? subtitles : [subtitles]).flatMap((s) => (s as { timestamped_words?: MiniMaxEntry[] } | null)?.timestamped_words ?? []);
  const pieces: { text: string; start: number; end: number; said: string; span?: string }[] = [];
  for (const e of entries) {
    // A pause it was asked for is no word.
    if (PAUSE.test(e.word)) continue;
    const span = e.word_begin !== undefined && e.word_end !== undefined ? `${e.word_begin}:${e.word_end}` : undefined;
    const last = pieces[pieces.length - 1];
    if (span && last?.span === span) {
      last.end = e.time_end / 1000;
      last.said += e.pronounce_word ?? '';
    } else pieces.push({ text: e.word, start: e.time_begin / 1000, end: e.time_end / 1000, said: e.pronounce_word ?? e.word, span });
  }
  return pieces;
}

export function miniMaxWords(subtitles: unknown): Word[] {
  return groupWords(miniMaxPieces(subtitles));
}

/** Words MiniMax read as other words ("Sun." as "Sunday"); figures and symbols, which are always read out in words, are not. */
export function miniMaxMisread(subtitles: unknown): { written: string; said: string }[] {
  const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}]/gu, '');
  return miniMaxPieces(subtitles)
    .filter((p) => p.text.trim() && !/[\p{N}%$€£¥&@#+=/]/u.test(p.text) && letters(p.text) && letters(p.said) && letters(p.text) !== letters(p.said))
    .map((p) => ({ written: p.text.trim(), said: p.said.trim() }));
}

export function speakParts(setup: PluginSetup, voice: string, parts: SpeechPart[], speed: number, io: PluginIo): Promise<PluginSpeech> {
  return speak(setup, voice, miniMaxText(parts), speed, io);
}

export async function speak(setup: PluginSetup, voice: string, text: string, speed: number, io: PluginIo): Promise<PluginSpeech> {
  const group = setup.groupId ? `?GroupId=${encodeURIComponent(setup.groupId)}` : '';
  const response = await io.fetch(`${base(setup)}/v1/t2a_v2${group}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: setup.model || 'speech-2.8-hd',
      text,
      stream: false,
      output_format: 'url',
      subtitle_enable: true,
      subtitle_type: 'word',
      voice_setting: { voice_id: voice, speed: Math.min(2, Math.max(0.5, speed)), vol: 1, pitch: 0 },
      audio_setting: { format: 'mp3', sample_rate: 32000, bitrate: 128000, channel: 1 },
    }),
  });
  const json = await answer<{ base_resp?: { status_code?: number; status_msg?: string }; data?: { audio?: string; subtitle_file?: string } }>(response, 'MiniMax');
  if (json.base_resp?.status_code !== 0) throw new Error(`MiniMax refused the line: ${json.base_resp?.status_msg ?? 'no reason given'}.`);
  if (!json.data?.audio || !/^https:\/\//.test(json.data.audio)) throw new Error('MiniMax answered with no speech.');
  const audio = new Uint8Array(await (await io.fetch(json.data.audio)).arrayBuffer());
  const subtitles = json.data.subtitle_file && /^https:\/\//.test(json.data.subtitle_file) ? await (await io.fetch(json.data.subtitle_file)).json() : null;
  return { audio, words: subtitles ? miniMaxWords(subtitles) : [], misread: subtitles ? miniMaxMisread(subtitles) : [] };
}

export async function voices(setup: PluginSetup, io: PluginIo): Promise<{ id: string; name: string; language?: string }[]> {
  const list = await answer<{ system_voice?: { voice_id: string; voice_name?: string }[]; voice_cloning?: { voice_id: string; description?: string[] }[] }>(
    await io.fetch(`${base(setup)}/v1/get_voice`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice_type: 'all' }) }),
    'MiniMax',
  );
  // The account's clones beside the system voices: MiniMax lists one once it has spoken.
  return [
    ...(list.voice_cloning ?? []).map((v) => ({ id: v.voice_id, name: v.description?.[0] || v.voice_id })),
    ...(list.system_voice ?? []).map((v) => ({ id: v.voice_id, name: v.voice_name ?? v.voice_id })),
  ];
}

export async function transcribe(setup: PluginSetup, flac: Uint8Array, language: string, io: PluginIo): Promise<Word[]> {
  const form = new FormData();
  form.set('file', new Blob([flac as Uint8Array<ArrayBuffer>], { type: 'audio/flac' }), 'take.flac');
  form.set('model', 'asr-1.0');
  form.set('response_format', 'verbose_json');
  form.set('timestamp_level', 'word');
  const group = setup.groupId ? `&GroupId=${encodeURIComponent(setup.groupId)}` : '';
  const response = await io.fetch(`${base(setup)}/v1/speech_to_text?language=${encodeURIComponent(language)}${group}`, { method: 'POST', body: form });
  if (!response.ok) throw new Error(`MiniMax could not transcribe the recording: ${response.status} ${(await response.text()).slice(0, 300)}`);
  const json = (await response.json()) as { segments?: { text: string; start: number; end: number }[]; base_resp?: { status_code?: number; status_msg?: string } };
  if (json.base_resp?.status_code) throw new Error(`MiniMax could not transcribe the recording: ${json.base_resp.status_msg ?? json.base_resp.status_code}.`);
  if (!Array.isArray(json.segments)) throw new Error('MiniMax gave no words for the recording.');
  return json.segments.filter((w) => w.text?.trim()).map((w) => ({ text: w.text.trim(), start: round(w.start), end: round(w.end) }));
}

/** How long MiniMax keeps a clone that has not spoken: it drops one not used in synthesis within 7 days. */
const CLONE_KEPT_MS = 7 * 24 * 3600 * 1000;

type BaseResp = { base_resp?: { status_code?: number; status_msg?: string } };

/** MiniMax's own refusal in an answer that came back 200, said with its code and message. */
function refused(json: BaseResp, what: string): void {
  const code = json.base_resp?.status_code;
  if (code === 0 || code === undefined) return;
  const why: Record<number, string> = { 1008: 'the account’s balance is too low', 2038: 'the account may not clone voices yet: verify it in MiniMax’s console', 1026: 'MiniMax found the sample unfit' };
  throw new Error(`MiniMax could not ${what}: ${why[code] ?? json.base_resp?.status_msg ?? 'no reason given'} (${code}).`);
}

/**
 * A clone at MiniMax: the sample uploaded as a file for voice cloning, then cloned under the Studio's voice id, its
 * noise reduced as asked and its volume normalised. The clone is charged when it first speaks, and dropped if it does
 * not within 7 days: the answer says when.
 */
export async function clone(setup: PluginSetup, input: CloneRequest, io: PluginIo): Promise<CloneAnswer> {
  const form = new FormData();
  form.set('purpose', 'voice_clone');
  form.set('file', new Blob([input.sample as Uint8Array<ArrayBuffer>], { type: 'audio/mpeg' }), 'sample.mp3');
  const uploaded = await io.fetch(`${base(setup)}/v1/files/upload${grouped(setup)}`, { method: 'POST', body: form });
  const text = await uploaded.text();
  if (!uploaded.ok) throw new Error(`MiniMax could not take the sample: ${uploaded.status} ${text.slice(0, 300)}`);
  let json: BaseResp;
  try {
    json = JSON.parse(text) as BaseResp;
  } catch {
    throw new Error('MiniMax answered the sample with something that is not JSON.');
  }
  refused(json, 'take the sample');
  // A file id is a 64-bit integer, past what a JavaScript number holds exactly: kept as its digits.
  const fileId = /"file_id"\s*:\s*"?(\d{1,20})"?/.exec(text)?.[1];
  if (!fileId) throw new Error('MiniMax took the sample but gave no file id.');
  const body = JSON.stringify({ file_id: 0, voice_id: input.voiceId, need_noise_reduction: input.denoise, need_volume_normalization: true }).replace('"file_id":0', `"file_id":${fileId}`);
  const cloned = await answer<BaseResp & { input_sensitive?: boolean | { type?: number }; input_sensitive_type?: number }>(
    await io.fetch(`${base(setup)}/v1/voice_clone${grouped(setup)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }),
    'MiniMax',
  );
  refused(cloned, 'clone the voice');
  const sensitive = typeof cloned.input_sensitive === 'object' ? cloned.input_sensitive?.type : cloned.input_sensitive ? (cloned.input_sensitive_type ?? 7) : 0;
  if (sensitive) throw new Error(`MiniMax refused the sample as unfit (${sensitive}).`);
  return { voiceId: input.voiceId, expires: new Date(Date.now() + CLONE_KEPT_MS).toISOString() };
}

/** A clone deleted at MiniMax; one it no longer holds (deleted, or dropped unused) is gone already. */
export async function forget(setup: PluginSetup, voiceId: string, io: PluginIo): Promise<void> {
  const json = await answer<BaseResp>(
    await io.fetch(`${base(setup)}/v1/delete_voice${grouped(setup)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice_type: 'voice_cloning', voice_id: voiceId }) }),
    'MiniMax',
  );
  if (json.base_resp?.status_code === 2013) return;
  refused(json, 'forget the clone');
}

export default { speak, speakParts, voices, transcribe, clone, forget } satisfies VoicePlugin;
