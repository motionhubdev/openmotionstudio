// What the voice plugins share: a time to the millisecond, pieces each with a time grouped into words, and a provider's
// JSON answer or its own words when it fails. Bundled into each plugin's code; no Node, no DOM beyond fetch's Response.

import type { SpeechPart, Word } from './plugin';

export const round = (t: number): number => Math.round(t * 1000) / 1000;

/** A line's parts as one text for a provider: its words as they are (or as `words` writes them), each pause as `pause` writes it. */
export const marked = (parts: SpeechPart[], pause: (seconds: number) => string, words: (text: string) => string = (t) => t): string =>
  parts.map((p) => ('pause' in p ? pause(p.pause) : words(p.text))).join(' ');

/** Seconds as a provider's markup takes them: at most `decimals` places, no trailing zeros. */
export const secondsText = (seconds: number, decimals = 2): string => String(Number(seconds.toFixed(decimals)));

/** Han, kana, Hangul and Thai are written without spaces: a provider times them a character at a time. */
export const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;

/** Characters (or syllables) each with a time, grouped into words at the blanks between them; unspaced text keeps each one. */
export function groupWords(pieces: { text: string; start: number; end: number }[]): Word[] {
  const words: Word[] = [];
  let run: typeof pieces = [];
  const flush = () => {
    const text = run.map((p) => p.text).join('').trim();
    if (text) words.push({ text, start: round(run[0]!.start), end: round(run[run.length - 1]!.end) });
    run = [];
  };
  for (const piece of pieces) {
    if (!piece.text.trim()) flush();
    else if (UNSPACED.test(piece.text)) {
      flush();
      run = [piece];
      flush();
    } else run.push(piece);
  }
  flush();
  return words;
}

/** A JSON answer, or the provider's own words when it fails. */
export async function answer<T>(response: Response, who: string): Promise<T> {
  const text = await response.text();
  if (!response.ok) throw new Error(`${who} answered ${response.status}: ${text.slice(0, 300) || response.statusText}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`${who} answered with something that is not JSON.`);
  }
}
