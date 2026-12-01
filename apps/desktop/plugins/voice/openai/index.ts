// OpenAI (ADR 0012): `/audio/speech` gives a line, then one `/audio/transcriptions` of it with word timestamps gives
// its words' times; its voices, which its API does not list; and a person's own recording transcribed. The key is
// never here: the host adds it as a Bearer token to api.openai.com.

import type { PluginIo, PluginSetup, PluginSpeech, VoicePlugin, Word } from '../../../src/shared/plugin';
import { answer, round } from '../../../src/shared/words';

/** OpenAI's transcription words, as `verbose_json` with word timestamps gives them. */
export function openAiWords(transcript: { words?: { word: string; start: number; end: number }[] }): Word[] {
  return (transcript.words ?? []).filter((w) => w.word.trim()).map((w) => ({ text: w.word.trim(), start: round(w.start), end: round(w.end) }));
}

export async function speak(setup: PluginSetup, voice: string, text: string, speed: number, io: PluginIo): Promise<PluginSpeech> {
  const response = await io.fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: setup.model || 'gpt-4o-mini-tts', voice, input: text, speed: Math.min(4, Math.max(0.25, speed)), response_format: 'mp3' }),
  });
  if (!response.ok) throw new Error(`OpenAI answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  const audio = new Uint8Array(await response.arrayBuffer());
  // Its speech has no word times: one transcription of it, with word timestamps, gives them.
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/mpeg' }), 'line.mp3');
  form.append('model', 'whisper-1');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  const transcript = await answer<{ words?: { word: string; start: number; end: number }[] }>(
    await io.fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', body: form }),
    'OpenAI',
  );
  return { audio, words: openAiWords(transcript) };
}

/** OpenAI's voices, which it does not list through its API. */
const VOICES = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer', 'verse'];

export async function voices(_setup?: PluginSetup, _io?: PluginIo): Promise<{ id: string; name: string; language?: string }[]> {
  return VOICES.map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1) }));
}

export async function transcribe(_setup: PluginSetup, flac: Uint8Array, language: string, io: PluginIo): Promise<Word[]> {
  const form = new FormData();
  form.set('file', new Blob([flac as Uint8Array<ArrayBuffer>], { type: 'audio/flac' }), 'take.flac');
  form.set('model', 'whisper-1');
  form.set('language', language);
  form.set('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  const response = await io.fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', body: form });
  if (!response.ok) throw new Error(`OpenAI could not transcribe the recording: ${response.status} ${(await response.text()).slice(0, 300)}`);
  return openAiWords((await response.json()) as { words?: { word: string; start: number; end: number }[] });
}

export default { speak, voices, transcribe } satisfies VoicePlugin;
