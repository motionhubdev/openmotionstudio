import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/client';
import type { Approval, ApprovalAnswer } from '../../shared/api';
import { BLENDER, BlenderBinding } from '../blender';
import { DENIED, type McpTool, useMcpTool } from '../mcp';

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }));

const text = (said: string): CallToolResult => ({ content: [{ type: 'text', text: said }] });

/**
 * Blender behind MCP for Blender 2.5.0 (github.com/ahujasid/mcp-for-blender, src/blender_mcp/server.py), as its
 * server answers: execute_blender_code returns "Code executed successfully: " and what the code printed, and a Blender
 * it cannot reach is not an error result but the text "Error executing code: Could not connect to Blender at
 * localhost:9876…". The Studio's scripts are run here by what they read and write, not by Python.
 *
 * Against a real Blender, check: the probe's answer on a never-saved startup file (file "", is_dirty false) and after
 * moving the cube (is_dirty true); that the bind script makes and activates "OMS <name>" with its oms_project property,
 * from the add-on's timer context, where bpy.context.window can be None; and that the add-on's safe mode (BLENDER_MCP_
 * SAFE_MODE) lets both scripts through.
 */
class FakeBlender {
  file = '/Users/me/robot.blend';
  dirty = false;
  active = 'Scene';
  scenes: { name: string; project?: string }[] = [{ name: 'Scene' }];
  reachable = true;
  /** The calls that reached Blender but the Studio's own scripts. */
  ran: { tool: string; args: Record<string, unknown> }[] = [];

  call = vi.fn(async (server: string, tool: string, args: Record<string, unknown>): Promise<CallToolResult> => {
    expect(server).toBe(BLENDER);
    if (!this.reachable)
      return text('Error executing code: Could not connect to Blender at localhost:9876. Make sure Blender is open and the addon\'s server is started (3D Viewport sidebar → MCP for Blender → Connect to MCP server).');
    const code = String(args.code ?? '');
    if (tool === 'execute_blender_code' && code.includes('bpy.data.is_dirty')) {
      const answer = { file: this.file, dirty: this.dirty, scene: this.active, scenes: this.scenes.map((s) => ({ name: s.name, project: s.project ?? null })) };
      return text(`Code executed successfully: OMS_BLENDER ${JSON.stringify(answer)}\n`);
    }
    if (tool === 'execute_blender_code' && code.includes('bpy.data.scenes.new')) {
      const { project, name } = JSON.parse(JSON.parse(/json\.loads\((".*")\)/.exec(code)![1]!)) as { project: string; name: string };
      let scene = this.scenes.find((s) => s.project === project);
      if (!scene) {
        // Blender gives a taken name a number, as it does.
        scene = { name: this.scenes.some((s) => s.name === name) ? `${name}.001` : name, project };
        this.scenes.push(scene);
        this.dirty = true;
      }
      this.active = scene.name;
      return text(`Code executed successfully: OMS_BLENDER ${JSON.stringify({ scene: scene.name })}\n`);
    }
    this.ran.push({ tool, args });
    return text(`Code executed successfully: ran ${tool}`);
  });
}

const tool = (name: string, server = BLENDER): McpTool => ({ server, serverName: 'MCP for Blender', tool: { name, inputSchema: { type: 'object' } }, choice: 'ask' });
const READ = tool('get_scene_info');
const CODE = tool('execute_blender_code');

const A = { dir: '/films/liquid-chrome', name: 'Liquid Chrome' };
/** The mark on A's scene: a digest of its folder, never the folder. */
const MARK_A = createHash('sha256').update(A.dir).digest('hex').slice(0, 16);
const B = { dir: '/films/other', name: 'Other' };

/** One project's call, as the workspace makes it: what reaches Blender is the fake's. */
function caller(binding: BlenderBinding, blender: FakeBlender) {
  return (project: typeof A, t: McpTool, args: Record<string, unknown> = {}, ask?: (asked: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>, run?: () => Promise<CallToolResult>) =>
    binding.use(blender, project, { ask }, t, args, new AbortController().signal, run ?? ((servers) => servers.call(t.server, t.tool.name, args, new AbortController().signal)));
}

/** A card's answer, and what each card asked. */
const answering = (answer: ApprovalAnswer) => vi.fn(async (_asked: Omit<Approval, 'id'>) => answer);

const first = (result: CallToolResult) => (result.content?.[0] as { text?: string } | undefined)?.text ?? '';

describe('one project at a time in Blender', () => {
  it('binds Blender to the first project that calls it and refuses another, naming the project that holds it', async () => {
    const blender = new FakeBlender();
    const binding = new BlenderBinding();
    const use = caller(binding, blender);
    expect((await use(A, READ)).isError).toBeFalsy();
    expect(binding.held()).toMatchObject({ dir: A.dir, name: A.name });
    const refused = await use(B, READ);
    expect(refused.isError).toBe(true);
    expect(first(refused)).toContain('Blender is in use by the project “Liquid Chrome”');
    expect(blender.ran).toHaveLength(1);
  });

  it('refuses a second project calling at once, without a card, while the first one’s call runs', async () => {
    const blender = new FakeBlender();
    const binding = new BlenderBinding();
    const use = caller(binding, blender);
    let finish!: (result: CallToolResult) => void;
    const running = use(A, READ, {}, undefined, () => new Promise((done) => (finish = done)));
    const ask = answering('once');
    const refused = await use(B, CODE, { code: 'bpy.ops.mesh.primitive_cube_add()' }, ask);
    expect(refused.isError).toBe(true);
    expect(first(refused)).toContain('running in Blender now');
    expect(ask).not.toHaveBeenCalled();
    finish(text('ok'));
    await running;
    expect(binding.held()?.dir).toBe(A.dir);
    expect(blender.ran).toEqual([]);
  });

  it('releases Blender to the asking project when the person says so, and keeps it when they deny', async () => {
    const blender = new FakeBlender();
    const binding = new BlenderBinding();
    const use = caller(binding, blender);
    await use(A, READ);
    const kept = answering('deny');
    expect((await use(B, READ, {}, kept)).isError).toBe(true);
    expect(kept.mock.calls[0]![0]).toMatchObject({ title: 'Blender is in use by the project Liquid Chrome', choices: ['once', 'deny'], labels: { once: 'Release Blender to this project' } });
    expect(binding.held()?.dir).toBe(A.dir);
    const released = answering('once');
    expect((await use(B, READ, {}, released)).isError).toBeFalsy();
    expect(binding.held()?.dir).toBe(B.dir);
    expect(first(await use(A, READ))).toContain('in use by the project “Other”');
  });

  it('lets Blender go when the project holding it closes', async () => {
    const blender = new FakeBlender();
    const binding = new BlenderBinding();
    const use = caller(binding, blender);
    await use(A, READ);
    binding.release(B.dir);
    expect(binding.held()?.dir).toBe(A.dir);
    binding.release(A.dir);
    expect(binding.held()).toBeNull();
    const ask = answering('deny');
    expect((await use(B, READ, {}, ask)).isError).toBeFalsy();
    expect(ask).not.toHaveBeenCalled();
  });

  it('passes any other server’s call through, whoever holds Blender', async () => {
    const binding = new BlenderBinding();
    const blender = new FakeBlender();
    await caller(binding, blender)(A, READ);
    const run = vi.fn(async () => text('searched'));
    expect(await binding.use(blender, B, {}, tool('search', 'exa'), {}, new AbortController().signal, run)).toEqual(text('searched'));
    expect(blender.call).toHaveBeenCalledTimes(1);
  });
});

describe('the scene a project writes to', () => {
  it('settles the scene only once the person allowed the agent’s call: one denied leaves Blender untouched', async () => {
    const blender = new FakeBlender();
    blender.dirty = true;
    const binding = new BlenderBinding();
    const ask = answering('deny');
    const user = { dir: A.dir, allowed: new Set<string>(), links: new Set<string>(), ask };
    const signal = new AbortController().signal;
    const args = { code: 'bpy.ops.mesh.primitive_cube_add()' };
    const result = await binding.use(blender, A, user, CODE, args, signal, (servers) => useMcpTool(servers, user, CODE, args, signal));
    expect(first(result)).toBe(DENIED);
    // Only the gateway's own card was put: no probe, no scene, nothing else reached Blender.
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0]![0]!.title).toBe('The agent asks to use MCP for Blender');
    expect(blender.call).not.toHaveBeenCalled();
    expect(blender.scenes).toEqual([{ name: 'Scene' }]);
    expect(blender.active).toBe('Scene');
    // Allowed, the scene is settled before the call runs: the gateway's card, then the scene's.
    const allow = vi.fn(async (asked: Omit<Approval, 'id'>) => (asked.title.startsWith('Blender has') ? 'session' as const : 'once' as const));
    const allowed = { ...user, ask: allow };
    await binding.use(blender, A, allowed, CODE, args, signal, (servers) => useMcpTool(servers, allowed, CODE, args, signal));
    expect(allow.mock.calls.map(([asked]) => asked.title)).toEqual(['The agent asks to use MCP for Blender', 'Blender has unsaved work this project did not make']);
    expect(blender.active).toBe('OMS Liquid Chrome');
    expect(blender.ran).toEqual([{ tool: 'execute_blender_code', args }]);
  });

  it('works in a scene of its own beside a clean one of the person’s, and says which, once', async () => {
    const blender = new FakeBlender();
    const use = caller(new BlenderBinding(), blender);
    const ask = answering('deny');
    const result = await use(A, CODE, { code: 'bpy.ops.mesh.primitive_cube_add()' }, ask);
    expect(ask).not.toHaveBeenCalled();
    expect(blender.scenes).toEqual([{ name: 'Scene' }, { name: 'OMS Liquid Chrome', project: MARK_A }]);
    expect(blender.active).toBe('OMS Liquid Chrome');
    expect(first(result)).toBe('Blender: this project works in its own scene “OMS Liquid Chrome” of /Users/me/robot.blend. Leave the other scenes as they are, and do not save over a file of the person\'s.');
    expect(blender.ran).toEqual([{ tool: 'execute_blender_code', args: { code: 'bpy.ops.mesh.primitive_cube_add()' } }]);
    // Its own scene is dirty now, by its own doing: the next write is not asked, nor said again.
    const next = await use(A, CODE, { code: 'print(1)' }, ask);
    expect(ask).not.toHaveBeenCalled();
    expect(first(next)).toBe('Code executed successfully: ran execute_blender_code');
    expect(blender.scenes).toHaveLength(2);
  });

  it('asks before changing an unsaved scene it did not make, and leaves it untouched when denied', async () => {
    const blender = new FakeBlender();
    blender.dirty = true;
    const use = caller(new BlenderBinding(), blender);
    const ask = answering('deny');
    const result = await use(A, CODE, { code: 'bpy.data.objects.remove(bpy.data.objects["Cube"])' }, ask);
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0]![0]).toEqual({
      title: 'Blender has unsaved work this project did not make',
      detail: 'File: /Users/me/robot.blend\nScene: Scene\nCall: MCP for Blender: execute_blender_code',
      reason: 'A new scene for this project leaves your work as it is, still unsaved, beside it. Working in the open scene lets the agent change it, or lose it.',
      choices: ['session', 'once', 'deny'],
      labels: { session: 'Bind a new scene', once: 'Work in the open scene' },
    });
    expect(result.isError).toBe(true);
    expect(first(result)).toContain('nothing was changed');
    // Only the Studio's script that reads ran: Blender is as it was.
    expect(blender.ran).toEqual([]);
    expect(blender.scenes).toEqual([{ name: 'Scene' }]);
    expect(blender.active).toBe('Scene');
    expect(blender.dirty).toBe(true);
    expect(blender.call).toHaveBeenCalledOnce();
  });

  it('binds a new scene beside the person’s unsaved one when they choose that', async () => {
    const blender = new FakeBlender();
    blender.dirty = true;
    blender.file = '';
    const use = caller(new BlenderBinding(), blender);
    const ask = answering('session');
    const result = await use(A, CODE, { code: 'print(1)' }, ask);
    expect(ask.mock.calls[0]![0]!.detail).toContain('File: a new file, never saved');
    expect(blender.scenes).toEqual([{ name: 'Scene' }, { name: 'OMS Liquid Chrome', project: MARK_A }]);
    expect(blender.active).toBe('OMS Liquid Chrome');
    expect(first(result)).toContain('its own scene “OMS Liquid Chrome” of a new file, never saved');
    expect(blender.ran).toHaveLength(1);
  });

  it('works in the person’s open scene when they allow it, asking no more while it stays open', async () => {
    const blender = new FakeBlender();
    blender.dirty = true;
    const use = caller(new BlenderBinding(), blender);
    const ask = answering('once');
    expect(first(await use(A, CODE, { code: 'print(1)' }, ask))).toContain('their open scene “Scene”');
    await use(A, CODE, { code: 'print(2)' }, ask);
    expect(ask).toHaveBeenCalledOnce();
    expect(blender.scenes).toEqual([{ name: 'Scene' }]);
    expect(blender.ran).toHaveLength(2);
    // The person opens another of their scenes: that one is asked about afresh.
    blender.scenes.push({ name: 'Layout' });
    blender.active = 'Layout';
    await use(A, CODE, { code: 'print(3)' }, ask);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('refuses a write until Blender says what is open, and still lets a read through', async () => {
    const blender = new FakeBlender();
    blender.reachable = false;
    const use = caller(new BlenderBinding(), blender);
    const result = await use(A, CODE, { code: 'bpy.ops.mesh.primitive_cube_add()' }, async () => 'session');
    expect(result.isError).toBe(true);
    expect(first(result)).toContain('could not ask Blender which file and scene are open');
    expect(first(result)).toContain('Could not connect to Blender at localhost:9876');
    expect(blender.call).toHaveBeenCalledOnce();
    const thrown = new FakeBlender();
    thrown.call.mockRejectedValueOnce(new Error('MCP for Blender did not start'));
    expect(first(await caller(new BlenderBinding(), thrown)(A, tool('import_asset')))).toContain('MCP for Blender did not start');
    expect(thrown.ran).toEqual([]);
    // A read changes nothing, so it runs as it is: its own answer says Blender cannot be reached.
    const read = vi.fn(async () => text('Error getting scene info: Could not connect to Blender'));
    await new BlenderBinding().use(blender, A, {}, READ, {}, new AbortController().signal, read);
    expect(read).toHaveBeenCalledOnce();
  });

  it('asks every time before code replaces the file open in Blender', async () => {
    const blender = new FakeBlender();
    const use = caller(new BlenderBinding(), blender);
    const code = 'bpy.ops.wm.read_homefile(use_empty=True)';
    const deny = answering('deny');
    const refused = await use(A, CODE, { code }, deny);
    // Asked before the Studio makes a scene: denied, Blender is as it was.
    expect(blender.scenes).toEqual([{ name: 'Scene' }]);
    expect(deny.mock.calls[0]![0]).toMatchObject({ title: 'The agent asks to replace the file open in Blender', detail: code, choices: ['once', 'deny'] });
    expect(refused.isError).toBe(true);
    expect(blender.ran).toEqual([]);
    const allow = answering('once');
    await use(A, CODE, { code }, allow);
    await use(A, CODE, { code: 'bpy.ops.wm.open_mainfile(filepath="/tmp/x.blend")' }, allow);
    expect(allow).toHaveBeenCalledTimes(2);
    expect(blender.ran).toHaveLength(2);
    // With no turn to ask through, it does not run.
    expect((await use(A, CODE, { code })).isError).toBe(true);
    expect(blender.ran).toHaveLength(2);
  });
});
