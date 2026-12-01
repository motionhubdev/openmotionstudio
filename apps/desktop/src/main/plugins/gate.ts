// What a plugin's page may reach, and with what (docs/tech/plugins.md, "Network and keys"). Every request a plugin
// makes is made by its host, the Studio's main process or oms, which asks this first:
//
//   - its own hosts: a voice's, the HTTPS hosts (and sockets) its manifest names; a protocol's, the one address of the
//     provider its page serves. Allowed, with the key's header while a call holds the key;
//   - a GET of a link one of those hosts answered with (MiniMax's audio and subtitles on its CDN): allowed once,
//     without the key;
//   - anything else: refused.
//
// Pure: no Electron, no network, so the Studio, oms and the tests share it.

import type { CodeManifest } from '../../shared/plugin';

/** How many links a plugin may be holding from its hosts' answers at once. */
const MAX_OFFERED = 64;

/** This machine's names: the only ones a provider may be reached on over plain HTTP. */
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

export type Decision = { allow: false } | { allow: true; headers: Record<string, string> };

/** A provider's origin as a protocol's page may reach it: HTTPS anywhere, plain HTTP on this machine only. */
export function providerOrigin(baseUrl: string): string {
  const url = parse(baseUrl);
  if (!url || url.username || url.password || !(url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL.has(url.hostname))))
    throw new Error('A provider is reached over https, or over http on this computer.');
  return url.origin;
}

export class Gate {
  private key: string | null = null;
  private holders = 0;
  private readonly offered = new Set<string>();

  /** `provider`: for a protocol, the origin of the provider its page serves (`providerOrigin`), and nothing else. */
  constructor(
    readonly plugin: CodeManifest,
    private readonly provider?: string,
  ) {
    if (provider !== undefined && providerOrigin(provider) !== provider) throw new Error('Not a provider’s origin.');
  }

  /** Whether `host` (a name, no port) is one the manifest names. */
  named(host: string): boolean {
    const name = host.toLowerCase();
    return this.plugin.hosts.some((h) => (h.startsWith('*.') ? name.endsWith(h.slice(1)) && name.length > h.length - 1 : name === h));
  }

  private own(url: URL): boolean {
    if (url.username || url.password) return false;
    if (this.provider !== undefined) return url.origin === this.provider;
    return (url.protocol === 'https:' || url.protocol === 'wss:') && !url.port && this.named(url.hostname);
  }

  /** Whether a request may go, without using up an offered link: for a check that comes before the one that sends it. */
  permits(method: string, address: string): boolean {
    const url = parse(address);
    if (!url) return false;
    return this.own(url) || (method === 'GET' && this.offered.has(url.href));
  }

  /** Whether a request may go, and the headers its host adds; an offered link is used up. */
  decide(method: string, address: string): Decision {
    const url = parse(address);
    if (!url) return { allow: false };
    if (this.own(url)) {
      const { header, scheme } = this.plugin.credential;
      return { allow: true, headers: this.key ? { [header]: scheme ? `${scheme} ${this.key}` : this.key } : {} };
    }
    if (method === 'GET' && this.offered.delete(url.href)) return { allow: true, headers: {} };
    return { allow: false };
  }

  /**
   * The key, held while a call runs; nested calls share it, and it is dropped when the last one lets go. An empty key
   * (a server on this machine) sends none.
   */
  hold(key: string): () => void {
    this.key = key;
    this.holders++;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      if (--this.holders === 0) {
        this.key = null;
        this.offered.clear();
      }
    };
  }

  /** An answer from one of the plugin's own hosts: the https links in it may be fetched, once each, without the key. */
  answered(address: string, body: string): void {
    const url = parse(address);
    if (!url || !this.own(url)) return;
    for (const found of body.replaceAll('\\/', '/').matchAll(/https:\/\/[^\s"'<>\\]+/g)) {
      const link = parse(found[0]);
      if (!link || link.port || link.username || link.password) continue;
      if (this.offered.size >= MAX_OFFERED) this.offered.delete(this.offered.values().next().value!);
      this.offered.add(link.href);
    }
  }
}

function parse(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}
