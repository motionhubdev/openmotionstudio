// Local MCP servers (ADR 0033): a program the Studio starts for the person through a runtime they installed, Node's
// npx or uv's uvx, found where its vendor's installers put it and never along PATH or in a project, as a coding agent
// is (agent/external.ts). The child gets a declared environment, not the Studio's, and its stderr is kept short, with
// its secrets masked, for main.log.

import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { access, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import type { McpRuntime } from '../shared/api';
import { type Launch, expandPlace, versionOf } from './agent/external';

/** Where a runtime may be: a program, or npm's npx script and the node beside it. `*` is a folder per version, newest first. */
type Place = string | { node: string; script: string };

const NPX = 'node_modules/npm/bin/npx-cli.js';
const NVM = '~/.nvm/versions/node/*';

/**
 * Where each runtime's installers put it, in order. npx is npm's script run by its own node, so starting it takes no
 * shell (Windows' npx is a .cmd) and no `node` on PATH (a Unix npx starts with `#!/usr/bin/env node`).
 */
const PLACES: Record<McpRuntime, Record<'win32' | 'darwin' | 'linux', Place[]>> = {
  npx: {
    // nodejs.org's installer, and nvm-windows' link to the version in use.
    win32: [
      { node: '%ProgramFiles%/nodejs/node.exe', script: `%ProgramFiles%/nodejs/${NPX}` },
      { node: '%NVM_SYMLINK%/node.exe', script: `%NVM_SYMLINK%/${NPX}` },
    ],
    // Homebrew on Apple silicon, nodejs.org's installer (and Homebrew on Intel), then nvm.
    darwin: [
      { node: '/opt/homebrew/bin/node', script: `/opt/homebrew/lib/${NPX}` },
      { node: '/usr/local/bin/node', script: `/usr/local/lib/${NPX}` },
      { node: `${NVM}/bin/node`, script: `${NVM}/lib/${NPX}` },
    ],
    // NodeSource, Debian's own npm, a tarball in /usr/local, then nvm.
    linux: [
      { node: '/usr/bin/node', script: `/usr/lib/${NPX}` },
      { node: '/usr/bin/node', script: '/usr/share/nodejs/npm/bin/npx-cli.js' },
      { node: '/usr/local/bin/node', script: `/usr/local/lib/${NPX}` },
      { node: `${NVM}/bin/node`, script: `${NVM}/lib/${NPX}` },
    ],
  },
  uvx: {
    // uv's own installer, winget, then the older installer's Cargo folder.
    win32: ['~/.local/bin/uvx.exe', '%LOCALAPPDATA%/Microsoft/WinGet/Links/uvx.exe', '~/.cargo/bin/uvx.exe'],
    darwin: ['~/.local/bin/uvx', '/opt/homebrew/bin/uvx', '/usr/local/bin/uvx', '~/.cargo/bin/uvx'],
    linux: ['~/.local/bin/uvx', '/usr/local/bin/uvx', '/usr/bin/uvx', '/home/linuxbrew/.linuxbrew/bin/uvx', '~/.cargo/bin/uvx'],
  },
};

/** Where the person gets each runtime. */
export const RUNTIME_PAGES: Record<McpRuntime, string> = { npx: 'https://nodejs.org/en/download', uvx: 'https://docs.astral.sh/uv/getting-started/installation/' };

/** The paths a place names, `*` filled with each version folder there, newest first. */
async function expanded(path: string, home: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const filled = expandPlace(path, home, env);
  if (!filled) return [];
  const star = filled.split(/[\\/]/).indexOf('*');
  if (star < 0) return [filled];
  const parts = filled.split(/[\\/]/);
  const parent = parts.slice(0, star).join('/') || '/';
  let versions: string[];
  try {
    versions = (await readdir(parent)).filter((name) => versionOf(name));
  } catch {
    return [];
  }
  const newest = (a: string, b: string) => {
    const [x, y] = [versionOf(a)!, versionOf(b)!];
    return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!;
  };
  return versions.sort(newest).map((v) => join(parent, v, ...parts.slice(star + 1)));
}

/** A runtime on this machine, with how to start it, or null when the Studio finds it in none of its vendor's places. */
export async function findRuntime(runtime: McpRuntime, platform: NodeJS.Platform = process.platform, home = homedir(), env = process.env): Promise<Launch | null> {
  const places = platform === 'win32' || platform === 'darwin' || platform === 'linux' ? PLACES[runtime][platform] : [];
  const exists = (file: string) => access(file).then(() => true, () => false);
  for (const place of places) {
    if (typeof place === 'string') {
      for (const command of await expanded(place, home, env)) if (await exists(command)) return { command, prefix: [] };
      continue;
    }
    const [nodes, scripts] = await Promise.all([expanded(place.node, home, env), expanded(place.script, home, env)]);
    for (const [i, node] of nodes.entries()) {
      const script = scripts[i];
      if (script && (await exists(node)) && (await exists(script))) return { command: node, prefix: [script] };
    }
  }
  return null;
}

/** The person's own variables a runtime reads to fetch a package: proxies, certificates, npm's and uv's settings. */
const PASSED = /^(https?_proxy|all_proxy|no_proxy|ssl_cert_file|node_extra_ca_certs|npm_config_\w+|uv_\w+|pip_index_url|pip_extra_index_url)$/i;

/**
 * What a local server's child is started with beside the client package's few platform variables: the runtime's own
 * folder first on PATH (a package's script may start `node` or `python` by name), the person's proxy and package-index
 * settings, and the variables declared for the server, which win.
 */
export function childEnv(launch: Launch, declared: Record<string, string>, env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const passed = Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => PASSED.test(e[0]) && typeof e[1] === 'string'));
  const path = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
  return { ...passed, PATH: [dirname(launch.command), path].filter(Boolean).join(delimiter), ...declared };
}

/** A runtime's arguments for a server: npx is told yes, since its question would be read as the server's answer. */
export const runtimeArgs = (runtime: McpRuntime, args: string[]): string[] => (runtime === 'npx' ? ['--yes', ...args] : args);

/** The most of a server's stderr kept. */
const STDERR = 4096;

/** A local server's transport, and the end of what it wrote to stderr, with each of its secrets masked. */
export function stdioTransport(launch: Launch, runtime: McpRuntime, args: string[], declared: Record<string, string>, secrets: string[]): { transport: StdioClientTransport; stderr: () => string } {
  const transport = new StdioClientTransport({
    command: launch.command,
    args: [...launch.prefix, ...runtimeArgs(runtime, args)],
    env: childEnv(launch, declared),
    cwd: homedir(),
    stderr: 'pipe',
  });
  let tail = '';
  transport.stderr?.on('data', (chunk: Buffer) => {
    tail = (tail + chunk.toString('utf8')).slice(-STDERR);
  });
  return { transport, stderr: () => secrets.filter((v) => v.length >= 4).reduce((text, secret) => text.split(secret).join('••••'), tail).trim() };
}
