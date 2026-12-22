// The person's own Claude Code, through `claude -p` with stream-json in and out (ADR 0008): one process per open
// project, started in its folder, each message a JSON line on its stdin and each event a JSON line on its stdout,
// until a `result` ends the turn. It runs with the Studio's settings alone: no setting sources (so none of the
// person's hooks, settings or project instructions), the Studio's MCP server as its only one, the film's skill
// appended to its system prompt, and a fixed set of tools: reading, searching, editing and writing files, its shell,
// its to-do list (shown as the panel's plan), and the Studio's. What needs leave is asked through the Studio (ADR 0038): Claude Code calls the Studio's permission
// tool, which answers at once (an edit in the project, a protected path refused) or puts a card to the person. Its
// commands run in its own sandbox where the platform has one. It has no web tool. Stop interrupts the turn and the process goes on;
// one that does not answer is ended, and the next message resumes the session. Nothing of the person's sign-in passes through here.

import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { AgentChoice, AgentEvent, NoticeNeed } from '../../shared/api';
import type { Approval, ApprovalAnswer } from '../../shared/api';
import type { AgentManifest } from '../../../../../plugins/sdk/plugin';
import type { Place } from './codex';
import { type Launch, type Opening, type OutsideSession, type TurnOutcome, AgentProblem, COMPACTED, claudeEnv, claudeSignedIn, planStatus, recovered, relayedServers, withHandoff } from './external';
import { clonesRepository, protectedBesideScratch, REPOSITORY_GUIDANCE } from './shell';
import { moment, question, summary } from './loop';
import { NO_TOKENS, messageTokens } from '@motionhub/harness';
import { type Spent, addSpent, claudeResult } from '../usage';
import { PERMISSION_PATH } from './studio-mcp';
import { STATE_DIR } from '../project';
import { COMMANDS, COMMANDS_LABEL, OUTSIDE_EDITS, OUTSIDE_EDITS_LABEL, TOOL_LABEL, forSession, toolScope } from '../approvals';

/** How long one Studio tool call may take, for Claude Code (MCP_TOOL_TIMEOUT). */
const TOOL_MS = 30 * 60_000;

/**
 * How long a stopped turn waits for Claude Code's result before its process is ended: long enough for the interrupt
 * to end a running command and write the result, short enough that Stop still reads as Stop.
 */
const STOP_MS = 5_000;

/** The name the Studio's MCP server has in a Claude Code session, and so the prefix of its tools there. */
export const CLAUDE_STUDIO_SERVER = 'open_motion_studio';
const STUDIO_PREFIX = `mcp__${CLAUDE_STUDIO_SERVER}__`;

/**
 * Claude Code's own tools a session gets: files in the project, read and written, its shell, and its to-do list, which
 * the panel shows as the turn's plan; no web.
 */
export const CLAUDE_TOOLS = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash', 'TodoWrite'];

/**
 * Those of its tools that run without asking: reading, searching and its to-do list, which changes nothing but itself.
 * An edit or a command asks the Studio first.
 */
const CLAUDE_UNASKED = ['Read', 'Glob', 'Grep', 'TodoWrite'];

/**
 * The MCP server Claude Code asks for leave through (`--permission-prompt-tool`), at its own path beside the Studio's,
 * so no other agent is offered it, and its one tool.
 */
export const CLAUDE_PERMISSION_SERVER = 'open_motion_studio_permission';
export const CLAUDE_PERMISSION_TOOL = 'approve';

/**
 * Claude Code's settings for a session, given inline, since it reads no settings file (ADR 0038): its commands in its
 * own sandbox (macOS, Linux and WSL2; none on Windows), run without asking while they stay in it and writing into none
 * of `keep`, the folders of the project the Studio keeps, by their whole paths; a command that has to leave the sandbox
 * asks through the Studio.
 */
export function claudeSettings(keep: string[]): object {
  return { sandbox: { enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: true, filesystem: { denyWrite: keep } } };
}

type Block = Anthropic.Beta.BetaContentBlockParam;
type Notice = { text: string; error: boolean; need?: NoticeNeed };
type Event = { type: string; subtype?: string; [key: string]: unknown };

/**
 * Where a project's Claude Code session reads its skill (with the project's AGENTS.md) at start: a file in `.oms/`,
 * named on the command line, which Windows caps at 32,767 characters whatever the skill's size.
 */
export const claudeSkillFile = (dir: string): string => join(dir, STATE_DIR, 'claude-skill.md');

/** Writes the skill Claude Code is started with, whole, then moved into place; returns where it is. */
export async function writeClaudeSkill(dir: string, skill: string): Promise<string> {
  const file = claudeSkillFile(dir);
  await mkdir(join(dir, STATE_DIR), { recursive: true });
  await writeFile(`${file}.partial`, skill);
  await rename(`${file}.partial`, file);
  return file;
}

/**
 * The arguments a session starts with: the Studio's settings alone, how the person chose to run it (each left out
 * when it is the CLI's own default), and a new session or the one to go on with. Its models are its plugin's
 * (`plugins/agent/claude/oms.json`): Claude Code's aliases, and any full model name. `keep` are the folders its
 * commands may not write (claudeSettings). `skillFile` is where its skill is (writeClaudeSkill).
 */
export function claudeArgs(
  skillFile: string,
  studioUrl: string,
  session: { id: string; resume: boolean },
  settings: AgentChoice,
  relayed: string[] = [],
  keep: string[] = [],
): string[] {
  return [
    ...(settings.model ? ['--model', settings.model] : []),
    ...(settings.effort ? ['--effort', settings.effort] : []),
    ...(settings.fallbackModel ? ['--fallback-model', settings.fallbackModel] : []),
    ...(typeof settings.budgetUsd === 'number' ? ['--max-budget-usd', String(settings.budgetUsd)] : []),
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    // Each message is echoed (isReplay) when Claude Code takes it in, which says whether one sent mid-turn joined it.
    '--replay-user-messages',
    '--setting-sources',
    '',
    '--settings',
    JSON.stringify(claudeSettings(keep)),
    '--strict-mcp-config',
    '--mcp-config',
    // The Studio's server, its permission path, and each of the person's MCP servers through it (ADR 0032), by its id.
    JSON.stringify({
      mcpServers: {
        [CLAUDE_STUDIO_SERVER]: { type: 'http', url: studioUrl },
        [CLAUDE_PERMISSION_SERVER]: { type: 'http', url: `${studioUrl}/${PERMISSION_PATH}` },
        ...Object.fromEntries(relayed.map((id) => [id, { type: 'http', url: `${studioUrl}/${id}` }])),
      },
    }),
    '--disable-slash-commands',
    '--tools',
    CLAUDE_TOOLS.join(','),
    '--allowedTools',
    // A relayed server's tools are allowed here: the Studio asks the person before each call runs.
    [...CLAUDE_UNASKED, `mcp__${CLAUDE_STUDIO_SERVER}`, ...relayed.map((id) => `mcp__${id}`)].join(','),
    '--permission-mode',
    'default',
    '--permission-prompt-tool',
    `mcp__${CLAUDE_PERMISSION_SERVER}__${CLAUDE_PERMISSION_TOOL}`,
    '--append-system-prompt-file',
    skillFile,
    ...(session.resume ? ['--resume', session.id] : ['--session-id', session.id]),
  ];
}

/**
 * A running `claude -p` session: its turns, one at a time, as the panel's events. A message sent while a turn runs
 * (steer) goes to Claude Code at once: taken in before the turn's end, it joins that turn; taken in after, Claude Code
 * runs it as a turn of its own, which the Studio counts as the rest of this one. So a turn ends at the first `result`
 * by which every message written has been echoed back (`isReplay`), not merely at the first `result`.
 *
 * Stop interrupts the turn through stream-json's `control_request` (`interrupt`), so it ends with its `result`, the
 * turn's usage and cost included, and the process goes on for the next message. A process that writes no result within
 * `STOP_MS` of it is ended, and the turn is counted from the calls it streamed.
 */
export class ClaudeSession {
  private child: ChildProcess;
  private listener: ((event: Event) => void) | null = null;
  private stderr = '';
  /** Messages written to Claude Code in the running turn, and how many it has echoed as taken in. */
  private written = 0;
  private takenIn = 0;
  /** The model's context window, as the session's latest result said it: for the meter of a turn stopped before its result. */
  private window?: number;
  /** Interrupts sent, for each one's request id. */
  private interrupts = 0;
  readonly ended: Promise<void>;

  constructor(
    launch: Launch,
    dir: string,
    args: string[],
    private readonly stopMs = STOP_MS,
  ) {
    // A Studio tool can take minutes (voice_lines speaks every line of a film): give its calls longer than Claude Code's
    // default, so a narration is not cut off part way and asked for again.
    const env = { ...claudeEnv(), MCP_TOOL_TIMEOUT: String(TOOL_MS) };
    this.child = spawn(launch.command, [...launch.prefix, ...args], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env });
    let buffer = '';
    this.child.stdout!.setEncoding('utf8');
    this.child.stdout!.on('data', (chunk: string) => {
      buffer += chunk;
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (!line) continue;
        try {
          this.listener?.(JSON.parse(line) as Event);
        } catch {
          // A line that is not JSON is Claude Code talking to a terminal; it is not part of the protocol.
        }
      }
    });
    this.child.stderr!.on('data', (chunk: Buffer) => (this.stderr = (this.stderr + String(chunk)).slice(-2000)));
    this.ended = new Promise((done) => this.child.on('close', () => done()));
    this.child.on('error', () => undefined);
    // A process that exits at once (a resume it cannot make) closes its stdin under the message being written.
    this.child.stdin!.on('error', () => undefined);
  }

  /** The last line Claude Code wrote to stderr, for an error that needs it. */
  lastWords(): string {
    return (this.stderr.trim().split('\n').pop() ?? '').slice(0, 300);
  }

  /** Runs one turn: the person's message in, its events out through `emit`, until the turn's result. Never throws. */
  async turn(content: Block[], emit: (event: AgentEvent) => void, signal: AbortSignal): Promise<{ ok: boolean; notice?: Notice; spent: Spent }> {
    const reading: ClaudeReading = { said: false, tools: new Map(), plans: 0, calls: new Map() };
    let finished!: (notice: Notice | undefined) => void;
    const over = new Promise<Notice | undefined>((done) => (finished = done));
    this.written = 0;
    this.takenIn = 0;
    // The last error a result reported, kept when a message sent mid-turn runs on after it.
    let failed: Notice | undefined;
    // What the turn took, from each of its results (more than one when a message sent mid-turn ran after one).
    let spent: Spent = { tokens: NO_TOKENS, calls: 0 };
    this.listener = (event) => {
      if (event.type === 'user' && event.isReplay === true) this.takenIn++;
      for (const out of translateClaude(event, reading)) {
        if (out.type === 'context' && out.window) this.window = out.window;
        emit(out);
      }
      if (event.type === 'result') {
        failed = resultNotice(event) ?? failed;
        spent = addSpent(spent, claudeResult(event));
        // A stopped turn ends at its first result, even with a message written that Claude Code has not taken in.
        if (this.takenIn >= this.written || signal.aborted) {
          // No more messages join this turn: one sent from here on waits for the next.
          this.listener = null;
          finished(failed);
        }
      }
    };
    let fallback: NodeJS.Timeout | undefined;
    const stop = () => {
      this.interrupt();
      fallback = setTimeout(() => this.close(), this.stopMs);
    };
    signal.addEventListener('abort', stop);
    let notice: Notice | undefined;
    try {
      this.write(content);
      notice = await Promise.race([
        over,
        this.ended.then(() =>
          signal.aborted ? { text: 'Stopped.', error: false } : { text: `Claude Code stopped during the turn. ${this.lastWords()}`.trim(), error: true },
        ),
      ]);
      // An interrupted turn's result says it did not finish (`error_during_execution`): the person stopped it.
      if (signal.aborted) notice = { text: 'Stopped.', error: false };
      // A message steered in but not taken in is still in Claude Code's queue, and would run after the result as a
      // turn of its own, its events lost and its result ending the next turn early. The process is ended instead, so
      // the next message resumes the session in a new one.
      if (signal.aborted && this.takenIn < this.written) this.close();
    } catch (error) {
      notice = { text: error instanceof Error ? error.message : String(error), error: true };
    } finally {
      this.listener = null;
      clearTimeout(fallback);
      signal.removeEventListener('abort', stop);
    }
    // Ended before its last result (a Stop it did not answer, or Claude Code's own exit): Claude Code writes the totals and the cost only in
    // a result, so the turn's account adds the model calls seen since, and its cost stays unknown rather than guessed.
    if (reading.calls.size) {
      for (const call of reading.calls.values()) spent = addSpent(spent, { tokens: messageTokens(call.usage), calls: 1, ...(call.model ? { model: call.model } : {}) });
      if (reading.call && this.window) emit({ type: 'context', used: reading.call.used, window: this.window });
    }
    return { ok: !notice?.error && !signal.aborted, notice, spent };
  }

  /** Sends the person's message into the running turn; false when no turn runs, so the message waits for the next. */
  steer(content: Block[]): boolean {
    if (!this.listener) return false;
    this.write(content);
    return true;
  }

  /** Asks Claude Code to end the running turn, as the Agent SDK's `interrupt()` does; its answer is a `control_response`. */
  private interrupt(): void {
    const request = { type: 'control_request', request_id: `oms-stop-${++this.interrupts}`, request: { subtype: 'interrupt' } };
    this.child.stdin!.write(`${JSON.stringify(request)}\n`);
  }

  private write(content: Block[]): void {
    this.written++;
    this.child.stdin!.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
  }

  close(): void {
    this.child.kill();
  }
}

/** A new session id for a project's first message to Claude Code. */
export const newClaudeSession = () => randomUUID();

/**
 * What Claude Code says when `--resume` names a session it does not have (its transcript deleted, or kept under
 * another account or machine): `No conversation found with session ID: <id>` on stderr, and it exits before the turn.
 * Matched in the turn's notice, which carries that last line, or a result's words, whichever way it says it.
 */
export const CLAUDE_LOST = /No conversation found with session ID/i;

/**
 * Claude Code for one project (OutsideSession): its `claude -p` process, started on the project's first message and
 * started again, resumed, for the next message once it ended (its own exit, or a Stop it did not answer) or once what it was started with
 * changed: the person's settings, the servers relayed to it, or the skill (the project's AGENTS.md, say). A resume
 * Claude Code cannot make (CLAUDE_LOST) starts a new session in the same turn, given the handoff (external.ts Opening).
 */
export class ClaudeAdapter implements OutsideSession {
  /**
   * No Compress: its `/compact` would come through `--disable-slash-commands`, which keeps the person's own commands
   * out (ADR 0008) and may take the built-in ones with it, to reach the model as words.
   */
  readonly caps = { steer: true, compact: false };
  private session?: ClaudeSession;
  /** What the running process was started with. */
  private startedWith?: string;
  /** The process the opened turn runs on, and whether it resumes a session; its handoff, for a new one. */
  private opened?: { session: ClaudeSession; resumed: boolean; handoff?: string; restart(): Promise<{ session: ClaudeSession; thread: string; handoff?: string }> };

  constructor(
    private readonly plugin: AgentManifest,
    private readonly launch: Launch,
    private readonly dir: string,
  ) {}

  async open(opening: Opening): Promise<string | undefined> {
    if (!(await claudeSignedIn(this.launch))) throw new AgentProblem(`${this.plugin.name} is not signed in. Run \`${this.plugin.signIn}\` in a terminal, then send again.`, 'sign-in');
    // The servers and skill it is given are fixed when it starts, as its settings are: any changing (the project's
    // AGENTS.md, say) starts it again, resumed. Claude Code reads only CLAUDE.md, and with no setting sources not that.
    const skill = await opening.skill(true);
    const relayed = relayedServers(opening.relayed);
    const startedWith = JSON.stringify({ settings: opening.settings, relayed, skill });
    if (this.session && this.startedWith !== startedWith) {
      this.session.close();
      this.session = undefined;
    }
    const start = async (id: string, resume: boolean) => {
      // Read by Claude Code as it starts, so written for each start: a change restarts it (startedWith).
      const skillFile = await writeClaudeSkill(this.dir, skill);
      // Its commands write none of what the Studio keeps but scratch, as the built-in agent's shell.
      const keep = await protectedBesideScratch(this.dir);
      const session = new ClaudeSession(this.launch, this.dir, claudeArgs(skillFile, opening.studioUrl, { id, resume }, opening.settings, relayed, keep));
      this.session = session;
      this.startedWith = startedWith;
      void session.ended.then(() => {
        if (this.session === session) this.session = undefined;
      });
      return session;
    };
    let thread = opening.thread;
    let resumed = true;
    if (!this.session) {
      resumed = !!thread;
      thread ??= newClaudeSession();
      await start(thread, resumed);
    }
    const restart = async () => {
      const id = newClaudeSession();
      return { session: await start(id, false), thread: id, handoff: await opening.handoff?.() };
    };
    this.opened = { session: this.session!, resumed, ...(resumed ? {} : { handoff: await opening.handoff?.() }), restart };
    return thread;
  }

  /**
   * Its leave is asked through the Studio's permission tool (ADR 0038), not through `ask`. A resumed session Claude
   * Code no longer has is started anew, the handoff with the message, and the turn says which session it went on in.
   */
  async turn(content: Block[], emit: (event: AgentEvent) => void, signal: AbortSignal): Promise<TurnOutcome> {
    const opened = this.opened!;
    const outcome = await opened.session.turn(withHandoff(content, opened.handoff), emit, signal);
    if (!opened.resumed || signal.aborted || !CLAUDE_LOST.test(outcome.notice?.text ?? '')) return outcome;
    const next = await opened.restart();
    if (next.handoff) emit(recovered(this.plugin.name));
    this.opened = { ...opened, session: next.session, resumed: false };
    return { ...(await next.session.turn(withHandoff(content, next.handoff), emit, signal)), thread: next.thread };
  }

  steer(content: Block[]): boolean {
    return this.session?.steer(content) ?? false;
  }

  close(): void {
    this.session?.close();
  }
}

/**
 * Where a turn's translation is: whether text has been said, each tool call's Studio name by its id, how many plans
 * the turn has shown, the latest model call's context (its input with the cache, and its model), and the usage of
 * each model call since the turn's last result, by its message id, with the one streaming now.
 */
export interface ClaudeReading {
  said: boolean;
  tools: Map<string, string>;
  plans: number;
  call?: { used: number; model?: string };
  calls: Map<string, { usage: Record<string, number>; model?: string }>;
  streaming?: string;
}

/**
 * Adds what an event says of one model call's usage. Each count only grows during a call, and Claude Code repeats the
 * usage on each content block's `assistant` message and in the stream's message_start and message_delta, so the
 * call's account keeps the largest of each.
 */
function noteCall(reading: ClaudeReading, id: string, usage: Record<string, unknown>, model?: unknown): void {
  const known = reading.calls.get(id) ?? { usage: {} };
  for (const [key, n] of Object.entries(usage)) if (typeof n === 'number' && Number.isFinite(n)) known.usage[key] = Math.max(known.usage[key] ?? 0, n);
  reading.calls.set(id, { ...known, ...(typeof model === 'string' ? { model } : {}) });
}

/** Claude Code's to-do list, as `TodoWrite` is given it whole each time, as the panel's plan. */
function todoPlan(input: Record<string, unknown>, revision: number): AgentEvent {
  const todos = (Array.isArray(input.todos) ? input.todos : []) as { content?: unknown; status?: unknown }[];
  return { type: 'plan', plan: { steps: todos.map((todo) => ({ text: String(todo.content ?? ''), status: planStatus(todo.status) })), revision } };
}

/**
 * How full the context is after the turn's latest model call: what that call took in, cache included, from its
 * `assistant` message's usage (the result's own usage is the sum over the turn's calls), and the window of its model
 * from the result's `modelUsage`, where Claude Code says it.
 */
function contextAt(result: Event, call: ClaudeReading['call']): AgentEvent[] {
  if (!call) return [];
  const models = (result.modelUsage ?? {}) as Record<string, { contextWindow?: unknown }>;
  const named = call.model ? models[call.model] : undefined;
  const only = Object.values(models).length === 1 ? Object.values(models)[0] : undefined;
  const window = (named ?? only)?.contextWindow;
  return [{ type: 'context', used: call.used, ...(typeof window === 'number' && window > 0 ? { window } : {}) }];
}

const count = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

/** A Claude Code tool call as the panel names it, so it folds and reads as the built-in agent's. */
function asStudioTool(name: string, input: Record<string, unknown>): { name: string; summary: string } {
  if (name.startsWith(STUDIO_PREFIX)) {
    const tool = name.slice(STUDIO_PREFIX.length);
    return { name: tool, summary: summary(tool, input) };
  }
  const path = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : '';
  switch (name) {
    case 'Read':
      return { name: 'read_file', summary: `Reading ${path || 'a file'}` };
    case 'Edit':
      return { name: 'edit_file', summary: `Editing ${path || 'a file'}` };
    case 'Write':
      return { name: 'write_file', summary: `Writing ${path || 'a file'}` };
    case 'Glob':
    case 'Grep':
      return { name: 'list_files', summary: `Searching for ${String(input.pattern ?? '')}`.trim() };
    case 'Bash':
      return { name: 'run_command', summary: `Running ${String(input.command ?? 'a command').split('\n')[0]!.slice(0, 120)}` };
    default:
      // A tool of one of the person's MCP servers reads as the built-in agent's: its server, then its name.
      return { name, summary: name.startsWith('mcp__') ? name.slice(5).replace('__', ': ') : name };
  }
}

/** What one of Claude Code's stream-json events means to the panel. */
export function translateClaude(event: Event, reading: ClaudeReading): AgentEvent[] {
  if (event.type === 'stream_event') {
    const inner = event.event as
      | { type?: string; delta?: { type?: string; text?: string }; content_block?: { type?: string }; message?: { id?: unknown; model?: unknown; usage?: Record<string, unknown> }; usage?: Record<string, unknown> }
      | undefined;
    if (inner?.type === 'message_start' && typeof inner.message?.id === 'string') {
      reading.streaming = inner.message.id;
      noteCall(reading, inner.message.id, inner.message.usage ?? {}, inner.message.model);
    }
    if (inner?.type === 'message_delta' && reading.streaming && inner.usage) noteCall(reading, reading.streaming, inner.usage);
    if (inner?.type === 'content_block_start' && inner.content_block?.type === 'text' && reading.said) return [{ type: 'text', text: '\n\n' }];
    if (inner?.type === 'content_block_delta' && inner.delta?.type === 'text_delta' && inner.delta.text) {
      reading.said = true;
      return [{ type: 'text', text: inner.delta.text }];
    }
    return [];
  }
  if (event.type === 'system' && event.subtype === 'compact_boundary') return [COMPACTED];
  if (event.type === 'result') {
    // The result accounts for every call before it.
    reading.calls.clear();
    return contextAt(event, reading.call);
  }
  const message = event.message as { id?: unknown; content?: unknown; model?: unknown; usage?: Record<string, unknown> } | undefined;
  const blocks = (message?.content ?? []) as { type: string; [key: string]: unknown }[];
  if (event.type === 'assistant' && Array.isArray(blocks)) {
    const usage = message?.usage;
    if (usage) {
      if (typeof message.id === 'string') noteCall(reading, message.id, usage, message.model);
      const used = count(usage.input_tokens) + count(usage.cache_read_input_tokens) + count(usage.cache_creation_input_tokens);
      reading.call = { used, ...(typeof message.model === 'string' ? { model: message.model } : {}) };
    }
    return blocks.flatMap((block): AgentEvent[] => {
      if (block.type !== 'tool_use') return [];
      const id = String(block.id);
      const input = (block.input ?? {}) as Record<string, unknown>;
      // Its to-do list is the turn's plan, not a tool line; its result goes back to Claude Code unseen.
      if (block.name === 'TodoWrite') return [todoPlan(input, ++reading.plans)];
      const tool = asStudioTool(String(block.name), input);
      reading.tools.set(id, tool.name);
      const ask = question(tool.name, input);
      return [{ type: 'tool', id, name: tool.name, summary: tool.summary, at: moment(tool.name, input), ...(ask ? { ask } : {}) }];
    });
  }
  if (event.type === 'user' && Array.isArray(blocks)) {
    return blocks.flatMap((block): AgentEvent[] => {
      if (block.type !== 'tool_result' || !reading.tools.has(String(block.tool_use_id))) return [];
      const content = block.content;
      const parts = (typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : []) as {
        type: string;
        text?: string;
        source?: { type?: string; media_type?: string; data?: string };
      }[];
      const text = parts.flatMap((p) => (p.type === 'text' && p.text ? [p.text] : [])).join('\n');
      const picture = parts.find((p) => p.type === 'image' && p.source?.type === 'base64');
      return [
        {
          type: 'tool-result',
          id: String(block.tool_use_id),
          ok: block.is_error !== true,
          text: text.slice(0, 2000),
          ...(picture ? { image: `data:${picture.source!.media_type};base64,${picture.source!.data}` } : {}),
        },
      ];
    });
  }
  return [];
}

/** How a turn ended, from its `result`: nothing to say when it went well, else Claude Code's own words. */
export function resultNotice(event: Event): Notice | undefined {
  if (event.is_error !== true) return undefined;
  const errors = Array.isArray(event.errors) ? event.errors.filter((e): e is string => typeof e === 'string') : [];
  const said = typeof event.result === 'string' && event.result ? event.result : errors.join(' ');
  if (event.subtype === 'error_max_budget_usd') {
    return { text: `The turn stopped at its cap${said ? `: ${said}` : ''}. Raise or remove the cap per turn in Settings, under Assistants, then Claude Code, to go on.`, error: true, need: 'cap' };
  }
  if (/not logged in/i.test(said)) return { text: 'Claude Code is not signed in. Sign in with `claude auth login`, then send again.', error: true, need: 'sign-in' };
  return { text: said || 'Claude Code could not finish the turn.', error: true };
}

/** What Claude Code's permission prompt tool is given: the tool it would run and that tool's input. */
export interface ClaudeAsked {
  tool_name?: unknown;
  input?: unknown;
}

/** What the permission prompt tool answers Claude Code, as the text of its result. */
export type ClaudeVerdict = { behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string };

export const CLAUDE_DENIED = 'The person did not allow this. Do not try it again unless they ask for it.';

/** Tools that change one file, and where each names it. */
const CLAUDE_EDITS: Record<string, string> = { Edit: 'file_path', Write: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };

/**
 * What the Studio answers when Claude Code asks leave for a tool call (ADR 0038): at once, or by asking the person on a
 * card and answering by what they choose. An edit is let through in the project's writable files and refused without a
 * card in a protected part of it; one outside the project is asked. A command reaches the Studio only when it would
 * run outside Claude Code's sandbox (or on Windows, which has none). Each card offers its scope for the session, which
 * the Studio's asker keeps (ADR 0062). The Studio's own tools and the relayed ones are let through: the Studio asks
 * about a relayed call itself as it runs (ADR 0032).
 */
export function claudeApproval(
  asked: ClaudeAsked,
  place: (path: string) => Place,
  relayed: string[] = [],
): { answer: ClaudeVerdict } | { ask: Omit<Approval, 'id'>; answer(choice: ApprovalAnswer): ClaudeVerdict } {
  const name = typeof asked.tool_name === 'string' ? asked.tool_name : '';
  const input = (asked.input && typeof asked.input === 'object' ? asked.input : {}) as Record<string, unknown>;
  const allow: ClaudeVerdict = { behavior: 'allow', updatedInput: input };
  const deny = (message = CLAUDE_DENIED): ClaudeVerdict => ({ behavior: 'deny', message });
  const once = (choice: ApprovalAnswer) => (choice === 'deny' ? deny() : allow);
  if (name.startsWith(STUDIO_PREFIX) || relayed.some((id) => name.startsWith(`mcp__${id}__`))) return { answer: allow };
  const field = CLAUDE_EDITS[name];
  if (field) {
    const path = typeof input[field] === 'string' ? (input[field] as string) : '';
    const where = path ? place(path) : 'outside';
    if (where === 'project') return { answer: allow };
    if (where === 'protected') return { answer: deny(`${path} is kept by the Studio (.oms/ but .oms/scratch/, .git/, node_modules/ or a motion from motionhub) or reached through a symbolic link, and may not be changed.`) };
    return { ask: { title: 'Claude Code asks to change a file outside the project', detail: path || JSON.stringify(input).slice(0, 600), ...forSession(OUTSIDE_EDITS, OUTSIDE_EDITS_LABEL) }, answer: once };
  }
  if (name === 'Bash') {
    if (clonesRepository(input.command)) return { answer: deny(REPOSITORY_GUIDANCE) };
    const command = typeof input.command === 'string' ? input.command : '';
    const description = typeof input.description === 'string' && input.description ? `\n# ${input.description}` : '';
    return {
      ask: {
        title: input.dangerouslyDisableSandbox === true ? 'Claude Code asks to run a command outside its sandbox' : 'Claude Code asks to run a command',
        detail: `${command || 'a command'}${description}`,
        reason: 'Outside the sandbox it could change any of your files and reach the web and programs on this computer, such as Blender, which runs any Python sent to it.',
        ...forSession(COMMANDS, COMMANDS_LABEL),
      },
      answer: once,
    };
  }
  return { ask: { title: `Claude Code asks to use ${name || 'a tool'}`, detail: JSON.stringify(input, null, 1).slice(0, 600), ...forSession(toolScope(name || 'a tool'), TOOL_LABEL) }, answer: once };
}
