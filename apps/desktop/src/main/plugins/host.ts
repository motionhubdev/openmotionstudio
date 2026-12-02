// The Studio's plugin host (ADR 0028, docs/tech/plugins.md): each code plugin runs, from its first call until it is
// idle, in a hidden sandboxed page of its own, in a session of its own, on the oms-plugin: scheme that serves only the
// Studio's page script and the plugin's folder. Every request the page makes is made here: HTTPS is proxied through the
// gate (its hosts, its key while a call holds it, the links they answered with), sockets are opened here and relayed,
// and anything else is cancelled before it leaves the session.

import { BrowserWindow, MessageChannelMain, net, session, type Session } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HostMessage, VoiceManifest } from '../../../../../plugins/sdk/plugin';
import { Bridge, type HostSocket, type PluginHost } from './bridge';
import { Gate } from './gate';
import { pluginBytes } from './registry';

export const PLUGIN_SCHEME = 'oms-plugin';

/** How long a page lives after its last call. */
const IDLE_MS = 60_000;
/** A plugin whose page crashes this often within a minute is left off until the Studio restarts. */
const CRASHES = 3;

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
/** What the page's request carries that the vendor is not sent: the host speaks for it. */
const DROPPED = new Set(['origin', 'referer', 'cookie', 'host', 'content-length']);

const pageOrigin = (plugin: VoiceManifest) => `${PLUGIN_SCHEME}://${plugin.kind}.${plugin.id}`;

/** The page: only the Studio's script, which imports the plugin's code. */
const PAGE = '<!doctype html><meta charset="utf-8"><title>Plugin</title><script type="module" src="host.js"></script>';

interface Page {
  win: BrowserWindow;
  bridge: Bridge;
  idle: ReturnType<typeof setTimeout> | null;
  /** Closed by the host (idle, Quit): its page going away then is no crash. */
  closed: boolean;
}

export class ElectronPluginHost implements PluginHost {
  private readonly pages = new Map<string, Promise<Page>>();
  private readonly gates = new Map<string, Gate>();
  private readonly sessions = new Set<string>();
  private readonly crashes = new Map<string, number[]>();

  constructor(
    /** Where host.js is: resources/plugins/. */
    private readonly scripts: string,
    /** Where the Studio says what happened to a plugin's page (main.log). */
    private readonly log: (line: string) => void,
    /** How a request the gate allows is made: the network, or scripts/test-plugins.mjs's fake vendor. */
    private readonly send: (url: string, init: RequestInit) => Promise<Response> = (url, init) =>
      net.fetch(url, { ...init, bypassCustomProtocolHandlers: true } as RequestInit & { bypassCustomProtocolHandlers: boolean }),
    private readonly openSocket: (url: string, headers: Record<string, string>) => HostSocket = nodeSocket,
  ) {}

  async call(plugin: VoiceManifest, method: string, args: unknown[], key: string, deadlineMs: number): Promise<unknown> {
    const name = `${plugin.kind}:${plugin.id}`;
    const recent = (this.crashes.get(name) ?? []).filter((t) => Date.now() - t < 60_000);
    if (recent.length >= CRASHES) throw new Error(`${plugin.name} stopped too often and is off until the Studio restarts.`);
    const release = this.gate(plugin).hold(key);
    try {
      const page = await this.page(plugin);
      if (page.idle) clearTimeout(page.idle);
      page.idle = null;
      try {
        return await page.bridge.call(method, args, deadlineMs);
      } finally {
        if (!page.bridge.busy) page.idle = setTimeout(() => this.close(name), IDLE_MS);
      }
    } finally {
      release();
    }
  }

  /** Closes every page: on Quit. */
  closeAll(): void {
    for (const name of [...this.pages.keys()]) this.close(name);
  }

  private gate(plugin: VoiceManifest): Gate {
    const name = `${plugin.kind}:${plugin.id}`;
    let gate = this.gates.get(name);
    if (!gate) this.gates.set(name, (gate = new Gate(plugin)));
    return gate;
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

  private page(plugin: VoiceManifest): Promise<Page> {
    const name = `${plugin.kind}:${plugin.id}`;
    let page = this.pages.get(name);
    if (!page) {
      const opening = this.open(plugin, name);
      page = opening;
      this.pages.set(name, opening);
      opening.catch(() => {
        if (this.pages.get(name) === opening) this.pages.delete(name);
      });
    }
    return page;
  }

  private async open(plugin: VoiceManifest, name: string): Promise<Page> {
    const ses = this.session(plugin, name);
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
    const bridge = new Bridge(plugin.name, { send: (message: HostMessage) => port1.postMessage(message) }, this.gate(plugin), this.openSocket);
    port1.on('message', (event) => bridge.receive(event.data));
    port1.start();
    const page: Page = { win, bridge, idle: null, closed: false };
    const gone = (why: string) => {
      if (page.closed) return;
      page.closed = true;
      this.log(`plugin ${name}: ${why}`);
      this.crashes.set(name, [...(this.crashes.get(name) ?? []), Date.now()]);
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

  /** The plugin's own session: its files on oms-plugin:, its HTTPS through the gate, nothing else. Set up once. */
  private session(plugin: VoiceManifest, name: string): Session {
    const ses = session.fromPartition(`plugin:${name}`, { cache: false });
    if (this.sessions.has(name)) return ses;
    this.sessions.add(name);
    const gate = this.gate(plugin);
    const origin = pageOrigin(plugin);
    ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    ses.setPermissionCheckHandler(() => false);
    // The floor: whatever the handlers below would do, a request that is not the page's own or one the gate allows
    // never starts.
    ses.webRequest.onBeforeRequest((details, callback) => {
      const own = details.url === origin || details.url.startsWith(`${origin}/`);
      const ok = own || (details.url.startsWith('https://') && gate.permits(details.method, details.url));
      if (!ok) this.log(`plugin ${name}: refused ${details.resourceType} to ${redact(details.url)}`);
      callback({ cancel: !ok });
    });
    ses.protocol.handle(PLUGIN_SCHEME, async (request) => {
      const url = new URL(request.url);
      if (`${url.protocol}//${url.host}` !== origin) return new Response('Not found', { status: 404 });
      const policy = `default-src 'none'; script-src ${origin}; connect-src https:; base-uri 'none'; form-action 'none'`;
      if (url.pathname === '/') return new Response(PAGE, { headers: { 'content-type': 'text/html', 'content-security-policy': policy } });
      // The Studio's own script from its resources; the plugin's files as they were read and checked, from memory.
      const name = decodeURIComponent(url.pathname.slice(1));
      const bytes = name === 'host.js' ? await readFile(join(this.scripts, 'host.js')).catch(() => null) : pluginBytes(plugin, name);
      if (!bytes || !/\.(js|json)$/.test(name)) return new Response('Not found', { status: 404 });
      return new Response(bytes, { headers: { 'content-type': name.endsWith('.js') ? 'text/javascript' : 'application/json', 'content-security-policy': policy } });
    });
    ses.protocol.handle('https', async (request) => {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      const decision = gate.decide(request.method, request.url);
      if (!decision.allow) return new Response('The Studio does not let this plugin reach that address.', { status: 403, headers: CORS });
      const headers = new Headers();
      request.headers.forEach((value, header) => {
        if (!DROPPED.has(header.toLowerCase())) headers.set(header, value);
      });
      // The credential's header is the host's alone: whatever the page put there goes.
      headers.delete(plugin.credential.header);
      for (const [header, value] of Object.entries(decision.headers)) headers.set(header, value);
      let response: Response;
      try {
        // A streamed body is sent as it comes.
        response = await this.send(request.url, { method: request.method, headers, body: request.body, duplex: 'half', redirect: 'manual' } as RequestInit);
      } catch {
        // Not reached: the page's fetch fails as the network's would.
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
    });
    ses.protocol.handle('http', () => new Response('The Studio does not let a plugin use plain HTTP.', { status: 403, headers: CORS }));
    return ses;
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
