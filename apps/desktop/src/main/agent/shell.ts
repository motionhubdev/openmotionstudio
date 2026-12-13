// The built-in agent's shell (ADR 0037): a command runs in the operating system's sandbox, writing only in the
// project (never its .oms/ but .oms/scratch/, .git/ or a motion from motionhub) and a temp folder of its own, with no network and the
// person's secrets out of reach; anything beyond that is asked of the person first, on the approval card outside agents
// use. Where no sandbox can be had (Windows, a Linux without bubblewrap), every command is asked, and said unsandboxed.

import { spawn } from 'node:child_process';
import { access, constants, lstat, mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve, win32 } from 'node:path';
import type { AgentEvent, Approval, ApprovalAnswer } from '../../shared/api';
import { SCRATCH_DIR, STATE_DIR, STATE_ENTRIES } from '../project';

/** The sandbox this machine offers: Seatbelt on macOS, bubblewrap on Linux; none on Windows. */
export type Sandbox = { kind: 'seatbelt' | 'bwrap'; path: string } | null;

/** What a command may need beyond the sandbox, which the person is asked for. */
export type Beyond = 'network' | 'everything';

export interface ShellRequest {
  command: string;
  /** The project's folder. */
  dir: string;
  /** Absolute, inside the project. */
  cwd: string;
  /** Seconds. */
  timeout: number;
  beyond?: Beyond;
}

/** What the Studio gives the shell: the person to ask, what they allowed this session, and History. */
export interface ShellHost {
  sandbox(): Promise<Sandbox>;
  ask(asked: Omit<Approval, 'id'>): Promise<ApprovalAnswer>;
  /** Answers given "for this session", by sessionKey; kept by the Studio for the project's session. */
  approved: Set<string>;
  signal: AbortSignal;
  emit(event: AgentEvent): void;
  /** Runs `run` and records the project files it changed in this turn's History entry; returns notes for the agent. */
  record(run: () => Promise<void>): Promise<string[]>;
  /** Folders and files a command must never read beside the person's own secrets: the Studio's userData. */
  hidden: string[];
  /** Folders put first on PATH: the ffmpeg the Studio ships. */
  path: string[];
}

export const DEFAULT_TIMEOUT = 120;
export const MAX_TIMEOUT = 600;
/** The output the agent reads: its start and its end, the middle cut. */
export const OUTPUT_HEAD = 8_000;
export const OUTPUT_TAIL = 16_000;

/**
 * Programs that run code or commands they are given: shells and wrappers, interpreters, and package or build runners.
 * Allowing one for the session would allow whatever it is handed next, so it is only ever allowed once.
 */
export const RUNS_ANYTHING = new Set(
  [
    'sh bash zsh dash fish ksh csh tcsh pwsh powershell cmd env sudo doas su xargs nohup exec eval command builtin time nice timeout watch ssh osascript open',
    'python python3 node bun deno ruby perl php java blender',
    'npx npm pnpm yarn uv uvx pip pip3 make cargo go',
  ]
    .join(' ')
    .split(' '),
);

/** The person's secrets under their home folder, never readable from a sandboxed command. */
export const SECRETS = [
  '.ssh',
  '.gnupg',
  '.aws',
  '.azure',
  '.kube',
  '.docker',
  '.netrc',
  '.npmrc',
  '.pypirc',
  '.git-credentials',
  '.password-store',
  '.config/gcloud',
  '.config/gh',
  '.claude',
  '.claude.json',
  '.codex',
  'Library/Keychains',
];

/**
 * `.oms/scratch/`, the agents' working files, made where it is missing: the one folder of the Studio's state a command
 * writes. Undefined where it cannot be made (a read-only project) or `.oms` or `scratch` is a symbolic link or not a
 * folder, since a sandbox's bind follows a link and a planted one would open its target to the command.
 */
export async function scratchFolder(dir: string): Promise<string | undefined> {
  const state = join(dir, STATE_DIR);
  const scratch = join(state, SCRATCH_DIR);
  for (const path of [state, scratch]) {
    try {
      await mkdir(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') return undefined;
    }
    const found = await lstat(path);
    if (found.isSymbolicLink() || !found.isDirectory()) return undefined;
  }
  return scratch;
}

/**
 * protectedPaths for a sandbox that denies writes by path and cannot open a folder again under a denied one (Claude
 * Code's): every entry of `.oms/` but scratch, those there now and those the Studio makes (STATE_ENTRIES) whether or
 * not they exist yet, in place of `.oms/` whole. A new name a command makes beside them the Studio never reads.
 */
export async function protectedBesideScratch(dir: string): Promise<string[]> {
  const keep = await protectedPaths(dir);
  if (!(await scratchFolder(dir))) return keep;
  const state = join(dir, STATE_DIR);
  const names = new Set([...STATE_ENTRIES, ...(await readdir(state))]);
  names.delete(SCRATCH_DIR);
  return [...[...names].sort().map((name) => join(state, name)), ...keep.filter((path) => path !== state)];
}

/** The project's parts a command never writes, even inside the sandbox: the Studio's state, git's, and motions. */
export async function protectedPaths(dir: string): Promise<string[]> {
  const out = [join(dir, STATE_DIR), join(dir, '.git')];
  try {
    for (const entry of await readdir(join(dir, 'motions'), { withFileTypes: true })) {
      if (entry.name.startsWith('@')) out.push(join(dir, 'motions', entry.name));
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return out;
}

/** The request a shell call makes, checked: a command, a folder inside the project, a timeout, what it needs beyond. */
export function readRequest(input: Record<string, unknown>, dir: string): ShellRequest {
  const command = input.command;
  if (typeof command !== 'string' || !command.trim()) throw new Error('A command is needed.');
  if (command.length > 8_000) throw new Error('The command is too long; write a script into the project and run that.');
  let cwd = dir;
  if (input.cwd !== undefined && input.cwd !== '') {
    if (typeof input.cwd !== 'string') throw new Error('cwd must be a folder of the project.');
    cwd = resolve(dir, input.cwd);
    const inside = relative(dir, cwd);
    if (inside.startsWith('..') || resolve(dir, inside) !== cwd) throw new Error(`${input.cwd} is outside the project.`);
  }
  let timeout = DEFAULT_TIMEOUT;
  if (input.timeout !== undefined) {
    if (typeof input.timeout !== 'number' || !Number.isFinite(input.timeout) || input.timeout <= 0) throw new Error('timeout must be a number of seconds.');
    timeout = Math.min(input.timeout, MAX_TIMEOUT);
  }
  const beyond = input.beyond;
  if (beyond !== undefined && beyond !== 'network' && beyond !== 'everything') throw new Error('beyond must be network or everything.');
  return { command: command.trim(), dir, cwd, timeout, ...(beyond ? { beyond } : {}) };
}

/**
 * What "for this session" allows a command by: its program as written, for one simple command only. A compound
 * command, a redirection, a substitution, a variable set before it, a program that runs code or commands it is given,
 * or a program the agent can write (a path that resolves into the project, from `cwd`) has none, so it is only ever
 * allowed once.
 */
export function sessionKey(command: string, dir: string, cwd: string): string | undefined {
  if (/[;&|`<>\n\r$(){}\\*?]/.test(command)) return undefined;
  const program = command.trim().split(/\s+/)[0]!;
  if (!program || /["'=]/.test(program)) return undefined;
  if (RUNS_ANYTHING.has(basename(program).toLowerCase().replace(/\.(exe|cmd|bat)$/, ''))) return undefined;
  if (program.includes('/')) {
    const inside = relative(dir, resolve(cwd, program));
    if (!inside || !(inside.startsWith('..') || isAbsolute(inside))) return undefined;
  }
  return program;
}

/** How a command runs, and what is put to the person first, if anything: `key` is what "for this session" allows. */
export type Decision =
  | { run: 'sandboxed'; network: boolean; ask?: Omit<Approval, 'id'>; key?: string }
  | { run: 'unsandboxed'; network: true; ask: Omit<Approval, 'id'> };

/**
 * Whether a command runs in the sandbox as it is, or is asked first, and how. Only the network, still inside the
 * sandbox, can be allowed for the session, by program; a command outside the sandbox is allowed once at a time.
 */
export function decide(request: ShellRequest, sandbox: Sandbox, platform: NodeJS.Platform = process.platform): Decision {
  const once: ApprovalAnswer[] = ['once', 'deny'];
  if (!sandbox) {
    return {
      run: 'unsandboxed',
      network: true,
      ask: {
        title: 'The agent asks to run a command without a sandbox',
        detail: request.command,
        reason:
          platform === 'linux'
            ? 'This computer has no sandbox the Studio can use, so the command could change any of your files and reach the web and programs on this computer, such as Blender, which runs any Python sent to it. Install bubblewrap and the Studio stops asking before each command.'
            : 'This computer has no sandbox the Studio can use, so the command could change any of your files and reach the web and programs on this computer, such as Blender, which runs any Python sent to it.',
        choices: once,
      },
    };
  }
  if (!request.beyond) return { run: 'sandboxed', network: false };
  if (request.beyond === 'everything') {
    return {
      run: 'unsandboxed',
      network: true,
      ask: {
        title: 'The agent asks to run a command outside the sandbox',
        detail: request.command,
        reason: 'It could change any of your files and reach the web and programs on this computer, such as Blender, which runs any Python sent to it.',
        choices: once,
      },
    };
  }
  // The card says what "for this session" would allow: this program, with any arguments.
  const program = sessionKey(request.command, request.dir, request.cwd);
  return {
    run: 'sandboxed',
    network: true,
    ask: {
      title: 'The agent asks to reach the web from a command',
      detail: request.command,
      ...(program
        ? { reason: `It still writes only in the project, but reaches the web and programs on this computer, such as Blender, which runs any Python sent to it. For this session would let ${program} do so each time.` }
        : { reason: 'It still writes only in the project, but reaches the web and programs on this computer, such as Blender, which runs any Python sent to it.', choices: once }),
    },
    ...(program ? { key: `network:${program}` } : {}),
  };
}

/** Whether `decision` must still be put to the person, given what they allowed for the session. */
export function mustAsk(decision: Decision, approved: ReadonlySet<string>): boolean {
  if (!decision.ask) return false;
  return decision.run === 'unsandboxed' || !(decision.key && approved.has(decision.key));
}

const exists = async (path: string, mode = constants.F_OK): Promise<boolean> => access(path, mode).then(() => true, () => false);

let found: Promise<Sandbox> | undefined;

/** The sandbox this machine offers, looked for once: sandbox-exec where macOS has it, a bubblewrap that works on Linux. */
export function findSandbox(): Promise<Sandbox> {
  const platform = process.platform;
  return (found ??= (async (): Promise<Sandbox> => {
    if (platform === 'darwin') return (await exists('/usr/bin/sandbox-exec', constants.X_OK)) ? { kind: 'seatbelt', path: '/usr/bin/sandbox-exec' } : null;
    if (platform !== 'linux') return null;
    // The distribution's bubblewrap, never one along PATH or in a project; and one that can make its namespaces here
    // (Ubuntu's AppArmor can forbid it), tried once.
    for (const path of ['/usr/bin/bwrap', '/bin/bwrap']) {
      if (!(await exists(path, constants.X_OK))) continue;
      const works = await new Promise<boolean>((done) => {
        const child = spawn(path, ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-all', '--die-with-parent', '--', '/bin/true'], { stdio: 'ignore' });
        child.on('error', () => done(false));
        child.on('exit', (code) => done(code === 0));
      });
      return works ? { kind: 'bwrap', path } : null;
    }
    return null;
  })());
}

const PASSED_POSIX = ['HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES', 'TZ', 'DISPLAY', 'WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR'];
const PASSED_WINDOWS = [
  'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'SYSTEMDRIVE', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA',
  'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'COMMONPROGRAMFILES', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS',
];

/**
 * A command's environment: declared, never inherited. The platform's few variables a program needs, PATH with the
 * Studio's ffmpeg first (and Homebrew's folders on macOS, which an app started from the Dock lacks), and the command's
 * own temp folder. No key, token or proxy setting of the person's or the Studio's reaches it.
 */
export function shellEnv(temp: string, first: string[], env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Record<string, string> {
  const windows = platform === 'win32';
  const named = (name: string) => Object.entries(env).find(([k]) => (windows ? k.toUpperCase() === name : k === name))?.[1];
  const out: Record<string, string> = {};
  for (const name of windows ? PASSED_WINDOWS : PASSED_POSIX) {
    const value = named(name);
    if (typeof value === 'string') out[name] = value;
  }
  // Only absolute folders: a relative one (`.`, `bin`) would find a program by its bare name in the project.
  const path = (named('PATH') ?? '').split(windows ? ';' : ':').filter((p) => (windows ? win32.isAbsolute(p) : p.startsWith('/')));
  const extra = platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin'] : [];
  out.PATH = [...new Set([...first, ...path, ...extra])].join(windows ? ';' : ':');
  if (windows) {
    out.TEMP = out.TMP = temp;
  } else {
    out.TMPDIR = temp;
    out.TERM = 'dumb';
  }
  return out;
}

const sbpl = (path: string) => `"${path.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * macOS: the Seatbelt profile for a command, writing only in the project and its temp folder, never in `keep` but in
 * `open` (folders under it written again: scratch), its secrets hidden. A later rule wins.
 */
export function seatbeltProfile(dir: string, temp: string, keep: string[], open: string[], hidden: string[], network: boolean): string {
  return [
    '(version 1)',
    '(allow default)',
    ...(network ? [] : ['(deny network*)']),
    '(deny file-write*)',
    `(allow file-write* (subpath ${sbpl(dir)}) (subpath ${sbpl(temp)}) (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/fd/"))`,
    ...(keep.length ? [`(deny file-write* ${keep.map((p) => `(subpath ${sbpl(p)})`).join(' ')})`] : []),
    ...(open.length ? [`(allow file-write* ${open.map((p) => `(subpath ${sbpl(p)})`).join(' ')})`] : []),
    ...(hidden.length ? [`(deny file-read* file-write* ${hidden.map((p) => `(subpath ${sbpl(p)})`).join(' ')})`] : []),
  ].join('\n');
}

/**
 * Linux: bubblewrap's arguments for a command: the system read-only, the project and its temp folder writable but
 * `keep`, and `open` (folders under it, checked not to be links: scratch) writable again. A later mount wins.
 */
export async function bwrapArgs(dir: string, temp: string, keep: string[], open: string[], hidden: string[], network: boolean, cwd: string): Promise<string[]> {
  const args = ['--die-with-parent', '--new-session', '--unshare-all', ...(network ? ['--share-net'] : []), '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc'];
  // Hidden first, so a project that lives under one of them is still bound over it below.
  for (const path of hidden) {
    const stat = await lstat(path).catch(() => null);
    if (!stat || stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) args.push('--tmpfs', path);
    else args.push('--ro-bind', '/dev/null', path);
  }
  args.push('--bind', temp, temp, '--bind', dir, dir);
  for (const path of keep) if (await lstat(path).then((s) => !s.isSymbolicLink(), () => false)) args.push('--ro-bind', path, path);
  for (const path of open) args.push('--bind', path, path);
  args.push('--chdir', cwd);
  return args;
}

/** The program and its arguments that run `command` as decided. */
export async function launch(
  command: string,
  how: { sandbox: Sandbox; sandboxed: boolean; network: boolean },
  places: { dir: string; temp: string; cwd: string; hidden: string[] },
): Promise<string[]> {
  if (process.platform === 'win32') return [process.env.ComSpec || 'cmd.exe', '/d', '/s', '/c', `"${command}"`];
  const shell = ['/bin/sh', '-c', command];
  if (!how.sandboxed || !how.sandbox) return shell;
  // The sandbox sees real paths (macOS's /var is /private/var).
  const dir = await realpath(places.dir);
  const temp = await realpath(places.temp);
  const keep = await protectedPaths(dir);
  const scratch = await scratchFolder(dir);
  const open = scratch ? [scratch] : [];
  const hidden = [...new Set(await Promise.all([...SECRETS.map((s) => join(homedir(), s)), ...places.hidden].map((p) => realpath(p).catch(() => p))))];
  if (how.sandbox.kind === 'seatbelt') return [how.sandbox.path, '-p', seatbeltProfile(dir, temp, keep, open, hidden, how.network), ...shell];
  return [how.sandbox.path, ...(await bwrapArgs(dir, temp, keep, open, hidden, how.network, await realpath(places.cwd))), '--', ...shell];
}

/** Output kept for the agent: the start, and the latest part, with how much was cut between. */
export class Capped {
  private head = '';
  private tail = '';
  private cut = 0;
  constructor(
    private headMax = OUTPUT_HEAD,
    private tailMax = OUTPUT_TAIL,
  ) {}
  add(text: string): void {
    if (this.head.length < this.headMax) {
      const room = this.headMax - this.head.length;
      this.head += text.slice(0, room);
      text = text.slice(room);
    }
    this.tail += text;
    if (this.tail.length > this.tailMax) {
      this.cut += this.tail.length - this.tailMax;
      this.tail = this.tail.slice(-this.tailMax);
    }
  }
  toString(): string {
    return this.cut ? `${this.head}\n… (${this.cut} characters cut) …\n${this.tail}` : this.head + this.tail;
  }
}

export interface Ran {
  code: number | null;
  output: string;
  timedOut: boolean;
  stopped: boolean;
}

/** Kills a command and everything it started: its process group on macOS and Linux, its tree on Windows. */
function killTree(pid: number): void {
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true }).on('error', () => undefined);
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

/** Runs a program to its end, its timeout or Stop, streaming its output to `onOutput` and keeping it capped. */
export function runProgram(
  argv: string[],
  options: { cwd: string; env: Record<string, string>; timeout: number; signal: AbortSignal; onOutput?(text: string): void },
): Promise<Ran> {
  return new Promise((done, fail) => {
    const output = new Capped();
    let timedOut = false;
    let stopped = false;
    let settled = false;
    const child = spawn(argv[0]!, argv.slice(1), {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
      // cmd's own quoting (`/s /c "…"`, from launch) is passed as written; any other program's arguments Node quotes.
      windowsVerbatimArguments: process.platform === 'win32' && /(^|[\\/])cmd(\.exe)?$/i.test(argv[0]!),
    });
    const kill = () => child.pid !== undefined && killTree(child.pid);
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, options.timeout * 1000);
    const stop = () => {
      stopped = true;
      kill();
    };
    options.signal.addEventListener('abort', stop);
    if (options.signal.aborted) stop();
    const take = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      output.add(text);
      options.onOutput?.(text);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal.removeEventListener('abort', stop);
      done({ code, output: output.toString(), timedOut, stopped });
    };
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal.removeEventListener('abort', stop);
      fail(error);
    });
    child.on('close', (code) => finish(code));
    // A process that left the group may hold the pipes open; the command has still ended.
    child.on('exit', (code) =>
      setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish(code);
      }, 2000).unref(),
    );
  });
}

type Outcome = { ok: boolean; content: string; text: string };
const said = (value: string, ok = true): Outcome => ({ ok, content: value, text: value });

/** The shell tool: decides, asks where it must, runs, and reports what the command said and what it changed. */
export async function runShell(input: Record<string, unknown>, dir: string, host: ShellHost): Promise<Outcome> {
  const request = readRequest(input, dir);
  const sandbox = await host.sandbox();
  const decision = decide(request, sandbox);
  if (mustAsk(decision, host.approved)) {
    const answer = await host.ask(decision.ask!);
    if (answer === 'deny') return said('The person declined this command. Do not run it again; find another way or ask them.', false);
    if (answer === 'session' && decision.run === 'sandboxed' && decision.key) host.approved.add(decision.key);
  }
  const sandboxed = decision.run === 'sandboxed';
  const temp = await mkdtemp(join(tmpdir(), 'oms-shell-'));
  const label = `shell: ${request.command.split(/\s+/)[0]!.slice(0, 40)}`;
  let ran: Ran | undefined;
  let last = 0;
  try {
    const argv = await launch(request.command, { sandbox, sandboxed, network: decision.network }, { dir, temp, cwd: request.cwd, hidden: host.hidden });
    const notes = await host.record(async () => {
      ran = await runProgram(argv, {
        cwd: request.cwd,
        env: shellEnv(temp, host.path),
        timeout: request.timeout,
        signal: host.signal,
        onOutput: (text) => {
          const now = Date.now();
          if (now - last < 250) return;
          last = now;
          const line = text.trimEnd().split(/\r?\n|\r/).pop()?.slice(-160);
          host.emit({ type: 'progress', label, ...(line ? { message: line } : {}) });
        },
      });
    });
    const result = ran!;
    const where = sandboxed ? (decision.network ? 'in the sandbox, with the network' : 'in the sandbox') : 'outside the sandbox';
    const status = result.stopped
      ? 'Stopped by the person.'
      : result.timedOut
        ? `Stopped after ${request.timeout} s, its timeout.`
        : `Exit code ${result.code ?? 'none'}.`;
    const body = result.output.trim() ? `\n${result.output.trimEnd()}` : '\n(no output)';
    const hint =
      sandboxed && !result.stopped && result.code !== 0 && !decision.network && /Operation not permitted|Read-only file system|Could not resolve|Name or service not known|Network is unreachable|getaddrinfo/i.test(result.output)
        ? '\nThe sandbox may have kept it from the network or from writing outside the project: run it again with beyond: "network" if it needs the web.'
        : '';
    const ok = !result.stopped && !result.timedOut && result.code === 0;
    return said(`Ran ${where}. ${status}${body}${hint}${notes.length ? `\n${notes.join('\n')}` : ''}`, ok);
  } finally {
    host.emit({ type: 'progress' });
    await rm(temp, { recursive: true, force: true });
  }
}

