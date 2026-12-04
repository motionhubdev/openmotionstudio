// The plugins the Studio (or oms) runs with, each a manifest and its files, held in memory: what was read (and, in the
// Studio, checked against the catalogue: installs.ts, ADR 0029) is what is served to a page, whatever happens on disk
// after. Nothing here imports a plugin's code: it runs only in a page (host.ts, chrome-host.ts).

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentManifest, AnyManifest, McpManifest, SkillManifest, VoiceManifest } from '../../../../../plugins/sdk/plugin';
import type { PluginMark } from '../../shared/api';
import { readManifest } from './manifest';

/** A plugin as it is read: its manifest, and every file of its folder by its path there (with `/`). */
export interface Plugin {
  manifest: AnyManifest;
  files: Map<string, Buffer>;
}

export interface Loaded {
  plugins: AnyManifest[];
  /** The folders left out, and why. */
  refused: { folder: string; reason: string }[];
}

let loaded: (Loaded & { files: Map<string, Map<string, Buffer>> }) | null = null;

/** Every file under `dir`, by its path there with `/`. A link is refused: a plugin is its own files. */
export function readFolder(dir: string, prefix = ''): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isSymbolicLink()) throw new Error(`${path} is a link.`);
    if (entry.isDirectory()) for (const [inner, bytes] of readFolder(join(dir, entry.name), `${path}/`)) files.set(inner, bytes);
    else if (entry.isFile()) files.set(path, readFileSync(join(dir, entry.name)));
  }
  return files;
}

/** The plugin in `dir`, which must be the folder `<kind>/<id>` names; throws saying what is wrong with it. */
export function readPluginFolder(dir: string, folder: string): Plugin {
  const files = readFolder(dir);
  const json = files.get('oms.json');
  if (!json) throw new Error(`${folder} has no oms.json.`);
  const manifest = readManifest(JSON.parse(json.toString('utf8')), folder);
  if (`${manifest.kind}/${manifest.id}` !== folder) throw new Error(`${folder}/oms.json: its kind and id must be its folder's.`);
  if (manifest.kind === 'skill' && !files.get(manifest.file)?.toString('utf8').trim()) throw new Error(`${folder}/${manifest.file} is missing or empty.`);
  if (manifest.icon) checkIcon(files.get(manifest.icon.file), `${folder}/${manifest.icon.file}`);
  return { manifest, files };
}

/** The most an icon may weigh. */
const MAX_ICON = 32 * 1024;

/**
 * An icon is an SVG and nothing that acts: no script, foreign content, event handler, entity, or link outside itself.
 * It is only ever drawn through <img>, where none of these would run; a plugin offering them is refused all the same.
 */
function checkIcon(bytes: Buffer | undefined, where: string): void {
  if (!bytes) throw new Error(`${where} is missing.`);
  if (bytes.length > MAX_ICON) throw new Error(`${where} is larger than ${MAX_ICON / 1024} KB.`);
  const svg = bytes.toString('utf8').trim();
  if (!/^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg)) throw new Error(`${where} is not an SVG.`);
  if (/<script|<foreignObject|<!ENTITY|<!DOCTYPE|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*["'](?!#)/i.test(svg)) throw new Error(`${where} holds more than a picture.`);
}

/** A plugin's mark as the renderer draws it: its SVG as a data URL, on its background; null for one with none. */
export function markOf(manifest: AnyManifest, files: Map<string, Buffer> | undefined): PluginMark | null {
  const bytes = manifest.icon && files?.get(manifest.icon.file);
  return manifest.icon && bytes ? { url: `data:image/svg+xml;base64,${bytes.toString('base64')}`, background: manifest.icon.background } : null;
}

/** The mark of a plugin the Studio runs with. */
export const pluginMark = (manifest: AnyManifest): PluginMark | null => markOf(manifest, current().files.get(`${manifest.kind}/${manifest.id}`));

/** Every plugin folder under `dir` (`<kind>/<id>/`), read; a folder that cannot be is refused, saying why. */
export function readPlugins(dir: string): { plugins: Plugin[]; refused: Loaded['refused'] } {
  const plugins: Plugin[] = [];
  const refused: Loaded['refused'] = [];
  // The plugins' SDK sits beside them in the source; it is no kind.
  for (const kind of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'sdk') : []) {
    // A copy being made (installs.ts) starts with a dot; tests are no plugin.
    for (const entry of readdirSync(join(dir, kind.name), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== '__tests__')) {
      const folder = `${kind.name}/${entry.name}`;
      try {
        plugins.push(readPluginFolder(join(dir, folder), folder));
      } catch (error) {
        refused.push({ folder, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return { plugins, refused };
}

/** The plugins to run with, replacing any before. */
export function usePlugins(plugins: Plugin[], refused: Loaded['refused'] = []): Loaded {
  // A skill has no place in a list: it is read by its id.
  const order = (p: AnyManifest) => ('order' in p ? p.order : 0);
  const sorted = [...plugins].sort((a, b) => order(a.manifest) - order(b.manifest) || a.manifest.id.localeCompare(b.manifest.id));
  loaded = { plugins: sorted.map((p) => p.manifest), refused, files: new Map(sorted.map((p) => [`${p.manifest.kind}/${p.manifest.id}`, p.files])) };
  return loaded;
}

/** Reads every plugin under `dir` and runs with them: oms's packed plugins, and the tests' from source. */
export function loadPlugins(dir: string): Loaded {
  const { plugins, refused } = readPlugins(dir);
  return usePlugins(plugins, refused);
}

function current() {
  if (!loaded) throw new Error('The plugins have not been read: they are read at start.');
  return loaded;
}

/** The voice plugins, in their order. */
export const voicePlugins = (): VoiceManifest[] => current().plugins.filter((p): p is VoiceManifest => p.kind === 'voice');

/** The voice plugin `id`, if the Studio has one by that id. */
export const voicePlugin = (id: unknown): VoiceManifest | undefined => voicePlugins().find((p) => p.id === id);

/** The voice plugin `id`, or an error naming the voices there are. */
export function requireVoice(id: unknown): VoiceManifest {
  const found = voicePlugin(id);
  if (!found) throw new Error(`Not a voice provider: ${String(id)}. The Studio speaks through ${voicePlugins().map((p) => p.name).join(', ')}.`);
  return found;
}

/** The coding agents installed, in their order (ADR 0030). */
export const agentPlugins = (): AgentManifest[] => current().plugins.filter((p): p is AgentManifest => p.kind === 'agent');

/** The installed coding agent `id`, if there is one. */
export const agentPlugin = (id: unknown): AgentManifest | undefined => agentPlugins().find((p) => p.id === id);

/** The recommended MCP servers installed, in their order. */
export const mcpPlugins = (): McpManifest[] => current().plugins.filter((p): p is McpManifest => p.kind === 'mcp');

/** The installed recommended MCP server `id`, if there is one. */
export const mcpPlugin = (id: unknown): McpManifest | undefined => mcpPlugins().find((p) => p.id === id);

/** The skills, by id. */
export const skillPlugins = (): SkillManifest[] => current().plugins.filter((p): p is SkillManifest => p.kind === 'skill');

/** The skill `id`'s text, as its plugin holds it. */
export function skill(id: string): string {
  const found = skillPlugins().find((p) => p.id === id);
  const text = found && pluginBytes(found, found.file)?.toString('utf8');
  if (text === undefined) throw new Error(`The Studio has no skill ${id}: its plugin is missing or was refused (main.log says why).`);
  return text;
}

/** The voices that transcribe a person's own recording, in their order. */
export const transcribers = (): VoiceManifest[] => voicePlugins().filter((p) => p.capabilities.includes('transcribe'));

/** The file `name` of a plugin, as it was read, or null if the plugin has none by that name. */
export function pluginBytes(plugin: Pick<AnyManifest, 'kind' | 'id'>, name: string): Buffer | null {
  if (name.split('/').some((part) => !part || part === '.' || part === '..')) return null;
  return current().files.get(`${plugin.kind}/${plugin.id}`)?.get(name) ?? null;
}
