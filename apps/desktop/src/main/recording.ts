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
import { join } from 'node:path';
import type { TakeDone } from '../shared/api';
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
  const language = languageOf(lines.map((line) => line.text).join(''));
  const transcript = join(cache, `${hash.slice(0, 32)}-${setup.kind}-${language}.json`);
  let heard: Word[];
  const cached = existsSync(transcript);
  if (cached) heard = JSON.parse(await readFile(transcript, 'utf8')) as Word[];
  else {
    const seconds = await mediaSeconds(ffmpeg, file);
    const work = await mkdtemp(join(tmpdir(), 'oms-recording-'));
    heard = [];
    try {
      for (let offset = 0; offset < seconds; offset += CHUNK_SECONDS) {
        onStep(`Transcribing ${Math.round(offset)}–${Math.round(Math.min(seconds, offset + CHUNK_SECONDS))} s of ${Math.round(seconds)} s`);
        const flac = join(work, 'part.flac');
        await run(ffmpeg, ['-ss', String(offset), '-t', String(CHUNK_SECONDS), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'flac', flac]);
        for (const word of await transcribe(setup, await readFile(flac), language, via))
          heard.push({ text: word.text, start: round(word.start + offset), end: round(word.end + offset) });
      }
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    await mkdir(cache, { recursive: true });
    await writeFile(`${transcript}.partial`, JSON.stringify(heard));
    await rename(`${transcript}.partial`, transcript);
  }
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

/**
 * One clip levelled into voice/ under `key` (the whole of `file`, or `span` of it in seconds), its words timed by their
 * share of its spoken characters; its length.
 */
async function levelled(ffmpeg: string, file: string, voice: string, key: string, text: string, by: string, span?: [number, number]): Promise<number> {
  await normalised(ffmpeg, file, join(voice, `${key}.partial.mp3`), span);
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

/** Where ffmpeg hears silence in `file` (below SILENCE_DB for SILENT_FOR); a silence still open at its end ends there. */
export function silencesIn(ffmpeg: string, file: string, seconds: number): Promise<{ start: number; end: number }[]> {
  return new Promise((done, fail) =>
    execFile(
      ffmpeg,
      ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', `silencedetect=noise=${SILENCE_DB}dB:d=${SILENT_FOR}`, '-f', 'null', '-'],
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
// (`recording:<name>`). The renderer captures it (the main window may use the microphone, audio only); everything after
// is here. The raw take is kept in .oms/takes/ by its hash and never changed; the line's clip is cut from it a little
// wide of its speech, levelled as every clip is, and named by the take and how it was cleaned, so another take or
// another cleaning is another clip. .oms/takes/takes.json says which takes each line has and which one it uses.

export const TAKES_DIR = 'takes';
const TAKES = 'takes.json';
/** The largest take of one line: about five minutes of Opus at 256 kbit/s. */
export const MAX_TAKE = 10 * 1024 * 1024;
/** What a take may be, as the renderer's MediaRecorder names it, and the extension it is kept under. */
const TAKE_TYPES: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav' };
/** How a take is cleaned, as its clip's key names it: today its ends trimmed at a fixed level. */
const CLEANING = 'e1';
/** Speech is kept from this before its first sound to this after its last. */
const LEAD = 0.12;
const TAIL = 0.2;

export interface Take {
  hash: string;
  ext: string;
  /** When it was taken (ISO). */
  at: string;
  /** Its whole length, in seconds. */
  seconds: number;
  /** The line's words when it was taken: a line written otherwise since shows its take as old. */
  text: string;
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
  await writeFile(`${file}.partial`, data);
  await rename(`${file}.partial`, file);
}

/**
 * A take of the line `lineId` of `film` (whose voice names a recording): kept in .oms/takes/, listed in takes.json as the
 * line's chosen take, cut to its speech and levelled into voice/ as the line's clip, and the narration's other lines
 * left as they are.
 */
export async function recordTake(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  lineId: unknown,
  audio: unknown,
  type: unknown,
  ffmpeg: string,
  now: () => Date = () => new Date(),
): Promise<TakeDone> {
  if (!film.voice?.startsWith('recording:')) throw new Error(`A take is the narration of a film whose voice is the person's own: give its <Film> voice="recording:me"${film.voice ? ` instead of "${film.voice}"` : ''}.`);
  const line = film.scenes.flatMap((scene) => scene.lines).find((l) => l.id === lineId);
  if (!line || typeof lineId !== 'string') throw new Error('The take is of a line the film does not have: open the Voice view again.');
  if (!captionWords(line.text).length) throw new Error('That line has no words to record.');
  if (!(audio instanceof Uint8Array) || !audio.length) throw new Error('The take holds no sound.');
  if (audio.length > MAX_TAKE) throw new Error(`A take of one line is at most ${MAX_TAKE / 1024 / 1024} MB: record it again, shorter.`);
  const ext = takeExtension(type);
  const hash = createHash('sha256').update(audio).digest('hex');
  const folder = join(dir, STATE_DIR, TAKES_DIR);
  await mkdir(folder, { recursive: true });
  const raw = join(folder, `${hash}.${ext}`);
  if (!existsSync(raw)) await writeWhole(raw, audio);
  const whole = await takeSeconds(ffmpeg, raw);
  const span = speechSpan(await silencesIn(ffmpeg, raw, whole), whole);
  if (!span) throw new Error('The take is silent: check that the microphone is the one you speak into, and its level.');

  const voice = join(dir, VOICE_DIR);
  await mkdir(voice, { recursive: true });
  const key = clipKey(film.voice, `take:${hash.slice(0, 16)}:${CLEANING}`, line.text);
  const seconds = existsSync(join(voice, `${key}.json`)) && existsSync(join(voice, `${key}.mp3`))
    ? (JSON.parse(await readFile(join(voice, `${key}.json`), 'utf8')) as Clip).seconds
    : await levelled(ffmpeg, raw, voice, key, line.text, film.voice, span);

  const takes = await readTakes(dir);
  const entry = takes.lines[lineId] ?? { takes: [] };
  if (!entry.takes.some((t) => t.hash === hash)) entry.takes.push({ hash, ext, at: now().toISOString(), seconds: round(whole), text: line.text });
  entry.chosen = hash;
  takes.lines[lineId] = entry;
  await writeWhole(takesFile(dir), `${JSON.stringify(takes, null, 2)}\n`);

  const before = await readNarration(dir);
  const narration: Narration = { voice: film.voice, lines: before?.voice === film.voice ? { ...before.lines } : {} };
  narration.lines[lineId] = key;
  await keepNarration(voice, narration);
  return { line: lineId, take: hash, seconds: round(seconds) };
}
