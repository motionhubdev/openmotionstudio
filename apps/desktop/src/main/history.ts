// Local checkpoints contain only files written through the agent. Restoring checks every
// affected file before touching any of them; external edits are never silently replaced.
// An outside agent writes with its own tools (ADR 0008), so its turn is recorded afterwards
// from a note of the project's writable files taken before it (noteFiles, record).
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import type { Checkpoint } from '../shared/api';
import { writablePath } from './agent/tools';
import { STATE_DIR } from './project';

type Change = { path: string; before: string | null; after: string | null };
type Entry = Omit<Checkpoint, 'files'> & { changes: Change[] };

async function contents(file: string): Promise<string | null> {
  try {
    return (await readFile(file)).toString('base64');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function replace(file: string, value: string | null): Promise<void> {
  if (value === null) {
    await unlink(file);
    return;
  }
  await mkdir(dirname(file), { recursive: true });
  const temp = join(dirname(file), `.oms-${randomUUID()}.tmp`);
  try {
    await writeFile(temp, Buffer.from(value, 'base64'), { flag: 'wx' });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}

/** A note of the project's writable files, by project-relative path, with their bytes in base64. */
export type FileNote = Map<string, string>;

/** Files larger than this are media, not source, and are left out of a note. */
const NOTE_MAX_BYTES = 2 * 1024 * 1024;
/** A project with more files than this is noted no further. */
const NOTE_MAX_FILES = 5000;

/**
 * A note of the project's files, skipping symbolic links and files over NOTE_MAX_BYTES: by default those an agent may
 * write (as writablePath allows: not `.oms/`, `node_modules/`, `.git/` or a motion from motionhub); with
 * `published`, the motions from motionhub alone (`motions/@*`), which a project never changes.
 */
export async function noteFiles(dir: string, published = false): Promise<FileNote> {
  const note: FileNote = new Map();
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
        const bytes = await readFile(full);
        if (bytes.length <= NOTE_MAX_BYTES) note.set(path, bytes.toString('base64'));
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
    await history.record(changesBetween(before, await noteFiles(dir)));
  }
  const touched = changesBetween(published, await noteFiles(dir, true));
  if (!touched.length) return [];
  await putBack(dir, touched);
  return [`It changed ${touched.map((c) => c.path).join(', ')}, part of a motion from motionhub, which a project never changes; the Studio put it back.`];
}

/** What changed between two notes of the same project: each path whose bytes differ, with both, null for absent. */
export function changesBetween(before: FileNote, after: FileNote): Change[] {
  const changes: Change[] = [];
  for (const [path, now] of after) if (before.get(path) !== now) changes.push({ path, before: before.get(path) ?? null, after: now });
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

  private async file(): Promise<string> {
    const folder = join(this.dir, STATE_DIR);
    try {
      if ((await lstat(folder)).isSymbolicLink()) throw new Error('The project state must not be a symbolic link.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await mkdir(folder, { recursive: true });
    const file = join(folder, 'history.json');
    try {
      if ((await lstat(file)).isSymbolicLink()) throw new Error('The checkpoint file must not be a symbolic link.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return file;
  }

  private async read(): Promise<Entry[]> {
    const raw = await contents(await this.file());
    if (raw === null) return [];
    const entries: Entry[] = JSON.parse(Buffer.from(raw, 'base64').toString());
    if (
      !Array.isArray(entries) ||
      entries.some(
        (e) =>
          typeof e.id !== 'string' ||
          typeof e.label !== 'string' ||
          !Array.isArray(e.changes) ||
          e.changes.some(
            (c) =>
              typeof c.path !== 'string' ||
              (c.before !== null && typeof c.before !== 'string') ||
              (c.after !== null && typeof c.after !== 'string'),
          ),
      )
    ) {
      throw new Error('The checkpoint history could not be read. Project files have not been changed.');
    }
    return entries;
  }

  private async save(entries: Entry[]): Promise<void> {
    const file = await this.file();
    const temp = `${file}.${randomUUID()}.tmp`;
    await writeFile(temp, JSON.stringify(entries), { flag: 'wx' });
    await rename(temp, file);
  }

  async list(): Promise<Checkpoint[]> {
    return (await this.read())
      .slice()
      .reverse()
      .map(({ changes, ...entry }) => ({ ...entry, files: changes.filter((c) => c.before !== c.after).map((c) => c.path) }))
      .filter((entry) => entry.files.length > 0);
  }

  async write(path: string, text: string, expected?: string): Promise<void> {
    const file = await writablePath(this.dir, path);
    const before = await contents(file);
    if (expected !== undefined && Buffer.from(expected).toString('base64') !== before)
      throw new Error(`${path} changed while the edit was being prepared. Read it again before editing.`);
    const after = Buffer.from(text).toString('base64');
    if (before === after) return;
    const entries = await this.read();
    if (!this.entry) {
      this.entry = {
        id: randomUUID(),
        label: this.label.slice(0, 160) || 'Agent changes',
        createdAt: new Date().toISOString(),
        changes: [],
      };
      entries.push(this.entry);
    } else {
      const index = entries.findIndex((e) => e.id === this.entry!.id);
      if (index < 0) throw new Error('The checkpoint was removed while editing.');
      this.entry = entries[index]!;
    }
    const pathInProject = relative(this.dir, file);
    const change = this.entry.changes.find((c) => c.path === pathInProject);
    if (change && change.after !== before)
      throw new Error(`${path} changed outside the agent. Read it again in a new turn before editing.`);
    if (change) change.after = after;
    else this.entry.changes.push({ path: pathInProject, before, after });
    // Save the recovery information before changing the source file.
    await this.save(entries);
    try {
      if ((await contents(file)) !== before) throw new Error(`${path} changed before the edit was saved. Your edits were kept.`);
      await replace(file, after);
    } catch (error) {
      // A failed atomic write left the original file in place; keep the journal truthful.
      const recorded = this.entry.changes.find((c) => c.path === pathInProject)!;
      recorded.after = before;
      await this.save(entries);
      throw error;
    }
  }

  /**
   * Records changes already made (changesBetween two notes: an outside agent's turn, or a command the built-in agent
   * ran) in this history's entry, made if it has none; returns its id, or nothing when nothing changed. A file the entry
   * already holds keeps its first before.
   */
  async record(changes: Change[]): Promise<string | undefined> {
    if (!changes.length) return undefined;
    const entries = await this.read();
    let entry = this.entry && entries.find((e) => e.id === this.entry!.id);
    if (!entry) {
      entry = { id: randomUUID(), label: this.label.slice(0, 160) || 'Agent changes', createdAt: new Date().toISOString(), changes: [] };
      entries.push(entry);
    }
    for (const c of changes) {
      const path = c.path.split('/').join(sep);
      const held = entry.changes.find((h) => h.path === path);
      if (held) held.after = c.after;
      else entry.changes.push({ path, before: c.before, after: c.after });
    }
    await this.save(entries);
    this.entry = entry;
    return entry.id;
  }

  async restore(id: string): Promise<void> {
    const entries = await this.read();
    const index = entries.findIndex((e) => e.id === id);
    if (index < 0) throw new Error('That checkpoint no longer exists.');
    const changes = new Map<string, Change>();
    for (const entry of entries.slice(index).reverse()) {
      for (const change of entry.changes) {
        // Each file goes back to how it was before the earliest checkpoint restored. A hand edit made between two
        // of them is not lost: the later checkpoint keeps it as its before, and this restoration can be undone.
        const existing = changes.get(change.path);
        if (existing) existing.before = change.before;
        else changes.set(change.path, { ...change });
      }
    }
    for (const change of changes.values()) {
      const file = await writablePath(this.dir, change.path);
      if ((await contents(file)) !== change.after)
        throw new Error(`${change.path} changed outside the agent. Keep a copy of your edits before restoring.`);
    }
    const inverse: Entry = {
      id: randomUUID(),
      label: entries[index]!.label,
      restored: true,
      createdAt: new Date().toISOString(),
      changes: [...changes.values()].filter((c) => c.before !== c.after).map((c) => ({ path: c.path, before: c.after, after: c.before })),
    };
    await this.save([...entries, inverse]);
    const applied: Change[] = [];
    try {
      for (const change of inverse.changes) {
        const file = await writablePath(this.dir, change.path);
        if ((await contents(file)) !== change.before) throw new Error(`${change.path} changed while restoring. Your edits were kept.`);
        await replace(file, change.after);
        applied.push(change);
      }
    } catch (error) {
      for (const change of applied.reverse()) {
        const file = await writablePath(this.dir, change.path);
        if ((await contents(file)) !== change.after)
          throw new Error(`Restoration stopped because ${change.path} changed. Its recovery copy is retained in History.`);
        await replace(file, change.before);
      }
      await this.save(entries);
      throw error;
    }
  }
}
