// A plugin's oms.json, read and checked (docs/tech/plugins.md, "The manifest"): what it may say, and the settings a
// person gives it checked against what it says. Pure: no disk, no Electron, so oms and the tests use it as it is.

import { MANIFEST_VERSION, type AgentManifest, type AgentPlace, type AnyManifest, type McpCategory, type McpManifest, type McpStdio, type PluginIcon, type PluginSetting, type SkillManifest, type VoiceCapability, type VoiceManifest } from '../../../../../plugins/sdk/plugin';

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** A host a plugin names: a lowercase name with a dot, or `*.` and one. No scheme, path, port or address. */
const HOST = /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const HEADER = /^[A-Za-z][A-Za-z0-9-]{0,63}$/;
const ENV = /^[A-Z][A-Z0-9_]{0,63}$/;
const CAPABILITIES: VoiceCapability[] = ['speak', 'voices', 'transcribe', 'pause', 'clone'];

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
    if (json && typeof json === 'object' && (json as { kind?: unknown }).kind === 'skill') return checkSkill(json as Record<string, unknown>);
    if (json && typeof json === 'object' && (json as { kind?: unknown }).kind === 'agent') return checkAgent(json as Record<string, unknown>);
    if (json && typeof json === 'object' && (json as { kind?: unknown }).kind === 'mcp') return checkMcp(json as Record<string, unknown>);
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
  if (m.kind !== 'voice') throw new Refusal('kind must be voice, skill, agent or mcp');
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
  if (m.capabilities.includes('clone') !== (m.cloning !== undefined)) throw new Refusal('a voice that clones says what a clone costs in cloning, and only one that clones');
  const cloning = m.cloning === undefined ? undefined : translated(text(m.cloning, 'cloning', 400), 'cloning');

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
    ...(cloning ? { cloning } : {}),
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
  if (m.activation !== undefined && m.activation !== 'command' && !(m.activation === 'always' && m.id === 'film'))
    throw new Refusal('only Film may be always active');
  if (m.note === undefined || m.activation === 'command') {
    const base = { manifest: MANIFEST_VERSION, kind: 'skill', id: m.id, version: m.version, name, ...(mark ? { icon: mark } : {}), file } as const;
    // Older, non-command plugins stay out of the picker.
    if (m.activation === undefined) return base;
    if (m.activation === 'always' && m.id === 'film') return { ...base, activation: 'always' };
    if (m.activation !== 'command' || m.id === 'film') throw new Refusal('only Film may be always active, other skills use command');
    const keywords = m.keywords ?? [];
    if (!Array.isArray(keywords) || keywords.length > 32) throw new Refusal('keywords must be a list of up to 32 words');
    return {
      ...base, activation: 'command', description: text(m.description, 'description'),
      nameZh: text(m.nameZh ?? name, 'nameZh', 60), descriptionZh: text(m.descriptionZh ?? m.description, 'descriptionZh'),
      keywords: keywords.map((word) => text(word, 'keyword', 60)),
    };
  }
  const note = text(m.note, 'note', 120);
  const zh = (m.translations as { zh?: unknown } | undefined)?.zh;
  if (!zh || typeof zh !== 'object' || Array.isArray(zh) || Object.values(zh).some((v) => typeof v !== 'string')) throw new Refusal('translations.zh must map English to Chinese');
  if (!Object.hasOwn(zh, note)) throw new Refusal(`note "${note}" has no Chinese in translations.zh`);
  return { manifest: MANIFEST_VERSION, kind: 'skill', id: m.id, version: m.version, name, ...(mark ? { icon: mark } : {}), ...(m.id === 'film' ? { activation: 'always' as const } : {}), note, translations: { zh: zh as Record<string, string> }, file };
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
  if (m.agentsMd !== undefined && m.agentsMd !== 'studio') throw new Refusal('agentsMd must be studio');
  if (m.mcpTimeout !== undefined && !(Number.isInteger(m.mcpTimeout) && (m.mcpTimeout as number) >= 30 && (m.mcpTimeout as number) <= 3600))
    throw new Refusal('mcpTimeout must be seconds, 30 to 3600');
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
    ...(m.agentsMd ? { agentsMd: 'studio' as const } : {}),
    ...(m.mcpTimeout !== undefined ? { mcpTimeout: m.mcpTimeout as number } : {}),
    ...(trust.length ? { trust } : {}),
    ...(models.length ? { models } : {}),
    translations: { zh: zh as Record<string, string> },
  };
}

const MCP_CATEGORIES: McpCategory[] = ['media', '3d', 'research', 'data'];

/** A package pinned to its version, as npx and uvx take it: `name@1.2.3`, or `@scope/name@1.2.3` for npm. */
const PINNED = /^(@[a-z0-9][a-z0-9._-]*\/)?[A-Za-z0-9][A-Za-z0-9._-]*@\d+\.\d+\.\d+(-[A-Za-z0-9.]+)?$/;

/** A local server's program: a vendor's package pinned to its version, started through npx or uvx (ADR 0033). */
function checkStdio(raw: unknown): McpStdio {
  const st = raw as Record<string, unknown> | null;
  if (!st || typeof st !== 'object' || Array.isArray(st)) throw new Refusal('stdio must be an object');
  if (st.runtime !== 'npx' && st.runtime !== 'uvx') throw new Refusal('stdio.runtime must be npx or uvx');
  if (typeof st.package !== 'string' || !PINNED.test(st.package)) throw new Refusal('stdio.package must be a name pinned to its version, as name@1.2.3');
  if (st.args !== undefined && (!Array.isArray(st.args) || st.args.length > 20 || st.args.some((a) => typeof a !== 'string' || !/^[^\s\u0000-\u001f]{1,200}$/.test(a)))) throw new Refusal('stdio.args must be words');
  if (st.env !== undefined && (!st.env || typeof st.env !== 'object' || Array.isArray(st.env))) throw new Refusal('stdio.env must map variables to values');
  const env = Object.entries((st.env ?? {}) as Record<string, unknown>);
  for (const [name, value] of env) if (!ENV.test(name) || typeof value !== 'string' || !/^[^\u0000-\u001f]{0,500}$/.test(value)) throw new Refusal(`stdio.env: ${name} must be a variable with a value`);
  return {
    runtime: st.runtime,
    package: st.package,
    ...(st.args && (st.args as string[]).length ? { args: st.args as string[] } : {}),
    ...(env.length ? { env: Object.fromEntries(env) as Record<string, string> } : {}),
  };
}

/** An MCP server the Studio recommends: data only, its vendor's https address or package, and how its key is given. */
function checkMcp(m: Record<string, unknown>): McpManifest {
  if (m.manifest !== MANIFEST_VERSION) throw new Refusal(`manifest must be ${MANIFEST_VERSION}`);
  if (typeof m.id !== 'string' || !ID.test(m.id)) throw new Refusal('id must be lowercase letters, digits and dashes');
  if (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.version)) throw new Refusal('version must be as 1.0.0');
  const name = text(m.name, 'name', 60);
  const note = text(m.note, 'note', 120);
  if (typeof m.order !== 'number' || !Number.isInteger(m.order)) throw new Refusal('order must be a whole number');
  if (!MCP_CATEGORIES.includes(m.category as McpCategory)) throw new Refusal(`category must be ${MCP_CATEGORIES.join(', ')}`);
  if ((m.url === undefined) === (m.stdio === undefined)) throw new Refusal('an mcp server has a url or stdio, and not both');
  let url: string | undefined;
  if (m.url !== undefined) {
    let address: URL;
    try {
      address = new URL(text(m.url, 'url', 300));
    } catch {
      throw new Refusal('url must be an https address');
    }
    // A key goes in a header, never in the address, where it would show in logs and lists.
    if (address.protocol !== 'https:' || !HOST.test(address.hostname) || address.username || address.password || address.search || address.hash) throw new Refusal('url must be an https address with no query');
    url = address.href;
  }
  const stdio = m.stdio === undefined ? undefined : checkStdio(m.stdio);
  if (m.oauth !== undefined && m.oauth !== true) throw new Refusal('oauth must be true or left out');
  // A server signed in to in the browser takes no key beside it, and only a remote one can be.
  if (m.oauth && (!url || m.credential !== undefined)) throw new Refusal('oauth is for a remote server with no credential');
  let credential: McpManifest['credential'];
  if (m.credential !== undefined) {
    const c = m.credential as Record<string, unknown> | null;
    if (!c || typeof c !== 'object') throw new Refusal('credential must be an object');
    if (c.optional !== undefined && typeof c.optional !== 'boolean') throw new Refusal('credential.optional must be true or false');
    if (url) {
      if (typeof c.header !== 'string' || !HEADER.test(c.header)) throw new Refusal('credential.header must be a header name');
      if (c.scheme !== undefined && c.scheme !== 'Bearer' && c.scheme !== 'Key') throw new Refusal('credential.scheme must be Bearer, Key or left out');
      credential = { header: c.header, ...(c.scheme ? { scheme: c.scheme } : {}), ...(c.optional ? { optional: true } : {}) };
    } else {
      if (typeof c.env !== 'string' || !ENV.test(c.env)) throw new Refusal('credential.env must be an environment variable');
      // Only a key the Studio keeps for one of its own services may be shared.
      if (c.shares !== undefined && (typeof c.shares !== 'string' || !/^voice:[a-z0-9-]{1,40}$/.test(c.shares))) throw new Refusal('credential.shares must name a voice key, as voice:minimax');
      credential = { env: c.env, ...(c.optional ? { optional: true } : {}), ...(c.shares ? { shares: c.shares } : {}) };
    }
  }
  if (m.tools !== undefined && (!m.tools || typeof m.tools !== 'object' || Array.isArray(m.tools))) throw new Refusal('tools must map tools to allow, ask or off');
  const tools = Object.entries((m.tools ?? {}) as Record<string, unknown>);
  for (const [tool, choice] of tools) if (!/^[A-Za-z0-9_./-]{1,128}$/.test(tool) || (choice !== 'allow' && choice !== 'ask' && choice !== 'off')) throw new Refusal(`tools: ${tool} must be allow, ask or off`);
  if (m.costs !== undefined && typeof m.costs !== 'boolean') throw new Refusal('costs must be true or false');
  const zh = (m.translations as { zh?: unknown } | undefined)?.zh;
  if (!zh || typeof zh !== 'object' || Array.isArray(zh) || Object.values(zh).some((v) => typeof v !== 'string')) throw new Refusal('translations.zh must map English to Chinese');
  const translated = (value: string, field: string) => {
    if (!Object.hasOwn(zh, value)) throw new Refusal(`${field} "${value}" has no Chinese in translations.zh`);
    return value;
  };
  translated(note, 'note');
  if (m.settings !== undefined && (!m.settings || typeof m.settings !== 'object' || Array.isArray(m.settings))) throw new Refusal('settings must be an object');
  const settings: Record<string, PluginSetting> = {};
  for (const [key, raw] of Object.entries((m.settings ?? {}) as Record<string, unknown>)) {
    if (!/^[a-z][A-Za-z0-9]{0,30}$/.test(key)) throw new Refusal(`settings: ${key} is not a setting's name`);
    if (!stdio) throw new Refusal('settings are for a local server');
    settings[key] = setting(raw, `settings.${key}`, translated);
  }
  for (const arg of stdio?.args ?? []) for (const [, name] of arg.matchAll(/\{settings\.([A-Za-z0-9]+)\}/g)) if (!settings[name!]) throw new Refusal(`stdio.args: {settings.${name}} is not a setting`);
  const guide = m.guide as Record<string, unknown> | undefined;
  if (!guide || !Array.isArray(guide.steps) || !guide.steps.length) throw new Refusal('guide.steps must say how to get a key');
  const steps = guide.steps.map((step, i) => translated(text(step, `guide.steps[${i}]`), `guide.steps[${i}]`));
  const link = text(guide.link, 'guide.link', 500);
  if (!link.startsWith('https://')) throw new Refusal('guide.link must be an https address');
  const linkLabel = translated(text(guide.linkLabel, 'guide.linkLabel', 80), 'guide.linkLabel');
  const mark = icon(m.icon);
  return {
    manifest: MANIFEST_VERSION,
    kind: 'mcp',
    id: m.id,
    version: m.version,
    name,
    ...(mark ? { icon: mark } : {}),
    note,
    order: m.order,
    category: m.category as McpCategory,
    ...(url ? { url } : {}),
    ...(stdio ? { stdio } : {}),
    ...(credential ? { credential } : {}),
    ...(m.oauth ? { oauth: true as const } : {}),
    ...(Object.keys(settings).length ? { settings } : {}),
    ...(tools.length ? { tools: Object.fromEntries(tools) as McpManifest['tools'] } : {}),
    ...(m.costs ? { costs: true } : {}),
    guide: { steps, link, linkLabel },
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
      const value = text(entry?.value, `${field}.enum[${i}].value`, 80);
      const label = translated(text(entry?.label, `${field}.enum[${i}].label`, 80), `${field}.enum[${i}].label`);
      if (entry?.link === undefined) return { value, label };
      const link = text(entry.link, `${field}.enum[${i}].link`, 500);
      if (!link.startsWith('https://')) throw new Refusal(`${field}.enum[${i}].link must be an https address`);
      return { value, label, link };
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
export function checkSettings(plugin: { name: string; settings?: Record<string, PluginSetting> }, given: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, s] of Object.entries(plugin.settings ?? {})) {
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
