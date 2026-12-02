// The coding agents a person may already have (ADR 0008, ADR 0030): each an agent plugin saying where its vendor's
// installer puts it, which version the Studio was tested with and which protocol it speaks. The Studio looks only in
// those places, never in a project or along PATH, and never reads the person's sign-in itself: Codex says whether it
// is signed in through its app-server (codex.ts), Claude Code through `claude auth status`, and an ACP agent by
// answering, or by failing, a turn (acp.ts).

import { execFile } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { AgentManifest } from '../../../../../plugins/sdk/plugin';
import type { HarnessState, NoticeNeed } from '../../shared/api';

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
const run = (file: string, args: string[], env: NodeJS.ProcessEnv = process.env, anyExit = false) =>
  new Promise<string>((done, fail) =>
    execFile(file, args, { timeout: 15000, windowsHide: true, env }, (error, stdout) =>
      error && !(anyExit && stdout.trim()) ? fail(error) : done(stdout),
    ),
  );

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
export const envOf = (plugin: AgentManifest): NodeJS.ProcessEnv => (plugin.protocol === 'claude-stream' ? claudeEnv() : agentEnv());

export type Found = { state: Extract<HarnessState, 'missing' | 'old'>; version?: string } | ({ state: 'found'; version: string } & Launch);

/** An agent on this machine: not installed, too old, or found with how to start it. */
export async function findAgent(plugin: AgentManifest): Promise<Found> {
  for (const launch of launchesOf(plugin)) {
    try {
      await Promise.all([launch.command, ...launch.prefix].map((file) => access(file)));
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
