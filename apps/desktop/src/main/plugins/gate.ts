// What a plugin's page may reach, and with what (docs/tech/plugins.md, "Network and keys"). Every request a plugin
// makes is made by its host, the Studio's main process or oms, which asks this first:
//
//   - HTTPS (and its sockets) to a host the manifest names: allowed, with the key's header while a call holds the key;
//   - a GET of a link one of those hosts answered with (MiniMax's audio and subtitles on its CDN): allowed once,
//     without the key;
//   - anything else: refused.
//
// Pure: no Electron, no network, so the Studio, oms and the tests share it.

import type { VoiceManifest } from '../../../../../plugins/sdk/plugin';

/** How many links a plugin may be holding from its hosts' answers at once. */
const MAX_OFFERED = 64;

export type Decision = { allow: false } | { allow: true; headers: Record<string, string> };

export class Gate {
  private key: string | null = null;
  private holders = 0;
  private readonly offered = new Set<string>();

  constructor(readonly plugin: VoiceManifest) {}

  /** Whether `host` (a name, no port) is one the manifest names. */
  named(host: string): boolean {
    const name = host.toLowerCase();
    return this.plugin.hosts.some((h) => (h.startsWith('*.') ? name.endsWith(h.slice(1)) && name.length > h.length - 1 : name === h));
  }

  private own(url: URL): boolean {
    return (url.protocol === 'https:' || url.protocol === 'wss:') && !url.port && !url.username && !url.password && this.named(url.hostname);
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
    if (this.own(url)) return { allow: true, headers: this.key === null ? {} : { [this.plugin.credential.header]: this.plugin.credential.scheme ? `${this.plugin.credential.scheme} ${this.key}` : this.key } };
    if (method === 'GET' && this.offered.delete(url.href)) return { allow: true, headers: {} };
    return { allow: false };
  }

  /** The key, held while a call runs; nested calls share it, and it is dropped when the last one lets go. */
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
    for (const found of linksIn(body)) {
      const link = parse(found);
      if (!link || link.port || link.username || link.password) continue;
      if (this.offered.size >= MAX_OFFERED) this.offered.delete(this.offered.values().next().value!);
      this.offered.add(link.href);
    }
  }
}

/**
 * The https links in an answer as the page will read them: a JSON answer's strings with every escape undone (MiniMax
 * writes a signed link's & as &, which the page's JSON.parse turns back into &), any other answer as its text.
 */
function linksIn(body: string): string[] {
  const texts: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === 'string') texts.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  try {
    collect(JSON.parse(body));
  } catch {
    texts.push(body.replaceAll('\\/', '/'));
  }
  return texts.flatMap((text) => [...text.matchAll(/https:\/\/[^\s"'<>\\]+/g)].map((found) => found[0]));
}

function parse(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}
