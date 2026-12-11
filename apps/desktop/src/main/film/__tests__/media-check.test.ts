import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getAppPath: () => '' }, protocol: {} }));

const { clipStretches, mediaIssues, soundLevel } = await import('../media-check');

const ffmpeg = ffmpegStatic!;
const run = (args: string[]) =>
  new Promise<void>((done, fail) =>
    execFile(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout: 60_000, windowsHide: true }, (error, _out, stderr) =>
      error ? fail(new Error(String(stderr))) : done(),
    ),
  );

let dir: string;
let output: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-media-check-'));
  output = join(dir, 'build-out');
  await mkdir(join(dir, 'media'), { recursive: true });
  await mkdir(output, { recursive: true });
  // 2 s of black, 3 s of moving noise, then 6 s of one still colour.
  await run([
    '-f', 'lavfi', '-i', 'color=black:s=320x180:d=2:r=25',
    '-f', 'lavfi', '-i', 'nullsrc=s=320x180:d=3:r=25,geq=random(1)*255:128:128',
    '-f', 'lavfi', '-i', 'color=0x3366cc:s=320x180:d=6:r=25',
    '-filter_complex', '[0][1][2]concat=n=3:v=1[v]', '-map', '[v]', '-pix_fmt', 'yuv420p', join(dir, 'media', 'clip.mp4'),
  ]);
  await run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-af', 'volume=-50dB', join(dir, 'media', 'quiet.wav')]);
  await run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-af', 'volume=20dB', join(dir, 'media', 'loud.wav')]);
  await run(['-f', 'lavfi', '-i', 'color=red:s=200x100:d=1', '-frames:v', '1', join(dir, 'media', 'small.png')]);
  // A 50 ms click: near -70 LUFS integrated, but heard.
  await run(['-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.05', '-af', 'volume=12dB', join(dir, 'media', 'click.wav')]);
}, 60_000);
afterAll(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }));

it('finds where a clip goes black and where it stands still', async () => {
  const { black, still } = await clipStretches(ffmpeg, join(dir, 'media', 'clip.mp4'));
  expect(black).toEqual([[0, 2]]);
  // The black start stands still too; the blue end stands still to the clip's end.
  expect(still!.at(-1)![0]).toBeGreaterThanOrEqual(5);
  expect(still!.at(-1)![1]).toBeCloseTo(11, 0);
}, 60_000);

it("reads a sound's loudness and true peak", async () => {
  expect((await soundLevel(ffmpeg, join(dir, 'media', 'quiet.wav'))).lufs).toBeLessThan(-40);
  expect((await soundLevel(ffmpeg, join(dir, 'media', 'loud.wav'))).peak).toBeGreaterThan(-0.1);
}, 60_000);

it('says what a film draws soft, and the clips and sounds it uses, once, keeping what ffmpeg found', async () => {
  const sound = (src: string) => ({ src, at: 0, dur: null, until: 2, trim: 0, loop: false, volume: 0, fadeIn: 0, fadeOut: 0 });
  const drawn = [
    { layer: 'logo', src: '/project/media/small.png', width: 200, height: 100, scale: 1.2, time: 0 },
    { layer: 'logo', src: '/project/media/small.png', width: 200, height: 100, scale: 3.4, time: 2 },
    { layer: 'demo', src: 'http://127.0.0.1:1/project/media/clip.mp4', width: 320, height: 180, scale: 1, time: 1 },
  ];
  const issues = await mediaIssues(dir, output, ffmpeg, { sounds: [sound('media/quiet.wav'), sound('./media/loud.wav'), sound('media/click.wav')] }, drawn);
  expect(issues.map((issue) => issue.id).sort()).toEqual(['black-media/clip.mp4', 'clipped-media/loud.wav', 'quiet-media/quiet.wav', 'soft-media/small.png', 'still-media/clip.mp4']);
  expect(issues.find((issue) => issue.id === 'soft-media/small.png')).toMatchObject({ time: 2, text: expect.stringContaining('3.4× its size in layer “logo”') });
  const report = JSON.parse(await readFile(join(dir, '.oms', 'media-report.json'), 'utf8'));
  expect(Object.keys(report).sort()).toEqual(['media/click.wav', 'media/clip.mp4', 'media/loud.wav', 'media/quiet.wav']);
  // Kept: the same findings again without ffmpeg reading anything (a missing ffmpeg would throw otherwise).
  expect((await mediaIssues(dir, output, join(dir, 'no-ffmpeg'), { sounds: [sound('media/quiet.wav')] }, drawn)).map((i) => i.id).sort()).toEqual([
    'black-media/clip.mp4',
    'quiet-media/quiet.wav',
    'soft-media/small.png',
    'still-media/clip.mp4',
  ]);
}, 120_000);

it("writes an inspection script that parses: a regular expression in it is escaped twice, once for the template literal", async () => {
  const { inspectScript } = await import('../../../shared/preview');
  // A bad pattern is an early error: the page would throw before inspecting anything.
  expect(() => new Function(`return ${inspectScript}`)).not.toThrow();
});
