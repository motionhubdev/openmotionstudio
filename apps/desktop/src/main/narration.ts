// A film's narration (ADR 0011, 0012): each line spoken in the film's voice through the person's provider, kept in the
// project's voice/ so git keeps it with the film and the same words are never paid for twice.
//
//   voice/<key>.mp3     a line's speech, brought to -16 LUFS
//   voice/<key>.json    what it says, voice, length and words' times: {text, voice, seconds, words} (text: saidText)
//   voice/lines.json    which clip each line of the film is: {voice, lines: {[line id]: key}}
//
// A clip's key is a hash of the voice, the model and what the line says (its words, or its <Say> and <Pause>), so a changed line is spoken again and an unchanged one
// is kept. Voicing removes the clips no line uses any more, and nothing else: only names the Studio gave.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { VoicedFilm } from '../shared/api';
import { type FilmInfo, saidText } from '../shared/preview';
import { mediaSeconds } from './film/mix';
import { voicePlugin, voicePlugins } from './plugins/registry';
import { type Speech, type VoiceSetup, type Word, speak } from './voice';

export const VOICE_DIR = 'voice';
const LINES = 'lines.json';
/** A clip's own name: what voicing may remove, and nothing else. */
const CLIP = /^[0-9a-f]{16}\.(mp3|json)$/;

export interface Clip {
  text: string;
  voice: string;
  seconds: number;
  words: Word[];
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

/** The key a line's clip is kept under: its voice, the provider's model and its words. */
export const clipKey = (voice: string, model: string | undefined, text: string): string =>
  createHash('sha256').update(`${voice}\n${model ?? ''}\n${text}`).digest('hex').slice(0, 16);

/**
 * A clip's speech brought to -16 LUFS (true peak -1.5 dBTP), as MP3 at 48 kHz: the whole of `from`, or `span` of it in seconds.
 * `from` may be pieces in order, each a file or seconds of silence, joined into one clip and levelled as one.
 */
export function normalised(ffmpeg: string, from: string | (string | number)[], to: string, span?: [number, number]): Promise<void> {
  const cut = span ? ['-ss', span[0].toFixed(3), '-to', span[1].toFixed(3)] : [];
  const level = 'loudnorm=I=-16:TP=-1.5:LRA=11';
  let input = ['-i', from as string, '-vn', '-af', level];
  if (Array.isArray(from)) {
    const files = from.filter((piece): piece is string => typeof piece === 'string');
    let file = 0;
    const pieces = from.map((piece, i) =>
      typeof piece === 'string'
        ? `[${file++}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=mono[p${i}]`
        : `anullsrc=r=48000:cl=mono,atrim=duration=${piece.toFixed(3)},aformat=sample_fmts=fltp[p${i}]`,
    );
    const graph = `${pieces.join(';')};${from.map((_, i) => `[p${i}]`).join('')}concat=n=${from.length}:v=0:a=1,${level}[out]`;
    input = [...files.flatMap((f) => ['-i', f]), '-filter_complex', graph, '-map', '[out]'];
  }
  return new Promise((done, fail) =>
    execFile(
      ffmpeg,
      ['-y', '-hide_banner', '-loglevel', 'error', ...cut, ...input, '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '128k', to],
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
  speech: (setup: VoiceSetup, voice: string, text: string) => Promise<Speech> = (setup, voice, text) => speak(setup, voice, text),
): Promise<VoicedFilm> {
  const { kind, name } = voiceOf(film.voice);
  const lines = film.scenes.flatMap((scene) => scene.lines).filter((line) => line.text.trim());
  if (!lines.length) throw new Error('The film has no lines to speak: write what each scene says as its <Line>s.');
  const setup = await setupFor(kind);
  const folder = join(dir, VOICE_DIR);
  await mkdir(folder, { recursive: true });
  const kept = new Set((await readdir(folder)).filter((file) => CLIP.test(file)));
  const narration: Narration = { voice: film.voice!, lines: {} };
  const outcome: VoicedFilm = { spoken: 0, kept: 0, characters: 0, seconds: 0, misread: [] };
  for (const [i, line] of lines.entries()) {
    const said = saidText(line);
    const key = clipKey(film.voice!, setup.model, said);
    narration.lines[line.id] = key;
    if (kept.has(`${key}.mp3`) && kept.has(`${key}.json`)) {
      outcome.kept++;
    } else {
      // A line said otherwise than it is captioned (<Say>, <Pause>) is spoken a stretch at a time, its pauses silence
      // between them, so every provider pauses alike; the stretches are joined into one clip.
      const parts = line.speech ?? [{ text: line.text }];
      const pieces: (string | number)[] = [];
      const words: Word[] = [];
      let offset = 0;
      try {
        for (const [p, part] of parts.entries()) {
          if ('pause' in part) {
            pieces.push(part.pause);
            offset += part.pause;
            continue;
          }
          const spoken = await speech(setup, name, part.text);
          // Written whole, then moved into place: a clip there is always a whole one.
          const raw = join(folder, `${key}.${p}.raw.mp3`);
          await writeFile(raw, spoken.audio);
          pieces.push(raw);
          words.push(...spoken.words.map((w) => ({ ...w, start: w.start + offset, end: w.end + offset })));
          for (const m of spoken.misread ?? []) outcome.misread.push({ line: line.id, ...m });
          if (p < parts.length - 1) offset += await mediaSeconds(ffmpeg, raw);
        }
        await normalised(ffmpeg, pieces.length === 1 ? (pieces[0] as string) : pieces, join(folder, `${key}.partial.mp3`));
      } finally {
        for (const piece of pieces) if (typeof piece === 'string') await rm(piece, { force: true });
      }
      await rename(join(folder, `${key}.partial.mp3`), join(folder, `${key}.mp3`));
      const seconds = await mediaSeconds(ffmpeg, join(folder, `${key}.mp3`));
      const clip: Clip = { text: said, voice: film.voice!, seconds, words: words.map((w) => ({ ...w, end: Math.min(w.end, seconds) })) };
      await writeFile(join(folder, `${key}.json`), `${JSON.stringify(clip, null, 2)}\n`);
      outcome.spoken++;
      outcome.characters += parts.reduce((n, part) => n + ('text' in part ? part.text.length : 0), 0);
      outcome.seconds += seconds;
    }
    onLine(i + 1, lines.length);
  }
  await keepNarration(folder, narration);
  return outcome;
}

/** Writes which clip each line is, and removes the clips no line uses any more: only names the Studio gave. */
export async function keepNarration(folder: string, narration: Narration): Promise<void> {
  await writeFile(join(folder, LINES), `${JSON.stringify(narration, null, 2)}\n`);
  const used = new Set(Object.values(narration.lines));
  for (const file of await readdir(folder)) if (CLIP.test(file) && !used.has(file.slice(0, 16))) await rm(join(folder, file), { force: true });
}
