// ElevenLabs (ADR 0012): `with-timestamps` gives a line's audio and each character's time, read into words; its voices;
// and `speech-to-text` for a person's own recording. The key is never here: the host adds it as xi-api-key.

import { fromBase64, type PluginIo, type PluginSetup, type PluginSpeech, type VoicePlugin, type Word } from '../../../src/shared/plugin';
import { answer, groupWords, round } from '../../../src/shared/words';

/** ElevenLabs' character times, read into words. */
export function elevenLabsWords(alignment: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] }): Word[] {
  return groupWords(
    alignment.characters.map((text, i) => ({ text, start: alignment.character_start_times_seconds[i] ?? 0, end: alignment.character_end_times_seconds[i] ?? 0 })),
  );
}

export async function speak(setup: PluginSetup, voice: string, text: string, speed: number, io: PluginIo): Promise<PluginSpeech> {
  const response = await io.fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Its speed is 0.7 to 1.2; it refuses any other.
    body: JSON.stringify({ text, model_id: setup.model || 'eleven_multilingual_v2', voice_settings: { speed: Math.min(1.2, Math.max(0.7, speed)) } }),
  });
  const json = await answer<{ audio_base64?: string; alignment?: Parameters<typeof elevenLabsWords>[0] | null }>(response, 'ElevenLabs');
  if (!json.audio_base64) throw new Error('ElevenLabs answered with no speech.');
  return { audio: fromBase64(json.audio_base64), words: json.alignment ? elevenLabsWords(json.alignment) : [] };
}

export async function voices(_setup: PluginSetup, io: PluginIo): Promise<{ id: string; name: string; language?: string }[]> {
  const list = await answer<{ voices?: { voice_id: string; name: string; labels?: { language?: string } }[] }>(await io.fetch('https://api.elevenlabs.io/v1/voices'), 'ElevenLabs');
  return (list.voices ?? []).map((v) => ({ id: v.voice_id, name: v.name, language: v.labels?.language }));
}

export async function transcribe(_setup: PluginSetup, flac: Uint8Array, language: string, io: PluginIo): Promise<Word[]> {
  const form = new FormData();
  form.set('file', new Blob([flac as Uint8Array<ArrayBuffer>], { type: 'audio/flac' }), 'take.flac');
  form.set('model_id', 'scribe_v1');
  form.set('language_code', language);
  form.set('timestamps_granularity', 'word');
  const response = await io.fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', body: form });
  if (!response.ok) throw new Error(`ElevenLabs could not transcribe the recording: ${response.status} ${(await response.text()).slice(0, 300)}`);
  const json = (await response.json()) as { words?: { text: string; start: number; end: number; type?: string }[] };
  return (json.words ?? []).filter((w) => (w.type ?? 'word') === 'word' && w.text.trim()).map((w) => ({ text: w.text.trim(), start: round(w.start), end: round(w.end) }));
}

export default { speak, voices, transcribe } satisfies VoicePlugin;
