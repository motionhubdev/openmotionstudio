import { dirname } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { BuildResult, FilmReview } from '../../shared/api';
import { located } from './film';
import { idleMedia, reminders } from './reminders';
import { seriesIssues } from './series';
import { mediaIssues } from './media-check';
import type { PhotoStage } from './stage';

/** The side of the squares two draws of a frame are compared in, in pixels. */
const SQUARE = 16;
/**
 * How far, of 255, one square's mean colour may move between two draws of a frame. Chrome rasterises text a little
 * differently depending on what it drew before: on the bundled examples the edges of a headline moved a square's mean
 * by up to 21; a box placed by Math.random, a canvas never cleared and a CSS animation moved one by 130 or more.
 */
const STEADY = 48;

/** The mean colour of each SQUARE-pixel square of a PNG as Chrome writes one: 8 bits, RGB or RGBA, not interlaced. */
export function pngSquares(png: Buffer): { width: number; height: number; means: Float64Array } {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const [depth, colour, , , interlace] = png.subarray(24, 29);
  if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace !== 0) throw new Error(`Not a PNG Chrome writes (depth ${depth}, colour ${colour}, interlace ${interlace}).`);
  const channels = colour === 6 ? 4 : 3;
  const data: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const columns = Math.ceil(width / SQUARE);
  const sums = new Float64Array(columns * Math.ceil(height / SQUARE) * 3);
  const counts = new Float64Array(sums.length / 3);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? row[i - channels]! : 0;
      const up = previous[i]!;
      const corner = i >= channels ? previous[i - channels]! : 0;
      const p = left + up - corner;
      const nearest = Math.abs(p - left) <= Math.abs(p - up) && Math.abs(p - left) <= Math.abs(p - corner) ? left : Math.abs(p - up) <= Math.abs(p - corner) ? up : corner;
      const predicted = filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? nearest : 0;
      row[i] = (row[i]! + predicted) & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const square = Math.floor(y / SQUARE) * columns + Math.floor(x / SQUARE);
      for (let c = 0; c < 3; c++) sums[square * 3 + c]! += row[x * channels + c]!;
      counts[square]!++;
    }
    previous = row;
  }
  return { width, height, means: sums.map((sum, i) => sum / counts[Math.floor(i / 3)]!) };
}

/** Whether two draws of one frame differ where a viewer would see it, not only in how text's edges were rasterised. */
function differs(a: Buffer, b: Buffer): boolean {
  if (a.equals(b)) return false;
  const [one, two] = [pngSquares(a), pngSquares(b)];
  if (one.width !== two.width || one.height !== two.height) return true;
  return one.means.some((mean, i) => Math.abs(mean - two.means[i]!) > STEADY);
}

/** Times the review opens a new stage after one's GPU process crashed, before it says the frame failed. */
const REVIEW_CRASHES = 3;

/**
 * Checks a fixed bundle. Sampling catches rendering failures, not every possible visual defect. With `bundle`, the
 * build's script, and `dir`, the project's folder, a page's error says where in the project's sources it was thrown.
 */
export async function reviewBuild(
  build: BuildResult | null,
  open: (version: number) => Promise<PhotoStage>,
  signal?: AbortSignal,
  where?: { bundle: string; dir: string; ffmpeg?: string; technical?: boolean },
): Promise<FilmReview> {
  const told = async (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    return where ? located(text, where.bundle, where.dir) : text;
  };
  const review: FilmReview = { version: build?.version ?? 0, checkedFrames: 0, issues: [] };
  if (!build?.ok) {
    review.issues = (build?.errors.length ? build.errors : ['The film is not ready yet.']).map((text, i) => ({
      id: `build-${i}`,
      kind: 'build',
      severity: 'error',
      text,
    }));
    return review;
  }
  let stage: PhotoStage | undefined;
  // The text every frame checked showed, for the reminder of the numbers the film shows.
  const texts = new Set<string>();
  // The pictures and clips every frame checked drew, with when, for the media check.
  const media: { layer: string; src: string; width: number; height: number; scale: number; time: number }[] = [];
  try {
    signal?.throwIfAborted();
    stage = await open(build.version);
    const film = stage.film;
    review.film = film;
    if (!Number.isInteger(film.width) || !Number.isInteger(film.height) || film.width % 2 || film.height % 2)
      review.issues.push({
        id: 'export-size',
        kind: 'export',
        severity: 'error',
        text: 'MP4 needs even, whole-pixel width and height. Ask the agent to adjust the film size.',
      });
    const layoutScenes = where?.technical ? [] : film.scenes;
    for (const scene of layoutScenes)
      for (const layer of scene.layers) {
        if (layer.x < 0 || layer.y < 0 || layer.x + layer.w > film.width || layer.y + layer.h > film.height)
          review.issues.push({
            id: `bounds-${scene.id}-${layer.id}`,
            kind: 'layout',
            severity: 'warning',
            text: `Layer “${layer.id}” extends beyond the frame. This may be intentional.`,
            time: scene.start + scene.duration / 2,
            scene: scene.id,
          });
      }
    // Layers are boxes of the frame that do not collide (the film skill): two placed boxes of a scene that overlap are said, each
    // pair once. A layer the size of the frame, where a component draws in the frame's own coordinates, is left out.
    for (const scene of layoutScenes) {
      const placed = scene.layers.filter((l) => !(l.x <= 0 && l.y <= 0 && l.x + l.w >= film.width && l.y + l.h >= film.height));
      for (const [i, a] of placed.entries())
        for (const b of placed.slice(i + 1)) {
          const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          if (w <= 0 || h <= 0) continue;
          review.issues.push({
            id: `overlap-${scene.id}-${a.id}-${b.id}`,
            kind: 'layout',
            severity: 'warning',
            text: `Layers “${a.id}” and “${b.id}” in scene “${scene.id}” overlap by ${Math.round(w)}×${Math.round(h)} px at x ${Math.round(Math.max(a.x, b.x))}, y ${Math.round(Math.max(a.y, b.y))}. Give each its own part of the frame, or draw what overlaps on purpose in one layer.`,
            time: scene.start + scene.duration / 2,
            scene: scene.id,
          });
        }
    }
    // Each scene once it has entered and at its middle, 85 % of the way through each line (where what it names has appeared), the end.
    const lineTimes = film.scenes.flatMap((s) => s.lines.map((line) => line.start + 0.85 * (line.end - line.start)));
    // Half a second into each scene (a quarter of a short one), once it has entered from the film's ground.
    const entered = new Map(film.scenes.map((s) => [s.start + Math.min(0.5, s.duration / 4), s] as const));
    const times = [...new Set([0, ...entered.keys(), ...film.scenes.map((s) => s.start + s.duration / 2), ...lineTimes, Math.max(0, film.seconds - 1 / film.fps)])]
      .filter((time) => time >= 0 && time < film.seconds)
      .sort((a, b) => a - b);
    /** In a face's characters: a whole text set in it. */
    const WHOLE = '';
    const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong']);
    const sceneAt = (time: number) => film.scenes.find((s) => time >= s.start && time < s.start + s.duration)?.id;
    const said = new Set<string>();
    // Each face text falls to, gathered over every frame drawn: by layer, the characters it draws ('' for whole texts).
    const faces = new Map<string, { family: string; layers: Map<string, Set<string>>; time: number }>();
    // A frame is a function of its time alone (the film skill): the export draws frames in any order, several stages at
    // once. Up to three scenes' middles, spread over the film, are drawn again after the rest, latest first, and must
    // come out the same, byte for byte.
    const middles = film.scenes.map((s) => s.start + s.duration / 2).filter((time) => times.includes(time));
    const again = [...new Set([middles[0], middles[Math.floor((middles.length - 1) / 2)], middles.at(-1)])].filter((time) => time !== undefined);
    const first = new Map<number, Buffer>();
    let drawn = true;
    let crashes = 0;
    for (let i = 0; i < times.length; i++) {
      const time = times[i]!;
      signal?.throwIfAborted();
      try {
        const png = await stage.png(time);
        if (again.includes(time)) first.set(time, png);
        review.checkedFrames++;
        const seen = await stage.inspect();
        for (const text of seen.texts ?? []) texts.add(text);
        for (const drawn of seen.media ?? []) media.push({ ...drawn, time });
        if (seen.assets?.length) review.assets = [...new Set([...(review.assets ?? []), ...seen.assets])];
        // A scene enters from the film's ground over about half a second (the film skill); one that still shows none of its own
        // layers then holds the ground alone.
        const opening = entered.get(time);
        if (!where?.technical && opening && opening.layers.length && seen.shown && !opening.layers.some((layer) => seen.shown!.includes(layer.id)))
          review.issues.push({
            id: `empty-${opening.id}`,
            kind: 'layout',
            severity: 'warning',
            text: `Scene “${opening.id}” still shows none of its layers at ${time.toFixed(2)} s, ${(time - opening.start).toFixed(2)} s after it opens: the film's ground alone. Have its picture in by then, and bring in later only what its lines add.`,
            time,
            scene: opening.id,
          });
        // One warning a layer, at the first frame it shows in: its first words, and every edge any of its text crosses.
        for (const layer of new Set(seen.outside.map((o) => o.layer))) {
          if (said.has(`outside|${layer}`)) continue;
          said.add(`outside|${layer}`);
          const texts = seen.outside.filter((o) => o.layer === layer);
          const edges = [...new Set(texts.flatMap((o) => o.edges))];
          const more = texts.length > 1 ? ` and ${texts.length - 1} more` : '';
          review.issues.push({
            id: `outside-${layer}`,
            kind: 'layout',
            severity: 'warning',
            text: `Text in layer “${layer}” (“${texts[0]!.text}”${more}) runs past the frame's ${edges.join(' and ')} edge at ${time.toFixed(2)} s. A component's coordinates are its layer's, not the frame's.`,
            time,
            scene: sceneAt(time),
          });
        }
        for (const { layer, family, chars } of seen.unloaded) {
          const key = family.toLowerCase();
          const face = faces.get(key) ?? { family, layers: new Map<string, Set<string>>(), time };
          faces.set(key, face);
          const drawn = face.layers.get(layer) ?? new Set<string>();
          face.layers.set(layer, drawn);
          if (!chars) drawn.add(WHOLE);
          for (const char of chars) drawn.add(char);
        }
      } catch (error) {
        if (signal?.aborted) throw error;
        // A GPU process that crashed is the machine's, not the film's: the frame is drawn again in a new stage.
        if (stage.crashed?.() && crashes++ < REVIEW_CRASHES) {
          await stage.close();
          stage = await open(build.version);
          i--;
          continue;
        }
        review.issues.push({
          id: 'drawing',
          kind: 'runtime',
          severity: 'error',
          text: await told(error),
          time,
          scene: film.scenes.find((s) => time >= s.start && time < s.start + s.duration)?.id,
        });
        drawn = false;
        break;
      }
    }
    for (const time of drawn ? [...again].reverse() : []) {
      signal?.throwIfAborted();
      if (!differs(first.get(time)!, await stage.png(time))) continue;
      const scene = sceneAt(time);
      review.issues.push({
        id: `unsteady-${scene}`,
        kind: 'runtime',
        severity: 'warning',
        text: `Scene “${scene}” drew a visibly different picture at ${time.toFixed(2)} s when drawn again after later frames. A frame must come from its time alone: no Math.random (use seededRandom), clock, timer, requestAnimationFrame, CSS animation or transition, and nothing kept from an earlier frame, such as a canvas drawn on without being cleared. The export draws frames in any order, several at once, so the film would flicker or jump.`,
        time,
        scene,
      });
    }
    // One warning a face, at the first frame it was seen in, naming every layer and every character that falls to it.
    for (const [key, { family, layers, time }] of faces) {
      const where = GENERIC.has(key) ? `this machine's own ${family} face` : `“${family}”, which neither the film nor its motion loads, so to this machine's fallback`;
      const place = (layer: string) => (layer === 'captions' ? 'the captions' : `layer “${layer}”`);
      const lacking = [...layers].filter(([, drawn]) => [...drawn].some((char) => char !== WHOLE)).map(([layer, drawn]) => {
        const chars = [...drawn].filter((char) => char !== WHOLE);
        return `${place(layer)} (“${chars.slice(0, 40).join('')}”${chars.length > 40 ? ` and ${chars.length - 40} more` : ''})`;
      });
      const whole = [...layers].filter(([, drawn]) => drawn.has(WHOLE)).map(([layer]) => place(layer));
      const said = [
        ...(lacking.length ? [`Characters the faces it loads lack fall to ${where}: ${lacking.join(', ')}.`] : []),
        ...(whole.length ? [`${whole.join(', ').replace(/^./, (c) => c.toUpperCase())} ${whole.length > 1 || whole[0] === 'the captions' ? 'set' : 'sets'} text in ${where}.`] : []),
      ];
      review.issues.push({
        id: `face-${key}`,
        kind: 'layout',
        severity: 'warning',
        text: `${said.join(' ')} Frames differ between machines. Declare a face that has them from the project's files, or use one the motion ships.`,
        time,
        scene: sceneAt(time),
      });
    }
    // What the person confirms, not the Studio: the licence of files not from the media library, the sources of numbers.
    // A reminder never blocks: one that cannot be gathered (a file locked or unreadable) is left out of this check.
    if (where && !where.technical) review.issues.push(...(await reminders(where.dir, film, [...texts]).catch(() => [])), ...(await seriesIssues(where.dir).catch(() => [])), ...(await idleMedia(where.dir).catch(() => [])));
    // What ffmpeg finds in the media it draws and plays; like a reminder, it never blocks: a file it cannot read is left out.
    if (where?.ffmpeg)
      review.issues.push(
        ...(await mediaIssues(where.dir, dirname(where.bundle), where.ffmpeg, film, media, signal).catch((error: unknown) => {
          if (signal?.aborted) throw error;
          return [];
        })),
      );
  } catch (error) {
    if (signal?.aborted) throw error;
    review.issues.push({ id: 'preview', kind: 'runtime', severity: 'error', text: await told(error) });
  } finally {
    await stage?.close();
  }
  return review;
}
