// oms's plugin host (docs/tech/plugins.md, "The host in oms"): oms has no Electron, so a plugin's page runs in the
// headless Chrome it already draws films in, with the network shut as a film's is. Every request the page makes is
// paused by the DevTools protocol's Fetch domain and answered here: its own files, or, through the gate, the request
// made from Node with the key and the whole answer handed back. Sockets are opened here and relayed; a page's own
// WebSocket reaches nothing, the network being shut. The bridge runs over a DevTools binding.

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostMessage, VoiceManifest } from '../../../../../plugins/sdk/plugin';
import { openChrome, type Pipe } from '../film/chrome';
import { Bridge, type HostSocket, type PluginHost } from './bridge';
import { Gate } from './gate';
import { pluginBytes } from './registry';

/** How long Chrome is kept after the last call: oms runs one command, and waits for nothing it left open. */
const IDLE_MS = 5_000;
const CORS = [
  { name: 'access-control-allow-origin', value: '*' },
  { name: 'access-control-allow-headers', value: '*' },
  { name: 'access-control-allow-methods', value: '*' },
];
const DROPPED = new Set(['origin', 'referer', 'cookie', 'host', 'content-length']);

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

interface Paused {
  requestId: string;
  request: { url: string; method: string; headers: Record<string, string>; postData?: string; postDataEntries?: { bytes?: string }[] };
}

const pageOrigin = (plugin: VoiceManifest) => `https://${plugin.id}.${plugin.kind}.plugin.invalid`;

export class ChromePluginHost implements PluginHost {
  private chrome: Promise<{ pipe: Pipe; close(): Promise<void>; profile: string }> | null = null;
  private readonly pages = new Map<string, Promise<Bridge>>();
  private readonly gates = new Map<string, Gate>();
  private idle: ReturnType<typeof setTimeout> | null = null;
  private calls = 0;

  constructor(
    private readonly binary: () => Promise<string>,
    /** Where host.js is: resources/plugins/. */
    private readonly scripts: string,
    private readonly send: Fetcher = (url, init) => fetch(url, init),
    private readonly openSocket: (url: string, headers: Record<string, string>) => HostSocket = (url, headers) =>
      new (WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => HostSocket)(url, { headers }),
  ) {}

  async call(plugin: VoiceManifest, method: string, args: unknown[], key: string, deadlineMs: number): Promise<unknown> {
    if (this.idle) clearTimeout(this.idle);
    this.calls++;
    const release = this.gate(plugin).hold(key);
    try {
      return await (await this.page(plugin)).call(method, args, deadlineMs);
    } finally {
      release();
      if (--this.calls === 0) {
        this.idle = setTimeout(() => void this.close(), IDLE_MS);
        this.idle.unref?.();
      }
    }
  }

  /** Closes Chrome and its profile; the next call opens it again. */
  async close(): Promise<void> {
    const chrome = this.chrome;
    this.chrome = null;
    for (const page of this.pages.values()) void page.then((b) => b.fail(new Error('The plugin was closed.')), () => {});
    this.pages.clear();
    if (!chrome) return;
    const { close, profile } = await chrome.catch(() => ({ close: async () => {}, profile: '' }));
    await close();
    if (profile) await rm(profile, { recursive: true, force: true }).catch(() => {});
  }

  private gate(plugin: VoiceManifest): Gate {
    const name = `${plugin.kind}:${plugin.id}`;
    let gate = this.gates.get(name);
    if (!gate) this.gates.set(name, (gate = new Gate(plugin)));
    return gate;
  }

  private browser() {
    this.chrome ??= (async () => {
      const profile = await mkdtemp(join(tmpdir(), 'oms-plugins-'));
      const opened = await openChrome(await this.binary(), profile);
      return { ...opened, profile };
    })();
    this.chrome.catch(() => (this.chrome = null));
    return this.chrome;
  }

  private page(plugin: VoiceManifest): Promise<Bridge> {
    const name = `${plugin.kind}:${plugin.id}`;
    let page = this.pages.get(name);
    if (!page) {
      page = this.open(plugin);
      this.pages.set(name, page);
      page.catch(() => this.pages.delete(name));
    }
    return page;
  }

  private async open(plugin: VoiceManifest): Promise<Bridge> {
    const { pipe } = await this.browser();
    const gate = this.gate(plugin);
    const origin = pageOrigin(plugin);
    const { targetId } = await pipe.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await pipe.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    const bridge = new Bridge(
      plugin.name,
      { send: (message: HostMessage) => void pipe.send('Runtime.evaluate', { expression: `window.omsReceive(${JSON.stringify(message)})` }, sessionId).catch(() => {}) },
      gate,
      this.openSocket,
    );
    pipe.on((message) => {
      if (message.sessionId !== sessionId) return;
      if (message.method === 'Runtime.bindingCalled' && message.params?.name === 'omsSend') bridge.receive(message.params.payload);
      else if (message.method === 'Inspector.targetCrashed') {
        bridge.fail(new Error(`${plugin.name} stopped: its page crashed.`));
        // The next call opens it again.
        this.pages.delete(`${plugin.kind}:${plugin.id}`);
      }
      else if (message.method === 'Fetch.requestPaused') void this.answer(pipe, sessionId, plugin, gate, origin, message.params as unknown as Paused);
    });
    await pipe.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
    await pipe.send('Runtime.enable', {}, sessionId);
    await pipe.send('Inspector.enable', {}, sessionId);
    await pipe.send('Runtime.addBinding', { name: 'omsSend' }, sessionId);
    await pipe.send('Page.navigate', { url: `${origin}/?main=${encodeURIComponent(plugin.main)}` }, sessionId);
    await Promise.race([bridge.ready, new Promise((_, fail) => setTimeout(() => fail(new Error(`${plugin.name} did not start.`)), 15_000).unref?.())]);
    return bridge;
  }

  /** One request of the page's, answered: its files, a preflight, or through the gate; anything else fails. */
  private async answer(pipe: Pipe, sessionId: string, plugin: VoiceManifest, gate: Gate, origin: string, { requestId, request }: Paused): Promise<void> {
    const fulfil = (responseCode: number, headers: { name: string; value: string }[], body: Uint8Array | string) =>
      pipe.send('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [...headers, ...CORS], body: Buffer.from(body).toString('base64') }, sessionId);
    try {
      const url = new URL(request.url);
      if (url.origin === origin) {
        const policy = { name: 'content-security-policy', value: `default-src 'none'; script-src ${origin}; connect-src https:; base-uri 'none'; form-action 'none'` };
        if (url.pathname === '/') return void (await fulfil(200, [{ name: 'content-type', value: 'text/html' }, policy], '<!doctype html><meta charset="utf-8"><title>Plugin</title><script type="module" src="host.js"></script>'));
        // oms's own script from its package; the plugin's files as they were read, from memory.
        const name = decodeURIComponent(url.pathname.slice(1));
        const bytes = name === 'host.js' ? await readFile(join(this.scripts, 'host.js')).catch(() => null) : pluginBytes(plugin, name);
        if (!bytes || !/\.(js|json)$/.test(name)) return void (await fulfil(404, [], 'Not found'));
        return void (await fulfil(200, [{ name: 'content-type', value: name.endsWith('.js') ? 'text/javascript' : 'application/json' }, policy], bytes));
      }
      if (request.method === 'OPTIONS') return void (await fulfil(204, [], ''));
      const decision = gate.decide(request.method, request.url);
      if (!decision.allow) return void (await pipe.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId));
      // The credential's header is the host's alone: whatever the page put there goes.
      const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !DROPPED.has(name.toLowerCase()) && name.toLowerCase() !== plugin.credential.header.toLowerCase()));
      const body = request.postDataEntries?.length
        ? Buffer.concat(request.postDataEntries.map((e) => Buffer.from(e.bytes ?? '', 'base64')))
        : request.postData !== undefined
          ? Buffer.from(request.postData)
          : undefined;
      const response = await this.send(request.url, { method: request.method, headers: { ...headers, ...decision.headers }, body, redirect: 'manual' });
      if (response.status >= 300 && response.status < 400) return void (await fulfil(502, [], 'The service redirected elsewhere.'));
      const bytes = new Uint8Array(await response.arrayBuffer());
      const type = response.headers.get('content-type') ?? '';
      if (/json|text\/plain/.test(type)) gate.answered(request.url, new TextDecoder().decode(bytes));
      const kept = [...response.headers].filter(([name]) => !/^(access-control-|set-cookie$|content-encoding$|content-length$|transfer-encoding$)/i.test(name)).map(([name, value]) => ({ name, value }));
      await fulfil(response.status, kept, bytes);
    } catch {
      await pipe.send('Fetch.failRequest', { requestId, errorReason: 'Failed' }, sessionId).catch(() => {});
    }
  }
}
