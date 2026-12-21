// Run with OMS_AV_REPORT=<new.json> to retain the per-clip observations. No network or model.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegStatic from 'ffmpeg-static';
import { expect, it, vi } from 'vitest';
import { scanReference, forgetScan } from '../reference-scan';
import { findCuts, studyTimes } from '../references';

vi.mock('electron', () => ({}));

const ffmpeg = ffmpegStatic!;
const pulse = (start: number, step: number) => Array.from({ length: Math.ceil((4 - start) / step) }, (_, i) => start + i * step);
const cuts = Array.from({ length: 19 }, (_, i) => (i + 1) / 5);
const box = 'drawbox=x=28:y=20:w=50:h=50:c=white:t=fill:enable=';
const full = 'drawbox=c=white:t=fill:enable=';
type Fixture = { id: string; filter?: string; cuts?: number[]; changes?: number[]; sounds?: number[]; fps?: number; bed?: number; lag?: number };
const fixtures: Fixture[] = [
  { id: 'hard', filter: full + 'gte(n\\,60)', cuts: [2], sounds: [2], lag: 0 },
  { id: 'fast', filter: full + 'mod(floor(n/6)\\,2)', cuts, sounds: pulse(.2, .5) },
  { id: 'flash', filter: full + 'between(n\\,32\\,33)', changes: [32/30, 34/30], sounds: [] },
  { id: 'local-flash', filter: box + 'between(n\\,32\\,33)', changes: [32/30, 34/30], sounds: [1.1], lag: 1.1-32/30 },
  { id: 'panel', filter: box + 'gte(n\\,48)', changes: [2], fps: 24, sounds: [1.9], lag: -.1 },
  { id: 'double', filter: box + 'between(n\\,25\\,49)', changes: [1,2], fps: 25, sounds: [1.12,2.12], lag: .12 },
  { id: 'one-frame', filter: box + 'eq(n\\,90)', changes: [1.5,91/60], fps: 60 },
  { id: 'syncopation', sounds: [.2,.45,.7,1.075,1.2,1.7,2.2,2.45,2.7,3.075,3.2,3.7], bed: 330 },
  { id: 'tempo-change', sounds: [.2,.7,1.2,1.7,2.2,2.6,3,3.4,3.8] },
  { id: 'steady-bed', bed: 110, sounds: [] },
  { id: 'steady-beat', sounds: pulse(.25,.5), bed: 440 },
  { id: 'silent', sounds: [] },
];

function make(dir: string, sample: Fixture) {
  const file = join(dir, sample.id + '.mkv');
  const args = ['-v','error','-f','lavfi','-i','color=black:s=320x180:d=4:r=' + (sample.fps ?? 30)];
  if (sample.sounds) {
    const pcm = Buffer.alloc(8000 * 4 * 2);
    for (let i = 0; i < pcm.length / 2; i++) {
      const t = i / 8000;
      let v = sample.bed ? .04 * Math.sin(2 * Math.PI * sample.bed * t) : 0;
      for (const s of sample.sounds) if (t >= s && t < s + .04) v += .65 * Math.sin(2 * Math.PI * 900 * t) * Math.exp(-65 * (t - s));
      pcm.writeInt16LE(Math.round(v * 32767), 2*i);
    }
    const path = join(dir, 'audio.pcm');
    writeFileSync(path, pcm);
    args.push('-f','s16le','-ar','8000','-ac','1','-i',path,'-c:a','pcm_s16le');
  }
  if (sample.filter) args.push('-vf', sample.filter);
  execFileSync(ffmpeg, [...args,'-c:v','ffv1',file]);
  return file;
}

// Sorted one-to-one matching. An extra detection can never count as a second hit.
function score(truth: number[], found: number[], tolerance: number) {
  let i = 0, hits = 0;
  for (const x of found) {
    while (i < truth.length && truth[i]! < x - tolerance) i++;
    if (i < truth.length && Math.abs(truth[i]! - x) <= tolerance) { hits++; i++; }
  }
  return { hits, extra: found.length - hits, missed: truth.length - hits };
}

it('measures audiovisual event coverage on twelve known timelines', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oms-bench-'));
  try {
    const rows = [];
    for (const sample of fixtures) {
      const file = make(dir, sample);
      const detected = await findCuts(ffmpeg, file);
      const sheet = studyTimes({ seconds: 4, cuts: detected }, 0, 4, 12);
      const truth = sample.cuts ?? [];
      const tolerance = 2 / (sample.fps ?? 30);
      const sheetLastSeek = sheet.at(-1)!;
      const scan = await scanReference(ffmpeg, file, 0, 4, !!sample.sounds);
      expect(scan.video.frames).toBe(4 * (sample.fps ?? 30));
      const changes = scan.video.changes.flatMap(e => e.until === undefined ? [e.time] : [e.time, e.until]);
      const current = {
        cuts: score(truth, scan.video.changes.filter(e => e.kind === 'cut').map(e => e.time), tolerance),
        visual: score(sample.changes ?? truth, changes, .04),
        audio: sample.sounds ? score(sample.sounds, scan.audio!.onsets, .05) : null,
        offsetErrorMs: sample.lag === undefined ? null : Math.round(1000 * (scan.audio!.onsets[0]! - changes[0]! - sample.lag)),
      };
      rows.push({ id: sample.id, sheetLastSeek, ...current });
      if (sample.id === 'fast') expect(sheetLastSeek).toBeGreaterThanOrEqual(3.8);
      if (sample.id === 'steady-beat') {
        expect(scan.audio!.tempoCandidates[0]?.bpm).toBe(120);
        expect(await scanReference(ffmpeg, file, 0, 4, true)).toBe(scan);
        forgetScan(file);
        const part = await scanReference(ffmpeg, file, 2, 3, true);
        expect(part.video.firstPts).toBe(2);
        expect(part.audio!.onsets).toEqual([2.25, 2.75]);
      }
      if (sample.id === 'silent' || sample.id === 'steady-bed') expect(scan.audio!.tempoCandidates).toEqual([]);
      if (!sample.sounds) expect(scan.audio).toBeNull();
    }
    expect(rows).toHaveLength(12);

    if (process.env.OMS_AV_REPORT) writeFileSync(process.env.OMS_AV_REPORT, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx' });
    for (const { id, ...current } of rows) {
      for (const m of [current.cuts, current.visual, current.audio]) if (m) expect(m, id).toMatchObject({ extra: 0, missed: 0 });
      if (current.offsetErrorMs !== null) expect(Math.abs(current.offsetErrorMs), id).toBeLessThanOrEqual(40);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 60000);


it('preserves a delayed audio stream and variable frame spacing on the same clock', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oms-pts-'));
  try {
    const file = join(dir, 'delayed.mkv');
    execFileSync(ffmpeg, ['-v','error','-f','lavfi','-i','color=black:s=160x90:r=20:d=2',
      '-itsoffset','1.2','-f','lavfi','-i','sine=frequency=640:duration=0.3',
      '-vf', "drawbox=c=white:t=fill:enable='gte(t,1.1)',select='lt(t,1)+not(mod(n,2))'",
      '-vsync','0','-c:v','ffv1','-c:a','pcm_s16le',file]);
    const scan = await scanReference(ffmpeg, file, .8, 1.6, true);
    expect(scan.video.changes[0]?.time).toBeCloseTo(1.1, 2);
    expect(scan.audio?.onsets[0]).toBeCloseTo(1.2, 2);
    await expect(scanReference(ffmpeg, file, 0, 31, true)).rejects.toThrow('30 seconds');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 30000);

it('retains the Music Playbook tempo among candidates from a real soundtrack', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oms-track-'));
  try {
    const track = fileURLToPath(new URL('../../../resources/playbooks/music/files/media/beat.mp3', import.meta.url));
    const file = join(dir, 'track.mp4');
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=160x90:r=30:d=20',
      '-i', track, '-t', '20', '-c:v', 'mpeg4', '-c:a', 'aac', file]);
    const scan = await scanReference(ffmpeg, file, 0, 20, true);
    expect(scan.audio?.loudness?.truePeakDbtp).toBeGreaterThan(-30);
    expect(scan.audio?.loudness?.integratedLufs).toBeLessThan(0);
    await expect(scanReference(ffmpeg,file,0,7,true,[.5,.5])).rejects.toThrow('6 seconds');
    expect(scan.audio?.tempoCandidates.map(c => c.bpm)).toContain(120);
    expect(scan.video.changes).toEqual([]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 30000);
