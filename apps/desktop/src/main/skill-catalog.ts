// Only explicitly selected command text crosses this boundary. The website ZIP is for external agents.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import type { OfficialSkill, SkillCommand } from '../shared/api';
import { readManifest } from './plugins/manifest';
import { skillPlugins } from './plugins/registry';
import { studioFetch } from './network';

const INDEX = process.env.OMS_SKILLS_INDEX || 'https://openmotion.studio/skills/index.json';
type Entry = { command: SkillCommand; version: string; url: string; bytes: number; sha256: string };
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
  return { command: command(m), version: m.version, url, bytes, sha256 };
}

function verify(entry: Entry, data: Buffer) {
  if (data.length !== entry.bytes || hash(data) !== entry.sha256) throw new Error('Skill download failed verification.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  if (!text.trim() || text.includes('\0')) throw new Error('Invalid command text.');
  return text;
}

async function download(url: string, limit: number) {
  const response = await studioFetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error', credentials: 'omit' });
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
  private remote = new Map<string, { entry: Entry; raw: unknown }>();
  private copies = new Map<string, { entry: Entry; text: string }>();
  private next = 0;
  private pending?: Promise<void>;
  private offline = false;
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

  private async refresh() {
    try {
      const data = JSON.parse((await download(this.index, 512 * 1024)).toString());
      if (data.schema !== 1 || !Array.isArray(data.skills)) throw new Error('Unknown Skills index.');
      const found = new Map<string, { entry: Entry; raw: unknown }>();
      for (const raw of data.skills) {
        if (!raw?.studio) continue;
        const entry = parse(raw);
        if (found.has(entry.command.id)) throw new Error('Duplicate command.');
        found.set(entry.command.id, { entry, raw });
      }
      this.remote = found;
      this.offline = false;
      this.next = Date.now() + 3600000;
    } catch {
      this.offline = true;
      this.next = Date.now() + 30000;
    }
  }

  async list(force = false) {
    if (force || Date.now() >= this.next) {
      this.pending ??= this.refresh().finally(() => { this.pending = undefined; });
      await this.pending;
    }
    const local = this.local();
    const items: OfficialSkill[] = [];
    for (const id of new Set([...local.keys(), ...this.remote.keys()])) {
      const here = local.get(id);
      const there = this.remote.get(id)?.entry;
      const installed = this.copies.get(id)?.entry.version;
      const available = !this.offline && there && (!here || compare(there.version, here.version) > 0 || (!installed && there.version === here.version)) ? there : undefined;
      items.push({ ...(available ?? here)!.command, current: here?.version, installed,
        latest: available?.version, digest: available?.sha256, bundled: skillPlugins().some(p => p.id === id) });
    }
    return { items, offline: this.offline };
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
      if (!choice || choice.entry.sha256 !== digest || this.offline || Date.now() >= this.next) throw new Error('Refresh the Skills catalog.');
      const { entry, raw } = choice;
      const current = this.local().get(id);
      if (current && (compare(entry.version, current.version) < 0 || (this.copies.has(id) && entry.version === current.version)))
        throw new Error('Older or duplicate skill.');
      const text = verify(entry, await download(new URL(entry.url, this.index).href, entry.bytes));
      if (this.offline || this.remote.get(id)?.entry.sha256 !== digest) throw new Error('Refresh the Skills catalog.');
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
