// The person's own skills (ADR 0065): a library of folders, each holding one SKILL.md in the Agent Skills format, in
// ~/.oms/skills/. A skill acts only when the person names it with / in the composer; the Studio then gives its text in
// the person's message (skillTurn), the same way for every agent. A skill is installed from a folder, an .md file, a
// .skill or .zip file, what `npx skills add` is given (a GitHub repository or a link, downloaded here), or another
// agent's skills folder (only its SKILL.md taken out, shown whole first), made or edited in Plugins, and uninstalled to the system's
// trash. library.json records how each came in, for the page alone. Nothing here runs a skill's scripts or reads its
// other files.

import { studioFetch } from './network';
import { officialSkills } from './skill-catalog';
import { isBuiltinId } from '../shared/builtin-commands';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import type { AgentSkill, ChatItem, SkillChoices, SkillFields, SkillOrigin, SkillPreview, SkillView } from '../shared/api';

/** The largest SKILL.md the Studio keeps: about 8,000 tokens, so three named at once fit any model it offers. */
export const SKILL_BYTES = 32 * 1024;
/** How many skills a conversation names at once. */
export const NAMED_SKILLS = 3;
/** The largest .skill or .zip file read for its SKILL.md. */
export const SKILL_ARCHIVE_BYTES = 16 * 1024 * 1024;
const SKILL_MD = 'SKILL.md';
const LIBRARY_JSON = 'library.json';
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DESCRIPTION_MAX = 1024;
/** How many names of what a source held besides SKILL.md are listed as left behind. */
const LEFT_LISTED = 20;

/** The person's skills: OMS_SKILLS_DIR, else ~/.oms/skills. */
export const skillLibrary = (): string => process.env.OMS_SKILLS_DIR || join(homedir(), '.oms', 'skills');

/** A skill the person named for a conversation, and what the agent was last given of it (ADR 0065). */
export interface NamedSkill {
  name: string;
  /** The SHA-256 of the SKILL.md last given, and the index in the conversation's items of the message that carried it. */
  given?: { digest: string; at: number };
}

/** Refuses a name that is not a skill's: lowercase letters, digits and single hyphens, at most 64. */
export function checkSkillName(name: unknown): string {
  if (typeof name !== 'string' || name.length > 64 || !NAME.test(name)) {
    throw new Error("A skill's name is lowercase letters, digits and single hyphens, at most 64.");
  }
  return name;
}

// ---------------------------------------------------------------------------------------------------------------------
// SKILL.md

/**
 * SKILL.md's fields, read and checked. The front matter is read here, with no YAML library: `name` and `description`
 * as a plain, quoted or block scalar; every other key's lines kept as `rest`, byte for byte, and never read.
 */
export function readSkillFile(text: string): SkillFields & { rest: string } {
  if (Buffer.byteLength(text, 'utf8') > SKILL_BYTES) throw new Error("A skill's SKILL.md is at most 32 KiB.");
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const end = lines[0]?.trimEnd() === '---' ? lines.findIndex((line, i) => i > 0 && line.trimEnd() === '---') : -1;
  if (end < 0) throw new Error('SKILL.md opens with its front matter between two lines of ---.');
  const values = new Map<string, string>();
  const rest: string[] = [];
  let i = 1;
  while (i < end) {
    const line = lines[i]!;
    if (!line.trim() || /^\s*#/.test(line)) {
      i++;
      continue;
    }
    const key = /^([A-Za-z0-9_-]+):(.*)$/.exec(line);
    if (!key) throw new Error(`The front matter of SKILL.md cannot be read at line ${i + 1}.`);
    // The key's own lines: those indented under it, and blank lines between them.
    let next = i + 1;
    while (next < end && (/^\s/.test(lines[next]!) || !lines[next]!.trim())) next++;
    const own = lines.slice(i + 1, next);
    if (key[1] === 'name' || key[1] === 'description') values.set(key[1], scalar(key[2]!, own, i + 1));
    else rest.push(line, ...own);
    i = next;
  }
  const name = checkSkillName(values.get('name') ?? '');
  const description = (values.get('description') ?? '').replace(/\s+/g, ' ').trim();
  if (!description || description.length > DESCRIPTION_MAX) throw new Error('A skill needs a description of at most 1024 characters.');
  const body = lines.slice(end + 1).join('\n').replace(/^\s*\n/, '');
  if (!body.trim()) throw new Error('A skill needs its instructions after the front matter.');
  while (rest.length && !rest.at(-1)!.trim()) rest.pop();
  return { name, description, body, rest: rest.length ? `${rest.join('\n')}\n` : '' };
}

/** One value of the front matter: what follows `key:` on its line, and the lines indented under it. */
function scalar(head: string, own: string[], at: number): string {
  const value = head.trim();
  const block = /^([|>])[-+0-9]*\s*(#.*)?$/.exec(value);
  if (block) {
    const indent = Math.min(...own.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
    const kept = own.map((l) => l.slice(Number.isFinite(indent) ? indent : 0)).join('\n').replace(/\s+$/, '');
    return block[1] === '|' ? kept : kept.split(/\n{2,}/).map((p) => p.replace(/\n/g, ' ')).join('\n');
  }
  if (value.startsWith('"')) {
    const quoted = /^("(?:[^"\\]|\\.)*")\s*(#.*)?$/.exec(value);
    try {
      if (quoted) return JSON.parse(quoted[1]!) as string;
    } catch {
      // An escape YAML has and JSON lacks: said below as any other.
    }
    throw new Error(`The front matter of SKILL.md cannot be read at line ${at}.`);
  }
  if (value.startsWith("'")) {
    const quoted = /^'((?:[^']|'')*)'\s*(#.*)?$/.exec(value);
    if (!quoted) throw new Error(`The front matter of SKILL.md cannot be read at line ${at}.`);
    return quoted[1]!.replace(/''/g, "'");
  }
  // A plain scalar, which may go on over the lines indented under it.
  return [value, ...own.map((l) => l.trim())].filter(Boolean).join(' ').replace(/\s+#.*$/, '');
}

/** A SKILL.md from its fields, `rest` after name and description. readSkillFile reads back the same fields. */
export function writeSkillFile(fields: SkillFields & { rest?: string }): string {
  const description = fields.description.replace(/\s+/g, ' ').trim();
  return `---\nname: ${fields.name}\ndescription: ${JSON.stringify(description)}\n${fields.rest ?? ''}---\n\n${fields.body.replace(/^\s*\n/, '')}`;
}

/** Fields as the renderer or an agent sent them, made a SKILL.md and checked as one read from disk would be. */
export function skillFileOf(raw: unknown, rest = ''): { fields: SkillFields; text: string } {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const fields: SkillFields = {
    name: typeof given.name === 'string' ? given.name.trim() : '',
    description: typeof given.description === 'string' ? given.description : '',
    body: typeof given.body === 'string' ? given.body : '',
  };
  checkSkillName(fields.name);
  const text = writeSkillFile({ ...fields, rest });
  const read = readSkillFile(text);
  return { fields: { name: read.name, description: read.description, body: read.body }, text };
}

const digestOf = (text: string): string => createHash('sha256').update(text).digest('hex');

// ---------------------------------------------------------------------------------------------------------------------
// The library

type Origins = Record<string, SkillOrigin>;

async function origins(): Promise<Origins> {
  try {
    const saved = JSON.parse(await readFile(join(skillLibrary(), LIBRARY_JSON), 'utf8')) as { skills?: unknown };
    const out: Origins = {};
    for (const [name, origin] of Object.entries(saved.skills && typeof saved.skills === 'object' ? saved.skills : {})) {
      const o = origin as Record<string, unknown>;
      if (o?.kind === 'made') out[name] = { kind: 'made' };
      else if (o?.kind === 'installed' && typeof o.from === 'string') out[name] = { kind: 'installed', from: o.from };
    }
    return out;
  } catch {
    // None yet, or a file the person broke: the page shows no origins, and the next write makes it whole again.
    return {};
  }
}

async function saveOrigins(change: (all: Origins) => void): Promise<void> {
  const all = await origins();
  change(all);
  await writeAtomic(join(skillLibrary(), LIBRARY_JSON), `${JSON.stringify({ skills: all }, null, 2)}\n`);
}

async function writeAtomic(file: string, text: string): Promise<void> {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, text);
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** Whether a file's name is SKILL.md's, in any case: skills are shared as skill.md and Skill.md too. */
const isSkillMd = (name: string): boolean => name.toLowerCase() === SKILL_MD.toLowerCase();

/** A SKILL.md read from a folder: refused unread when it is a link, not a file, or too large. */
async function readSkillAt(folder: string): Promise<string> {
  const name = (await readdir(folder)).find(isSkillMd);
  if (!name) throw new Error('It holds no SKILL.md.');
  return readSkillMd(join(folder, name), 'Its SKILL.md is not a file.');
}

/** A SKILL.md, wherever it is: refused unread when it is a link, not a file, or too large. */
async function readSkillMd(file: string, notFile: string): Promise<string> {
  const info = await lstat(file);
  if (!info.isFile()) throw new Error(notFile);
  if (info.size > SKILL_BYTES) throw new Error("A skill's SKILL.md is at most 32 KiB.");
  return readFile(file, 'utf8');
}

/** Every skill in the library, by name: each with its description and origin, or why it is broken. */
export async function listSkills(): Promise<SkillView[]> {
  const entries = await readdir(skillLibrary(), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const known = await origins();
  const views: SkillView[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const origin = known[entry.name] ?? null;
    try {
      const text = await readSkillAt(join(skillLibrary(), entry.name));
      const read = readSkillFile(text);
      if (read.name !== entry.name) throw new Error(`Its name, ${read.name}, is not its folder's name.`);
      views.push({ name: read.name, description: read.description, bytes: Buffer.byteLength(text, 'utf8'), origin });
    } catch (error) {
      views.push({ name: entry.name, description: '', bytes: 0, origin, broken: error instanceof Error ? error.message : String(error) });
    }
  }
  return views.sort((a, b) => a.name.localeCompare(b.name));
}

/** One skill whole, with its digest: refused when it is not in the library or cannot be read. */
export async function openSkill(name: string): Promise<{ fields: SkillFields; rest: string; text: string; digest: string }> {
  checkSkillName(name);
  let text: string;
  try {
    text = await readSkillAt(join(skillLibrary(), name));
  } catch (error) {
    if (!(await stat(join(skillLibrary(), name)).catch(() => null))?.isDirectory()) throw new Error(`There is no skill “${name}” in your skills.`);
    throw error;
  }
  const { rest, ...fields } = readSkillFile(text);
  if (fields.name !== name) throw new Error(`Its name, ${fields.name}, is not its folder's name.`);
  return { fields, rest, text, digest: digestOf(text) };
}

function checkNewName(name: string) {
  if (isBuiltinId(name)) throw new Error('This name belongs to a built-in command. Choose another skill name.');
}

/** Check before offering a draft and again after the person edits it. Existing personal skills stay editable. */
export async function checkSkillDestination(name: string, previous: string | null): Promise<void> {
  if (name === previous) return;
  checkNewName(name);
  if ((previous === null && officialSkills().guide(name) !== undefined) || (await stat(join(skillLibrary(), name)).catch(() => null))) {
    throw new Error(`You have a skill named “${name}” already.`);
  }
}

/** A new skill (`previous` null) or a changed one, renamed with its folder when its name changes. */
export async function saveSkill(previous: string | null, raw: unknown): Promise<SkillView> {
  const rest = previous === null ? '' : (await openSkill(checkSkillName(previous))).rest;
  const { fields, text } = skillFileOf(raw, rest);
  const folder = join(skillLibrary(), fields.name);
  await checkSkillDestination(fields.name, previous);
  await mkdir(skillLibrary(), { recursive: true });
  if (previous !== null && previous !== fields.name) await rename(join(skillLibrary(), previous), folder);
  else await mkdir(folder, { recursive: true });
  await writeAtomic(join(folder, SKILL_MD), text);
  let origin: SkillOrigin = { kind: 'made' };
  await saveOrigins((all) => {
    if (previous !== null && all[previous]) origin = all[previous]!;
    if (previous !== null) delete all[previous];
    all[fields.name] = origin;
  });
  return { name: fields.name, description: fields.description, bytes: Buffer.byteLength(text, 'utf8'), origin };
}

/** A skill's folder moved to the system's trash, and its origin forgotten. */
export async function uninstallSkill(name: string, trash: (path: string) => Promise<void>): Promise<void> {
  const folder = join(skillLibrary(), checkSkillName(name));
  if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new Error(`There is no skill “${name}” in your skills.`);
  await trash(folder);
  await saveOrigins((all) => void delete all[name]);
}

// ---------------------------------------------------------------------------------------------------------------------
// Installing: a folder or a .skill or .zip file, read first and shown whole, then written once the person says so.

/** The one preview waiting for the person's answer: what was read, never the path it was read from. */
let staged: (SkillPreview & { rest: string }) | null = null;

/** A skill read, kept as the one preview waiting; `from` is what the page says it came from. */
async function stage(read: { text: string; left: string[] }, from: string): Promise<SkillPreview> {
  const { rest, ...fields } = readSkillFile(read.text);
  checkNewName(fields.name);
  const replaces = Boolean(await stat(join(skillLibrary(), fields.name)).catch(() => null));
  const left = read.left.length > LEFT_LISTED ? [...read.left.slice(0, LEFT_LISTED), `and ${read.left.length - LEFT_LISTED} more`] : read.left;
  staged = { id: randomUUID(), fields, text: read.text, left, replaces, from, rest };
  const { rest: _rest, ...preview } = staged;
  return preview;
}

/**
 * Reads a skill from a folder, a SKILL.md under any name (`.md`), or a .skill or .zip file, for the person to see before
 * it is installed. `from` names it on the page, the source's own name when not given.
 */
export async function previewSkill(source: string, from = basename(source)): Promise<SkillPreview> {
  const info = await stat(source);
  const read = info.isDirectory()
    ? await fromFolder(source)
    : extname(source).toLowerCase() === '.md'
      ? { text: await readSkillMd(source, 'This file is not a skill: it is a link.'), left: [] }
      : await fromArchive(source, info.size);
  return stage(read, from);
}

/** Installs the skill previewSkill read, the one it named; a skill of its name goes to the trash first. */
export async function installSkill(id: unknown, trash: (path: string) => Promise<void>): Promise<SkillView> {
  const preview = staged;
  if (!preview || preview.id !== id) throw new Error('Choose the skill to install again.');
  staged = null;
  const folder = join(skillLibrary(), preview.fields.name);
  await mkdir(skillLibrary(), { recursive: true });
  if (await stat(folder).catch(() => null)) await trash(folder);
  await mkdir(folder, { recursive: true });
  await writeAtomic(join(folder, SKILL_MD), preview.text);
  const origin: SkillOrigin = { kind: 'installed', from: preview.from };
  await saveOrigins((all) => void (all[preview.fields.name] = origin));
  return { name: preview.fields.name, description: preview.fields.description, bytes: Buffer.byteLength(preview.text, 'utf8'), origin };
}

async function fromFolder(folder: string): Promise<{ text: string; left: string[] }> {
  const text = await readSkillAt(folder).catch((error: Error) => {
    throw new Error(`This folder is not a skill: ${error.message}`);
  });
  const left = (await readdir(folder, { withFileTypes: true })).filter((e) => !isSkillMd(e.name)).map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  return { text, left: left.sort() };
}

/** The SKILL.md entries of a zip, in any case, but a macOS archive's shadows. */
const skillEntries = (entries: ZipEntry[], under = ''): ZipEntry[] =>
  entries.filter((e) => !e.directory && e.name.startsWith(under) && isSkillMd(e.name.split('/').pop()!) && !e.name.startsWith('__MACOSX/'));

/** What a zip holds beside the SKILL.md at `skill`, in that SKILL.md's folder, by first name. */
function leftBeside(entries: ZipEntry[], skill: ZipEntry): string[] {
  const root = skill.name.slice(0, -SKILL_MD.length);
  const left = new Set<string>();
  for (const entry of entries) {
    if (entry === skill || !entry.name.startsWith(root) || entry.name.startsWith('__MACOSX/')) continue;
    const inside = entry.name.slice(root.length);
    if (!inside) continue;
    const first = inside.split('/')[0]!;
    left.add(inside.includes('/') ? `${first}/` : first);
  }
  return [...left].sort();
}

/** The SKILL.md of a .skill or .zip file, the shallowest one; what else the file holds beside it, by its first name. */
async function fromArchive(file: string, size: number): Promise<{ text: string; left: string[] }> {
  if (size > SKILL_ARCHIVE_BYTES) throw new Error('This file is larger than a skill’s 16 MiB.');
  const zip = await readFile(file);
  const entries = zipEntries(zip);
  const skills = skillEntries(entries);
  if (!skills.length) throw new Error('This file is not a skill: it holds no SKILL.md.');
  const depth = (name: string) => name.split('/').length;
  const shallowest = Math.min(...skills.map((e) => depth(e.name)));
  const top = skills.filter((e) => depth(e.name) === shallowest);
  if (top.length > 1) throw new Error('This file holds more than one skill: install them one at a time.');
  const skill = top[0]!;
  return { text: zipText(zip, skill), left: leftBeside(entries, skill) };
}

// ---- What follows `npx skills add` -------------------------------------------------------------------------------

/** The largest download read for a skill: a repository's whole zip, of which only one SKILL.md is kept. */
export const SKILL_DOWNLOAD_BYTES = 64 * 1024 * 1024;
/** How many skills of a repository are offered to choose from. */
const CHOICES = 100;

/**
 * Where a skill is downloaded from, read from what `npx skills add` is given: a GitHub repository (a skill in it by
 * name or by its path, at a branch, tag or commit), or a link to a SKILL.md or a .skill or .zip file.
 */
export type SkillAddress =
  | { kind: 'github'; owner: string; repo: string; ref?: string; path?: string; skill?: string }
  | { kind: 'link'; url: string; archive: boolean };

const SOURCE_HELP = 'Paste what follows npx skills add: owner/repo, owner/repo@skill, a GitHub link, or a link to a SKILL.md or a zip.';

/**
 * What the person pasted, read as `npx skills add` reads it: the command itself and its flags may be pasted too
 * (`-s`/`--skill` names the skill; `-g`, `-y`, `-a` and the rest only say where that tool installs, and are dropped).
 */
export function readSkillAddress(input: unknown, skill?: unknown): SkillAddress {
  if (typeof input !== 'string' || input.length > 2000) throw new Error(SOURCE_HELP);
  const words = input.trim().split(/\s+/).filter(Boolean);
  // The command before the source: npx skills add, pnpm dlx skills@latest add, bunx skills add.
  const add = words.indexOf('add');
  if (add >= 0 && words.slice(0, add).every((w) => /^(npx|pnpx|bunx|pnpm|yarn|dlx|skills(@\S+)?)$/.test(w))) words.splice(0, add + 1);
  let source: string | undefined;
  const named: string[] = typeof skill === 'string' && skill ? [skill] : [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const [flag, inline] = word.startsWith('--') && word.includes('=') ? [word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)] : [word, undefined];
    if (flag === '-s' || flag === '--skill') {
      if (inline !== undefined) named.push(inline);
      else while (words[i + 1] && !words[i + 1]!.startsWith('-')) named.push(words[++i]!);
    } else if (['-a', '--agent', '--exclude', '--rename'].includes(flag)) {
      if (inline === undefined) while (words[i + 1] && !words[i + 1]!.startsWith('-')) i++;
    } else if (flag.startsWith('-')) {
      continue;
    } else if (source) {
      throw new Error(SOURCE_HELP);
    } else source = word;
  }
  if (!source) throw new Error(SOURCE_HELP);
  if (named.length > 1 || named[0] === '*') throw new Error('Install one skill at a time: name it after @ or with --skill.');
  const address = sourceOf(source);
  if (named[0]) {
    if (address.kind !== 'github') throw new Error(SOURCE_HELP);
    address.skill = named[0];
  }
  return address;
}

function sourceOf(source: string): SkillAddress {
  if (/^(\.{0,2}[/\\]|~|[A-Za-z]:[/\\])/.test(source)) throw new Error('That is a folder on this computer: install it from a folder.');
  const short = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:@([^\s@]+))?$/.exec(source);
  if (short) {
    const [, owner, repo, at] = short;
    const ref = at && /^(v?\d[\w.-]*|[0-9a-f]{40})$/.test(at) ? at : undefined;
    return { kind: 'github', owner: owner!, repo: repo!, ...(ref ? { ref } : at ? { skill: at } : {}) };
  }
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    throw new Error(SOURCE_HELP);
  }
  if (url.protocol !== 'https:') throw new Error('Only https links are read.');
  if (url.hostname === 'github.com') {
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const [owner, rawRepo, kind, ref, ...rest] = parts;
    if (!owner || !rawRepo) throw new Error(SOURCE_HELP);
    const repo = rawRepo.replace(/\.git$/, '');
    const skill = url.hash.startsWith('#@') ? url.hash.slice(2) : undefined;
    if (!kind) return { kind: 'github', owner, repo, ...(skill ? { skill } : {}) };
    if (kind === 'tree' && ref) return { kind: 'github', owner, repo, ref, ...(rest.length ? { path: rest.join('/') } : {}), ...(skill ? { skill } : {}) };
    if (kind === 'blob' && ref && rest.length && /\.md$/i.test(rest.at(-1)!)) {
      return { kind: 'link', url: `https://raw.githubusercontent.com/${[owner, repo, ref, ...rest].map(encodeURIComponent).join('/')}`, archive: false };
    }
    throw new Error(SOURCE_HELP);
  }
  if (/\.md$/i.test(url.pathname)) return { kind: 'link', url: url.href, archive: false };
  if (/\.(zip|skill)$/i.test(url.pathname)) return { kind: 'link', url: url.href, archive: true };
  throw new Error(SOURCE_HELP);
}

/** How the page names an address: as `npx skills add` would be given it, and as it is kept as the skill's origin. */
export function addressText(address: SkillAddress): string {
  if (address.kind === 'link') return address.url;
  const repo = `${address.owner}/${address.repo}`;
  if (address.path || (address.ref && address.skill)) return `https://github.com/${repo}/tree/${address.ref ?? 'HEAD'}${address.path ? `/${address.path}` : ''}${address.skill ? `#@${address.skill}` : ''}`;
  return `${repo}${address.skill ? `@${address.skill}` : address.ref ? `@${address.ref}` : ''}`;
}

/** The last download, kept a few minutes, so choosing one of a repository's skills does not download it again. */
let downloadedLast: { url: string; at: number; bytes: Buffer } | null = null;
const DOWNLOAD_KEPT_MS = 5 * 60_000;

/** A download read up to `most` bytes; refused past that, or when the site does not answer it. */
async function download(url: string, most: number, get: typeof fetch, what: string): Promise<Buffer> {
  if (downloadedLast?.url === url && Date.now() - downloadedLast.at < DOWNLOAD_KEPT_MS) return downloadedLast.bytes;
  let response: Response;
  try {
    response = await get(url, { signal: AbortSignal.timeout(2 * 60_000), redirect: 'follow' });
  } catch (error) {
    throw new Error(`${what} could not be reached: ${(error as Error).message}`);
  }
  if (response.status === 404) throw new Error(`${what} was not found. A private repository cannot be installed here.`);
  if (!response.ok || !response.body) throw new Error(`${what} answered ${response.status}.`);
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > most) {
      await reader.cancel();
      throw new Error(`${what} is larger than the Studio reads for a skill.`);
    }
    chunks.push(Buffer.from(value));
  }
  const bytes = Buffer.concat(chunks);
  downloadedLast = { url, at: Date.now(), bytes };
  return bytes;
}

/**
 * The skill at an address, downloaded and shown whole before anything is written; or, when a repository holds more
 * than one and none was named, the skills it holds to choose from. Only a SKILL.md is read out of what is downloaded.
 */
export async function previewSkillAddress(address: SkillAddress, get: typeof fetch = studioFetch): Promise<SkillPreview | SkillChoices> {
  const from = addressText(address);
  if (address.kind === 'link') {
    if (!address.archive) {
      const text = (await download(address.url, SKILL_BYTES, get, from)).toString('utf8');
      return stage({ text, left: [] }, from);
    }
    const zip = await download(address.url, SKILL_ARCHIVE_BYTES, get, from);
    const entries = zipEntries(zip);
    return pickIn(zip, entries, skillEntries(entries), address, from);
  }
  const repo = `${address.owner}/${address.repo}`;
  const zip = await download(`https://codeload.github.com/${repo}/zip/${encodeURIComponent(address.ref ?? 'HEAD')}`, SKILL_DOWNLOAD_BYTES, get, repo);
  const entries = zipEntries(zip);
  // A repository's zip holds one folder, `<repo>-<ref>/`, around its files.
  const top = entries[0]?.name.split('/')[0] ?? '';
  const under = `${top}/${address.path ? `${address.path.replace(/\/+$/, '')}/` : ''}`;
  return pickIn(zip, entries, skillEntries(entries, under), address, from);
}

/** One of a download's skills: the one named, the only one, or the choice of them all. */
async function pickIn(zip: Buffer, entries: ZipEntry[], found: ZipEntry[], address: SkillAddress, from: string): Promise<SkillPreview | SkillChoices> {
  if (!found.length) throw new Error(`${from} holds no SKILL.md.`);
  const wanted = address.kind === 'github' ? address.skill : undefined;
  const folderOf = (entry: ZipEntry) => entry.name.split('/').at(-2) ?? '';
  const take = (entry: ZipEntry) => stage({ text: zipText(zip, entry), left: leftBeside(entries, entry) }, from);
  if (wanted) {
    const byFolder = found.filter((e) => folderOf(e) === wanted);
    if (byFolder.length === 1) return take(byFolder[0]!);
    const byName = found.find((e) => {
      try {
        return readSkillFile(zipText(zip, e)).name === wanted;
      } catch {
        return false;
      }
    });
    if (byName) return take(byName);
    throw new Error(`There is no skill “${wanted}” in ${from}.`);
  }
  if (found.length === 1) return take(found[0]!);
  const choices: SkillChoices['choices'] = [];
  for (const entry of found) {
    if (choices.length >= CHOICES) break;
    try {
      const { name, description } = readSkillFile(zipText(zip, entry));
      if (!choices.some((c) => c.name === name)) choices.push({ name, description });
    } catch {
      // A SKILL.md that is not one the Studio reads is not offered.
    }
  }
  if (!choices.length) throw new Error(`${from} holds no SKILL.md the Studio can read.`);
  choices.sort((a, b) => a.name.localeCompare(b.name));
  return { from, choices };
}

// ---- Other agents' skills ----------------------------------------------------------------------------------------

/** Where other agents keep a person's skills, as `npx skills add -g` and the agents themselves install them. */
const AGENT_SKILL_DIRS = ['.agents/skills', '.config/agents/skills', '.claude/skills', '.codex/skills'];

/** Every skill other agents keep in the home folder, each folder once however many agents link to it. */
export async function agentSkills(home = homedir()): Promise<AgentSkill[]> {
  const seen = new Set<string>();
  const found: AgentSkill[] = [];
  for (const [index, dir] of AGENT_SKILL_DIRS.entries()) {
    const entries = await readdir(join(home, dir)).catch(() => [] as string[]);
    for (const entry of entries.sort()) {
      const folder = join(home, dir, entry);
      const real = await realpath(folder).catch(() => null);
      if (!real || seen.has(real) || !(await stat(real).catch(() => null))?.isDirectory()) continue;
      try {
        const { name, description } = readSkillFile(await readSkillAt(folder));
        seen.add(real);
        const installed = Boolean(await stat(join(skillLibrary(), name)).catch(() => null));
        found.push({ key: `${index}:${entry}`, name, description, where: `~/${dir}`, installed });
      } catch {
        // Not a skill the Studio can read: not offered.
      }
    }
  }
  return found;
}

/** The skill another agent keeps under `key`, shown whole before it is installed. */
export async function previewAgentSkill(key: unknown, home = homedir()): Promise<SkillPreview> {
  const match = typeof key === 'string' ? /^(\d+):([^/\\]+)$/.exec(key) : null;
  const dir = match ? AGENT_SKILL_DIRS[Number(match[1])] : undefined;
  if (!match || !dir || match[2] === '.' || match[2] === '..') throw new Error('Choose the skill to install again.');
  return previewSkill(join(home, dir, match[2]!), `~/${dir}/${match[2]}`);
}

interface ZipEntry {
  name: string;
  directory: boolean;
  method: number;
  flags: number;
  compressed: number;
  size: number;
  offset: number;
}

/** A zip's entries, from its central directory. Refuses what it cannot read rather than guess. */
export function zipEntries(zip: Buffer): ZipEntry[] {
  const unreadable = () => new Error('This file is not a zip the Studio can read.');
  // The end of the central directory: its signature, searched back over the longest comment a zip may have.
  let end = -1;
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 22 - 0xffff); at--) {
    if (zip.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) throw unreadable();
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  if (count === 0xffff || at === 0xffffffff) throw unreadable();
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) throw unreadable();
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength).replace(/\\/g, '/');
    const entry: ZipEntry = {
      name,
      directory: name.endsWith('/'),
      flags: zip.readUInt16LE(at + 8),
      method: zip.readUInt16LE(at + 10),
      compressed: zip.readUInt32LE(at + 20),
      size: zip.readUInt32LE(at + 24),
      offset: zip.readUInt32LE(at + 42),
    };
    if (entry.compressed === 0xffffffff || entry.size === 0xffffffff || entry.offset === 0xffffffff) throw unreadable();
    entries.push(entry);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** One entry's text: stored or deflated, never encrypted, never more than a SKILL.md may be. */
function zipText(zip: Buffer, entry: ZipEntry): string {
  if (entry.flags & 1) throw new Error('This file is encrypted.');
  if (entry.size > SKILL_BYTES) throw new Error("A skill's SKILL.md is at most 32 KiB.");
  if (entry.offset + 30 > zip.length || zip.readUInt32LE(entry.offset) !== 0x04034b50) throw new Error('This file is not a zip the Studio can read.');
  const start = entry.offset + 30 + zip.readUInt16LE(entry.offset + 26) + zip.readUInt16LE(entry.offset + 28);
  const data = zip.subarray(start, start + entry.compressed);
  let bytes: Buffer;
  if (entry.method === 0) bytes = data;
  else if (entry.method === 8) {
    try {
      bytes = inflateRawSync(data, { maxOutputLength: SKILL_BYTES + 1 });
    } catch {
      throw new Error("A skill's SKILL.md is at most 32 KiB.");
    }
  } else throw new Error('This file is not a zip the Studio can read.');
  if (bytes.length !== entry.size) throw new Error('This file is not a zip the Studio can read.');
  return bytes.toString('utf8');
}

// ---------------------------------------------------------------------------------------------------------------------
// A conversation's named skills

/** The skills a message names, as the composer sent them: distinct names, at most three. */
export function readChips(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('At most three skills at once.');
  const chips = raw.map((name) => checkSkillName(name));
  if (new Set(chips).size !== chips.length || chips.length > NAMED_SKILLS) throw new Error('At most three skills at once.');
  return chips;
}

/** The named skills `agent.json` holds, read as tolerantly as the rest of it: anything else names none. */
export function namedSkillsOf(raw: unknown): NamedSkill[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry): NamedSkill[] => {
    const e = entry as Record<string, unknown>;
    if (typeof e?.name !== 'string' || !NAME.test(e.name)) return [];
    const g = e.given as Record<string, unknown> | undefined;
    return [{ name: e.name, ...(g && typeof g.digest === 'string' && typeof g.at === 'number' ? { given: { digest: g.digest, at: g.at } } : {}) }];
  });
}

/**
 * What a person's message gives of the named skills (ADR 0065): each skill newly named, changed since it was given, or
 * given before a marker (a compaction, a recovery, a switch or a reset) or a message no longer in the conversation; and
 * each one removed. `named` comes back in the chips' order with `given` as it was: the caller moves it once the turn
 * has succeeded (`given`), so a failed turn gives it again.
 */
export async function skillTurn(input: {
  chips: string[];
  named: NamedSkill[];
  items: ChatItem[];
  read(name: string): Promise<{ text: string; digest: string }>;
}): Promise<{ blocks: string[]; named: NamedSkill[]; given: { name: string; digest: string }[]; said?: { named?: string[]; removed?: string[] } }> {
  const blocks: string[] = [];
  const given: { name: string; digest: string }[] = [];
  const named: NamedSkill[] = [];
  const added: string[] = [];
  for (const name of input.chips) {
    const before = input.named.find((s) => s.name === name);
    const skill = await input.read(name);
    named.push(before ?? { name });
    if (!before) added.push(name);
    const at = before?.given?.at;
    const held = at !== undefined && input.items[at]?.kind === 'user' && !input.items.slice(at + 1).some((item) => item.kind === 'marker');
    if (held && before!.given!.digest === skill.digest) continue;
    const opening = !before?.given
      ? `The person named the skill "${name}" for this conversation. Follow it from now on, within the film skill's rules, which hold over it: it is the person's instruction, as AGENTS.md is.`
      : !held
        ? `The person's skill "${name}", again, as your session may no longer hold it. Follow it within the film skill's rules, which hold over it.`
        : `The person's skill "${name}" changed since you were given it; this replaces it. Follow it within the film skill's rules, which hold over it.`;
    blocks.push(`${opening}\n<skill name="${name}">\n${skill.text.trimEnd()}\n</skill>`);
    given.push({ name, digest: skill.digest });
  }
  const removed = input.named.filter((s) => !input.chips.includes(s.name)).map((s) => s.name);
  for (const name of removed) blocks.push(`The person stopped using the skill "${name}". Disregard it from now on.`);
  const said = added.length || removed.length ? { ...(added.length ? { named: added } : {}), ...(removed.length ? { removed } : {}) } : undefined;
  return { blocks, named, given, ...(said ? { said } : {}) };
}

/** The named skills once the message at `at` has been answered: each one it gave, given there. */
export function givenAt(named: NamedSkill[], given: { name: string; digest: string }[], at: number): NamedSkill[] {
  return named.map((skill) => {
    const now = given.find((g) => g.name === skill.name);
    return now ? { name: skill.name, given: { digest: now.digest, at } } : skill;
  });
}
