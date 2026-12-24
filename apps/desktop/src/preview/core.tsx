// The preview core: what a film's page loads before the film itself. It holds
// React and @motionhub/runtime, gives the film's bundle its `require` for them, and draws
// the film at the time it is told, scaled to its frame. It runs in a sandboxed frame on
// the oms-preview: scheme (src/main/film/preview.ts) and talks to the Studio only
// by postMessage, the preview bridge protocol (src/shared/preview.ts):
//
//   - In the Studio's preview it plays on its own clock and obeys play, pause and seek.
//   - With ?render=1 it holds still and exposes window.__oms.seek(t) for the exporter and
//     for stills, which resolves once the frame at t is committed, each <Video> shows its
//     frame of t (footage.tsx) and what the frame loads (useAsset) has loaded and is painted;
//     a DevTools screenshot then draws it. A load that fails, or still runs after ASSET_SECONDS,
//     rejects it, naming the asset. Its parent may move it too (oms:seek), and hears each frame
//     drawn (oms:time) and whether an image it shows is still loading, an asset still loading
//     or a clip still moving to its frame.
//   - Playing, it does not wait for an asset: it says what still loads (oms:loading), and the
//     Studio marks the frame drawn without it.
//   - In oms's web player (apps/cli/web.ts) the page is a document of its own, written into a
//     sandboxed frame whole: the film comes in it (window.__omsInline), and it is a still the player moves.
//     While the player plays, its clips play beside the film's time as in the Studio's preview, rather than
//     seek and decode a frame for each of the film's: a seek per frame cannot keep up with a recording.
//     Paused or scrubbed, each clip shows its exact frame again.
//
// Built by scripts/build-preview.mjs into resources/preview/core.js.

import * as runtime from '@motionhub/runtime';
import { type Assets, createAssets, type FilmOutline, MotionRuntimeProvider } from '@motionhub/runtime';
import * as React from 'react';
import { type ComponentType, useEffect, useMemo, useRef, useState } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { filmConsoleError, type FilmInfo, type FromPreview, type ToPreview, saidText } from '../shared/preview';
import { drawnMedia } from './drawn-media';
import { Footage, FootageClockContext, type FootageClock, footageLoading, footageSettled } from './footage';
import { FilmAudio } from './sound';

declare global {
  interface Window {
    /**
     * In a render (?render=1): the film's size and length; seek(t), resolved once the frame at t is committed (a DevTools
     * screenshot then draws it), rejected when what it loads fails; and moving(), whether a clip is still on its way to its
     * frame or the frame waits to be painted, which, where oms drives Chrome's frames, only a drawn frame brings it (oms
     * draws frames while it is).
     */
    __oms?: FilmInfo & { seek(t: number): Promise<number>; moving(): boolean; assets(): string[] };
    /** In a render: the first error the page met, for the main process to report. */
    __omsError?: string;
    /** The film's bundle, carried in the page by oms's web player: run once React and the runtime are provided. */
    __omsInline?: () => unknown;
    /** The film's size, for studio/pick.js. */
    __omsFrame?: FilmInfo;
    require?: (name: string) => unknown;
  }
}

const MODULES: Record<string, unknown> = {
  react: React,
  'react/jsx-runtime': jsxRuntime,
  '@motionhub/runtime': runtime,
};

window.require = (name: string) => {
  if (name in MODULES) return MODULES[name];
  throw new Error(`The film imports "${name}", which the preview does not provide and the bundle did not include.`);
};

const post = (message: FromPreview) => {
  if (message.type === 'oms:error') window.__omsError ??= message.message;
  parent.postMessage(message, '*');
};

function reportErrors(): void {
  addEventListener('error', (event) => post({ type: 'oms:error', message: String(event.error?.stack ?? event.message) }));
  addEventListener('unhandledrejection', (event) => post({ type: 'oms:error', message: String(event.reason?.stack ?? event.reason) }));
  // three.js logs a shader that does not compile, or a context it could not make, rather than throwing: the frame draws
  // without it, so it is the film's error all the same (filmConsoleError says which messages count).
  const logError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    logError(...args);
    const failure = filmConsoleError(args);
    if (failure) post({ type: 'oms:error', message: failure });
  };
}

/**
 * How long a still waits for what a frame loads (useAsset), in seconds. A frame may take 60 s in all (chrome.ts FRAME_MS);
 * waiting less leaves the clips and the paint their time, so the error given is the runtime's, naming what still loads,
 * not a frame that took too long.
 */
const ASSET_SECONDS = 45;

/** Resolves once the page has painted what it now holds: two frames, so the first is drawn whole. */
const painted = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

interface FilmModule {
  default: ComponentType;
  film?: Partial<FilmInfo>;
}

const positive = (value: unknown, name: string, fallback: number): number => {
  if (value === undefined) return fallback;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  throw new Error(`film.${name} must be a positive number of ${name === 'fps' ? 'frames a second' : 'pixels'}.`);
};

/** The project's narration as voice/ keeps it: the film's voice and, by line id, its clip's key and what it holds. */
interface Spoken {
  voice: string;
  lines: Record<string, { key: string; text: string; said?: string; voice: string; seconds: number; words: FilmInfo['speech'][string]['words'] }>;
}

/** The project's narration, read from voice/ through the scheme; null when it has none, or a clip will not read (said in the console). */
async function spoken(): Promise<Spoken | null> {
  // A page that carries its narration (oms's web player, on hosts a sandboxed frame cannot fetch from) gives it here.
  const carried = document.getElementById('oms-voice');
  if (carried) return JSON.parse(carried.textContent ?? 'null') as Spoken | null;
  const response = await fetch('project/voice/lines.json');
  if (!response.ok) return null;
  try {
    const narration = (await response.json()) as { voice: string; lines: Record<string, string> };
    const lines: Spoken['lines'] = {};
    for (const [id, key] of Object.entries(narration.lines)) {
      if (!/^[0-9a-f]{16}$/.test(key)) continue;
      const clip = await fetch(`project/voice/${key}.json`);
      if (clip.ok) lines[id] = { key, ...((await clip.json()) as Omit<Spoken['lines'][string], 'key'>) };
    }
    return { voice: narration.voice, lines };
  } catch (error) {
    console.warn('The narration in voice/ did not read:', error);
    return null;
  }
}

/**
 * What the film is: its size and rate from `export const film`, and its length and scenes from the <Film> it draws. Learning
 * them takes one render, off the page, at its start, and one more when it has a narration: a line's speech is used only while
 * the line still says its words, in the film's voice, and the runtime times the voiced lines by it.
 */
function info(module: FilmModule, narration: Spoken | null = null): FilmInfo {
  const film = module.film ?? {};
  if (typeof module.default !== 'function') throw new Error('film.tsx has no default export: export default the film component.');
  const frame = {
    width: positive(film.width, 'width', 1920),
    height: positive(film.height, 'height', 1080),
    fps: positive(film.fps, 'fps', 30),
  };
  const write = 'its default export returns a <Film> of <Scene id duration>s (a narrated one may leave durations out), whose durations are its length';
  if ('seconds' in film) throw new Error(`film.tsx gives film.seconds, which a film no longer has: ${write}. Take seconds out of film.`);
  const unvoiced = outlineOf(module.default, frame);
  if (!unvoiced) throw new Error(`film.tsx draws no <Film>: ${write}.`);
  const speech: FilmInfo['speech'] = {};
  const keys: Record<string, string> = {};
  if (narration && unvoiced.voice && narration.voice === unvoiced.voice) {
    for (const line of unvoiced.scenes.flatMap((scene) => scene.lines)) {
      const clip = narration.lines[line.id];
      // Kept while the line still says what the clip does: its caption, and, spoken by a voice, its speech where that differs. A
      // person's recording (recording:…) says what they said, read by its caption.
      const recorded = unvoiced.voice.startsWith('recording:');
      if (!clip || clip.text !== line.text || (!recorded && (clip.said ?? clip.text) !== saidText(line)) || clip.voice !== unvoiced.voice) continue;
      speech[line.id] = { seconds: clip.seconds, words: clip.words };
      keys[line.id] = clip.key;
    }
  }
  const outline = Object.keys(speech).length ? outlineOf(module.default, frame, speech)! : unvoiced;
  const sounds = [...outline.sounds, ...outline.scenes.flatMap((scene) => scene.sounds)];
  const spokenLines = outline.scenes
    .flatMap((scene) => scene.lines)
    .filter((line) => line.voiced && keys[line.id])
    .map((line) => ({ line: line.id, src: `voice/${keys[line.id]}.mp3`, at: line.start, until: line.end }));
  return {
    ...frame,
    seconds: outline.seconds,
    scenes: outline.scenes,
    layers: outline.layers,
    sounds,
    captions: outline.captions,
    voice: outline.voice,
    narration: spokenLines,
    speech,
  };
}

/** The structure the film's <Film> reports when it is drawn once, off the page, at its start; null when it draws none. */
function outlineOf(Film: ComponentType, frame: { width: number; height: number; fps: number }, voice: FilmInfo['speech'] = {}): FilmOutline | null {
  let outline: FilmOutline | null = null;
  let failure: unknown = null;
  const root = createRoot(document.createElement('div'), { onUncaughtError: (error) => (failure ??= error) });
  // Drawn off the page only to learn the film's structure: a clip has nothing to say to it.
  // No `assets`: an asset asked for here is loaded where the film is drawn, which waits for it.
  const value = { useTime: () => 0, useCompositionTime: () => 0, ...frame, Video: () => null, voice, onFilm: (o: FilmOutline) => (outline = o) };
  flushSync(() =>
    root.render(
      <MotionRuntimeProvider value={value}>
        <Film />
      </MotionRuntimeProvider>,
    ),
  );
  root.unmount();
  if (failure) throw failure;
  return outline;
}

function Frame({ Film, film, t, scale, clock, assets }: { Film: ComponentType; film: FilmInfo; t: number; scale: number; clock: FootageClock; assets: Assets }) {
  const value = {
    assets,
    useTime: () => t,
    useCompositionTime: () => t,
    fps: film.fps,
    width: film.width,
    height: film.height,
    Video: Footage,
    voice: film.speech,
  };
  return (
    <div
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: film.width,
        height: film.height,
        overflow: 'hidden',
        transform: `translate(-50%, -50%) scale(${scale})`,
      }}
    >
      <FootageClockContext.Provider value={clock}>
        <MotionRuntimeProvider value={value}>
          <Film />
        </MotionRuntimeProvider>
      </FootageClockContext.Provider>
    </div>
  );
}

function Player({ Film, film }: { Film: ComponentType; film: FilmInfo }) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scale, setScale] = useState(1);
  const range = useRef<{ start: number; end: number } | null>(null);
  const tRef = useRef(0);
  tRef.current = t;
  // The film's sounds; while they play, the audio clock is the preview's. A seek while playing starts them again there.
  const audio = useMemo(() => new FilmAudio(film.sounds, film.narration), [film]);
  const [from, setFrom] = useState(0);
  // What the film loads, not waited for while it plays: what still loads is said, for the Studio to mark the frame.
  const [assets] = useState(createAssets);
  useEffect(() => {
    let said = '';
    const say = () => {
      const labels = assets.pending();
      if (labels.join('\n') === said) return;
      said = labels.join('\n');
      post({ type: 'oms:loading', labels });
    };
    // Said once now too: a load the first drawing asked for may have been announced before this listened.
    say();
    return assets.subscribe(say);
  }, [assets]);

  useEffect(() => {
    const fit = () => setScale(Math.min(innerWidth / film.width, innerHeight / film.height));
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [film]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<ToPreview>) => {
      if (event.source !== parent) return;
      const message = event.data;
      if (message?.type === 'oms:play') {
        range.current = null;
        setPlaying(true);
      } else if (message?.type === 'oms:pause') setPlaying(false);
      else if (message?.type === 'oms:mute') audio.mute(message.muted === true);
      else if (message?.type === 'oms:seek') {
        range.current = null;
        tRef.current = Math.max(0, Math.min(film.seconds, message.t));
        setT(tRef.current);
        setFrom((n) => n + 1);
      } else if (
        message?.type === 'oms:play-range' &&
        Number.isFinite(message.start) &&
        Number.isFinite(message.end) &&
        message.end > message.start
      ) {
        const start = Math.max(0, Math.min(film.seconds, message.start));
        range.current = { start, end: Math.min(film.seconds, message.end) };
        tRef.current = start;
        setT(start);
        setPlaying(true);
        setFrom((n) => n + 1);
      }
    };
    addEventListener('message', onMessage);
    return () => removeEventListener('message', onMessage);
  }, [film, audio]);

  useEffect(() => {
    if (!playing) return;
    let id = 0;
    let last = performance.now();
    void audio.play(tRef.current);
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // With sounds, the picture keeps to the audio clock (held still until they start); without, to the page's.
      const next = audio.silent ? tRef.current + dt : (audio.now() ?? tRef.current);
      const end = range.current?.end ?? film.seconds;
      if (next >= end) {
        setT(end);
        range.current = null;
        setPlaying(false);
        return;
      }
      setT(next);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(id);
      audio.stop();
    };
  }, [playing, film, audio, from]);

  // Only sample the editor's playback, never render pages or standalone players. A paused seek may finish loading later.
  const sampled = useRef(-Infinity);
  useEffect(() => {
    const report = () => {
      const media = new Set<string>();
      for (const element of document.querySelectorAll('img, video')) {
        const src = drawnMedia(element);
        if (!src || media.has(src) || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        const r = element.getBoundingClientRect();
        if (r.width && r.height && r.right > 0 && r.bottom > 0 && r.top < innerHeight && r.left < innerWidth) media.add(src);
      }
      post({ type: 'oms:time', t, playing, ...(media.size ? { media: [...media] } : {}) });
    };
    if (location.host !== 'film' || (playing && Math.abs(t - sampled.current) < 0.25)) return post({ type: 'oms:time', t, playing });
    sampled.current = t;
    report();
    if (playing) return;
    document.addEventListener('load', report, true);
    document.addEventListener('loadeddata', report, true);
    return () => {
      document.removeEventListener('load', report, true);
      document.removeEventListener('loadeddata', report, true);
    };
  }, [t, playing]);
  const clock = useMemo(() => ({ playing }), [playing]);

  return <Frame Film={Film} film={film} t={t} scale={scale} clock={clock} assets={assets} />;
}

/** Whether an image the page shows has not loaded yet, an asset the film loads has not, or a clip has not reached its frame. */
const loading = (assets: Assets) => [...document.images].some((image) => !image.complete) || assets.pending().length > 0 || footageLoading();

/** The assets a still waits for, which also names every label the film has asked for, for its inspection. */
function waitedAssets(): Assets & { labels(): string[] } {
  const assets = createAssets();
  const labels = new Set<string>();
  return {
    ...assets,
    state: (label, load) => {
      labels.add(label);
      return assets.state(label, load);
    },
    labels: () => [...labels],
  };
}

function Still({ Film, film }: { Film: ComponentType; film: FilmInfo }) {
  const [at, setAt] = useState({ t: 0, n: 0, told: false, playing: false });
  const asked = useRef<{ done(t: number): void; fail(error: unknown): void } | null>(null);
  const [assets] = useState(waitedAssets);
  // While the frame waits to be painted: where oms drives Chrome's frames, only a drawn frame paints it.
  const painting = useRef(false);
  useEffect(() => {
    const onMessage = (event: MessageEvent<ToPreview>) => {
      if (event.source !== parent || parent === window || event.data?.type !== 'oms:seek' || !Number.isFinite(event.data.t)) return;
      const t = Math.max(0, Math.min(film.seconds, event.data.t));
      setAt((a) => ({ t, n: a.n + 1, told: true, playing: event.data.type === 'oms:seek' && event.data.playing === true }));
    };
    // An image that finishes loading may be the last one the frame waits for.
    const onLoad = (event: Event) => {
      if (parent !== window && event.target instanceof HTMLImageElement && !loading(assets)) post({ type: 'oms:time', t: atRef.current, playing: false, loading: false });
    };
    addEventListener('message', onMessage);
    addEventListener('load', onLoad, true);
    addEventListener('error', onLoad, true);
    return () => {
      removeEventListener('message', onMessage);
      removeEventListener('load', onLoad, true);
      removeEventListener('error', onLoad, true);
    };
  }, [film, assets]);
  const atRef = useRef(0);
  atRef.current = at.t;
  useEffect(() => {
    window.__oms = {
      ...film,
      moving: () => footageLoading() || painting.current,
      assets: () => assets.labels(),
      seek: (t) =>
        new Promise((done, fail) => {
          // A page that failed (a load, a render) draws nothing more: said at once rather than waited for.
          if (window.__omsError) return fail(new Error(window.__omsError));
          asked.current = { done, fail };
          setAt((a) => ({ t, n: a.n + 1, told: false, playing: false }));
        }),
    };
  }, [film]);
  useEffect(() => {
    const seek = asked.current;
    asked.current = null;
    // A playing clip has no frame to wait for: the next frame is asked for at once.
    if (at.playing) {
      post({ type: 'oms:time', t: at.t, playing: false, loading: loading(assets) });
      return;
    }
    // Committed, each clip on its frame, and what the frame loads loaded and painted, again while what loaded asks for
    // more: the DevTools screenshot that follows draws a frame from the page as it now is. A frame that loads nothing is
    // not waited on.
    void (async () => {
      await footageSettled();
      while (await assets.settle(ASSET_SECONDS)) {
        painting.current = true;
        try {
          await painted();
        } finally {
          painting.current = false;
        }
      }
    })().then(
      () => {
        if (at.told) post({ type: 'oms:time', t: at.t, playing: false, loading: loading(assets) });
        seek?.done(at.t);
      },
      (error: unknown) => {
        post({ type: 'oms:error', message: error instanceof Error ? error.message : String(error) });
        seek?.fail(error);
      },
    );
  }, [at, assets]);
  const playing = useMemo<FootageClock>(() => ({ playing: true }), []);
  return <Frame Film={Film} film={film} t={at.t} scale={1} clock={at.playing ? playing : 'still'} assets={assets} />;
}

function load(src: string): Promise<void> {
  return new Promise((done, fail) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => done();
    script.onerror = () => fail(new Error(`Could not load ${src}`));
    document.head.appendChild(script);
  });
}

/** The project's motions' faces (build/fonts.css), in the page before the film draws. */
async function motionFaces(): Promise<void> {
  await new Promise<void>((done) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'build/fonts.css';
    link.onload = () => done();
    // A build from before faces were kept has none.
    link.onerror = () => done();
    document.head.appendChild(link);
  });
}

/**
 * Loads every face the page declares (a motion's, or one the film declares itself in a <style>), so no frame is drawn
 * in a fallback while a face is on its way. A face that will not load leaves its text in the next face of its stack,
 * and is said in the console.
 */
async function loadFaces(): Promise<void> {
  const faces = [...document.fonts];
  const loaded = await Promise.allSettled(faces.map((face) => face.load()));
  for (const [i, result] of loaded.entries())
    if (result.status === 'rejected') console.warn(`The face ${faces[i]?.family} did not load:`, result.reason);
}

/**
 * WebGL contexts the film makes. A browser keeps at most 16 at once in a page and drops the oldest beyond that, so a
 * film whose layers each make a renderer, and do not lose their context when they go (three.js's dispose() does not),
 * draws blank once enough scenes have played. A canvas that was in the page and has left it has its context lost here,
 * so only the canvases on screen count; a context the browser drops all the same is the film's error, with its cure.
 */
function watchWebGL(): void {
  const contexts = new Map<HTMLCanvasElement, { context: WebGLRenderingContext | WebGL2RenderingContext; shown: boolean }>();
  const released = new WeakSet<HTMLCanvasElement>();
  // A context the film loses itself (three.js's forceContextLoss() asks WEBGL_lose_context) is its own choice, not
  // the browser's: noted here, so only a context the browser drops is the film's error.
  for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    const getExtension = proto.getExtension as (this: WebGLRenderingContext, name: string) => unknown;
    proto.getExtension = function (this: WebGLRenderingContext, name: string) {
      const extension = getExtension.call(this, name) as WEBGL_lose_context | null;
      if (name !== 'WEBGL_lose_context' || !extension) return extension;
      const canvas = this.canvas;
      return {
        loseContext: () => {
          if (canvas instanceof HTMLCanvasElement) released.add(canvas);
          extension.loseContext();
        },
        restoreContext: () => extension.restoreContext(),
      };
    } as typeof proto.getExtension;
  }
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    const context = (getContext as (this: HTMLCanvasElement, type: string, ...rest: unknown[]) => RenderingContext | null).call(this, type, ...rest);
    if (context && /^(webgl2?|experimental-webgl)$/.test(type) && !contexts.has(this)) {
      contexts.set(this, { context: context as WebGLRenderingContext, shown: this.isConnected });
      this.addEventListener('webglcontextrestored', () => released.delete(this));
      this.addEventListener('webglcontextlost', () => {
        if (released.has(this)) return;
        post({
          type: 'oms:error',
          message:
            'A WebGL canvas lost its context: the page had more than the 16 a browser keeps at once, and its picture is blank. ' +
            'Draw with fewer renderers at once (one a layer, or one shared), and lose a renderer’s context when its layer goes ' +
            '(three.js: renderer.dispose(); renderer.forceContextLoss()).',
        });
      });
    }
    return context;
  } as typeof HTMLCanvasElement.prototype.getContext;
  new MutationObserver(() => {
    for (const [canvas, entry] of contexts) {
      if (canvas.isConnected) entry.shown = true;
      else if (entry.shown) {
        released.add(canvas);
        contexts.delete(canvas);
        entry.context.getExtension('WEBGL_lose_context')?.loseContext();
      }
    }
  }).observe(document, { childList: true, subtree: true });
}

async function start(): Promise<void> {
  reportErrors();
  watchWebGL();
  const inline = window.__omsInline;
  const render = inline !== undefined || new URLSearchParams(location.search).get('render') === '1';
  const version = new URLSearchParams(location.search).get('v') ?? '';
  try {
    if (inline) (globalThis as { __omsFilm?: unknown }).__omsFilm = inline();
    else {
      await motionFaces();
      await loadFaces();
      await load(`build/film-${Number(version)}.js`);
    }
    const module = (globalThis as { __omsFilm?: FilmModule }).__omsFilm;
    if (!module) throw new Error('The film did not load.');
    const film = info(module, await spoken());
    const root = createRoot(document.getElementById('root')!);
    // Drawn at once, so the faces its first frame declares are in the page, and loaded before anyone asks for a frame.
    flushSync(() => root.render(render ? <Still Film={module.default} film={film} /> : <Player Film={module.default} film={film} />));
    await loadFaces();
    window.__omsFrame = film;
    post({ type: 'oms:ready', film });
  } catch (error) {
    // With its stack, which the Studio and oms map back to the project's sources.
    post({ type: 'oms:error', message: error instanceof Error ? (error.stack ?? error.message) : String(error) });
    throw error;
  }
}

void start();
