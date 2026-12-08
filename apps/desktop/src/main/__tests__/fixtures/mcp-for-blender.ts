// A fake of the person's MCP for Blender 2.5.0 (mcp-for-blender, github.com/ahujasid/mcp-for-blender) as a render
// job reaches it: execute_blender_code's answers, written from the package's server.py and bundled addon.py at 2.5.0.
//
// - Success: the add-on runs the code with exec on Blender's main thread and returns what it printed; the server
//   answers "Code executed successfully: <stdout>".
// - A raised exception: the add-on answers a JSON payload with its type, message and traceback; the server answers
//   "Error executing code: <type>: <message>\n\n<traceback>".
// - No answer within RESPONSE_TIMEOUT (180 s): the server answers "Error executing code: " and its TIMEOUT_MESSAGE.
//
// The fake runs blender-render.py's steps itself: "probe" answers the scene below, and "frame" writes a PNG at the
// path it was given, as bpy.ops.render.render(write_still=True) would. A run against a real Blender should check what
// this cannot: that write_still writes that absolute path for EEVEE and Cycles with use_file_extension off; that the
// script's finally puts back the scene's filepath, format, colour mode and current frame; how long one frame takes
// against the 180 s limit; and that Blender's interface answers between frames.

import { writeFile } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import type { CallToolResult } from '@modelcontextprotocol/client';
import type { BlenderScene } from '../../blender-render';

/** The server's TIMEOUT_MESSAGE at 2.5.0, as execute_blender_code answers it. */
export const TIMEOUT_ANSWER =
  "Error executing code: Blender didn't answer within 180s. It is most likely still busy: Blender runs commands one at a time on its main thread, and a long operation (a large import, exact booleans, a render) can't be interrupted from here, so it carries on in Blender. Before retrying, wait and check the scene with get_scene_info, since the work may complete. Split long work into smaller steps. If Blender is running headless (blender -b), commands never execute; run it with a GUI or via 'xvfb-run -a blender'.";

export const SCENE = { file: '/work/chrome.blend', scene: 'Scene', first: 1, last: 6, fps: 24, width: 64, height: 36, engine: 'BLENDER_EEVEE_NEXT' };

const said = (text: string): CallToolResult => ({ content: [{ type: 'text', text }] });

/** A raised exception as the server answers it. */
export const raised = (message: string): CallToolResult =>
  said(`Error executing code: Exception: ${message}\n\nTraceback (most recent call last):\n  File "<string>", line 22, in <module>\nException: ${message}`);

/** A whole, decodable PNG of one colour. */
export function png(width = 64, height = 36): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Buffer) => {
    let c = 0xffffffff;
    for (const b of bytes) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([200, 80, 40], y * (width * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** The arguments blender-render.py was given in a call's code. */
export function argsOf(code: string): Record<string, unknown> {
  const literal = /json\.loads\(("(?:[^"\\]|\\.)*")\)/.exec(code)?.[1];
  if (!literal) throw new Error('No ARGS in the code.');
  return JSON.parse(JSON.parse(literal));
}

export interface FakeBlender {
  run(code: string, signal: AbortSignal): Promise<CallToolResult>;
  /** The frames asked for, in order. */
  frames: number[];
  /** Calls answered so far. */
  calls: number;
  /** With `hold`: settles once that frame is asked for, while Blender is held on it. */
  holding: Promise<void>;
  /** With `hold`: lets the held frame finish. */
  release(): void;
}

/**
 * A Blender that answers each frame after `ms`, writing its PNG; `frame` may answer otherwise for one frame (an
 * exception, the timeout, no file, or never). The abort signal is the MCP request's: the fake, like the server, then
 * answers nothing, and Blender is left to finish. `hold` keeps one frame rendering until the test releases it, so a
 * test acts while the job is surely running, whatever the machine's speed.
 */
export function fakeBlender(
  options: { ms?: number; scene?: Partial<BlenderScene>; frame?: (frame: number) => 'raise' | 'late' | 'no-file' | 'hang' | undefined; hold?: number } = {},
): FakeBlender {
  let reached!: () => void;
  let released!: () => void;
  const gate = new Promise<void>((done) => (released = done));
  const fake: FakeBlender = {
    frames: [],
    calls: 0,
    holding: new Promise<void>((done) => (reached = done)),
    release: () => released(),
    run: async (code, signal) => {
      const args = argsOf(code);
      if (args.step === 'probe') {
        fake.calls++;
        // The probe reads the scene it was given, as blender-render.py does once it found it.
        const named = args.file !== undefined ? { file: args.file, scene: args.scene } : {};
        return said(`Code executed successfully: OMS_RENDER ${JSON.stringify({ ...SCENE, ...named, ...options.scene })}\n`);
      }
      const frame = Number(args.frame);
      fake.frames.push(frame);
      const how = options.frame?.(frame);
      if (how === 'hang') return new Promise<CallToolResult>((_, fail) => signal.addEventListener('abort', () => fail(new Error('cancelled')), { once: true }));
      if (frame === options.hold) {
        reached();
        await gate;
      }
      await new Promise((done) => setTimeout(done, options.ms ?? 5));
      fake.calls++;
      if (how === 'raise') return raised('The scene Scene is no longer in the open Blender file; the render stopped.');
      if (how === 'late') return said(TIMEOUT_ANSWER);
      if (how !== 'no-file') await writeFile(String(args.path), png());
      return said(`Code executed successfully: OMS_RENDER ${JSON.stringify({ frame })}\n`);
    },
  };
  return fake;
}

/**
 * The Blender a job's binding (blender.ts) also asks: its probe of what is open, answered from `state`, and its script
 * making the project's scene, which adds and activates one; any other code goes to `render`'s fake. As
 * McpServers.call is shaped.
 */
export function boundBlender(render: FakeBlender, state: { file: string; dirty: boolean; active: string; scenes: { name: string; project?: string }[] }) {
  /** Each call by what it is: the binding's `look` and `bind` (which writes), and the job's `probe` and `frame`. */
  const log: string[] = [];
  return {
    log,
    call: async (_server: string, _tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<CallToolResult> => {
      const code = String(args.code ?? '');
      log.push(code.includes('bpy.data.is_dirty') ? 'look' : code.includes('bpy.data.scenes.new') ? 'bind' : String(argsOf(code).step));
      if (code.includes('bpy.data.is_dirty')) {
        const answer = { file: state.file, dirty: state.dirty, scene: state.active, scenes: state.scenes.map((s) => ({ name: s.name, project: s.project ?? null })) };
        return said(`Code executed successfully: OMS_BLENDER ${JSON.stringify(answer)}\n`);
      }
      if (code.includes('bpy.data.scenes.new')) {
        const { project, name } = JSON.parse(JSON.parse(/json\.loads\((".*")\)/.exec(code)![1]!)) as { project: string; name: string };
        let scene = state.scenes.find((s) => s.project === project);
        if (!scene) state.scenes.push((scene = { name, project }));
        state.active = scene.name;
        return said(`Code executed successfully: OMS_BLENDER ${JSON.stringify({ scene: scene.name })}\n`);
      }
      return render.run(code, signal);
    },
  };
}
