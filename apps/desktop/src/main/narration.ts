// A film's narration (ADR 0011, 0012): each line spoken in the film's voice through the person's provider, kept in the
// project's voice/ so git keeps it with the film and the same words are never paid for twice.
//
//   voice/<key>.mp3     a line's speech, brought to -16 LUFS
//   voice/<key>.json    its words, voice, length and words' times: {text, voice, seconds, words}
//   voice/lines.json    which clip each line of the film is: {voice, lines: {[line id]: key}}
//
// A clip's key is a hash of the voice, the model and the words as they are said, so a changed line is spoken again and an
// unchanged one is kept. Voicing removes the clips no line uses any more, and nothing else: only names the Studio gave.
//
// A line is said as its `speech` gives it where it has one (<Say>, <Pause> in its children): a provider that writes
// pauses in its own markup gets the line whole; through any other each stretch is spoken alone and the stretches are
// joined with the silence between them, so a pause is kept whichever voice says the line.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TakeCut, VoicedFilm } from '../shared/api';
import { type FilmInfo, saidText } from '../shared/preview';
import { mediaSeconds } from './film/mix';
import { voicePlugin, voicePlugins } from './plugins/registry';
import { type Speech, type SpeechPart, type VoiceSetup, type Word, speak, speakParts, writesPauses } from './voice';

export const VOICE_DIR = 'voice';
const LINES = 'lines.json';
/** A clip's own name: what voicing may remove, and nothing else. */
const CLIP = /^[0-9a-f]{16}\.(mp3|json)$/;

export interface Clip {
  text: string;
  /** The words as they were said, pauses written `<pause 0.45>`, where the line is said otherwise than its caption reads. */
  said?: string;
  voice: string;
  seconds: number;
  words: Word[];
  /** A take's clip: the raw take's hash in .oms/takes/, and what its cleaning cut (the runtime reads neither). */
  take?: string;
  cuts?: TakeCut[];
  /** A fill's clip: the clone that spoke it, in a film narrated by the person's own recording. */
  by?: string;
}

export interface Narration {
  voice: string;
  lines: Record<string, string>;
}

/** A film's voice, `provider:name`, taken apart. */
export function voiceOf(voice: string | null): { kind: string; name: string } {
  const at = voice?.indexOf(':') ?? -1;
  const kind = voice?.slice(0, at) ?? '';
  if (!voice || at < 0 || !voicePlugin(kind)) {
    throw new Error(
      voice
        ? `<Film voice="${voice}">: the Studio speaks through ${voicePlugins().map((p) => p.name).join(', ')}, as voice="azure:zh-CN-XiaoxiaoNeural".`
        : 'The film names no voice: give its <Film> one, as voice="azure:zh-CN-XiaoxiaoNeural".',
    );
  }
  return { kind, name: voice.slice(at + 1) };
}

/** A line's speech: its own where it is said otherwise than its caption reads, else its caption's words. */
const partsOf = (line: { text: string; speech?: SpeechPart[] }): SpeechPart[] => line.speech ?? [{ text: line.text }];

/** The key a line's clip is kept under: its voice, the provider's model and its words as they are said. */
export const clipKey = (voice: string, model: string | undefined, text: string): string =>
  createHash('sha256').update(`${voice}\n${model ?? ''}\n${text}`).digest('hex').slice(0, 16);

/** A clip's speech brought to -16 LUFS (true peak -1.5 dBTP), as MP3 at 48 kHz: the whole of `from`, or `span` of it in seconds. */
export function normalised(ffmpeg: string, from: string, to: string, span?: [number, number]): Promise<void> {
  const cut = span ? ['-ss', span[0].toFixed(3), '-to', span[1].toFixed(3)] : [];
  return new Promise((done, fail) =>
    execFile(
      ffmpeg,
      ['-y', '-hide_banner', '-loglevel', 'error', ...cut, '-i', from, '-vn', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '128k', to],
      { timeout: 120_000, windowsHide: true },
      (error, _out, stderr) => (error ? fail(new Error(`The speech could not be levelled: ${String(stderr).trim().split('\n').pop()}`)) : done()),
    ),
  );
}

/** The film's narration as voice/lines.json keeps it, or null when it has none. */
export async function readNarration(dir: string): Promise<Narration | null> {
  try {
    return JSON.parse(await readFile(join(dir, VOICE_DIR, LINES), 'utf8')) as Narration;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error(`voice/${LINES} could not be read: ${(error as Error).message}`);
  }
}

export interface VoiceRequest {
  lines: unknown;
  confirm: (plan: { voice: string; lines: { id: string; text: string }[]; characters: number }) => Promise<boolean>;
  signal?: AbortSignal;
}

type SpokenLine = { id: string; text: string; speech?: SpeechPart[] };

/** Reject a stale or missing selection instead of silently billing the entire film. */
export function selectedLines(lines: SpokenLine[], which: unknown) {
  if (which === 'all') return lines;
  if (!Array.isArray(which) || !which.length || !which.every((id) => typeof id === 'string' && lines.some((l) => l.id === id))) {
    throw new Error('Select existing spoken line IDs, or explicitly request all lines.');
  }
  return lines.filter((line) => which.includes(line.id));
}

const characterCount = (parts: SpeechPart[]) => parts.reduce((n, p) => n + ('text' in p ? p.text.length : 0), 0);

/** Freeze the billable clips before asking. Never turn a cache miss after consent into an additional charge. */
export async function planClips(folder: string, lines: SpokenLine[], voice: string, model: string | undefined, request?: VoiceRequest, clone?: string) {
  request?.signal?.throwIfAborted();
  const files = new Set(await readdir(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  }));
  const pending = new Set<string>();
  const clips = lines.map((line) => {
    const said = saidText(line);
    const key = clipKey(voice, model, said);
    const speak = !pending.has(key) && !(files.has(`${key}.mp3`) && files.has(`${key}.json`));
    if (speak) pending.add(key);
    return { line, said, key, speak };
  });
  if (request && pending.size) {
    const needed = clips.filter((clip) => clip.speak);
    const approved = await request.confirm({
      voice: clone ?? voice,
      lines: needed.map(({ line, said }) => ({ id: line.id, text: said })),
      characters: needed.reduce((n, { line }) => n + characterCount(partsOf(line)), 0),
    });
    if (approved !== true) throw new Error('Speech generation was not approved. Do not retry without a new request.');
    request.signal?.throwIfAborted();
  }
  return clips;
}

/**
 * Speaks every line of `film` that has words in the film's voice, through the provider `setupFor` opens, into the project's
 * voice/; a line already spoken in that voice, with those words, is kept. `onLine` hears each line as it is done.
 */
export async function voiceFilm(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  setupFor: (kind: string) => Promise<VoiceSetup>,
  ffmpeg: string,
  onLine: (done: number, of: number) => void = () => {},
  speech?: (setup: VoiceSetup, voice: string, text: string, parts: SpeechPart[]) => Promise<Speech>,
  request?: VoiceRequest,
): Promise<VoicedFilm> {
  const { kind, name } = voiceOf(film.voice);
  const all = film.scenes.flatMap((scene) => scene.lines).filter((line) => line.text.trim());
  if (!all.length) throw new Error('The film has no lines to speak: write what each scene says as its <Line>s.');
  const lines = request ? selectedLines(all, request.lines) : all;
  const before = request && request.lines !== 'all' ? await readNarration(dir) : null;
  if (before && before.voice !== film.voice) throw new Error('A partial update cannot change the film’s voice. Keep the previous voice or ask to regenerate the whole film.');
  const setup = await setupFor(kind);
  const folder = join(dir, VOICE_DIR);
  const clips = await planClips(folder, lines, film.voice!, setup.model, request);
  await mkdir(folder, { recursive: true });
  const say = speech ?? ((setup: VoiceSetup, voice: string, text: string, parts: SpeechPart[]) => sayLine(kind, setup, voice, text, parts, ffmpeg, folder, request?.signal));
  const narration: Narration = { voice: film.voice!, lines: { ...before?.lines } };
  const outcome: VoicedFilm = { spoken: 0, kept: 0, characters: 0, seconds: 0, misread: [] };
  for (const [i, { line, key, said, speak }] of clips.entries()) {
    request?.signal?.throwIfAborted();
    narration.lines[line.id] = key;
    if (!speak) outcome.kept++;
    else await speakClip(folder, key, line, film.voice!, (parts) => say(setup, name, said, parts), ffmpeg, outcome);
    onLine(i + 1, lines.length);
  }
  await keepNarration(folder, narration);
  return outcome;
}

/**
 * One line's clip spoken by `say` into `folder` under `key`: levelled, written whole and moved into place, its words
 * timed within it; `voice` is the film's and `by` the voice that spoke it when another (a clone filling a recording).
 * What was spoken is added to `outcome`.
 */
export async function speakClip(
  folder: string,
  key: string,
  line: { id: string; text: string; speech?: SpeechPart[] },
  voice: string,
  say: (parts: SpeechPart[]) => Promise<Speech>,
  ffmpeg: string,
  outcome: VoicedFilm,
  by?: string,
): Promise<void> {
  const parts = partsOf(line);
  const said = saidText(line);
  const spoken = await say(parts);
  // Written whole, then moved into place: a clip there is always a whole one.
  const raw = join(folder, `${key}.raw.mp3`);
  await writeFile(raw, spoken.audio);
  try {
    await normalised(ffmpeg, raw, join(folder, `${key}.partial.mp3`));
  } finally {
    await rm(raw, { force: true });
  }
  await rename(join(folder, `${key}.partial.mp3`), join(folder, `${key}.mp3`));
  const seconds = await mediaSeconds(ffmpeg, join(folder, `${key}.mp3`));
  const clip: Clip = { text: line.text, ...(line.speech ? { said } : {}), voice, ...(by ? { by } : {}), seconds, words: spoken.words.map((w) => ({ ...w, end: Math.min(w.end, seconds) })) };
  await writeFile(join(folder, `${key}.json`), `${JSON.stringify(clip, null, 2)}\n`);
  for (const m of spoken.misread ?? []) outcome.misread.push({ line: line.id, ...m });
  outcome.spoken++;
  outcome.characters += characterCount(parts);
  outcome.seconds += seconds;
}

/** Says one line through the provider set up: whole, its pauses in the provider's markup, or a stretch at a time, joined. */
export async function sayLine(kind: string, setup: VoiceSetup, voice: string, text: string, parts: SpeechPart[], ffmpeg: string, folder: string, signal?: AbortSignal): Promise<Speech> {
  if (!parts.some((p) => 'pause' in p)) return speak(setup, voice, text);
  if (writesPauses(kind)) return speakParts(setup, voice, parts);
  return joinSpeech(parts, (words) => {
    signal?.throwIfAborted();
    return speak(setup, voice, words);
  }, ffmpeg, folder);
}

/**
 * A line with pauses said through a provider that writes none: each stretch of words spoken alone, the stretches joined
 * end to end with each pause's silence between them, as one MP3, and each word's time moved to where its stretch is.
 */
export async function joinSpeech(parts: SpeechPart[], say: (text: string) => Promise<Speech>, ffmpeg: string, folder: string): Promise<Speech> {
  const scratch = join(folder, `join-${process.pid}-${Date.now()}`);
  await mkdir(scratch, { recursive: true });
  try {
    const inputs: string[] = [];
    const chain: string[] = [];
    const words: Word[] = [];
    const misread: NonNullable<Speech['misread']> = [];
    let at = 0;
    for (const [i, part] of parts.entries()) {
      if ('pause' in part) {
        chain.push(`anullsrc=r=48000:cl=mono,atrim=0:${part.pause}[p${i}]`);
        at += part.pause;
        continue;
      }
      const spoken = await say(part.text);
      const file = join(scratch, `${i}.mp3`);
      await writeFile(file, spoken.audio);
      const seconds = await mediaSeconds(ffmpeg, file);
      chain.push(`[${inputs.length / 2}:a]aresample=48000,aformat=channel_layouts=mono[p${i}]`);
      inputs.push('-i', file);
      words.push(...spoken.words.map((w) => ({ text: w.text, start: at + Math.min(w.start, seconds), end: at + Math.min(w.end, seconds) })));
      misread.push(...(spoken.misread ?? []));
      at += seconds;
    }
    const out = join(scratch, 'line.mp3');
    const graph = `${chain.join(';')};${parts.map((_, i) => `[p${i}]`).join('')}concat=n=${parts.length}:v=0:a=1[out]`;
    await new Promise<void>((done, fail) =>
      execFile(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...inputs, '-filter_complex', graph, '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', '128k', out], { timeout: 120_000, windowsHide: true }, (error, _o, stderr) =>
        error ? fail(new Error(`The line's stretches could not be joined: ${String(stderr).trim().split('\n').pop()}`)) : done(),
      ),
    );
    return { audio: await readFile(out), words, ...(misread.length ? { misread } : {}) };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** Writes which clip each line is, and removes the clips no line uses any more: only names the Studio gave. */
export async function keepNarration(folder: string, narration: Narration, prune = true): Promise<void> {
  await writeFile(join(folder, LINES), `${JSON.stringify(narration, null, 2)}\n`);
  if (!prune) return;
  const used = new Set(Object.values(narration.lines));
  for (const file of await readdir(folder)) if (CLIP.test(file) && !used.has(file.slice(0, 16))) await rm(join(folder, file), { force: true });
}
