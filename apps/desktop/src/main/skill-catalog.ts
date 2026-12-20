// Only explicitly selected command text crosses this boundary. The website ZIP is for external agents.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import type { OfficialSkill, SkillCommand, SkillExample } from '../shared/api';
import { readManifest } from './plugins/manifest';
import { skill, skillPlugins } from './plugins/registry';
import { WebCatalog } from './web-catalog';
import { studioFetch } from './network';

const INDEX = process.env.OMS_SKILLS_INDEX || 'https://openmotion.studio/skills/index.json';
// Only the four display fields cross IPC. The catalog may contain unrelated or malformed metadata.
function sample(raw: unknown): SkillExample | undefined {
  const { example, exampleEn, output, outputEn } = raw as Partial<SkillExample>;
  const brief = (v: unknown): v is string => typeof v === 'string' && v.length <= 1000;
  const lines = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 10 && v.every(brief);
  if (brief(example) && brief(exampleEn) && lines(output) && lines(outputEn)) return { example, exampleEn, output, outputEn };
}

type Entry = { sample?: SkillExample; command: SkillCommand; version: string; url: string; bytes: number; sha256: string };
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const compare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });
const command = (p: ReturnType<typeof skillPlugins>[number]): SkillCommand => ({
  id: p.id, name: p.name, nameZh: p.nameZh ?? p.name, keywords: p.keywords ?? [],
  description: p.description ?? '', descriptionZh: p.descriptionZh ?? p.description ?? '',
});

function parse(raw: unknown): Entry {
  if (!raw || typeof raw !== 'object' || !('studio' in raw) || !('id' in raw) || !('version' in raw) ||
      !raw.studio || typeof raw.studio !== 'object') throw new Error('Missing command metadata.');
  const { manifest, bytes, sha256, url } = raw.studio as Record<string, unknown>;
  const m = readManifest(manifest, 'official command');
  if (m.kind !== 'skill' || m.activation !== 'command' || m.id === 'film' || m.id !== raw.id ||
      m.version !== raw.version || !/^(0|[1-9]\d{0,7})(\.(0|[1-9]\d{0,7})){2}$/.test(m.version) ||
      !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.id) || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(m.id) ||
      typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 1 || bytes > 32768 || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) ||
      url !== '/skills/' + m.id + '/guide-' + m.version + '-' + sha256.slice(0, 12) + '.md') throw new Error('Invalid command package.');
  return { sample: sample(raw), command: command(m), version: m.version, url, bytes, sha256 };
}

function verify(entry: Entry, data: Buffer) {
  if (data.length !== entry.bytes || hash(data) !== entry.sha256) throw new Error('Skill download failed verification.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  if (!text.trim() || text.includes('\0')) throw new Error('Invalid command text.');
  return text;
}

async function download(url: string, limit: number, get = studioFetch) {
  const response = await get(url, { signal: AbortSignal.timeout(8000), redirect: 'error', credentials: 'omit' });
  if (!response.ok || !response.body || response.redirected) throw new Error('Skills HTTP ' + response.status);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    if ((size += value.length) > limit) {
      await reader.cancel();
      throw new Error('Skill download too large.');
    }
    chunks.push(value);
  }
}

export class SkillCatalog {
  private readonly catalog = new WebCatalog(async get => {
    const data = JSON.parse((await download(this.index, 512 * 1024, get)).toString());
    if (data.schema !== 1 || !Array.isArray(data.skills)) throw new Error('Unknown Skills index.');
    const found = new Map<string, { entry: Entry; raw: unknown }>();
    for (const raw of data.skills) {
      if (!raw?.studio) continue;
      const entry = parse(raw);
      if (found.has(entry.command.id)) throw new Error('Duplicate command.');
      found.set(entry.command.id, { entry, raw });
    }
    return found;
  }, 3600000);
  private get remote() { return this.catalog.value ?? new Map<string, { entry: Entry; raw: unknown }>(); }
  private copies = new Map<string, { entry: Entry; text: string }>();
  private busy = new Set<string>();

  constructor(private dir: string, private index = INDEX) {
    let files: string[];
    try { files = readdirSync(dir); } catch { return; }
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const path = join(dir, file);
        const stat = lstatSync(path);
        if (!stat.isFile() || stat.size > 512 * 1024) continue;
        const { raw, text } = JSON.parse(readFileSync(path, 'utf8'));
        const entry = parse(raw);
        if (file === entry.command.id + '.json' && typeof text === 'string')
          this.copies.set(entry.command.id, { entry, text: verify(entry, Buffer.from(text)) });
      } catch { /* A broken copy never hides the bundled version. */ }
    }
  }

  private local() {
    const map = new Map<string, { command: SkillCommand; version: string; text?: string }>();
    for (const p of skillPlugins()) if (p.activation === 'command') map.set(p.id, { command: command(p), version: p.version });
    for (const [id, { entry, text }] of this.copies)
      if (compare(entry.version, map.get(id)?.version ?? '0') >= 0) map.set(id, { ...entry, text });
    return map;
  }

  commands() { return [...this.local().values()].map(v => v.command); }
  guide(id: string) { return this.local().get(id)?.text; }

  // A preview cannot install, activate a command, or request an arbitrary URL.
  async preview(id: unknown, digest: unknown) {
    if (typeof id !== 'string') throw new Error('Unknown Studio command.');
    if (digest === undefined) {
      if (id !== 'film' && !this.local().has(id)) throw new Error('Unknown Studio command.');
      return this.guide(id) ?? skill(id);
    }
    const entry = this.remote.get(id)?.entry;
    if (!entry || !this.catalog.fresh || digest !== entry.sha256) throw new Error('Refresh the Skills catalog.');
    return verify(entry, await download(new URL(entry.url, this.index).href, entry.bytes));
  }

  async list(force: boolean | 'local' = false) {
    if (force !== 'local') await this.catalog.refresh(studioFetch, force);
    const local = this.local();
    const items: OfficialSkill[] = [];
    for (const id of new Set([...local.keys(), ...this.remote.keys()])) {
      const here = local.get(id);
      const there = this.remote.get(id)?.entry;
      const installed = this.copies.get(id)?.entry.version;
      const builtinVersion = skillPlugins().find(p => p.id === id)?.version;
      if (!here && !this.catalog.fresh) continue;
      const available = this.catalog.fresh && there && (!here || compare(there.version, here.version) > 0) ? there : undefined;
      items.push({ ...(available ?? here)!.command, current: here?.version, installed, builtinVersion,
        sample: there?.sample ?? this.copies.get(id)?.entry.sample,
        latest: available?.version, digest: available?.sha256, bundled: !!builtinVersion });
    }
    return { items, offline: this.catalog.failed };
  }

  async change(id: unknown, digest: unknown) {
    if (typeof id !== 'string' || this.busy.has(id)) throw new Error('Invalid or busy command.');
    this.busy.add(id);
    try {
      const path = join(this.dir, id + '.json');
      if (digest === null) {
        if (!this.copies.has(id)) throw new Error('No local copy.');
        await rm(path, { force: true });
        this.copies.delete(id);
        return;
      }
      const choice = this.remote.get(id);
      if (!choice || choice.entry.sha256 !== digest || !this.catalog.fresh) throw new Error('Refresh the Skills catalog.');
      const { entry, raw } = choice;
      const current = this.local().get(id);
      if (current && (compare(entry.version, current.version) < 0 || (this.copies.has(id) && entry.version === current.version)))
        throw new Error('Older or duplicate skill.');
      const text = verify(entry, await download(new URL(entry.url, this.index).href, entry.bytes));
      if (!this.catalog.fresh || this.remote.get(id)?.entry.sha256 !== digest) throw new Error('Refresh the Skills catalog.');
      await mkdir(this.dir, { recursive: true });
      const tmp = path + '.' + randomUUID();
      try {
        await writeFile(tmp, JSON.stringify({ raw, text }), { flag: 'wx', mode: 0o600 });
        await rename(tmp, path);
      } finally { await rm(tmp, { force: true }); }
      this.copies.set(id, { entry, text });
    } finally { this.busy.delete(id); }
  }
}

let catalog: SkillCatalog | undefined;
export const officialSkills = () => catalog ??= new SkillCatalog(process.env.OMS_COMMANDS_DIR || join(homedir(), '.oms', 'commands'));
