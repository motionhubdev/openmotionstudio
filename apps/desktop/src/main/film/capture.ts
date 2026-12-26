// Stills and export: the film's page opened with ?render=1 in headless
// Chrome (chrome.ts, ADR 0021), moved to each frame's time and photographed. Export pipes the frames
// to ffmpeg as H.264 or HEVC (BT.709, a key frame every two seconds, the index
// ahead of the frames), optionally with the film's sounds mixed beside them
// as AAC (mix.ts). Nothing in the film runs on a clock, so a time always draws the same frame on the same draw path (the
// GPU or SwiftShader, chrome.ts drawPath, ADR 0022): one export draws on one.

import { spawn } from 'node:child_process';
import type { NativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PhotoStage, Stage } from './stage';
export type { Stage } from './stage';
import type { ExportSettings } from '../../shared/export-presets';
import type { ExportProgress, ExportStep, SceneStills } from '../../shared/api';
import { COVER, STATE_DIR } from '../project';
import { buildDir } from './film';
import { SEEK_FORMAT, seekDir } from './serve';
import { srt } from './captions';
import { MIX_FORMAT, loudnessFinish, mixFinish, mixSounds, soundInputs } from './mix';
import { spokenSound } from '../../shared/sound';
import type { SpokenLine } from '../../shared/preview';
import { voicePlugin } from '../plugins/registry';
import { randomUUID } from 'node:crypto';
import { availableParallelism, freemem } from 'node:os';

/** Let the encoder signal a level suitable for the output, including 4K and high frame rates. */
function videoOptions({ width, height, fps }: Pick<ExportSettings, 'width' | 'height' | 'fps'>, settings?: ExportSettings) {
  const hevc = settings?.codec === 'hevc';
  const crf = (hevc ? { standard: 28, high: 25, ultra: 21 } : { standard: 23, high: 20, ultra: 16 })[settings?.quality ?? 'high'];
  return [
    '-vf', 'scale=' + width + ':' + height + ':out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:v', hevc ? 'libx265' : 'libx264', '-preset', 'medium', '-crf', String(crf),
    '-profile:v', hevc ? 'main' : 'high', '-g', String(Math.round(fps * 2)), '-r', String(fps),
  ];
}

/** How many frames each scene is shown by on the timeline, evenly through it. */
export const SCENE_STILLS = 6;
/** The width the timeline's frames are kept at, in pixels; small, since they are drawn small. */
const STILL_WIDTH = 160;

/**
 * The long side a project's cover is kept at, landscape or portrait: sharp on Home's largest card (560 px wide) on a
 * screen of twice the density.
 */
export const COVER_SIDE = 1280;
/** How far into the first scene the cover is taken: after an entrance has settled, before an exit. */
const COVER_AT = 0.6;

/** A picture as a cover is kept: a JPEG COVER_SIDE on its long side. */
export function coverJpeg(image: NativeImage): Buffer {
  const { width, height } = image.getSize();
  return image.resize(width >= height ? { width: COVER_SIDE } : { height: COVER_SIDE }).toJPEG(85);
}

/** Takes the project's cover from the first scene and keeps it as `.oms/cover.jpg`, written whole. */
async function takeCover(dir: string, stage: Stage): Promise<void> {
  const first = stage.film.scenes[0];
  if (!first) return;
  const file = join(dir, STATE_DIR, COVER);
  await writeFile(`${file}.partial`, coverJpeg(await stage.frame(first.start + COVER_AT * first.duration)));
  await rename(`${file}.partial`, file);
}

/** Takes the project's cover from build `version` unless it has one as sharp as the Studio takes them. */
export async function keepCover(dir: string, version: number, open: (version: number) => Promise<Stage>): Promise<void> {
  if (await covered(dir)) return;
  const stage = await open(version);
  try {
    await takeCover(dir, stage);
  } finally {
    await stage.close();
  }
}

/** A JPEG's size from its frame header, or null for bytes that are not a JPEG whose size can be read. */
export function jpegSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  for (let at = 2; at + 9 < bytes.length; ) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    // A start of frame (SOF0 to SOF15, not DHT, JPG or DAC) holds the height and then the width.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

/** Whether a project has a cover as sharp as the Studio takes them; one taken smaller, before, is taken again. */
async function covered(dir: string): Promise<boolean> {
  const bytes = await readFile(join(dir, STATE_DIR, COVER)).catch(() => null);
  if (!bytes) return false;
  const size = jpegSize(bytes);
  return !size || Math.max(size.width, size.height) >= COVER_SIDE;
}

/** Where a project keeps the timeline's frames: one file for the build they are of, named by that build's hash. */
export const stillsDir = (dir: string): string => join(dir, STATE_DIR, 'thumbs');

/**
 * Each scene of build `version` as SCENE_STILLS small frames, by scene id, as data URLs. They are kept in
 * `.oms/thumbs/<hash of the build>.json`, so the same film is photographed once; making them for a new
 * build removes the files of the others there, and nothing outside that folder is written or removed but the
 * project's cover, taken with them (and taken alone when the frames are kept but the cover is not, or is smaller).
 */
export async function sceneStills(dir: string, version: number, open: (version: number) => Promise<Stage>): Promise<SceneStills> {
  const hash = createHash('sha256')
    .update(await readFile(join(buildDir(dir), `film-${version}.js`)))
    .digest('hex')
    .slice(0, 16);
  const folder = stillsDir(dir);
  const file = join(folder, `${hash}.json`);
  let kept: SceneStills | null = null;
  try {
    kept = JSON.parse(await readFile(file, 'utf8')) as SceneStills;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (kept) {
    if (!(await covered(dir))) {
      const stage = await open(version);
      try {
        await takeCover(dir, stage);
      } finally {
        stage.close();
      }
    }
    return kept;
  }
  const stage = await open(version);
  const stills: SceneStills = {};
  try {
    for (const scene of stage.film.scenes) {
      stills[scene.id] = [];
      for (let i = 0; i < SCENE_STILLS; i++) {
        const image = await stage.frame(scene.start + ((i + 0.5) / SCENE_STILLS) * scene.duration);
        stills[scene.id]!.push(`data:image/jpeg;base64,${image.resize({ width: STILL_WIDTH }).toJPEG(70).toString('base64')}`);
      }
    }
    await mkdir(folder, { recursive: true });
    await takeCover(dir, stage);
  } finally {
    stage.close();
  }
  // Written whole, then moved into place: a file there is always a whole one.
  await writeFile(`${file}.partial`, JSON.stringify(stills));
  await rename(`${file}.partial`, file);
  for (const name of await readdir(folder)) if (name !== `${hash}.json`) await rm(join(folder, name), { force: true });
  return stills;
}

/** Writes one chunk to a stream, waiting when its buffer is full. */
const write = (stream: NodeJS.WritableStream, chunk: Buffer) =>
  new Promise<void>((done, fail) => {
    stream.write(chunk, (error) => (error ? fail(error) : done()));
  });

/** Where an export's subtitles are written: beside the video, under its name. */
export const subtitlesFile = (file: string): string => `${file.replace(/\.mp4$/i, '')}.srt`;

/** Frames in a segment of an export: 100 s at 30 fps, so an export that resumes draws at most that much again. */
export const SEGMENT_FRAMES = 3000;

/** How an export is drawn and kept while it is made. */
export interface ExportOptions {
  settings?: ExportSettings;
  /** The folder of the film's bundle, which its imported sounds sit beside. */
  output?: string;
  /** How many stages draw at once: stage c the frames c, c + stages, c + 2 stages… of each segment. */
  stages?: number;
  /**
   * A folder that keeps this export's finished segments until the video is whole, under a name made of everything
   * that makes their pixels (the build's files, the film's size and rate, the encoder's settings): an export of the
   * same build started again after an interruption draws only the segments that are missing. Without it the segments
   * are kept beside the file and removed however the export ends.
   */
  resume?: string;
  /** The sound's integrated loudness in LUFS (an export preset's, shared/export-presets.ts); unset or null keeps the mix as mixed. */
  loudness?: number | null;
  /** Frames a segment, SEGMENT_FRAMES unless a test asks for fewer. */
  segmentFrames?: number;
  /** The film's title (film.md's first heading), its MP4's `title` tag; none for an untitled film. */
  title?: string;
  /** The folder of the copies of its clips its stages seek in, if not the Studio's own (seekCopies): oms's cache. */
  seeks?: string;
}

/** What an export tells of itself as it goes; the check before it is the Studio's (workspace.ts exportTo). */
export type ExportReport = Omit<ExportProgress, 'kind' | 'seconds' | 'ended' | 'files'>;

/** What a segment's pixels depend on: the build's files, the film's size, rate and length, and the encoder. */
async function segmentsName(output: string, version: number, video: string[], frames: number): Promise<string> {
  const hash = createHash('sha256').update(JSON.stringify([video, SEEK_FORMAT, frames]));
  // film-<n>.js are the builds a watch kept: only this export's counts, under one name.
  const files = (await readdir(output, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && (!/^film-\d+\.js$/.test(entry.name) || entry.name === `film-${version}.js`))
    .map((entry) => entry.name)
    .sort();
  for (const name of files) hash.update(`${name === `film-${version}.js` ? 'film-n.js' : name}\0`).update(await readFile(join(output, name)));
  return hash.digest('hex').slice(0, 16);
}

/** Runs ffmpeg to its end, killed if `signal` aborts; rejects with the last of what it said. */
const run = (ffmpeg: string, args: string[], signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const child = spawn(ffmpeg, ['-y', '-loglevel', 'error', ...args], { stdio: ['ignore', 'ignore', 'pipe'], signal });
    let said = '';
    child.stderr.on('data', (data) => (said = (said + data).slice(-4000)));
    child.on('error', (error) => fail(signal?.aborted ? new Error('The export was cancelled.') : error));
    child.on('close', (code) => (code === 0 ? done() : fail(signal?.aborted ? new Error('The export was cancelled.') : new Error(`ffmpeg exited ${code}: ${said.trim().split('\n').slice(-3).join(' / ')}`))));
  });

/** The clips a copy to seek in is made of: a build's videos with no alpha (an H.264 copy would drop it). */
const SEEKABLE = /\.(mp4|m4v|mov)$/i;
/** Times a segment is drawn again after a stage's GPU process crashed, before the export gives up. */
const SEGMENT_CRASHES = 3;
/** What a person can do about a GPU that keeps crashing. */
const GPU_HINT = 'Export again, or close other programs using the graphics card; a film that shows many clips at once crashes some graphics drivers often.';

/** Frames between two key frames in a copy to seek in: a frame is decoded from the key frame before it at each seek. */
const SEEK_KEY = 12;

/** Whether ffmpeg says the video in `file` has an alpha channel (yuva420p, rgba, argb…). */
const hasAlpha = (ffmpeg: string, file: string) =>
  new Promise<boolean>((done, fail) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-i', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    let said = '';
    child.stderr.on('data', (data) => (said += data));
    child.on('error', fail);
    child.on('close', () => done(/Video: [^\n]*\b(yuva\w*|rgba|argb|bgra|abgr|gbrap\w*|ya8|ya16\w*)\b/.test(said)));
  });

/**
 * Makes the copies of build `version`'s clips that an export's stages seek in (chrome.ts serves them): the same frames at
 * their own times, with a key frame every SEEK_KEY frames. A clip as it was recorded has one every few seconds, and a
 * stage seeks to each of the film's frames, which decodes every frame from the key frame before it: one film's wall of
 * clips drew 1.5 frames a second, and 10 from such copies (ADR 0063). A copy is made once into `seeks`, named by the seek format and its
 * clip's build file (which holds a hash of its bytes). The Studio's own folder (serve.ts seekDir) loses the copies no
 * clip of this build names; a folder shared by every film, oms's cache, is pruned by oms. A clip ffmpeg cannot copy is
 * drawn from as it is. Reports the share of the clips' bytes copied.
 */
export async function seekCopies(output: string, version: number, ffmpeg: string, signal: AbortSignal, onCopied: (share: number) => void = () => {}, seeks = seekDir(output)): Promise<void> {
  const bundle = await readFile(join(output, `film-${version}.js`), 'utf8');
  const clips = (await readdir(output)).filter((name) => SEEKABLE.test(name) && bundle.includes(name));
  await mkdir(seeks, { recursive: true });
  const own = seeks === seekDir(output);
  const expected = new Set(clips.map(name => SEEK_FORMAT + name));
  if (own) for (const name of await readdir(seeks)) if (!expected.has(name)) await rm(join(seeks, name), { force: true });
  const kept = new Set(await readdir(seeks));
  // A shared folder is pruned by age: the copies this film uses are new again.
  if (!own) for (const name of clips.filter((name) => kept.has(SEEK_FORMAT + name))) await utimes(join(seeks, SEEK_FORMAT + name), new Date(), new Date());
  const wanted = clips.filter((name) => !kept.has(SEEK_FORMAT + name));
  const sizes = await Promise.all(wanted.map(async (name) => (await stat(join(output, name))).size));
  const total = sizes.reduce((a, b) => a + b, 0);
  let copied = 0;
  for (const [i, name] of wanted.entries()) {
    if (signal.aborted) throw new Error('The export was cancelled.');
    const clip = join(output, name);
    // Its own name: another oms may be copying the same clip into the same cache.
    const partial = join(seeks, `${name}.${randomUUID()}.partial.mp4`);
    try {
      if (!(await hasAlpha(ffmpeg, clip))) {
        // MP4 durations follow decode order. B-frames can assign a short duration to a held frame,
        // making Chrome seek into the next picture early. Keep presentation and decode order identical.
        await run(ffmpeg, ['-i', clip, '-map', '0:v:0', '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-bf', '0', '-g', String(SEEK_KEY), '-keyint_min', String(SEEK_KEY), '-pix_fmt', 'yuv420p', '-fps_mode', 'passthrough', '-movflags', '+faststart', '-f', 'mp4', partial], signal);
        await rename(partial, join(seeks, SEEK_FORMAT + name));
      }
    } catch (error) {
      await rm(partial, { force: true });
      if (signal.aborted) throw error;
      // Drawn from as recorded instead: slower to seek in, the same frames.
      console.error(`oms: ${name} is drawn as it was recorded; no copy to seek in could be made of it.`, error);
    }
    copied += sizes[i]!;
    onCopied(total ? copied / total : 1);
  }
}

/**
 * Renders build `version` of the film in `dir` to `file` as an MP4 with the `ffmpeg` at that path, reporting the share
 * done (0 to 1). By default it mixes the sound and writes SubRip beside the film, with a subtitle track too unless
 * captions are already drawn. Each output moves into place only when the video is whole, so a failed or
 * cancelled export leaves whatever was there untouched.
 *
 * The picture is encoded in segments of SEGMENT_FRAMES frames, each moved into place once it is whole and starting on
 * a key frame of its own, then joined as they are; the sound is mixed once for the whole film (mix.ts) and added with
 * the subtitles, the picture copied. With several `stages`, each segment's frames are drawn at once and written to its
 * encoder in turn, a stage holding at most the one frame it waits to write: a frame is a function of its time alone,
 * so the video is the same however many draw it, every stage drawing on the process's one path (chrome.ts drawPath).
 */
/**
 * How many stages draw an export at once: one a core, as memory allows (about 1.5 GB each, a browser drawing the
 * film), at most eight. The Studio's export and `oms render` both draw with this many.
 */
export const renderStages = (cores = availableParallelism(), free = freemem()): number =>
  Math.max(1, Math.min(cores, Math.floor(free / 1.5e9), 8));

/**
 * The voice services whose speech a film's narration holds, by name: a clip spoken by a provider's voice, or filled by
 * a clone; none when every line is the person's own recording (ADR 0059).
 */
export async function aiSpeechIn(dir: string, narration: SpokenLine[]): Promise<string[]> {
  const kinds = new Set<string>();
  for (const { src } of narration) {
    const clip = JSON.parse(await readFile(join(dir, src.replace(/\.mp3$/, '.json')), 'utf8')) as { voice?: string; by?: string };
    const voice = clip.by ?? clip.voice ?? '';
    if (!voice.startsWith('recording:')) kinds.add(voice.split(':')[0] ?? '');
  }
  return [...kinds].map((kind) => voicePlugin(kind)?.name ?? (kind || 'an AI voice')).sort();
}

/**
 * The AI-content label an export holding synthesized speech carries in its metadata (ADR 0059): a comment naming the
 * services, and the implicit label of China's GB 45438-2025 as one field named AIGC. Nothing for a film with none.
 */
export function aiLabel(services: string[], id: string = randomUUID()): string[] {
  if (!services.length) return [];
  const aigc = { Label: '1', ContentProducer: 'OpenMotionStudio', ProduceID: id, ReservedCode1: '', ContentPropagator: '', PropagateID: '', ReservedCode2: '' };
  return ['-metadata', `comment=Contains AI-synthesized speech (${services.join(', ')}), made with OpenMotionStudio`, '-metadata', `AIGC=${JSON.stringify(aigc)}`];
}

export async function exportFrames(
  dir: string,
  version: number,
  file: string,
  onProgress: (done: number, report: ExportReport) => void,
  signal: AbortSignal,
  open: (version: number) => Promise<PhotoStage>,
  ffmpeg: string,
  { settings, output = buildDir(dir), stages = 1, resume, loudness = null, segmentFrames = SEGMENT_FRAMES, title, seeks }: ExportOptions = {},
): Promise<void> {
  // What each step took, and how the drawing goes, told with the share done (shared/api.ts ExportProgress).
  const report: ExportReport = { done: 0, step: 'clips', took: {}, redrawn: 0 };
  let since = performance.now();
  const tell = () => onProgress(report.done, { ...report, took: { ...report.took }, ...(report.frames ? { frames: { ...report.frames } } : {}) });
  const step = (next: ExportStep) => {
    const now = performance.now();
    report.took[report.step] = Math.round((now - since) / 100) / 10;
    report.step = next;
    since = now;
    tell();
  };
  tell();
  // The clips' copies to seek in, first: a stage fetches a clip once, as it first shows it. They take the first tenth of
  // the progress, where there are any to make.
  let made = 0;
  await seekCopies(output, version, ffmpeg, signal, (share) => {
    made = 0.1;
    report.done = made * share;
    tell();
  }, seeks);
  step('open');
  // Never back: a segment drawn again holds the share where it was.
  let shown = 0;
  const progress = (share: number) => {
    report.done = made + (1 - made) * (shown = Math.max(shown, share));
    tell();
  };
  const openStage = async () => {
    const opened = await open(version);
    try {
      if (settings) await opened.setOutput?.(settings);
      return opened;
    } catch (error) {
      await opened.close();
      throw error;
    }
  };
  let stage = await openStage();
  const others: PhotoStage[] = [];
  // Every stage that drew, replaced ones too, each closed at the end.
  const opened: PhotoStage[] = [stage];
  const partial = `${file}.partial.mp4`;
  const partialSubtitles = `${file}.partial.srt`;
  const film = settings ? { ...stage.film, width: settings.width, height: settings.height, fps: settings.fps } : stage.film;
  const video = videoOptions(film, settings);
  const frames = Math.max(1, Math.round(film.seconds * film.fps));
  const work = resume ? join(resume, await segmentsName(output, version, video, frames)) : `${file}.partial-segments`;
  let whole = false;
  try {
    await mkdir(work, { recursive: true });
    const plan: [number, number][] = [];
    for (let s = 0; s < frames; s += segmentFrames) plan.push([s, Math.min(frames, s + segmentFrames)]);
    const segment = ([s, e]: [number, number]) => join(work, `${String(s).padStart(7, '0')}-${String(e).padStart(7, '0')}.mp4`);
    const kept = new Set(await readdir(work));
    let done = 0;
    // The rate is of the frames drawn in this export, those of segments kept from an earlier one left out.
    let drawStart = 0;
    let drawnHere = 0;
    const drew = (drawn: number) => {
      const seconds = (performance.now() - drawStart) / 1000;
      const perSecond = seconds > 0 ? drawnHere / seconds : 0;
      report.frames = { drawn, of: frames, perSecond: Math.round(perSecond * 10) / 10, stages: Math.min(stages, frames) };
      if (perSecond > 0 && drawnHere >= 2 * stages) report.left = Math.round((frames - drawn) / perSecond);
      progress(drawn / frames);
    };
    for (const [s, e] of plan) {
      if (signal.aborted) throw new Error('The export was cancelled.');
      const name = segment([s, e]);
      if (!kept.has(name.slice(work.length + 1))) {
        // Every stage, opened for the first segment drawn; one that fails to open fails the export.
        const wanted = Math.min(stages, e - s) - 1 - others.length;
        if (wanted > 0) {
          const opening = await Promise.allSettled(Array.from({ length: wanted }, openStage));
          for (const one of opening) if (one.status === 'fulfilled') others.push(one.value), opened.push(one.value);
          const refused = opening.find((one) => one.status === 'rejected');
          if (refused) throw refused.reason;
        }
        if (report.step === 'open') {
          step('draw');
          drawStart = performance.now();
        }
        for (let crashes = 0; ; crashes++) {
          const drawing = [stage, ...others].slice(0, Math.max(1, Math.min(stages, e - s)));
          const before = drawnHere;
          try {
            await drawSegment(drawing, film, video, s, e, `${name}.partial.mp4`, ffmpeg, signal, (n) => {
              drawnHere = before + n;
              drew(done + n);
            });
            break;
          } catch (error) {
            // A GPU process that crashed is the machine's, not the film's (a graphics driver's, under many clips at once,
            // now and then): the segment is drawn again from its start, the crashed stages replaced by new ones.
            const crashed = drawing.filter((one) => one.crashed?.());
            if (!crashed.length || signal.aborted) throw error;
            if (crashes === SEGMENT_CRASHES)
              throw new Error(`Chrome's GPU process crashed ${crashes + 1} times while it drew the frames from ${(s / film.fps).toFixed(1)} s, so the export stopped. ${GPU_HINT}`);
            console.error(`oms: Chrome's GPU process crashed drawing the frames from ${(s / film.fps).toFixed(1)} s; they are drawn again in a new Chrome.`);
            drawnHere = before;
            report.redrawn++;
            tell();
            for (const one of crashed) {
              opened.splice(opened.indexOf(one), 1);
              await Promise.resolve(one.close()).catch(() => {});
              const fresh = await openStage();
              opened.push(fresh);
              if (one === stage) stage = fresh;
              else others[others.indexOf(one)] = fresh;
            }
          }
        }
        await rename(`${name}.partial.mp4`, name);
      }
      done += e - s;
      progress(done / frames);
    }
    // Every segment kept from an earlier export: none was drawn.
    if (report.step === 'open') step('draw');
    delete report.left;
    step('join');
    // The segments as they are, one after another; one segment is the picture itself.
    let picture = segment(plan[0]!);
    if (plan.length > 1) {
      const list = join(work, 'segments.txt');
      // Whole paths: ffmpeg resolves a name in the list as a URL against the list's, which a # in the folder cuts short.
      // A quote is closed, escaped and opened again, as the list's syntax has it.
      await writeFile(list, plan.map((range) => `file '${segment(range).replaceAll("'", "'\\''")}'\n`).join(''));
      picture = join(work, 'picture.mp4');
      await run(ffmpeg, ['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', picture]);
    }
    step('sound');
    const seconds = frames / film.fps;
    const sounds = settings?.muted ? [] : await soundInputs(dir, ffmpeg, [...film.sounds, ...film.narration.map(spokenSound)], output);
    const mix = settings?.muted ? null : await mixSounds(sounds, seconds, ffmpeg, work, film.narration);
    const finish = mix && loudness !== null ? await loudnessFinish(ffmpeg, mix, seconds, loudness) : mixFinish(seconds);
    const mode = settings?.subtitles ?? (film.captions ? 'srt' : 'both');
    const subtitles = mode === 'none' ? '' : srt(film);
    if (subtitles) await writeFile(partialSubtitles, subtitles);
    const track = subtitles && (mode === 'both' || mode === 'track');
    const subtitleInput = 1 + (mix ? 1 : 0);
    const label = settings?.muted ? [] : aiLabel(await aiSpeechIn(dir, film.narration));
    await run(ffmpeg, [
      '-i',
      picture,
      ...(mix ? [...MIX_FORMAT, '-i', mix] : []),
      ...(track ? ['-i', partialSubtitles] : []),
      '-map',
      '0:v',
      '-c:v',
      'copy',
      ...(settings?.codec === 'hevc' ? ['-tag:v', 'hvc1'] : []),
      ...(mix ? ['-filter_complex', `[1:a]${finish}[aout]`, '-map', '[aout]', '-c:a', 'aac', '-b:a', '192k'] : []),
      ...(track ? ['-map', `${subtitleInput}:s`, '-c:s', 'mov_text', '-metadata:s:s:0', 'language=und'] : []),
      // The picture's own metadata (a source's label among it) is not carried over: the label is written once, here.
      '-map_metadata',
      '-1',
      ...(title ? ['-metadata', `title=${title}`] : []),
      ...label,
      '-movflags',
      label.length ? '+faststart+use_metadata_tags' : '+faststart',
      partial,
    ]);
    await rename(partial, file);
    if (subtitles && (mode === 'both' || mode === 'srt')) await rename(partialSubtitles, subtitlesFile(file));
    whole = true;
    report.done = 1;
    step('sound');
  } finally {
    await Promise.allSettled(opened.map((photographer) => photographer.close()));
    await rm(partial, { force: true });
    await rm(partialSubtitles, { force: true });
    // Kept to resume only while the video is not whole; the mix and the joined picture are made again each time.
    if (resume && !whole) {
      for (const name of await readdir(work).catch(() => [] as string[])) if (!/^\d{7}-\d{7}\.mp4$/.test(name)) await rm(join(work, name), { force: true });
    } else await rm(work, { recursive: true, force: true });
  }
}

/**
 * Draws frames [s, e) of the film with `stages` into a video segment at `file`: stage c draws frames s + c, s + c + n…,
 * and frame i goes to the encoder when frame i - 1 has. The first failure, or a cancel, stops every stage: a cancel at
 * once, without waiting for a frame being drawn, which a stage that stopped answering would never give back.
 */
async function drawSegment(
  drawing: PhotoStage[],
  film: { fps: number },
  video: string[],
  s: number,
  e: number,
  file: string,
  ffmpeg: string,
  signal: AbortSignal,
  onDrawn: (frames: number) => void,
): Promise<void> {
  const encoder = spawn(
    ffmpeg,
    ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(film.fps), '-c:v', 'png', '-i', '-', ...video, '-frames:v', String(e - s), file],
    { stdio: ['pipe', 'ignore', 'pipe'] },
  );
  let stderr = '';
  encoder.stderr.on('data', (data) => {
    stderr = (stderr + data).slice(-4000);
  });
  encoder.stdin.on('error', () => {});
  const finished = new Promise<void>((done, fail) => {
    encoder.on('error', fail);
    encoder.on('close', (code) => (code === 0 ? done() : fail(new Error(`ffmpeg exited ${code}: ${stderr.trim().split('\n').slice(-3).join(' / ')}`))));
  });
  finished.catch(() => {});
  let unlisten = () => {};
  const cancelled = new Promise<never>((_, stop) => {
    const cancel = () => stop(new Error('The export was cancelled.'));
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel, { once: true });
    unlisten = () => signal.removeEventListener('abort', cancel);
  });
  cancelled.catch(() => {});
  /** What a stage waits for, given up on as the export is cancelled. */
  const unlessCancelled = <T>(promise: Promise<T>): Promise<T> => Promise.race([promise, cancelled]);
  try {
    let next = s;
    let broken: unknown = null;
    const waiting = new Map<number, { go: () => void; stop: (error: unknown) => void }>();
    const turn = (i: number) =>
      broken ? Promise.reject(broken) : i === next ? Promise.resolve() : new Promise<void>((go, stop) => waiting.set(i, { go, stop }));
    const draw = async (photographer: PhotoStage, first: number) => {
      for (let i = first; i < e; i += drawing.length) {
        if (broken) throw broken;
        if (signal.aborted) throw new Error('The export was cancelled.');
        const time = i / film.fps;
        const png = await unlessCancelled(photographer.png(time)).catch((error: unknown) => {
          const clip = error instanceof Error && /<Video> "([^"\n]+)":/.exec(error.message);
          if (!clip) throw error;
          throw new Error(`Could not draw ${clip[1]} at ${time.toFixed(3)} s in the film. ${error.message}`);
        });
        await unlessCancelled(turn(i));
        if (broken) throw broken;
        await unlessCancelled(write(encoder.stdin, png));
        onDrawn(i + 1 - s);
        next = i + 1;
        waiting.get(next)?.go();
        waiting.delete(next);
      }
    };
    const drawn = await Promise.allSettled(
      drawing.map((photographer, c) =>
        draw(photographer, s + c).catch((error) => {
          // The first failure stops every stage: those waiting for a turn, and those drawing, at their next frame.
          if (!broken) broken = error;
          for (const waiter of waiting.values()) waiter.stop(broken);
          waiting.clear();
          throw error;
        }),
      ),
    );
    if (broken || drawn.some((result) => result.status === 'rejected')) throw broken;
    encoder.stdin.end();
  } catch (error) {
    encoder.kill('SIGKILL');
    await finished.catch(() => {});
    await rm(file, { force: true });
    throw error;
  } finally {
    unlisten();
  }
  await finished;
}
