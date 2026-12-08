// A render in the person's Blender as a Studio job (ADR 0042): driven frame by frame through their MCP for Blender's
// execute_blender_code, with a Python the Studio ships (blender-render.py), so Blender answers and stays usable between
// frames and the Studio never starts Blender itself. A frame counts once Blender answered and its PNG is whole on
// disk in `.oms/jobs/<id>/frames/`; the Studio's own ffmpeg encodes them, and only a finished MP4 enters the
// project's media/, under a name no file has. A job belongs to its project and lives no longer than the turn that
// started it: Stop, the turn's end, and closing the project or quitting cancel it and wait for it to settle. Its
// record (`job.json`, and a bounded `log.txt`) stays; a record found still running when the project opens is marked
// interrupted, said to the agent once, and never continued.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, link, lstat, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/client';
import { type AgentEvent, type Approval, type ApprovalAnswer, MANAGED_DIR } from '../shared/api';
import { BLENDER } from './blender';
import { howToUse } from './media';
import { pluginBytes } from './plugins/registry';
import SCRIPT from './blender-render.py?raw';


/**
 * The job tools, and the film skill's Blender example (blender_example), offered beside the relayed Blender tools while
 * MCP for Blender's code tool is on.
 */
export const RENDER_TOOLS = ['blender_example', 'render_start', 'render_status', 'render_cancel'];

/** The film skill's Blender example (plugins/skill/film/blender/): each file, and where a project keeps it. */
export const EXAMPLE_FILES = [
  { from: 'blender/scene.py', to: 'blender/scripts/scene.py' },
  { from: 'blender/beat.json', to: 'parts/beat.json' },
  { from: 'blender/model.tsx', to: 'parts/blender-model.tsx' },
];

/**
 * Copies the film skill's Blender example into the project, never over a file there (a project's own version is kept
 * and said), and says how to run it: the scene script through execute_blender_code with the project's folder as its
 * one absolute path, then the live 3D layer that draws what it exports.
 */
export async function takeBlenderExample(dir: string): Promise<{ text: string; took: string[] }> {
  const took: string[] = [];
  const kept: string[] = [];
  for (const file of EXAMPLE_FILES) {
    const bytes = pluginBytes({ kind: 'skill', id: 'film' }, file.from);
    if (!bytes) throw new Error(`The film skill has no ${file.from}: its plugin is incomplete.`);
    const target = join(dir, ...file.to.split('/'));
    await mkdir(dirname(target), { recursive: true });
    // Its folders are the project's own, never a link out of it.
    for (let at = dirname(target); at.length > dir.length; at = dirname(at)) {
      if (!(await lstat(at)).isDirectory()) throw new Error(`${dirname(file.to)} in the project is not a folder of its own (a link, say): the example was not taken.`);
    }
    try {
      await writeFile(target, bytes, { flag: 'wx' });
      took.push(file.to);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      kept.push(file.to);
    }
  }
  const text = [
    took.length ? `Took the Studio's Blender example into the project: ${took.join(', ')}.` : '',
    kept.length ? `Kept the project's own ${kept.join(', ')} as ${kept.length === 1 ? 'it is' : 'they are'}: read ${kept.length === 1 ? 'it' : 'them'} before changing anything.` : '',
    "blender/scripts/scene.py builds the project's scene: change what it makes for this film, keeping its steps, its seed and its checks. parts/beat.json is the beat grid it keys on, which the film reads too.",
    'Run a step with execute_blender_code, its code these two lines followed by the whole of blender/scripts/scene.py:',
    `OMS_ROOT = ${JSON.stringify(dir)}`,
    'OMS_STEP = "build"',
    '1. build: makes the scene again in the project\'s own scene, saves it into blender/scene.blend, and says Blender\'s version and engines. Run it after every change to the script.',
    '2. style: renders one still into previews/style.png. Look at it, then show the person that file and ask them to confirm the look (ask_person) before a long render.',
    '3. For a clip, render_start; for live 3D, export: writes parts/scene.glb, which parts/blender-model.tsx loads with useAsset. Draw <BlenderModel /> in a layer the size of the frame, in a scene LOOP_SECONDS long, then run verify_film with loop: true.',
    'parts/scene.glb is exported from blender/scene.blend: the Studio pairs a model with the .blend of its name in blender/, and marks it outdated once that scene is newer. Export again after every build that changes it, and keep the two names together if you rename one.',
  ]
    .filter(Boolean)
    .join('\n');
  return { text, took };
}

/** How long MCP for Blender 2.5.0 waits for Blender to answer one call (its RESPONSE_TIMEOUT). */
export const ANSWER_LIMIT_MS = 180_000;

/** How long past that limit the Studio waits for the server's own answer before it gives up on a frame itself. */
const GRACE_MS = 15_000;

/** How long render_status waits for the job to end before it answers with its progress. */
export const STATUS_WAIT_MS = 60_000;

const DEADLINE_MINUTES = 60;
const MAX_DEADLINE_MINUTES = 360;
const MAX_FRAMES = 100_000;
const LOG_LINES = 200;
const LOG_BYTES = 64 * 1024;
/** The job records a project keeps, newest first. */
export const KEPT_RECORDS = 20;

const RECORD = 'job.json';
const LOG = 'log.txt';
const FRAMES = 'frames';
const OUT = 'out.mp4';
const PROGRESS_LABEL = 'MCP for Blender: render';
/** The key a person's "for this session" answer to a render card is kept under, beside the MCP tools' (mcp.ts). */
export const RENDER_KEY = `${BLENDER}/render`;

export type JobState = 'rendering' | 'encoding' | 'done' | 'failed' | 'cancelled' | 'interrupted';
const RUNNING: readonly JobState[] = ['rendering', 'encoding'];

/** What the probe read of the scene in Blender. */
export interface BlenderScene {
  /** The open .blend file, or empty for an unsaved one. */
  file: string;
  scene: string;
  first: number;
  last: number;
  fps: number;
  width: number;
  height: number;
  engine: string;
  /** A Cycles scene's samples, its device (CPU or GPU) and its time limit per frame in seconds, 0 for none. */
  cycles?: { samples: number; device: string; timeLimit: number };
}

/**
 * Samples times pixels a Cycles frame may take within the answer limit, by device: a rough budget, not a measurement
 * (a 1920×1080 frame at 128 samples on a CPU, at 1024 on a GPU). A scene's light, geometry and denoising move it far
 * either way, so a frame over it may exceed the limit, and one under it may still.
 */
const CYCLES_BUDGET: Record<string, number> = { CPU: 128 * 1920 * 1080, GPU: 1024 * 1920 * 1080 };

/**
 * What the render card says of a heavy frame: a Cycles scene whose samples and size are over its device's budget,
 * unless its own time limit ends each frame within the answer limit. Null when there is nothing to say.
 */
export function heavyFrame(scene: BlenderScene, limitMs = ANSWER_LIMIT_MS): string | null {
  const cycles = scene.cycles;
  if (scene.engine !== 'CYCLES' || !cycles) return null;
  const seconds = Math.round(limitMs / 1000);
  if (cycles.timeLimit > 0 && cycles.timeLimit < seconds - GRACE_MS / 1000) return null;
  const device = cycles.device === 'GPU' ? 'GPU' : 'CPU';
  if (cycles.samples * scene.width * scene.height <= CYCLES_BUDGET[device]!) return null;
  return `Cycles at ${cycles.samples} samples and ${scene.width}×${scene.height} on the ${device}: a frame may take longer than MCP for Blender's ${seconds} s answer limit, which stops the render. EEVEE, fewer samples or a smaller size keep each frame within it.`;
}

/** A job's record, `.oms/jobs/<id>/job.json`. */
export interface JobRecord {
  id: string;
  kind: 'animation';
  /** The name of the MP4 asked for in media/. */
  name: string;
  scene: BlenderScene;
  /** The frames in Blender's numbering, and how many. */
  first: number;
  last: number;
  total: number;
  done: number;
  state: JobState;
  started: string;
  deadline: string;
  ended?: string;
  /** The project file the job wrote, once it is done. */
  artifact?: string;
  error?: string;
  /** An interrupted job was said to the agent. */
  told?: boolean;
}

type Asker = (asked: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>;

/**
 * Blender held for a job (blender.ts): the scene it would render, read without writing; how to settle it once the
 * person approved; how to run code there; and the end of the hold's use.
 */
export interface HeldBlender {
  /** The open file and the project's scene in it: its own, or the person's open one they let it change. */
  file: string;
  scene: string;
  /** Settles the scene as before a write (it may ask about unsaved work, and makes the scene active): where it is. */
  settle(signal: AbortSignal): Promise<{ file: string; scene: string } | { refused: string }>;
  /** Runs Python in the person's Blender through their MCP for Blender's execute_blender_code. */
  run(code: string, signal: AbortSignal): Promise<CallToolResult>;
  /** The job no longer uses Blender: another project may take it again. The project still holds it. */
  done(): void;
}

/** What the turn running a job gives it: how to reach Blender and the person, and how long a status call may wait. */
export interface RenderTurn {
  /** The turn's own: Stop aborts it. */
  signal: AbortSignal;
  /** Takes Blender for the project and settles its scene, asking what that needs; or why it may not. */
  hold(signal: AbortSignal): Promise<HeldBlender | { refused: string }>;
  /** Whether the person lets this job run, asked on a card when their choice for the code tool asks. */
  approve(asked: Omit<Approval, 'id'>): Promise<boolean>;
  emit?(event: AgentEvent): void;
  /** How long render_status may wait: less than an agent's own limit on a tool call. */
  wait: number;
}

/** The approval of a render under the person's choice for execute_blender_code: at once, or on a card, kept for the session when they say so. */
export function renderApproval(choice: 'allow' | 'ask', allowed: Set<string>, ask: Asker | undefined): RenderTurn['approve'] {
  return async (asked) => {
    if (choice === 'allow' || allowed.has(RENDER_KEY)) return true;
    if (!ask) return false;
    const answer = await ask(asked);
    if (answer === 'session') allowed.add(RENDER_KEY);
    return answer !== 'deny';
  };
}

/** A step of blender-render.py with its arguments, as the code execute_blender_code runs. */
export function stepCode(args: Record<string, unknown>): string {
  // A JSON string is a Python string literal too: the arguments reach the script as data, never as code.
  return SCRIPT.replace('__OMS_ARGS__', () => JSON.stringify(JSON.stringify(args)));
}

/** What a step's call answered: its OMS_RENDER value, or why it failed; `late` when Blender did not answer in time. */
export function stepAnswer(result: CallToolResult): { value: Record<string, unknown> } | { error: string; late?: boolean } {
  const text = (result.content ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  if (/didn't answer within \d+\s*s/.test(text)) return { error: text, late: true };
  if (result.isError || !text.startsWith('Code executed successfully')) {
    return { error: text.replace(/^Error executing code:\s*/, '').trim().slice(0, 1200) || 'MCP for Blender answered with nothing.' };
  }
  // The server puts the first line printed right after its own words: "Code executed successfully: OMS_RENDER {…}".
  const line = [...text.matchAll(/OMS_RENDER (.*)$/gm)].at(-1)?.[1];
  if (line === undefined) return { error: `MCP for Blender answered without the render step's result: ${text.slice(0, 300)}` };
  try {
    return { value: JSON.parse(line) };
  } catch {
    return { error: `MCP for Blender answered with a result the Studio cannot read: ${line.slice(0, 300)}` };
  }
}

/** Whether `file` is a whole PNG: its signature, and its IEND chunk last. */
export async function wholePng(file: string): Promise<boolean> {
  let bytes: Buffer;
  try {
    bytes = await readFile(file);
  } catch {
    return false;
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes.length > 20 && bytes.subarray(0, 8).equals(signature) && bytes.subarray(bytes.length - 8, bytes.length - 4).toString('latin1') === 'IEND';
}

/** The jobs' folder, the one the code view folds away as managed (`MANAGED_DIR`). */
const jobsDir = (dir: string) => join(dir, ...MANAGED_DIR.split('/'));
const framePath = (folder: string, index: number) => join(folder, FRAMES, `${String(index).padStart(6, '0')}.png`);
const isId = (id: string) => /^[0-9a-f]{8}$/.test(id);

async function readRecord(folder: string): Promise<JobRecord | undefined> {
  try {
    return JSON.parse(await readFile(join(folder, RECORD), 'utf8')) as JobRecord;
  } catch {
    return undefined;
  }
}

/** Writes a record whole or not at all. */
async function writeRecord(folder: string, record: JobRecord): Promise<void> {
  const part = join(folder, `${RECORD}.part`);
  await writeFile(part, JSON.stringify(record, null, 1));
  await rename(part, join(folder, RECORD));
}

/** Removes what a job made but its record and log: frames and a partial MP4 are never kept or reused. */
async function clearOutput(folder: string): Promise<void> {
  await rm(join(folder, FRAMES), { recursive: true, force: true });
  await rm(join(folder, OUT), { force: true });
}

/** Whether `folder` can be written: a file made and removed there. */
async function writable(folder: string, what: string): Promise<void> {
  try {
    await mkdir(folder, { recursive: true });
    if ((await lstat(folder)).isSymbolicLink()) throw new Error('it is a symbolic link');
    const probe = join(folder, `.oms-write-${randomBytes(4).toString('hex')}`);
    await writeFile(probe, '', { flag: 'wx' });
    await unlink(probe);
  } catch (error) {
    throw new Error(`The Studio cannot write ${what}: ${error instanceof Error ? error.message : String(error)}. Nothing was rendered.`);
  }
}

/**
 * Moves the finished MP4 into the project's media/ as `<name>.mp4`, or `<name>-2.mp4` and on: never over a file
 * there. A hard link names it whole at once; where the folders cannot share one, it is copied, still never over a file.
 */
export async function publish(dir: string, from: string, name: string): Promise<string> {
  const media = join(dir, 'media');
  await mkdir(media, { recursive: true });
  if ((await lstat(media)).isSymbolicLink()) throw new Error('media/ is a symbolic link: the Studio writes only inside the project.');
  for (let n = 1; n < 1000; n++) {
    const file = `media/${n === 1 ? name : `${name}-${n}`}.mp4`;
    try {
      await link(from, join(dir, file));
      return file;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EEXIST') continue;
      if (!['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes(code ?? '')) throw error;
      try {
        await copyFile(from, join(dir, file), constants.COPYFILE_EXCL);
        return file;
      } catch (copied) {
        if ((copied as NodeJS.ErrnoException).code !== 'EEXIST') throw copied;
      }
    }
  }
  throw new Error(`media/ has too many files named ${name}.`);
}

/** Encodes a job's frames with the Studio's ffmpeg into `out`; aborting kills ffmpeg and waits for it to end. */
export function encode(ffmpeg: string, folder: string, fps: number, total: number, signal: AbortSignal): Promise<void> {
  return new Promise((done, fail) => {
    if (signal.aborted) return fail(new Error('Cancelled.'));
    // Even dimensions, as H.264 in yuv420p needs; the frames numbered from 1 in the job's folder.
    const child = spawn(
      ffmpeg,
      ['-y', '-loglevel', 'error', '-framerate', String(fps), '-start_number', '1', '-i', join(folder, FRAMES, '%06d.png'), '-frames:v', String(total),
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-crf', '18', '-movflags', '+faststart', join(folder, OUT)],
      { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
    );
    let said = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => (said = (said + chunk).slice(-2000)));
    const kill = () => child.kill('SIGKILL');
    signal.addEventListener('abort', kill, { once: true });
    child.on('error', (error) => {
      signal.removeEventListener('abort', kill);
      fail(error);
    });
    child.on('close', (code) => {
      signal.removeEventListener('abort', kill);
      if (signal.aborted) fail(new Error('Cancelled.'));
      else if (code === 0) done();
      else fail(new Error(`ffmpeg could not encode the frames (exit ${code}): ${said.trim().slice(-600)}`));
    });
  });
}

/** A job running in this app run. */
interface Running {
  record: JobRecord;
  /** Blender, held while the job runs. */
  held: HeldBlender;
  /** The turn that started it. */
  turn: RenderTurn;
  folder: string;
  log: string[];
  /** Aborted to stop the job: the frame in flight is waited for, and nothing after it starts. */
  controller: AbortController;
  /** Aborted to drop the frame in flight too, when the project closes. */
  now: AbortController;
  /** Why it stopped, the first reason given. */
  reason?: { state: JobState; error: string };
  settled: Promise<void>;
}

/** Where the Studio's ffmpeg is; and, for a test, shorter limits and another encoder. */
export interface RenderOptions {
  ffmpeg(): string;
  /** MCP for Blender's answer limit, and how long past it the Studio waits itself. */
  answerLimit?: number;
  grace?: number;
  /** How long a minute of a deadline is, in ms. */
  minute?: number;
  encode?: typeof encode;
}

/** One project's render jobs: at most one runs, within the turn that started it. */
export class RenderJobs {
  private job?: Running;
  private turn?: RenderTurn;

  constructor(
    private readonly dir: string,
    private readonly options: RenderOptions,
  ) {}

  /** Whether the job tools are offered: while a turn runs with MCP for Blender's code tool on. */
  offered(): boolean {
    return this.turn !== undefined;
  }

  /** The turn that runs from now, with Blender's code tool on: Stop cancels the job it starts. */
  begin(turn: RenderTurn): void {
    this.turn = turn;
    turn.signal.addEventListener('abort', () => {
      if (this.job?.turn === turn) void this.stop('cancelled', 'The person stopped the turn, so the render stopped.');
    }, { once: true });
  }

  /** The turn ended: a job still running is cancelled, and settled before this returns. */
  async end(): Promise<void> {
    this.turn = undefined;
    await this.stop('cancelled', 'The turn ended before the render finished, so the render stopped.');
  }

  /** The project closes or the Studio quits: a job still running is interrupted at once, never to be continued. */
  async close(): Promise<void> {
    this.turn = undefined;
    await this.stop('interrupted', 'The Studio closed the project before the render finished.', true);
  }

  /** Starts a render of the open Blender scene's animation into media/<name>.mp4; says the job's id. */
  async start(input: Record<string, unknown>): Promise<string> {
    const turn = this.turn;
    if (!turn) throw new Error('MCP for Blender is not on, or its execute_blender_code is turned off, so the Studio cannot render in Blender.');
    if (this.job) throw new Error(`Job ${this.job.record.id} is still running in this project: follow it with render_status, or stop it with render_cancel, before starting another.`);
    const name = input.name;
    if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(name)) throw new Error('name is the MP4\'s name in media/, lower case with digits and hyphens, as hero-shot.');
    const minutes = input.deadline_minutes === undefined ? DEADLINE_MINUTES : Number(input.deadline_minutes);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > MAX_DEADLINE_MINUTES) throw new Error(`deadline_minutes is from 1 to ${MAX_DEADLINE_MINUTES}.`);
    const id = randomBytes(4).toString('hex');
    const folder = join(jobsDir(this.dir), id);
    let held: HeldBlender | undefined;
    try {
      // Before the card: a person who approves must not see the job fail at once for a folder it cannot write.
      await writable(join(folder, FRAMES), `${MANAGED_DIR} in the project`);
      await writable(join(this.dir, 'media'), 'media/ in the project');
      // Blender for this project: another project's hold refuses it, and nothing is written to Blender before the
      // person approves the render; what the card says is read from the project's scene as it stands.
      const holding = await turn.hold(turn.signal);
      if ('refused' in holding) throw new Error(holding.refused);
      held = holding;
      const probe = stepAnswer(await held.run(stepCode({ step: 'probe', file: held.file, scene: held.scene }), turn.signal));
      if ('error' in probe) throw new Error(`MCP for Blender could not read the scene: ${probe.error}`);
      const scene = probe.value as unknown as BlenderScene;
      const [first = NaN, last = NaN] = Array.isArray(input.frames) ? input.frames.map(Number) : [scene.first, scene.last];
      if (!Number.isInteger(first) || !Number.isInteger(last) || last < first || (Array.isArray(input.frames) && input.frames.length !== 2)) throw new Error('frames is [first, last] in Blender\'s numbering, whole numbers, first no later than last.');
      const total = last - first + 1;
      if (total > MAX_FRAMES) throw new Error(`A render takes at most ${MAX_FRAMES} frames.`);
      if (!(scene.fps > 0)) throw new Error(`Blender says the scene plays at ${scene.fps} frames a second.`);
      // Said before the person approves, never changed for them: lowering the samples is the agent's to propose.
      const heavy = heavyFrame(scene, this.options.answerLimit);
      const allowed = await turn.approve({
        title: 'The agent asks to render in Blender',
        detail: `${scene.scene} in ${scene.file || 'an unsaved Blender file'}\nFrames ${first} to ${last} (${total}) at ${scene.width}×${scene.height}, ${scene.engine}${scene.cycles ? `, ${scene.cycles.samples} samples` : ''}\nInto media/${name}.mp4`,
        reason: heavy ?? 'The Studio renders each frame with its own script through MCP for Blender, then encodes the MP4 itself.',
      });
      if (!allowed) throw new Error('The person did not allow this render. Do not try it again unless they ask for it.');
      turn.signal.throwIfAborted();
      // Approved: the scene settled as for any write (its card for unsaved work the project did not make), then read
      // again, so the job renders what the card said or nothing.
      const settled = await held.settle(turn.signal);
      if ('refused' in settled) throw new Error(settled.refused);
      const again = stepAnswer(await held.run(stepCode({ step: 'probe', file: settled.file, scene: settled.scene }), turn.signal));
      if ('error' in again) throw new Error(`MCP for Blender could not read the scene: ${again.error}`);
      const now = again.value as unknown as BlenderScene;
      const keys = ['file', 'scene', 'fps', 'width', 'height', 'engine'] as const;
      const changed: string[] = keys.filter((key) => now[key] !== scene[key]);
      if (!Array.isArray(input.frames) && (now.first !== scene.first || now.last !== scene.last)) changed.push('frames');
      if (JSON.stringify(now.cycles) !== JSON.stringify(scene.cycles)) changed.push('samples');
      if (changed.length) throw new Error(`The scene in Blender changed after the person approved the render (${changed.join(', ')}), so nothing was rendered. Start the render again for the scene as it is now.`);
      held = { ...held, file: settled.file, scene: settled.scene };
      const started = Date.now();
      const record: JobRecord = {
        id, kind: 'animation', name, scene, first, last, total, done: 0, state: 'rendering',
        started: new Date(started).toISOString(), deadline: new Date(started + minutes * 60_000).toISOString(),
      };
      await writeRecord(folder, record);
      const job: Running = { record, held, turn, folder, log: [], controller: new AbortController(), now: new AbortController(), settled: Promise.resolve() };
      this.job = job;
      job.settled = this.run(job, turn, minutes * (this.options.minute ?? 60_000));
      return `Started job ${id}: frames ${first} to ${last} (${total}) of ${scene.scene} at ${scene.width}×${scene.height} with ${scene.engine}, into media/${name}.mp4 once every frame is rendered. Call render_status with job "${id}" until it ends; it waits for the job and says its frames.${heavy ? ` ${heavy}` : ''}`;
    } catch (error) {
      held?.done();
      await rm(folder, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  }

  /** The job's state, frames and the last of its log, once it ended or after the turn's wait. */
  async status(id: string): Promise<{ ok: boolean; text: string }> {
    const running = this.job?.record.id === id ? this.job : undefined;
    if (running) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([running.settled, new Promise((done) => (timer = setTimeout(done, this.turn?.wait ?? STATUS_WAIT_MS)))]);
      clearTimeout(timer);
      return { ok: true, text: describe(running.record, running.log) };
    }
    const record = isId(id) ? await readRecord(join(jobsDir(this.dir), id)) : undefined;
    if (!record) return { ok: false, text: `There is no job ${id} in this project.` };
    const log = (await readFile(join(jobsDir(this.dir), id, LOG), 'utf8').catch(() => '')).split('\n').filter(Boolean);
    return { ok: true, text: describe(record, log) };
  }

  /** Stops the job; answers once Blender has answered the frame in flight and the encoder has ended. */
  async cancel(id: string): Promise<{ ok: boolean; text: string }> {
    if (this.job?.record.id !== id) {
      const record = isId(id) ? await readRecord(join(jobsDir(this.dir), id)) : undefined;
      return record ? { ok: true, text: `Job ${id} is not running: ${describe(record, [])}` } : { ok: false, text: `There is no job ${id} in this project.` };
    }
    const job = this.job;
    await this.stop('cancelled', 'The agent cancelled the render.');
    return { ok: true, text: describe(job.record, job.log) };
  }

  /**
   * Once a project opens: a record still running is from a Studio that closed under it, marked interrupted and its
   * output removed. What the agent has not been told of yet is said once, for the start of its next message.
   */
  async notice(): Promise<string | undefined> {
    const interrupted = await interruptedJobs(this.dir, this.job?.record.id);
    if (!interrupted.length) return undefined;
    const lines = interrupted.map((r) => `- job ${r.id}: ${r.done} of ${r.total} frames of ${r.scene.scene}, for media/${r.name}.mp4`);
    return [
      `<render-jobs>A Blender render was interrupted when the Studio last closed, and nothing of it was kept:`,
      ...lines,
      'It does not go on by itself and its frames are gone. If the person still wants it, offer a fresh render with render_start.</render-jobs>',
    ].join('\n');
  }

  private async stop(state: JobState, error: string, now = false): Promise<void> {
    const job = this.job;
    if (!job) return;
    job.reason ??= { state, error };
    job.controller.abort();
    if (now) job.now.abort();
    await job.settled;
  }

  private note(job: Running, line: string): void {
    job.log.push(`${new Date().toISOString()} ${line}`);
    if (job.log.length > LOG_LINES) job.log.splice(0, job.log.length - LOG_LINES);
  }

  private async save(job: Running): Promise<void> {
    let log = job.log.join('\n');
    if (log.length > LOG_BYTES) log = log.slice(-LOG_BYTES);
    await writeRecord(job.folder, job.record);
    await writeFile(join(job.folder, LOG), `${log}\n`);
  }

  /** One frame: Blender's answer, or `late` when it did not answer within the server's limit. */
  private async frame(job: Running, turn: RenderTurn, index: number, frame: number): Promise<ReturnType<typeof stepAnswer>> {
    const limit = this.options.answerLimit ?? ANSWER_LIMIT_MS;
    const call = new AbortController();
    const drop = () => call.abort();
    job.now.signal.addEventListener('abort', drop, { once: true });
    let timer: NodeJS.Timeout | undefined;
    try {
      const answered = job.held.run(stepCode({ step: 'frame', file: job.held.file, scene: job.held.scene, frame, path: framePath(job.folder, index) }), call.signal).then(stepAnswer);
      answered.catch(() => {});
      const late = new Promise<ReturnType<typeof stepAnswer>>((done) => (timer = setTimeout(() => done({ error: 'no answer', late: true }), limit + (this.options.grace ?? GRACE_MS))));
      const result = await Promise.race([answered, late]);
      if ('late' in result) call.abort();
      return result;
    } finally {
      clearTimeout(timer);
      job.now.signal.removeEventListener('abort', drop);
    }
  }

  private progress(turn: RenderTurn, record: JobRecord): void {
    turn.emit?.({ type: 'progress', label: PROGRESS_LABEL, progress: record.done, total: record.total, unit: 'frames' });
  }

  private async run(job: Running, turn: RenderTurn, ms: number): Promise<void> {
    const { record, controller } = job;
    const limit = this.options.answerLimit ?? ANSWER_LIMIT_MS;
    const fail = (error: string) => {
      job.reason ??= { state: 'failed', error };
      controller.abort();
    };
    const deadline = setTimeout(() => fail(`The render passed its deadline of ${Math.round(ms / (this.options.minute ?? 60_000))} minutes at ${record.done} of ${record.total} frames.`), ms);
    this.note(job, `rendering frames ${record.first} to ${record.last} of ${record.scene.scene}`);
    this.progress(turn, record);
    try {
      for (let index = 1; index <= record.total && !controller.signal.aborted; index++) {
        const frame = record.first + index - 1;
        const began = Date.now();
        const answer = await this.frame(job, turn, index, frame);
        // Stopped while Blender rendered it: the frame is not counted, and no other starts.
        if (controller.signal.aborted) break;
        if ('late' in answer) {
          fail(`Frame ${frame} took longer than MCP for Blender's ${Math.round(limit / 1000)} s answer limit, so the render stopped at ${record.done} of ${record.total} frames. Lower the render samples or resolution (or use EEVEE) so each frame finishes well within ${Math.round(limit / 1000)} s, then start a new render.`);
          break;
        }
        if ('error' in answer) {
          fail(`Frame ${frame} failed in Blender: ${answer.error}`);
          break;
        }
        if (!(await wholePng(framePath(job.folder, index)))) {
          fail(`Blender answered for frame ${frame} but wrote no whole PNG at ${framePath(job.folder, index)}. Is Blender running on this computer, with this project's folder reachable?`);
          break;
        }
        record.done = index;
        this.note(job, `frame ${frame} in ${((Date.now() - began) / 1000).toFixed(1)} s`);
        this.progress(turn, record);
        await this.save(job);
      }
      if (!controller.signal.aborted) {
        record.state = 'encoding';
        this.note(job, 'encoding the MP4 with the Studio’s ffmpeg');
        await this.save(job);
        await (this.options.encode ?? encode)(this.options.ffmpeg(), job.folder, record.scene.fps, record.total, controller.signal);
        controller.signal.throwIfAborted();
        record.artifact = await publish(this.dir, join(job.folder, OUT), record.name);
        record.state = 'done';
        this.note(job, `wrote ${record.artifact}`);
      }
    } catch (error) {
      if (!controller.signal.aborted) job.reason ??= { state: 'failed', error: error instanceof Error ? error.message : String(error) };
    } finally {
      clearTimeout(deadline);
      if (record.state !== 'done') {
        record.state = job.reason?.state ?? 'cancelled';
        record.error = job.reason?.error ?? 'The render stopped.';
        if (record.state === 'interrupted') record.told = false;
        this.note(job, `${record.state}: ${record.error}`);
      }
      record.ended = new Date().toISOString();
      await clearOutput(job.folder).catch(() => {});
      await this.save(job).catch(() => {});
      await prune(this.dir, record.id).catch(() => {});
      turn.emit?.({ type: 'progress' });
      job.held.done();
      if (this.job === job) this.job = undefined;
    }
  }
}

/** A record as the agent reads it. */
function describe(record: JobRecord, log: string[]): string {
  const head = `Job ${record.id} (${record.scene.scene}, frames ${record.first} to ${record.last}):`;
  const tail = log.length ? `\nThe last of its log:\n${log.slice(-8).join('\n')}` : '';
  switch (record.state) {
    case 'rendering':
      return `${head} rendering, ${record.done} of ${record.total} frames. Call render_status again with job "${record.id}".${tail}`;
    case 'encoding':
      return `${head} all ${record.total} frames rendered; the Studio is encoding the MP4. Call render_status again with job "${record.id}".${tail}`;
    case 'done':
      return [`${head} done. ${record.total} frames encoded into ${record.artifact}. Use it as:`, ...howToUse(record.artifact!, 'video')].join('\n');
    case 'interrupted':
      return `${head} interrupted at ${record.done} of ${record.total} frames: ${record.error} Nothing of it was kept and it does not go on; offer the person a fresh render with render_start.${tail}`;
    default:
      return `${head} ${record.state} at ${record.done} of ${record.total} frames: ${record.error} Nothing was added to the project.${tail}`;
  }
}

/** Keeps the newest KEPT_RECORDS job folders, and always `keep`. */
async function prune(dir: string, keep: string): Promise<void> {
  const folders = (await readdir(jobsDir(dir), { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && isId(e.name));
  const dated = await Promise.all(folders.map(async (e) => ({ id: e.name, started: (await readRecord(join(jobsDir(dir), e.name)))?.started ?? '' })));
  dated.sort((a, b) => b.started.localeCompare(a.started));
  for (const old of dated.slice(KEPT_RECORDS)) if (old.id !== keep) await rm(join(jobsDir(dir), old.id), { recursive: true, force: true });
}

/** Marks records left running as interrupted (their output removed), and gives those not yet told, marked told. */
async function interruptedJobs(dir: string, running?: string): Promise<JobRecord[]> {
  const folders = (await readdir(jobsDir(dir), { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && isId(e.name) && e.name !== running);
  const untold: JobRecord[] = [];
  for (const entry of folders) {
    const folder = join(jobsDir(dir), entry.name);
    const record = await readRecord(folder);
    if (!record) continue;
    if (RUNNING.includes(record.state)) {
      Object.assign(record, { state: 'interrupted', error: 'The Studio closed before the render finished.', ended: new Date().toISOString(), told: false });
      await clearOutput(folder);
    }
    if (record.state !== 'interrupted' || record.told !== false) continue;
    record.told = true;
    await writeRecord(folder, record);
    untold.push(record);
  }
  return untold.sort((a, b) => a.started.localeCompare(b.started));
}
