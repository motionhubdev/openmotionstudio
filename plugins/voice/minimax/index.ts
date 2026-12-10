// MiniMax (ADR 0012): `t2a_v2` with word subtitles, whose audio and subtitles come back as links to fetch; its system
// voices; and `speech_to_text` for a person's own recording. The key is never here: the host adds it as a Bearer token
// to MiniMax's own hosts, and fetches the links it answered with, keyless (docs/tech/plugins.md).

import type { PluginIo, PluginSetup, PluginSpeech, SpeechPart, VoicePlugin, Word } from '../../sdk/plugin';
import { answer, groupWords, marked, round, secondsText } from '../../sdk/words';

/** A pause as MiniMax writes it in a line: `<#0.45#>`, 0.01 to 99.99 seconds. */
export const miniMaxText = (parts: SpeechPart[]): string => marked(parts, (s) => `<#${secondsText(Math.min(99.99, Math.max(0.01, s)))}#>`);
const PAUSE = /^\s*<#[\d.]+#>\s*$/;

const base = (setup: PluginSetup) => (setup.region === 'china' ? 'https://api.minimaxi.com' : 'https://api.minimax.io');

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
  const list = await answer<{ system_voice?: { voice_id: string; voice_name?: string }[] }>(
    await io.fetch(`${base(setup)}/v1/get_voice`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voice_type: 'system' }) }),
    'MiniMax',
  );
  return (list.system_voice ?? []).map((v) => ({ id: v.voice_id, name: v.voice_name ?? v.voice_id }));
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

export default { speak, speakParts, voices, transcribe } satisfies VoicePlugin;
