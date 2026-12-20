// Installing and uninstalling plugins (ADR 0029). The catalogue is what can be installed: today the plugins the Studio
// carries (resources/plugins/, inside the signed app) with catalogue.json saying which are required and which are not
// installed by default. Installing copies a plugin's files into userData/plugins/<kind>/<id>/, checked against the
// catalogue's digest; the Studio runs only installed plugins whose files match it, read into memory as they were
// checked. userData/plugins/removed.json lists what the person uninstalled, so the Studio does not put it back.

import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AnyManifest } from '../../../../../plugins/sdk/plugin';
import type { PluginListing } from '../../shared/api';
import { markOf, readPlugins, readPluginFolder, usePlugins, type Plugin } from './registry';

/** A plugin the catalogue offers: as it is carried, its files' digest, and whether the Studio needs it. */
export interface Offer extends Plugin {
  digest: string;
  /** The Studio cannot run without it: never uninstalled. */
  required: boolean;
  /** Installed on a first start, as v0.1 had it built in; one that is not waits for the person. */
  byDefault: boolean;
}

/** One line of Settings' list of plugins, but whether a voice is set up, which the provider store knows. */
export type Listing = Omit<PluginListing, 'setUp'>;

/** A plugin's files as one digest: each path and its SHA-256, in order of path. */
export function digestOf(files: Map<string, Buffer>): string {
  const hash = createHash('sha256');
  for (const path of [...files.keys()].sort()) hash.update(`${path}\n${createHash('sha256').update(files.get(path)!).digest('hex')}\n`);
  return hash.digest('hex');
}

const key = (p: { kind: string; id: string } | AnyManifest) => `${p.kind}/${p.id}`;

/** The catalogue in `bundle`: every plugin it carries, and catalogue.json's say on each. */
export function readCatalogue(bundle: string): { offers: Offer[]; refused: { folder: string; reason: string }[] } {
  const flags = JSON.parse(readFileSync(join(bundle, 'catalogue.json'), 'utf8')) as { required?: unknown; optional?: unknown };
  const list = (value: unknown) => (Array.isArray(value) && value.every((v) => typeof v === 'string') ? new Set(value as string[]) : new Set<string>());
  const required = list(flags.required);
  const optional = list(flags.optional);
  const { plugins, refused } = readPlugins(bundle);
  // In each kind's own order, as its plugins are listed everywhere else (registry.ts).
  const order = (p: Plugin) => ('order' in p.manifest ? p.manifest.order : 0);
  plugins.sort((a, b) => order(a) - order(b) || a.manifest.id.localeCompare(b.manifest.id));
  return {
    offers: plugins.map((p) => ({ ...p, digest: digestOf(p.files), required: required.has(key(p.manifest)), byDefault: !optional.has(key(p.manifest)) })),
    refused,
  };
}

export class PluginInstalls {
  private offers: Offer[] = [];

  constructor(
    /** The catalogue: the Studio's own plugins, resources/plugins/. */
    private readonly bundle: string,
    /** Where plugins are installed: userData/plugins/. */
    private readonly dir: string,
    private readonly log: (event: string, fields: Record<string, unknown>) => void,
  ) {}

  /**
   * At start: the catalogue read, the Studio's own plugins made current (a required or default one not installed is
   * installed, unless the person removed it; an installed one whose files are not the catalogue's, as after an update
   * of the Studio, is installed again), and the installed ones run with.
   */
  start(): void {
    const { offers, refused } = readCatalogue(this.bundle);
    for (const { folder, reason } of refused) this.log('plugins.refused', { folder, reason, where: 'catalogue' });
    this.offers = offers;
    // Model presets are no plugins since ADR 0031: the copies a Studio before it installed are its own, and go.
    rmSync(join(this.dir, 'model'), { recursive: true, force: true });
    // A copy a Studio that stopped mid-install left half made.
    for (const kind of existsSync(this.dir) ? readdirSync(this.dir, { withFileTypes: true }).filter((d) => d.isDirectory()) : []) {
      for (const stale of readdirSync(join(this.dir, kind.name)).filter((name) => name.startsWith('.'))) rmSync(join(this.dir, kind.name, stale), { recursive: true, force: true });
    }
    const removed = this.removed();
    for (const offer of offers) {
      const installed = this.installedDigest(offer);
      if (installed === offer.digest) continue;
      if (installed === null && !offer.required && (!offer.byDefault || removed.has(key(offer.manifest)))) continue;
      if (installed !== null) this.log('plugins.replaced', { folder: key(offer.manifest), why: 'its files are not the catalogue’s' });
      this.copy(offer);
    }
    this.reload();
  }

  /** What the catalogue offers, and whether each is installed and running. */
  listing(): Listing[] {
    const running = new Set(this.running.map(key));
    return this.offers.map(({ manifest, required, files }) => ({
      kind: manifest.kind,
      id: manifest.id,
      name: manifest.name,
      note: manifest.note ?? (manifest.kind === 'skill' ? manifest.description ?? null : null),
      ...(manifest.kind === 'skill' && manifest.activation === 'command' ? { command: '/' + manifest.id } : {}),
      version: manifest.version,
      installed: running.has(key(manifest)),
      required,
      translations: manifest.translations ? manifest.translations.zh
        : manifest.kind === 'skill' && manifest.description && manifest.descriptionZh
          ? { [manifest.description]: manifest.descriptionZh } : {},
      // Drawn from the catalogue's copy: a plugin not installed shows its mark too.
      mark: markOf(manifest, files),
      ...(manifest.kind === 'mcp'
        ? {
            mcp: {
              category: manifest.category,
              costs: manifest.costs === true,
              key: manifest.oauth ? 'sign-in' : !manifest.credential ? 'none' : manifest.credential.optional ? 'optional' : 'required',
              ...(manifest.stdio ? { local: manifest.stdio.runtime } : {}),
              ...(manifest.settings ? { settings: manifest.settings } : {}),
              ...manifest.guide,
            },
          }
        : {}),
    }));
  }

  install(kind: unknown, id: unknown): Listing[] {
    const offer = this.offer(kind, id);
    this.copy(offer);
    const removed = this.removed();
    if (removed.delete(key(offer.manifest))) this.writeRemoved(removed);
    this.reload();
    return this.listing();
  }

  uninstall(kind: unknown, id: unknown): Listing[] {
    const offer = this.offer(kind, id);
    if (offer.required) throw new Error(`${offer.manifest.name} is part of the Studio and cannot be uninstalled.`);
    const removed = this.removed();
    removed.add(key(offer.manifest));
    this.writeRemoved(removed);
    rmSync(this.folder(offer.manifest), { recursive: true, force: true });
    this.reload();
    return this.listing();
  }

  private running: AnyManifest[] = [];

  /** The installed plugins whose files are the catalogue's, run with; any other installed folder refused, and said. */
  private reload(): void {
    const plugins: Plugin[] = [];
    const refused: { folder: string; reason: string }[] = [];
    for (const kind of existsSync(this.dir) ? readdirSync(this.dir, { withFileTypes: true }).filter((d) => d.isDirectory()) : []) {
      for (const entry of readdirSync(join(this.dir, kind.name), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.'))) {
        const folder = `${kind.name}/${entry.name}`;
        const offer = this.offers.find((o) => key(o.manifest) === folder);
        try {
          if (!offer) throw new Error(`${folder} is not in the Studio's catalogue.`);
          const plugin = readPluginFolder(join(this.dir, folder), folder);
          if (digestOf(plugin.files) !== offer.digest) throw new Error(`${folder}'s files are not the catalogue's.`);
          plugins.push(plugin);
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          refused.push({ folder, reason });
          this.log('plugins.refused', { folder, reason, where: 'installed' });
        }
      }
    }
    this.running = usePlugins(plugins, refused).plugins;
  }

  private offer(kind: unknown, id: unknown): Offer {
    const offer = this.offers.find((o) => o.manifest.kind === kind && o.manifest.id === id);
    if (!offer) throw new Error(`The Studio offers no plugin ${String(kind)}/${String(id)}.`);
    return offer;
  }

  private folder(plugin: { kind: string; id: string }): string {
    return join(this.dir, plugin.kind, plugin.id);
  }

  /** The digest of the installed copy of `offer`, or null when there is none that reads. */
  private installedDigest(offer: Offer): string | null {
    const folder = this.folder(offer.manifest);
    if (!existsSync(folder)) return null;
    try {
      return digestOf(readPluginFolder(folder, key(offer.manifest)).files);
    } catch {
      return '';
    }
  }

  /** `offer`'s files, written into a fresh folder beside its place, checked, then put in place whole. */
  private copy(offer: Offer): void {
    const target = this.folder(offer.manifest);
    const stage = join(dirname(target), `.${offer.manifest.id}-${randomUUID()}`);
    try {
      for (const [path, bytes] of offer.files) {
        mkdirSync(dirname(join(stage, path)), { recursive: true });
        writeFileSync(join(stage, path), bytes);
      }
      if (digestOf(readPluginFolder(stage, key(offer.manifest)).files) !== offer.digest) throw new Error(`${key(offer.manifest)} was not copied whole.`);
      rmSync(target, { recursive: true, force: true });
      renameSync(stage, target);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }

  private get removedFile(): string {
    return join(this.dir, 'removed.json');
  }

  /** What the person uninstalled; a list that cannot be read is said, and read as empty. */
  private removed(): Set<string> {
    if (!existsSync(this.removedFile)) return new Set();
    try {
      const list = JSON.parse(readFileSync(this.removedFile, 'utf8')) as unknown;
      if (Array.isArray(list) && list.every((v) => typeof v === 'string')) return new Set(list);
      throw new Error('not a list of plugins');
    } catch (error) {
      this.log('plugins.removed', { error: error instanceof Error ? error.message : String(error) });
      return new Set();
    }
  }

  private writeRemoved(removed: Set<string>): void {
    mkdirSync(this.dir, { recursive: true });
    const partial = `${this.removedFile}.${randomUUID()}.partial`;
    writeFileSync(partial, `${JSON.stringify([...removed].sort(), null, 2)}\n`);
    renameSync(partial, this.removedFile);
  }
}

let shared: PluginInstalls | null = null;

/** The ids of the MCP servers the catalogue recommends, installed or not: no custom server takes one. */
export const mcpOfferIds = (): string[] => (shared ? shared.listing().filter((p) => p.kind === 'mcp').map((p) => p.id) : []);

/** The installs this Studio runs with, set at start (index.ts). */
export function useInstalls(next: PluginInstalls): void {
  shared = next;
}

export function pluginInstalls(): PluginInstalls {
  if (!shared) throw new Error('The plugins have not been installed: they are, at start.');
  return shared;
}
