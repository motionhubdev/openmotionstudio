import type { Session } from 'electron';
import { log } from './log';

// The CLI shares the Studio's tools but has no Electron session. The desktop binds its own
// in-memory session at startup, before any tools or catalogues run.
export let studioFetch: typeof fetch = (input, init) => globalThis.fetch(input, init);

let desktop: Pick<Session, 'resolveProxy'> | undefined;

export function useNetwork(session: Pick<Session, 'fetch' | 'resolveProxy'>): void {
  desktop = session;
  studioFetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    // Electron can also read files and custom schemes. Never expose those to a remote catalogue or SDK.
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new TypeError('Only HTTP and HTTPS requests are allowed.');
    return session.fetch(input instanceof Request ? input : url.href, { ...init, credentials: 'omit' });
  };
}

const publicCatalogs = new Set(['openmotion.studio/playbooks/index.json', 'openmotion.studio/skills/index.json', 'openmotion.studio/api/models', 'motionhub.dev/api/motions.json']);
const networkResults = new Set([
  'TimeoutError', 'AbortError', 'TypeError', 'SyntaxError', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT',
  'ERR_FAILED', 'ERR_ABORTED', 'ERR_TIMED_OUT',
  'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_CLOSED', 'ERR_CONNECTION_ABORTED',
  'ERR_CONNECTION_TIMED_OUT', 'ERR_CONNECTION_FAILED', 'ERR_NETWORK_CHANGED', 'ERR_INTERNET_DISCONNECTED',
  'ERR_NAME_NOT_RESOLVED', 'ERR_ADDRESS_UNREACHABLE', 'ERR_PROXY_CONNECTION_FAILED', 'ERR_TUNNEL_CONNECTION_FAILED',
  'ERR_SOCKS_CONNECTION_FAILED', 'ERR_SSL_PROTOCOL_ERROR', 'ERR_CERT_AUTHORITY_INVALID',
]);

/** Record the preferred route, not the PAC response, credentials, query or raw exception. */
export async function catalogDiagnostic(url: string, event: { attempt: number; elapsedMs: number; result: string }): Promise<void> {
  if (!desktop) return;
  let target = 'custom';
  let proxy = 'unknown';
  try {
    const address = new URL(url);
    const endpoint = address.host + address.pathname;
    if (address.protocol === 'https:' && publicCatalogs.has(endpoint)) target = endpoint;
    if (address.protocol === 'https:' || address.protocol === 'http:') {
      const routes = await desktop.resolveProxy(address.origin + (target === 'custom' ? '/' : address.pathname));
      proxy = /^(DIRECT|PROXY|HTTP|HTTPS|SOCKS[45]?|QUIC)(?=[\s;]|$)/.exec(routes.trim())?.[1] ?? 'unknown';
    }
  } catch {
    // The route can be unavailable even though the catalogue request already finished.
  }
  const { attempt, elapsedMs, result } = event;
  log('catalog.request', { target, proxy, attempt, elapsedMs, result: /^[1-5]\d{2}$/.test(result) || networkResults.has(result) ? result : 'unknown' });
}
