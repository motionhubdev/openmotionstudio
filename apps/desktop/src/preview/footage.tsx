// The preview core's <Video>: a recorded clip drawn in the film, as @motionhub/runtime's <Video> asks of an engine. The
// film imports the clip, as it does an image, so it travels with the bundle everywhere the film plays (oms's web player
// carries it as a file of its own beside the frame, clips/…, which the player hands the frame as a Blob). Its file is
// fetched once and played from a blob: URL, so it seeks to any time whatever the server it came from: the oms-preview:
// scheme and oms's web server answer no ranges. Where oms drives Chrome, it is fetched in parts (download), since each
// answer there is one DevTools message.
//
// - In a render, a still and oms's web player (the core's Still) it is a picture of the time asked for: the clip is moved
//   to its time and the frame waits until that frame is decoded (`seeked`) and painted into a canvas (footageSettled).
//   Where oms drives Chrome's frames, it draws them, unphotographed, while a clip waits (apps/cli/chrome.ts).
// - In the Studio's preview (the core's Player), and in oms's web player while it plays, it plays beside the film's
//   clock, and is put back on it when it drifts.
//
// Each page the film plays in holds the whole of each clip in memory (the web player downloads every clip before it
// plays), so a clip is cut to the seconds the film needs. A clip plays muted: its own sound is not the film's. It is shown from `startAt` seconds of its sequence, its source
// from `trimBefore` seconds at `playbackRate`, and its last frame holds once the source has ended; with `loop` it starts
// again from `trimBefore` instead, for as long as it is drawn.

import { useTime } from '@motionhub/runtime';
import { type CSSProperties, createContext, useContext, useLayoutEffect, useRef } from 'react';
import type { FromPreview, ToPreview } from '../shared/preview';

export interface FootageProps {
  src: string;
  startAt?: number;
  trimBefore?: number;
  playbackRate?: number;
  loop?: boolean;
  objectFit?: 'cover' | 'contain' | 'fill';
  style?: CSSProperties;
}

/** How the frame shows time: a still the page is moved to, or the preview playing (or paused) on its own clock. */
export type FootageClock = 'still' | { playing: boolean };
export const FootageClockContext = createContext<FootageClock>('still');

/** The slowest rate a browser plays a clip at; a slower one is held on its frame while the film plays. */
const MIN_RATE = 0.0625;
/** How far the picture may drift from the film's clock while playing before the clip is put back on it, in seconds. */
const DRIFT = 0.15;
/**
 * How far past a frame's start a clip is moved, in seconds: a time on a frame's boundary (89 / 30 s) reaches the browser
 * rounded a hair early, where it shows the frame before.
 */
const INTO_FRAME = 0.001;
/** How long a clip may take to load, and to reach a frame, before the film fails with it, in milliseconds. */
const LOAD_TIMEOUT = 30000;
const SEEK_TIMEOUT = 10000;

/**
 * The time in the clip's source shown at `t` seconds of its sequence: null before `startAt`; from there `trimBefore` on,
 * at `playbackRate`; held just before the end once the source has ended, where a browser still shows its last frame, or
 * with `loop` (and its length known) from `trimBefore` again.
 */
export function footageTime(t: number, props: Pick<FootageProps, 'startAt' | 'trimBefore' | 'playbackRate' | 'loop'>, duration?: number): number | null {
  const { startAt = 0, trimBefore = 0, playbackRate = 1, loop = false } = props;
  if (t < startAt) return null;
  const played = (t - startAt) * playbackRate;
  if (duration === undefined || !Number.isFinite(duration)) return trimBefore + played;
  const span = duration - trimBefore;
  // A clip's last frame starts a frame before its end: a loop wraps there, a hair early rather than show it twice.
  if (loop && span > 0.002) return trimBefore + (played % (span - 0.001));
  return Math.max(0, Math.min(trimBefore + played, duration - 0.001));
}

/** What a still is waiting for: each clip moving to its frame. */
const pending = new Set<Promise<unknown>>();

/** Makes a still wait for `job`, until it has settled either way. */
export function waitFor(job: Promise<unknown>): void {
  pending.add(job);
  void job.catch(() => {}).finally(() => pending.delete(job));
}

/** Resolves once every clip on the page shows the frame of the time last asked for. */
export async function footageSettled(): Promise<void> {
  while (pending.size) await Promise.allSettled([...pending]);
}

/** Whether a clip on the page is still moving to its frame. */
export const footageLoading = (): boolean => pending.size > 0;

const sources = new Map<string, Promise<string>>();

/**
 * The most of a clip one request asks for: oms answers each of a page's requests in one DevTools message, which Chrome
 * drops much over 100 MB (a clip of 77 MB is 103 MB in base64), so a long clip comes in parts.
 */
export const PART = 32 * 1024 * 1024;

/**
 * An imported clip's file, fetched into a blob: URL in parts of PART bytes where its server answers ranges, whole where it
 * does not (the Studio's scheme).
 */
export async function download(src: string, get: typeof fetch = fetch): Promise<string> {
  const failed = (response: Response) => new Error(`<Video>: the clip ${src} did not load (${response.status}).`);
  const first = await get(src, { headers: { Range: `bytes=0-${PART - 1}` } });
  if (!first.ok) throw failed(first);
  const size = Number(/\/(\d+)$/.exec(first.headers.get('content-range') ?? '')?.[1]);
  if (first.status !== 206 || !Number.isFinite(size)) return URL.createObjectURL(await first.blob());
  const parts = [await first.blob()];
  for (let at = PART; at < size; at += PART) {
    const part = await get(src, { headers: { Range: `bytes=${at}-${Math.min(size, at + PART) - 1}` } });
    if (part.status !== 206) throw failed(part);
    parts.push(await part.blob());
  }
  return URL.createObjectURL(new Blob(parts, { type: first.headers.get('content-type') ?? 'video/mp4' }));
}

/**
 * A clip oms's web player carries beside its frame (`clips/…`), from the player: the frame loads nothing itself (its
 * origin is opaque and its policy names no source), so it asks its parent, which fetched the file, for its bytes.
 */
function fromPlayer(src: string): Promise<string> {
  return new Promise((done, refuse) => {
    const onMessage = (event: MessageEvent<ToPreview>) => {
      const message = event.data;
      if (event.source !== parent || message?.type !== 'oms:clip' || message.src !== src) return;
      removeEventListener('message', onMessage);
      if (message.blob instanceof Blob) done(URL.createObjectURL(message.blob));
      else refuse(new Error(`<Video>: the clip ${src} did not load (${message.message ?? 'the player sent nothing'}).`));
    };
    addEventListener('message', onMessage);
    parent.postMessage({ type: 'oms:clip', src } satisfies FromPreview, '*');
  });
}

/**
 * A URL the clip seeks in: an imported clip's file (`build/…`) fetched once into a blob: URL, the web player's
 * (`clips/…`) handed over by the player into one, or a data: or blob: URL as given.
 */
function playable(src: string): Promise<string> {
  let source = sources.get(src);
  if (!source) {
    source = /^(data|blob):/.test(src)
      ? Promise.resolve(src)
      : /^clips\//.test(src) && window.__omsInline
        ? fromPlayer(src)
        : /^build\//.test(src)
          ? download(src)
          : Promise.reject(new Error(`<Video src="${src}">: import the clip and give it that, as an image is given (import clip from './media/clip.mp4'; <Video src={clip} />).`));
    sources.set(src, source);
  }
  return source;
}

/** Clips whose failure was said: once each, not at every frame. */
const said = new Set<string>();
/** Says a clip's failure where the Studio and oms report a film's errors (the core's listeners), once. */
function fail(src: string, error: unknown): void {
  if (said.has(src)) return;
  said.add(src);
  reportError(error);
}

/**
 * Resolves once `video` has data for its current frame; rejects at once when it cannot play its file, or after
 * LOAD_TIMEOUT. It listens for any of the events that say data has come, since a second wait on the same load hears
 * none of the first ones again.
 */
export function loaded(video: HTMLVideoElement): Promise<void> {
  const cannot = () => new Error(`<Video>: the browser cannot play this clip (${video.error?.message || `code ${video.error?.code}`}). Use H.264 in MP4, or WebM.`);
  if (video.error) return Promise.reject(cannot());
  if (video.readyState >= 2 /* HAVE_CURRENT_DATA */) return Promise.resolve();
  return new Promise((done, refuse) => {
    const ready = ['loadeddata', 'canplay', 'seeked'];
    const off = () => {
      clearTimeout(timer);
      for (const name of ready) video.removeEventListener(name, ok);
      video.removeEventListener('error', bad);
    };
    const ok = () => (off(), done());
    const bad = () => (off(), refuse(cannot()));
    const timer = setTimeout(() => (off(), refuse(new Error(`<Video>: a clip did not load in ${LOAD_TIMEOUT / 1000} s.`))), LOAD_TIMEOUT);
    for (const name of ready) video.addEventListener(name, ok);
    video.addEventListener('error', bad);
  });
}

/** Where a seek to `time` moves `video`: INTO_FRAME into its frame, and just inside the clip's end. */
const seekTarget = (video: HTMLVideoElement, time: number): number => Math.min(time + INTO_FRAME, video.duration - 0.0005);

/**
 * Moves a paused `video` to the frame at `time` and resolves once that frame is decoded (`seeked`); rejects after
 * SEEK_TIMEOUT, so the film fails with it rather than show the frame before.
 */
export function seek(video: HTMLVideoElement, time: number): Promise<void> {
  const target = seekTarget(video, time);
  if (Math.abs(video.currentTime - target) < 0.0005 && !video.seeking) return Promise.resolve();
  return new Promise((done, refuse) => {
    const timer = setTimeout(() => {
      video.removeEventListener('seeked', onSeeked);
      refuse(new Error(`<Video>: a clip did not reach ${time.toFixed(3)} s in ${SEEK_TIMEOUT / 1000} s.`));
    }, SEEK_TIMEOUT);
    const onSeeked = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      done();
    };
    video.addEventListener('seeked', onSeeked);
    video.currentTime = target;
  });
}

/** The longest a source frame is taken to last, in seconds: a frame from more than this before a seek's time is not its. */
const LONGEST_FRAME = 0.1;
/** How long a frame that does not look like a seek's is waited on before it is taken anyway, in milliseconds. */
const SAME_FRAME = 250;
/** Clips that have painted a frame since they were opened. */
const painted = new WeakSet<HTMLVideoElement>();

/**
 * Paints into `picture` the frame `video` was moved to at `target`. Just after `seeked`, the frame a video hands a canvas
 * can still be the one it showed before: a clip just opened hands its first frame for a while. So each frame's own time
 * is checked. A clip's first picture is taken once its frame has changed from the one it opened on (`opening`); later
 * ones once the frame lies just before `target`. A frame that never looks right is taken after SAME_FRAME: the clip's
 * own first frame asked for, or a long frame of a screen recording holding a still screen. Without WebCodecs the video
 * is painted as it is.
 */
async function paint(video: HTMLVideoElement, picture: HTMLCanvasElement, target: number, opening: number | null): Promise<void> {
  const draw = (image: CanvasImageSource) => {
    if (picture.width !== video.videoWidth || picture.height !== video.videoHeight) {
      picture.width = video.videoWidth;
      picture.height = video.videoHeight;
    }
    picture.getContext('2d')?.drawImage(image, 0, 0, picture.width, picture.height);
  };
  if (typeof VideoFrame === 'undefined') return draw(video);
  const start = performance.now();
  for (;;) {
    const frame = frameOf(video);
    const at = frame ? frame.timestamp / 1e6 : Number.NaN;
    const waited = performance.now() - start;
    const looks = opening === null ? at > target - LONGEST_FRAME : at !== opening;
    if (frame && at <= target + 0.0005 && (looks || waited >= SAME_FRAME)) {
      draw(frame);
      frame.close();
      painted.add(video);
      return;
    }
    frame?.close();
    if (waited >= SEEK_TIMEOUT) throw new Error(`<Video>: a clip did not show its frame at ${target.toFixed(3)} s in ${SEEK_TIMEOUT / 1000} s.`);
    await new Promise((done) => setTimeout(done, 4));
  }
}

/** The frame `video` hands a canvas now, or null while it has none to hand (it throws InvalidStateError then). */
function frameOf(video: HTMLVideoElement): VideoFrame | null {
  try {
    return new VideoFrame(video);
  } catch {
    return null;
  }
}

/**
 * The time of the frame a clip opened on, while it has painted none; null after, where the browser does not say, or
 * while it has no frame to say it of (its picture is then checked by its time alone).
 */
function openingFrame(video: HTMLVideoElement): number | null {
  if (painted.has(video) || typeof VideoFrame === 'undefined') return null;
  const frame = frameOf(video);
  if (!frame) return null;
  const at = frame.timestamp / 1e6;
  frame.close();
  return at;
}

/** Puts `video` on `url` and waits until it has a frame. */
async function open(video: HTMLVideoElement, url: string): Promise<void> {
  if (video.dataset.url !== url) {
    video.dataset.url = url;
    video.src = url;
  }
  await loaded(video);
}

export function Footage({ src, startAt = 0, trimBefore = 0, playbackRate = 1, loop = false, objectFit = 'cover', style }: FootageProps) {
  const t = useTime();
  const clock = useContext(FootageClockContext);
  const visible = t >= startAt;
  const box: CSSProperties = { width: '100%', height: '100%', display: 'block', visibility: visible ? 'visible' : 'hidden', ...style };
  return clock === 'still' ? (
    <StillFootage src={src} t={t} props={{ startAt, trimBefore, playbackRate, loop }} style={{ objectFit, ...box }} />
  ) : (
    <PlayingFootage src={src} t={t} props={{ startAt, trimBefore, playbackRate, loop }} playing={clock.playing} style={{ objectFit, ...box }} />
  );
}

type Timing = Required<Pick<FootageProps, 'startAt' | 'trimBefore' | 'playbackRate' | 'loop'>>;

/**
 * Each clip's last move, so the next starts only once it is done: two at once would each take the other's frame for
 * its own, and a clip that is slow to load would gather a wait at every frame.
 */
const queues = new WeakMap<HTMLVideoElement, Promise<unknown>>();
const after = (video: HTMLVideoElement, move: () => Promise<void>): Promise<void> => {
  const job = (queues.get(video) ?? Promise.resolve()).catch(() => {}).then(move);
  queues.set(video, job);
  return job;
};

/**
 * One decoder for each clip a still shows, however many <Video>s show it: a wall of tiles playing the same few clips
 * decoded each tile's copy at every frame (some thirty at once), which crashed a GPU's video decoder. Its frame is
 * painted once into `picture`, `at` the time it shows, and copied into each <Video>'s own canvas.
 */
const decoders = new Map<string, { video: HTMLVideoElement; picture: HTMLCanvasElement; at: number | null }>();
function decoderOf(src: string) {
  let decoder = decoders.get(src);
  if (!decoder) {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.style.display = 'none';
    document.body.append(video);
    decoder = { video, picture: document.createElement('canvas'), at: null };
    decoders.set(src, decoder);
  }
  return decoder;
}

/**
 * A picture of the clip at `t`: the clip's frame of that time, painted into a canvas. A <video> is drawn by the
 * compositor from the frame it was last handed, which a screenshot can catch a frame late (Chrome drawing on demand,
 * not driven, shows the frame before a seek about one time in four); a canvas is painted with the page, so the frame
 * photographed is the one decoded. <Video>s showing the same clip at the same time share its seek and its decode; at
 * different times they take turns, each copying its own frame before the next moves the clip.
 */
function StillFootage({ src, t, props, style }: { src: string; t: number; props: Timing; style: CSSProperties }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { startAt, trimBefore, playbackRate, loop } = props;
  // After each commit, before the still that asked for it is drawn.
  useLayoutEffect(() => {
    const own = canvas.current;
    if (!own) return;
    const decoder = decoderOf(src);
    const { video: clip, picture } = decoder;
    const job = after(clip, async () => {
      await open(clip, await playable(src));
      const time = footageTime(t, { startAt, trimBefore, playbackRate, loop }, clip.duration);
      if (time === null) return;
      const target = seekTarget(clip, time);
      if (decoder.at !== target) {
        decoder.at = null;
        const opening = openingFrame(clip);
        await seek(clip, time);
        await paint(clip, picture, target, opening);
        decoder.at = target;
      }
      if (own.width !== picture.width || own.height !== picture.height) {
        own.width = picture.width;
        own.height = picture.height;
      }
      own.getContext('2d')?.drawImage(picture, 0, 0);
    }).catch((error: unknown) => {
      const name = src.split(/[?#]/)[0]!.split('/').pop()?.replace(/-[A-Z0-9]{8}(?=\.[^.]+$)/, '');
      throw new Error(`<Video> ${JSON.stringify(name)}: ${error instanceof Error ? error.message : String(error)}`);
    });
    waitFor(job);
    job.catch((error: unknown) => fail(src, error));
  }, [src, t, startAt, trimBefore, playbackRate, loop]);
  // The clip's own name on its canvas, as a check reads it (shared/preview.ts inspectScript).
  return <canvas ref={canvas} data-clip={src} style={style} />;
}

/**
 * The clip playing beside the film's clock, put back on it when it drifts; held on its frame while the film is paused.
 * Each move is for the newest `t`: one queued behind a slow load or seek is skipped once a newer one is queued, so it
 * never pulls the clip back to a time already past, and a pause or a scrub waits behind none of them. A seek that is
 * slow while scrubbing is left to the next move rather than fail the film: only a still must have its frame.
 */
function PlayingFootage({ src, t, props, playing, style }: { src: string; t: number; props: Timing; playing: boolean; style: CSSProperties }) {
  const ref = useRef<HTMLVideoElement>(null);
  const newest = useRef(0);
  const { startAt, trimBefore, playbackRate, loop } = props;
  useLayoutEffect(() => {
    const video = ref.current;
    if (!video) return;
    const move = ++newest.current;
    const job = after(video, async () => {
      if (move !== newest.current) return;
      const url = await playable(src);
      if (move !== newest.current) return;
      if (video.dataset.url !== url) video.dataset.clip = src;
      await open(video, url);
      if (move !== newest.current) return;
      const time = footageTime(t, { startAt, trimBefore, playbackRate, loop }, video.duration);
      // A rate slower than a browser plays (Chrome refuses below 1/16) holds the clip on its frame instead.
      if (playing && time !== null && time < video.duration - 0.001 && playbackRate >= MIN_RATE) {
        video.playbackRate = playbackRate;
        if (Math.abs(video.currentTime - time) > DRIFT) video.currentTime = time;
        // Not awaited: the queue would hold every later move until playback starts. A refused play() leaves the clip
        // paused on its frame, and the next move tries again.
        if (video.paused) void video.play().catch(() => {});
        return;
      }
      if (!video.paused) video.pause();
      if (time !== null) await seek(video, time).catch(() => {});
    });
    job.catch((error: unknown) => fail(src, error));
  }, [src, t, startAt, trimBefore, playbackRate, loop, playing]);
  return <video ref={ref} muted playsInline preload="auto" style={style} />;
}
