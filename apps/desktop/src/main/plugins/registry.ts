// The plugins the Studio (or oms) carries, read once at start from their folder: resources/plugins/<kind>/<id>/oms.json,
// built by scripts/build-plugins.mjs. Nothing here imports a plugin's code: it runs only in a page (host.ts, chrome-host.ts).
// A plugin whose manifest is refused is left out and said why; the others load.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import type { AnyManifest, ModelManifest, ProtocolManifest, SkillManifest, VoiceManifest } from '../../shared/plugin';
import { readManifest } from './manifest';

export interface Loaded {
  dir: string;
  plugins: AnyManifest[];
  /** The folders left out, and why. */
  refused: { folder: string; reason: string }[];
  /** Each skill's text, read with its manifest. */
  skills: Map<string, string>;
}

let loaded: Loaded | null = null;

/** Reads every plugin under `dir`, replacing what was read before. */
export function loadPlugins(dir: string): Loaded {
  const plugins: AnyManifest[] = [];
  const refused: Loaded['refused'] = [];
  const skills = new Map<string, string>();
  for (const kind of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()) : []) {
    // A kind's tests sit beside its plugins in the source (plugins/voice/__tests__), never in a build.
    for (const entry of readdirSync(join(dir, kind.name), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== '__tests__')) {
      const folder = `${kind.name}/${entry.name}`;
      try {
        const manifest = readManifest(JSON.parse(readFileSync(join(dir, folder, 'oms.json'), 'utf8')), folder);
        if (manifest.kind !== kind.name || manifest.id !== entry.name) throw new Error(`${folder}/oms.json: its kind and id must be its folder's.`);
        if (manifest.kind === 'skill') {
          const text = readFileSync(join(dir, folder, manifest.file), 'utf8');
          if (!text.trim()) throw new Error(`${folder}/${manifest.file} is empty.`);
          skills.set(manifest.id, text);
        }
        plugins.push(manifest);
      } catch (error) {
        refused.push({ folder, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  // A skill has no place in a list: it is read by its id.
  const order = (p: AnyManifest) => ('order' in p ? p.order : 0);
  plugins.sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id));
  // A preset over a protocol the Studio does not have could never be called: it is refused with the reason.
  for (const preset of plugins.filter((p): p is ModelManifest => p.kind === 'model')) {
    if (plugins.some((p) => p.kind === 'protocol' && p.id === preset.protocol)) continue;
    plugins.splice(plugins.indexOf(preset), 1);
    refused.push({ folder: `model/${preset.id}`, reason: `model/${preset.id}/oms.json: there is no protocol ${preset.protocol}.` });
  }
  loaded = { dir, plugins, refused, skills };
  return loaded;
}

function current(): Loaded {
  if (!loaded) throw new Error('The plugins have not been read: loadPlugins runs at start.');
  return loaded;
}

/** The voice plugins, in their order. */
export const voicePlugins = (): VoiceManifest[] => current().plugins.filter((p): p is VoiceManifest => p.kind === 'voice');

/** The model presets, in their order: what a provider can be made from. */
export const modelPresets = (): ModelManifest[] => current().plugins.filter((p): p is ModelManifest => p.kind === 'model');

/** The voice plugin `id`, if the Studio has one by that id. */
export const voicePlugin = (id: unknown): VoiceManifest | undefined => voicePlugins().find((p) => p.id === id);

/** The voice plugin `id`, or an error naming the voices there are. */
export function requireVoice(id: unknown): VoiceManifest {
  const found = voicePlugin(id);
  if (!found) throw new Error(`Not a voice provider: ${String(id)}. The Studio speaks through ${voicePlugins().map((p) => p.name).join(', ')}.`);
  return found;
}

/** The skill `id`'s text, as its plugin holds it. */
export function skill(id: string): string {
  const text = current().skills.get(id);
  if (text === undefined) throw new Error(`The Studio has no skill ${id}: its plugin is missing or was refused (main.log says why).`);
  return text;
}

/** The skills, by id. */
export const skillPlugins = (): SkillManifest[] => current().plugins.filter((p): p is SkillManifest => p.kind === 'skill');

/** The model protocols, in their order. */
export const protocolPlugins = (): ProtocolManifest[] => current().plugins.filter((p): p is ProtocolManifest => p.kind === 'protocol');

/** The protocol `id`, or an error naming the protocols there are. */
export function requireProtocol(id: unknown): ProtocolManifest {
  const found = protocolPlugins().find((p) => p.id === id);
  if (!found) throw new Error(`A provider speaks ${protocolPlugins().map((p) => p.note).join(' or ')}; not ${String(id)}.`);
  return found;
}

/** The voices that transcribe a person's own recording, in their order. */
export const transcribers = (): VoiceManifest[] => voicePlugins().filter((p) => p.capabilities.includes('transcribe'));

/** The folder a plugin's files are in. */
export const pluginFolder = (plugin: Pick<AnyManifest, 'kind' | 'id'>): string => join(current().dir, plugin.kind, plugin.id);

/** `name` in the plugin's folder, as its real path, or null if it is not there or leads out of the folder. */
export async function pluginFile(plugin: Pick<AnyManifest, 'kind' | 'id'>, name: string): Promise<string | null> {
  try {
    const root = await realpath(pluginFolder(plugin));
    const file = await realpath(join(root, name));
    const rel = relative(root, file);
    return rel && !rel.startsWith('..') && !isAbsolute(rel) ? file : null;
  } catch {
    return null;
  }
}

