// The host's end of a plugin page's one port (docs/tech/plugins.md, "The bridge"): calls out with their deadlines,
// answers and errors in, every message checked before anything uses it, and the sockets a plugin asks for opened by
// the host (through the gate) and relayed. The same for Electron's MessagePort and oms's DevTools binding.

import { pack, unpack, type HostMessage, type PageMessage, type VoiceManifest } from '../../../../../plugins/sdk/plugin';
import type { Gate } from './gate';

/** How a host reaches its page: a message out, and each message in handed to `receive`. */
export interface Transport {
  send(message: HostMessage): void;
}

/** A socket the host opened, as Node's WebSocket is. */
export interface HostSocket {
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  send(data: string): void;
  close(): void;
}

export type OpenSocket = (url: string, headers: Record<string, string>) => HostSocket;

/** A plugin's code as a host runs it: one call, its key held for it. */
export interface PluginHost {
  call(plugin: VoiceManifest, method: string, args: unknown[], key: string, deadlineMs: number): Promise<unknown>;
}

/** The longest message a page may send, in characters: a 50 MB clip as base64 and room around it. */
const MAX_MESSAGE = 70 * 1024 * 1024;

export class Bridge {
  private next = 0;
  private readonly pending = new Map<number, { done(value: unknown): void; fail(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private readonly sockets = new Map<number, HostSocket>();
  private broken: Error | null = null;
  readonly ready: Promise<void>;
  private readied!: () => void;

  constructor(
    private readonly name: string,
    private readonly transport: Transport,
    private readonly gate: Gate,
    private readonly openSocket: OpenSocket,
  ) {
    this.ready = new Promise((done) => (this.readied = done));
  }

  call(method: string, args: unknown[], deadlineMs: number): Promise<unknown> {
    if (this.broken) return Promise.reject(this.broken);
    const id = ++this.next;
    return new Promise((done, fail) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        fail(new Error(`${this.name} did not answer in time.`));
      }, deadlineMs);
      this.pending.set(id, { done, fail, timer });
      this.transport.send({ t: 'call', id, method, args: pack(args) as unknown[] });
    });
  }

  /** Whether a call is waiting on the page. */
  get busy(): boolean {
    return this.pending.size > 0;
  }

  /** The page is gone: every call waiting on it fails with `error`, and its sockets close. */
  fail(error: Error): void {
    this.broken = error;
    for (const { fail, timer } of this.pending.values()) {
      clearTimeout(timer);
      fail(error);
    }
    this.pending.clear();
    for (const socket of this.sockets.values()) socket.close();
    this.sockets.clear();
  }

  /** A message from the page: checked, then acted on; one that is not a message the page may send breaks the bridge. */
  receive(raw: unknown): void {
    const message = this.checked(raw);
    if (!message) {
      this.fail(new Error(`${this.name} sent the Studio something it does not send.`));
      return;
    }
    switch (message.t) {
      case 'ready':
        this.readied();
        return;
      case 'result':
      case 'error': {
        const call = this.pending.get(message.id);
        if (!call) return;
        this.pending.delete(message.id);
        clearTimeout(call.timer);
        if (message.t === 'result') call.done(unpack(message.value));
        else call.fail(new Error(`${this.name}: ${message.message}`));
        return;
      }
      case 'socket-open':
        this.open(message.sid, message.url);
        return;
      case 'socket-send':
        this.sockets.get(message.sid)?.send(message.data);
        return;
      case 'socket-close':
        this.sockets.get(message.sid)?.close();
        this.sockets.delete(message.sid);
        return;
    }
  }

  private open(sid: number, url: string): void {
    const event = (e: HostMessage) => this.transport.send(e);
    const decision = this.gate.decide('GET', url);
    if (!decision.allow || !/^wss:\/\//.test(url) || this.sockets.has(sid)) {
      event({ t: 'socket', sid, event: 'error' });
      event({ t: 'socket', sid, event: 'close', code: 1008, reason: 'The Studio does not let this plugin reach that address.' });
      return;
    }
    let socket: HostSocket;
    try {
      socket = this.openSocket(url, decision.headers);
    } catch {
      event({ t: 'socket', sid, event: 'error' });
      event({ t: 'socket', sid, event: 'close', code: 1006, reason: 'The connection could not be opened.' });
      return;
    }
    socket.binaryType = 'arraybuffer';
    this.sockets.set(sid, socket);
    socket.onopen = () => event({ t: 'socket', sid, event: 'open' });
    socket.onmessage = ({ data }) => event({ t: 'socket', sid, event: 'message', data: typeof data === 'string' ? data : pack(data instanceof ArrayBuffer ? data : new Uint8Array(data as ArrayBuffer)) });
    socket.onerror = () => event({ t: 'socket', sid, event: 'error' });
    socket.onclose = ({ code, reason }) => {
      this.sockets.delete(sid);
      event({ t: 'socket', sid, event: 'close', code, reason });
    };
  }

  private checked(raw: unknown): PageMessage | null {
    const m = typeof raw === 'string' ? (raw.length <= MAX_MESSAGE ? safeJson(raw) : null) : raw;
    if (!m || typeof m !== 'object') return null;
    const message = m as Record<string, unknown>;
    const id = (key: string) => Number.isSafeInteger(message[key]) && (message[key] as number) > 0;
    switch (message.t) {
      case 'ready':
        return { t: 'ready' };
      case 'result':
        return id('id') ? { t: 'result', id: message.id as number, value: message.value } : null;
      case 'error':
        return id('id') && typeof message.message === 'string' ? { t: 'error', id: message.id as number, message: message.message.slice(0, 2000) } : null;
      case 'socket-open':
        return id('sid') && typeof message.url === 'string' && message.url.length < 4000 ? { t: 'socket-open', sid: message.sid as number, url: message.url } : null;
      case 'socket-send':
        return id('sid') && typeof message.data === 'string' && message.data.length < 1_000_000 ? { t: 'socket-send', sid: message.sid as number, data: message.data } : null;
      case 'socket-close':
        return id('sid') ? { t: 'socket-close', sid: message.sid as number } : null;
      default:
        return null;
    }
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
