// The coding agents a person may already have (ADR 0008, ADR 0030): each an agent plugin saying where its vendor's
// installer puts it, which version the Studio was tested with and which protocol it speaks. The Studio looks only in
// those places, never in a project or along PATH, and never reads the person's sign-in itself: Codex says whether it
// is signed in through its app-server (codex.ts), Claude Code through `claude auth status`, and an ACP agent by
// answering, or by failing, a turn (acp.ts). Every agent, the built-in one too, runs behind AgentSession, one adapter
// each in its own module (builtin.ts, claude.ts, codex.ts, acp.ts).

import { execFile } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { AgentManifest } from '../../../../../plugins/sdk/plugin';
import type { AgentChoice, AgentEvent, Approval, ApprovalAnswer, HarnessState, Notice, NoticeNeed, PlanStep } from '../../shared/api';
import type { Spent } from '../usage';
import { dshHome } from './dsh';

/** Why an agent cannot take a message, with what the person needs to do about it. */
export class AgentProblem extends Error {
  constructor(
    message: string,
    readonly need: NoticeNeed,
  ) {
    super(message);
  }
}

/** How an agent is started: its program, and what goes before the protocol's own arguments (a Node script's path). */
export interface Launch {
  command: string;
  prefix: string[];
}

/** What the Studio branches on about an agent's session. A field is added only when a caller needs it. */
export interface AgentCaps {
  /** It takes the person's message while a turn runs. */
  steer: boolean;
  /** It compacts its conversation when the person asks (`AgentSession.compact`). */
  compact: boolean;
}

/** How an agent's turn ended, and what it took. */
export interface TurnOutcome {
  ok: boolean;
  notice?: Notice;
  spent: Spent;
  /** The native session the turn went on in, when it had to open a new one mid-turn (Claude Code's lost resume). */
  thread?: string;
  /** Why the agent's compaction at the turn's start failed, when the turn ended with a notice of its own to say. */
  compaction?: string;
  /** The agent compacted part of this turn into its summary, so the turn can no longer be taken out of what it remembers. */
  folded?: boolean;
}

/**
 * The divider shown where an agent compacted its own conversation: the Studio's words, in English here and translated
 * by the panel (`translations.ts`).
 */
export const COMPACTED: Extract<AgentEvent, { type: 'marker' }> = { type: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' };

/**
 * The divider shown where an agent lost its native session and started a new one with the handoff (film.ts): the
 * Studio's words with the agent's name, translated by the panel through `shared/i18n.ts`'s templates.
 */
export const recovered = (name: string): AgentEvent => ({
  type: 'marker',
  marker: 'recovered',
  text: `${name} started a new session; it was given the film, the latest request and the plan.`,
});

/** The person's message with the handoff before it, as a text of its own: what a new native session reads first. */
export const withHandoff = (content: Anthropic.Beta.BetaContentBlockParam[], handoff: string | undefined): Anthropic.Beta.BetaContentBlockParam[] =>
  handoff ? [{ type: 'text', text: handoff }, ...content] : content;

/**
 * A step's status as an agent's own plan names it, as the panel's: Claude Code's and ACP's `in_progress`, Codex's
 * `inProgress`, `completed` in all three; anything else is still to do.
 */
export function planStatus(status: unknown): PlanStep['status'] {
  if (status === 'in_progress' || status === 'inProgress') return 'active';
  return status === 'completed' ? 'done' : 'pending';
}

/**
 * One agent as the Studio drives it, for one project: its turns, run one at a time into the panel's events, the
 * person's message taken mid-turn where `caps.steer` says it can be, and the agent ended. The workspace finishes every
 * turn the same way (`finishTurn`), whichever agent ran it.
 */
export interface AgentSession {
  readonly caps: AgentCaps;
  /**
   * Runs one turn: the person's message in, the agent's work out through `emit`, cards put to the person through
   * `ask`. Stopping is `signal`. Never throws: a failure ends the turn with a notice.
   */
  turn(
    content: Anthropic.Beta.BetaContentBlockParam[],
    emit: (event: AgentEvent) => void,
    signal: AbortSignal,
    ask: (asked: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>,
  ): Promise<TurnOutcome>;
  /**
   * Compacts the agent's conversation now, as a turn of its own with no message, where `caps.compact` says it can (an
   * agent that never can has none): what it did out through `emit`, a `compacted` marker among it. Never throws: a
   * failure ends it with a notice, and leaves the conversation as it was.
   */
  compact?(emit: (event: AgentEvent) => void, signal: AbortSignal): Promise<TurnOutcome>;
  /** True on acceptance, false only if safe to queue. Throw if delivery is uncertain: never send twice. */
  steer(content: Anthropic.Beta.BetaContentBlockParam[]): boolean | Promise<boolean>;
  close(): void;
}

/** What the person's own agent's session is opened with before a turn. */
export interface Opening {
  /** The project's native session as `.oms/agent.json` keeps it; none for a new conversation. */
  thread?: string;
  /** The film's skill, with the project's AGENTS.md after it for an agent that reads none itself (ADR 0026). */
  skill(withProject: boolean): Promise<string>;
  /** The Studio's MCP server for the session (studio-mcp.ts). */
  studioUrl: string;
  /** The tools of the person's MCP servers turned on, relayed through the Studio's server (ADR 0032). */
  relayed: { server: string; tool: string }[];
  /** The person's model and effort for the agent. */
  settings: AgentChoice;
  /** The panel, for what opening has to tell the person. */
  emit(event: AgentEvent): void;
  /** A picture the agent's own image generation made (Codex's), by the path it saved it at, which save_media may then keep. */
  generated?(path: string): void;
  /**
   * The handoff (film.ts) for a new native session, when the panel holds earlier turns: given with the next message
   * whenever the agent opens a new session rather than going on with `thread`. When `thread` was given and could not
   * be gone on with, the session was lost and the adapter says so with a `recovered` marker; with no `thread` (after a
   * switch of agent) it says nothing, the switch having its own marker.
   */
  handoff?: () => Promise<string>;
}

/**
 * The person's own coding agent (ADR 0008): a session the agent keeps itself, opened or resumed before each turn with
 * the Studio's settings. Opening says which native session it is in, for `.oms/agent.json`.
 */
export interface OutsideSession extends AgentSession {
  open(opening: Opening): Promise<string | undefined>;
}

/** The person's MCP servers a turn relays, each once. */
export const relayedServers = (relayed: Opening['relayed']): string[] => [...new Set(relayed.map((t) => t.server))];

/** An environment variable by its name, as Windows reads them: in any case. */
function variable(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const key = Object.keys(env).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? env[key] || undefined : undefined;
}

/** A path a place names, with `~/` and `%NAME%` filled in; null when it names a variable that is not set. */
export function expandPlace(path: string, home: string, env: NodeJS.ProcessEnv): string | null {
  let missing = false;
  const filled = path.replace(/^~\//, `${home}/`).replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (_all, name: string) => {
    const value = variable(env, name);
    if (!value) missing = true;
    return value ?? '';
  });
  return missing ? null : join(filled);
}

/** Where an agent's plugin says to look for it on this platform, in order. */
export function launchesOf(plugin: AgentManifest, platform: NodeJS.Platform = process.platform, home = homedir(), env = process.env): Launch[] {
  const places = platform === 'win32' || platform === 'darwin' || platform === 'linux' ? plugin.places[platform] : [];
  return places.flatMap((place): Launch[] => {
    if (typeof place === 'string') {
      const command = expandPlace(place, home, env);
      return command ? [{ command, prefix: [] }] : [];
    }
    const node = expandPlace(place.node, home, env);
    const script = expandPlace(place.script, home, env);
    return node && script ? [{ command: node, prefix: [script] }] : [];
  });
}

/** The parts of a version (`codex-cli 0.167.0` → [0, 167, 0]), or null when there is none. */
export function versionOf(text: string): number[] | null {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? match.slice(1).map(Number) : null;
}

/** Whether `version` is at least `min`. */
export function atLeast(version: number[], min: string): boolean {
  const floor = versionOf(min)!;
  for (let i = 0; i < 3; i++) if (version[i] !== floor[i]) return version[i]! > floor[i]!;
  return true;
}

/** What a CLI prints; `anyExit` keeps what it printed when it exits non-zero, as `claude auth status` does signed out. */
const run = (file: string, args: string[], env: NodeJS.ProcessEnv = process.env, anyExit = false, timeout = 15000) =>
  new Promise<string>((done, fail) =>
    execFile(file, args, { timeout, windowsHide: true, env }, (error, stdout) =>
      error && !(anyExit && stdout.trim()) ? fail(error) : done(stdout),
    ),
  );

/** Read only plan usage, on demand. Do not relay CLI output or credentials to the renderer. */
export async function grokUsage(launch: Launch): Promise<import('../../shared/rate-limit').GrokUsage> {
  const output = await run(launch.command, [...launch.prefix, 'usage', '--json'], agentEnv(), false, 45000);
  const usage = JSON.parse(output);
  if (usage?.status !== 'ok' || !Number.isFinite(usage.usedPercent) || typeof usage.period !== 'string')
    throw new Error('Usage unavailable.');
  return { usedPercent: usage.usedPercent, period: usage.period,
    ...(typeof usage.resetsAt === 'string' && Number.isFinite(Date.parse(usage.resetsAt)) ? { resetsAt: usage.resetsAt } : {}) };
}

/** Studio tools are on loopback. Keep the person's proxy for remote APIs, bypassing it for the local MCP server. */
export function agentEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const bypass = [env.NO_PROXY, env.no_proxy, '127.0.0.1', 'localhost', '::1'].filter(Boolean).join(',');
  return { ...env, NO_PROXY: bypass, no_proxy: bypass };
}

/**
 * The environment a `claude` child runs with: the person's own, without what a Claude Code session the Studio was
 * started from would pass on (CLAUDECODE and CLAUDE_CODE_*, its session and tokens), which `claude` refuses to run under.
 */
export function claudeEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return agentEnv(Object.fromEntries(Object.entries(env).filter(([key]) => !/^CLAUDE(CODE$|_)/i.test(key))));
}

/** The environment an agent's child runs with. */
export function envOf(plugin: AgentManifest): NodeJS.ProcessEnv {
  if (plugin.protocol === 'claude-stream') return claudeEnv();
  if (plugin.id !== 'dsh') return agentEnv();
  // Run Desktop's own packaged CLI. A Studio opened from Harness must not inherit the parent session or profile.
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(DSH_|ELECTRON_|NODE_OPTIONS$|NODE_PATH$)/i.test(key)));
  return agentEnv({ ...clean, ELECTRON_RUN_AS_NODE: '1', DSH_HOME: dshHome() });
}

export type Found = { state: Extract<HarnessState, 'missing' | 'old'>; version?: string } | ({ state: 'found'; version: string } & Launch);

/** An agent on this machine: not installed, too old, or found with how to start it. */
export async function findAgent(plugin: AgentManifest): Promise<Found> {
  for (const launch of launchesOf(plugin)) {
    try {
      const files = [launch.command, ...launch.prefix];
      if (!files.every(isAbsolute)) continue;
      await Promise.all(files.map((file) => access(file)));
    } catch {
      continue;
    }
    const version = versionOf(await run(launch.command, [...launch.prefix, '--version'], envOf(plugin)));
    if (!version) throw new Error(`${plugin.name} at ${launch.command} did not say its version.`);
    return atLeast(version, plugin.minVersion) ? { state: 'found', ...launch, version: version.join('.') } : { state: 'old', version: version.join('.') };
  }
  return { state: 'missing' };
}

/** Whether Claude Code is signed in, as `claude auth status` says. */
export async function claudeSignedIn(launch: Launch): Promise<boolean> {
  const status = JSON.parse(await run(launch.command, [...launch.prefix, 'auth', 'status', '--json'], claudeEnv(), true)) as { loggedIn?: boolean };
  return status.loggedIn === true;
}

/** Whether `dir` is `folder` or inside it, as the file system compares names (in any case on Windows and macOS). */
function within(dir: string, folder: string): boolean {
  const fold = (p: string) => (process.platform === 'linux' ? resolve(p) : resolve(p).toLowerCase());
  const inside = relative(fold(folder), fold(dir));
  return !inside.startsWith('..') && !isAbsolute(inside);
}

/**
 * The folder the agent's own settings trust that holds `dir`, if one does: where it writes without asking (ADR 0030).
 * A trust file is Gemini's `trustedFolders.json` (folders mapped to TRUST_FOLDER, TRUST_PARENT or DO_NOT_TRUST) or a
 * settings file's `trustedWorkspaces`. Only these are read, never a sign-in; one that is missing or unreadable trusts
 * nothing.
 */
export async function trustedFolder(plugin: AgentManifest, dir: string, home = homedir(), env = process.env): Promise<string | null> {
  for (const place of plugin.trust ?? []) {
    const file = expandPlace(place, home, env);
    if (!file) continue;
    let json: unknown;
    try {
      json = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      continue;
    }
    if (!json || typeof json !== 'object') continue;
    const workspaces = (json as { trustedWorkspaces?: unknown }).trustedWorkspaces;
    const folders: string[] = Array.isArray(workspaces)
      ? workspaces.filter((w): w is string => typeof w === 'string')
      : Object.entries(json as Record<string, unknown>).flatMap(([folder, how]) =>
          how === 'TRUST_FOLDER' ? [folder] : how === 'TRUST_PARENT' ? [resolve(folder, '..')] : [],
        );
    const found = folders.find((folder) => isAbsolute(folder) && within(dir, folder));
    if (found) return found;
  }
  return null;
}
