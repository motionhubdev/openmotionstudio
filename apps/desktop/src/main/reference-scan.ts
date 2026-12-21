// Local low-resolution evidence. Keep media out of reports, the project and the cache.
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { trackRegion, trackSeed, TRACK_WIDTH, TRACK_HEIGHT } from './reference-track';
import { spectrumEvidence } from './reference-spectrum';

import { dynamics } from './reference-dynamics';

const run = promisify(execFile);
const width = 96, height = 64, pixels = width * height, rate = 16000;
const round = (n: number) => Math.round(n * 1000) / 1000;
const db = (power: number) => Math.round(100 * Math.log10(Math.max(1e-10, power))) / 10;
export const SCAN_SECONDS = 30;

type Change = { time: number; kind: 'cut' | 'local' | 'flash'; region: number; strength: number; until?: number };

// Compare 4x4 cells as well as the whole frame. Report the first 64 events and count the rest.
function difference(data: Buffer, a: number, b: number) {
  const cells = new Float64Array(16);
  let total = 0;
  for (let i = 0; i < pixels; i++) {
    const delta = Math.abs(data[a * pixels + i]! - data[b * pixels + i]!);
    const cell = 4 * Math.floor(i / (pixels / 4)) + Math.floor(i % width / (width / 4));
    cells[cell] = cells[cell]! + delta;
    total += delta;
  }
  const max = Math.max(...cells);
  return { mean: total / pixels, region: cells.indexOf(max), strength: Math.round(max * 16 / pixels) };
}

function visual(data: Buffer, times: number[]) {
  if (!times.length || times.length * pixels !== data.length) throw new Error('Could not pair frames with timestamps. Try a shorter range.');
  const changes: Change[] = [];
  let baseline = 0;
  for (let i = 1; i < times.length; i++) {
    const d = difference(data, i - 1, i);
    const threshold = Math.max(15, 2.5 * baseline);
    baseline = baseline * .8 + Math.min(d.strength, 40) * .2;
    if (d.strength < threshold) continue;
    const { region, strength } = d;
    const time = times[i]!;
    const event: Change = { time, region, strength, kind: d.mean > 32 ? 'cut' : 'local' };
    // A brief excursion returning to the previous picture is one event, not two shots.
    for (let j = i + 1; j < times.length && j <= i + 3 && times[j]! - time <= .125; j++) {
      if (difference(data, i - 1, j).strength <= Math.min(10, strength * .25)) {
        event.kind = 'flash';
        event.until = times[j]!;
        i = j;
        break;
      }
    }
    changes.push(event);
  }
  return { frames: times.length, firstPts: times[0], lastPts: times.at(-1), changes: changes.slice(0, 64), omitted: changes.length - Math.min(64, changes.length) };
}

// Mono RMS and first-order low-pass energy are proxies, not LUFS, instrument labels or beat truth.
export function audioEvidence(pcm: Buffer, from: number, detailed=false) {
  const levels: { time: number; rmsDbFS: number; lowRatio: number }[] = [];
  const onsets: number[] = [];
  const energy: number[] = [];
  const step = rate / 100;
  let low = 0, sum = 0, bass = 0, block = 0, last = -10;
  const samples = pcm.length / 2;
  const alpha = 1 - Math.exp(-2 * Math.PI * 160 / rate);
  for (let i = 0; i < samples; i++) {
    const x = pcm.readInt16LE(2 * i) / 32768;
    low += alpha * (x - low);
    bass += low * low;
    block += x * x;
    sum += x * x;
    if ((i + 1) % step === 0) {
      const power = block / step;
      const t = from + (i + 1 - step) / rate;
      const previous = energy.at(-1);
      if (previous !== undefined && power > .0001 && power > 4 * previous && t - last >= .06) {
        onsets.push(round(t));
        last = t;
      }
      energy.push(power);
      block = 0;
    }
    if ((i + 1) % rate === 0 || i + 1 === samples) {
      levels.push({ time: round(from + Math.floor(i / rate)), rmsDbFS: db(sum / (i % rate + 1)), lowRatio: sum ? round(bass / sum) : 0 });
      sum = bass = 0;
    }
  }
  // Repeated intervals, not downbeats. Include competing rates and abstain for sparse input.
  const votes = new Map<number, number>();
  for (let i = 0; i < onsets.length; i++) {
    for (let j = i + 1; j < onsets.length; j++) {
      const delta = onsets[j]! - onsets[i]!;
      if (delta > 1) break;
      if (delta < .3) continue;
      const bpm = Math.round(60 / delta);
      votes.set(bpm, (votes.get(bpm) ?? 0) + 1);
    }
  }
  const tempoCandidates = [...votes].filter(([, n]) => n >= Math.max(4, onsets.length * .3))
    .sort((a, b) => b[1] - a[1]).slice(0, 3).map(([bpm, pairs]) => ({ bpm, pairs }));
  const micro = detailed ? [] as number[] : undefined;
  if (micro) for (let i=0;i+1<energy.length;i+=2)
    micro.push(db((energy[i]!+energy[i+1]!)/2));
  return { micro, ...spectrumEvidence(pcm, from, detailed), levels, onsets: onsets.slice(0, 96), omitted: Math.max(0, onsets.length - 96), tempoCandidates };
}

function sourceWindow(file: string, from: number, to: number) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || from >= to || to - from > SCAN_SECONDS + 1e-6)
    throw new Error('Scan a positive interval of at most 30 seconds.');
  // Keep input timestamps relative to the container start, including a delayed audio stream.
  const seek = Math.max(0, from - .5); // pre-roll for packets that straddle the requested start
  return ['-nostdin', '-hide_banner', '-nostats', '-protocol_whitelist', 'file,pipe', '-copyts', '-start_at_zero',
    '-ss', String(seek), '-t', String(to - seek), '-i', file];
}

export function scanAudioReference(ffmpeg: string, file: string, from: number, to: number, detailed = false) {
  return audioWindow(ffmpeg, sourceWindow(file, from, to), from, to, from, detailed);
}

async function decode(ffmpeg: string, args: string[], from: number, to: number, hasAudio: boolean, seed?: [number,number], detailed=false) {
  const options = { encoding: 'buffer' as const, timeout: 60000, maxBuffer: 24 * 1024 * 1024, windowsHide: true };
  async function frames(width: number, height: number) {
    const { stdout, stderr } = await run(ffmpeg, [...args, '-map', '0:V:0', '-vf',
      `trim=start=${from}:end=${to},scale=${width}:${height},format=gray,showinfo`, '-vsync', '0', '-f', 'rawvideo', 'pipe:1'], options);
    const pts = Array.from(stderr.toString().matchAll(/\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:\s*([\d.e+-]+)/g), match => Number(match[1]));
    if (!pts.length || pts.length * width * height !== stdout.length) throw new Error('Unpaired frames.');
    return { stdout, pts };
  }
  const { stdout, pts } = await frames(width, height);
  const detail = seed ? await frames(TRACK_WIDTH, TRACK_HEIGHT) : undefined;
  const video = { ...visual(stdout, pts), dynamics: detailed ? dynamics(stdout,pts) : undefined, track: detail && seed ? trackRegion(detail.stdout, detail.pts, seed) : undefined };
  const audio = hasAudio ? await audioWindow(ffmpeg, args, from, to, from, detailed) : null;
  return { from, to, video, audio };
}

type Scan = ReturnType<typeof decode>;
const cache = new Map<string, { file: string; scan: Scan }>();
export function forgetScan(file: string) {
  for (const [key, entry] of cache) if (entry.file === file) cache.delete(key);
}

export async function scanReference(ffmpeg: string, file: string, from: number, to: number, hasAudio: boolean, track?: unknown, detailed=false) {
  const seed = track === undefined ? undefined : trackSeed(track);
  if (seed && to - from > 6.000001) throw new Error('Track one shot of up to 6 seconds.');
  const args = sourceWindow(file, from, to);
  const info = await stat(file);
  const key = JSON.stringify([ffmpeg, file, info.size, info.mtimeMs, from, to, hasAudio, seed, detailed]);
  const existing = cache.get(key);
  if (existing) return existing.scan;
  if (cache.size >= 24) cache.delete(cache.keys().next().value!);
  const scan = decode(ffmpeg, args, from, to, hasAudio, seed, detailed).catch(() => {
    if (cache.get(key)?.scan === scan) cache.delete(key);
    throw new Error('Reference scan failed. Check the streams or try a shorter interval.');
  });
  cache.set(key, { file, scan });
  return scan;
}

// Meter before mono conversion. Preserve the original channel layout and sample rate for R128.
async function audioWindow(ffmpeg: string, args: string[], from: number, to: number, offset = from, detailed=false) {
  const options = { encoding: 'buffer' as const, timeout: 60000, maxBuffer: 2 * 1024 * 1024, windowsHide: true };
  const trim = `asetpts=PTS-${offset}/TB,aresample=async=1:first_pts=0,atrim=duration=${to-from}`;
  const meter = 'ebur128=peak=true:framelog=verbose';
  const extract = (measure: boolean) => run(ffmpeg, [...args, '-map', '0:a:0', '-af',
    trim + (measure ? ',' + meter : '') + ',aresample=16000', '-ac', '1', '-f', 's16le', 'pipe:1'], options);
  // Minimal FFmpeg builds may omit the loudness filter.
  const { stdout, stderr } = await extract(true).catch(() => extract(false));
  const summary = stderr.toString().split('Summary:').at(-1) ?? '';
  const integrated = Number(/I:\s*(-?[\d.]+) LUFS/.exec(summary)?.[1]);
  const peak = Number(/Peak:\s*(-?[\d.]+) dBFS/.exec(summary)?.[1]);
  const loudness = Number.isFinite(integrated) && Number.isFinite(peak)
    ? { integratedLufs: integrated > -70 ? integrated : null, truePeakDbtp: peak } : null;
  return { ...audioEvidence(stdout,from,detailed), loudness };
}

// Rendered cue timing is measured from the mix, not inferred from <Sound at>.
export async function mixEvidence(ffmpeg: string, file: string, start: number, end: number, detailed=false) {
  return audioWindow(ffmpeg, ['-nostdin', '-hide_banner', '-nostats', '-f', 'f32le', '-ar', '48000', '-ac', '2',
    '-ss', String(start), '-t', String(end-start), '-i', file], start, end, 0, detailed);
}
