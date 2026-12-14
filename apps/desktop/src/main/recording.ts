// A narration from the person's own recording: one take of the film's lines, read as they are written, transcribed with
// each word's time by the person's provider, matched to the lines character by character, and cut into one clip a line
// in voice/, as a spoken narration's are (narration.ts). The film, its captions and every export then take it as they
// take a voice's. A line's words keep the script's own text, each timed by the characters heard for it, so a caption
// shows what was written; a line read too differently from its words is said, and nothing is written. Every other
// difference is said too, and so is anything said between the lines, which no line keeps.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Cleaning, FilmTakeDone, LineTakes, RoomMeasure, TakeCut, TakeDone, TakeView } from '../shared/api';
import type { FilmInfo } from '../shared/preview';
import { mediaSeconds } from './film/mix';
import { type Clip, type Narration, VOICE_DIR, clipKey, keepNarration, normalised, readNarration } from './narration';
import { STATE_DIR } from './project';
import type { PluginHost } from './plugins/bridge';
import { type VoiceSetup, type Word, transcribe } from './voice';

/** How much of a recording one request transcribes: MiniMax takes at most 470 s, OpenAI 25 MB. */
const CHUNK_SECONDS = 300;

/** Below this share of its characters heard as written, a line is said to be read otherwise, and nothing is cut. */
export const HEARD_ENOUGH = 0.75;

const round = (t: number) => Math.round(t * 1000) / 1000;

/** The language a script is in, as the transcribers take it: Chinese, Japanese, Korean or English. */
export function languageOf(text: string): string {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  return 'en';
}

/** A character as it is compared: what is spoken (letters and digits), folded; anything else is not compared. */
const SPOKEN = /[\p{L}\p{N}]/u;
const folded = (c: string) => c.normalize('NFKC').toLowerCase();

/** Han, kana, Hangul and Thai are a word a character, as the providers time them. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/**
 * A line's words as a caption shows them: each unspaced character, or each run of letters and digits, with the marks
 * around it kept to the word before it (to the next for a line's first); and of each, the characters compared.
 */
export function captionWords(text: string): { text: string; spoken: string[] }[] {
  const words: { text: string; spoken: string[] }[] = [];
  let lead = '';
  let open = false;
  for (const char of text) {
    if (/\s/.test(char)) {
      open = false;
      continue;
    }
    if (!SPOKEN.test(char)) {
      const last = words.at(-1);
      if (last) last.text += char;
      else lead += char;
      continue;
    }
    const unspaced = UNSPACED.test(char);
    const last = words.at(-1);
    if (open && last && !unspaced && !UNSPACED.test(last.spoken.at(-1) ?? '')) {
      last.text += char;
      last.spoken.push(folded(char));
    } else {
      words.push({ text: lead + char, spoken: [folded(char)] });
      lead = '';
    }
    open = !unspaced;
  }
  return words;
}

/** Words heard that no line holds, between two lines (or before the first, after the last), from `at` seconds. */
export interface Aside {
  text: string;
  at: number;
}

/** Where a line was heard in the recording: its span, its words timed, and how much of it was heard as written. */
export interface LineFit {
  id: string;
  text: string;
  start: number;
  end: number;
  words: Word[];
  /** The share of its characters heard as written, 0 to 1. */
  heard: number;
  /** What was heard where it was read. */
  said: string;
  /** Each stretch read otherwise than written, in order: what was written there, and what was heard (either may be empty). */
  changes: { written: string; heard: string }[];
  /** Words heard before it that no line holds, after the line before it (or the take's start); null when none. */
  before: Aside | null;
  /** Words heard after it that no line holds, before the line after it (or the take's end); null when none. */
  after: Aside | null;
}

/** Most character pairs one alignment compares: a recording of about twenty minutes of Chinese. */
const MOST_PAIRS = 60_000_000;

/**
 * The film's `lines`, in order, found in what was `heard` (each word with its time): the characters of both compared
 * as one sequence each, by the fewest edits, so a line read with a word changed, added or left out is still found where
 * it was read. Each of a line's characters takes the time of the character heard for it, or one between its neighbours'.
 */
export function alignLines(lines: { id: string; text: string }[], heard: Word[]): LineFit[] {
  // What was heard, a character at a time, each with its share of its word's time and the word it is in.
  const said: { char: string; start: number; end: number; word: number }[] = [];
  heard.forEach((word, w) => {
    const chars = [...word.text].filter((c) => SPOKEN.test(c)).map(folded);
    chars.forEach((char, k) => {
      const step = (word.end - word.start) / chars.length;
      said.push({ char, start: word.start + k * step, end: word.start + (k + 1) * step, word: w });
    });
  });
  // What is written, a character at a time, each with its line and its word.
  const written: { char: string; line: number; word: number }[] = [];
  const words = lines.map((line, l) => {
    const ws = captionWords(line.text);
    ws.forEach((w, i) => w.spoken.forEach((char) => written.push({ char, line: l, word: i })));
    return ws;
  });
  const n = written.length;
  const m = said.length;
  if (!m) throw new Error('Nothing was heard in the recording.');
  if (n * m > MOST_PAIRS) throw new Error('The recording and the script are too long to match at once: record and import the film in parts.');
  // Edit distance with each step remembered: 0 match or change, 1 a written character not heard, 2 a heard one not written.
  const step = new Uint8Array((n + 1) * (m + 1));
  let before = new Uint32Array(m + 1);
  let row = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) (before[j] = j), (step[j] = 2);
  for (let i = 1; i <= n; i++) {
    row[0] = i;
    step[i * (m + 1)] = 1;
    for (let j = 1; j <= m; j++) {
      const change = before[j - 1]! + (written[i - 1]!.char === said[j - 1]!.char ? 0 : 1);
      const skip = before[j]! + 1;
      const extra = row[j - 1]! + 1;
      const best = Math.min(change, skip, extra);
      row[j] = best;
      step[i * (m + 1) + j] = best === change ? 0 : best === skip ? 1 : 2;
    }
    [before, row] = [row, before];
  }
  // Back from the end: each written character's heard one, if any, and whether it was heard as written.
  const match = new Int32Array(n).fill(-1);
  const same = new Uint8Array(n);
  for (let i = n, j = m; i > 0 || j > 0; ) {
    const s = step[i * (m + 1) + j];
    if (i > 0 && j > 0 && s === 0) {
      match[i - 1] = j - 1;
      same[i - 1] = written[i - 1]!.char === said[j - 1]!.char ? 1 : 0;
      i--;
      j--;
    } else if (i > 0 && (j === 0 || s === 1)) i--;
    else j--;
  }
  // Each written character's time: its heard one's, or one between the neighbours that have one.
  const start = new Float64Array(n);
  const end = new Float64Array(n);
  for (let i = 0; i < n; i++) if (match[i]! >= 0) (start[i] = said[match[i]!]!.start), (end[i] = said[match[i]!]!.end);
  for (let i = 0; i < n; i++) {
    if (match[i]! >= 0) continue;
    let a = i - 1;
    while (a >= 0 && match[a]! < 0) a--;
    let b = i + 1;
    while (b < n && match[b]! < 0) b++;
    const from = a >= 0 ? end[a]! : b < n ? start[b]! : 0;
    const to = b < n ? start[b]! : from;
    const share = (to - from) / (b - a);
    start[i] = from + share * (i - a - 1);
    end[i] = start[i]! + share;
  }
  // What was heard where a line was read: all between the last character heard for the lines before it and the first
  // heard for the lines after it, so words said in place of its own are shown too.
  const heardBy = lines.map((_, l) => written.map((w, i) => (w.line === l ? match[i]! : -1)).filter((j) => j >= 0));
  // Heard characters as text: a blank between two words of a spaced script.
  const spell = (chars: { char: string; word: number }[]) =>
    chars.map((c, k) => (k && c.word !== chars[k - 1]!.word && !UNSPACED.test(c.char) && !UNSPACED.test(chars[k - 1]!.char) ? ' ' : '') + c.char).join('');
  // The words heard from `from` up to `to` that no line holds, as an aside.
  const aside = (from: number, to: number): Aside | null => {
    const left = said.slice(from, to);
    return left.length ? { text: spell(left), at: round(left[0]!.start) } : null;
  };
  return lines.map((line, l) => {
    const own = written.map((w, i) => ({ ...w, i })).filter((w) => w.line === l);
    const first = own[0]?.i ?? 0;
    const last = own.at(-1)?.i ?? 0;
    const heardIn = own.filter((w) => same[w.i]).length;
    const from = Math.max(-1, ...heardBy.slice(0, l).flat()) + 1;
    const to = Math.min(m, ...heardBy.slice(l + 1).flat());
    // Where it was read otherwise: each run of its characters not heard as written, with what was heard in their place
    // and any heard between its own; the characters heard around it belong to no line, and are its asides.
    const changes: { written: string; heard: string }[] = [];
    let run: { written: { char: string; word: number }[]; heard: { char: string; word: number }[] } | null = null;
    let prev = -1;
    const close = () => {
      if (run) changes.push({ written: spell(run.written), heard: spell(run.heard) });
      run = null;
    };
    for (const c of own) {
      const j = match[c.i]!;
      if (j >= 0 && prev >= 0 && j > prev + 1) (run ??= { written: [], heard: [] }).heard.push(...said.slice(prev + 1, j));
      if (j >= 0 && same[c.i]) {
        close();
        prev = j;
        continue;
      }
      run ??= { written: [], heard: [] };
      run.written.push({ char: c.char, word: c.word });
      if (j >= 0) (run.heard.push(said[j]!), (prev = j));
    }
    close();
    const mine = heardBy[l]!;
    return {
      id: line.id,
      text: line.text,
      start: round(start[first]!),
      end: round(end[last]!),
      words: words[l]!.map((w, k) => {
        const chars = own.filter((c) => c.word === k);
        return { text: w.text, start: round(start[chars[0]!.i]!), end: round(end[chars.at(-1)!.i]!) };
      }),
      heard: own.length ? heardIn / own.length : 0,
      said: spell(said.slice(from, to)),
      changes,
      before: mine.length ? aside(from, mine[0]!) : null,
      after: mine.length ? aside(mine.at(-1)! + 1, to) : null,
    };
  });
}

const run = (ffmpeg: string, args: string[]) =>
  new Promise<void>((done, fail) =>
    execFile(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { timeout: 300_000, windowsHide: true }, (error, _out, stderr) =>
      error ? fail(new Error(`ffmpeg could not read the recording: ${String(stderr).trim().split('\n').pop() || error.message}`)) : done(),
    ),
  );

/** What importing a recording did. */
export interface RecordedFilm {
  lines: number;
  seconds: number;
  /** Characters of the script heard as written, 0 to 1, over the whole film. */
  heard: number;
  /** Who transcribed the take, and whether its transcript was the one kept from an earlier import (nothing paid). */
  transcriber: string;
  cached: boolean;
  /** The lines cut though read otherwise than written: their captions show the written words, timed by what was said. */
  changed: { id: string; changes: LineFit['changes'] }[];
  /** Words heard between the lines that no line holds, and so no clip. */
  asides: Aside[];
}

/**
 * The words heard in `file` through `setup`, in `language`, in CHUNK_SECONDS parts; kept in `cache` by the file's hash,
 * the transcriber and the language, so the same take is never paid for twice.
 */
export async function transcribed(
  file: string,
  setup: VoiceSetup,
  ffmpeg: string,
  cache: string,
  language: string,
  onStep: (text: string) => void = () => {},
  via?: PluginHost,
): Promise<{ heard: Word[]; cached: boolean }> {
  const hash = createHash('sha256').update(await readFile(file)).digest('hex');
  const transcript = join(cache, `${hash.slice(0, 32)}-${setup.kind}-${language}.json`);
  if (existsSync(transcript)) return { heard: JSON.parse(await readFile(transcript, 'utf8')) as Word[], cached: true };
  const seconds = await takeSeconds(ffmpeg, file);
  const work = await mkdtemp(join(tmpdir(), 'oms-recording-'));
  const heard: Word[] = [];
  try {
    for (let offset = 0; offset < seconds; offset += CHUNK_SECONDS) {
      onStep(`Transcribing ${Math.round(offset)}–${Math.round(Math.min(seconds, offset + CHUNK_SECONDS))} s of ${Math.round(seconds)} s`);
      const flac = join(work, 'part.flac');
      await run(ffmpeg, ['-y', '-ss', String(offset), '-t', String(CHUNK_SECONDS), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'flac', flac]);
      for (const word of await transcribe(setup, await readFile(flac), language, via))
        heard.push({ text: word.text, start: round(word.start + offset), end: round(word.end + offset) });
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  await mkdir(cache, { recursive: true });
  await writeFile(`${transcript}.partial`, JSON.stringify(heard));
  await rename(`${transcript}.partial`, transcript);
  return { heard, cached: false };
}

/**
 * The film's narration from `file`, one take of its lines in order: transcribed through `setup` (kept by the file's hash
 * in `cache`), matched to the lines, and cut into voice/ in the film's voice, which names a recording
 * (`recording:<name>`). A line heard less than HEARD_ENOUGH as written is said with what was heard, and nothing is
 * written.
 */
export async function voiceRecording(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  file: string,
  setup: VoiceSetup,
  ffmpeg: string,
  cache: string,
  onStep: (text: string) => void = () => {},
  via?: PluginHost,
): Promise<RecordedFilm> {
  if (!film.voice?.startsWith('recording:')) throw new Error(`A recording narrates a film whose voice names it: give its <Film> voice="recording:take"${film.voice ? ` instead of "${film.voice}"` : ''}.`);
  const lines = film.scenes.flatMap((scene) => scene.lines).filter((line) => line.text.trim() && captionWords(line.text).length);
  if (!lines.length) throw new Error('The film has no lines to match the recording to: write what each scene says as its <Line>s.');
  if (!existsSync(file)) throw new Error(`There is no recording at ${file}.`);
  const hash = createHash('sha256').update(await readFile(file)).digest('hex');
  const { heard, cached } = await transcribed(file, setup, ffmpeg, cache, languageOf(lines.map((line) => line.text).join('')), onStep, via);
  const fits = alignLines(lines, heard);
  const unheard = fits.filter((fit) => fit.heard < HEARD_ENOUGH);
  if (unheard.length)
    throw new Error(
      `The recording does not read ${unheard.length === 1 ? 'this line' : 'these lines'} as written, so nothing was cut:\n${unheard
        .map((fit) => `- ${fit.id}: written "${fit.text}", heard "${fit.said || '(nothing)'}" (${Math.round(fit.heard * 100)}% as written)`)
        .join('\n')}\nRecord ${unheard.length === 1 ? 'it' : 'them'} again as written, or write the lines as they were said.`,
    );
  // Each line cut a little wider than its words, never into its neighbours'.
  const folder = join(dir, VOICE_DIR);
  await mkdir(folder, { recursive: true });
  const narration: Narration = { voice: film.voice, lines: {} };
  let total = 0;
  for (const [i, fit] of fits.entries()) {
    onStep(`Cutting line ${i + 1} of ${fits.length}`);
    const from = Math.max(i ? (fits[i - 1]!.end + fit.start) / 2 : 0, fit.start - 0.12);
    const to = Math.min(i < fits.length - 1 ? (fit.end + fits[i + 1]!.start) / 2 : Infinity, fit.end + 0.2);
    const key = clipKey(film.voice, `take:${hash.slice(0, 16)}`, fit.text);
    narration.lines[fit.id] = key;
    await normalised(ffmpeg, file, join(folder, `${key}.partial.mp3`), [from, to]);
    await rename(join(folder, `${key}.partial.mp3`), join(folder, `${key}.mp3`));
    const seconds = await mediaSeconds(ffmpeg, join(folder, `${key}.mp3`));
    const clip: Clip = {
      text: fit.text,
      voice: film.voice,
      seconds,
      words: fit.words.map((w) => ({ text: w.text, start: round(Math.max(0, w.start - from)), end: round(Math.min(seconds, w.end - from)) })),
    };
    await writeFile(join(folder, `${key}.json`), `${JSON.stringify(clip, null, 2)}\n`);
    total += seconds;
  }
  await keepNarration(folder, narration);
  const characters = fits.reduce((sum, fit) => sum + captionWords(fit.text).reduce((n, w) => n + w.spoken.length, 0), 0);
  return {
    lines: fits.length,
    seconds: round(total),
    heard: fits.reduce((sum, fit) => sum + fit.heard * captionWords(fit.text).reduce((n, w) => n + w.spoken.length, 0), 0) / characters,
    transcriber: setup.kind,
    cached,
    changed: fits.filter((fit) => fit.changes.length).map((fit) => ({ id: fit.id, changes: fit.changes })),
    asides: [fits[0]!.before, ...fits.map((fit) => fit.after)].filter((a): a is Aside => a !== null),
  };
}

/** The files a line's clip may be in, in a folder of clips: named by the line's id. */
const CLIP_TYPES = ['.mp3', '.wav', '.m4a', '.flac'];

/**
 * The film's narration from clips made elsewhere, one a line, in `folder` as `<line id>.mp3` (or .wav, .m4a, .flac): a
 * voice the person makes with their own tools, already cut a line a clip, in its <Film voice="recording:…">. Nothing is
 * transcribed: each clip is levelled into voice/ as a spoken line's is, and its words are timed by their share of its
 * spoken characters. Every line must have its clip; a line whose clip is missing is named, and nothing is written.
 */
export async function voiceClips(dir: string, film: Pick<FilmInfo, 'scenes' | 'voice'>, folder: string, ffmpeg: string): Promise<{ lines: number; seconds: number }> {
  if (!film.voice?.startsWith('recording:')) throw new Error(`Clips narrate a film whose voice names them: give its <Film> voice="recording:take"${film.voice ? ` instead of "${film.voice}"` : ''}.`);
  const lines = film.scenes.flatMap((scene) => scene.lines).filter((line) => line.text.trim() && captionWords(line.text).length);
  if (!lines.length) throw new Error('The film has no lines to give the clips to: write what each scene says as its <Line>s.');
  const fileOf = (id: string) => CLIP_TYPES.map((type) => join(folder, `${id}${type}`)).find((file) => existsSync(file));
  const missing = lines.filter((line) => !fileOf(line.id));
  if (missing.length) throw new Error(`No clip in ${folder} for ${missing.map((line) => line.id).join(', ')}: name each line's clip by its id, as ${missing[0]!.id}.mp3.`);
  const voice = join(dir, VOICE_DIR);
  await mkdir(voice, { recursive: true });
  const narration: Narration = { voice: film.voice, lines: {} };
  let total = 0;
  for (const line of lines) {
    const file = fileOf(line.id)!;
    const key = clipKey(film.voice, `clip:${createHash('sha256').update(await readFile(file)).digest('hex').slice(0, 16)}`, line.text);
    narration.lines[line.id] = key;
    const seconds = existsSync(join(voice, `${key}.json`)) && existsSync(join(voice, `${key}.mp3`))
      ? (JSON.parse(await readFile(join(voice, `${key}.json`), 'utf8')) as Clip).seconds
      : await levelled(ffmpeg, file, voice, key, line.text, film.voice);
    total += seconds;
  }
  await keepNarration(voice, narration);
  return { lines: lines.length, seconds: round(total) };
}

/** One clip levelled into voice/ under `key`, its words timed by their share of its spoken characters; its length. */
async function levelled(ffmpeg: string, file: string, voice: string, key: string, text: string, by: string): Promise<number> {
  await normalised(ffmpeg, file, join(voice, `${key}.partial.mp3`));
  await rename(join(voice, `${key}.partial.mp3`), join(voice, `${key}.mp3`));
  const seconds = await mediaSeconds(ffmpeg, join(voice, `${key}.mp3`));
  const words = captionWords(text);
  const characters = words.reduce((n, w) => n + w.spoken.length, 0);
  let before = 0;
  const clip: Clip = {
    text,
    voice: by,
    seconds,
    words: words.map((w) => {
      const start = (seconds * before) / characters;
      before += w.spoken.length;
      return { text: w.text, start: round(start), end: round((seconds * before) / characters) };
    }),
  };
  await writeFile(join(voice, `${key}.json`), `${JSON.stringify(clip, null, 2)}\n`);
  return seconds;
}

// What a take's cleaning cuts as fillers (docs/tech/your-own-voice.md, "The audio pipeline"): sounds made while
// thinking that the line does not hold. Two ways to find one, measured against takes marked by hand before either is on
// by default (scripts/measure-fillers.mjs): a word the transcriber heard that is a filler, and a stretch between two
// heard words that holds voice but no word, since transcribers often leave fillers out of their words.

/** A filler's sound, by language: a word made only of these (or of one of them drawn out) is a filler. */
const FILLER_SOUNDS: Record<string, RegExp> = {
  zh: /^[啊呃额嗯唔哦噢诶欸哎呣]{1,3}$/u,
  en: /^(u+m+|u+h+|e+r+m*|a+h+|h+m+|m{2,}|m+h+m+)$/u,
};

/** The filler a heard word is, folded to its sound, or null; a language with no list has none. */
export function fillerOf(word: string, language: string): string | null {
  const sound = [...word].filter((c) => SPOKEN.test(c)).map(folded).join('');
  return sound && FILLER_SOUNDS[language]?.test(sound) ? sound : null;
}

/** A stretch of a take to cut, in seconds into it, and what was heard there (empty for a voiced gap). */
export interface Cut {
  start: number;
  end: number;
  heard: string;
}

/**
 * The fillers heard in a take of `text`: each heard word that is a filler, past as many of the same sound as the line
 * itself writes (a written 嗯 is the script's, and kept).
 */
export function heardFillers(text: string, heard: Word[], language: string): Cut[] {
  const written = new Map<string, number>();
  for (const word of captionWords(text)) {
    const sound = fillerOf(word.text, language);
    if (sound) written.set(sound, (written.get(sound) ?? 0) + 1);
  }
  const cuts: Cut[] = [];
  for (const word of heard) {
    const sound = fillerOf(word.text, language);
    if (!sound) continue;
    const left = written.get(sound) ?? 0;
    if (left) written.set(sound, left - 1);
    else cuts.push({ start: word.start, end: word.end, heard: word.text });
  }
  return cuts;
}

/** A stretch of voice between two heard words longer than this is taken for a filler no word holds. */
export const VOICED_GAP = 0.25;
/** How far a voiced stretch's cut keeps from the words and silences on either side. */
const GAP_MARGIN = 0.03;

/**
 * The stretches of voice between heard words (the gaps less the silences ffmpeg heard in them) longer than VOICED_GAP,
 * each cut a little inside the words and silences around it: "嗯……然后" loses its 嗯 and keeps its pause.
 */
export function voicedGaps(heard: Word[], silences: { start: number; end: number }[]): Cut[] {
  const words = [...heard].sort((a, b) => a.start - b.start);
  const quiet = [...silences].sort((a, b) => a.start - b.start);
  const cuts: Cut[] = [];
  for (let i = 1; i < words.length; i++) {
    const to = words[i]!.start;
    let from = words[i - 1]!.end;
    for (const s of [...quiet.filter((q) => q.end > from && q.start < to), { start: to, end: to }]) {
      const end = Math.min(s.start, to);
      if (end - from - 2 * GAP_MARGIN > VOICED_GAP) cuts.push({ start: round(from + GAP_MARGIN), end: round(end - GAP_MARGIN), heard: '' });
      from = Math.max(from, s.end);
      if (from >= to) break;
    }
  }
  return cuts;
}

/** Quieter than this for at least SILENT_FOR, a stretch of a take is silence. */
export const SILENCE_DB = -40;
const SILENT_FOR = 0.15;

/** Where ffmpeg hears silence in `file` (below `noise` dBFS for SILENT_FOR); a silence still open at its end ends there. */
export function silencesIn(ffmpeg: string, file: string, seconds: number, noise = SILENCE_DB): Promise<{ start: number; end: number }[]> {
  return new Promise((done, fail) =>
    execFile(
      ffmpeg,
      ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', `silencedetect=noise=${noise}dB:d=${SILENT_FOR}`, '-f', 'null', '-'],
      { timeout: 120_000, windowsHide: true },
      (error, _out, stderr) => {
        if (error) return fail(new Error(`ffmpeg could not read the take: ${String(stderr).trim().split('\n').pop() || error.message}`));
        done(silencesFrom(String(stderr), seconds));
      },
    ),
  );
}

/** The silences in what ffmpeg's silencedetect wrote. */
export function silencesFrom(log: string, seconds: number): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let open: number | null = null;
  for (const line of log.split('\n')) {
    const start = /silence_start: (-?[\d.]+)/.exec(line);
    const end = /silence_end: ([\d.]+)/.exec(line);
    if (start) open = Math.max(0, Number(start[1]));
    if (end && open !== null) {
      out.push({ start: open, end: Number(end[1]) });
      open = null;
    }
  }
  if (open !== null) out.push({ start: open, end: seconds });
  return out;
}

// A take: the person's own voice recorded in the Studio, a line at a time, for a film whose voice is a recording
// (`recording:<name>`). The renderer captures it (ADR 0052); everything after is here. The raw take is kept in
// .oms/takes/ by its hash and never changed; the line's clip is cut from it by `cleanTake`: its ends trimmed, and as
// .oms/voice.json asks, long pauses shortened, fillers cut and noise reduced, each cut kept with the clip so the person
// can put it back. A clip is named by the take and how it was cleaned, so another take or another cleaning is another
// clip. .oms/takes/takes.json says which takes each line has and which one it uses.

export const TAKES_DIR = 'takes';
const TAKES = 'takes.json';
const VOICE_SETTINGS = 'voice.json';
/** The largest take of one line: about five minutes of Opus at 256 kbit/s. */
export const MAX_TAKE = 10 * 1024 * 1024;
/** The largest take of a whole film: about an hour of Opus at 256 kbit/s. */
export const MAX_FILM_TAKE = 120 * 1024 * 1024;
/** What a take may be, as the renderer's MediaRecorder names it, and the extension it is kept under. */
const TAKE_TYPES: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav' };
const TAKE_MIME: Record<string, string> = { webm: 'audio/webm', ogg: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav' };
/** Speech is kept from this before its first sound to this after its last. */
const LEAD = 0.12;
const TAIL = 0.2;
/** A pause inside a line longer than this is shortened to PAUSE_KEPT, the cut in its middle. */
const LONG_PAUSE = 0.8;
const PAUSE_KEPT = 0.5;
/** Each kept stretch fades in and out over this, so a cut never clicks. */
const FADE = 0.015;
/** A kept stretch shorter than this is dropped with the cuts around it. */
const SHORTEST_KEPT = 0.05;

/** How a take is cleaned until the person says otherwise. Fillers: provisional until docs/tech/your-own-voice.md's measure. */
export const DEFAULT_CLEANING: Cleaning = { pauses: true, fillers: true, denoise: false };

export interface Take extends TakeView {
  ext: string;
  /** The start of each cut the person put back. */
  restored?: number[];
}

export interface Takes {
  lines: Record<string, { takes: Take[]; chosen?: string }>;
}

/** The kind of a take the renderer sends, or an error naming what it may be. */
export function takeExtension(type: unknown): string {
  const base = typeof type === 'string' ? type.split(';')[0]!.trim().toLowerCase() : '';
  const ext = TAKE_TYPES[base];
  if (!ext) throw new Error(`A take is ${Object.keys(TAKE_TYPES).join(', ')}, not ${typeof type === 'string' ? type : 'nothing'}.`);
  return ext;
}

/**
 * The span of a take that holds its speech, from where ffmpeg heard silence: from a little before the first sound to a
 * little after the last, within the take. Null when the take is silence throughout.
 */
export function speechSpan(silences: { start: number; end: number }[], seconds: number): [number, number] | null {
  let from = 0;
  let to = seconds;
  const quiet = [...silences].sort((a, b) => a.start - b.start);
  const first = quiet[0];
  if (first && first.start <= 0.05) from = first.end;
  const last = quiet.at(-1);
  if (last && last.end >= seconds - 0.05) to = Math.min(to, last.start);
  if (to - from < 0.1) return null;
  return [round(Math.max(0, from - LEAD)), round(Math.min(seconds, to + TAIL))];
}

/**
 * How long a take is: as its header says, or, for a recorder's WebM, whose header says nothing (MediaRecorder cannot go
 * back to write it), as far as it decodes.
 */
export async function takeSeconds(ffmpeg: string, file: string): Promise<number> {
  const header = await mediaSeconds(ffmpeg, file).catch(() => null);
  if (header !== null) return header;
  return new Promise((done, fail) =>
    execFile(ffmpeg, ['-hide_banner', '-i', file, '-vn', '-f', 'null', '-'], { timeout: 120_000, windowsHide: true }, (error, _out, stderr) => {
      const times = [...String(stderr).matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
      const last = times.at(-1);
      if (error || !last) return fail(new Error(`The take is no sound ffmpeg can read: ${String(stderr).trim().split('\n').pop() || error?.message}`));
      done(Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]));
    }),
  );
}

/** What a take's cleaning cuts and keeps, in the raw take's time. */
export interface CutPlan {
  /** Every cut found, those the person put back marked `restored`. */
  cuts: TakeCut[];
  /** What the clip is made of, in order. */
  kept: [number, number][];
}

/**
 * What to cut from a take of `text`: its ends, a little wide of its first and last word heard (or of its sound, when
 * nothing was heard); as `cleaning` asks, fillers (heard as words beyond those the line writes, or voice where no word
 * was heard) and the middle of long pauses; less the cuts starting at a time in `restored`. Null when it holds no speech.
 */
export function planCuts(input: {
  seconds: number;
  silences: { start: number; end: number }[];
  heard: Word[] | null;
  text: string;
  cleaning: Cleaning;
  restored?: number[];
}): CutPlan | null {
  const { seconds, silences, heard, text, cleaning } = input;
  const words = heard?.length ? [...heard].sort((a, b) => a.start - b.start) : null;
  const span: [number, number] | null = words
    ? [round(Math.max(0, words[0]!.start - LEAD)), round(Math.min(seconds, words.at(-1)!.end + TAIL))]
    : speechSpan(silences, seconds);
  if (!span) return null;
  const [from, to] = span;
  const inside: TakeCut[] = [];
  if (cleaning.fillers && words) {
    for (const cut of [...heardFillers(text, words, languageOf(text)), ...voicedGaps(words, silences)])
      if (cut.start >= from && cut.end <= to && cut.end > cut.start) inside.push({ at: round(cut.start), seconds: round(cut.end - cut.start), kind: 'filler', ...(cut.heard ? { heard: cut.heard } : {}) });
  }
  if (cleaning.pauses) {
    for (const quiet of silences) {
      const start = Math.max(quiet.start, from);
      const end = Math.min(quiet.end, to);
      if (end - start <= LONG_PAUSE || start <= from || end >= to) continue;
      const half = PAUSE_KEPT / 2;
      if (!inside.some((cut) => cut.at < end - half && cut.at + cut.seconds > start + half))
        inside.push({ at: round(start + half), seconds: round(end - start - PAUSE_KEPT), kind: 'pause' });
    }
  }
  const restored = new Set((input.restored ?? []).map((t) => Math.round(t * 1000)));
  const cuts: TakeCut[] = [
    ...(from > 0 ? [{ at: 0, seconds: from, kind: 'end' as const }] : []),
    ...inside.sort((a, b) => a.at - b.at).map((cut) => (restored.has(Math.round(cut.at * 1000)) ? { ...cut, restored: true } : cut)),
    ...(to < seconds ? [{ at: to, seconds: round(seconds - to), kind: 'end' as const }] : []),
  ];
  const kept: [number, number][] = [];
  let at = from;
  for (const cut of cuts) {
    if (cut.kind === 'end' || cut.restored) continue;
    if (cut.at - at >= SHORTEST_KEPT) kept.push([round(at), round(cut.at)]);
    at = Math.max(at, cut.at + cut.seconds);
  }
  if (to - at >= SHORTEST_KEPT) kept.push([round(at), round(to)]);
  return kept.length ? { cuts, kept } : null;
}

/** A time in the raw take as a time in its clip: what was kept before it, counted; a time cut lands where its cut is. */
export function clipTime(t: number, kept: [number, number][]): number {
  let clip = 0;
  for (const [start, end] of kept) {
    if (t <= start) break;
    clip += Math.min(t, end) - start;
  }
  return round(clip);
}

/**
 * The clip of a take: the kept stretches of `raw` (denoised first when asked, the floor taken for noise), each faded in
 * and out, joined and levelled as every clip is, into `out` as MP3.
 */
function cutClip(ffmpeg: string, raw: string, out: string, kept: [number, number][], denoise: boolean, floor?: number): Promise<void> {
  const nf = Math.min(-20, Math.max(-80, floor ?? -50));
  const parts = kept.map(([start, end], i) => {
    const length = end - start;
    return `[s${i}]atrim=start=${start.toFixed(3)}:end=${end.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=${FADE},afade=t=out:st=${Math.max(0, length - FADE).toFixed(3)}:d=${FADE}[k${i}]`;
  });
  const graph = [
    `[0:a]aformat=channel_layouts=mono,${denoise ? `afftdn=nr=12:nf=${nf},` : ''}asplit=${kept.length}${kept.map((_, i) => `[s${i}]`).join('')}`,
    ...parts,
    `${kept.map((_, i) => `[k${i}]`).join('')}concat=n=${kept.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11[out]`,
  ].join(';');
  return run(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', raw, '-filter_complex', graph, '-map', '[out]', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '128k', out]).catch((error: Error) => {
    throw new Error(`The take could not be cut: ${error.message}`);
  });
}

/** The cleaning as a clip key names it: `p1f1n0`, the words' source, and the cuts put back. */
function cleaningCode(cleaning: Cleaning, heard: boolean, restored: number[]): string {
  const flags = `p${+cleaning.pauses}f${+cleaning.fillers}n${+cleaning.denoise}${heard ? 'w' : ''}`;
  return restored.length ? `${flags}r${[...restored].sort((a, b) => a - b).map((t) => Math.round(t * 1000)).join(',')}` : flags;
}

/** What cleaning a take needs beyond the take: how, the room's floor, and who hears its words (none: no transcriber). */
export interface CleanOptions {
  cleaning: Cleaning;
  floor?: number;
  /** The words heard in a file, in the line's language; it throws why it could not. */
  hear: ((file: string, language: string) => Promise<Word[]>) | null;
}

/**
 * The clip of `take` of a line into voice/ (made only when that take, cleaned so, has none): its cuts planned from its
 * silences and, when a transcriber is set up, its words; the line's caption timed by the words heard, else by its
 * characters' share. A transcriber's failure leaves the take uncut of fillers and says why.
 */
export async function cleanTake(dir: string, voice: string, text: string, take: Take, ffmpeg: string, options: CleanOptions): Promise<{ key: string; done: Omit<TakeDone, 'line' | 'take'> }> {
  const raw = join(dir, STATE_DIR, TAKES_DIR, `${take.hash}.${take.ext}`);
  if (!existsSync(raw)) throw new Error(`The raw take ${take.hash.slice(0, 12)} is no longer in .oms/takes/: record the line again.`);
  const noise = options.floor !== undefined ? Math.min(-30, Math.max(-60, options.floor + 10)) : SILENCE_DB;
  const silences = await silencesIn(ffmpeg, raw, take.seconds, noise);
  let heard: Word[] | null = null;
  let warning: string | undefined;
  if (options.hear) {
    try {
      heard = await options.hear(raw, languageOf(text));
    } catch (error) {
      warning = `The take was not transcribed, so its fillers were left in: ${(error as Error).message}`;
    }
  }
  const fit = heard?.length ? alignLines([{ id: 'line', text }], heard)[0]! : null;
  const restored = take.restored ?? [];
  const plan = planCuts({ seconds: take.seconds, silences, heard: heard?.length ? heard : null, text, cleaning: options.cleaning, restored });
  if (!plan) throw new Error('The take is silent: check that the microphone is the one you speak into, and its level.');
  const folder = join(dir, VOICE_DIR);
  await mkdir(folder, { recursive: true });
  const key = clipKey(voice, `take:${take.hash.slice(0, 16)}:${cleaningCode(options.cleaning, !!fit, restored)}`, text);
  const heardShare = fit ? { heard: round(fit.heard), said: fit.said } : {};
  if (existsSync(join(folder, `${key}.json`)) && existsSync(join(folder, `${key}.mp3`))) {
    const clip = JSON.parse(await readFile(join(folder, `${key}.json`), 'utf8')) as Clip;
    return { key, done: { seconds: clip.seconds, cuts: clip.cuts ?? plan.cuts, ...heardShare, ...(warning ? { warning } : {}) } };
  }
  await cutClip(ffmpeg, raw, join(folder, `${key}.partial.mp3`), plan.kept, options.cleaning.denoise, options.floor);
  await rename(join(folder, `${key}.partial.mp3`), join(folder, `${key}.mp3`));
  const seconds = await mediaSeconds(ffmpeg, join(folder, `${key}.mp3`));
  const words = fit
    ? fit.words.map((w) => ({ text: w.text, start: clipTime(w.start, plan.kept), end: Math.min(seconds, clipTime(w.end, plan.kept)) }))
    : sharedWords(text, seconds);
  const clip: Clip = { text, voice, seconds, words, take: take.hash, cuts: plan.cuts };
  await writeFile(join(folder, `${key}.json`), `${JSON.stringify(clip, null, 2)}\n`);
  return { key, done: { seconds: round(seconds), cuts: plan.cuts, ...heardShare, ...(warning ? { warning } : {}) } };
}

/** A line's caption words timed by their share of its spoken characters over `seconds`. */
function sharedWords(text: string, seconds: number): Word[] {
  const words = captionWords(text);
  const total = words.reduce((n, w) => n + w.spoken.length, 0) || 1;
  let at = 0;
  return words.map((w) => {
    const start = at;
    at += (w.spoken.length / total) * seconds;
    return { text: w.text, start: round(start), end: round(at) };
  });
}

const takesFile = (dir: string) => join(dir, STATE_DIR, TAKES_DIR, TAKES);

/** The takes each line has, as .oms/takes/takes.json keeps them; none when there is no file. */
export async function readTakes(dir: string): Promise<Takes> {
  try {
    const value = JSON.parse(await readFile(takesFile(dir), 'utf8')) as Takes;
    return value && typeof value.lines === 'object' && value.lines ? value : { lines: {} };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { lines: {} };
    throw new Error(`.oms/takes/${TAKES} could not be read: ${(error as Error).message}`);
  }
}

async function writeWhole(file: string, data: string | Uint8Array): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.partial`, data);
  await rename(`${file}.partial`, file);
}

const writeTakes = (dir: string, takes: Takes) => writeWhole(takesFile(dir), `${JSON.stringify(takes, null, 2)}\n`);

/** How the film's takes are cleaned, as .oms/voice.json says; the defaults where it says nothing. */
export async function readCleaning(dir: string): Promise<Cleaning> {
  try {
    const value = JSON.parse(await readFile(join(dir, STATE_DIR, VOICE_SETTINGS), 'utf8')) as { cleaning?: Partial<Cleaning> };
    return { ...DEFAULT_CLEANING, ...pickCleaning(value?.cleaning ?? {}) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ...DEFAULT_CLEANING };
    throw new Error(`.oms/${VOICE_SETTINGS} could not be read: ${(error as Error).message}`);
  }
}

/** The cleaning's switches in `input`, each a boolean; anything else is refused. */
function pickCleaning(input: unknown): Partial<Cleaning> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid cleaning.');
  const out: Partial<Cleaning> = {};
  for (const [name, value] of Object.entries(input)) {
    if ((name !== 'pauses' && name !== 'fillers' && name !== 'denoise') || typeof value !== 'boolean') throw new Error('Invalid cleaning.');
    out[name] = value;
  }
  return out;
}

/** The film in the person's own voice, its line `lineId`, or an error saying why a take cannot be of it. */
function lineOf(film: Pick<FilmInfo, 'scenes' | 'voice'>, lineId: unknown): { voice: string; id: string; text: string } {
  if (!film.voice?.startsWith('recording:')) throw new Error(`A take is the narration of a film whose voice is the person's own: give its <Film> voice="recording:me"${film.voice ? ` instead of "${film.voice}"` : ''}.`);
  const line = film.scenes.flatMap((scene) => scene.lines).find((l) => l.id === lineId);
  if (!line || typeof lineId !== 'string') throw new Error('The take is of a line the film does not have: open the Voice view again.');
  if (!captionWords(line.text).length) throw new Error('That line has no words to record.');
  return { voice: film.voice, id: line.id, text: line.text };
}

/** Makes `key` the clip of line `id` in voice/lines.json, the other lines left as they are. */
async function useClip(dir: string, voice: string, id: string, key: string | null): Promise<void> {
  const before = await readNarration(dir);
  const narration: Narration = { voice, lines: before?.voice === voice ? { ...before.lines } : {} };
  if (key) narration.lines[id] = key;
  else delete narration.lines[id];
  const folder = join(dir, VOICE_DIR);
  await mkdir(folder, { recursive: true });
  await keepNarration(folder, narration);
}

/** The line's take `hash`, or an error saying it has none such. */
function takeOf(takes: Takes, id: string, hash: unknown): Take {
  const take = takes.lines[id]?.takes.find((t) => t.hash === hash);
  if (!take || typeof hash !== 'string') throw new Error('That take is not one of the line’s: open the Voice view again.');
  return take;
}

/** Makes `take` the line's chosen take and its clip, the transcript's findings kept with it. */
async function choose(dir: string, line: { voice: string; id: string; text: string }, takes: Takes, take: Take, ffmpeg: string, options: CleanOptions): Promise<TakeDone> {
  const { key, done } = await cleanTake(dir, line.voice, line.text, take, ffmpeg, options);
  if (done.heard !== undefined) Object.assign(take, { heard: done.heard, said: done.said });
  takes.lines[line.id]!.chosen = take.hash;
  await writeTakes(dir, takes);
  await useClip(dir, line.voice, line.id, key);
  return { line: line.id, take: take.hash, ...done };
}

/**
 * A take of the line `lineId` of `film` (whose voice names a recording): kept in .oms/takes/, listed in takes.json as the
 * line's chosen take, and cleaned into voice/ as the line's clip, the narration's other lines left as they are.
 */
export async function recordTake(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  lineId: unknown,
  audio: unknown,
  type: unknown,
  ffmpeg: string,
  options: CleanOptions,
  now: () => Date = () => new Date(),
): Promise<TakeDone> {
  const line = lineOf(film, lineId);
  if (!(audio instanceof Uint8Array) || !audio.length) throw new Error('The take holds no sound.');
  if (audio.length > MAX_TAKE) throw new Error(`A take of one line is at most ${MAX_TAKE / 1024 / 1024} MB: record it again, shorter.`);
  const ext = takeExtension(type);
  const hash = createHash('sha256').update(audio).digest('hex');
  const raw = join(dir, STATE_DIR, TAKES_DIR, `${hash}.${ext}`);
  if (!existsSync(raw)) await writeWhole(raw, audio);
  const takes = await readTakes(dir);
  const entry = (takes.lines[line.id] ??= { takes: [] });
  let take = entry.takes.find((t) => t.hash === hash);
  if (!take) {
    take = { hash, ext, at: now().toISOString(), seconds: round(await takeSeconds(ffmpeg, raw)), text: line.text };
    entry.takes.push(take);
  }
  return choose(dir, line, takes, take, ffmpeg, options);
}

/**
 * One take of the film's lines read in turn: kept whole in .oms/takes/ (and never changed), then each mark's stretch
 * decoded as a line's own take and made its clip as recordTake does. A line whose stretch cannot be made a take (silent,
 * say) is listed with why, and the others go on.
 */
export async function recordFilmTake(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  audio: unknown,
  type: unknown,
  marks: unknown,
  ffmpeg: string,
  options: CleanOptions,
  now: () => Date = () => new Date(),
): Promise<FilmTakeDone> {
  if (!film.voice?.startsWith('recording:')) throw new Error(`A take is the narration of a film whose voice is the person's own: give its <Film> voice="recording:me"${film.voice ? ` instead of "${film.voice}"` : ''}.`);
  if (!(audio instanceof Uint8Array) || !audio.length) throw new Error('The take holds no sound.');
  if (audio.length > MAX_FILM_TAKE) throw new Error(`A take of the film is at most ${MAX_FILM_TAKE / 1024 / 1024} MB: record it in parts.`);
  const ids = new Set(film.scenes.flatMap((scene) => scene.lines).map((line) => line.id));
  if (!Array.isArray(marks) || !marks.length || marks.length > ids.size) throw new Error('The take says nothing of where its lines were read.');
  let last = 0;
  for (const mark of marks as unknown[]) {
    const { line, start, end } = (mark ?? {}) as Record<string, unknown>;
    if (typeof line !== 'string' || !ids.has(line) || typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end) || start < last - 0.001 || end <= start)
      throw new Error('The take says where its lines were read in a way the Studio cannot use: record it again.');
    last = end;
  }
  const ext = takeExtension(type);
  const hash = createHash('sha256').update(audio).digest('hex');
  const raw = join(dir, STATE_DIR, TAKES_DIR, `${hash}.${ext}`);
  if (!existsSync(raw)) await writeWhole(raw, audio);
  const seconds = await takeSeconds(ffmpeg, raw);
  const work = await mkdtemp(join(tmpdir(), 'oms-film-take-'));
  const done: FilmTakeDone = { lines: [], failed: [] };
  try {
    for (const [i, mark] of (marks as { line: string; start: number; end: number }[]).entries()) {
      const part = join(work, `${i}.wav`);
      const from = Math.max(0, mark.start);
      const to = Math.min(seconds, mark.end);
      try {
        if (to - from < 0.1) throw new Error('The take is silent: check that the microphone is the one you speak into, and its level.');
        await run(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', raw, '-ss', from.toFixed(3), '-to', to.toFixed(3), '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', part]);
        done.lines.push(await recordTake(dir, film, mark.line, new Uint8Array(await readFile(part)), 'audio/wav', ffmpeg, options, now));
      } catch (error) {
        done.failed.push({ line: mark.line, reason: (error as Error).message });
      }
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  return done;
}

/** The line's clip made from another of its takes. */
export async function useTake(dir: string, film: Pick<FilmInfo, 'scenes' | 'voice'>, lineId: unknown, hash: unknown, ffmpeg: string, options: CleanOptions): Promise<TakeDone> {
  const line = lineOf(film, lineId);
  const takes = await readTakes(dir);
  return choose(dir, line, takes, takeOf(takes, line.id, hash), ffmpeg, options);
}

/** A cut of a take put back (or taken out again); when the take is the line's, its clip made again. */
export async function restoreCut(dir: string, film: Pick<FilmInfo, 'scenes' | 'voice'>, lineId: unknown, hash: unknown, at: unknown, restored: unknown, ffmpeg: string, options: CleanOptions): Promise<TakeDone | null> {
  const line = lineOf(film, lineId);
  if (typeof at !== 'number' || !Number.isFinite(at) || typeof restored !== 'boolean') throw new Error('Name a cut of the take, and whether it is put back.');
  const takes = await readTakes(dir);
  const take = takeOf(takes, line.id, hash);
  const others = (take.restored ?? []).filter((t) => Math.round(t * 1000) !== Math.round(at * 1000));
  take.restored = restored ? [...others, round(at)].sort((a, b) => a - b) : others;
  if (!take.restored.length) delete take.restored;
  if (takes.lines[line.id]!.chosen !== take.hash) {
    await writeTakes(dir, takes);
    return null;
  }
  return choose(dir, line, takes, take, ffmpeg, options);
}

/**
 * The take dropped from the line's list, its raw file left in .oms/takes/ (the Studio never deletes a person's take);
 * when it was the line's, the line's latest other take is made its clip, or the line has none.
 */
export async function discardTake(dir: string, film: Pick<FilmInfo, 'scenes' | 'voice'>, lineId: unknown, hash: unknown, ffmpeg: string, options: CleanOptions): Promise<void> {
  const line = lineOf(film, lineId);
  const takes = await readTakes(dir);
  const take = takeOf(takes, line.id, hash);
  const entry = takes.lines[line.id]!;
  entry.takes = entry.takes.filter((t) => t !== take);
  if (entry.chosen !== take.hash) return writeTakes(dir, takes);
  const latest = entry.takes.at(-1);
  if (latest) {
    await choose(dir, line, takes, latest, ffmpeg, options);
    return;
  }
  delete entry.chosen;
  await writeTakes(dir, takes);
  await useClip(dir, line.voice, line.id, null);
}

/** Where a take of a line is kept, for the person to see it: only a take takes.json lists. */
export async function takeFile(dir: string, lineId: unknown, hash: unknown): Promise<{ file: string; ext: string }> {
  if (typeof lineId !== 'string') throw new Error('That take is not one of the line’s: open the Voice view again.');
  const take = takeOf(await readTakes(dir), lineId, hash);
  return { file: join(dir, STATE_DIR, TAKES_DIR, `${take.hash}.${take.ext}`), ext: take.ext };
}

/** A take to hear, as a data URL: as it was recorded, or as the line's clip when it is the chosen take. */
export async function takeAudio(dir: string, lineId: unknown, hash: unknown, version: unknown): Promise<string> {
  const { file, ext } = await takeFile(dir, lineId, hash);
  if (version === 'raw') return `data:${TAKE_MIME[ext] ?? 'application/octet-stream'};base64,${(await readFile(file)).toString('base64')}`;
  if (version !== 'clean') throw new Error('Hear a take raw or clean.');
  const narration = await readNarration(dir);
  const key = narration?.lines[lineId as string];
  const clip = key ? (JSON.parse(await readFile(join(dir, VOICE_DIR, `${key}.json`), 'utf8')) as Clip) : null;
  if (!key || clip?.take !== hash) throw new Error('Only the line’s chosen take has a cleaned clip: use it first.');
  return `data:audio/mpeg;base64,${(await readFile(join(dir, VOICE_DIR, `${key}.mp3`))).toString('base64')}`;
}

/** Each line of the film with its takes, its chosen take, and what that take's clip cut. */
export async function lineTakes(dir: string, film: Pick<FilmInfo, 'scenes'>): Promise<LineTakes[]> {
  const takes = await readTakes(dir);
  const narration = await readNarration(dir);
  const out: LineTakes[] = [];
  for (const line of film.scenes.flatMap((scene) => scene.lines)) {
    const entry = takes.lines[line.id];
    if (!entry?.takes.length) continue;
    let cuts: TakeCut[] = [];
    const key = narration?.lines[line.id];
    if (key && entry.chosen) {
      try {
        const clip = JSON.parse(await readFile(join(dir, VOICE_DIR, `${key}.json`), 'utf8')) as Clip;
        if (clip.take === entry.chosen) cuts = clip.cuts ?? [];
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    out.push({
      line: line.id,
      takes: entry.takes.map(({ hash, at, seconds, text, heard, said }) => ({ hash, at, seconds, text, ...(heard !== undefined ? { heard, said } : {}) })),
      chosen: entry.chosen ?? null,
      cuts,
    });
  }
  return out;
}

/**
 * How the film's takes are cleaned, changed and kept in .oms/voice.json; every line's chosen take cut again from its raw
 * file (a line whose take cannot be is left as it was, and the first such failure thrown once the rest are done).
 */
export async function setCleaning(dir: string, film: Pick<FilmInfo, 'scenes' | 'voice'>, input: unknown, ffmpeg: string, options: Omit<CleanOptions, 'cleaning'>): Promise<Cleaning> {
  const cleaning = { ...(await readCleaning(dir)), ...pickCleaning(input) };
  const file = join(dir, STATE_DIR, VOICE_SETTINGS);
  let kept: Record<string, unknown> = {};
  try {
    kept = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`.oms/${VOICE_SETTINGS} could not be read: ${(error as Error).message}`);
  }
  await writeWhole(file, `${JSON.stringify({ ...kept, cleaning }, null, 2)}\n`);
  if (!film.voice?.startsWith('recording:')) return cleaning;
  const takes = await readTakes(dir);
  let failed: Error | null = null;
  for (const line of film.scenes.flatMap((scene) => scene.lines)) {
    const take = takes.lines[line.id]?.takes.find((t) => t.hash === takes.lines[line.id]!.chosen);
    if (!take) continue;
    try {
      await choose(dir, lineOf(film, line.id), takes, take, ffmpeg, { ...options, cleaning });
    } catch (error) {
      failed ??= error as Error;
    }
  }
  if (failed) throw failed;
  return cleaning;
}

/** A room measured louder than this, in dBFS, is noisy enough for its takes to want denoising. */
const NOISY_ROOM = -50;
/** Quieter than this, a microphone gave next to nothing: muted, or not the one spoken into. */
const DEAD_ROOM = -90;
/** A peak louder than this while measuring silence was a sound, not the room. */
const LOUD_PEAK = -20;
/** The longest room measure kept: about thirty seconds of Opus. */
const MAX_ROOM = 2 * 1024 * 1024;

/** The mean and peak level of a recording, in dBFS, as ffmpeg's volumedetect hears them. */
function levelsOf(ffmpeg: string, file: string): Promise<{ mean: number; peak: number }> {
  return new Promise((done, fail) =>
    execFile(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 60_000, windowsHide: true }, (error, _out, stderr) => {
      const text = String(stderr);
      const mean = /mean_volume: (-?[\d.]+|-inf) dB/.exec(text);
      const peak = /max_volume: (-?[\d.]+|-inf) dB/.exec(text);
      if (error || !mean || !peak) return fail(new Error(`The room's sound could not be read: ${text.trim().split('\n').pop() || error?.message}`));
      const value = (match: RegExpExecArray) => (match[1] === '-inf' ? -120 : Math.max(-120, Number(match[1])));
      done({ mean: value(mean), peak: value(peak) });
    }),
  );
}

/**
 * Five seconds or so of a room's silence from the microphone: its floor (the mean level, in dBFS), and what it says to
 * do. The recording is read from a temporary folder and not kept.
 */
export async function measureRoom(audio: unknown, type: unknown, ffmpeg: string): Promise<RoomMeasure> {
  if (!(audio instanceof Uint8Array) || !audio.length) throw new Error('The room was not heard: the microphone gave no sound.');
  if (audio.length > MAX_ROOM) throw new Error('Measure the room for five seconds, not longer.');
  const ext = takeExtension(type);
  const folder = await mkdtemp(join(tmpdir(), 'oms-room-'));
  try {
    const file = join(folder, `room.${ext}`);
    await writeFile(file, audio);
    const { mean, peak } = await levelsOf(ffmpeg, file);
    const floor = Math.round(mean * 10) / 10;
    const warnings: string[] = [];
    if (floor <= DEAD_ROOM) warnings.push('The microphone gave next to nothing: check that it is not muted and is the one you speak into.');
    else if (floor > NOISY_ROOM) warnings.push('The room is noisy: turn on Reduce noise, or record somewhere quieter.');
    if (peak > LOUD_PEAK) warnings.push('Something loud was heard while measuring: measure again in silence.');
    return { floor, warnings };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
