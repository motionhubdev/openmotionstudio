// openmotion.studio's template catalog (ADR 0048): a static index.json of templates the project reviewed, each a .omt
// with its size and SHA-256, a poster and a preview. Read like the model catalogue (models/catalogue.ts): asked of the
// site, kept an hour, a failure kept 30 seconds; nothing about the person goes with a request. An entry pointing
// anywhere but the site's /templates/, too large or without a digest is dropped. A download is checked against its
// entry's size and digest before installTemplate unpacks it.

import { createHash } from 'node:crypto';
import type { TemplateEntry } from '../shared/api';
import { OMT_MOST, installTemplate, templateLibrary, tooNew } from './templates';

/** The catalog's address; OMS_TEMPLATES_INDEX points a test or a staging Studio elsewhere. */
export const TEMPLATES_INDEX = process.env.OMS_TEMPLATES_INDEX || 'https://openmotion.studio/templates/index.json';
const FRESH_MS = 60 * 60_000;
const FAILED_MS = 30_000;
const WAIT_MS = 5_000;

/** A template the catalog lists, its addresses made absolute on the site. */
export interface CatalogEntry {
  id: string;
  version: number;
  name: string;
  name_zh?: string;
  summary: string;
  summary_zh?: string;
  url: string;
  bytes: number;
  sha256: string;
  poster?: string;
  preview?: string;
  minStudio?: string;
  needs: string[];
}

let known: { at: number; entries: CatalogEntry[] } | undefined;
let failed: { at: number; reason: string } | undefined;
let asking: Promise<void> | undefined;

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined);

/** A path on the site under /templates/, made absolute; undefined for anything else. */
function sitePath(value: unknown, index = TEMPLATES_INDEX): string | undefined {
  if (typeof value !== 'string' || !/^\/templates\/[A-Za-z0-9._-]+(\?v=\d+)?$/.test(value)) return undefined;
  return new URL(value, index).href;
}

/** An index entry, checked; undefined for one the Studio does not take. */
export function catalogEntry(value: unknown, index = TEMPLATES_INDEX): CatalogEntry | undefined {
  const raw = value as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object') return undefined;
  const id = text(raw.id);
  const name = text(raw.name);
  const url = sitePath(raw.url, index);
  const version = Number(raw.version);
  const bytes = Number(raw.bytes);
  const sha256 = typeof raw.sha256 === 'string' && /^[0-9a-f]{64}$/.test(raw.sha256) ? raw.sha256 : undefined;
  if (!id || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || !name || !url || !sha256) return undefined;
  if (!Number.isInteger(version) || version < 1 || !Number.isInteger(bytes) || bytes < 1 || bytes > OMT_MOST) return undefined;
  const poster = sitePath(raw.poster, index);
  const preview = sitePath(raw.preview, index);
  return {
    id,
    version,
    name,
    ...(text(raw.name_zh) ? { name_zh: text(raw.name_zh) } : {}),
    summary: text(raw.summary) ?? '',
    ...(text(raw.summary_zh) ? { summary_zh: text(raw.summary_zh) } : {}),
    url,
    bytes,
    sha256,
    ...(poster ? { poster } : {}),
    ...(preview ? { preview } : {}),
    ...(text(raw.minStudio) ? { minStudio: text(raw.minStudio) } : {}),
    needs: Array.isArray(raw.needs) ? raw.needs.filter((need): need is string => typeof need === 'string') : [],
  };
}

async function ask(get: typeof fetch): Promise<void> {
  try {
    const response = await get(TEMPLATES_INDEX, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
    if (!response.ok) throw new Error(`openmotion.studio answered ${response.status}.`);
    const answer = (await response.json()) as { templates?: unknown };
    const entries = (Array.isArray(answer.templates) ? answer.templates : []).map((value) => catalogEntry(value)).filter((e): e is CatalogEntry => !!e);
    known = { at: Date.now(), entries };
    failed = undefined;
  } catch (error) {
    failed = { at: Date.now(), reason: error instanceof Error ? error.message : String(error) };
  }
}

/** Starts asking the site, unless an answer is fresh, an asking is under way or one just failed. */
function askCatalog(get: typeof fetch): Promise<void> {
  const now = Date.now();
  if (!asking && (!known || now - known.at > FRESH_MS) && !(failed && now - failed.at < FAILED_MS)) asking = ask(get).finally(() => (asking = undefined));
  return asking ?? Promise.resolve();
}

/** What the catalog lists as far as it is known now, without waiting: for the versions My templates could update to. */
export function knownCatalog(get: typeof fetch = fetch): CatalogEntry[] {
  void askCatalog(get);
  return known?.entries ?? [];
}

/** The catalog's templates: a reading with none known waits for an asking at most WAIT_MS, and says why there are none. */
export async function templateCatalog(get: typeof fetch = fetch): Promise<{ entries: CatalogEntry[]; error?: string }> {
  const asked = askCatalog(get);
  if (!known) await Promise.race([asked, new Promise((done) => setTimeout(done, WAIT_MS).unref?.())]);
  if (known) return { entries: known.entries };
  return { entries: [], error: `The Studio could not get the templates from openmotion.studio: ${(failed?.reason ?? 'it is slow to answer').replace(/\.?$/, '.')} Check the connection, then try again.` };
}

/** A catalog entry as the templates page lists one it can download. */
export function catalogListing(entry: CatalogEntry): Omit<TemplateEntry, 'missing' | 'tooNew'> {
  return {
    place: 'catalog',
    folder: entry.id,
    id: entry.id,
    name: entry.name,
    ...(entry.name_zh ? { name_zh: entry.name_zh } : {}),
    summary: entry.summary,
    ...(entry.summary_zh ? { summary_zh: entry.summary_zh } : {}),
    version: entry.version,
    ...(entry.minStudio ? { minStudio: entry.minStudio } : {}),
    needs: entry.needs,
    origin: { from: 'catalog', id: entry.id, version: entry.version },
    updated: '',
    history: [],
    leave: [],
    ...(entry.poster ? { poster: entry.poster } : {}),
    ...(entry.preview ? { preview: entry.preview } : {}),
    bytes: entry.bytes,
  };
}

/** The .omt of catalog template `id`, read only up to its entry's size and checked against its size and digest. */
async function downloaded(entry: CatalogEntry, get: typeof fetch): Promise<Buffer> {
  const response = await get(entry.url, { signal: AbortSignal.timeout(5 * 60_000), redirect: 'error' });
  if (!response.ok || !response.body) throw new Error(`openmotion.studio answered ${response.status} for “${entry.name}”.`);
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > entry.bytes) {
      await reader.cancel();
      throw new Error(`“${entry.name}” is larger than the catalog says: it was not installed.`);
    }
    chunks.push(Buffer.from(value));
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.length !== entry.bytes) throw new Error(`“${entry.name}” arrived incomplete (${bytes.length} of ${entry.bytes} bytes): it was not installed.`);
  if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new Error(`“${entry.name}” does not match the catalog's digest: it was not installed.`);
  return bytes;
}

/**
 * Downloads catalog template `id` and installs it into My templates, or updates the copy there, keeping its LESSONS.md.
 * A template asking for a newer Studio than `studio` is refused.
 */
export async function downloadTemplate(id: unknown, studio: string, library = templateLibrary(), get: typeof fetch = fetch) {
  const { entries, error } = await templateCatalog(get);
  const entry = entries.find((e) => e.id === id);
  if (!entry) throw new Error(error ?? 'openmotion.studio no longer lists this template.');
  if (tooNew(entry.minStudio, studio)) throw new Error(`“${entry.name}” needs OpenMotionStudio ${entry.minStudio} or later.`);
  return installTemplate(await downloaded(entry, get), 'catalog', library, studio);
}

/** Forgets what the site answered: for tests. */
export function forgetTemplateCatalog(): void {
  known = undefined;
  failed = undefined;
  asking = undefined;
}
