// ElevenLabs (ADR 0012): `with-timestamps` gives a line's audio and each character's time, read into words; its voices;
// `speech-to-text` for a person's own recording; and a clone made from the person's sample (`voices/add`) or deleted. The key is never here: the host adds it as xi-api-key.

import { fromBase64, type CloneAnswer, type CloneRequest, type PluginIo, type PluginSetup, type PluginSpeech, type SpeechPart, type VoicePlugin, type Word } from '../../sdk/plugin';
import { answer, groupWords, marked, round, secondsText } from '../../sdk/words';

/**
 * A line's parts as ElevenLabs reads them: a pause a `<break time="…s" />` of at most 3 seconds (a longer one is several),
 * where the model takes them; v3 and later take none, and get its own pause tags, the nearest of [short pause], [pause] and
 * [long pause].
 */
export function elevenLabsText(parts: SpeechPart[], model: string): string {
  const tags = /eleven_v[3-9]/.test(model);
  return marked(parts, (s) => {
    if (tags) return s < 0.5 ? '[short pause]' : s < 1.2 ? '[pause]' : '[long pause]';
    const breaks: string[] = [];
    for (let left = s; left > 0.005; left -= 3) breaks.push(`<break time="${secondsText(Math.min(3, left))}s" />`);
    return breaks.join(' ');
  });
}

/** The pauses elevenLabsText writes: no words said. */
const PAUSES = /<break time="[\d.]+s" \/>|\[(?:short |long )?pause\]/g;

type Alignment = { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] };

/**
 * ElevenLabs' character times, read into words. With `pauses`, the pauses elevenLabsText wrote are blanked first, so
 * neither a tag nor a piece of one is taken for a word.
 */
export function elevenLabsWords(alignment: Alignment, pauses = false): Word[] {
  const characters = [...alignment.characters];
  if (pauses) {
    // Each character is one of the text's, so a pause's place in the joined text is its characters' places.
    const starts = characters.reduce<number[]>((at, c, i) => (at.push(i ? at[i - 1]! + characters[i - 1]!.length : 0), at), []);
    for (const match of characters.join('').matchAll(PAUSES))
      characters.forEach((c, i) => {
        if (starts[i]! >= match.index && starts[i]! < match.index + match[0].length) characters[i] = ' '.repeat(c.length);
      });
  }
  return groupWords(characters.map((text, i) => ({ text, start: alignment.character_start_times_seconds[i] ?? 0, end: alignment.character_end_times_seconds[i] ?? 0 })));
}

export function speakParts(setup: PluginSetup, voice: string, parts: SpeechPart[], speed: number, io: PluginIo): Promise<PluginSpeech> {
  return say(setup, voice, elevenLabsText(parts, setup.model || 'eleven_multilingual_v2'), speed, io, true);
}

export function speak(setup: PluginSetup, voice: string, text: string, speed: number, io: PluginIo): Promise<PluginSpeech> {
  return say(setup, voice, text, speed, io, false);
}

/** Speaks `text`; with `pauses`, the text holds pauses elevenLabsText wrote, which are no words. */
async function say(setup: PluginSetup, voice: string, text: string, speed: number, io: PluginIo, pauses: boolean): Promise<PluginSpeech> {
  const response = await io.fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Its speed is 0.7 to 1.2; it refuses any other.
    body: JSON.stringify({ text, model_id: setup.model || 'eleven_multilingual_v2', voice_settings: { speed: Math.min(1.2, Math.max(0.7, speed)) } }),
  });
  const json = await answer<{ audio_base64?: string; alignment?: Alignment | null }>(response, 'ElevenLabs');
  if (!json.audio_base64) throw new Error('ElevenLabs answered with no speech.');
  return { audio: fromBase64(json.audio_base64), words: json.alignment ? elevenLabsWords(json.alignment, pauses) : [] };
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

/**
 * A clone at ElevenLabs (Instant Voice Cloning): the sample added as a voice under `name`, its background noise removed
 * as asked; ElevenLabs gives it its own id. A plan that cannot clone is refused by ElevenLabs, with its reason. A clone
 * ElevenLabs asks to verify first (one like a protected voice of its library) cannot speak, so it is deleted again.
 */
export async function clone(_setup: PluginSetup, input: CloneRequest, io: PluginIo): Promise<CloneAnswer> {
  const form = new FormData();
  form.set('name', input.name);
  form.set('files', new Blob([input.sample as Uint8Array<ArrayBuffer>], { type: 'audio/mpeg' }), 'sample.mp3');
  form.set('remove_background_noise', String(input.denoise));
  form.set('description', 'Cloned by its owner in OpenMotionStudio.');
  const json = await answer<{ voice_id?: string; requires_verification?: boolean }>(await io.fetch('https://api.elevenlabs.io/v1/voices/add', { method: 'POST', body: form }), 'ElevenLabs');
  if (!json.voice_id) throw new Error('ElevenLabs answered without the clone’s voice id.');
  if (json.requires_verification) {
    await forget(_setup, json.voice_id, io);
    throw new Error('ElevenLabs asks to verify this voice before it may speak, so it was not kept: clone it in ElevenLabs’ own Voices, where it can be verified.');
  }
  return { voiceId: json.voice_id };
}

/** A clone deleted at ElevenLabs; one it no longer holds is gone already. */
export async function forget(_setup: PluginSetup, voiceId: string, io: PluginIo): Promise<void> {
  const response = await io.fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`, { method: 'DELETE' });
  if (response.status === 404) return;
  await answer(response, 'ElevenLabs');
}

export default { speak, speakParts, voices, transcribe, clone, forget } satisfies VoicePlugin;
