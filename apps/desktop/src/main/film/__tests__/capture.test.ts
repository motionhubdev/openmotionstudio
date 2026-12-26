import { SEEK_FORMAT } from '../serve';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import ffmpegStatic from 'ffmpeg-static';
import { COVER_SIDE, SCENE_STILLS, type ExportReport, type Stage, exportFrames, jpegSize, sceneStills, seekCopies, stillsDir } from '../capture';
import { buildDir } from '../film';
import type { FilmInfo } from '../../../shared/preview';

vi.mock('electron', () => ({}));

const film = {
  width: 1920,
  height: 1080,
  fps: 30,
  seconds: 6,
  scenes: [
    { id: 'intro', start: 0, duration: 4, layers: [], lines: [] },
    { id: 'outro', start: 4, duration: 2, layers: [], lines: [] },
  ],
  layers: [],
} as unknown as FilmInfo;

/** A stage that photographs nothing: each frame is the time it was asked for. */
function fakeStage() {
  const times: number[] = [];
  const stage: Stage = {
    film,
    frame: async (t) => {
      times.push(t);
      const bytes = Buffer.from(`frame at ${t}`);
      return { getSize: () => ({ width: film.width, height: film.height }), resize: () => ({ toJPEG: () => bytes }) } as never;
    },
    png: async () => Buffer.from(''),
    inspect: async () => ({ outside: [], unloaded: [] }),
    served: new Set(),
    close: vi.fn(),
  };
  return { stage, times, open: vi.fn(async () => stage) };
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-stills-'));
  await mkdir(buildDir(dir), { recursive: true });
  await writeFile(join(buildDir(dir), 'film-1.js'), 'the first film');
  await writeFile(join(buildDir(dir), 'film-2.js'), 'the second film');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('the scenes photographed for the timeline', () => {
  it('takes each scene evenly through it, and closes the stage', async () => {
    const { open, times, stage } = fakeStage();
    const stills = await sceneStills(dir, 1, open);
    expect(Object.keys(stills)).toEqual(['intro', 'outro']);
    expect(stills.intro).toHaveLength(SCENE_STILLS);
    expect(stills.intro![0]).toMatch(/^data:image\/jpeg;base64,/);
    expect(times.slice(0, SCENE_STILLS)).toEqual([1 / 3, 1, 5 / 3, 7 / 3, 3, 11 / 3]);
    expect(times[SCENE_STILLS]).toBeCloseTo(4 + 1 / 6);
    expect(stage.close).toHaveBeenCalled();
  });

  it('takes the cover once, sharper than the frames, from the first scene after its entrance', async () => {
    const { open, times } = fakeStage();
    const widths: number[] = [];
    const stage = await open();
    const frame = stage.frame;
    stage.frame = async (t) => {
      const image = await frame(t);
      return { getSize: image.getSize, resize: ({ width }: { width: number }) => (widths.push(width), image.resize({ width })) } as never;
    };
    await sceneStills(dir, 1, async () => stage);
    expect(times.at(-1)).toBeCloseTo(0.6 * 4);
    expect(widths.at(-1)).toBe(COVER_SIDE);
    expect(String(await readFile(join(dir, '.oms', 'cover.jpg')))).toBe(`frame at ${times.at(-1)}`);

    await rm(join(dir, '.oms', 'cover.jpg'));
    const again = fakeStage();
    await sceneStills(dir, 1, again.open);
    expect(again.times).toHaveLength(1);
    expect(again.stage.close).toHaveBeenCalled();
    expect(String(await readFile(join(dir, '.oms', 'cover.jpg')))).toBe(`frame at ${again.times[0]}`);
  });

  it('takes again a cover kept smaller than the Studio takes them now, and keeps one as large', async () => {
    const jpeg = (width: number, height: number) => {
      const sof = Buffer.from([0xff, 0xc0, 0, 17, 8, 0, 0, 0, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
      sof.writeUInt16BE(height, 5);
      sof.writeUInt16BE(width, 7);
      return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]), sof]);
    };
    expect(jpegSize(jpeg(640, 1138))).toEqual({ width: 640, height: 1138 });
    expect(jpegSize(Buffer.from('not a picture'))).toBeNull();
    await sceneStills(dir, 1, fakeStage().open);
    await writeFile(join(dir, '.oms', 'cover.jpg'), jpeg(640, 1138));
    const small = fakeStage();
    await sceneStills(dir, 1, small.open);
    expect(small.times).toHaveLength(1);
    await writeFile(join(dir, '.oms', 'cover.jpg'), jpeg(720, 1280));
    const large = fakeStage();
    await sceneStills(dir, 1, large.open);
    expect(large.open).not.toHaveBeenCalled();
  });

  it('keeps one file, in .oms/thumbs, and photographs the same build only once', async () => {
    const first = fakeStage();
    const stills = await sceneStills(dir, 1, first.open);
    expect(await readdir(stillsDir(dir))).toEqual([expect.stringMatching(/^[0-9a-f]{16}\.json$/)]);
    expect(stillsDir(dir)).toBe(join(dir, '.oms', 'thumbs'));

    const again = fakeStage();
    expect(await sceneStills(dir, 1, again.open)).toEqual(stills);
    expect(again.open).not.toHaveBeenCalled();
  });

  it('a new build replaces the last one’s file and touches nothing else', async () => {
    await sceneStills(dir, 1, fakeStage().open);
    const [old] = await readdir(stillsDir(dir));
    await sceneStills(dir, 2, fakeStage().open);
    const kept = await readdir(stillsDir(dir));
    expect(kept).toHaveLength(1);
    expect(kept[0]).not.toBe(old);
    expect((await readdir(buildDir(dir))).sort()).toEqual(['film-1.js', 'film-2.js']);
  });

  it('writes nothing when the film fails to draw', async () => {
    const { stage } = fakeStage();
    stage.frame = async () => {
      throw new Error('The frame at 1.00 s took longer than 60 s.');
    };
    await expect(sceneStills(dir, 1, async () => stage)).rejects.toThrow('took longer');
    expect(stage.close).toHaveBeenCalled();
    await expect(readdir(stillsDir(dir))).rejects.toThrow();
    await expect(readFile(join(dir, '.oms', 'cover.jpg'))).rejects.toThrow();
  });
});

describe('the copies of a build\'s clips an export seeks in', () => {
  const ffmpeg = ffmpegStatic as unknown as string;
  /** Each frame's time and whether it is a key frame, as ffmpeg's showinfo says. */
  const shown = (file: string) => {
    const said = spawnSync(ffmpeg, ['-hide_banner', '-i', file, '-vf', 'showinfo', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    return [...said.matchAll(/pts_time:([\d.]+).*?iskey:(\d)/g)].map(([, at, key]) => ({ at: Number(at), key: key === '1' }));
  };

  it('makes one for each clip the build names, with a key frame every 12 frames and every frame at its time', async () => {
    const output = buildDir(dir);
    // 3 s at 25 fps with one key frame, as a camera might record it.
    execFileSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=25:duration=3', '-c:v', 'libx264', '-g', '250', '-pix_fmt', 'yuv420p', join(output, 'clip-AB12.mp4')]);
    await writeFile(join(output, 'unused-CD34.mp4'), 'a clip no build names');
    await writeFile(join(output, 'film-3.js'), 'const clip = "./clip-AB12.mp4";');
    await mkdir(join(output, 'seek'));
    await writeFile(join(output, 'seek', 'gone-EF56.mp4'), 'a copy of a clip no longer in the film');
    const cached = SEEK_FORMAT + 'clip-AB12.mp4';
    await writeFile(join(output, 'seek', 'clip-AB12.mp4'), 'legacy copy');
    const shares: number[] = [];
    await seekCopies(output, 3, ffmpeg, new AbortController().signal, (share) => shares.push(share));
    expect(await readdir(join(output, 'seek'))).toEqual([cached]);
    expect(shares.at(-1)).toBe(1);
    const recorded = shown(join(output, 'clip-AB12.mp4'));
    const copy = shown(join(output, 'seek', cached));
    expect(copy.map(({ at }) => at)).toEqual(recorded.map(({ at }) => at));
    expect(copy.flatMap(({ key }, i) => (key ? [i] : []))).toEqual([0, 12, 24, 36, 48, 60, 72]);

    // Made once: a second export finds it.
    const made = (await stat(join(output, 'seek', cached))).mtimeMs;
    await seekCopies(output, 3, ffmpeg, new AbortController().signal);
    expect((await stat(join(output, 'seek', cached))).mtimeMs).toBe(made);

    // A folder every film shares, oms's cache, keeps other films' copies, and finds this film's.
    const shared = join(dir, 'cache');
    await mkdir(shared);
    await writeFile(join(shared, 'another-film-GH78.mp4'), "another film's copy");
    await writeFile(join(shared, cached), 'copied by an earlier render');
    await seekCopies(output, 3, ffmpeg, new AbortController().signal, () => {}, shared);
    expect((await readdir(shared)).sort()).toEqual(['another-film-GH78.mp4', cached].sort());
    expect(await readFile(join(shared, cached), 'utf8')).toBe('copied by an earlier render');
  }, 60_000);

  it('holds the preceding picture across a missing frame without resampling the clip', async () => {
    const output = buildDir(dir);
    const src = 'arm-AB12.mp4';
    await writeFile(join(output, 'film-3.js'), JSON.stringify(src));
    execFileSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=128x96:rate=60:duration=2',
      '-vf', "select='not(eq(n,77))'", '-fps_mode', 'passthrough', '-c:v', 'libx264', join(output, src)]);
    await seekCopies(output, 3, ffmpeg, new AbortController().signal);
    const copy = join(output, 'seek', SEEK_FORMAT + src);
    const times = shown(copy).map(frame => frame.at);
    expect(times).toEqual(shown(join(output, src)).map(frame => frame.at));
    expect(times[76]).toBeCloseTo(76 / 60, 4);
    expect(times[77]).toBeCloseTo(1.3, 4);
    const info = spawnSync(ffmpeg, ['-i', copy, '-vf', 'showinfo', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    expect(info).not.toContain('type:B');
  }, 60_000);

  it('leaves a clip it cannot copy, or whose alpha a copy would drop, to be drawn as it is', async () => {
    const output = buildDir(dir);
    await writeFile(join(output, 'broken-AB12.mp4'), 'not a video');
    execFileSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=32x24:rate=10:duration=1,format=rgba', '-c:v', 'png', join(output, 'alpha-CD34.mov')]);
    await writeFile(join(output, 'film-3.js'), '"./broken-AB12.mp4" "./alpha-CD34.mov"');
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    await seekCopies(output, 3, ffmpeg, new AbortController().signal);
    expect(await readdir(join(output, 'seek'))).toEqual([]);
    expect(said.mock.calls[0]?.[0]).toMatch(/broken-AB12\.mp4 is drawn as it was recorded/);
    said.mockRestore();
  }, 30_000);
});

describe('an export drawn by several stages', () => {
  const small = { ...film, width: 32, height: 16, fps: 10, seconds: 3, sounds: [], narration: [], lines: [], scenes: [{ id: 'all', start: 0, duration: 3, layers: [], lines: [] }] } as unknown as FilmInfo;
  const ffmpeg = ffmpegStatic as unknown as string;

  /** A PNG of one colour, from the frame's time, so each frame differs and its place in the video can be checked. */
  function png(t: number): Buffer {
    const crc = (bytes: Buffer) => {
      let c = ~0;
      for (const byte of bytes) for (let k = 0, x = (c ^ byte) & 0xff; k < 8; k++) x = x & 1 ? 0xedb88320 ^ (x >>> 1) : x >>> 1, k === 7 && (c = (c >>> 8) ^ x);
      return ~c >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
      const body = Buffer.concat([Buffer.from(type), data]);
      const out = Buffer.alloc(12 + data.length);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE(crc(body), 8 + data.length);
      return out;
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(small.width, 0);
    header.writeUInt32BE(small.height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    const shade = Math.round((t / small.seconds) * 255);
    const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(small.width * 3, shade)]);
    const pixels = deflateSync(Buffer.concat(Array.from({ length: small.height }, () => row)));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
  }

  /** Stages that draw each frame after a random wait, so they finish out of order; `fail` makes one throw at a frame. */
  function stages(fail?: number) {
    const opened: { close: ReturnType<typeof vi.fn> }[] = [];
    const open = vi.fn(async () => {
      const stage = {
        film: small,
        png: async (t: number) => {
          await new Promise((done) => setTimeout(done, Math.random() * 5));
          if (fail !== undefined && Math.round(t * small.fps) === fail) throw new Error(`No frame ${fail}`);
          return png(t);
        },
        inspect: async () => ({ outside: [], unloaded: [] }),
        close: vi.fn(),
      };
      opened.push(stage);
      return stage;
    });
    return { open, opened };
  }

  it('identifies a failed clip by name and film time even when rendering in parallel', async () => {
    const open = async () => {
      const stage = await stages().open();
      stage.png = async (t) => {
        if (Math.round(t * small.fps) === 7) throw new Error('Error: <Video> "arm.mp4": timed out');
        return png(t);
      };
      return stage;
    };
    await expect(exportFrames(dir, 1, join(dir, 'failure.mp4'), () => {}, new AbortController().signal, open, ffmpeg,
      { output: buildDir(dir), stages: 2 })).rejects.toThrow('Could not draw arm.mp4 at ' + (7 / small.fps).toFixed(3) + ' s in the film.');
  });

  const frames = (file: string) =>
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'framemd5', '-'], { encoding: 'utf8' })
      .split('\n')
      .filter((line) => line && !line.startsWith('#'));

  it('writes the same video however many stages draw it, and closes every one', async () => {
    const one = stages();
    await exportFrames(dir, 1, join(dir, 'one.mp4'), () => {}, new AbortController().signal, one.open, ffmpeg, { output: buildDir(dir), stages: 1 });
    const three = stages();
    await exportFrames(dir, 1, join(dir, 'three.mp4'), () => {}, new AbortController().signal, three.open, ffmpeg, { output: buildDir(dir), stages: 3 });
    expect(three.open).toHaveBeenCalledTimes(3);
    expect(three.opened.every((stage) => stage.close.mock.calls.length === 1)).toBe(true);
    expect(frames(join(dir, 'three.mp4'))).toEqual(frames(join(dir, 'one.mp4')));
    expect(frames(join(dir, 'one.mp4'))).toHaveLength(small.seconds * small.fps);
  }, 30_000);

  it('labels an export holding synthesized speech in its metadata, and one wholly recorded not at all', async () => {
    await mkdir(join(dir, 'voice'), { recursive: true });
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=1', '-c:a', 'libmp3lame', join(dir, 'voice', 'a.mp3')]);
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=330:r=48000:d=1', '-c:a', 'libmp3lame', join(dir, 'voice', 'b.mp3')]);
    await writeFile(join(dir, 'voice', 'a.json'), JSON.stringify({ text: 'A', voice: 'recording:me', seconds: 1, words: [] }));
    await writeFile(join(dir, 'voice', 'b.json'), JSON.stringify({ text: 'B', voice: 'recording:me', by: 'minimax:omsabc12345', seconds: 1, words: [] }));
    const tags = (file: string) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'ffmetadata', '-'], { encoding: 'utf8' });
    for (const [name, narration] of [
      ['recorded', [{ line: 'a', src: 'voice/a.mp3', at: 0, until: 1 }]],
      ['filled', [{ line: 'a', src: 'voice/a.mp3', at: 0, until: 1 }, { line: 'b', src: 'voice/b.mp3', at: 1, until: 2 }]],
    ] as const) {
      const open = async () => ({ film: { ...small, narration }, png: async (t: number) => png(t), inspect: async () => ({ outside: [], unloaded: [] }), close: vi.fn() });
      await exportFrames(dir, 1, join(dir, `${name}.mp4`), () => {}, new AbortController().signal, open as never, ffmpeg, { output: buildDir(dir) });
    }
    expect(tags(join(dir, 'recorded.mp4'))).not.toMatch(/AIGC|AI-synthesized|title=/);
    const filled = tags(join(dir, 'filled.mp4'));
    expect(filled).toMatch(/comment=Contains AI-synthesized speech \((MiniMax|minimax)\), made with OpenMotionStudio/);
    const aigc = JSON.parse(/AIGC=(.*)/.exec(filled)![1]!.replace(/\\(.)/g, '$1'));
    expect(aigc).toMatchObject({ Label: '1', ContentProducer: 'OpenMotionStudio', ContentPropagator: '' });
    expect(aigc.ProduceID).toMatch(/^[0-9a-f-]{36}$/);
  }, 30_000);

  it("tags the MP4 with the film's title, and an untitled film's with none", async () => {
    const open = async () => ({ film: small, png: async (t: number) => png(t), inspect: async () => ({ outside: [], unloaded: [] }), close: vi.fn() });
    await exportFrames(dir, 1, join(dir, 'titled.mp4'), () => {}, new AbortController().signal, open as never, ffmpeg, { output: buildDir(dir), title: '晨光里的第一杯 = "1"' });
    const tags = execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', join(dir, 'titled.mp4'), '-f', 'ffmetadata', '-'], { encoding: 'utf8' });
    expect(tags).toContain('title=晨光里的第一杯 \\= "1"');
  }, 30_000);

  it('draws at the requested cadence and size, with independent codec, sound and subtitle choices', async () => {
    const source = {
      ...small, seconds: 1,
      scenes: [{ ...small.scenes[0]!, duration: 1, lines: [{ id: 'l', text: 'Hello.', start: 0.2, end: 0.8 }] }],
      narration: [{ src: 'voice/missing.mp3' }],
    } as unknown as FilmInfo;
    for (const subtitles of ['both', 'track', 'srt', 'none'] as const) {
      const times: number[] = [];
      const setOutput = vi.fn(async () => {});
      const open = async () => ({ ...fakeStage().stage, film: source, setOutput, png: async (t: number) => { times.push(t); return png(t); } });
      const file = join(dir, `${subtitles}.mp4`);
      const hevc = subtitles === 'track';
      const sidecar = join(dir, `${subtitles}.srt`);
      await writeFile(sidecar, 'Unrelated');
      await exportFrames(dir, 1, file, () => {}, new AbortController().signal, open, ffmpeg, {
        stages: 2, segmentFrames: 12,
        settings: { width: 128, height: 64, fps: 24, codec: hevc ? 'hevc' : 'h264', quality: 'ultra', muted: true, subtitles, preset: 'original' },
      });
      expect(setOutput).toHaveBeenCalledTimes(2);
      expect(times.sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i / 24));
      const info = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr;
      expect(info).toMatch(hevc ? /Video: hevc .*hvc1.*128x64.*24 fps/ : /Video: h264 .*128x64.*24 fps/);
      expect(info).not.toMatch(/Audio:|AIGC/);
      expect(info.includes('Subtitle: mov_text')).toBe(['both', 'track'].includes(subtitles));
      expect(await readFile(sidecar, 'utf8')).toContain(['both', 'srt'].includes(subtitles) ? 'Hello.' : 'Unrelated');
    }
  }, 30_000);

  it('carries the lines as a subtitle track, but not in a film that draws them as captions; SubRip beside it either way', async () => {
    const said = { ...small, scenes: [{ ...small.scenes[0]!, lines: [{ id: 'l', text: 'Hello.', start: 0.5, end: 2 }] }] } as unknown as FilmInfo;
    const streams = (file: string) => {
      try {
        execFileSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        return '';
      } catch (error) {
        return String((error as { stderr: string }).stderr);
      }
    };
    for (const [name, captions] of [['soft', false], ['drawn', true]] as const) {
      const open = async () => ({ film: { ...said, captions }, png: async (t: number) => png(t), inspect: async () => ({ outside: [], unloaded: [] }), close: vi.fn() });
      await exportFrames(dir, 1, join(dir, `${name}.mp4`), () => {}, new AbortController().signal, open, ffmpeg, { output: buildDir(dir) });
      expect(await readFile(join(dir, `${name}.srt`), 'utf8')).toContain('Hello.');
    }
    expect(streams(join(dir, 'soft.mp4'))).toMatch(/Subtitle: mov_text/);
    expect(streams(join(dir, 'drawn.mp4'))).not.toMatch(/Subtitle/);
  }, 30_000);

  it('stops every stage at the first failure, and leaves no video', async () => {
    const failing = stages(7);
    const file = join(dir, 'failed.mp4');
    await expect(exportFrames(dir, 1, file, () => {}, new AbortController().signal, failing.open, ffmpeg, { output: buildDir(dir), stages: 3 })).rejects.toThrow('No frame 7');
    expect(failing.opened.every((stage) => stage.close.mock.calls.length === 1)).toBe(true);
    expect((await readdir(dir)).filter((name) => name.startsWith('failed'))).toEqual([]);
  }, 30_000);

  it("joins its segments into a file whose name holds a # and a quote, which ffmpeg's list would cut a path at", async () => {
    const drawn = stages();
    const file = join(dir, "Weekly #3 · it's.mp4");
    await exportFrames(dir, 1, file, () => {}, new AbortController().signal, drawn.open, ffmpeg, { output: buildDir(dir), segmentFrames: 20 });
    expect(spawnSync(ffmpeg, ['-i', file, '-map', '0:v', '-f', 'null', '-'], { encoding: 'utf8' }).status).toBe(0);
  }, 60_000);

  it('tells each step in order with what it took, the frames drawn and the time left', async () => {
    const drawn = stages();
    const reports: ExportReport[] = [];
    await exportFrames(dir, 1, join(dir, 'told.mp4'), (_, report) => reports.push(report), new AbortController().signal, drawn.open, ffmpeg, { output: buildDir(dir), stages: 2, segmentFrames: 20 });
    const steps = reports.map((report) => report.step).filter((step, i, all) => step !== all[i - 1]);
    expect(steps).toEqual(['clips', 'open', 'draw', 'join', 'sound']);
    const last = reports.at(-1)!;
    expect(last.done).toBe(1);
    expect(Object.keys(last.took)).toEqual(['clips', 'open', 'draw', 'join', 'sound']);
    expect(Object.values(last.took).every((seconds) => seconds! >= 0)).toBe(true);
    expect(last.frames).toMatchObject({ drawn: small.seconds * small.fps, of: small.seconds * small.fps, stages: 2 });
    expect(last.left).toBeUndefined();
    // While it draws, the time left is reckoned by its rate, and comes down to nothing.
    const reckoned = reports.filter((report) => report.step === 'draw' && report.left !== undefined).map((report) => report.left!);
    expect(reckoned.length).toBeGreaterThan(0);
    expect(reports.map((report) => report.done)).toEqual(reports.map((report) => report.done).sort((a, b) => a - b));
  }, 60_000);

  it('draws a segment again in a new stage when a stage\'s GPU crashed, and gives up on one that keeps crashing', async () => {
    /** Stages the first `crashing` of which crash at frame 12: their frame refused, and they say so. */
    const crashy = (crashing: number) => {
      const opened: { close: ReturnType<typeof vi.fn>; crashed: () => boolean }[] = [];
      const drawn: number[] = [];
      const open = vi.fn(async () => {
        let crashed = false;
        const doomed = opened.length < crashing;
        const stage = {
          film: small,
          png: async (t: number) => {
            const frame = Math.round(t * small.fps);
            if (doomed && frame >= 12) crashed = true;
            if (crashed) throw new Error("Chrome's GPU process crashed");
            drawn.push(frame);
            return png(t);
          },
          inspect: async () => ({ outside: [], unloaded: [] }),
          crashed: () => crashed,
          close: vi.fn(),
        };
        opened.push(stage);
        return stage;
      });
      return { open, opened, drawn };
    };
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const once = crashy(1);
    const shares: number[] = [];
    let redrawn = 0;
    await exportFrames(dir, 1, join(dir, 'redrawn.mp4'), (share, report) => (shares.push(share), (redrawn = report.redrawn)), new AbortController().signal, once.open, ffmpeg, { output: buildDir(dir), stages: 2, segmentFrames: 20 });
    expect(frames(join(dir, 'redrawn.mp4'))).toHaveLength(small.seconds * small.fps);
    // Two stages, the crashed one replaced by a third; each closed once.
    expect(once.opened).toHaveLength(3);
    expect(once.opened.every((stage) => stage.close.mock.calls.length === 1)).toBe(true);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(said.mock.calls.some(([text]) => /drawn again in a new Chrome/.test(String(text)))).toBe(true);
    expect(redrawn).toBe(1);

    const always = crashy(Infinity);
    await expect(
      exportFrames(dir, 1, join(dir, 'crashing.mp4'), () => {}, new AbortController().signal, always.open, ffmpeg, { output: buildDir(dir), stages: 2, segmentFrames: 20 }),
    ).rejects.toThrow(/crashed 4 times while it drew the frames from 0\.0 s/);
    expect(always.opened.every((stage) => stage.close.mock.calls.length === 1)).toBe(true);
    expect((await readdir(dir)).filter((name) => name.startsWith('crashing'))).toEqual([]);
    said.mockRestore();
  }, 60_000);

  it('joins its segments as they are, and resumes from the ones a stopped export finished', async () => {
    const resume = join(dir, 'resume');
    const file = join(dir, 'resumed.mp4');
    const output = join(dir, 'bundle');
    await mkdir(output);
    await writeFile(join(output, 'film-1.js'), 'the film');
    const failing = stages(25);
    await expect(
      exportFrames(dir, 1, file, () => {}, new AbortController().signal, failing.open, ffmpeg, { output, stages: 2, resume, segmentFrames: 10 }),
    ).rejects.toThrow('No frame 25');
    const [kept] = await readdir(resume);
    expect((await readdir(join(resume, kept!))).sort()).toEqual(['0000000-0000010.mp4', '0000010-0000020.mp4']);
    expect((await readdir(dir)).filter((name) => name.startsWith('resumed'))).toEqual([]);

    const drawn: number[] = [];
    const counting = stages();
    const open = vi.fn(async (version: number) => {
      const stage = await counting.open();
      return { ...stage, png: async (t: number) => (drawn.push(Math.round(t * small.fps)), stage.png(t)) };
    });
    await exportFrames(dir, 1, file, () => {}, new AbortController().signal, open, ffmpeg, { output, stages: 2, resume, segmentFrames: 10 });
    expect(Math.min(...drawn)).toBe(20);
    expect(drawn).toHaveLength(10);
    expect(frames(file)).toHaveLength(small.seconds * small.fps);
    expect(await readdir(resume)).toEqual([]);
  }, 60_000);

  it('makes the same length of video in segments as in one', async () => {
    const many = stages();
    await exportFrames(dir, 1, join(dir, 'many.mp4'), () => {}, new AbortController().signal, many.open, ffmpeg, { output: buildDir(dir), stages: 3, segmentFrames: 7 });
    expect(frames(join(dir, 'many.mp4'))).toHaveLength(small.seconds * small.fps);
    const probe = (() => { try { return execFileSync(ffmpeg, ['-hide_banner', '-i', join(dir, 'many.mp4')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (error) { return String((error as { stderr: string }).stderr); } })();
    expect(probe).toMatch(/Duration: 00:00:03\.0/);
    expect((await readdir(dir)).filter((name) => name.includes('partial'))).toEqual([]);
  }, 60_000);

  it('is cancelled between frames', async () => {
    const cancel = new AbortController();
    const drawn = stages();
    const file = join(dir, 'cancelled.mp4');
    const done = exportFrames(dir, 1, file, (share) => share > 0.3 && cancel.abort(), cancel.signal, drawn.open, ffmpeg, { output: buildDir(dir), stages: 2 });
    await expect(done).rejects.toThrow('cancelled');
    expect(drawn.opened.every((stage) => stage.close.mock.calls.length === 1)).toBe(true);
    expect((await readdir(dir)).filter((name) => name.startsWith('cancelled'))).toEqual([]);
  }, 30_000);

  it('is cancelled while a stage never gives back its frame, and closes every stage', async () => {
    const cancel = new AbortController();
    const drawn = stages();
    const open = vi.fn(async () => {
      const stage = await drawn.open();
      // From frame 20 on, this stage's Chrome no longer answers: its frame never comes.
      const draw = stage.png;
      stage.png = (t: number) => (Math.round(t * small.fps) >= 20 ? new Promise<Buffer>(() => {}) : draw(t));
      return stage;
    });
    const file = join(dir, 'stuck.mp4');
    let shown = 0;
    const done = exportFrames(dir, 1, file, (share) => (shown = share), cancel.signal, open, ffmpeg, { output: buildDir(dir), stages: 2 });
    while (shown < 19 / (small.seconds * small.fps)) await new Promise((wait) => setTimeout(wait, 20));
    await new Promise((wait) => setTimeout(wait, 100));
    cancel.abort();
    await expect(done).rejects.toThrow('cancelled');
    expect(drawn.opened.every((stage) => stage.close.mock.calls.length === 1)).toBe(true);
    expect((await readdir(dir)).filter((name) => name.startsWith('stuck'))).toEqual([]);
  }, 30_000);
});
