// The Studio's plugin host (ADR 0028, docs/tech/plugins.md): each code plugin runs, from its first call until it is
// idle, in a hidden sandboxed page of its own (a protocol, one page a provider), in a session of its own, on the
// oms-plugin: scheme that serves only the Studio's page script and the plugin's folder. Every request the page makes is
// made here: HTTP(S) is proxied through the gate (its hosts, its key while a call holds it, the links they answered
// with), sockets are opened here and relayed, and anything else is cancelled before it leaves the session.

import { BrowserWindow, MessageChannelMain, net, session, type Session } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CodeManifest, HostMessage } from '../../shared/plugin';
import { Bridge, pageName, type Access, type CallOptions, type HostSocket, type PluginHost } from './bridge';
import { Gate } from './gate';
import { pluginFile } from './registry';

export const PLUGIN_SCHEME = 'oms-plugin';

/** How long a page lives after its last call. */
const IDLE_MS = 60_000;
/** A plugin whose pages crash this often within a minute is left off until the Studio restarts. */
const CRASHES = 3;

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
/**
 * What the page's request carries that the service is not sent: the host speaks for it. Anthropic's SDK, run in a
 * page, marks its requests as a browser's; the service is reached from the main process, as it was before plugins.
 */
const DROPPED = new Set(['origin', 'referer', 'cookie', 'host', 'content-length', 'anthropic-dangerous-direct-browser-access']);

const pageOrigin = (plugin: CodeManifest) => `${PLUGIN_SCHEME}://${plugin.kind}.${plugin.id}`;

/** The page: only the Studio's script, which imports the plugin's code. */
const PAGE = '<!doctype html><meta charset="utf-8"><title>Plugin</title><script type="module" src="host.js"></script>';

interface Page {
  win: BrowserWindow;
  bridge: Bridge;
  gate: Gate;
  idle: ReturnType<typeof setTimeout> | null;
  /** Closed by the host (idle, Quit): its page going away then is no crash. */
  closed: boolean;
}

export class ElectronPluginHost implements PluginHost {
  private readonly pages = new Map<string, Promise<Page>>();
  private readonly sessions = new Set<string>();
  /** Each page's gate, by page: a page opened again after it idled has a new one, which its session's handlers ask. */
  private readonly gates = new Map<string, Gate>();
  /** When each plugin's pages crashed, by plugin. */
  private readonly crashes = new Map<string, number[]>();

  constructor(
    /** Where host.js is: resources/plugins/. */
    private readonly scripts: string,
    /** Where the Studio says what happened to a plugin's page (main.log). */
    private readonly log: (line: string) => void,
    /** How a request the gate allows is made: the network, or scripts/test-plugins.mjs's fake service. */
    private readonly send: (url: string, init: RequestInit) => Promise<Response> = (url, init) =>
      net.fetch(url, { ...init, bypassCustomProtocolHandlers: true } as RequestInit & { bypassCustomProtocolHandlers: boolean }),
    private readonly openSocket: (url: string, headers: Record<string, string>) => HostSocket = nodeSocket,
  ) {}

  async call(plugin: CodeManifest, method: string, args: unknown[], access: Access, deadlineMs: number, options?: CallOptions): Promise<unknown> {
    const recent = (this.crashes.get(`${plugin.kind}:${plugin.id}`) ?? []).filter((t) => Date.now() - t < 60_000);
    if (recent.length >= CRASHES) throw new Error(`${plugin.name} stopped too often and is off until the Studio restarts.`);
    const name = pageName(plugin, access);
    const page = await this.page(plugin, name, access);
    const release = page.gate.hold(access.key);
    if (page.idle) clearTimeout(page.idle);
    page.idle = null;
    try {
      return await page.bridge.call(method, args, deadlineMs, options);
    } finally {
      release();
      if (!page.bridge.busy) page.idle = setTimeout(() => this.close(name), IDLE_MS);
    }
  }

  /** Closes every page: on Quit. */
  closeAll(): void {
    for (const name of [...this.pages.keys()]) this.close(name);
  }

  private close(name: string): void {
    const page = this.pages.get(name);
    this.pages.delete(name);
    void page?.then(
      (p) => {
        p.closed = true;
        if (p.idle) clearTimeout(p.idle);
        p.bridge.fail(new Error('The plugin was closed.'));
        if (!p.win.isDestroyed()) p.win.destroy();
      },
      () => {},
    );
  }

  private page(plugin: CodeManifest, name: string, access: Access): Promise<Page> {
    let page = this.pages.get(name);
    if (!page) {
      const opening = this.open(plugin, name, new Gate(plugin, access.provider?.origin));
      page = opening;
      this.pages.set(name, opening);
      opening.catch(() => {
        if (this.pages.get(name) === opening) this.pages.delete(name);
      });
    }
    return page;
  }

  private async open(plugin: CodeManifest, name: string, gate: Gate): Promise<Page> {
    const ses = this.session(plugin, name, gate);
    const win = new BrowserWindow({
      show: false,
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, preload: join(__dirname, '../preload/plugin.js'), spellcheck: false },
    });
    // Nowhere else: no navigation, no window, no permission.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.on('will-frame-navigate', (event) => {
      if (!event.url.startsWith(`${pageOrigin(plugin)}/`)) event.preventDefault();
    });
    const { port1, port2 } = new MessageChannelMain();
    const bridge = new Bridge(plugin.name, { send: (message: HostMessage) => port1.postMessage(message) }, gate, this.openSocket);
    port1.on('message', (event) => bridge.receive(event.data));
    port1.start();
    const page: Page = { win, bridge, gate, idle: null, closed: false };
    const gone = (why: string) => {
      if (page.closed) return;
      page.closed = true;
      this.log(`plugin ${name}: ${why}`);
      const kind = `${plugin.kind}:${plugin.id}`;
      this.crashes.set(kind, [...(this.crashes.get(kind) ?? []), Date.now()]);
      bridge.fail(new Error(`${plugin.name} stopped: ${why}`));
      // Only this page: by now another may be opening in its place.
      void this.pages.get(name)?.then((current) => current === page && this.pages.delete(name), () => {});
      if (!win.isDestroyed()) win.destroy();
    };
    // What the page says went wrong (its script failing to load, a plugin's own error) is the Studio's log's.
    win.webContents.on('console-message', (event) => {
      if (event.level === 'error') this.log(`plugin ${name}: ${event.message.slice(0, 500)}`);
    });
    win.webContents.on('render-process-gone', (_event, details) => gone(details.reason));
    win.webContents.on('unresponsive', () => gone('it stopped answering'));
    try {
      await win.loadURL(`${pageOrigin(plugin)}/?main=${encodeURIComponent(plugin.main)}`);
      win.webContents.postMessage('oms-plugin-port', null, [port2]);
      await Promise.race([bridge.ready, new Promise((_, fail) => setTimeout(() => fail(new Error(`${plugin.name} did not start.`)), 15_000))]);
    } catch (error) {
      page.closed = true;
      if (!win.isDestroyed()) win.destroy();
      bridge.fail(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
    return page;
  }

  /** The page's own session: its files on oms-plugin:, its HTTP(S) through its gate, nothing else. Set up once. */
  private session(plugin: CodeManifest, name: string, gate: Gate): Session {
    const ses = session.fromPartition(`plugin:${name}`, { cache: false });
    this.gates.set(name, gate);
    if (this.sessions.has(name)) return ses;
    this.sessions.add(name);
    const current = () => this.gates.get(name)!;
    const origin = pageOrigin(plugin);
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    // The floor: whatever the handlers below would do, a request that is not the page's own or one the gate allows
    // never starts.
    ses.webRequest.onBeforeRequest((details, callback) => {
      const own = details.url === origin || details.url.startsWith(`${origin}/`);
      const ok = own || (/^https?:\/\//.test(details.url) && current().permits(details.method, details.url));
      if (!ok) this.log(`plugin ${name}: refused ${details.resourceType} to ${redact(details.url)}`);
      callback({ cancel: !ok });
    });
    ses.protocol.handle(PLUGIN_SCHEME, async (request) => {
      const url = new URL(request.url);
      if (`${url.protocol}//${url.host}` !== origin) return new Response('Not found', { status: 404 });
      const policy = `default-src 'none'; script-src ${origin}; connect-src https: http:; base-uri 'none'; form-action 'none'`;
      if (url.pathname === '/') return new Response(PAGE, { headers: { 'content-type': 'text/html', 'content-security-policy': policy } });
      const file = url.pathname === '/host.js' ? join(this.scripts, 'host.js') : await pluginFile(plugin, decodeURIComponent(url.pathname.slice(1)));
      if (!file || !/\.(js|json)$/.test(file)) return new Response('Not found', { status: 404 });
      try {
        return new Response(await readFile(file), { headers: { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'application/json', 'content-security-policy': policy } });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    });
    const proxy = (request: Request) => this.proxy(current(), request);
    ses.protocol.handle('https', proxy);
    ses.protocol.handle('http', proxy);
    return ses;
  }

  /** One request of a page's, made here if its gate allows it: the key added, the answer handed back as it comes. */
  private async proxy(gate: Gate, request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const decision = gate.decide(request.method, request.url);
    if (!decision.allow) return new Response('The Studio does not let this plugin reach that address.', { status: 403, headers: CORS });
    const headers = new Headers();
    request.headers.forEach((value, header) => {
      if (!DROPPED.has(header.toLowerCase())) headers.set(header, value);
    });
    // The credential's header is the host's alone: whatever the page put there (a placeholder) goes.
    headers.delete(gate.plugin.credential.header);
    for (const [header, value] of Object.entries(decision.headers)) headers.set(header, value);
    let response: Response;
    try {
      // A streamed body is sent as it comes, and an answer handed back as it comes (a model's streamed reply).
      response = await this.send(request.url, { method: request.method, headers, body: request.body, duplex: 'half', redirect: 'manual', signal: request.signal } as RequestInit);
    } catch {
      // Not reached: the page's fetch fails as the network's would, which a protocol words as "could not be reached".
      return Response.error();
    }
    const out = new Headers(response.headers);
    for (const [header, value] of Object.entries(CORS)) out.set(header, value);
    out.delete('set-cookie');
    // A redirect is not followed for the page: it would leave the gate.
    if (response.status >= 300 && response.status < 400) return new Response(`The service redirected to ${redact(response.headers.get('location') ?? '')}.`, { status: 502, headers: CORS });
    const type = response.headers.get('content-type') ?? '';
    if (/json|text\/plain/.test(type) && !/event-stream/.test(type)) {
      const text = await response.text();
      gate.answered(request.url, text);
      return new Response(text, { status: response.status, headers: out });
    }
    return new Response(response.body, { status: response.status, headers: out });
  }
}

/** A socket opened here, as `voice.ts` opened Azure's before plugins: Node's WebSocket with the key in its handshake. */
function nodeSocket(url: string, headers: Record<string, string>): HostSocket {
  const Socket = WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => HostSocket;
  return new Socket(url, { headers });
}

/** An address as a log may hold it: its origin and path, never its query (which may carry a link's signature). */
function redact(address: string): string {
  try {
    const url = new URL(address);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '(not an address)';
  }
}
