// A narration in the person's own voice: each line a take, recorded in the Studio a line at a time or the film in one
// take, or imported (one recording of the film, transcribed and matched to its lines character by character, or a
// folder of clips a line). Every take is kept as it came in .oms/takes/ and cleaned the same way into a clip in voice/,
// as a spoken narration's are (narration.ts): its ends, its fillers and its long pauses cut. A line's words keep the
// script's own text, each timed by the characters heard for it, so a caption shows what was written; a line read
// otherwise is marked so, and anything said between the lines is said too.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import type { Cleaning, ClipsDone, FilmTakeDone, VoicedFilm, LineMark, LineTakes, RecordedFilm, RoomMeasure, TakeCut, TakeDone, TakeView } from '../shared/api';
import type { FilmInfo } from '../shared/preview';
import { mediaSeconds } from './film/mix';
import { type Clip, type Narration, type VoiceRequest, VOICE_DIR, clipKey, keepNarration, planClips, readNarration, sayLine, selectedLines, speakClip, voiceOf } from './narration';
import { STATE_DIR } from './project';
import type { PluginHost } from './plugins/bridge';
import { type Speech, type SpeechPart, type VoiceSetup, type Word, transcribe } from './voice';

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

export type { RecordedFilm };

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

/** The audio files an imported take or clip may be, by extension, as the type a take is kept as. */
export const IMPORT_TYPES: Record<string, string> = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.webm': 'audio/webm' };

/** An audio file the person chose, read whole when it is a kind and size a take may be. */
export async function importedAudio(file: string, most: number): Promise<{ audio: Uint8Array; type: string }> {
  const type = IMPORT_TYPES[extname(file).toLowerCase()];
  if (!type) throw new Error(`An imported recording is ${Object.keys(IMPORT_TYPES).join(', ')}, not ${basename(file)}.`);
  const size = (await stat(file).catch(() => null))?.size;
  if (size === undefined) throw new Error(`There is no recording at ${file}.`);
  if (size > most) throw new Error(`${basename(file)} is over ${most / 1024 / 1024} MB: import it in parts.`);
  return { audio: new Uint8Array(await readFile(file)), type };
}

/** The lines of a film that say something, or an error when its voice names no recording or it has none. */
function spokenLines(film: Pick<FilmInfo, 'scenes' | 'voice'>) {
  if (!film.voice?.startsWith('recording:')) throw new Error(`A recording narrates a film whose voice is the person's own: give its <Film> voice="recording:me"${film.voice ? ` instead of "${film.voice}"` : ''}.`);
  const lines = film.scenes.flatMap((scene) => scene.lines).filter((line) => line.text.trim() && captionWords(line.text).length);
  if (!lines.length) throw new Error('The film has no lines to give the recording to: write what each scene says as its <Line>s.');
  return lines;
}

/** How far past its first and last word a line's stretch of a whole take reaches, short of its neighbours'. */
const LINE_REACH = 0.6;

/**
 * The film's narration from `file`, a recording of its lines read in turn made elsewhere: kept whole in .oms/takes/,
 * transcribed through `setup` (kept by the file's hash in `cache`), matched to the lines, and each line's stretch made its
 * take and cleaned as a recorded line's is, by the words heard in it. A line not heard at all is listed with what was
 * heard, and the others go on; a line read otherwise is cut and marked so.
 */
export async function voiceRecording(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  file: string,
  setup: VoiceSetup,
  ffmpeg: string,
  cache: string,
  options: Omit<CleanOptions, 'hear'>,
  onStep: (text: string) => void = () => {},
  via?: PluginHost,
  now: () => Date = () => new Date(),
): Promise<RecordedFilm> {
  const lines = spokenLines(film);
  const { audio, type } = await importedAudio(file, MAX_FILM_TAKE);
  const { raw, seconds } = await keepWhole(dir, audio, type, ffmpeg);
  const { heard, cached } = await transcribed(raw, setup, ffmpeg, cache, languageOf(lines.map((line) => line.text).join('')), onStep, via);
  const fits = alignLines(lines, heard);
  const read = fits.filter((fit) => fit.heard > 0 && fit.words.length);
  if (!read.length) throw new Error(`None of the film's lines was heard in ${basename(file)}: is it a reading of this film's script?`);
  const marks = read.map((fit, i) => {
    const before = read[i - 1];
    const after = read[i + 1];
    return {
      line: fit.id,
      start: round(Math.max(before ? (before.end + fit.start) / 2 : 0, fit.start - LINE_REACH)),
      end: round(Math.min(after ? (fit.end + after.start) / 2 : seconds, fit.end + LINE_REACH)),
    };
  });
  const done = await takeLines(dir, film, raw, seconds, marks, ffmpeg, (mark, i) => {
    onStep(`Cleaning line ${i + 1} of ${marks.length}`);
    const words = heard
      .filter((w) => (w.start + w.end) / 2 >= mark.start && (w.start + w.end) / 2 <= mark.end)
      .map((w) => ({ text: w.text, start: round(Math.max(0, w.start - mark.start)), end: round(Math.min(mark.end, w.end) - mark.start) }));
    return { ...options, hear: async () => words };
  }, now);
  const characters = (fit: LineFit) => captionWords(fit.text).reduce((n, w) => n + w.spoken.length, 0);
  return {
    lines: done.lines,
    failed: [
      ...fits.filter((fit) => !read.includes(fit)).map((fit) => ({ line: fit.id, reason: `Not heard in the recording: heard “${fit.said || '…'}” where it should be.` })),
      ...done.failed,
    ],
    heard: round(fits.reduce((sum, fit) => sum + fit.heard * characters(fit), 0) / fits.reduce((sum, fit) => sum + characters(fit), 0)),
    transcriber: setup.kind,
    cached,
    changed: read.filter((fit) => fit.changes.length).map((fit) => ({ id: fit.id, changes: fit.changes })),
    asides: [fits[0]!.before, ...fits.map((fit) => fit.after)].filter((a): a is Aside => a !== null),
  };
}

/** The files a line's clip may be in, in a folder of clips: named by the line's id. */
const CLIP_TYPES = Object.keys(IMPORT_TYPES);

/**
 * The film's narration from clips made elsewhere, one a line, in `folder` as `<line id>.mp3` (or another of
 * IMPORT_TYPES): each made the line's take and cleaned as a recorded line's is. A line with no clip keeps what it had
 * and is listed as missing; a clip that cannot be a take is listed with why; a folder with no line's clip is an error.
 */
export async function voiceClips(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  folder: string,
  ffmpeg: string,
  options: CleanOptions,
  now: () => Date = () => new Date(),
): Promise<ClipsDone> {
  const lines = spokenLines(film);
  const fileOf = (id: string) => CLIP_TYPES.map((type) => join(folder, `${id}${type}`)).find((file) => existsSync(file));
  if (!lines.some((line) => fileOf(line.id))) throw new Error(`No clip in ${folder} is named for a line of the film: name each line's clip by its id, as ${lines[0]!.id}.mp3.`);
  const done: ClipsDone = { lines: [], failed: [], missing: [] };
  for (const line of lines) {
    const file = fileOf(line.id);
    if (!file) {
      done.missing.push(line.id);
      continue;
    }
    try {
      const { audio, type } = await importedAudio(file, MAX_FILM_TAKE);
      done.lines.push(await addTake(dir, film, line.id, audio, type, ffmpeg, options, now));
    } catch (error) {
      done.failed.push({ line: line.id, reason: (error as Error).message });
    }
  }
  return done;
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
// (`recording:<name>`). The renderer captures it (ADR 0057); everything after is here. The raw take is kept in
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
const TAKE_TYPES: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/flac': 'flac' };
const TAKE_MIME: Record<string, string> = Object.fromEntries(Object.entries(TAKE_TYPES).map(([type, ext]) => [ext, type]));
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

/** .oms/voice.json with `change` written over it, the rest kept. */
async function changeVoiceSettings(dir: string, change: Record<string, unknown>): Promise<void> {
  const file = join(dir, STATE_DIR, VOICE_SETTINGS);
  let kept: Record<string, unknown> = {};
  try {
    kept = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(`.oms/${VOICE_SETTINGS} could not be read: ${(error as Error).message}`);
  }
  await writeWhole(file, `${JSON.stringify({ ...kept, ...change }, null, 2)}\n`);
}

/** The clone that fills the film's lines with no usable take, as .oms/voice.json's `fill` names it; null when none does. */
export async function readFill(dir: string): Promise<string | null> {
  try {
    const value = JSON.parse(await readFile(join(dir, STATE_DIR, VOICE_SETTINGS), 'utf8')) as { fill?: unknown };
    return typeof value?.fill === 'string' && value.fill ? value.fill : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error(`.oms/${VOICE_SETTINGS} could not be read: ${(error as Error).message}`);
  }
}

/**
 * The lines of a recording film with words and no usable take (none chosen, or one of other words) spoken by the clone
 * `clone` (`provider:voice id`) into voice/, each clip the film's voice and `by` the clone, and made its line's clip;
 * `which` narrows them to some line ids. A line recorded is never filled over, and a take recorded later replaces a
 * fill. The clone is kept as the film's `fill`. A fill already spoken in that clone with those words is kept.
 */
export async function fillLines(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  which: unknown,
  clone: string,
  setupFor: (kind: string) => Promise<VoiceSetup>,
  ffmpeg: string,
  onLine: (done: number, of: number) => void = () => {},
  speech?: (setup: VoiceSetup, voice: string, text: string, parts: SpeechPart[]) => Promise<Speech>,
  request?: VoiceRequest,
): Promise<VoicedFilm> {
  const asked = selectedLines(spokenLines(film), request ? request.lines : which);
  const { kind, name } = voiceOf(clone);
  const takes = await readTakes(dir);
  const usable = (line: { id: string; text: string }) => takes.lines[line.id]?.takes.some((t) => t.hash === takes.lines[line.id]!.chosen && t.text === line.text);
  const targets = asked.filter((line) => !usable(line));
  const outcome: VoicedFilm = { spoken: 0, kept: 0, characters: 0, seconds: 0, misread: [], recorded: asked.length - targets.length };
  if (!targets.length) {
    if (!request) await changeVoiceSettings(dir, { fill: clone });
    return outcome;
  }
  const setup = await setupFor(kind);
  const folder = join(dir, VOICE_DIR);
  const clips = await planClips(folder, targets, film.voice!, `fill:${clone}`, request, clone);
  if (request) {
    const latest = await readTakes(dir);
    if (targets.some(({ id }) => latest.lines[id]?.chosen !== takes.lines[id]?.chosen)) {
      throw new Error('The selected recording changed while awaiting approval. Check the takes before filling gaps.');
    }
  }
  await changeVoiceSettings(dir, { fill: clone });
  await mkdir(folder, { recursive: true });
  const before = await readNarration(dir);
  const narration: Narration = { voice: film.voice!, lines: before?.voice === film.voice ? { ...before.lines } : {} };
  const say = speech ?? ((s: VoiceSetup, voice: string, text: string, parts: SpeechPart[]) => sayLine(kind, s, voice, text, parts, ffmpeg, folder, request?.signal));
  for (const [i, { line, key, said, speak }] of clips.entries()) {
    request?.signal?.throwIfAborted();
    if (!speak) outcome.kept++;
    else await speakClip(folder, key, line, film.voice!, (parts) => say(setup, name, said, parts), ffmpeg, outcome, clone);
    narration.lines[line.id] = key;
    // Save each fill, but keep clips planned for later lines until all replacements are mapped.
    await keepNarration(folder, narration, i + 1 === clips.length);
    onLine(i + 1, targets.length);
  }
  return outcome;
}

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
  if (!(audio instanceof Uint8Array) || !audio.length) throw new Error('The take holds no sound.');
  if (audio.length > MAX_TAKE) throw new Error(`A take of one line is at most ${MAX_TAKE / 1024 / 1024} MB: record it again, shorter.`);
  return addTake(dir, film, lineId, audio, type, ffmpeg, options, now);
}

/** `audio` kept as a take of the line `lineId` and made its chosen take, as recordTake does, whatever its size. */
async function addTake(dir: string, film: Pick<FilmInfo, 'scenes' | 'voice'>, lineId: unknown, audio: Uint8Array, type: unknown, ffmpeg: string, options: CleanOptions, now: () => Date): Promise<TakeDone> {
  const line = lineOf(film, lineId);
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
  const { raw, seconds } = await keepWhole(dir, audio, type, ffmpeg);
  return takeLines(dir, film, raw, seconds, marks as LineMark[], ffmpeg, () => options, now);
}

/** A whole take kept in .oms/takes/ by its hash (and never changed), with its length. */
async function keepWhole(dir: string, audio: Uint8Array, type: unknown, ffmpeg: string): Promise<{ raw: string; seconds: number }> {
  const ext = takeExtension(type);
  const hash = createHash('sha256').update(audio).digest('hex');
  const raw = join(dir, STATE_DIR, TAKES_DIR, `${hash}.${ext}`);
  if (!existsSync(raw)) await writeWhole(raw, audio);
  return { raw, seconds: await takeSeconds(ffmpeg, raw) };
}

/**
 * Each mark's stretch of the whole take `raw` decoded as its line's own take and made its clip, cleaned by `optionsOf`
 * the mark; a line whose stretch cannot be made a take (silent, say) is listed with why, and the others go on.
 */
async function takeLines(
  dir: string,
  film: Pick<FilmInfo, 'scenes' | 'voice'>,
  raw: string,
  seconds: number,
  marks: LineMark[],
  ffmpeg: string,
  optionsOf: (mark: LineMark, i: number) => CleanOptions,
  now: () => Date,
): Promise<FilmTakeDone> {
  const work = await mkdtemp(join(tmpdir(), 'oms-film-take-'));
  const done: FilmTakeDone = { lines: [], failed: [] };
  try {
    for (const [i, mark] of marks.entries()) {
      const part = join(work, `${i}.wav`);
      const from = Math.max(0, mark.start);
      const to = Math.min(seconds, mark.end);
      try {
        if (to - from < 0.1) throw new Error('The take is silent: check that the microphone is the one you speak into, and its level.');
        await run(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-i', raw, '-ss', from.toFixed(3), '-to', to.toFixed(3), '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', part]);
        done.lines.push(await addTake(dir, film, mark.line, new Uint8Array(await readFile(part)), 'audio/wav', ffmpeg, optionsOf(mark, i), now));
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
    const key = narration?.lines[line.id];
    let clip: Clip | null = null;
    if (key) {
      try {
        clip = JSON.parse(await readFile(join(dir, VOICE_DIR, `${key}.json`), 'utf8')) as Clip;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    // A line spoken by a clone in a recording film is filled, until a take of it is recorded.
    const filled = clip?.by && clip.text === line.text ? clip.by : undefined;
    if (!entry?.takes.length && !filled) continue;
    out.push({
      line: line.id,
      takes: (entry?.takes ?? []).map(({ hash, at, seconds, text, heard, said }) => ({ hash, at, seconds, text, ...(heard !== undefined ? { heard, said } : {}) })),
      chosen: entry?.chosen ?? null,
      cuts: clip && entry?.chosen && clip.take === entry.chosen ? (clip.cuts ?? []) : [],
      ...(filled ? { filled } : {}),
    });
  }
  return out;
}

/**
 * What `check` says of a film in the person's own voice, from its takes and clips: the lines with words not yet
 * recorded, those reworded since their take, and those a clone filled; `record` says how to record them, `fill` how
 * to fill them (null where that cannot be done). Nothing for a film in any other voice.
 */
export async function recordingNotes(dir: string, film: Pick<FilmInfo, 'scenes' | 'voice'>, record: string, fill: string | null): Promise<string[]> {
  if (!film.voice?.startsWith('recording:')) return [];
  const lines = film.scenes.flatMap((scene) => scene.lines).filter((line) => captionWords(line.text).length);
  const takes = new Map((await lineTakes(dir, film)).map((entry) => [entry.line, entry]));
  const toRecord: string[] = [];
  const reworded: string[] = [];
  const filled: string[] = [];
  for (const line of lines) {
    const entry = takes.get(line.id);
    const chosen = entry?.takes.find((take) => take.hash === entry.chosen);
    if (chosen?.text === line.text) continue;
    if (entry?.filled) filled.push(`"${line.text}" (${entry.filled})`);
    else if (chosen) reworded.push(`"${line.text}"`);
    else toRecord.push(`"${line.text}"`);
  }
  const notes: string[] = [];
  const then = fill ? `${record}; ${fill}` : record;
  if (toRecord.length) notes.push(`Not yet recorded: ${toRecord.join(' ')}. ${then}.`);
  if (reworded.length) notes.push(`Reworded since their take: ${reworded.join(' ')}. ${then}.`);
  if (filled.length) notes.push(`Filled by a clone, not recorded: ${filled.join(' ')}. A take recorded later replaces each.`);
  return notes;
}

/**
 * How the film's takes are cleaned, changed and kept in .oms/voice.json; every line's chosen take cut again from its raw
 * file (a line whose take cannot be is left as it was, and the first such failure thrown once the rest are done).
 */
export async function setCleaning(dir: string, film: Pick<FilmInfo, 'scenes' | 'voice'>, input: unknown, ffmpeg: string, options: Omit<CleanOptions, 'cleaning'>): Promise<Cleaning> {
  const cleaning = { ...(await readCleaning(dir)), ...pickCleaning(input) };
  await changeVoiceSettings(dir, { cleaning });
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

/**
 * The mean and peak level of a recording, in dBFS, as ffmpeg's volumedetect hears them, and how many of its samples
 * were at full scale (clipped).
 */
export function levelsOf(ffmpeg: string, file: string): Promise<{ mean: number; peak: number; full: number }> {
  return new Promise((done, fail) =>
    execFile(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 60_000, windowsHide: true }, (error, _out, stderr) => {
      const text = String(stderr);
      const mean = /mean_volume: (-?[\d.]+|-inf) dB/.exec(text);
      const peak = /max_volume: (-?[\d.]+|-inf) dB/.exec(text);
      if (error || !mean || !peak) return fail(new Error(`The recording's sound could not be read: ${text.trim().split('\n').pop() || error?.message}`));
      const value = (match: RegExpExecArray) => (match[1] === '-inf' ? -120 : Math.max(-120, Number(match[1])));
      const full = /histogram_0db: (\d+)/.exec(text);
      done({ mean: value(mean), peak: value(peak), full: full ? Number(full[1]) : 0 });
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
