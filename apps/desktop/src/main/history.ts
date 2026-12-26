// Local checkpoints contain only files written through the agent. Restoring checks every
// affected file before touching any of them; external edits are never silently replaced.
// An outside agent writes with its own tools (ADR 0008), so its turn is recorded afterwards
// from a note of the project's writable files taken before it (noteFiles, record).
// History is stored as content-addressed blobs and a list of entries naming them by digest (ADR 0036), so no single
// string ever holds a turn's contents.
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, rm, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { Checkpoint } from '../shared/api';
import { writablePath } from './agent/tools';
import { STATE_DIR, inScratch } from './project';

/** A file's bytes before and after a change, null for absent. */
type Change = { path: string; before: Buffer | null; after: Buffer | null };
/** A change as History keeps it: each side named by the SHA-256 of its bytes, kept in `blobs/<digest>`. */
type Recorded = { path: string; before: string | null; after: string | null };
type Entry = Omit<Checkpoint, 'files'> & { changes: Recorded[] };

function fileChange(path: string, from: string | null, to: string | null): Checkpoint['files'][number] {
  return { path, kind: from === null ? 'added' : to === null ? 'removed' : 'modified' };
}

const DIGEST = /^[0-9a-f]{64}$/;

const digestOf = (bytes: Buffer | null): string | null => (bytes === null ? null : createHash('sha256').update(bytes).digest('hex'));

async function contents(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** Writes a file that must not exist yet and flushes it to the disk. */
async function writeNew(file: string, data: Buffer | string): Promise<void> {
  const handle = await open(file, 'wx');
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function replace(file: string, value: Buffer | null): Promise<void> {
  if (value === null) {
    await unlink(file);
    return;
  }
  await mkdir(dirname(file), { recursive: true });
  const temp = join(dirname(file), `.oms-${randomUUID()}.tmp`);
  try {
    await writeNew(temp, value);
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

async function refuseLink(path: string, what: string): Promise<void> {
  try {
    if ((await lstat(path)).isSymbolicLink()) throw new Error(`${what} must not be a symbolic link.`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

/** A note of the project's writable files, by project-relative path, with their bytes. */
export type FileNote = Map<string, Buffer>;

/**
 * Files larger than this are media, not source, and are left out of a note: an outside agent's change to one is not in
 * History, and restoring never touches it (ADR 0036). The bound also keeps a note, held in memory for a turn, finite.
 */
export const NOTE_MAX_BYTES = 2 * 1024 * 1024;
/** A project with more files than this is noted no further. */
const NOTE_MAX_FILES = 5000;

/**
 * Each note's files as lstat found them (size, mtime, inode, ctime, to the nanosecond), so a later note can skip reading
 * what did not change, and when the note was taken, in ns since the epoch.
 */
const stamps = new WeakMap<FileNote, { taken: bigint; files: Map<string, string> }>();
/**
 * How long before a note a file must have last been written for its stamp to vouch for it. A file system's clock is
 * coarse (Windows's ticks about every 15.6 ms, FAT's every 2 s), so a same-size rewrite within one tick of a note keeps
 * every part of its stamp, and would be missed ("racy git"). A file written this close to the earlier note is read again.
 */
const RACY_NS = 2_000_000_000n;

/**
 * A note of the project's files, skipping symbolic links and files over NOTE_MAX_BYTES: by default those an agent may
 * write (as writablePath allows: not `.oms/`, `node_modules/`, `.git/` or a motion from motionhub; and not
 * `.oms/scratch/` either, though an agent writes it: its working files are kept out of History); with
 * `published`, the motions from motionhub alone (`motions/@*`), which a project never changes. Given an earlier note
 * of the same files, a file whose size, mtime, inode and ctime are as that note found them, and that was last written
 * well before that note was taken (RACY_NS), keeps its bytes from it instead of being read again.
 */
export async function noteFiles(dir: string, published = false, since?: FileNote): Promise<FileNote> {
  const note: FileNote = new Map();
  const stamped = new Map<string, string>();
  const earlier = since && stamps.get(since);
  stamps.set(note, { taken: BigInt(Date.now()) * 1_000_000n, files: stamped });
  const walk = async (folder: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(folder, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries) {
      if (note.size >= NOTE_MAX_FILES) return;
      const full = join(folder, entry.name);
      const path = relative(dir, full).split(sep).join('/');
      const parts = path.toLowerCase().split('/');
      const isPublished = parts[0] === 'motions' && !!parts[1]?.startsWith('@');
      if (['node_modules', '.git', STATE_DIR].includes(parts[0]!) || (!published && isPublished)) continue;
      if (published && parts.length >= 2 && !isPublished) continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && (!published || isPublished)) {
        const stat = await lstat(full, { bigint: true });
        if (stat.size > NOTE_MAX_BYTES) continue;
        const stamp = `${stat.size}:${stat.mtimeNs}:${stat.ino}:${stat.ctimeNs}`;
        const settled = !!earlier && stat.mtimeNs < earlier.taken - RACY_NS;
        const kept = settled && earlier.files.get(path) === stamp ? since!.get(path) : undefined;
        const bytes = kept ?? (await readFile(full));
        if (bytes.length > NOTE_MAX_BYTES) continue;
        note.set(path, bytes);
        stamped.set(path, stamp);
      }
    }
  };
  await walk(published ? join(dir, 'motions') : dir);
  return note;
}

/** Words that name files by their whole path (an outside agent's), with the project's folder taken out of them. */
export function inProject(words: string, dir: string): string {
  let out = words;
  // Either slash: Windows paths come back from some agents written with forward ones.
  for (const form of new Set([dir, dir.split('\\').join('/'), dir.split('/').join('\\')]))
    for (const slash of ['/', '\\']) out = out.split(form + slash).join('');
  return out;
}

/** Puts files back as a note had them (changesBetween that note and now): changed ones rewritten, new ones removed. */
export async function putBack(dir: string, changes: Change[]): Promise<void> {
  for (const change of changes) await replace(join(dir, ...change.path.split('/')), change.before);
}

/**
 * Runs `run` and records the writable files it changed in `history`; a motion from motionhub it changed is put back.
 * Returns what to tell the agent of that.
 */
export async function recordAround(dir: string, history: ProjectHistory, run: () => Promise<void>): Promise<string[]> {
  const before = await noteFiles(dir);
  const published = await noteFiles(dir, true);
  try {
    await run();
  } finally {
    await history.record(changesBetween(before, await noteFiles(dir, false, before)));
  }
  const touched = changesBetween(published, await noteFiles(dir, true, published));
  if (!touched.length) return [];
  await putBack(dir, touched);
  return [`It changed ${touched.map((c) => c.path).join(', ')}, part of a motion from motionhub, which a project never changes; the Studio put it back.`];
}

/** What changed between two notes of the same project: each path whose bytes differ, with both, null for absent. */
export function changesBetween(before: FileNote, after: FileNote): Change[] {
  const changes: Change[] = [];
  for (const [path, now] of after) if (!before.get(path)?.equals(now)) changes.push({ path, before: before.get(path) ?? null, after: now });
  for (const [path, was] of before) if (!after.has(path)) changes.push({ path, before: was, after: null });
  return changes.sort((a, b) => a.path.localeCompare(b.path));
}

export class ProjectHistory {
  private entry: Entry | null = null;
  constructor(
    private dir: string,
    private label = '',
  ) {}

  /** The entry this history's writes went into, if it has written anything. */
  get checkpoint(): string | undefined {
    return this.entry?.id;
  }

  /** How many files this history's writes changed. */
  get files(): number {
    return this.entry?.changes.length ?? 0;
  }

  /** `.oms/history/`, with its `blobs/`; none of them, nor `.oms/`, may be a symbolic link. */
  private async folder(): Promise<string> {
    const state = join(this.dir, STATE_DIR);
    await refuseLink(state, 'The project state');
    const folder = join(state, 'history');
    await refuseLink(folder, 'The checkpoint history');
    await refuseLink(join(folder, 'blobs'), 'The checkpoint history');
    return folder;
  }

  private async entriesFile(): Promise<string> {
    const file = join(await this.folder(), 'entries.json');
    await refuseLink(file, 'The checkpoint file');
    return file;
  }

  /** The bytes of a blob, or null when it is missing; a blob whose bytes are not its name's is damaged. */
  private async stored(digest: string): Promise<Buffer | null> {
    const file = join(await this.folder(), 'blobs', digest);
    await refuseLink(file, 'A recovery copy');
    const bytes = await contents(file);
    return bytes && digestOf(bytes) === digest ? bytes : null;
  }

  /** History's copy of a file's bytes, checked against its digest. */
  private async blob(digest: string, path: string): Promise<Buffer> {
    const bytes = await this.stored(digest);
    if (!bytes) throw new Error(`History's copy of ${path} is missing or damaged.`);
    return bytes;
  }

  /** Keeps bytes once, as the blob named by their digest, and returns the digest once the blob reads back whole. */
  private async keep(bytes: Buffer | null): Promise<string | null> {
    const digest = digestOf(bytes);
    if (bytes === null || digest === null) return null;
    if (await this.stored(digest)) return digest;
    const file = join(await this.folder(), 'blobs', digest);
    await mkdir(dirname(file), { recursive: true });
    const temp = join(dirname(file), `.${randomUUID()}.tmp`);
    try {
      await writeNew(temp, bytes);
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
    if (!(await this.stored(digest))) throw new Error('A recovery copy could not be saved in History.');
    return digest;
  }

  private async read(): Promise<Entry[]> {
    const raw = await contents(await this.entriesFile());
    if (raw === null) return [];
    let entries: Entry[] | null = null;
    try {
      entries = JSON.parse(raw.toString());
    } catch {
      // Reported below, with the other ways the list can be unreadable.
    }
    const side = (value: unknown) => value === null || (typeof value === 'string' && DIGEST.test(value));
    if (
      !Array.isArray(entries) ||
      entries.some(
        (e) =>
          typeof e?.id !== 'string' ||
          typeof e.label !== 'string' || !Number.isFinite(Date.parse(e.createdAt)) ||
          !Array.isArray(e.changes) ||
          e.changes.some((c) => typeof c?.path !== 'string' || !side(c.before) || !side(c.after)),
      )
    ) {
      throw new Error('The checkpoint history could not be read. Project files have not been changed.');
    }
    return entries;
  }

  /** Replaces the list of entries in one rename, once the new list has been written and read back whole. */
  private async save(entries: Entry[]): Promise<void> {
    const file = await this.entriesFile();
    await mkdir(dirname(file), { recursive: true });
    const text = JSON.stringify(entries);
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      await writeNew(temp, text);
      if ((await readFile(temp, 'utf8')) !== text) throw new Error('The checkpoint history could not be saved.');
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
  }

  async list(): Promise<Checkpoint[]> {
    return (await this.read())
      .slice()
      .reverse()
      .map(({ changes, ...entry }) => ({ ...entry, files: changes.filter(c => c.before !== c.after).map(c => fileChange(c.path, c.before, c.after)) }))
      .filter((entry) => entry.files.length > 0);
  }

  async write(path: string, text: string | Buffer, expected?: string): Promise<void> {
    const file = await writablePath(this.dir, path);
    const before = await contents(file);
    if (expected !== undefined && !before?.equals(Buffer.from(expected)))
      throw new Error(`${path} changed while the edit was being prepared. Read it again before editing.`);
    const after = Buffer.from(text);
    if (before?.equals(after)) return;
    // An agent's working files are not the film's: no checkpoint holds them, as none holds what a command left there.
    if (inScratch(relative(this.dir, file))) return void (await replace(file, after));
    // The bytes go into History before the entry that names them, and both before the source file changes.
    const was = await this.keep(before);
    const now = await this.keep(after);
    const entries = await this.read();
    let entry = this.entry && entries.find((e) => e.id === this.entry!.id);
    if (this.entry && !entry) throw new Error('The checkpoint was removed while editing.');
    if (!entry) {
      entry = { id: randomUUID(), label: this.label.slice(0, 160) || 'Agent changes', createdAt: new Date().toISOString(), changes: [] };
      entries.push(entry);
    }
    const pathInProject = relative(this.dir, file);
    const change = entry.changes.find((c) => c.path === pathInProject);
    if (change && change.after !== was) throw new Error(`${path} changed outside the agent. Read it again in a new turn before editing.`);
    if (change) change.after = now;
    else entry.changes.push({ path: pathInProject, before: was, after: now });
    await this.save(entries);
    this.entry = entry;
    try {
      if (digestOf(await contents(file)) !== was) throw new Error(`${path} changed before the edit was saved. Your edits were kept.`);
      await replace(file, after);
    } catch (error) {
      // A failed atomic write left the original file in place; keep the journal truthful.
      entry.changes.find((c) => c.path === pathInProject)!.after = was;
      await this.save(entries);
      throw error;
    }
  }

  /**
   * Records changes already made (changesBetween two notes: an outside agent's turn, or a command the built-in agent
   * ran) in this history's entry, made if it has none, and returns its id; nothing is recorded, and nothing returned,
   * when nothing changed. A file the entry already holds keeps its first before, and its after moves on. The bytes go
   * into History before the entry that names them.
   */
  async record(changes: Change[]): Promise<string | undefined> {
    if (!changes.length) return undefined;
    const recorded: Recorded[] = [];
    for (const c of changes)
      recorded.push({ path: c.path.split('/').join(sep), before: await this.keep(c.before), after: await this.keep(c.after) });
    const entries = await this.read();
    let entry = this.entry && entries.find((e) => e.id === this.entry!.id);
    if (this.entry && !entry) throw new Error('The checkpoint was removed while editing.');
    if (!entry) {
      entry = { id: randomUUID(), label: this.label.slice(0, 160) || 'Agent changes', createdAt: new Date().toISOString(), changes: [] };
      entries.push(entry);
    }
    for (const change of recorded) {
      const held = entry.changes.find((c) => c.path === change.path);
      if (held) held.after = change.after;
      else entry.changes.push(change);
    }
    await this.save(entries);
    this.entry = entry;
    return entry.id;
  }

  /** Only paths that would change, from the current project to just before this turn. */
  async preview(id: string): Promise<{
    files: Map<string, Buffer | null>;
    changes: Checkpoint['files'];
  }> {
    const files = new Map<string, Buffer | null>();
    const { affected } = await this.plan(id, files);
    return {
      files,
      changes: affected.map(c => fileChange(c.path, c.after, c.before)),
    };
  }

  /** Preflight both operations identically. Only a preview keeps the target bytes in memory. */
  private async plan(id: string, files?: Map<string, Buffer | null>) {
    const entries = await this.read();
    const index = entries.findIndex((e) => e.id === id);
    if (index < 0) throw new Error('That checkpoint no longer exists.');
    const changes = new Map<string, Recorded>();
    for (const entry of entries.slice(index).reverse()) {
      for (const change of entry.changes) {
        // Each file goes back to how it was before the earliest checkpoint restored. A hand edit made between two
        // of them is not lost: the later checkpoint keeps it as its before, and this restoration can be undone.
        if (isAbsolute(change.path) || change.path.split(/[\\/]/).some(part => part === '..' || part === '.') || inScratch(change.path))
          throw new Error('Invalid checkpoint path.');
        const existing = changes.get(change.path);
        if (existing) existing.before = change.before;
        else changes.set(change.path, { ...change });
      }
    }
    const affected = [...changes.values()].filter((c) => c.before !== c.after);
    // Every file, and History's copy of both its sides, is checked before any file is touched.
    for (const change of changes.values()) {
      const file = await writablePath(this.dir, change.path);
      if (digestOf(await contents(file)) !== change.after)
        throw new Error(`${change.path} changed outside the agent. Keep a copy of your edits before restoring.`);
    }
    for (const change of affected) {
      const target = change.before === null ? null : await this.stored(change.before);
      if ((change.before !== null && !target) || (change.after !== null && !(await this.stored(change.after))))
        throw new Error(`History's copy of ${change.path} is missing or damaged. Project files have not been changed.`);
      files?.set(change.path, target);
    }
    return { entries, affected, label: entries[index]!.label };
  }

  async restore(id: string): Promise<void> {
    const { entries, affected, label } = await this.plan(id);
    const inverse: Entry = {
      id: randomUUID(),
      label,
      restored: true,
      createdAt: new Date().toISOString(),
      changes: affected.map((c) => ({ path: c.path, before: c.after, after: c.before })),
    };
    await this.save([...entries, inverse]);
    const applied: Recorded[] = [];
    const bytes = (digest: string | null, path: string) => (digest === null ? null : this.blob(digest, path));
    try {
      for (const change of inverse.changes) {
        const file = await writablePath(this.dir, change.path);
        if (digestOf(await contents(file)) !== change.before) throw new Error(`${change.path} changed while restoring. Your edits were kept.`);
        await replace(file, await bytes(change.after, change.path));
        applied.push(change);
      }
    } catch (error) {
      for (const change of applied.reverse()) {
        const file = await writablePath(this.dir, change.path);
        if (digestOf(await contents(file)) !== change.after)
          throw new Error(`Restoration stopped because ${change.path} changed. Its recovery copy is retained in History.`);
        await replace(file, await bytes(change.before, change.path));
      }
      await this.save(entries);
      throw error;
    }
  }
}
