// A plugin's oms.json, read and checked (docs/tech/plugins.md, "The manifest"): what it may say, and the settings a
// person gives it checked against what it says. Pure: no disk, no Electron, so oms and the tests use it as it is.

import { MANIFEST_VERSION, type AgentManifest, type AgentPlace, type AnyManifest, type ModelManifest, type PluginIcon, type PluginSetting, type SkillManifest, type VoiceCapability, type VoiceManifest } from '../../../../../plugins/sdk/plugin';

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** A host a plugin names: a lowercase name with a dot, or `*.` and one. No scheme, path, port or address. */
const HOST = /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const HEADER = /^[A-Za-z][A-Za-z0-9-]{0,63}$/;
const ENV = /^[A-Z][A-Z0-9_]{0,63}$/;
const CAPABILITIES: VoiceCapability[] = ['speak', 'voices', 'transcribe'];

class Refusal extends Error {}

/** A manifest's icon, if it names one: an SVG inside the plugin, and a colour to draw it on. */
function icon(raw: unknown): PluginIcon | undefined {
  if (raw === undefined) return undefined;
  const given = raw as Record<string, unknown> | null;
  if (!given || typeof given !== 'object') throw new Refusal('icon must be an object');
  if (typeof given.file !== 'string' || !/^[\w.-]+(\/[\w.-]+)*\.svg$/.test(given.file) || given.file.split('/').includes('..')) throw new Refusal('icon.file must be an .svg file inside the plugin');
  if (typeof given.background !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(given.background)) throw new Refusal('icon.background must be a colour as #RRGGBB');
  return { file: given.file, background: given.background };
}

function text(value: unknown, field: string, max = 300): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Refusal(`${field} must be text of at most ${max} characters`);
  return value;
}

/** The manifest in `json`, from the folder `where`; throws saying which field is wrong. */
export function readManifest(json: unknown, where: string): AnyManifest {
  try {
    if (json && typeof json === 'object' && (json as { kind?: unknown }).kind === 'model') return checkModel(json as Record<string, unknown>);
    if (json && typeof json === 'object' && (json as { kind?: unknown }).kind === 'skill') return checkSkill(json as Record<string, unknown>);
    if (json && typeof json === 'object' && (json as { kind?: unknown }).kind === 'agent') return checkAgent(json as Record<string, unknown>);
    return check(json);
  } catch (error) {
    if (error instanceof Refusal) throw new Error(`${where}/oms.json: ${error.message}.`);
    throw error;
  }
}

function check(json: unknown): VoiceManifest {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Refusal('it is not an object');
  const m = json as Record<string, unknown>;
  if (m.manifest !== MANIFEST_VERSION) throw new Refusal(`manifest must be ${MANIFEST_VERSION}`);
  if (m.kind !== 'voice') throw new Refusal('kind must be voice, model, skill or agent');
  if (typeof m.id !== 'string' || !ID.test(m.id)) throw new Refusal('id must be lowercase letters, digits and dashes');
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.version)) throw new Refusal('version must be as 1.0.0');
  const name = text(m.name, 'name', 60);
  const note = text(m.note, 'note');
  if (typeof m.order !== 'number' || !Number.isInteger(m.order)) throw new Refusal('order must be a whole number');
  const main = text(m.main, 'main');
  if (!/^[\w.-]+(\/[\w.-]+)*\.js$/.test(main) || main.split('/').includes('..')) throw new Refusal('main must be a .js file inside the plugin');

  if (!Array.isArray(m.hosts) || !m.hosts.length) throw new Refusal('hosts must name at least one host');
  for (const host of m.hosts) if (typeof host !== 'string' || !HOST.test(host) || !/[a-z]/.test(host.slice(host.lastIndexOf('.') + 1))) throw new Refusal(`hosts: ${String(host)} is not a host name`);

  const credential = m.credential as Record<string, unknown> | undefined;
  if (!credential || typeof credential !== 'object') throw new Refusal('credential is missing');
  if (typeof credential.header !== 'string' || !HEADER.test(credential.header)) throw new Refusal('credential.header must be a header name');
  if (credential.scheme !== undefined && credential.scheme !== 'Bearer') throw new Refusal('credential.scheme must be Bearer or left out');
  if (typeof credential.env !== 'string' || !ENV.test(credential.env)) throw new Refusal('credential.env must be an environment variable');

  const translations = m.translations as { zh?: unknown } | undefined;
  const zh = translations?.zh;
  if (!zh || typeof zh !== 'object' || Array.isArray(zh) || Object.values(zh).some((v) => typeof v !== 'string')) throw new Refusal('translations.zh must map English to Chinese');
  const translated = (value: string, field: string) => {
    if (!Object.hasOwn(zh, value)) throw new Refusal(`${field} "${value}" has no Chinese in translations.zh`);
    return value;
  };
  translated(note, 'note');

  if (!m.settings || typeof m.settings !== 'object' || Array.isArray(m.settings)) throw new Refusal('settings must be an object');
  const settings: Record<string, PluginSetting> = {};
  for (const [key, raw] of Object.entries(m.settings as Record<string, unknown>)) {
    if (!/^[a-z][A-Za-z0-9]{0,30}$/.test(key) || key === 'kind' || key === 'key' || key === 'voiceId') throw new Refusal(`settings: ${key} is not a setting's name`);
    settings[key] = setting(raw, `settings.${key}`, translated);
  }

  if (!Array.isArray(m.capabilities) || m.capabilities.some((c) => !CAPABILITIES.includes(c as VoiceCapability))) throw new Refusal(`capabilities must be among ${CAPABILITIES.join(', ')}`);
  if (!m.capabilities.includes('speak') || !m.capabilities.includes('voices')) throw new Refusal('a voice speaks and lists its voices');

  const guide = m.guide as Record<string, unknown> | undefined;
  if (!guide || !Array.isArray(guide.steps) || !guide.steps.length) throw new Refusal('guide.steps must say how to get a key');
  const steps = guide.steps.map((step, i) => translated(text(step, `guide.steps[${i}]`), `guide.steps[${i}]`));
  const link = text(guide.link, 'guide.link', 500);
  if (!link.startsWith('https://')) throw new Refusal('guide.link must be an https address');
  const linkLabel = translated(text(guide.linkLabel, 'guide.linkLabel', 80), 'guide.linkLabel');

  const mark = icon(m.icon);
  return {
    manifest: MANIFEST_VERSION,
    kind: 'voice',
    id: m.id,
    version: m.version,
    name,
    ...(mark ? { icon: mark } : {}),
    note,
    order: m.order,
    main,
    hosts: m.hosts as string[],
    credential: { header: credential.header, ...(credential.scheme ? { scheme: 'Bearer' as const } : {}), env: credential.env },
    settings,
    capabilities: m.capabilities as VoiceCapability[],
    guide: { steps, link, linkLabel },
    translations: { zh: zh as Record<string, string> },
  };
}

/** A skill: its text, a Markdown file in its folder. */
function checkSkill(m: Record<string, unknown>): SkillManifest {
  if (m.manifest !== MANIFEST_VERSION) throw new Refusal(`manifest must be ${MANIFEST_VERSION}`);
  if (typeof m.id !== 'string' || !ID.test(m.id)) throw new Refusal('id must be lowercase letters, digits and dashes');
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.version)) throw new Refusal('version must be as 1.0.0');
  const name = text(m.name, 'name', 60);
  const file = text(m.file, 'file');
  if (!/^[\w.-]+(\/[\w.-]+)*\.md$/.test(file) || file.split('/').includes('..')) throw new Refusal('file must be a .md file inside the plugin');
  const mark = icon(m.icon);
  return { manifest: MANIFEST_VERSION, kind: 'skill', id: m.id, version: m.version, name, ...(mark ? { icon: mark } : {}), file };
}


/** A model preset: data only, its address one a provider can be (https, or plain http on this machine). */
function checkModel(m: Record<string, unknown>): ModelManifest {
  if (m.manifest !== MANIFEST_VERSION) throw new Refusal(`manifest must be ${MANIFEST_VERSION}`);
  if (typeof m.id !== 'string' || !ID.test(m.id)) throw new Refusal('id must be lowercase letters, digits and dashes');
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.version)) throw new Refusal('version must be as 1.0.0');
  const name = text(m.name, 'name', 60);
  const note = text(m.note, 'note', 80);
  if (typeof m.order !== 'number' || !Number.isInteger(m.order)) throw new Refusal('order must be a whole number');
  if (m.protocol !== 'anthropic' && m.protocol !== 'openai') throw new Refusal('protocol must be anthropic or openai');
  const baseUrl = text(m.baseUrl, 'baseUrl', 300);
  if (!/^https:\/\/([a-z0-9.-]+(\/[\w./-]*)?)?$/.test(baseUrl) && !/^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}(\/[\w./-]*)?$/.test(baseUrl))
    throw new Refusal('baseUrl must be an https address, or http on this machine');
  if (typeof m.model !== 'string' || m.model.length > 120 || /\s/.test(m.model)) throw new Refusal('model must be a model name, or empty');
  if (typeof m.images !== 'boolean') throw new Refusal('images must be true or false');
  const zh = (m.translations as { zh?: unknown } | undefined)?.zh;
  if (!zh || typeof zh !== 'object' || Array.isArray(zh) || Object.values(zh).some((v) => typeof v !== 'string')) throw new Refusal('translations.zh must map English to Chinese');
  if (!Object.hasOwn(zh, note)) throw new Refusal(`note "${note}" has no Chinese in translations.zh`);
  const mark = icon(m.icon);
  return { manifest: MANIFEST_VERSION, kind: 'model', id: m.id, version: m.version, name, ...(mark ? { icon: mark } : {}), note, order: m.order, protocol: m.protocol, baseUrl, model: m.model, images: m.images, translations: { zh: zh as Record<string, string> } };
}

/** A path a place may name: from the home folder (`~/`), an environment variable (`%NAME%`) or the root, never back up. */
function placePath(value: unknown, field: string): string {
  const path = text(value, field, 300);
  if (!/^(~\/|%[A-Za-z_][A-Za-z0-9_]*%[\\/]|\/)/.test(path) || /(^|[\\/])\.\.([\\/]|$)/.test(path)) throw new Refusal(`${field} must start at ~/, an environment variable or the root`);
  return path;
}

/** A coding agent: data only, naming a protocol the Studio speaks and where its vendor installs it. */
function checkAgent(m: Record<string, unknown>): AgentManifest {
  if (m.manifest !== MANIFEST_VERSION) throw new Refusal(`manifest must be ${MANIFEST_VERSION}`);
  if (typeof m.id !== 'string' || !ID.test(m.id)) throw new Refusal('id must be lowercase letters, digits and dashes');
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.version)) throw new Refusal('version must be as 1.0.0');
  const name = text(m.name, 'name', 60);
  const note = text(m.note, 'note', 80);
  if (typeof m.order !== 'number' || !Number.isInteger(m.order)) throw new Refusal('order must be a whole number');
  if (m.protocol !== 'claude-stream' && m.protocol !== 'codex-app-server' && m.protocol !== 'acp') throw new Refusal('protocol must be claude-stream, codex-app-server or acp');
  const given = m.places as Record<string, unknown> | undefined;
  if (!given || typeof given !== 'object') throw new Refusal('places must say where it is on win32, darwin and linux');
  const places = {} as AgentManifest['places'];
  for (const platform of ['win32', 'darwin', 'linux'] as const) {
    const list = given[platform];
    if (!Array.isArray(list)) throw new Refusal(`places.${platform} must list places`);
    places[platform] = list.map((place, i): AgentPlace => {
      const field = `places.${platform}[${i}]`;
      if (typeof place === 'string') return placePath(place, field);
      const pair = place as Record<string, unknown> | null;
      if (!pair || typeof pair !== 'object') throw new Refusal(`${field} must be a path, or a node and a script`);
      return { node: placePath(pair.node, `${field}.node`), script: placePath(pair.script, `${field}.script`) };
    });
  }
  if (!Array.isArray(m.args) || m.args.some((a) => typeof a !== 'string' || !/^[\w-][\w.=-]{0,40}$/.test(a))) throw new Refusal('args must be words, as acp or --acp');
  if (m.protocol === 'acp' && !m.args.length) throw new Refusal('args must say how it starts its ACP server');
  if (typeof m.minVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.minVersion)) throw new Refusal('minVersion must be as 1.0.0');
  const install = text(m.install, 'install', 300);
  if (!install.startsWith('https://')) throw new Refusal('install must be an https address');
  const signIn = text(m.signIn, 'signIn', 80);
  if (m.sessionApprovals !== undefined && typeof m.sessionApprovals !== 'boolean') throw new Refusal('sessionApprovals must be true or false');
  if (m.trust !== undefined && !Array.isArray(m.trust)) throw new Refusal('trust must list files');
  const trust = ((m.trust as unknown[] | undefined) ?? []).map((file, i) => placePath(file, `trust[${i}]`));
  if (m.models !== undefined && !Array.isArray(m.models)) throw new Refusal('models must list models');
  const models = ((m.models as unknown[] | undefined) ?? []).map((raw, i) => {
    const model = raw as Record<string, unknown> | null;
    const efforts = model?.efforts;
    if (!Array.isArray(efforts) || efforts.some((e) => typeof e !== 'string' || !/^[a-z]{1,20}$/.test(e))) throw new Refusal(`models[${i}].efforts must list efforts`);
    return { id: text(model?.id, `models[${i}].id`, 80), name: text(model?.name, `models[${i}].name`, 80), efforts: efforts as string[] };
  });
  const zh = (m.translations as { zh?: unknown } | undefined)?.zh;
  if (!zh || typeof zh !== 'object' || Array.isArray(zh) || Object.values(zh).some((v) => typeof v !== 'string')) throw new Refusal('translations.zh must map English to Chinese');
  if (!Object.hasOwn(zh, note)) throw new Refusal(`note "${note}" has no Chinese in translations.zh`);
  const mark = icon(m.icon);
  return {
    manifest: MANIFEST_VERSION,
    kind: 'agent',
    id: m.id,
    version: m.version,
    name,
    ...(mark ? { icon: mark } : {}),
    note,
    order: m.order,
    protocol: m.protocol,
    places,
    args: m.args as string[],
    minVersion: m.minVersion,
    install,
    signIn,
    ...(m.sessionApprovals ? { sessionApprovals: true } : {}),
    ...(trust.length ? { trust } : {}),
    ...(models.length ? { models } : {}),
    translations: { zh: zh as Record<string, string> },
  };
}

function setting(raw: unknown, field: string, translated: (value: string, field: string) => string): PluginSetting {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Refusal(`${field} must be an object`);
  const s = raw as Record<string, unknown>;
  const out: PluginSetting = { label: translated(text(s.label, `${field}.label`, 80), `${field}.label`) };
  if (s.enum !== undefined) {
    if (!Array.isArray(s.enum) || !s.enum.length) throw new Refusal(`${field}.enum must list values`);
    out.enum = s.enum.map((e, i) => {
      const entry = e as Record<string, unknown>;
      return { value: text(entry?.value, `${field}.enum[${i}].value`, 80), label: translated(text(entry?.label, `${field}.enum[${i}].label`, 80), `${field}.enum[${i}].label`) };
    });
  }
  if (s.pattern !== undefined) {
    const pattern = text(s.pattern, `${field}.pattern`, 200);
    try {
      new RegExp(pattern, 'u');
    } catch {
      throw new Refusal(`${field}.pattern is not a pattern`);
    }
    out.pattern = pattern;
  }
  if (!out.enum === !out.pattern) throw new Refusal(`${field} must have an enum or a pattern, not both`);
  if (s.optional !== undefined) {
    if (typeof s.optional !== 'boolean') throw new Refusal(`${field}.optional must be true or false`);
    out.optional = s.optional;
  }
  if (s.default !== undefined) out.default = text(s.default, `${field}.default`, 80);
  if (s.placeholder !== undefined) out.placeholder = text(s.placeholder, `${field}.placeholder`, 80);
  if (s.missing !== undefined) out.missing = translated(text(s.missing, `${field}.missing`), `${field}.missing`);
  if (s.env !== undefined) {
    if (typeof s.env !== 'string' || !ENV.test(s.env)) throw new Refusal(`${field}.env must be an environment variable`);
    out.env = s.env;
  }
  if (out.default !== undefined && !fits(out, out.default)) throw new Refusal(`${field}.default does not fit the setting`);
  return out;
}

const fits = (s: PluginSetting, value: string) => (s.enum ? s.enum.some((e) => e.value === value) : new RegExp(`^(?:${s.pattern})$`, 'u').test(value));

/**
 * The settings a form or an environment gave, checked against the plugin's: each trimmed, a default where it says
 * one and none was given, nothing it does not name. Throws the plugin's own message for one missing, else which one
 * does not fit.
 */
export function checkSettings(plugin: VoiceManifest, given: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, s] of Object.entries(plugin.settings)) {
    const raw = given[key];
    const value = typeof raw === 'string' ? raw.trim() : raw === undefined || raw === null ? '' : undefined;
    const what = s.label.replace(/\s*\(.*\)$/, '').toLowerCase();
    if (value === undefined) throw new Error(`${plugin.name}'s ${what} must be text.`);
    const chosen = value || s.default || '';
    if (!chosen) {
      if (s.optional) continue;
      throw new Error(s.missing ?? `${plugin.name} needs its ${what}.`);
    }
    if (!fits(s, chosen)) throw new Error(`${plugin.name} does not take “${chosen}” as its ${what}.`);
    out[key] = chosen;
  }
  return out;
}
