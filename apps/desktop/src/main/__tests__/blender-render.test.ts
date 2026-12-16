import ffmpegStatic from 'ffmpeg-static';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent } from '../../shared/api';
import { type HeldBlender, type JobRecord, type RenderOptions, type RenderTurn, RenderJobs, heavyFrame, publish, renderApproval, stepAnswer, stepCode, wholePng } from '../blender-render';
import { keeping } from '../approvals';
import { BlenderBinding, CODE_TOOL } from '../blender';
import type { McpTool } from '../mcp';
import { SCENE, TIMEOUT_ANSWER, argsOf, boundBlender, fakeBlender, png } from './fixtures/mcp-for-blender';

let root: string;
let dir: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-render-'));
  dir = join(root, 'project');
  await mkdir(dir);
});
// Every job a test starts is settled before its folder goes (Windows refuses to remove a file ffmpeg still holds).
const made: RenderJobs[] = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((jobs) => jobs.close()));
  await rm(root, { recursive: true, force: true });
});

/** A fake encoder: the MP4's bytes are the frames' count, written once every frame is there. */
const fakeEncode: NonNullable<RenderOptions['encode']> = async (_ffmpeg, folder, _fps, total, signal) => {
  signal.throwIfAborted();
  expect((await readdir(join(folder, 'frames'))).length).toBe(total);
  await writeFile(join(folder, 'out.mp4'), `mp4 of ${total} frames`);
};

function jobs(options: Partial<RenderOptions> = {}, at = dir): RenderJobs {
  const made_ = new RenderJobs(at, { ffmpeg: () => ffmpegStatic!, encode: fakeEncode, ...options });
  made.push(made_);
  return made_;
}

type Run = HeldBlender['run'];

/** A turn whose Blender is held for the project in SCENE, as the binding settles it (blender.ts); `done` counts its ends. */
function turn(run: Run, more: Partial<RenderTurn> = {}): RenderTurn & { events: AgentEvent[]; controller: AbortController; done: ReturnType<typeof vi.fn> } {
  const controller = new AbortController();
  const events: AgentEvent[] = [];
  const done = vi.fn();
  return { signal: controller.signal, hold: async () => ({ file: SCENE.file, scene: SCENE.scene, settle: async () => ({ file: SCENE.file, scene: SCENE.scene }), run, done }), approve: async () => true, emit: (e) => events.push(e), wait: 5_000, ...more, events, controller, done };
}

const idOf = (said: string) => /job ([0-9a-f]{8})/.exec(said)![1]!;
const record = async (id: string, at = dir): Promise<JobRecord> => JSON.parse(await readFile(join(at, '.oms', 'jobs', id, 'job.json'), 'utf8'));
const mediaFiles = async () => (existsSync(join(dir, 'media')) ? (await readdir(join(dir, 'media'))).filter((f) => !f.startsWith('.')) : []);

describe('a render job in Blender (ADR 0042)', () => {
  it('renders frame by frame into .oms/jobs, shows real frames of the total, and puts only the MP4 in media/', async () => {
    const blender = fakeBlender();
    const t = turn(blender.run);
    const renders = jobs();
    renders.begin(t);
    const id = idOf(await renders.start({ name: 'chrome' }));
    const status = await renders.status(id);
    expect(status.text).toContain('done. 6 frames encoded into media/chrome.mp4');
    expect(blender.frames).toEqual([1, 2, 3, 4, 5, 6]);
    expect(t.events.filter((e) => e.type === 'progress' && e.unit === 'frames').map((e) => (e as { progress: number }).progress)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(t.events.at(-1)).toEqual({ type: 'progress' });
    // Blender's hold is used for the job alone: given back once it ended.
    expect(t.done).toHaveBeenCalledTimes(1);
    expect(await mediaFiles()).toEqual(['chrome.mp4']);
    expect(await readFile(join(dir, 'media', 'chrome.mp4'), 'utf8')).toBe('mp4 of 6 frames');
    const kept = await record(id);
    expect(kept).toMatchObject({ state: 'done', done: 6, total: 6, artifact: 'media/chrome.mp4', scene: SCENE });
    // The record and its bounded log stay; the frames and the partial MP4 go.
    expect((await readdir(join(dir, '.oms', 'jobs', id))).sort()).toEqual(['job.json', 'log.txt']);
    expect(await readFile(join(dir, '.oms', 'jobs', id, 'log.txt'), 'utf8')).toContain('frame 6 in');
  });

  it('asks Blender for each frame with the job’s file, scene and a path in its own folder, and the agent’s values as data', async () => {
    const codes: string[] = [];
    const blender = fakeBlender();
    const renders = jobs();
    renders.begin(turn(async (code, signal) => (codes.push(code), blender.run(code, signal))));
    const id = idOf(await renders.start({ name: 'chrome', frames: [3, 4] }));
    await renders.status(id);
    // Read for the card, and again once the scene is settled after it.
    expect(argsOf(codes[0]!)).toEqual({ step: 'probe', file: SCENE.file, scene: SCENE.scene });
    expect(argsOf(codes[1]!)).toEqual({ step: 'probe', file: SCENE.file, scene: SCENE.scene });
    expect(argsOf(codes[2]!)).toEqual({ step: 'frame', file: SCENE.file, scene: SCENE.scene, frame: 3, path: join(dir, '.oms', 'jobs', id, 'frames', '000001.png') });
    const tricky = { step: 'frame', scene: `a"b\\c'''\n${'\u2028'}é`, path: 'C:\\Users\\x' };
    expect(argsOf(stepCode(tricky))).toEqual(tricky);
    expect(stepCode(tricky)).not.toContain('__OMS_ARGS__');
  });

  it('never moves the MP4 over a file in media/: it takes the next free name', async () => {
    await mkdir(join(dir, 'media'));
    await writeFile(join(dir, 'media', 'chrome.mp4'), 'the person’s own');
    const renders = jobs();
    renders.begin(turn(fakeBlender().run));
    const id = idOf(await renders.start({ name: 'chrome' }));
    expect((await renders.status(id)).text).toContain('media/chrome-2.mp4');
    expect(await readFile(join(dir, 'media', 'chrome.mp4'), 'utf8')).toBe('the person’s own');
    const from = join(root, 'out.mp4');
    await writeFile(from, 'again');
    expect(await publish(dir, from, 'chrome')).toBe('media/chrome-3.mp4');
    expect(await readFile(join(dir, 'media', 'chrome.mp4'), 'utf8')).toBe('the person’s own');
  });

  it('cancels: Blender finishes the frame it is on, no other starts, and nothing enters the project', async () => {
    // Frame 3 is held in Blender until the cancel has been asked: the job is surely running, two frames done.
    const blender = fakeBlender({ hold: 3 });
    const renders = jobs();
    renders.begin(turn(blender.run));
    const id = idOf(await renders.start({ name: 'chrome' }));
    await blender.holding;
    const cancelling = renders.cancel(id);
    await new Promise((done) => setTimeout(done, 20));
    blender.release();
    const said = await cancelling;
    expect(said.text).toMatch(/cancelled at 2 of 6 frames: The agent cancelled the render\./);
    const asked = blender.frames.length;
    expect(asked).toBe(3);
    // The frame in flight was answered before cancel returned, and none was asked after (two probes besides).
    expect(blender.calls).toBe(asked + 2);
    await new Promise((done) => setTimeout(done, 120));
    expect(blender.frames.length).toBe(asked);
    expect(await mediaFiles()).toEqual([]);
    expect((await record(id)).state).toBe('cancelled');
    expect(existsSync(join(dir, '.oms', 'jobs', id, 'frames'))).toBe(false);
  });

  it('stops with the turn: Stop and the turn’s end each cancel the job and wait for it to settle', async () => {
    const renders = jobs();
    const stopped = turn(fakeBlender({ ms: 30 }).run);
    renders.begin(stopped);
    const first = idOf(await renders.start({ name: 'one' }));
    stopped.controller.abort();
    await renders.end();
    expect(await record(first)).toMatchObject({ state: 'cancelled', error: 'The person stopped the turn, so the render stopped.' });
    const next = turn(fakeBlender({ ms: 30 }).run);
    renders.begin(next);
    const second = idOf(await renders.start({ name: 'two' }));
    await renders.end();
    expect(await record(second)).toMatchObject({ state: 'cancelled', error: 'The turn ended before the render finished, so the render stopped.' });
    expect(renders.offered()).toBe(false);
    expect(await mediaFiles()).toEqual([]);
  });

  it('fails a frame past MCP for Blender’s 180 s answer limit, naming the frame and a lighter setting, and never counts it', async () => {
    const renders = jobs();
    renders.begin(turn(fakeBlender({ frame: (f) => (f === 3 ? 'late' : undefined) }).run));
    const id = idOf(await renders.start({ name: 'chrome' }));
    const said = (await renders.status(id)).text;
    expect(said).toContain("Frame 3 took longer than MCP for Blender's 180 s answer limit, so the render stopped at 2 of 6 frames.");
    expect(said).toMatch(/samples or resolution/);
    expect(await record(id)).toMatchObject({ state: 'failed', done: 2 });
    expect(await mediaFiles()).toEqual([]);
    expect(stepAnswer({ content: [{ type: 'text', text: TIMEOUT_ANSWER }] })).toMatchObject({ late: true });
  });

  it('gives up on a frame itself when the server never answers past its limit', async () => {
    const renders = jobs({ answerLimit: 250, grace: 250 });
    renders.begin(turn(fakeBlender({ frame: (f) => (f === 2 ? 'hang' : undefined) }).run));
    const id = idOf(await renders.start({ name: 'chrome' }));
    expect((await renders.status(id)).text).toContain('Frame 2 took longer than');
    expect(await record(id)).toMatchObject({ state: 'failed', done: 1 });
  });

  it('fails at its deadline with what was done', async () => {
    const renders = jobs({ minute: 60 });
    renders.begin(turn(fakeBlender({ ms: 25 }).run));
    const id = idOf(await renders.start({ name: 'chrome', deadline_minutes: 1 }));
    const said = (await renders.status(id)).text;
    expect(said).toMatch(/failed at \d of 6 frames: The render passed its deadline of 1 minutes/);
    expect((await record(id)).done).toBeLessThan(6);
    expect(await mediaFiles()).toEqual([]);
  });

  it('fails when Blender raises or writes no whole PNG, with what it said', async () => {
    const raising = jobs();
    raising.begin(turn(fakeBlender({ frame: (f) => (f === 2 ? 'raise' : undefined) }).run));
    const a = idOf(await raising.start({ name: 'a' }));
    expect((await raising.status(a)).text).toContain('Frame 2 failed in Blender: Exception: The scene Scene is no longer in the open Blender file');
    const empty = jobs();
    empty.begin(turn(fakeBlender({ frame: () => 'no-file' }).run));
    const b = idOf(await empty.start({ name: 'b' }));
    expect((await empty.status(b)).text).toContain('Blender answered for frame 1 but wrote no whole PNG');
    expect(await wholePng(join(root, 'none.png'))).toBe(false);
    await writeFile(join(root, 'half.png'), png().subarray(0, 40));
    expect(await wholePng(join(root, 'half.png'))).toBe(false);
  });

  it('on Quit interrupts the job at once, and the reopened project says so once, never going on', async () => {
    const blender = fakeBlender({ frame: (f) => (f === 2 ? 'hang' : undefined) });
    const renders = jobs();
    renders.begin(turn(blender.run));
    const id = idOf(await renders.start({ name: 'chrome' }));
    await vi.waitFor(() => expect(blender.frames).toEqual([1, 2]));
    await renders.close();
    expect(await record(id)).toMatchObject({ state: 'interrupted', done: 1, told: false });
    expect(existsSync(join(dir, '.oms', 'jobs', id, 'frames'))).toBe(false);
    const reopened = jobs();
    const notice = await reopened.notice();
    expect(notice).toContain(`job ${id}: 1 of 6 frames of Scene, for media/chrome.mp4`);
    expect(notice).toContain('offer a fresh render with render_start');
    expect(await reopened.notice()).toBeUndefined();
    expect((await reopened.status(id)).text).toContain('interrupted at 1 of 6 frames');
    await new Promise((done) => setTimeout(done, 30));
    expect(blender.frames).toEqual([1, 2]);
  });

  it('marks a record left running by a Studio that ended under it as interrupted, its frames removed', async () => {
    const folder = join(dir, '.oms', 'jobs', 'abcd1234');
    await mkdir(join(folder, 'frames'), { recursive: true });
    await writeFile(join(folder, 'frames', '000001.png'), png());
    const left: JobRecord = { id: 'abcd1234', kind: 'animation', name: 'old', scene: SCENE, first: 1, last: 6, total: 6, done: 1, state: 'rendering', started: new Date().toISOString(), deadline: new Date().toISOString() };
    await writeFile(join(folder, 'job.json'), JSON.stringify(left));
    expect(await jobs().notice()).toContain('job abcd1234: 1 of 6 frames');
    expect(await record('abcd1234')).toMatchObject({ state: 'interrupted', told: true });
    expect(existsSync(join(folder, 'frames'))).toBe(false);
  });

  it('keeps a job to its project: another project cannot see or cancel it, and an id is never a path', async () => {
    const other = join(root, 'other');
    await mkdir(other);
    const renders = jobs();
    renders.begin(turn(fakeBlender({ ms: 30 }).run));
    const id = idOf(await renders.start({ name: 'chrome' }));
    const elsewhere = jobs({}, other);
    expect(await elsewhere.status(id)).toEqual({ ok: false, text: `There is no job ${id} in this project.` });
    expect(await elsewhere.cancel(id)).toMatchObject({ ok: false });
    expect(await renders.status('../../other')).toMatchObject({ ok: false });
    expect((await renders.status(id)).text).toContain('done.');
  });

  it('runs one job at a time in a project', async () => {
    const renders = jobs();
    renders.begin(turn(fakeBlender({ ms: 30 }).run));
    const id = idOf(await renders.start({ name: 'one' }));
    await expect(renders.start({ name: 'two' })).rejects.toThrow(`Job ${id} is still running in this project`);
  });

  it('says on the card, before the person approves, that a heavy Cycles frame may pass the answer limit, and changes nothing', async () => {
    const hd = { ...SCENE, width: 1920, height: 1080, engine: 'CYCLES' };
    expect(heavyFrame(SCENE)).toBeNull();
    expect(heavyFrame({ ...hd, cycles: { samples: 64, device: 'CPU', timeLimit: 0 } })).toBeNull();
    expect(heavyFrame({ ...hd, cycles: { samples: 512, device: 'GPU', timeLimit: 0 } })).toBeNull();
    expect(heavyFrame({ ...hd, cycles: { samples: 4096, device: 'GPU', timeLimit: 0 } })).toContain('4096 samples and 1920×1080 on the GPU');
    // Its own time limit ends each frame well within the answer limit.
    expect(heavyFrame({ ...hd, cycles: { samples: 4096, device: 'CPU', timeLimit: 60 } })).toBeNull();
    const heavy = heavyFrame({ ...hd, cycles: { samples: 512, device: 'CPU', timeLimit: 0 } });
    expect(heavy).toBe(
      "Cycles at 512 samples and 1920×1080 on the CPU: a frame may take longer than MCP for Blender's 180 s answer limit, which stops the render. EEVEE, fewer samples or a smaller size keep each frame within it.",
    );
    const ask = vi.fn(async () => 'once' as const);
    const blender = fakeBlender({ scene: { width: 1920, height: 1080, engine: 'CYCLES', cycles: { samples: 512, device: 'CPU', timeLimit: 0 } } });
    const renders = jobs();
    renders.begin(turn(blender.run, { approve: renderApproval('ask', ask) }));
    const said = await renders.start({ name: 'chrome' });
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ detail: expect.stringContaining('at 1920×1080, CYCLES, 512 samples\n'), reason: heavy }));
    // The agent hears it too, and the scene is rendered as the person approved it: the samples are not lowered.
    expect(said).toContain(heavy);
    await renders.status(idOf(said));
    expect(blender.frames).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('checks .oms/jobs and media/ can be written before the card, so an approval never fails at once', async () => {
    await writeFile(join(dir, 'media'), 'a file, not a folder');
    const approve = vi.fn(async () => true);
    const blender = fakeBlender();
    const renders = jobs();
    renders.begin(turn(blender.run, { approve }));
    await expect(renders.start({ name: 'chrome' })).rejects.toThrow(/cannot write media\/ in the project.*Nothing was rendered/);
    expect(approve).not.toHaveBeenCalled();
    expect(blender.calls).toBe(0);
    expect(await readdir(join(dir, '.oms', 'jobs'))).toEqual([]);
  });

  it('asks once under the person’s choice for execute_blender_code, and renders nothing when denied', async () => {
    const ask = vi.fn(async () => 'deny' as const);
    const blender = fakeBlender();
    const renders = jobs();
    renders.begin(turn(blender.run, { approve: renderApproval('ask', ask) }));
    await expect(renders.start({ name: 'chrome' })).rejects.toThrow('The person did not allow this render');
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ title: 'The agent asks to render in Blender', detail: expect.stringContaining('Frames 1 to 6 (6) at 64×36, BLENDER_EEVEE_NEXT\nInto media/chrome.mp4') }));
    expect(blender.frames).toEqual([]);
    // The card offers renders for the session, which the turn's asker keeps (ADR 0062).
    const session = vi.fn(async () => 'session' as const);
    const approve = renderApproval('ask', keeping(new Set(), session));
    expect(await approve({ title: '', detail: '' })).toBe(true);
    expect(await approve({ title: '', detail: '' })).toBe(true);
    expect(session).toHaveBeenCalledTimes(1);
    expect(session).toHaveBeenCalledWith(expect.objectContaining({ scope: 'mcp:blender/render', labels: { session: 'Allow this tool for this session' } }));
    expect(await renderApproval('allow', undefined)({ title: '', detail: '' })).toBe(true);
    expect(await renderApproval('ask', undefined)({ title: '', detail: '' })).toBe(false);
  });

  it('encodes the frames with the Studio’s ffmpeg into an MP4', async () => {
    const renders = new RenderJobs(dir, { ffmpeg: () => ffmpegStatic! });
    made.push(renders);
    renders.begin(turn(fakeBlender().run));
    const id = idOf(await renders.start({ name: 'chrome', frames: [1, 3] }));
    expect((await renders.status(id)).text).toContain('media/chrome.mp4');
    const mp4 = await readFile(join(dir, 'media', 'chrome.mp4'));
    expect(mp4.subarray(4, 8).toString('latin1')).toBe('ftyp');
  });
});

describe('a render job holds Blender for its project (blender.ts, ADR 0042)', () => {
  const CODE: McpTool = { server: 'blender', serverName: 'MCP for Blender', tool: { name: CODE_TOOL, inputSchema: { type: 'object' } }, choice: 'ask' };
  const READ: McpTool = { ...CODE, tool: { name: 'get_scene_info', inputSchema: { type: 'object' } } };
  const A = { dir: '/films/a', name: 'Liquid Chrome' };
  const B = { dir: '/films/b', name: 'Other' };
  /** The mark on A's scene, as the binding makes it: a digest of the folder. */
  const MARK_A = createHash('sha256').update(A.dir).digest('hex').slice(0, 16);
  type Scenes = { name: string; project?: string }[];
  /** Blender with the person's scene active, and A's own scene made by an earlier call. */
  const withOwn = (dirty = false) => ({ file: SCENE.file, dirty, active: 'Scene', scenes: [{ name: 'Scene' }, { name: 'OMS Liquid Chrome', project: MARK_A }] as Scenes });

  /** A turn whose hold goes through `binding` for `project`, as the workspace makes it, its cards recorded in order. */
  function boundTurn(binding: BlenderBinding, servers: ReturnType<typeof boundBlender>, project: typeof A, ask: (asked: { title: string }) => 'once' | 'session' | 'deny' = () => 'once', withAsk = true) {
    const asked: string[] = [];
    const card = async (a: { title: string }) => (asked.push(a.title), ask(a));
    const textOf = (r: { content?: unknown[] }) => String((r.content?.[0] as { text?: string } | undefined)?.text);
    const t = turn(async () => ({ content: [] }), {
      hold: async (signal) => {
        const held = await binding.hold(servers, project, withAsk ? { ask: card } : {}, CODE, signal);
        if ('refused' in held) return { refused: textOf(held.refused) };
        return {
          file: held.target.file,
          scene: held.target.name,
          settle: async (s) => {
            const settled = await held.settle(s);
            return 'refused' in settled ? { refused: textOf(settled.refused) } : { file: settled.scene.file, scene: settled.scene.name };
          },
          run: (code, s) => servers.call('blender', CODE_TOOL, { code }, s),
          done: held.done,
        };
      },
      approve: renderApproval('ask', card),
    });
    return { t, asked };
  }

  it('is refused, naming the project holding Blender, before any card or Blender call', async () => {
    const binding = new BlenderBinding();
    const servers = boundBlender(fakeBlender(), withOwn());
    await binding.use(servers, B, {}, READ, {}, new AbortController().signal, async () => ({ content: [] }));
    const renders = jobs();
    const { t, asked } = boundTurn(binding, servers, A, () => 'once', false);
    renders.begin(t);
    await expect(renders.start({ name: 'chrome' })).rejects.toThrow('Blender is in use by the project “Other”');
    expect(servers.log).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('keeps Blender in use while the job runs, so no other project takes it between frames', async () => {
    const binding = new BlenderBinding();
    // Frame 3 is held in Blender while another project asks: the job is surely running then.
    const blender = fakeBlender({ hold: 3 });
    const servers = boundBlender(blender, withOwn());
    const renders = jobs();
    const { t } = boundTurn(binding, servers, A);
    renders.begin(t);
    const id = idOf(await renders.start({ name: 'chrome' }));
    await blender.holding;
    const release = vi.fn(async () => 'once' as const);
    const taken = await binding.use(servers, B, { ask: release }, READ, {}, new AbortController().signal, async () => ({ content: [] }));
    expect(taken.isError).toBe(true);
    expect((taken.content?.[0] as { text: string }).text).toContain("That project's agent is using Blender now, in a call or a render.");
    expect(release).not.toHaveBeenCalled();
    blender.release();
    expect((await renders.status(id)).text).toContain('done.');
    // The job ended: the hold stays with the project, and the person may release it to another again.
    expect(binding.held()?.dir).toBe(A.dir);
    expect((await binding.use(servers, B, { ask: release }, READ, {}, new AbortController().signal, async () => ({ content: [] }))).isError).toBeFalsy();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('writes nothing to Blender when the person denies the render', async () => {
    const binding = new BlenderBinding();
    const state = withOwn(true);
    const servers = boundBlender(fakeBlender(), state);
    const renders = jobs();
    const { t, asked } = boundTurn(binding, servers, A, () => 'deny');
    renders.begin(t);
    await expect(renders.start({ name: 'chrome' })).rejects.toThrow('The person did not allow this render');
    expect(asked).toEqual(['The agent asks to render in Blender']);
    // Only reads: what is open, and the project's scene's settings for the card. The person's scene stays active.
    expect(servers.log).toEqual(['look', 'probe']);
    expect(state.active).toBe('Scene');
    expect(state.scenes).toEqual(withOwn().scenes);
    expect(binding.held()?.dir).toBe(A.dir);
    // The hold's use ended with the refusal: another project's call may be put to the person again.
    const release = vi.fn(async () => 'deny' as const);
    await binding.use(servers, B, { ask: release }, READ, {}, new AbortController().signal, async () => ({ content: [] }));
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('asks the render card first, then about unsaved work the project did not make, and renders in the project’s own scene', async () => {
    const binding = new BlenderBinding();
    const codes: string[] = [];
    const blender = fakeBlender();
    const state = withOwn(true);
    const servers = boundBlender({ ...blender, run: (code, signal) => (codes.push(code), blender.run(code, signal)) }, state);
    const renders = jobs();
    const { t, asked } = boundTurn(binding, servers, A, (a) => (a.title.startsWith('Blender has unsaved work') ? 'session' : 'once'));
    renders.begin(t);
    const id = idOf(await renders.start({ name: 'chrome', frames: [1, 2] }));
    expect(asked).toEqual(['The agent asks to render in Blender', 'Blender has unsaved work this project did not make']);
    await renders.status(id);
    expect(servers.log).toEqual(['look', 'probe', 'look', 'bind', 'probe', 'frame', 'frame']);
    expect(state.active).toBe('OMS Liquid Chrome');
    expect(codes.map((c) => argsOf(c))).toEqual([
      { step: 'probe', file: SCENE.file, scene: 'OMS Liquid Chrome' },
      { step: 'probe', file: SCENE.file, scene: 'OMS Liquid Chrome' },
      expect.objectContaining({ step: 'frame', file: SCENE.file, scene: 'OMS Liquid Chrome', frame: 1 }),
      expect.objectContaining({ step: 'frame', file: SCENE.file, scene: 'OMS Liquid Chrome', frame: 2 }),
    ]);
  });

  it('refuses a project with no scene in Blender yet, writing nothing', async () => {
    const binding = new BlenderBinding();
    const state = { file: SCENE.file, dirty: false, active: 'Scene', scenes: [{ name: 'Scene' }] as Scenes };
    const servers = boundBlender(fakeBlender(), state);
    const renders = jobs();
    const { t, asked } = boundTurn(binding, servers, A);
    renders.begin(t);
    await expect(renders.start({ name: 'chrome' })).rejects.toThrow('This project has no scene in Blender yet');
    expect(servers.log).toEqual(['look']);
    expect(asked).toEqual([]);
    expect(state.scenes).toEqual([{ name: 'Scene' }]);
  });

  it('renders nothing when the scene changed between the card and the render', async () => {
    const binding = new BlenderBinding();
    const options: Parameters<typeof fakeBlender>[0] = {};
    const blender = fakeBlender(options);
    const servers = boundBlender(blender, withOwn());
    const renders = jobs();
    const { t } = boundTurn(binding, servers, A, () => {
      options.scene = { width: 1920 };
      return 'once';
    });
    renders.begin(t);
    await expect(renders.start({ name: 'chrome' })).rejects.toThrow('The scene in Blender changed after the person approved the render (width)');
    expect(blender.frames).toEqual([]);
  });

  it('does not start when the binding cannot ask Blender what is open', async () => {
    const binding = new BlenderBinding();
    const servers = { log: [], call: vi.fn(async () => ({ content: [{ type: 'text' as const, text: 'Error executing code: Could not connect to Blender at localhost:9876.' }] })) };
    const renders = jobs();
    const { t, asked } = boundTurn(binding, servers as never, A);
    renders.begin(t);
    await expect(renders.start({ name: 'chrome' })).rejects.toThrow('The Studio could not ask Blender which file and scene are open');
    expect(asked).toEqual([]);
    expect(servers.call).toHaveBeenCalledTimes(1);
  });
});
