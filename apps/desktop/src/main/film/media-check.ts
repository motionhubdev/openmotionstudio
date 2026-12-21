// What a check finds in the media a film draws and plays, which its frames alone do not show: a picture drawn larger than
// it is (soft), a clip that goes black or stands still, and a sound too quiet to hear or clipped. ffmpeg reads each clip
// and sound once; .oms/media-report.json keeps what it found by the file's size and modification time, so a check of an
// unchanged film reads nothing again. Every finding is a warning: the person or the agent weighs it.

import { execFile } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, posix } from 'node:path';
import type { FilmIssue } from '../../shared/api';
import type { FilmInfo } from '../../shared/preview';
import { STATE_DIR } from '../project';
import { soundFile } from './mix';
import { safePreviewFile } from './serve';

const REPORT = join(STATE_DIR, 'media-report.json');
/** A picture drawn more than this many times its own size is soft. */
const SOFT = 1.5;
/** Black for at least this long, in seconds, is said. */
const BLACK_SECONDS = 1;
/** Standing still for at least this long, in seconds, is said: a screen recording may rest on a page for a while. */
const STILL_SECONDS = 4;
/** A sound quieter than this, in LUFS, is barely heard under anything else. */
const QUIET_LUFS = -40;
/**
 * ...and its peak under this, in dBTP. A click or a hit shorter than loudness's 400 ms blocks measures near -70 LUFS
 * however loud it is (Weekly's own effects did): its peak says it is heard.
 */
const QUIET_PEAK = -20;
/** A sound whose true peak reaches this, in dBTP, is clipped. */
const CLIPPED_DBTP = -0.1;
/** At most this many stretches of a clip are named. */
const NAMED = 3;

/** What ffmpeg found in a file: black and still stretches of a clip, the loudness and true peak of a sound. */
interface Found {
  key: string;
  black?: [number, number][];
  still?: [number, number][];
  lufs?: number | null;
  peak?: number | null;
}

/** A file a check drew or played: its path on disk and its name as the person knows it. */
interface Used {
  file: string;
  name: string;
  /**
   * What the report keeps it by, the same from one build to the next: a project file's path in it, or the bundle's name for an
   * imported one, which esbuild makes of its contents (a CLI check builds into a new folder each time).
   */
  id: string;
  /** Whether its id alone says its contents: an imported file's does. */
  hashed: boolean;
  /** When the film first draws or plays it, in seconds: where its warning takes the person. */
  time?: number;
}

/** At most this many clips are read by ffmpeg at once. */
const AT_ONCE = 3;

const ffmpegLog = (ffmpeg: string, args: string[], signal?: AbortSignal) =>
  new Promise<string>((done, fail) =>
    execFile(ffmpeg, ['-hide_banner', '-nostats', ...args], { timeout: 900_000, windowsHide: true, maxBuffer: 64 * 1024 * 1024, signal }, (error, _out, stderr) =>
      error ? fail(new Error(`ffmpeg could not read a media file: ${String(stderr).trim().split('\n').slice(-1)[0] || error.message}`)) : done(String(stderr)),
    ),
  );

const round = (n: number) => Math.round(n * 10) / 10;

/** The black and still stretches of a clip, from ffmpeg's blackdetect and freezedetect, read at 5 frames a second and small. */
export async function clipStretches(ffmpeg: string, file: string, signal?: AbortSignal): Promise<Pick<Found, 'black' | 'still'>> {
  const log = await ffmpegLog(
    ffmpeg,
    ['-i', file, '-an', '-vf', `fps=5,scale=160:-2,blackdetect=d=${BLACK_SECONDS}:pix_th=0.1,freezedetect=n=0.003:d=${STILL_SECONDS}`, '-f', 'null', '-'],
    signal,
  );
  const black = [...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [round(Number(m[1])), round(Number(m[2]))] as [number, number]);
  const starts = [...log.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...log.matchAll(/freeze_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  // A clip that ends standing still has a start and no end: it stands still to its end.
  const length = Number(/Duration: (\d+):(\d+):([\d.]+)/.exec(log)?.slice(1).reduce((s, v, i) => s + Number(v) * [3600, 60, 1][i]!, 0) ?? 0);
  const still = starts.map((start, i) => [round(start), round(ends[i] ?? length)] as [number, number]);
  return { black, still };
}

/** A sound's integrated loudness (LUFS) and true peak (dBTP), from ffmpeg's ebur128; null where it is silent. */
export async function soundLevel(ffmpeg: string, file: string, signal?: AbortSignal): Promise<Pick<Found, 'lufs' | 'peak'>> {
  const log = await ffmpegLog(ffmpeg, ['-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], signal);
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const lufs = Number(/I:\s+(-?[\d.]+|-inf) LUFS/.exec(summary)?.[1]);
  const peak = Number(/Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(summary)?.[1]);
  return { lufs: Number.isFinite(lufs) ? lufs : null, peak: Number.isFinite(peak) ? peak : null };
}

/** A page's URL of a picture or clip as the file it is: the bundle's copy (its name without esbuild's hash) or the project's own. */
async function pageFile(src: string, dir: string, output: string): Promise<Used | null> {
  let path: string;
  try {
    path = decodeURIComponent(new URL(src, 'http://film.invalid/').pathname);
  } catch {
    return null;
  }
  for (const [prefix, root, project] of [['/build/', output, false], ['/project/', dir, true]] as const) {
    if (!path.startsWith(prefix)) continue;
    const file = await safePreviewFile(root, path.slice(prefix.length), project).catch(() => null);
    if (!file) return null;
    const name = posix.basename(path).replace(/-[A-Z0-9]{8}(\.\w+)$/, '$1');
    return project ? { file, name: path.slice(prefix.length), id: path.slice(prefix.length), hashed: false } : { file, name, id: `build/${posix.basename(path)}`, hashed: true };
  }
  return null;
}

const stretches = (list: [number, number][]) =>
  `${list.slice(0, NAMED).map(([a, b]) => `${a}–${b} s`).join(', ')}${list.length > NAMED ? ` and ${list.length - NAMED} more` : ''}`;

/**
 * The film's media warnings: `media` the pictures and clips its checked frames drew (Inspection.media, with when), its
 * sounds from `film`. `output` is the bundle's folder, where imported files are served from.
 */
export async function mediaIssues(
  dir: string,
  output: string,
  ffmpeg: string,
  film: Pick<FilmInfo, 'sounds'>,
  media: { layer: string; src: string; width: number; height: number; scale: number; time: number }[],
  signal?: AbortSignal,
): Promise<FilmIssue[]> {
  const issues: FilmIssue[] = [];
  // Soft: each file once, at its largest.
  const largest = new Map<string, (typeof media)[number]>();
  const first = new Map<string, number>();
  for (const drawn of media) {
    if ((largest.get(drawn.src)?.scale ?? 0) < drawn.scale) largest.set(drawn.src, drawn);
    first.set(drawn.src, Math.min(first.get(drawn.src) ?? Infinity, drawn.time));
  }
  const clips = new Map<string, Used>();
  for (const [src, drawn] of largest) {
    const used = await pageFile(src, dir, output);
    if (!used) continue;
    if (/\.(mp4|m4v|mov|webm)$/i.test(used.file)) clips.set(used.file, { ...used, time: first.get(src) });
    if (drawn.scale <= SOFT) continue;
    issues.push({
      id: `soft-${used.id}`,
      kind: 'layout',
      severity: 'warning',
      text: `${used.name} (${drawn.width}×${drawn.height}) is drawn at ${drawn.scale}× its size in ${drawn.layer === 'film' ? 'the film' : `layer “${drawn.layer}”`}, so it looks soft. Use a larger file, or draw it smaller.`,
      time: drawn.time,
    });
  }
  const sounds = new Map<string, Used>();
  for (const sound of film.sounds) {
    const file = await soundFile(dir, sound.src, output).catch(() => null);
    const imported = sound.src.replace(/^\.\//, '').startsWith('build/');
    const name = sound.src.replace(/^\.\//, '');
    if (file) sounds.set(file, { file, name: imported ? basename(name).replace(/-[A-Z0-9]{8}(\.\w+)$/, '$1') : name, id: name, hashed: imported, time: sound.at });
  }
  const report = await readReport(dir);
  const found = async (used: Used, read: () => Promise<Omit<Found, 'key'>>): Promise<Found> => {
    const { size, mtimeMs } = await stat(used.file);
    const key = used.hashed ? `${size}` : `${size}-${Math.round(mtimeMs)}`;
    const kept = report[used.id];
    if (kept?.key === key) return kept;
    const fresh = { key, ...(await read()) };
    report[used.id] = fresh;
    return fresh;
  };
  try {
    // A few clips at a time: a long clip takes ffmpeg a while to read, once.
    const queue = [...clips.values()];
    const read = new Map<Used, Pick<Found, 'black' | 'still'>>();
    await Promise.all(
      Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
        for (let used = queue.shift(); used; used = queue.shift()) {
          signal?.throwIfAborted();
          const clip = used;
          read.set(clip, await found(clip, () => clipStretches(ffmpeg, clip.file, signal)).catch(() => ({})));
        }
      }),
    );
    for (const used of clips.values()) {
      const { black = [], still = [] } = read.get(used) ?? {};
      const at = used.time === undefined ? {} : { time: used.time };
      if (black.length)
        issues.push({ id: `black-${used.id}`, kind: 'layout', severity: 'warning', text: `${used.name} is black at ${stretches(black)} of the whole clip. Where the film shows those stretches, trim past them.`, ...at });
      if (still.length)
        issues.push({ id: `still-${used.id}`, kind: 'layout', severity: 'warning', text: `${used.name} stands still at ${stretches(still)} of the whole clip. Where the film shows those stretches, trim them, or move the frame over them.`, ...at });
    }
    for (const used of sounds.values()) {
      signal?.throwIfAborted();
      const { lufs = null, peak = null } = await found(used, () => soundLevel(ffmpeg, used.file, signal)).catch(() => ({}) as Found);
      const at = used.time === undefined ? {} : { time: used.time };
      if (lufs !== null && lufs < QUIET_LUFS && (peak === null || peak < QUIET_PEAK))
        issues.push({ id: `quiet-${used.id}`, kind: 'export', severity: 'warning', text: `${used.name} is very quiet (${Math.round(lufs)} LUFS): raise its volume, or it is barely heard.`, ...at });
      if (peak !== null && peak >= CLIPPED_DBTP)
        issues.push({ id: `clipped-${used.id}`, ...at, kind: 'export', severity: 'warning', text: `${used.name} peaks at ${peak.toFixed(1)} dB, so it is clipped: lower its volume, or use a file mixed with room above it.` });
    }
  } finally {
    await writeReport(dir, report);
  }
  return issues;
}

async function readReport(dir: string): Promise<Record<string, Found>> {
  try {
    return JSON.parse(await readFile(join(dir, REPORT), 'utf8')) as Record<string, Found>;
  } catch {
    return {};
  }
}

async function writeReport(dir: string, report: Record<string, Found>): Promise<void> {
  await mkdir(join(dir, STATE_DIR), { recursive: true }).catch(() => undefined);
  await writeFile(join(dir, REPORT), `${JSON.stringify(report)}\n`).catch(() => undefined);
}
