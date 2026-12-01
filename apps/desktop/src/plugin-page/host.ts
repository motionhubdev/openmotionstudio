// The Studio's script in a plugin's page (docs/tech/plugins.md): imports the plugin's code, answers the host's calls,
// and gives the plugin its network: `fetch`, which the host proxies, and sockets the host opens and relays. It reaches
// its host through Electron's MessagePort (handed over by the preload) or, in oms, a DevTools binding.

import { pack, unpack, type CallContext, type HostMessage, type PageMessage, type PluginIo, type SocketLike } from '../shared/plugin';

declare global {
  interface Window {
    /** oms's binding: a message to the host, as JSON. */
    omsSend?: (message: string) => void;
    /** oms's way in: a message from the host. */
    omsReceive?: (message: HostMessage) => void;
  }
}

type Send = (message: PageMessage) => void;

const sockets = new Map<number, SocketLike>();
let nextSocket = 0;

function relaySocket(send: Send, url: string): SocketLike {
  const sid = ++nextSocket;
  let open = true;
  const socket: SocketLike = {
    binaryType: 'arraybuffer',
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: (data) => send({ t: 'socket-send', sid, data }),
    close: () => {
      if (!open) return;
      open = false;
      sockets.delete(sid);
      send({ t: 'socket-close', sid });
    },
  };
  sockets.set(sid, socket);
  send({ t: 'socket-open', sid, url });
  return socket;
}

function onSocket(message: Extract<HostMessage, { t: 'socket' }>): void {
  const socket = sockets.get(message.sid);
  if (!socket) return;
  if (message.event === 'open') socket.onopen?.();
  else if (message.event === 'message') {
    const data = unpack(message.data);
    socket.onmessage?.({ data: data instanceof Uint8Array ? data.slice().buffer : String(data) });
  } else if (message.event === 'error') socket.onerror?.(new Event('error'));
  else {
    sockets.delete(message.sid);
    socket.onclose?.({ code: message.code, reason: message.reason });
  }
}

async function start(send: Send, listen: (handle: (message: HostMessage) => void) => void): Promise<void> {
  // The plugin's code, beside this script on the page's own origin (a computed address, so the bundler leaves the
  // import to the page); the host serves nothing outside the plugin's folder whatever it names.
  const code = new URL(new URL(location.href).searchParams.get('main') ?? '', location.href);
  if (code.origin !== location.origin) throw new Error('The plugin’s code must be its own.');
  const plugin = ((await import(code.href)) as { default: Record<string, unknown> }).default;
  const io: PluginIo = { fetch: (input, init) => fetch(input, init), socket: (url) => relaySocket(send, url) };
  const running = new Map<number, AbortController>();
  listen((message) => {
    if (message.t === 'socket') return onSocket(message);
    if (message.t === 'cancel') return running.get(message.id)?.abort();
    if (message.t !== 'call') return;
    const { id } = message;
    const method = plugin[message.method];
    const stop = new AbortController();
    running.set(id, stop);
    // Each call is given, after the network, a way to send events as they come and to hear it was stopped.
    const context: CallContext = { emit: (event) => !stop.signal.aborted && send({ t: 'event', id, event: pack(event) }), signal: stop.signal };
    void (async () => {
      try {
        if (typeof method !== 'function') throw new Error(`it has no ${message.method}`);
        const value = await (method as (...args: unknown[]) => Promise<unknown>)(...(unpack(message.args) as unknown[]), io, context);
        send({ t: 'result', id, value: pack(value) });
      } catch (error) {
        // A provider's refusal keeps its status (401, 429), which the Studio words for the person.
        const status = (error as { status?: unknown } | null)?.status;
        send({ t: 'error', id, message: error instanceof Error ? error.message : String(error), ...(Number.isInteger(status) ? { status: status as number } : {}) });
      } finally {
        running.delete(id);
      }
    })();
  });
  send({ t: 'ready' });
}

if (window.omsSend) {
  const out = window.omsSend;
  void start(
    (message) => out(JSON.stringify(message)),
    (handle) => (window.omsReceive = handle),
  );
} else {
  window.addEventListener('message', function take(event) {
    if (event.source !== window || event.data !== 'oms-port' || !event.ports[0]) return;
    window.removeEventListener('message', take);
    const port = event.ports[0];
    void start(
      (message) => port.postMessage(message),
      (handle) => {
        port.onmessage = (e) => handle(e.data as HostMessage);
      },
    );
  });
}
