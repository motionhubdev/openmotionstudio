import { crc32, deflateSync } from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { reviewBuild } from '../review';
import { TechnicalCheck } from '../technical';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Stage } from '../capture';
const film = {
  width: 1920,
  height: 1080,
  fps: 30,
  seconds: 6,
  layers: [],
  sounds: [],
  captions: false,
  voice: null,
  narration: [],
  speech: {},
  scenes: [
    { id: 'intro', start: 0, duration: 3, layers: [], lines: [] },
    { id: 'end', start: 3, duration: 3, layers: [], lines: [] },
  ],
};
const stage = () => ({ film, png: vi.fn().mockResolvedValue(Buffer.from('')), inspect: vi.fn().mockResolvedValue({ outside: [], unloaded: [] }), close: vi.fn() }) as unknown as Stage;
it('shares the running and finished check with export, but rejects changed media at save time', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'oms-check-'));
  const check = new TechnicalCheck();
  const open = vi.fn(async () => ({ ...stage(), served: new Set(['clip.mp4']) }));
  const rebuild = vi.fn();
  const run = (force = false) => check.run({ version: 1, ok: true, errors: [] }, dir, open, '', rebuild, force);
  try {
    await writeFile(join(dir, 'clip.mp4'), 'original');
    const first = run();
    expect(run(true)).toBe(first);
    expect((await first).issues).toEqual([]);
    expect(run()).toBe(first);
    await check.assertCurrent(first);
    expect(open).toHaveBeenCalledOnce();
    const fresh = run(true);
    await fresh;
    expect(open).toHaveBeenCalledTimes(2);
    await writeFile(join(dir, 'clip.mp4'), 'replaced clip');
    await expect(check.assertCurrent(fresh)).rejects.toThrow('changed');
    expect(rebuild).toHaveBeenCalledOnce();
    const stale = run();
    check.clear();
    await expect(stale).rejects.toThrow('changed');
  } finally {
    check.clear();
    await rm(dir, { recursive: true, force: true });
  }
});

it('blocks export on a missing audio track even if every sampled picture draws', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'oms-sound-'));
  const check = new TechnicalCheck();
  const open = async () => {
    const s = stage();
    s.film = { ...s.film, sounds: [{ src: 'media/missing.wav', at: 0 } as Stage['film']['sounds'][number]] };
    return { ...s, served: new Set<string>() };
  };
  try {
    const result = await check.run({ version: 1, ok: true, errors: [] }, dir, open, '', vi.fn(), false);
    expect(result.issues).toMatchObject([{ kind: 'export', severity: 'error', text: expect.stringContaining('media/missing.wav') }]);
  } finally {
    check.clear();
    await rm(dir, { recursive: true, force: true });
  }
});

it('samples each scene and closes the renderer', async () => {
  const s = stage();
  const result = await reviewBuild({ ok: true, version: 4, errors: [] }, async () => s);
  expect(result.checkedFrames).toBe(6); // 0, half a second into each scene, both middles, the last frame
  expect(result.issues).toEqual([]);
  expect(s.png).toHaveBeenCalledWith(1.5);
  expect(s.png).toHaveBeenCalledWith(4.5);
  expect(s.close).toHaveBeenCalledOnce();
});
it('reports the failing moment and always releases the renderer', async () => {
  const s = stage();
  vi.mocked(s.png).mockRejectedValue(new Error('Missing picture'));
  const result = await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s);
  expect(result.issues).toMatchObject([{ kind: 'runtime', time: 0, text: 'Missing picture' }]);
  expect(s.close).toHaveBeenCalledOnce();
});
it('draws a frame again in a new renderer after one\'s GPU crashed, and reports a GPU that keeps crashing', async () => {
  /** A renderer whose GPU crashes at 1.5 s: that frame refused, and it says so. */
  const crashing = () => {
    const s = stage();
    let crashed = false;
    vi.mocked(s.png).mockImplementation(async (t: number) => {
      if (t >= 1.5) crashed = true;
      if (crashed) throw new Error("Chrome's GPU process crashed");
      return Buffer.from('');
    });
    return Object.assign(s, { crashed: () => crashed });
  };
  const opened = [crashing(), stage()];
  const open = vi.fn(async () => opened.shift()!);
  const first = opened[0]!;
  const second = opened[1]!;
  const result = await reviewBuild({ ok: true, version: 1, errors: [] }, open);
  expect(result.issues).toEqual([]);
  expect(result.checkedFrames).toBe(6);
  expect(second.png).toHaveBeenCalledWith(1.5);
  expect(first.close).toHaveBeenCalledOnce();
  expect(second.close).toHaveBeenCalledOnce();

  const always = vi.fn(async () => crashing());
  const failed = await reviewBuild({ ok: true, version: 1, errors: [] }, always);
  expect(always).toHaveBeenCalledTimes(4);
  expect(failed.issues).toMatchObject([{ kind: 'runtime', time: 1.5, text: "Chrome's GPU process crashed" }]);
});
it('does not try to draw a failed bundle', async () => {
  const open = vi.fn();
  const r = await reviewBuild({ ok: false, version: 2, errors: ['Syntax error'] }, open);
  expect(open).not.toHaveBeenCalled();
  expect(r.issues[0]?.text).toBe('Syntax error');
});
it('distinguishes an export blocker from an intentional overflow warning', async () => {
  const s = stage();
  s.film = { ...film, width: 1919, scenes: [{ ...film.scenes[0]!, layers: [{ id: 'bleed', x: -10, y: 0, w: 100, h: 100, z: 0 }] }] };
  const r = await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s);
  expect(r.issues.map((i) => i.severity)).toEqual(['error', 'warning']);
});

it('says once each text past the frame, and each face that never loaded, at the first frame it shows in', async () => {
  const s = stage();
  vi.mocked(s.inspect)
    .mockResolvedValueOnce({ outside: [], unloaded: [] })
    .mockResolvedValue({
      outside: [{ layer: 'figure', text: '约 6 倍', edges: ['left'] }, { layer: 'figure', text: '计算值', edges: ['bottom'] }],
      unloaded: [{ layer: 'title', family: 'Noto Sans SC', chars: '' }, { layer: 'note', family: 'sans-serif', chars: '天空' }],
    });
  const result = await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s);
  const outside = result.issues.filter((issue) => issue.id.startsWith('outside-'));
  const faces = result.issues.filter((issue) => issue.id.startsWith('face-'));
  expect(outside).toHaveLength(1);
  expect(outside[0]).toMatchObject({ kind: 'layout', severity: 'warning', time: 0.5 }); // the second frame drawn: half a second into the intro
  expect(outside[0]!.text).toContain('layer “figure” (“约 6 倍” and 1 more) runs past the frame\'s left and bottom edge');
  expect(faces.map((face) => face.text)).toEqual([
    "Layer “title” sets text in “Noto Sans SC”, which neither the film nor its motion loads, so to this machine's fallback. Frames differ between machines. Declare a face that has them from the project's files, or use one the motion ships.",
    "Characters the faces it loads lack fall to this machine's own sans-serif face: layer “note” (“天空”). Frames differ between machines. Declare a face that has them from the project's files, or use one the motion ships.",
  ]);
});

it("names every layer and character a face draws over the frames drawn, the captions' too, once", async () => {
  const s = stage();
  vi.mocked(s.inspect)
    .mockResolvedValueOnce({ outside: [], unloaded: [{ layer: 'cover-title', family: 'sans-serif', chars: '圆缺' }] })
    .mockResolvedValueOnce({ outside: [], unloaded: [] })
    .mockResolvedValue({
      outside: [],
      unloaded: [
        { layer: 'ending-title', family: 'sans-serif', chars: '弦' },
        { layer: 'captions', family: 'sans-serif', chars: '缺蚀' },
      ],
    });
  const faces = (await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s)).issues.filter((issue) => issue.id.startsWith('face-'));
  expect(faces).toHaveLength(1);
  expect(faces[0]).toMatchObject({ id: 'face-sans-serif', time: 0 });
  expect(faces[0]!.text).toBe(
    "Characters the faces it loads lack fall to this machine's own sans-serif face: layer “cover-title” (“圆缺”), layer “ending-title” (“弦”), the captions (“缺蚀”). Frames differ between machines. Declare a face that has them from the project's files, or use one the motion ships.",
  );
});

it('says each pair of placed layers of a scene that overlap, not those that only touch or fill the frame', async () => {
  const s = stage();
  s.film = {
    ...film,
    width: 1920,
    height: 1080,
    scenes: [{ ...film.scenes[0]!, id: 'cover', layers: [
      { id: 'ground', x: 0, y: 0, w: 1920, h: 1080, z: 0 },
      { id: 'title', x: 80, y: 64, w: 1760, h: 170, z: 1 },
      { id: 'stage', x: 80, y: 214, w: 1760, h: 760, z: 2 },
      { id: 'note', x: 80, y: 974, w: 600, h: 60, z: 3 },
    ] }],
  };
  const overlaps = (await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s)).issues.filter((issue) => issue.id.startsWith('overlap-'));
  expect(overlaps.map((issue) => issue.text)).toEqual([
    'Layers “title” and “stage” in scene “cover” overlap by 1760×20 px at x 80, y 214. Give each its own part of the frame, or draw what overlaps on purpose in one layer.',
  ]);
});

it("says a scene that still shows none of its layers half a second in, not one whose picture is in, nor by the film's own ground", async () => {
  const s = stage();
  const box = { x: 0, y: 0, w: 1920, h: 1080, z: 0 };
  s.film = { ...film, layers: [{ ...box, id: 'ground' }], scenes: [
    { ...film.scenes[0]!, layers: [{ ...box, id: 'title' }] },
    { ...film.scenes[1]!, layers: [{ ...box, id: 'chart' }, { ...box, id: 'note' }] },
  ] };
  let at = -1;
  vi.mocked(s.png).mockImplementation(async (t: number) => ((at = t), Buffer.from('')));
  // The intro is in by half a second; the end shows only the film's ground then.
  vi.mocked(s.inspect).mockImplementation(async () => ({ outside: [], unloaded: [], shown: at === 3.5 ? ['ground'] : ['ground', 'title', 'chart'] }));
  const result = await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s);
  expect(result.issues).toEqual([{
    id: 'empty-end',
    kind: 'layout',
    severity: 'warning',
    text: "Scene “end” still shows none of its layers at 3.50 s, 0.50 s after it opens: the film's ground alone. Have its picture in by then, and bring in later only what its lines add.",
    time: 3.5,
    scene: 'end',
  }]);
});

/** A 64 × 32 PNG as Chrome writes one: dark, with a light 16 px box at `x`, and `speckle` pixels of it a shade off. */
function picture(x: number, speckle = 0): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(64, 0);
  header.writeUInt32BE(32, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Array.from({ length: 32 }, (_, y) => {
    const row = Buffer.alloc(1 + 64 * 4);
    row[0] = y % 2 ? 2 : 1; // the Up and Sub filters, as a real encoder mixes them
    const pixels = Array.from({ length: 64 }, (_, px) => {
      const inBox = px >= x && px < x + 16 && y >= 8 && y < 24;
      const shade = inBox ? 230 - (y * 64 + px < speckle ? 90 : 0) : 20;
      return [shade, shade, shade, 255];
    });
    for (let px = 0; px < 64; px++)
      for (let c = 0; c < 4; c++) {
        const here = pixels[px]![c]!;
        const before = row[0] === 1 ? (px ? pixels[px - 1]![c]! : 0) : 0;
        row[1 + px * 4 + c] = (here - before) & 0xff;
      }
    return { row, pixels };
  });
  // Up filtered rows hold the difference from the row above.
  for (let y = 1; y < 32; y += 2) for (let i = 0; i < 64 * 4; i++) rows[y]!.row[1 + i] = (rows[y]!.pixels[i >> 2]![i & 3]! - rows[y - 1]!.pixels[i >> 2]![i & 3]!) & 0xff;
  const pixels = deflateSync(Buffer.concat(rows.map((r) => r.row)));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', pixels), chunk('IEND', Buffer.alloc(0))]);
}

it('draws scenes again after the rest, latest first, and says one whose picture depends on what was drawn before', async () => {
  const s = stage();
  s.film = { ...film, seconds: 9, scenes: [...film.scenes, { id: 'outro', start: 6, duration: 3, layers: [], lines: [] }] };
  const order: number[] = [];
  let last = -1;
  // The end scene draws on what the last frame left, as a canvas never cleared would; the others from their time alone.
  vi.mocked(s.png).mockImplementation(async (t: number) => {
    order.push(t);
    const png = picture(t >= 3 && t < 6 ? Math.round(last * 4) : 8);
    last = t;
    return png;
  });
  const result = await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s);
  expect(order.slice(-3)).toEqual([7.5, 4.5, 1.5]); // each scene's middle again, once all were drawn
  expect(result.checkedFrames).toBe(8); // the moments sampled, each counted once
  expect(result.issues).toEqual([{
    id: 'unsteady-end',
    kind: 'runtime',
    severity: 'warning',
    text: 'Scene “end” drew a visibly different picture at 4.50 s when drawn again after later frames. A frame must come from its time alone: no Math.random (use seededRandom), clock, timer, requestAnimationFrame, CSS animation or transition, and nothing kept from an earlier frame, such as a canvas drawn on without being cleared. The export draws frames in any order, several at once, so the film would flicker or jump.',
    time: 4.5,
    scene: 'end',
  }]);
});

it('does not draw again after a frame failed to draw', async () => {
  const s = stage();
  vi.mocked(s.png).mockResolvedValueOnce(Buffer.from('')).mockRejectedValue(new Error('Missing picture'));
  const result = await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s);
  expect(s.png).toHaveBeenCalledTimes(2);
  expect(result.issues.map((issue) => issue.id)).toEqual(['drawing']);
});

it('lets two draws of a frame differ in a few pixels at an edge, as Chrome rasterises text differently', async () => {
  const s = stage();
  let drawn = 0;
  vi.mocked(s.png).mockImplementation(async () => picture(8, drawn++ % 2 ? 40 : 0));
  const result = await reviewBuild({ ok: true, version: 1, errors: [] }, async () => s);
  expect(result.issues).toEqual([]);
});
