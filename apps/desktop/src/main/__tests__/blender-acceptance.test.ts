// The acceptance regression of docs/tech/blender-and-live-3d.md: a small Liquid Chrome-style project made again, end
// to end, without the improvised glue the real session needed (a client of its own on Blender's port, a .glb renamed
// .glb.png, a final check that ran before the last edit, a turn misreported). Each step runs the Studio's own code;
// what needs a real program is faked at its protocol boundary and says so:
//
// - Blender: MCP for Blender 2.5.0's answers (fixtures/mcp-for-blender.ts). The example's Python is not run, so the
//   files its steps write (the .blend, the style frame, the .glb) are the fake's, the .glb a real glTF of a cube.
// - Kimi Code: the fake ACP agent (agent/__tests__/fixtures/fake-acp.mjs), speaking ACP over stdio.
// - The film: the Studio's bundler, its preview core in a real headless Chrome (OMS_CHROME, or Playwright's) and the
//   ffmpeg it ships. Without a Chrome those steps are skipped, said in the run.
//
// The steps share one project and run in order.

import ffmpegStatic from 'ffmpeg-static';
import { build } from 'esbuild';
import type { BuildContext } from 'esbuild';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, ApprovalAnswer, BuildResult } from '../../shared/api';
import { AcpAgent } from '../agent/acp';
import { runTool, type ToolContext } from '../agent/tools';
import { BLENDER, BlenderBinding, CODE_TOOL } from '../blender';
import { type RenderTurn, RenderJobs, takeBlenderExample } from '../blender-render';
import { exportFrames } from '../film/capture';
import { openChromeStage } from '../film/chrome';
import { buildDir, watchFilm } from '../film/film';
import { projectFiles } from '../files';
import { reviewBuild, pngSquares } from '../film/review';
import { type BuiltFilm, type VerifyHost, currentVerification, readVerified, verifyFilm } from '../film/verify';
import { ProjectHistory, changesBetween, noteFiles } from '../history';
import type { McpTool } from '../mcp';
import { agentPlugin, pluginBytes } from '../plugins/registry';
import { SCENE, boundBlender, exampleBlender, fakeBlender } from './fixtures/mcp-for-blender';

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }));

const CHROME = [process.env.OMS_CHROME, '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'].find(
  (path): path is string => !!path && existsSync(path),
);
const desktop = fileURLToPath(new URL('../../../', import.meta.url));
const ENGINE = '0.0.0';

const tool = (name: string): McpTool => ({ server: BLENDER, serverName: 'MCP for Blender', tool: { name, inputSchema: { type: 'object' } }, choice: 'ask' });
const READ = tool('get_scene_info');
const CODE = tool(CODE_TOOL);
/** Everything an answer says, the binding's note at its head included. */
const first = (result: { content: unknown }) => (result.content as { type: string; text?: string }[]).map((c) => c.text ?? '').join('\n');

let root: string;
let dir: string;
let other: string;
const signal = new AbortController().signal;
/** The person's Blender: an unsaved file of theirs with unsaved work in its one scene. */
const person = { file: '', dirty: true, active: 'Scene', scenes: [{ name: 'Scene' }] as { name: string; project?: string }[] };
const script = pluginBytes({ kind: 'skill', id: 'film' }, 'blender/scene.py')!.toString('utf8');
const example = exampleBlender(script);
const blender = boundBlender(example, person);
const binding = new BlenderBinding();
const asked: string[] = [];
/** The person's answer to each card: bind a new scene, never work in their open one. */
const ask = async (card: { title: string }): Promise<ApprovalAnswer> => (asked.push(card.title), 'session');
/** A call of the project's agent; `alone` is one with no turn to ask the person through. */
const use = (project: { dir: string; name: string }, t: McpTool, args: Record<string, unknown> = {}, alone = false) =>
  binding.use(blender, project, { ask: (alone ? undefined : ask) as never }, t, args, signal, (servers) => servers.call(t.server, t.tool.name, args, signal));

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-acceptance-'));
  dir = join(root, 'Liquid Chrome');
  other = join(root, 'Other');
  await mkdir(dir);
  await mkdir(other);
});
afterAll(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));

/** Every file of the project, relative with `/`. */
async function filesOf(at: string): Promise<string[]> {
  return (await readdir(at, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(at, join(entry.parentPath, entry.name)).split('\\').join('/'))
    .sort();
}

/** The code the agent sends for a step, as blender_example's answer tells it: its two lines, then the project's script. */
async function stepCode(answer: string, step: string): Promise<string> {
  const rootLine = answer.split('\n').find((line) => line.startsWith('OMS_ROOT = '))!;
  return `${rootLine}\nOMS_STEP = "${step}"\n${await readFile(join(dir, 'blender', 'scripts', 'scene.py'), 'utf8')}`;
}

describe('the Liquid Chrome acceptance regression (docs/tech/blender-and-live-3d.md)', () => {
  const A = { dir: '', name: 'Liquid Chrome' };
  const B = { dir: '', name: 'Other' };
  let answer = '';

  it('1. keeps a person’s unsaved scene and a second project from overwriting each other', async () => {
    A.dir = dir;
    B.dir = other;
    // The intended project's first write binds a scene of its own beside the person's unsaved one, asked first.
    const made = await use(A, CODE, { code: 'print("hello")' });
    expect(made.isError).toBeFalsy();
    expect(asked).toEqual(['Blender has unsaved work this project did not make']);
    expect(person.scenes.map((s) => s.name)).toEqual(['Scene', 'OMS Liquid Chrome']);
    expect(person.dirty).toBe(true);
    expect(first(made)).toContain('its own scene “OMS Liquid Chrome”');
    // The second project is refused, reading or writing, while the first holds Blender; no card without a turn.
    for (const t of [READ, CODE]) {
      const refused = await use(B, t, { code: 'bpy.ops.wm.read_homefile()' }, true);
      expect(refused.isError).toBe(true);
      expect(first(refused)).toContain('Blender is in use by the project “Liquid Chrome”');
    }
    expect(person.scenes.map((s) => s.name)).toEqual(['Scene', 'OMS Liquid Chrome']);
    expect(blender.log.filter((call) => call === 'bind')).toHaveLength(1);
  });

  it('2. turns MCP for Blender on in a running Kimi Code session, which goes on with the same conversation', async () => {
    const kimi = await AcpAgent.start(agentPlugin('kimi')!, { command: process.execPath, prefix: [join(__dirname, '..', 'agent', '__tests__', 'fixtures', 'fake-acp.mjs')] }, dir, '0.0.0', {
      read: async (path) => readFile(path, 'utf8'),
      write: async (path, content) => writeFile(path, content),
    });
    try {
      const words = async (text: string) => {
        const events: AgentEvent[] = [];
        await kimi.turn([{ type: 'text', text }], (e) => events.push(e), signal, async () => 'once', () => 'project');
        return events.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('');
      };
      const studio = 'http://127.0.0.1:1/mcp';
      expect(await kimi.open(dir, 'SKILL TEXT', studio)).toBe('S1');
      await words('hello');
      expect(await words('servers')).toBe('open 1, session/new S1: open_motion_studio');
      // Blender turned on between turns: the same session resumed with it, never a new one with no history.
      expect(await kimi.open(dir, 'SKILL TEXT', studio, 'S1', [BLENDER])).toBe('S1');
      expect(await words('servers')).toBe('open 2, session/resume S1: open_motion_studio, blender');
    } finally {
      kimi.close();
      await kimi.rpc.ended;
    }
  });

  it('3. builds the scene from the Studio’s example and confirms a style frame through MCP for Blender’s own tool', async () => {
    const render = { offered: () => true } as unknown as ToolContext['render'];
    const ctx = { dir, render, blenderExample: async () => (await takeBlenderExample(dir)).text } as ToolContext;
    const taken = await runTool('blender_example', {}, ctx);
    expect(taken.ok).toBe(true);
    answer = taken.text;
    expect(answer).toContain(`OMS_ROOT = ${JSON.stringify(dir)}`);
    expect(await filesOf(dir)).toEqual(['blender/scripts/scene.py', 'parts/beat.json', 'parts/blender-model.tsx']);
    // A one-second loop: the beat grid is the project's to change, and the clip and the film both read it.
    await writeFile(join(dir, 'parts', 'beat.json'), JSON.stringify({ bpm: 240, bars: 1, beatsPerBar: 4, fps: 30, burst: 0.25, snap: true }));
    // Taken again, it keeps the project's own files.
    expect((await takeBlenderExample(dir)).text).toContain("Kept the project's own blender/scripts/scene.py, parts/beat.json, parts/blender-model.tsx");
    expect(JSON.parse(await readFile(join(dir, 'parts', 'beat.json'), 'utf8')).bpm).toBe(240);

    for (const step of ['build', 'style']) {
      const done = await use(A, CODE, { code: await stepCode(answer, step) });
      expect(done.isError, first(done)).toBeFalsy();
      expect(first(done)).toContain(`OMS_EXAMPLE {"step":"${step}"`);
    }
    expect(example.steps).toEqual(['build', 'style']);
    expect(first(await use(A, CODE, { code: await stepCode(answer, 'build') }))).toContain('"engines":["BLENDER_EEVEE_NEXT","BLENDER_WORKBENCH","CYCLES"]');
    expect(existsSync(join(dir, 'previews', 'style.png'))).toBe(true);
    // Still the one scene of the project, beside the person's, and no card after the first.
    expect(person.scenes.map((s) => s.name)).toEqual(['Scene', 'OMS Liquid Chrome']);
    expect(asked).toHaveLength(1);
  });

  it('4. renders a bounded animation with real frame progress, cancels cleanly, and after Quit asks for a fresh render', async () => {
    const turn = (run: (code: string, signal: AbortSignal) => Promise<never> | ReturnType<ReturnType<typeof fakeBlender>['run']>): RenderTurn & { events: AgentEvent[] } => {
      const events: AgentEvent[] = [];
      return { signal, hold: async () => ({ file: SCENE.file, scene: SCENE.scene, settle: async () => ({ file: SCENE.file, scene: SCENE.scene }), run, done: () => {} }), approve: async () => true, emit: (e) => events.push(e), wait: 10_000, events };
    };
    const idOf = (said: string) => /job ([0-9a-f]{8})/.exec(said)![1]!;
    const jobs = new RenderJobs(dir, { ffmpeg: () => ffmpegStatic! });
    // Done: the Studio's ffmpeg encodes the frames, and only the MP4 enters media/.
    const done = turn(fakeBlender().run);
    jobs.begin(done);
    const id = idOf(await jobs.start({ name: 'chrome' }));
    expect((await jobs.status(id)).text).toContain('done. 6 frames encoded into media/chrome.mp4');
    expect(done.events.filter((e) => e.type === 'progress' && e.unit === 'frames').map((e) => (e as { progress: number }).progress)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect((await readFile(join(dir, 'media', 'chrome.mp4'))).subarray(4, 8).toString('latin1')).toBe('ftyp');
    jobs.end();
    // Stopped with frame 2 surely in flight, whatever the machine's speed: Blender finishes it, none starts after it,
    // and nothing enters the project.
    const slow = fakeBlender({ hold: 2 });
    jobs.begin(turn(slow.run));
    const cancelled = idOf(await jobs.start({ name: 'chrome-cancelled' }));
    await slow.holding;
    const cancelling = jobs.cancel(cancelled);
    slow.release();
    expect((await cancelling).text).toContain('cancelled at');
    expect(slow.frames).toEqual([1, 2]);
    jobs.end();
    // Quit with frame 2 in flight, one Blender never answers: interrupted, said once to the reopened project, never
    // continued.
    const hung = fakeBlender({ frame: (f) => (f === 2 ? 'hang' : undefined) });
    jobs.begin(turn(hung.run));
    const interrupted = idOf(await jobs.start({ name: 'chrome-quit' }));
    await vi.waitFor(() => expect(hung.frames).toEqual([1, 2]));
    await jobs.close();
    const reopened = new RenderJobs(dir, { ffmpeg: () => ffmpegStatic! });
    expect(await reopened.notice()).toContain('offer a fresh render with render_start');
    expect(await reopened.notice()).toBeUndefined();
    expect((await reopened.status(interrupted)).text).toContain('interrupted at 1 of 6 frames');
    expect((await readdir(join(dir, 'media'))).sort()).toEqual(['chrome.mp4']);
  }, 60_000);

  it('5. checkpoints the turn’s outputs, leaving the job’s frames out, and restores it and its inverse', async () => {
    const before = await noteFiles(dir);
    // What a turn makes besides: a render's frames in its job folder, which are the Studio's, never the project's source.
    await mkdir(join(dir, '.oms', 'jobs', 'feedbeef', 'frames'), { recursive: true });
    for (let n = 1; n <= 191; n++) await writeFile(join(dir, '.oms', 'jobs', 'feedbeef', 'frames', `${String(n).padStart(6, '0')}.png`), Buffer.alloc(4096, n));
    const done = await use(A, CODE, { code: await stepCode(answer, 'export') });
    expect(first(done)).toContain('"glb":"parts/scene.glb"');
    const glb = await readFile(join(dir, 'parts', 'scene.glb'));
    const changes = changesBetween(before, await noteFiles(dir));
    expect(changes.map((c) => c.path).sort()).toEqual(['parts/scene.glb']);
    const history = new ProjectHistory(dir, 'Export the model');
    const id = await history.record(changes);
    await history.restore(id!);
    expect(existsSync(join(dir, 'parts', 'scene.glb'))).toBe(false);
    // The restoration is itself an entry: restoring it puts the model back, byte for byte.
    await history.restore((await history.list())[0]!.id);
    expect((await readFile(join(dir, 'parts', 'scene.glb'))).equals(glb)).toBe(true);
    await rm(join(dir, '.oms', 'jobs', 'feedbeef'), { recursive: true });
  });

  it('5b. pairs the exported model with its scene, and says it is outdated once the scene is built again, until it is exported again', async () => {
    const model = async () => (await projectFiles(dir)).find((f) => f.path === 'parts/scene.glb')!.model!;
    // blender/scene.blend → parts/scene.glb, written by Blender's exporter: the Studio's convention (files.ts).
    expect(await model()).toMatchObject({ source: 'blender/scene.blend', outdated: false });
    expect(first(await use(A, CODE, { code: await stepCode(answer, 'build') }))).toContain('OMS_EXAMPLE {"step":"build"');
    // The scene written after the model, however coarse the file system's clock.
    const past = new Date(Date.now() - 60_000);
    await utimes(join(dir, 'parts', 'scene.glb'), past, past);
    expect(await model()).toMatchObject({ source: 'blender/scene.blend', outdated: true });
    expect(first(await use(A, CODE, { code: await stepCode(answer, 'export') }))).toContain('"glb":"parts/scene.glb"');
    expect(await model()).toMatchObject({ outdated: false });
  });

  describe.skipIf(!CHROME)('drawn in Chrome', () => {
    let studio: string;
    let watcher: BuildContext | undefined;
    let latest: BuiltFilm | undefined;
    let profiles = 0;
    /** Every stage opened, for the project files its film fetched (verify.ts counts them into the revision). */
    const opened: { served: ReadonlySet<string> }[] = [];
    const open = async (version: number) => {
      const stage = await openChromeStage(CHROME!, dir, buildDir(dir), studio, join(root, `chrome-${++profiles}`), version);
      opened.push(stage);
      return stage;
    };
    const rebuild = async (): Promise<BuiltFilm> => {
      watcher ??= await watchFilm(dir, (result, inputs) => (latest = { result, inputs }));
      await watcher.rebuild().catch(() => {});
      return latest!;
    };
    const host = (over: Partial<VerifyHost> = {}): VerifyHost => ({
      dir,
      engine: ENGINE,
      build: rebuild,
      review: (result: BuildResult) => reviewBuild(result, open, undefined, { bundle: join(buildDir(dir), `film-${result.version}.js`), dir }),
      open,
      served: () => opened.flatMap((each) => [...each.served]),
      exportSmoke: (version, file, seconds) =>
        exportFrames(dir, version, file, () => {}, signal, async (v) => {
          const stage = await open(v);
          return { ...stage, film: { ...stage.film, seconds: Math.min(seconds, stage.film.seconds), sounds: [], narration: [] } };
        }, ffmpegStatic!),
      ...over,
    });

    beforeAll(async () => {
      studio = join(root, 'studio');
      await build({
        absWorkingDir: desktop,
        entryPoints: { core: 'src/preview/core.tsx', pick: 'src/preview/pick.ts' },
        outdir: studio,
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: 'chrome130',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        logLevel: 'warning',
      });
      await writeFile(
        join(dir, 'film.tsx'),
        `import {Film, Layer, Scene} from '@motionhub/runtime';
import {BlenderModel, LOOP_SECONDS} from './parts/blender-model';

export const film = {width: 160, height: 90, fps: 30};

export default function Main() {
  return (
    <Film>
      <Scene id="chrome" duration={LOOP_SECONDS}>
        <Layer id="model"><BlenderModel /></Layer>
      </Scene>
    </Film>
  );
}
`,
      );
    }, 60_000);
    afterAll(() => watcher?.dispose());

    it('6. imports the real .glb, and a still draws the model, never the placeholder', async () => {
      const built = await rebuild();
      expect(built.result.errors).toEqual([]);
      expect(built.inputs).toContain('parts/scene.glb');
      const stage = await open(built.result.version);
      try {
        expect(stage.film.seconds).toBe(1);
        const { width, means } = pngSquares(await stage.png(0.25));
        // The square at the middle of the frame is the cube's orange, lit; the background is near black.
        const columns = Math.ceil(width / 16);
        const middle = (Math.floor(Math.ceil(90 / 16) / 2) * columns + Math.floor(columns / 2)) * 3;
        expect(means[middle]!).toBeGreaterThan(80);
        expect(means[middle]!).toBeGreaterThan(means[middle + 2]! + 40);
      } finally {
        await stage.close();
      }
    }, 120_000);

    it('7. verifies after the last edit, loop boundary and export included; an edit during it or after it never passes', async () => {
      // An edit while it runs: stale for good, even though it finished.
      const during = await verifyFilm(
        host({
          review: async (result) => {
            const review = await reviewBuild(result, open, undefined, { bundle: join(buildDir(dir), `film-${result.version}.js`), dir });
            await appendFile(join(dir, 'parts', 'blender-model.tsx'), '\n// a last touch\n');
            return review;
          },
        }),
        true,
      );
      expect(during.verification).toBe('stale');
      expect(during.checks).toContainEqual(expect.objectContaining({ name: 'unchanged during verification', ok: false }));
      // Verified again after the last edit: the review, the loop's ends, the model each frame waited for, an MP4.
      const passed = await verifyFilm(host(), true);
      expect(passed.checks.filter((c) => c.ok === false)).toEqual([]);
      expect(passed.checks.map((c) => c.name)).toEqual(expect.arrayContaining(['export review', 'loop boundary', 'export smoke test']));
      expect(passed.checks.find((c) => c.ok && c.text.includes('parts/scene.glb'))).toBeDefined();
      expect(passed).toMatchObject({ verification: 'verified', passed: true, exported: true, live3d: true });
      // Reopened, it is still verified, by what the film is made of rather than a build's number.
      await watcher!.dispose();
      watcher = undefined;
      const reopened = await rebuild();
      expect(reopened.result.version).toBe(1);
      expect(await currentVerification(dir, reopened.inputs, ENGINE)).toBe('verified');
      // An edit after it: stale until verified again.
      await appendFile(join(dir, 'parts', 'blender-model.tsx'), '\n// the final edit\n');
      expect(await currentVerification(dir, (await rebuild()).inputs, ENGINE)).toBe('stale');
      expect((await verifyFilm(host(), true)).verification).toBe('verified');
      expect(existsSync(join(dir, '.oms', 'verify', 'smoke.mp4'))).toBe(false);
    }, 240_000);

    it('8. exports the whole loop to an MP4', async () => {
      const built = await rebuild();
      const file = join(root, 'Liquid Chrome.mp4');
      await exportFrames(dir, built.result.version, file, () => {}, signal, open, ffmpegStatic!);
      expect((await readFile(file)).subarray(4, 8).toString('latin1')).toBe('ftyp');
    }, 120_000);
  });

  it('9. needed no client of its own, no disguised model, no stale final check and no misreported job', async () => {
    const files = await filesOf(dir);
    expect(files.filter((f) => /(^|\/)rpc\.py$/.test(f) || /\.glb\.\w+$/.test(f) || f.endsWith('.export.glb'))).toEqual([]);
    expect(files.filter((f) => !f.startsWith('.oms/'))).toEqual(
      expect.arrayContaining(['blender/scene.blend', 'blender/scripts/scene.py', 'media/chrome.mp4', 'parts/beat.json', 'parts/blender-model.tsx', 'parts/scene.glb', 'previews/style.png']),
    );
    expect((await readFile(join(dir, 'parts', 'scene.glb'))).subarray(0, 4).toString('latin1')).toBe('glTF');
    // Every job record says what happened to it; only its record and log are kept.
    const records = await readdir(join(dir, '.oms', 'jobs'));
    const states = [];
    for (const id of records) {
      expect((await readdir(join(dir, '.oms', 'jobs', id))).sort()).toEqual(['job.json', 'log.txt']);
      states.push(JSON.parse(await readFile(join(dir, '.oms', 'jobs', id, 'job.json'), 'utf8')).state);
    }
    expect(states.sort()).toEqual(['cancelled', 'done', 'interrupted']);
    // The final check is the one kept against the film as it is now.
    if (CHROME) {
      const kept = await readVerified(dir);
      expect(kept).toMatchObject({ passed: true, exported: true });
    }
    // Blender was reached only through MCP for Blender's tool and the Studio's own scripts, in the project's scene.
    expect(blender.log.every((call) => ['look', 'bind', 'code', 'build', 'style', 'export'].includes(call))).toBe(true);
    expect(person.scenes.map((s) => s.name)).toEqual(['Scene', 'OMS Liquid Chrome']);
  });
});
