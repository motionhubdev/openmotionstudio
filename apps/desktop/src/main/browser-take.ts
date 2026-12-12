// A take: the browser's page recorded while the agent's steps play (docs/tech/built-in-browser.md, "Takes"). The page's
// own frames come from its screencast whenever it changes; the take writes the latest of them at a steady rate into the
// Studio's ffmpeg, so the clip has every frame of its clock. The clock stops while the person answers a card, so the
// clip never holds the wait. What the steps did (the pointer's moves, clicks, typing, scrolling) is kept beside the clip,
// timed on the same clock, for the film to draw its own pointer and zoom from.

import { spawn } from 'node:child_process';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Where a project keeps its takes. */
export const TAKES = 'media/takes';
export const TAKE_FPS = 30;
/** How long a take may run until clips stream by range (slice 2). */
export const LONGEST_TAKE = 30;
/** How long a step waits for what it points at. */
export const STEP_WAIT = 10;

/** A box on the take's frame, in its pixels: left, top, width, height. */
export type Box = [number, number, number, number];
export type TakeEvent =
  | { t: number; kind: 'go'; url: string }
  | { t: number; kind: 'move'; from: [number, number]; to: [number, number]; seconds: number }
  | { t: number; kind: 'click'; at: [number, number]; box: Box; target: string }
  | { t: number; kind: 'type'; box: Box; target: string; text: string; seconds: number }
  /** The button held from `from` to `to` over `seconds`: the pointer moves with it. */
  | { t: number; kind: 'drag'; from: [number, number]; to: [number, number]; seconds: number; target: string }
  | { t: number; kind: 'press'; key: string }
  | { t: number; kind: 'scroll'; by: number; seconds: number }
  | { t: number; kind: 'edit'; edit: Record<string, unknown> }
  /** The take went on in another tab: one the page opened, or a step switched to. */
  | { t: number; kind: 'tab'; tab: string; url: string };

/** What a take keeps beside its clip, `<name>.json`. */
export interface TakeRecord {
  take: 1;
  width: number;
  height: number;
  fps: number;
  seconds: number;
  url: string;
  /** The page edits in force while it was recorded. */
  edits: Record<string, unknown>[];
  events: TakeEvent[];
  /** Why it ended before its last step, when it did. */
  ended?: string;
}

/** A take's name, as a file in media/takes/: lower case, digits and hyphens. */
export function takeName(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(raw)) throw new Error(`name is the take's file name in ${TAKES}/, lower case with digits and hyphens, as sign-up (got ${String(raw)}).`);
  return raw;
}

/** The first of `name`, `name-2`, `name-3`… with neither a clip nor a record in `folder`: a take never replaces a file. */
export async function freeName(folder: string, name: string): Promise<string> {
  const taken = new Set(await readdir(folder).catch(() => [] as string[]));
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${name}-${n}`;
    if (!taken.has(`${candidate}.mp4`) && !taken.has(`${candidate}.json`)) return candidate;
  }
}

/**
 * The take's clip as it is written: `frame` gives it the page's latest picture, `clock` its time in seconds, which
 * `pause` stops while the person is asked something; `finish` writes the clip into place and `discard` leaves nothing.
 */
export class Recorder {
  private readonly encoder;
  private readonly finished: Promise<void>;
  private latest: Buffer | null = null;
  private written = 0;
  private started = 0;
  private pausedAt: number | null = null;
  private paused = 0;
  private timer: NodeJS.Timeout | null = null;
  private failed: Error | null = null;

  constructor(
    ffmpeg: string,
    private readonly part: string,
    width: number,
    height: number,
    private readonly fps = TAKE_FPS,
  ) {
    // A key frame every second, so a film seeks in a take quickly; even sides, as H.264 asks.
    this.encoder = spawn(
      ffmpeg,
      ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-an',
        '-vf', `scale=${width - (width % 2)}:${height - (height % 2)},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
        '-g', String(fps), '-keyint_min', String(fps), '-r', String(fps), '-movflags', '+faststart', '-f', 'mp4', part],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    );
    let stderr = '';
    this.encoder.stderr.on('data', (data) => (stderr = (stderr + data).slice(-4000)));
    this.encoder.stdin.on('error', (error) => (this.failed ??= error));
    this.finished = new Promise<void>((done, fail) => {
      this.encoder.on('error', fail);
      this.encoder.on('close', (code) => (code === 0 ? done() : fail(new Error(`ffmpeg could not write the take (exit ${code}): ${stderr.trim().split('\n').slice(-3).join(' / ')}`))));
    });
    this.finished.catch((error: Error) => (this.failed ??= error));
  }

  /** The page's latest picture, a JPEG; the clock starts with the first. */
  frame(jpeg: Buffer): void {
    if (!this.latest) {
      this.started = performance.now();
      this.timer = setInterval(() => this.fill(), 1000 / this.fps / 2);
    }
    this.latest = jpeg;
  }

  get running(): boolean {
    return this.latest !== null;
  }

  /** Seconds of clip so far. */
  clock(): number {
    if (!this.latest) return 0;
    const now = this.pausedAt ?? performance.now();
    return (now - this.started - this.paused) / 1000;
  }

  /** Stops the clock (and the clip) while `work` runs: a card waiting for the person is never recorded. */
  async pause<T>(work: () => Promise<T>): Promise<T> {
    if (this.pausedAt !== null || !this.latest) return work();
    this.fill();
    this.pausedAt = performance.now();
    try {
      return await work();
    } finally {
      this.paused += performance.now() - this.pausedAt;
      this.pausedAt = null;
    }
  }

  /** Writes the latest picture as often as the clock has moved since the last. */
  private fill(): void {
    if (!this.latest || this.pausedAt !== null || this.failed) return;
    const due = Math.floor(this.clock() * this.fps);
    while (this.written < due) {
      this.encoder.stdin.write(this.latest);
      this.written++;
    }
  }

  /** Ends the clip and moves it to `file`; its length in seconds. */
  async finish(file: string): Promise<number> {
    this.fill();
    if (this.timer) clearInterval(this.timer);
    if (!this.written && this.latest) {
      this.encoder.stdin.write(this.latest);
      this.written++;
    }
    this.encoder.stdin.end();
    try {
      await this.finished;
      if (this.failed) throw this.failed;
      if (!this.written) throw new Error('The page drew nothing while it was recorded.');
      await rename(this.part, file);
    } catch (error) {
      await rm(this.part, { force: true });
      throw error;
    }
    return this.written / this.fps;
  }

  /** Stops writing and leaves no file. */
  async discard(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.encoder.stdin.end();
    this.encoder.kill();
    await this.finished.catch(() => {});
    await rm(this.part, { force: true });
  }
}

/** Where a take's files go in `dir`, its folder made: the clip, its record, and the clip while it is written. */
export async function takeFiles(dir: string, wanted: string): Promise<{ name: string; clip: string; record: string; part: string }> {
  const folder = join(dir, TAKES);
  await mkdir(folder, { recursive: true });
  const name = await freeName(folder, wanted);
  return { name, clip: join(folder, `${name}.mp4`), record: join(folder, `${name}.json`), part: join(folder, `.${name}.part.mp4`) };
}

export async function writeRecord(file: string, record: TakeRecord): Promise<void> {
  const rounded = (n: number) => Math.round(n * 1000) / 1000;
  const events = record.events.map((event) => ({ ...event, t: rounded(event.t), ...('seconds' in event ? { seconds: rounded(event.seconds) } : {}) }));
  await writeFile(file, `${JSON.stringify({ ...record, seconds: rounded(record.seconds), events }, null, 2)}\n`);
}
