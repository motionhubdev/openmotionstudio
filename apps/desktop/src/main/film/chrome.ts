// The headless Chrome the Studio and oms draw films in (ADR 0021): chrome-headless-shell at the build HyperFrames pins,
// shipped inside the Studio's installer, and for oms taken from where HyperFrames or Puppeteer keep it or downloaded once
// into Puppeteer's shared cache, checked against the build's digests; driven over the DevTools protocol on a pipe. The film's page is served by request interception from the same files and under
// the same policy as the Studio's oms-preview: scheme (serve.ts, ADR 0004), and nothing else reaches the network.

import { install, Browser, detectBrowserPlatform } from '@puppeteer/browsers';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { homedir, release as osRelease, tmpdir } from 'node:os';
import { basename, dirname, join, posix, resolve } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { filmFile, filmPolicy, seekDir } from './serve';
import { inspectScript, seekScript, type Box, type FilmInfo, type Inspection } from '../../shared/preview';
import type { PhotoStage } from './stage';

/**
 * The chrome-headless-shell build HyperFrames pins, so either tool can use the other's download: Chrome 158, or on macOS 12
 * and older (Darwin 21), which Chrome left after 150, the build HyperFrames pins there.
 */
export function chromeBuild(platform: NodeJS.Platform = process.platform, release = osRelease()): string {
  return platform === 'darwin' && Number.parseInt(release, 10) < 22 ? '150.0.7871.124' : '158.0.8127.36';
}

/**
 * The digests of each build, one per platform it has, as HyperFrames' `headlessShellDigest` computes them over an
 * unpacked install (heygen-com/hyperframes, Apache-2.0): a Chrome found on disk is used only when it is exactly one.
 */
const DIGESTS: Record<string, string[]> = {
  '158.0.8127.36': [
    '564ba9876826b3a3ce71f862a37c85ee7938191975afad9f427918db6b073e13',
    '32499804ce68213b7a3d5f622c8c94004522b02ed35bab7913495e6c8986c904',
    '2ba780aa9f4afc4f79f4d6c1b32eb0fb9c0217faaa88ac56b5c82facfb31742d',
    'ca7a3db192eb40cf690d8c338e5e15b62ebaaee4b02e0996521e22f6081c6db3',
    'dee5819f7bd47d82915bc0598a80288b7f09b9b3f819eef4008fdc208dc6f345',
  ],
  '150.0.7871.124': [
    '8c1c8a8f68f53b66b2ca340bcf0d6b3f50f9961b3042b759cefdecc7d2eacd4b',
    'fc5a7041fc62b0740093077cb476cae232853a0b4272c6851add5f60ce11d1c6',
  ],
};

/** Where the executable sits in an unpacked install, per platform and CPU; Chrome for Testing has no Linux on Arm. */
const EXECUTABLE: Record<string, [string, string]> = {
  'darwin/arm64': ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell'],
  'darwin/x64': ['chrome-headless-shell-mac-x64', 'chrome-headless-shell'],
  'linux/x64': ['chrome-headless-shell-linux64', 'chrome-headless-shell'],
  'win32/ia32': ['chrome-headless-shell-win32', 'chrome-headless-shell.exe'],
  'win32/x64': ['chrome-headless-shell-win64', 'chrome-headless-shell.exe'],
};

/** Puppeteer's shared cache: HyperFrames looks here too, so what oms downloads it can use. */
const PUPPETEER_CACHE = join(homedir(), '.cache', 'puppeteer');
const hyperframesCache = () =>
  join(process.env.HYPERFRAMES_CACHE_DIR ? resolve(process.env.HYPERFRAMES_CACHE_DIR) : join(homedir(), '.cache', 'hyperframes'), 'chrome');

/** Files Chrome writes into its own folder while it runs, left out of the digest. */
const RUNNING_WRITES = ['debug.log', 'chrome_debug.log'];

function filesUnder(folder: string, prefix = ''): string[] | undefined {
  const names: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isFile()) names.push(name);
    else if (!entry.isDirectory()) return undefined; // a link could point anywhere
    else {
      const inner = filesUnder(join(folder, entry.name), `${name}/`);
      if (!inner) return undefined;
      names.push(...inner);
    }
  }
  return names;
}

/** sha256 over each file's path and sha256, in path order, as HyperFrames computes it; none for a folder holding a link. */
export function headlessShellDigest(folder: string): string | undefined {
  const names = filesUnder(folder)?.filter((name) => !RUNNING_WRITES.includes(name)).sort();
  if (!names) return undefined;
  const lines = names.map((name) => `${name}\0${createHash('sha256').update(readFileSync(join(folder, name))).digest('hex')}\n`);
  return createHash('sha256').update(lines.join('')).digest('hex');
}

/** Whether `binary` is a file in an install whose digest is one of `digests`. */
function pinned(binary: string, digests: string[]): boolean {
  try {
    if (!lstatSync(binary).isFile()) return false;
    const digest = headlessShellDigest(dirname(binary));
    return digest !== undefined && digests.includes(digest);
  } catch {
    return false;
  }
}

/** The `build` of chrome-headless-shell in a @puppeteer/browsers cache, when it is there and its digest one of `digests`. */
export function inCache(cacheDir: string, build: string, digests = DIGESTS[build] ?? [], platform = `${process.platform}/${process.arch}`): string | undefined {
  const executable = EXECUTABLE[platform];
  const base = join(cacheDir, 'chrome-headless-shell');
  if (!executable || !existsSync(base)) return undefined;
  const version = readdirSync(base).find((name) => name.slice(name.indexOf('-') + 1) === build);
  const binary = version && join(base, version, ...executable);
  return binary && pinned(binary, digests) ? binary : undefined;
}

/** Where a Linux distribution's package manager puts Chromium or Chrome. */
const SYSTEM_CHROMIUM = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'];

/**
 * The system's Chromium, for Linux on Arm, which has no chrome-headless-shell: no digest can pin a distribution's
 * build, so only one root owns and no one else can change (as a package manager installs it), through every link.
 */
export function systemChromium(paths = SYSTEM_CHROMIUM): string | undefined {
  for (const path of paths) {
    try {
      const real = realpathSync(path);
      const owned = (file: string) => { const info = statSync(file); return info.uid === 0 && (info.mode & 0o022) === 0; };
      if (statSync(real).isFile() && owned(real) && owned(dirname(real))) return real;
    } catch {
      continue;
    }
  }
  return undefined;
}

/** Waits while another oms command downloads; a lock left by one that died is taken over after ten minutes. */
async function locked<T>(lock: string, work: () => Promise<T>): Promise<T> {
  await mkdir(dirname(lock), { recursive: true });
  for (;;) {
    try {
      await mkdir(lock);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const since = await stat(lock).then((info) => Date.now() - info.mtimeMs, () => 0);
    if (since > 600_000) await rm(lock, { recursive: true, force: true });
    await new Promise((done) => setTimeout(done, 500));
  }
  try {
    return await work();
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

/**
 * The Chrome to draw in: OMS_CHROME when set; on Linux on Arm, the system's Chromium; else the pinned build from
 * HyperFrames' cache or Puppeteer's, else that build downloaded into Puppeteer's cache once (about 100 MB), with its
 * progress on stderr.
 */
export async function findChrome(): Promise<string> {
  const named = process.env.OMS_CHROME;
  if (named) {
    if (!existsSync(named)) throw new Error(`OMS_CHROME names ${named}, which is not there.`);
    return named;
  }
  if (process.platform === 'linux' && process.arch === 'arm64') {
    const system = systemChromium();
    if (system) return system;
    throw new Error('Chrome has no headless build for Linux on Arm. Install Chromium with the system package manager (for example `sudo apt-get install chromium`), or name a Chrome in OMS_CHROME.');
  }
  const build = chromeBuild();
  const found = inCache(hyperframesCache(), build) ?? inCache(PUPPETEER_CACHE, build);
  if (found) return found;
  const platform = detectBrowserPlatform();
  if (!platform || !EXECUTABLE[`${process.platform}/${process.arch}`]) throw new Error(`No Chrome ${build} for ${process.platform} ${process.arch}.`);
  return locked(join(PUPPETEER_CACHE, 'oms-download.lock'), async () => {
    const again = inCache(PUPPETEER_CACHE, build);
    if (again) return again;
    console.error(`Downloading Chrome ${build} (about 100 MB) into ${PUPPETEER_CACHE}, once.`);
    const installed = await install({ browser: Browser.CHROMEHEADLESSSHELL, buildId: build, cacheDir: PUPPETEER_CACHE, platform });
    if (!pinned(installed.executablePath, DIGESTS[build] ?? [])) throw new Error(`The downloaded Chrome is not the build oms pins (${build}).`);
    return installed.executablePath;
  });
}

/**
 * The Chrome the Studio draws in: the pinned build its installer carries (resources/chrome/<build>/, written by
 * scripts/fetch-chrome.mjs, unpacked beside the app's archive), else one found as oms finds it: in development, on Linux
 * on Arm, and on macOS 12, whose build the installer does not carry.
 */
export async function studioChrome(resources: string): Promise<string> {
  const where = EXECUTABLE[`${process.platform}/${process.arch}`];
  if (where && !process.env.OMS_CHROME) {
    const shipped = join(resources.replace(/app\.asar(?=[\\/]|$)/, 'app.asar.unpacked'), 'chrome', chromeBuild(), ...where);
    if (existsSync(shipped)) return shipped;
  }
  return findChrome();
}

/**
 * The pinned build for this platform, downloaded into `folder`/<build>/ and checked against its digests: what
 * scripts/fetch-chrome.mjs puts into resources/chrome/ before electron-builder packs the Studio. Its path, or that of
 * the build already there.
 */
export async function fetchChromeInto(folder: string): Promise<string> {
  const build = chromeBuild();
  const where = EXECUTABLE[`${process.platform}/${process.arch}`];
  const platform = detectBrowserPlatform();
  if (!where || !platform) throw new Error(`No Chrome ${build} for ${process.platform} ${process.arch} to ship.`);
  const target = join(folder, build);
  const executable = join(target, ...where);
  if (existsSync(executable) && pinned(executable, DIGESTS[build] ?? [])) return executable;
  const download = join(folder, '.download');
  await rm(download, { recursive: true, force: true });
  const installed = await install({ browser: Browser.CHROMEHEADLESSSHELL, buildId: build, cacheDir: download, platform });
  if (!pinned(installed.executablePath, DIGESTS[build] ?? [])) throw new Error(`The downloaded Chrome is not the build the Studio pins (${build}).`);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  await rename(dirname(installed.executablePath), join(target, where[0]));
  await rm(download, { recursive: true, force: true });
  return executable;
}

const NO_SANDBOX = ['--no-sandbox', '--disable-setuid-sandbox', '--no-zygote'];

/** What the sandbox decision reads of the host. */
export interface Host {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  uid: number | undefined;
  exists(path: string): boolean;
  read(path: string): string | undefined;
}

const thisHost = (): Host => ({
  platform: process.platform,
  env: process.env,
  uid: process.getuid?.(),
  exists: existsSync,
  read: (path) => { try { return readFileSync(path, 'utf8').trim(); } catch { return undefined; } },
});

/**
 * Whether to start Chrome's sandbox, as HyperFrames decides: OMS_CHROME_SANDBOX=1 or 0 when set; otherwise always but
 * on Linux as root, in a container, a serverless or orchestrated host, or where unprivileged user namespaces are off,
 * where it cannot start. Without it the film's code keeps its page's policy and interception, not the OS's isolation.
 */
export function sandboxWanted(host = thisHost()): boolean {
  const named = host.env.OMS_CHROME_SANDBOX;
  if (named === '0' || named === '1') return named === '1';
  if (host.platform !== 'linux') return true;
  return !(
    host.uid === 0 ||
    ['AWS_LAMBDA_FUNCTION_NAME', 'AWS_EXECUTION_ENV', 'K_SERVICE', 'CLOUD_RUN_JOB', 'KUBERNETES_SERVICE_HOST'].some((name) => host.env[name]) ||
    ['/.dockerenv', '/run/.containerenv'].some((path) => host.exists(path)) ||
    host.read('/proc/sys/kernel/apparmor_restrict_unprivileged_userns') === '1' ||
    host.read('/proc/sys/kernel/unprivileged_userns_clone') === '0'
  );
}

let warned = false;
function warnUnsandboxed(): void {
  if (warned) return;
  warned = true;
  console.error('oms: Chrome runs without its sandbox on this host; set OMS_CHROME_SANDBOX=1 to require it.');
}

type Message = { id?: number; method?: string; params?: Record<string, unknown>; sessionId?: string; result?: unknown; error?: { message: string } };

/** The DevTools protocol over Chrome's pipe: NUL-terminated JSON each way. */
export class Pipe {
  private next = 0;
  private readonly pending = new Map<number, { method: string; done: (value: never) => void; fail: (error: Error) => void }>();
  private readonly listeners = new Set<(message: Message) => void>();
  private chunks: Buffer[] = [];
  closed: Error | null = null;

  constructor(private readonly out: Writable, input: Readable) {
    input.on('data', (chunk: Buffer) => {
      let at = chunk.indexOf(0);
      while (at >= 0) {
        this.chunks.push(chunk.subarray(0, at));
        const message = JSON.parse(Buffer.concat(this.chunks).toString('utf8')) as Message;
        this.chunks = [];
        this.receive(message);
        chunk = chunk.subarray(at + 1);
        at = chunk.indexOf(0);
      }
      if (chunk.length) this.chunks.push(chunk);
    });
  }

  send<T>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
    if (this.closed) return Promise.reject(this.closed);
    const id = ++this.next;
    this.out.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    return new Promise<T>((done, fail) => this.pending.set(id, { method, done: done as (value: never) => void, fail }));
  }

  on(listener: (message: Message) => void): void {
    this.listeners.add(listener);
  }

  close(error: Error): void {
    this.closed = error;
    for (const { fail } of this.pending.values()) fail(error);
    this.pending.clear();
  }

  private receive(message: Message): void {
    if (message.id === undefined) {
      for (const listener of this.listeners) listener(message);
      return;
    }
    const call = this.pending.get(message.id);
    if (!call) return;
    this.pending.delete(message.id);
    if (message.error) call.fail(new Error(`${call.method}: ${message.error.message}`));
    else call.done(message.result as never);
  }
}

/** Starts Chrome on a pipe, its WebGL on the GPU or not; rejects with what it printed when it exits before it answers. */
async function start(binary: string, profile: string, sandbox: boolean, driven: boolean, gpu: boolean): Promise<{ child: ChildProcess; pipe: Pipe }> {
  const args = [
    // Driven: a page's compositor draws a frame only when HeadlessExperimental.beginFrame asks for one.
    ...(driven ? ['--deterministic-mode'] : []),
    ...(basename(binary).startsWith('chrome-headless-shell') ? [] : ['--headless']),
    ...(sandbox ? [] : NO_SANDBOX),
    '--remote-debugging-pipe',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    '--force-color-profile=srgb',
    '--force-device-scale-factor=1',
    // Each frame rastered whole: rastering only what changed leaves a frame's pixels depending on the frame drawn before
    // it, so frames drawn by several Chromes of one path, or in another order, would differ.
    '--disable-partial-raster',
    // WebGL in software where there is no GPU, as the Studio does (stage.ts allowSoftwareWebGL).
    '--enable-unsafe-swiftshader',
    // On the GPU (drawPath, ADR 0022): WebGL on the machine's GPU, through ANGLE on the platform's own graphics API. A
    // GPU that Chrome blocklists is used only when OMS_RENDER_GPU=1 asks for it.
    ...(gpu
      ? [
          '--enable-gpu',
          `--use-angle=${process.platform === 'win32' ? 'd3d11' : process.platform === 'darwin' ? 'metal' : 'vulkan'}`,
          ...(process.env.OMS_RENDER_GPU === '1' ? ['--ignore-gpu-blocklist'] : []),
        ]
      : []),
    // Nothing leaves the machine: every name fails to resolve and every request not answered from the film goes to a
    // proxy that is not there.
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--proxy-server=127.0.0.1:9',
    '--proxy-bypass-list=<-loopback>',
    'about:blank',
  ];
  const child = spawn(binary, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let printed = '';
  child.stderr!.on('data', (data: Buffer) => { printed = (printed + data.toString()).slice(-4000); });
  const pipe = new Pipe(child.stdio[3] as Writable, child.stdio[4] as Readable);
  // A Chrome that is not there, or has gone, breaks its pipe: the calls on it fail, nothing is thrown past them.
  (child.stdio[3] as Writable).on('error', (error) => pipe.close(error));
  (child.stdio[4] as Readable).on('error', (error) => pipe.close(error));
  const exited = new Promise<never>((_, fail) =>
    child.once('exit', (code, signal) => {
      const error = new Error(`Chrome exited (${signal ?? code}) before it answered.\n${printed.trim()}`);
      pipe.close(error);
      fail(error);
    }),
  );
  child.once('error', (error) => pipe.close(error));
  await Promise.race([pipe.send('Browser.getVersion'), exited]);
  return { child, pipe };
}

const FRAME_MS = 60_000;
/** The line Chrome printed when its GPU process died (gpu_process_host.cc), in what it printed; null where it did not. */
export const gpuCrash = (printed: string): string | null => /GPU process exited unexpectedly[^\r\n]*/.exec(printed)?.[0] ?? null;
/** The longest gap between two of a timeout's ticks still counted: a longer one is the computer asleep, not Chrome slow. */
const ASLEEP_MS = 5_000;

/**
 * `promise`, or a failure saying `what` took longer than FRAME_MS of the time the computer was awake: a sleep (a lid
 * closed, standby) stops Chrome as it stops the Studio, and must not fail on waking a frame that was on its way.
 */
export function timeout<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    promise,
    new Promise<never>((_, fail) => {
      let spent = 0;
      let last = Date.now();
      timer = setInterval(() => {
        const now = Date.now();
        if (now - last <= ASLEEP_MS) spent += now - last;
        last = now;
        if (spent >= FRAME_MS) fail(new Error(`${what} took longer than ${FRAME_MS / 1000} s.`));
      }, 1000);
    }),
  ]).finally(() => clearInterval(timer));
}

/** Where the page is given the project's own files (serve.ts filmFile). */
const PROJECT = '/project/';

/** The film's origin: `.invalid` never resolves, so the page exists only as Chrome is answered from the film's files. */
const ORIGIN = 'https://film.invalid';

/** Whether frames are drawn on demand: chrome-headless-shell on Linux, as HyperFrames drives it; elsewhere screenshots. */
export const drivable = (binary: string, platform: NodeJS.Platform = process.platform): boolean =>
  platform === 'linux' && basename(binary).startsWith('chrome-headless-shell');

let undriven = false;

/** An error the film's page gave (a render, a load, a shader): the film's, whichever way Chrome draws it. */
class FilmError extends Error {}

/**
 * Opens the film in `dir`, built into `output`, with the Studio's preview scripts from `studio`, in Chrome at `binary`
 * with its profile in `profile`, drawing its clips from their copies to seek in in `seeks` where there are any
 * (capture.ts seekCopies). Rejects with the page's own error when it fails.
 *
 * Where it can, the page is driven: its compositor draws one frame when asked (HeadlessExperimental.beginFrame) and
 * gives it back with that frame, so a frame is never waited for, nor ever an earlier one. A Chrome that cannot be
 * driven so is opened again for screenshots, and oms says so once.
 */
export async function openChromeStage(binary: string, dir: string, output: string, studio: string, profile: string, version = 1, seeks = seekDir(output)): Promise<ChromeStage> {
  if (!drivable(binary) || undriven) return openIn(binary, dir, output, studio, profile, false, version, seeks);
  try {
    return await openIn(binary, dir, output, studio, profile, true, version, seeks);
  } catch (driving) {
    // The film failed, not the driving: screenshots would draw the same failure.
    if (driving instanceof FilmError) throw driving;
    // Opened for screenshots instead; when that fails too, the film's own error is the one to give.
    const stage = await openIn(binary, dir, output, studio, `${profile}-screenshots`, false, version, seeks);
    undriven = true;
    console.error(`oms: Chrome could not draw frames on demand here (${String(driving).split('\n')[0]}); it takes screenshots instead.`);
    return stage;
  }
}

/** Where a film's WebGL is drawn: on the machine's GPU, or in SwiftShader on the CPU; `renderer` is WebGL's name for it. */
export interface DrawPath {
  gpu: boolean;
  renderer: string;
}

/** WebGL renderers that are software, not a GPU: Chrome's SwiftShader, Mesa's llvmpipe, Windows' Basic Render Driver. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;

/**
 * Whether to draw on the GPU: OMS_RENDER_GPU=0 never, =1 always; otherwise when a Chrome started for the GPU made a WebGL
 * context on hardware (`renderer`, null when it made no context) rather than on a software renderer.
 */
export function onGpu(env: string | undefined, renderer: string | null): boolean {
  if (env === '0') return false;
  if (env === '1') return true;
  return !!renderer && !SOFTWARE.test(renderer);
}

/** A blank page's WebGL renderer, unmasked where Chrome says it; null without a context. */
const RENDERER_SCRIPT = `(() => {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
})()`;

/** The WebGL renderer of the Chrome at `binary` started for the GPU, then closed; null when it made no context or failed. */
async function gpuRenderer(binary: string): Promise<string | null> {
  const profile = await mkdtemp(join(tmpdir(), 'oms-gpu-'));
  let started: { child: ChildProcess; pipe: Pipe } | null = null;
  try {
    const sandbox = sandboxWanted();
    const launched = await start(binary, profile, sandbox, false, true).catch((error) => (sandbox ? start(binary, profile, false, false, true) : Promise.reject(error)));
    started = launched;
    const { pipe } = launched;
    const { targetId } = await pipe.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await pipe.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    const reply = await timeout<{ result: { value?: string | null } }>(
      pipe.send<{ result: { value?: string | null } }>('Runtime.evaluate', { expression: RENDERER_SCRIPT, returnByValue: true }, sessionId),
      'Asking Chrome for its GPU',
    );
    return reply.result.value ?? null;
  } catch {
    return null;
  } finally {
    if (started) {
      const { child, pipe } = started;
      const gone = new Promise((done) => (child.exitCode === null && child.signalCode === null ? child.once('exit', done) : done(null)));
      const kill = setTimeout(() => child.kill('SIGKILL'), 5000);
      void pipe.send('Browser.close').catch(() => {});
      await gone;
      clearTimeout(kill);
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  }
}

const paths = new Map<string, Promise<DrawPath>>();

/**
 * The one path every stage this process opens with the Chrome at `binary` draws on (ADR 0022), found once: the GPU where
 * that Chrome draws WebGL on one, else SwiftShader. Frames drawn on one path are the same however many stages draw
 * them; the two paths' pixels differ slightly, so they never meet in one export.
 */
export function drawPath(binary: string): Promise<DrawPath> {
  let found = paths.get(binary);
  if (!found) {
    const env = process.env.OMS_RENDER_GPU;
    found = (async () => {
      if (env === '0') return { gpu: false, renderer: 'SwiftShader' };
      const renderer = await gpuRenderer(binary);
      return onGpu(env, renderer) ? { gpu: true, renderer: renderer ?? 'unknown' } : { gpu: false, renderer: 'SwiftShader' };
    })();
    paths.set(binary, found);
  }
  return found;
}

/** A draw path as a report says it: "the GPU (…)" or "the CPU (SwiftShader)". */
export const describePath = (path: DrawPath): string => `${path.gpu ? 'the GPU' : 'the CPU'} (${path.renderer})`;

/** A stage in Chrome: a frame as a PNG, with a box outlined in red where the person marked it (preview/pick.ts). */
export type ChromeStage = PhotoStage & {
  png(t: number, box?: Box): Promise<Buffer>;
  /** The project's own files the page was given (`/project/…`), relative to it: what the film fetched as it ran. */
  served: ReadonlySet<string>;
};

/**
 * A Chrome for plugin pages (docs/tech/plugins.md, "The host in oms"): on the CPU, not driven, its network shut as a
 * film's is; sandboxed where the host allows. Closed by `close`, asked and then killed.
 */
export async function openChrome(binary: string, profile: string): Promise<{ pipe: Pipe; close(): Promise<void> }> {
  let sandbox = sandboxWanted();
  let started: { child: ChildProcess; pipe: Pipe };
  try {
    started = await start(binary, profile, sandbox, false, false);
  } catch (error) {
    if (!sandbox || process.env.OMS_CHROME_SANDBOX === '1' || !/sandbox|namespace/i.test(String(error))) throw error;
    sandbox = false;
    started = await start(binary, profile, sandbox, false, false);
  }
  if (!sandbox) warnUnsandboxed();
  const { child, pipe } = started;
  return {
    pipe,
    close: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const gone = new Promise((done) => child.once('exit', done));
      const kill = setTimeout(() => child.kill('SIGKILL'), 5000);
      void pipe.send('Browser.close').catch(() => {});
      await gone;
      clearTimeout(kill);
    },
  };
}

async function openIn(binary: string, dir: string, output: string, studio: string, profile: string, driven: boolean, version: number, seeks: string): Promise<ChromeStage> {
  const path = await drawPath(binary);
  let sandbox = sandboxWanted();
  let started: { child: ChildProcess; pipe: Pipe };
  try {
    started = await start(binary, profile, sandbox, driven, path.gpu);
  } catch (error) {
    // The sandbox needs kernel features a host may not have; HyperFrames retries without it the same way.
    if (!sandbox || process.env.OMS_CHROME_SANDBOX === '1' || !/sandbox|namespace/i.test(String(error))) throw error;
    sandbox = false;
    started = await start(binary, profile, sandbox, driven, path.gpu);
  }
  if (!sandbox) warnUnsandboxed();
  const { child, pipe } = started;
  // Chrome starts its GPU process again when it crashes, and the page can then hand back the picture it drew last for
  // every frame asked of it: an export that seemed to finish, its film frozen. Nothing it draws after a crash is taken.
  let crashed = '';
  let heard = '';
  child.stderr!.on('data', (data: Buffer) => {
    heard = (heard + data.toString()).slice(-400);
    crashed ||= gpuCrash(heard) ?? '';
  });
  const trusted = () => {
    if (crashed) throw new Error(`Chrome's GPU process crashed while it drew the film (${crashed}), so its frames since cannot be trusted.`);
  };
  // Closed even when it no longer answers (a stage stuck on a frame, an export cancelled): asked, then killed 5 s on.
  const close = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise((done) => child.once('exit', done));
    const kill = setTimeout(() => child.kill('SIGKILL'), 5000);
    void pipe.send('Browser.close').catch(() => {});
    await gone;
    clearTimeout(kill);
  };
  try {
    const { targetId } = await pipe.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', ...(driven ? { enableBeginFrameControl: true } : {}) });
    const { sessionId } = await pipe.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    // A window the film opens is closed as it appears: it would not be held to the film's files.
    await pipe.send('Target.setDiscoverTargets', { discover: true });
    pipe.on((message) => {
      const info = message.params?.targetInfo as { targetId: string; openerId?: string } | undefined;
      if (message.method === 'Target.targetCreated' && info?.openerId) void pipe.send('Target.closeTarget', { targetId: info.targetId }).catch(() => {});
    });
    // Every request the page makes is answered here: the film's files on its origin, nothing anywhere else. Each answer
    // is one DevTools message, which Chrome drops (closing the pipe) much over 100 MB: a clip is asked for in ranges.
    const served = new Set<string>();
    pipe.on((message) => {
      if (message.method !== 'Fetch.requestPaused' || message.sessionId !== sessionId) return;
      const { requestId, request } = message.params as { requestId: string; request: { url: string; headers?: Record<string, string> } };
      void (async () => {
        const url = new URL(request.url);
        if (url.origin !== ORIGIN) return pipe.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId);
        const header = Object.entries(request.headers ?? {}).find(([name]) => name.toLowerCase() === 'range')?.[1];
        const found = await filmFile(dir, output, studio, url.pathname, { range: header, seeks });
        if (found && url.pathname.startsWith(PROJECT)) served.add(posix.normalize(decodeURIComponent(url.pathname.slice(PROJECT.length))));
        const body = Buffer.from(found?.body ?? 'Not found');
        const range = found?.part;
        return pipe.send('Fetch.fulfillRequest', {
          requestId,
          responseCode: range ? 206 : found ? 200 : 404,
          responseHeaders: [
            { name: 'content-type', value: found?.type ?? 'text/plain' },
            { name: 'content-security-policy', value: filmPolicy(ORIGIN) },
            { name: 'cache-control', value: 'no-store' },
            { name: 'access-control-allow-origin', value: '*' },
            { name: 'access-control-expose-headers', value: 'content-range' },
            ...(range ? [{ name: 'content-range', value: `bytes ${range.first}-${range.last}/${range.size}` }] : []),
          ],
          body: body.toString('base64'),
        }, sessionId);
      })().catch(() => pipe.send('Fetch.failRequest', { requestId, errorReason: 'Failed' }, sessionId).catch(() => {}));
    });
    await pipe.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);

    const evaluate = async <T>(expression: string): Promise<T> => {
      const reply = await pipe.send<{ result: { value?: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>(
        'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
      return reply.result.value as T;
    };
    const failed = () => evaluate<string | null>('window.__omsError ?? null');

    await pipe.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }, sessionId);
    await timeout(pipe.send('Page.navigate', { url: `${ORIGIN}/?render=1&v=${version}` }, sessionId), 'Loading the film');
    const film = await timeout(
      (async () => {
        for (;;) {
          const error = await failed();
          if (error) throw new FilmError(error);
          const info = await evaluate<FilmInfo | null>('window.__oms ? (({seek, moving, assets, ...film}) => film)(window.__oms) : null');
          if (info) return info;
          await new Promise((done) => setTimeout(done, 50));
        }
      })(),
      'Starting the film',
    );
    await pipe.send('Emulation.setDeviceMetricsOverride', { width: film.width, height: film.height, deviceScaleFactor: 1, mobile: false }, sessionId);
    await evaluate('document.fonts.ready.then(() => true)');
    // Driven, each frame is one begin frame at the film's rate, in the browser's clock (CLOCK_MONOTONIC, as Node's
    // hrtime): a frame that changed nothing comes back without a picture, and is asked for again.
    let ticks = Number(process.hrtime.bigint() / 1_000_000n);
    let interval = 1000 / film.fps;
    const beginFrame = async (screenshot: boolean): Promise<Buffer | null> => {
      for (let attempt = 0; attempt < 5; attempt++) {
        ticks += interval;
        const drawn = await pipe.send<{ screenshotData?: string }>('HeadlessExperimental.beginFrame', {
          frameTimeTicks: ticks,
          interval,
          ...(screenshot ? { screenshot: { format: 'png', optimizeForSpeed: true } } : {}),
        }, sessionId);
        if (!screenshot) return null;
        if (drawn.screenshotData) return Buffer.from(drawn.screenshotData, 'base64');
      }
      throw new Error('Chrome drew no frame in five begin frames.');
    };
    /**
     * Moves the page to `t`. Driven, the page draws only the frames it is asked for, and a clip (footage.tsx) reaches
     * its frame only in drawn ones: while the page says a clip is on its way to its frame, frames are drawn for it,
     * unphotographed, until the seek settles, Chrome fails, or the frame's time is up. A film without a clip draws none
     * extra; undriven, the page draws on its own.
     */
    const seekTo = async (t: number): Promise<string | null> => {
      const moved = evaluate<string | null>(seekScript(t));
      if (!driven) return moved;
      let settled = false;
      moved.then(() => (settled = true), () => (settled = true));
      const until = Date.now() + FRAME_MS;
      try {
        while (!settled && Date.now() < until) {
          if (await evaluate<boolean>('window.__oms.moving()')) await beginFrame(false);
          else await new Promise((done) => setTimeout(done, 2));
        }
      } catch {
        // Chrome failed or closed: the seek's own result says so.
      }
      return moved;
    };
    if (driven) {
      // Warmed up: the page's load drawn and let go, then one frame of the film itself, also let go. Without the second,
      // the first frame asked for came back as the page was before its seek.
      await timeout(beginFrame(false), 'Drawing the first frame');
      const error = await timeout(seekTo(0), 'The frame at 0 s');
      if (error) throw new FilmError(error);
      await timeout(beginFrame(true), 'Drawing the first frame');
    }
    return {
      film,
      served,
      crashed: () => crashed !== '',
      inspect: () => timeout(evaluate<Inspection>(inspectScript), 'Inspecting the frame'),
      async setOutput({ width, height, fps }) {
        interval = 1000 / fps;
        if (width === film.width && height === film.height) return;
        // Keep the layout in film pixels. Density gives type and vector art real detail at larger export sizes.
        await pipe.send('Emulation.setDeviceMetricsOverride', {
          width: film.width, height: film.height, mobile: false,
          deviceScaleFactor: Math.max(width / film.width, height / film.height),
        }, sessionId);
      },
      async png(t: number, box?: Box) {
        // A seek that fails after the GPU process crashed failed for the crash (its video decoder went with it): said so.
        const error = await timeout(seekTo(t), `The frame at ${t.toFixed(2)} s`).catch((failed: unknown) => {
          trusted();
          throw failed;
        });
        if (error) {
          trusted();
          throw new FilmError(error);
        }
        if (box) await evaluate(`window.__omsMark?.(${JSON.stringify(box)})`);
        try {
          return await photograph(t);
        } finally {
          if (box) await evaluate('window.__omsMark?.(null)');
        }
      },
      close,
    };
    // Driven, the frame comes back with the begin frame that draws it; otherwise DevTools' screenshot waits for a frame
    // drawn from the page as it is now.
    async function photograph(t: number): Promise<Buffer> {
      trusted();
      const shot = driven
        ? (await timeout(beginFrame(true), `Photographing the frame at ${t.toFixed(2)} s`))!
        : Buffer.from((await timeout(
          pipe.send<{ data: string }>('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, sessionId),
          `Photographing the frame at ${t.toFixed(2)} s`,
        )).data, 'base64');
      trusted();
      return shot;
    }
  } catch (error) {
    await close();
    throw error;
  }
}
