import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { studioFetch } from './network';

const limit = 256 * 1024;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

// Return only image data, never a remote URL or an HTML document. SVG is used only as an img source.
function image(bytes: Buffer): string | undefined {
  if (!bytes.length || bytes.length > limit) return;
  const head = bytes.subarray(0, 1024);
  const sig = head.toString('hex', 0, 8);
  const type = sig === '89504e470d0a1a0a' ? 'png' : sig.startsWith('00000100') ? 'x-icon'
    : sig.startsWith('ffd8ff') ? 'jpeg' : head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP' ? 'webp'
    : sig.startsWith('47494638') ? 'gif' : /^\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(head.toString()) ? 'svg+xml' : null;
  if (type) return `data:image/${type};base64,${bytes.toString('base64')}`;
}

function links(html: string): string[] {
  const icons: string[] = [];
  for (const [tag] of html.matchAll(/<link\s[^>]{1,2048}>/gi)) {
    const attr = (key: string) => new RegExp(`\\s${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find(Boolean);
    const rel = attr('rel')?.toLowerCase().split(/\s+/);
    const href = attr('href');
    if (!href || !rel) continue;
    if (rel.includes('apple-touch-icon') || (rel.includes('icon') && /\.svg(?:\?|$)/i.test(href))) icons.unshift(href);
    else if (rel.includes('icon')) icons.push(href);
    if (icons.length === 8) break;
  }
  return icons;
}

/** No endpoint path, API headers, cookies, cross-origin requests or redirects. */
async function discover(origin: string, declared: string[]): Promise<Buffer | undefined> {
  const signal = AbortSignal.timeout(6000);
  const visited = new Set<string>();
  async function get(path: string): Promise<Buffer | undefined> {
    try {
      const url = new URL(path, origin);
      if (url.origin !== origin || url.protocol !== 'https:' || url.username || url.password || visited.has(url.href)) return;
      visited.add(url.href);
      const response = await studioFetch(url.href, { credentials: 'omit', redirect: 'error', signal });
      const reader = response.body?.getReader();
      if (!reader) return;
      try {
        if (!response.ok) return;
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (total < limit) {
          const { done, value } = await reader.read();
          if (done) return Buffer.concat(chunks);
          total += value.length;
          if (total > limit && path !== '/') return;
          chunks.push(value);
          if (path === '/' && (total >= limit || Buffer.from(value).includes('</head>'))) break;
        }
        return Buffer.concat(chunks).subarray(0, limit);
      } finally { await reader.cancel(); }
    } catch { return; } // An unavailable icon is not a connection error.
  }
  for (const src of declared.slice(0, 3)) {
    const bytes = src.startsWith('data:image/') && src.length < limit * 1.4 && src.includes(';base64,')
      ? Buffer.from(src.split(',')[1]!, 'base64') : await get(src);
    if (bytes && image(bytes)) return bytes;
  }
  const page = await get('/');
  for (const src of [...links(page?.toString() ?? '').slice(0, 3), '/favicon.ico']) {
    const bytes = await get(src);
    if (bytes && image(bytes)) return bytes;
  }
}

export class McpIcons {
  private readonly pending = new Map<string, Promise<string | undefined>>();
  constructor(private readonly directory: string) {}

  load(endpoint: string, declared: string[] = [], enabled = true): Promise<string | undefined> {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:') return Promise.resolve(undefined);
    const key = digest(endpoint);
    const current = this.pending.get(key);
    if (current && !declared.length && enabled) return current;
    const file = join(this.directory, key);
    const read = async () => {
      if (current) await current;
      const source = digest(JSON.stringify(declared));
      // A new server declaration can upgrade a cached site icon without storing its URL.
      let previous: string | undefined;
      try {
        const cached = await readFile(file);
        previous = image(cached.subarray(64));
        if (previous && (!declared.length || cached.toString('ascii', 0, 64) === source)) return previous;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (!enabled) return previous;
      const bytes = await discover(url.origin, declared);
      if (!bytes) return previous;
      await mkdir(this.directory, { recursive: true });
      await writeFile(file, Buffer.concat([Buffer.from(source), bytes]));
      return image(bytes);
    };
    const result = read();
    if (enabled) {
      this.pending.set(key, result);
      const clear = () => { if (this.pending.get(key) === result) this.pending.delete(key); };
      result.then(clear, clear);
    }
    return result;
  }
}
