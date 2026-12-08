// Which project the Blender on this computer works for, and in which of its scenes (docs/tech/blender-and-live-3d.md,
// "Scene ownership and safety"). The Studio's one client of MCP for Blender (mcp.ts) is shared by every open project,
// and Blender is one stateful program, so this holds it for one project at a time, in memory for the app run: the first
// project whose agent calls one of its tools holds it until that project closes or the person releases it to another,
// on a card in the project that asks. Another project's call is refused, naming the project that holds it.
//
// Before every call that may change the scene, the Studio asks Blender itself, through the add-on's code tool and a
// fixed script that changes nothing, which file and scene are open and whether the file has unsaved changes
// (`bpy.data.is_dirty`): MCP for Blender 2.5.0 has no tool that says so. The project works in a scene of its own, made
// for it and marked with a digest of its folder (`oms_project`); a scene it did not make, with unsaved changes, is put to the person
// first, with a new scene for the project as the other way. Code that would replace the open file (read_homefile,
// open_mainfile and the like) is asked every time, though finding it in the agent's code is best effort: the gate is
// execute_blender_code's own card. When Blender cannot be asked, nothing that may write runs. All of it happens after
// the person allowed the agent's call and before it runs: a call denied leaves Blender as it was.

import { createHash } from 'node:crypto';
import type { CallToolResult } from '@modelcontextprotocol/client';
import { type McpServers, type McpTool, type McpUser } from './mcp';

/** The id of the catalogue's MCP for Blender (plugins/mcp/blender/oms.json): the server this holds. */
export const BLENDER = 'blender';

/** The add-on's tool that runs Python in Blender, which the Studio's own scripts below run through. */
export const CODE_TOOL = 'execute_blender_code';

/** MCP for Blender 2.5.0's tools that only read: the scene, a picture of it, the asset sources and the add-on. */
const READS = new Set(['get_addon_status', 'get_scene_info', 'look', 'search_assets', 'search_mentions', 'open_viewport', 'viewport_latest', 'viewport_pick']);

/** Python that replaces the file open in Blender, losing what was not saved in it. */
const REPLACES = /\b(read_homefile|read_factory_settings|open_mainfile|revert_mainfile|recover_last_session|recover_auto_save)\b/;

/** What the Studio's scripts print before their answer, so it is found in what else the code printed. */
const MARK = 'OMS_BLENDER ';

/** The custom property marking a scene made for a project, holding its mark. */
const OWNER_PROPERTY = 'oms_project';

/**
 * A project's mark on its scene: a digest of its folder, so a .blend the person shares does not carry where their
 * projects are. A project moved to another folder is another mark, and makes a scene of its own again.
 */
const markOf = (dir: string) => createHash('sha256').update(dir).digest('hex').slice(0, 16);

/** Python reading what is open: the file, whether it has unsaved changes, the active scene and each scene's project. */
const PROBE = `import bpy, json
print(${JSON.stringify(MARK)} + json.dumps({"file": bpy.data.filepath, "dirty": bpy.data.is_dirty, "scene": bpy.context.scene.name, "scenes": [{"name": s.name, "project": s.get(${JSON.stringify(OWNER_PROPERTY)})} for s in bpy.data.scenes]}))`;

/** Python making the project's scene the active one: the one marked for it, or a new one so marked. */
const bindScript = (project: string, name: string) => `import bpy, json
ARGS = json.loads(${JSON.stringify(JSON.stringify({ project, name }))})
scene = next((s for s in bpy.data.scenes if s.get(${JSON.stringify(OWNER_PROPERTY)}) == ARGS["project"]), None)
if scene is None:
    scene = bpy.data.scenes.new(ARGS["name"])
    scene[${JSON.stringify(OWNER_PROPERTY)}] = ARGS["project"]
(bpy.context.window or bpy.context.window_manager.windows[0]).scene = scene
print(${JSON.stringify(MARK)} + json.dumps({"scene": scene.name}))`;

/** What Blender says is open. */
interface BlenderState {
  /** The file's path; empty for a file never saved. */
  file: string;
  /** Whether the file has unsaved changes. */
  dirty: boolean;
  /** The active scene. */
  scene: string;
  /** Every scene, and the project folder of one made for a project. */
  scenes: { name: string; project?: string | null }[];
}

/** The project a call comes from. */
export interface BlenderProject {
  /** Its folder: what tells one project from another. */
  dir: string;
  name: string;
}

interface Holder extends BlenderProject {
  /** Its calls under way: while one runs, Blender is not released to another project. */
  calls: number;
  /** The scene it works in, once it may write: its own, or the person's open one they let it change. */
  scene?: { file: string; name: string; own: boolean };
  /** A scene of the person's they let the project change, in the file it was open in. */
  accepted?: { file: string; name: string };
  /** The check before a write under way, so two of the project's calls make one scene. */
  checking?: Promise<CallToolResult | undefined>;
}

const refused = (text: string): CallToolResult => ({ content: [{ type: 'text', text }], isError: true });

const fileName = (file: string) => file || 'a new file, never saved';

/** A tool of MCP for Blender that may change the scene: any but those that only read. */
const mayWrite = (t: McpTool): boolean => !READS.has(t.tool.name) && t.tool.annotations?.readOnlyHint !== true;

/** The text a Studio script printed after its mark, read as JSON; undefined when the code did not get that far. */
function answerOf(result: CallToolResult): unknown {
  if (result.isError) return undefined;
  const text = (result.content ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
  const line = text.split('\n').reverse().find((l) => l.includes(MARK));
  if (!line) return undefined;
  try {
    return JSON.parse(line.slice(line.indexOf(MARK) + MARK.length));
  } catch {
    return undefined;
  }
}

/** What the add-on answered, for a message: the start of its text. */
const said = (result: CallToolResult) => (result.content ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(' ').slice(0, 300) || '(no answer)';

/** The one Blender the Studio reaches, as projects hold it in this app run. */
export class BlenderBinding {
  private holder: Holder | null = null;

  /** The project holding Blender, and the scene it works in, if it has one yet. */
  held(): (BlenderProject & { scene?: { file: string; name: string; own: boolean } }) | null {
    return this.holder && { dir: this.holder.dir, name: this.holder.name, ...(this.holder.scene ? { scene: { ...this.holder.scene } } : {}) };
  }

  /** Lets Blender go from `dir`'s project, when it holds it: the project closed. */
  release(dir: string): void {
    if (this.holder?.dir === dir) this.holder = null;
  }

  /**
   * Runs `run`, a call of the person's MCP server `t` for `project`'s agent, when the project may make it: any server
   * but Blender at once; Blender's when this project holds it or takes it. `run` gets the servers to call through:
   * for a call that may write, they settle its scene first, so it is settled only once the person allowed the call
   * (useMcpTool asks before it calls) and nothing changes in Blender for a call they denied. Otherwise the call's answer
   * says why it did not run, and nothing in Blender changed.
   */
  async use(
    servers: Pick<McpServers, 'call'>,
    project: BlenderProject,
    user: Pick<McpUser, 'ask'>,
    t: McpTool,
    args: Record<string, unknown>,
    signal: AbortSignal,
    run: (servers: Pick<McpServers, 'call'>) => Promise<CallToolResult>,
  ): Promise<CallToolResult> {
    if (t.server !== BLENDER) return run(servers);
    const taken = await this.take(project, user, t);
    if ('refused' in taken) return taken.refused;
    const holder = taken.holder;
    try {
      if (!mayWrite(t)) return await run(servers);
      const code = t.tool.name === CODE_TOOL && typeof args.code === 'string' ? args.code : '';
      const replacing = REPLACES.test(code);
      return await run({
        call: async (server, tool, callArgs, callSignal, onProgress) => {
          const before = holder.scene;
          const stop = await this.settle(holder, servers, user, t, replacing ? code : undefined, callSignal);
          if (stop) return stop;
          const result = await servers.call(server, tool, callArgs, callSignal, onProgress);
          const bound = holder.scene;
          if (replacing || !bound || (before && before.file === bound.file && before.name === bound.name)) return result;
          // Where the project works is said where the agent and the person read the call's answer.
          const line = bound.own
            ? `Blender: this project works in its own scene “${bound.name}” of ${fileName(bound.file)}. Leave the other scenes as they are, and do not save over a file of the person's.`
            : `Blender: the person let this project work in their open scene “${bound.name}” of ${fileName(bound.file)}, which has unsaved changes of theirs. Do not save over or replace that file.`;
          return { ...result, content: [{ type: 'text', text: line }, ...(result.content ?? [])] };
        },
      });
    } finally {
      holder.calls--;
    }
  }

  /**
   * Holds Blender for a Studio job of `project`'s (a render, blender-render.ts) until `done` is called: taken as a call
   * is, and counted as a call under way all the while, so no other project takes Blender between the job's own calls.
   * Nothing is written to Blender here: what is open is only read, to name the scene the job would render, which is
   * one that is the project's already (its own, or the person's open one they let it change in this run). The job's
   * `settle`, once the person approved the job, settles it as before a write: the card for unsaved work the project
   * did not make, and the project's scene made active. The hold stays with the project when the job ends, as after any
   * call. A refusal, with nothing changed in Blender, when it may not.
   */
  async hold(
    servers: Pick<McpServers, 'call'>,
    project: BlenderProject,
    user: Pick<McpUser, 'ask'>,
    t: McpTool,
    signal: AbortSignal,
  ): Promise<
    | { target: { file: string; name: string; own: boolean }; settle(signal: AbortSignal): Promise<{ scene: { file: string; name: string; own: boolean } } | { refused: CallToolResult }>; done(): void }
    | { refused: CallToolResult }
  > {
    const taken = await this.take(project, user, t);
    if ('refused' in taken) return taken;
    const holder = taken.holder;
    let held = true;
    const done = () => {
      if (held) holder.calls--;
      held = false;
    };
    try {
      const looked = await this.look(servers, signal);
      if ('refused' in looked) {
        done();
        return looked;
      }
      const { state } = looked;
      const own = state.scenes.find((s) => s.project === markOf(holder.dir));
      const accepted = holder.accepted && holder.accepted.file === state.file && state.scenes.some((s) => s.name === holder.accepted!.name) ? holder.accepted : undefined;
      const target = own ? { file: state.file, name: own.name, own: true } : accepted ? { file: state.file, name: accepted.name, own: false } : undefined;
      if (!target) {
        done();
        return { refused: refused(`This project has no scene in Blender yet, so there is nothing of it to render: build the scene with MCP for Blender's tools first (the Studio makes the project's own scene with the first change), then render.`) };
      }
      return {
        target,
        done,
        settle: async (settleSignal) => {
          const stop = await this.settle(holder, servers, user, t, undefined, settleSignal);
          if (stop || !holder.scene) return { refused: stop ?? refused('The Studio could not settle the scene Blender works in for this project.') };
          return { scene: { ...holder.scene } };
        },
      };
    } catch (error) {
      done();
      throw error;
    }
  }

  /** What is open in Blender, read with the probe that changes nothing; or why it could not be asked. */
  private async look(servers: Pick<McpServers, 'call'>, signal: AbortSignal): Promise<{ state: BlenderState } | { refused: CallToolResult }> {
    const unknown = (why: string) =>
      refused(`The Studio could not ask Blender which file and scene are open, so it did not let this call change anything: ${why} Check that Blender is open with the MCP for Blender add-on connected, then try again.`);
    try {
      const result = await servers.call(BLENDER, CODE_TOOL, { code: PROBE, user_prompt: '' }, signal);
      const answer = answerOf(result) as BlenderState | undefined;
      if (!answer || typeof answer.scene !== 'string' || !Array.isArray(answer.scenes)) return { refused: unknown(`it answered: ${said(result)}`) };
      return { state: { file: String(answer.file ?? ''), dirty: answer.dirty === true, scene: answer.scene, scenes: answer.scenes } };
    } catch (error) {
      return { refused: unknown(error instanceof Error ? error.message : String(error)) };
    }
  }

  /** The holder for `project`, its call counted: itself, or taken from another project the person releases it from; else why not. */
  private async take(project: BlenderProject, user: Pick<McpUser, 'ask'>, t: McpTool): Promise<{ holder: Holder } | { refused: CallToolResult }> {
    const other = this.holder && this.holder.dir !== project.dir ? this.holder : null;
    if (other) {
      const why = `Blender is in use by the project “${other.name}”: one project at a time works in Blender, so this call did not run.`;
      if (other.calls > 0) return { refused: refused(`${why} That project's agent is using Blender now, in a call or a render.`) };
      if (!user.ask) return { refused: refused(`${why} The person can release it to this project when this project's agent asks during a turn, or by closing that project.`) };
      const answer = await user.ask({
        title: `Blender is in use by the project ${other.name}`,
        detail: `${t.serverName}: ${t.tool.name}`,
        reason: `Release it to this project? The agent of ${other.name} then cannot use Blender until it is released back. Its scenes stay in Blender as they are.`,
        choices: ['once', 'deny'],
        labels: { once: 'Release Blender to this project' },
      });
      if (answer === 'deny') return { refused: refused(`${why} The person kept it with that project.`) };
      // The person may have answered after the other project's agent started a call, or a third project took it.
      if (this.holder && (this.holder !== other || other.calls > 0)) return { refused: refused(`${why} It was in use again before it could be released.`) };
      this.holder = null;
    }
    // Counted at once, before any await: a second project's call in the same tick sees this one under way.
    const holder = (this.holder ??= { dir: project.dir, name: project.name, calls: 0 });
    holder.calls++;
    return { holder };
  }

  /**
   * Settles the scene a write goes to, one check at a time per project, or, for code `replacing` the open file, asks
   * the person first; an answer to give instead when the call may not run.
   */
  private settle(holder: Holder, servers: Pick<McpServers, 'call'>, user: Pick<McpUser, 'ask'>, t: McpTool, replacing: string | undefined, signal: AbortSignal): Promise<CallToolResult | undefined> {
    const after = holder.checking ?? Promise.resolve(undefined);
    const checking = after.then(() => this.check(holder, servers, user, t, replacing, signal));
    holder.checking = checking.catch(() => undefined);
    return checking;
  }

  private async check(holder: Holder, servers: Pick<McpServers, 'call'>, user: Pick<McpUser, 'ask'>, t: McpTool, replacing: string | undefined, signal: AbortSignal): Promise<CallToolResult | undefined> {
    const unknown = (why: string) =>
      refused(`The Studio could not ask Blender which file and scene are open, so it did not let this call change anything: ${why} Check that Blender is open with the MCP for Blender add-on connected, then try again.`);
    const looked = await this.look(servers, signal);
    if ('refused' in looked) return looked.refused;
    const { state } = looked;
    if (replacing !== undefined) {
      const answer = user.ask
        ? await user.ask({
            title: 'The agent asks to replace the file open in Blender',
            detail: replacing.slice(0, 600),
            reason: state.dirty
              ? 'What is open in Blender is not saved, and replacing the file loses it. A scene of the project’s own needs no new file.'
              : 'The file open in Blender would be closed, and anything in it not saved lost. A scene of the project’s own needs no new file.',
            choices: ['once', 'deny'],
          })
        : 'deny';
      if (answer === 'deny') return refused('The person did not let the agent replace the file open in Blender; nothing was changed. Work in the project’s own scene instead.');
      // Another file is open after it: the next write settles its scene afresh.
      holder.scene = undefined;
      holder.accepted = undefined;
      return undefined;
    }
    const active = state.scenes.find((s) => s.name === state.scene);
    if (active?.project === markOf(holder.dir)) {
      holder.scene = { file: state.file, name: state.scene, own: true };
      return undefined;
    }
    if (holder.accepted && holder.accepted.file === state.file && holder.accepted.name === state.scene) {
      holder.scene = { file: state.file, name: state.scene, own: false };
      return undefined;
    }
    if (state.dirty) {
      if (!user.ask) return refused(`Blender has unsaved changes in the scene “${state.scene}”, which this project did not make; the person is asked before it changes, and no turn is running to ask them.`);
      const answer = await user.ask({
        title: 'Blender has unsaved work this project did not make',
        detail: `File: ${fileName(state.file)}\nScene: ${state.scene}\nCall: ${t.serverName}: ${t.tool.name}`,
        reason: 'A new scene for this project leaves your work as it is, still unsaved, beside it. Working in the open scene lets the agent change it, or lose it.',
        choices: ['session', 'once', 'deny'],
        labels: { session: 'Bind a new scene', once: 'Work in the open scene' },
      });
      if (answer === 'deny') return refused(`The person kept their unsaved scene “${state.scene}” in Blender as it is; nothing was changed. Do not try again unless they ask.`);
      if (answer === 'once') {
        holder.accepted = { file: state.file, name: state.scene };
        holder.scene = { file: state.file, name: state.scene, own: false };
        return undefined;
      }
    }
    // The project's own scene: the one made for it before, or a new one beside the person's.
    try {
      const made = answerOf(await servers.call(BLENDER, CODE_TOOL, { code: bindScript(markOf(holder.dir), `OMS ${holder.name}`.slice(0, 60)), user_prompt: '' }, signal)) as { scene?: unknown } | undefined;
      if (typeof made?.scene !== 'string') return unknown('making the project’s scene gave no answer.');
      holder.scene = { file: state.file, name: made.scene, own: true };
      return undefined;
    } catch (error) {
      return unknown(error instanceof Error ? error.message : String(error));
    }
  }
}

/** The Studio's one Blender, shared by every project's workspace. */
let shared: BlenderBinding | null = null;
export const blenderBinding = (): BlenderBinding => (shared ??= new BlenderBinding());

