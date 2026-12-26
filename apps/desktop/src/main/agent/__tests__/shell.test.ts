import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApprovalAnswer } from '../../../shared/api';
import { ProjectHistory, recordAround } from '../../history';
import { SCRATCH_DIR, STATE_ENTRIES } from '../../project';
import {
  Capped,
  type Sandbox,
  type ShellHost,
  decide,
  findSandbox,
  readRequest,
  runProgram,
  runShell,
  shellEnv,
  bwrapArgs,
  protectedBesideScratch,
  scratchFolder,
  seatbeltProfile,
} from '../shell';
import { createServer } from 'node:net';

vi.mock('electron', () => ({}));

const BWRAP: Sandbox = { kind: 'bwrap', path: '/usr/bin/bwrap' };
const node = JSON.stringify(process.execPath);
const request = (command: string, beyond?: 'network' | 'everything') => ({ command, dir: '/p', cwd: '/p', timeout: 5, ...(beyond ? { beyond } : {}) });

describe('which command is asked, and how', () => {
  it('runs a command in the sandbox without asking', () => {
    expect(decide(request('ffmpeg -i a.mov b.mp4'), BWRAP)).toEqual({ run: 'sandboxed', network: false });
  });

  it('asks before a command reaches the web, still in the sandbox', () => {
    const decision = decide(request('curl -O https://example.com/a.png', 'network'), BWRAP);
    expect(decision).toMatchObject({ run: 'sandboxed', network: true });
    expect(decision.ask?.title).toBe('The agent asks to reach the web from a command');
  });

  it('asks before a command outside the sandbox', () => {
    const decision = decide(request('curl -O https://example.com/a.png', 'everything'), BWRAP);
    expect(decision.run).toBe('unsandboxed');
    expect(decision.ask?.title).toBe('The agent asks to run a command outside the sandbox');
  });

  it('asks before every command where there is no sandbox, and says it is unsandboxed', () => {
    for (const beyond of [undefined, 'network', 'everything'] as const) {
      const decision = decide(request('ffmpeg -version', beyond), null, 'win32');
      expect(decision.run).toBe('unsandboxed');
      expect(decision.ask?.title).toMatch(/without a sandbox/);
    }
    expect(decide(request('ffmpeg -version'), null, 'win32').ask?.reason).not.toMatch(/bubblewrap/);
    // On Linux, the card says what ends the question for each command.
    expect(decide(request('ffmpeg -version'), null, 'linux').ask?.reason).toMatch(/Install bubblewrap and the Studio stops asking/);
  });

  it('offers every command for the session on each card it asks, as every agent does (ADR 0062)', () => {
    for (const [beyond, sandbox] of [['network', BWRAP], ['everything', BWRAP], [undefined, null]] as const) {
      const asked = decide(request('curl x && rm -rf y', beyond), sandbox).ask!;
      expect(asked.choices).toBeUndefined();
      expect(asked.scope).toBe('commands');
      expect(asked.labels).toEqual({ session: 'Allow all commands for this session' });
    }
  });

  it('keeps no relative folder on PATH, so a bare name never finds a program in the project', () => {
    expect(shellEnv('/t', [], { PATH: '.:bin:/usr/bin::./node_modules/.bin' }, 'linux').PATH).toBe('/usr/bin');
  });

  it('routes direct reference clones to get_repository even outside the sandbox, without blocking inspection', () => {
    for (const command of [
      'git clone --depth 1 --filter=blob:none --no-checkout https://github.com/acme/site.git .oms/scratch/site',
      'cd media && git -c core.longpaths=true clone https://github.com/acme/site',
      'git -C "folder name" clone org/repo .',
      'gh repo clone acme/site',
      'bash -lc "git clone https://github.com/acme/site"',
      'pwsh.exe -NoProfile -Command "git.exe clone https://github.com/acme/site"',
      '& "C:\\Program Files\\Git\\bin\\git.exe" clone https://github.com/acme/site',
    ]) expect(() => readRequest({ command, beyond: 'everything' }, '/p'), command).toThrow('get_repository');
    for (const command of ['git status', 'git -C .oms/repos/github.com/acme/site log', 'gh repo view acme/site', 'echo "git clone example"']) {
      expect(readRequest({ command }, '/p').command).toBe(command);
    }
  });

  it('reads a request: a folder inside the project, a timeout held to its most', () => {
    expect(readRequest({ command: ' ls ', cwd: 'media', timeout: 9999 }, '/p')).toEqual({ command: 'ls', dir: '/p', cwd: resolve('/p', 'media'), timeout: 600 });
    expect(() => readRequest({ command: 'ls', cwd: '../elsewhere' }, '/p')).toThrow(/outside the project/);
    expect(() => readRequest({ command: '' }, '/p')).toThrow(/command is needed/);
    expect(() => readRequest({ command: 'ls', beyond: 'root' }, '/p')).toThrow(/beyond/);
  });
});

describe("a command's environment", () => {
  it('holds no key, token or proxy of the person or the Studio, and puts the Studio ffmpeg first', () => {
    const env = shellEnv('/tmp/t', ['/studio/ffmpeg'], {
      PATH: '/usr/bin:/bin',
      HOME: '/home/a',
      LANG: 'en_US.UTF-8',
      OPENAI_API_KEY: 'sk-secret',
      ANTHROPIC_API_KEY: 'sk-ant-secret',
      AWS_SECRET_ACCESS_KEY: 'aws',
      GITHUB_TOKEN: 'ghp',
      HTTPS_PROXY: 'http://user:pass@proxy',
      ELECTRON_RUN_AS_NODE: '1',
    }, 'linux');
    expect(env).toEqual({ HOME: '/home/a', LANG: 'en_US.UTF-8', PATH: '/studio/ffmpeg:/usr/bin:/bin', TMPDIR: '/tmp/t', TERM: 'dumb' });
  });

  it("keeps Windows' own variables, by any case, and nothing else", () => {
    const env = shellEnv('C:\\t', [], { Path: 'C:\\Windows', SystemRoot: 'C:\\Windows', DEEPSEEK_API_KEY: 'k' }, 'win32');
    expect(env).toEqual({ SYSTEMROOT: 'C:\\Windows', PATH: 'C:\\Windows', TEMP: 'C:\\t', TMP: 'C:\\t' });
  });
});

describe('running a program', () => {
  it('stops it at its timeout, with what it started', async () => {
    const started = Date.now();
    const ran = await runProgram(
      [process.execPath, '-e', "require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'inherit' }); console.log('up'); setTimeout(() => {}, 30000)"],
      { cwd: tmpdir(), env: shellEnv(tmpdir(), []), timeout: 1, signal: new AbortController().signal },
    );
    expect(ran.timedOut).toBe(true);
    expect(ran.output).toContain('up');
    // The grandchild holds the output pipe: had it lived, this would wait for its 30 s.
    expect(Date.now() - started).toBeLessThan(8000);
  });

  it('stops it when the person stops the turn', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 300);
    const ran = await runProgram([process.execPath, '-e', 'setTimeout(() => {}, 30000)'], {
      cwd: tmpdir(),
      env: shellEnv(tmpdir(), []),
      timeout: 60,
      signal: controller.signal,
    });
    expect(ran).toMatchObject({ stopped: true, timedOut: false });
  });

  it('keeps the start and the end of a long output, and says how much it cut', () => {
    const out = new Capped(10, 20);
    out.add('a'.repeat(10));
    out.add('b'.repeat(100));
    out.add('c'.repeat(20));
    expect(out.toString()).toBe(`${'a'.repeat(10)}\n… (100 characters cut) …\n${'c'.repeat(20)}`);
  });

  it('caps what the agent reads of a program that writes megabytes', async () => {
    const ran = await runProgram([process.execPath, '-e', "process.stdout.write('x'.repeat(3_000_000))"], {
      cwd: tmpdir(),
      env: shellEnv(tmpdir(), []),
      timeout: 30,
      signal: new AbortController().signal,
    });
    expect(ran.code).toBe(0);
    expect(ran.output.length).toBeLessThan(30_000);
    expect(ran.output).toMatch(/characters cut/);
  });
});

describe('the shell tool', () => {
  let dir: string;
  let host: ShellHost;
  let answers: ApprovalAnswer[];
  let history: ProjectHistory;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oms-shell-test-'));
    answers = [];
    history = new ProjectHistory(dir, 'Run a command');
    host = {
      sandbox: async () => null,
      ask: vi.fn(async () => answers.shift() ?? 'deny'),
      signal: new AbortController().signal,
      emit: vi.fn(),
      record: (run) => recordAround(dir, history, run),
      hidden: [],
      path: [],
    };
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('runs nothing the person declined', async () => {
    const outcome = await runShell({ command: `${node} -e "require('fs').writeFileSync('made.txt', 'x')"` }, dir, host);
    expect(outcome.ok).toBe(false);
    expect(outcome.text).toMatch(/declined/);
    await expect(readFile(join(dir, 'made.txt'))).rejects.toThrow();
  });

  it('runs what the person allowed once, records the files it wrote in History, and gives the command no key', async () => {
    answers = ['once'];
    const was = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = 'sk-must-not-leak';
    try {
      const outcome = await runShell(
        { command: `${node} -e "require('fs').writeFileSync('made.txt', 'x'); console.log(Object.keys(process.env).join(' '), JSON.stringify(process.env).includes('sk-must'))"` },
        dir,
        host,
      );
      expect(outcome.ok).toBe(true);
      expect(outcome.text).toMatch(/outside the sandbox\. Exit code 0/);
      expect(outcome.text).not.toContain('OPENAI_API_KEY');
      expect(outcome.text).toContain('false');
    } finally {
      if (was === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = was;
    }
    expect(await readFile(join(dir, 'made.txt'), 'utf8')).toBe('x');
    expect(history.checkpoint).toBeDefined();
    expect((await history.list())[0]!.files).toEqual([{ path: 'made.txt', kind: 'added' }]);
  });

  it('puts back a motion from motionhub a command changed', async () => {
    await mkdir(join(dir, 'motions', '@a', 'b'), { recursive: true });
    await writeFile(join(dir, 'motions', '@a', 'b', 'MOTION.md'), 'kept');
    answers = ['once'];
    const outcome = await runShell({ command: `${node} -e "require('fs').writeFileSync('motions/@a/b/MOTION.md', 'changed')"` }, dir, host);
    expect(outcome.text).toMatch(/put it back/);
    expect(await readFile(join(dir, 'motions', '@a', 'b', 'MOTION.md'), 'utf8')).toBe('kept');
  });
});

// The real sandbox, where this machine has one that works (macOS's sandbox-exec, Linux's bubblewrap; CI installs
// bubblewrap on Linux). A machine without one cannot test what it would refuse: the rest of this file still runs there.
const sandbox = await findSandbox();
describe.skipIf(!sandbox)(`the sandbox (${sandbox?.kind ?? 'none on this machine: skipped'})`, () => {
  let dir: string;
  let outside: string;
  let host: ShellHost;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oms-sandbox-test-'));
    outside = await mkdtemp(join(tmpdir(), 'oms-sandbox-outside-'));
    await mkdir(join(dir, '.git'));
    await mkdir(join(dir, '.oms'));
    const history = new ProjectHistory(dir, 'Sandboxed');
    host = {
      sandbox: async () => sandbox,
      ask: vi.fn(async () => 'deny' as const),
      signal: new AbortController().signal,
      emit: vi.fn(),
      record: (run) => recordAround(dir, history, run),
      hidden: [outside],
      path: [],
    };
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  it('writes in the project without asking', async () => {
    const outcome = await runShell({ command: 'echo made > made.txt && cat made.txt' }, dir, host);
    expect(outcome.ok).toBe(true);
    expect(outcome.text).toMatch(/in the sandbox\. Exit code 0/);
    expect(await readFile(join(dir, 'made.txt'), 'utf8')).toBe('made\n');
    expect(host.ask).not.toHaveBeenCalled();
  });

  it('refuses a write outside the project, and into its .git/ and .oms/', async () => {
    const elsewhere = await mkdtemp(join(tmpdir(), 'oms-sandbox-elsewhere-'));
    try {
      for (const target of [join(elsewhere, 'x'), join(dir, '.git', 'x'), join(dir, '.oms', 'x')]) {
        const outcome = await runShell({ command: `echo x > '${target}'` }, dir, host);
        expect(outcome.ok, target).toBe(false);
        await expect(readFile(target), target).rejects.toThrow();
      }
    } finally {
      await rm(elsewhere, { recursive: true, force: true });
    }
  });

  it('writes the agents\' working files in .oms/scratch/ without asking, and still nothing else of .oms/', async () => {
    const outcome = await runShell({ command: 'echo probe > .oms/scratch/probe.txt' }, dir, host);
    expect(outcome.ok).toBe(true);
    expect(await readFile(join(dir, '.oms', 'scratch', 'probe.txt'), 'utf8')).toBe('probe\n');
    expect(host.ask).not.toHaveBeenCalled();
    expect((await runShell({ command: 'echo x > .oms/session.json' }, dir, host)).ok).toBe(false);
    await expect(readFile(join(dir, '.oms', 'session.json'))).rejects.toThrow();
  });

  it('hides what it must never read', async () => {
    await writeFile(join(outside, 'secret'), 'hidden');
    const outcome = await runShell({ command: `cat '${join(outside, 'secret')}'` }, dir, host);
    expect(outcome.text).not.toContain('hidden');
  });

  it('reaches no program listening on this computer, as Blender\'s add-on does on port 9876, without a card', async () => {
    // Blender's add-on runs any Python sent to its socket: a command must not get to it past the Studio's card.
    const reached: unknown[] = [];
    const listener = createServer((socket) => {
      reached.push(socket);
      socket.destroy();
    });
    await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done));
    const { port } = listener.address() as { port: number };
    try {
      const outcome = await runShell({ command: `${node} -e "require('net').connect(${port}, '127.0.0.1').on('connect', () => { console.log('reached'); process.exit(0) }).on('error', (e) => { console.log(e.code); process.exit(3) })"` }, dir, host);
      expect(outcome.text).not.toContain('reached');
      expect(outcome.ok).toBe(false);
      expect(reached).toEqual([]);
      expect(host.ask).not.toHaveBeenCalled();
    } finally {
      await new Promise((done) => listener.close(done));
    }
  });

  it('has no network', async () => {
    const outcome = await runShell({ command: `${node} -e "require('net').connect(443, '1.1.1.1').on('connect', () => { console.log('reached'); process.exit(0) }).on('error', (e) => { console.log(e.code); process.exit(3) })"` }, dir, host);
    expect(outcome.text).not.toContain('reached');
    expect(outcome.ok).toBe(false);
  });
});

it('keeps a command off the network, this computer\'s own programs included, unless the person allows it on a card that says so', async () => {
  // Seatbelt's network* covers loopback; bubblewrap's --unshare-all gives the command a network of its own, with its
  // own loopback, unless --share-net is passed.
  expect(seatbeltProfile('/p', '/t', [], [], [], false)).toContain('(deny network*)');
  expect(seatbeltProfile('/p', '/t', [], [], [], true)).not.toContain('network');
  const args = await bwrapArgs('/p', '/t', [], [], [], false, '/p');
  expect(args).toContain('--unshare-all');
  expect(args).not.toContain('--share-net');
  expect(await bwrapArgs('/p', '/t', [], [], [], true, '/p')).toContain('--share-net');
  expect(decide(request('python3 send.py'), BWRAP)).toEqual({ run: 'sandboxed', network: false });
  for (const decision of [decide(request('python3 send.py', 'network'), BWRAP), decide(request('python3 send.py', 'everything'), BWRAP), decide(request('python3 send.py'), null, 'darwin')])
    expect(decision.ask?.reason).toContain('programs on this computer, such as Blender, which runs any Python sent to it');
});

it('says every card in English and Chinese', async () => {
  const { translateSystem } = await import('../../../shared/i18n');
  for (const command of ['ffmpeg -version', 'a && b']) {
    for (const beyond of [undefined, 'network', 'everything'] as const) {
      for (const platform of ['linux', 'win32'] as const) {
        const asked = decide(request(command, beyond), beyond ? BWRAP : null, platform).ask!;
        expect(translateSystem(asked.title, true), asked.title).not.toBe(asked.title);
        expect(translateSystem(asked.reason!, true), asked.reason).not.toBe(asked.reason);
      }
    }
  }
});

describe("the agents' scratch folder, .oms/scratch/", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oms-scratch-test-'));
    await mkdir(join(dir, '.oms', 'history'), { recursive: true });
    await writeFile(join(dir, '.oms', 'session.json'), '{}');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('is written again after the rest of .oms/ is kept, in both sandboxes, since a later rule or mount wins', async () => {
    const profile = seatbeltProfile('/p', '/t', ['/p/.oms'], ['/p/.oms/scratch'], [], false);
    expect(profile.indexOf('(allow file-write* (subpath "/p/.oms/scratch"))')).toBeGreaterThan(profile.indexOf('(deny file-write* (subpath "/p/.oms"))'));
    await mkdir(join(dir, '.oms', 'scratch'));
    const args = await bwrapArgs(dir, '/t', [join(dir, '.oms')], [join(dir, '.oms', 'scratch')], [], false, dir);
    const kept = args.indexOf(join(dir, '.oms'));
    const open = args.lastIndexOf(join(dir, '.oms', 'scratch'));
    expect(args[kept - 1]).toBe('--ro-bind');
    expect(args[open - 2]).toBe('--bind');
    expect(open).toBeGreaterThan(kept);
  });

  it('is made where it is missing, and never opened through a link, which a bind would follow to its target', async () => {
    expect(await scratchFolder(dir)).toBe(join(dir, '.oms', 'scratch'));
    expect((await lstat(join(dir, '.oms', 'scratch'))).isDirectory()).toBe(true);
    const target = await mkdtemp(join(tmpdir(), 'oms-scratch-target-'));
    try {
      await rm(join(dir, '.oms', 'scratch'), { recursive: true });
      await symlink(target, join(dir, '.oms', 'scratch'));
      expect(await scratchFolder(dir)).toBeUndefined();
      await rm(join(dir, '.oms'), { recursive: true });
      await mkdir(join(target, 'scratch'));
      await symlink(target, join(dir, '.oms'));
      expect(await scratchFolder(dir)).toBeUndefined();
    } finally {
      await rm(target, { recursive: true, force: true });
    }
  });

  it('is none where the project cannot hold it, and a command runs as it would without', async () => {
    await writeFile(join(dir, 'file'), '');
    expect(await scratchFolder(join(dir, 'file', 'project'))).toBeUndefined();
  });

  it("names every entry of .oms/ the Studio writes, so Claude Code's sandbox keeps those not made yet", async () => {
    const names = new Set<string>();
    const walk = async (folder: string): Promise<void> => {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__') await walk(path);
        } else if (entry.name.endsWith('.ts')) {
          const text = await readFile(path, 'utf8');
          for (const found of text.matchAll(/join\([^()]*STATE_DIR, '([^']+)'/g)) names.add(found[1]!);
          for (const found of text.matchAll(/'\.oms\/([^'/]+)/g)) names.add(found[1]!);
        }
      }
    };
    await walk(resolve(__dirname, '..', '..'));
    expect(names.size).toBeGreaterThan(10);
    for (const name of [...names].filter((name) => name !== SCRATCH_DIR && !name.includes('.ts'))) expect(STATE_ENTRIES, name).toContain(name);
    const keep = await protectedBesideScratch(dir);
    expect(keep).toEqual(expect.arrayContaining([join(dir, '.oms', 'agent.json'), join(dir, '.oms', 'claude-skill.md')]));
  });

  it("keeps every other entry of .oms/ for Claude Code's sandbox, which cannot open a folder again under a kept one", async () => {
    await mkdir(join(dir, '.git'));
    const keep = await protectedBesideScratch(dir);
    expect(keep).toEqual(expect.arrayContaining([join(dir, '.oms', 'history'), join(dir, '.oms', 'session.json'), join(dir, '.git')]));
    expect(keep).not.toContain(join(dir, '.oms'));
    expect(keep).not.toContain(join(dir, '.oms', 'scratch'));
    await rm(join(dir, '.oms', 'scratch'), { recursive: true });
    await symlink(tmpdir(), join(dir, '.oms', 'scratch'));
    expect(await protectedBesideScratch(dir)).toContain(join(dir, '.oms'));
  });
});
