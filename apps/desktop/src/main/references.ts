// Chat attachments stay in .oms/references/ under their content hash. Only a deliberate use copies bytes to media/.
// This module stays independent of Electron because the standalone builder reads the same manifest.
import { promisify } from 'node:util';
import { sheetErrors } from './reference-compare';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BRIEF_FILES, MAX_ASSET_BYTES, type Asset, type ReferenceList, type ReferenceVideo } from '../shared/api';
import { ASSET_EXTENSIONS as REFERENCE_FILE_EXTENSIONS, assetKind } from '../shared/asset-kinds';
import { forgetScan } from './reference-scan';
import { STATE_DIR } from './project';

export { REFERENCE_FILE_EXTENSIONS };

export const MAX_REFERENCES = 10;
export const MAX_REFERENCE_SECONDS = 10 * 60;
export const MAX_REFERENCE_BYTES = 2 * 1024 ** 3;
/** The most frames one study_reference answers, tiled into one picture. */
export const MAX_STUDY_FRAMES = 12;
/** The contact sheet's widest side, as `still` sends a frame. */
const SHEET_WIDTH = 1280;
/** How different a frame must be from the last to count as a cut (ffmpeg's scene score, 0 to 1). */
const CUT_SCORE = 0.3;
const MAX_CUTS = 500;

export const referencesDir = (dir: string): string => join(dir, STATE_DIR, 'references');
const listFile = (dir: string): string => join(dir, STATE_DIR, 'references.json');
const isMedia = (file: string) => file.startsWith('media/') && file.split('/').every(part => part && !part.startsWith('.') && !/[\\:\0]/.test(part)) && !!assetKind(file);
export const referenceFile = (dir: string, ref: Pick<ReferenceVideo, 'file'>): string =>
  join(isMedia(ref.file) ? dir : referencesDir(dir), ref.file);
/**
 * Whether a listed reference names a file the Studio could have written: its id, a known extension, in references/.
 * The list sits in the project folder, which can arrive from anywhere, so nothing else in it is trusted with a path.
 */
const wellNamed = (ref: Partial<ReferenceVideo>): boolean =>
  !!ref && typeof ref.id === 'string' && /^[0-9a-f]{16}$/.test(ref.id) &&
  typeof ref.name === 'string' && typeof ref.file === 'string' &&
  REFERENCE_FILE_EXTENSIONS.some(ext => ref.file === `${ref.id}.${ext}`) &&
  (ref.kind ?? 'clip') === assetKind(ref.file);

async function checkLink(path: string) {
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink()) throw new Error('A reference or media path passes through a symbolic link.');
    return info;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

/** The project's references, each said missing when its file has gone. */
export async function referenceList(dir: string): Promise<ReferenceList> {
  await checkLink(join(dir, STATE_DIR));
  await checkLink(referencesDir(dir));
  await checkLink(listFile(dir));
  let raw: string;
  try {
    raw = await readFile(listFile(dir), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { references: [] };
    throw error;
  }
  let list: ReferenceList;
  try {
    list = JSON.parse(raw) as ReferenceList;
    if (!Array.isArray(list.references)) throw new Error('it has no list of references');
  } catch (error) {
    throw new Error(`${listFile(dir)} could not be read: ${(error as Error).message}`);
  }
  // an entry naming any other file is dropped: never read, trashed or served
  const references = await Promise.all(
    list.references.filter(wellNamed).map(async (ref) => {
      const { missing: _, ...kept } = ref;
      if (typeof kept.mediaPath !== 'string' || !/^media\/[^/\\:]+$/.test(kept.mediaPath) || extname(kept.mediaPath).toLowerCase() !== extname(kept.file))
        delete kept.mediaPath;
      const there = (await checkLink(referenceFile(dir, ref)))?.isFile();
      return there ? kept : { ...kept, missing: true };
    }),
  );
  return list.shown && references.some((r) => r.id === list.shown) ? { shown: list.shown, references } : { references };
}

/** Writes the list whole, then moves it in place, so a crash leaves the last one. */
async function saveList(dir: string, list: ReferenceList): Promise<void> {
  const file = listFile(dir);
  await mkdir(join(dir, STATE_DIR), { recursive: true });
  const kept: ReferenceList = { ...(list.shown ? { shown: list.shown } : {}), references: list.references.map(({ missing: _, ...ref }) => ref) };
  const partial = `${file}.${randomUUID()}.partial`;
  await writeFile(partial, `${JSON.stringify(kept, null, 2)}\n`, { flag: 'wx' });
  await rename(partial, file);
}

/**
 * What ffmpeg said on stderr. Its exit status is not the answer: `ffmpeg -i <file>` exits 1 after describing the file,
 * so each caller judges from what was said or written; only a run that was stopped or could not start fails.
 */
const run = (ffmpeg: string, args: string[], timeout: number): Promise<string> =>
  new Promise((done, fail) =>
    execFile(ffmpeg, ['-hide_banner', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout, windowsHide: true }, (error, _stdout, stderr) => {
      if (error?.killed) fail(new Error('ffmpeg took too long reading the video.'));
      else if (error && typeof error.code === 'string') fail(new Error(`ffmpeg could not run: ${error.message}`));
      else done(String(stderr));
    }),
  );

export const mediaInput = (kind: 'clip' | 'audio', file: string) => [
  '-protocol_whitelist', 'file,pipe', '-format_whitelist',
  kind === 'clip' ? 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm' : 'mp3,wav,mov,mp4,m4a,3gp,3g2,mj2,ogg', '-i', file,
];

/** A stream header alone isn't evidence of a usable file when the duration is missing. */
async function readableFrame(ffmpeg: string, input: string[], stream: 'V' | 'a') {
  const said = await run(ffmpeg, ['-v', 'error', ...input, '-map', `0:${stream}:0`, '-frames', '1', '-f', 'framecrc', 'pipe:2'], 30_000);
  return /^0,\s*\S+,/m.test(said);
}

/** What ffmpeg says of a video: its length, picture size, rate and whether it has sound; null when it is none. */
export async function probeVideo(ffmpeg: string, file: string): Promise<Pick<ReferenceVideo, 'seconds' | 'width' | 'height' | 'fps' | 'audio'> | null> {
  // A project can disguise a playlist as a clip. Only probe the supported containers, not external inputs.
  const input = mediaInput('clip', file);
  const said = await run(ffmpeg, input, 30_000);
  // the picture's stream, not a cover picture an MP4 or MOV may carry as a video stream of its own
  const line = said.split('\n').find((l) => /Stream #.*Video:/.test(l) && !l.includes('(attached pic)'));
  const video = line ? /(\d{2,5})x(\d{2,5})/.exec(line.slice(line.indexOf('Video:'))) : null;
  if (!line || !video) return null;
  const hms = (m: RegExpExecArray | RegExpMatchArray | null | undefined) => (m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null);
  // A WebM a browser recorded says `Duration: N/A`: its length is where a copy of its stream ends.
  const seconds =
    hms(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(said)) ??
    hms([...(await run(ffmpeg, [...input, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'], 120_000)).matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)].at(-1));
  if (!seconds && !await readableFrame(ffmpeg, input, 'V')) return null;
  const fps = /([\d.]+) fps/.exec(line) ?? /([\d.]+) tbr/.exec(line);
  return {
    seconds: seconds ?? 0,
    width: Number(video[1]),
    height: Number(video[2]),
    fps: fps ? Math.round(Number(fps[1]) * 100) / 100 : 30,
    audio: /Stream #[^\n]*Audio:/.test(said),
  };
}

/** Where the picture changes from one shot to the next, in seconds, from a small copy so a long file stays quick. */
export async function findCuts(ffmpeg: string, file: string): Promise<number[]> {
  const said = await run(ffmpeg, ['-nostats', '-i', file, '-an', '-vf', `scale=320:-2,select='gt(scene,${CUT_SCORE})',showinfo`, '-f', 'null', '-'], 5 * 60_000);
  const cuts = [...said.matchAll(/pts_time:([\d.]+)/g)].map((m) => Math.round(Number(m[1]) * 100) / 100);
  return [...new Set(cuts)].sort((a, b) => a - b).slice(0, MAX_CUTS);
}

/** A file's id as a reference: the first 16 hex of its SHA-256. */
export async function fileId(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex').slice(0, 16);
}

/** Copies `from` into the references folder while hashing it; resolves with its hash and where it was written. */
async function copyHashed(dir: string, from: string | Buffer): Promise<{ id: string; partial: string }> {
  await mkdir(referencesDir(dir), { recursive: true });
  const partial = join(referencesDir(dir), `.${randomUUID()}.partial`);
  const hash = createHash('sha256');
  await pipeline(
    Buffer.isBuffer(from) ? Readable.from([from]) : createReadStream(from),
    async function* (chunks) {
      for await (const chunk of chunks) {
        hash.update(chunk as Buffer);
        yield chunk;
      }
    },
    createWriteStream(partial, { flags: 'wx' }),
  ).catch(async (error) => {
    // a copy cut short leaves nothing behind
    await rm(partial, { force: true });
    throw error;
  });
  return { id: hash.digest('hex').slice(0, 16), partial };
}

interface CheckedReference {
  path: string | Buffer;
  name: string;
  bytes: number;
  kind: NonNullable<ReferenceVideo['kind']>;
  probed: NonNullable<Awaited<ReturnType<typeof probeVideo>>>;
}

/** Home checks before creating a project and passes the result straight to addCheckedReferences. */
export async function checkReferenceFiles(ffmpeg: string, paths: (string | Buffer)[]): Promise<CheckedReference[]> {
  if (paths.length > BRIEF_FILES) throw new Error(`Add up to ${BRIEF_FILES} files from your computer.`);
  const checked: CheckedReference[] = [];
  for (const path of paths) {
    const name = typeof path === 'string' ? basename(path) : 'pasted-' + new Date().toISOString().replace(/[-:.TZ]/g, '') + '.png';
    const kind = assetKind(name);
    if (!kind) throw new Error(name + ' is not a video, image, font or sound the Studio takes.');
    const info = typeof path === 'string' ? await stat(path) : undefined;
    if (info && !info.isFile()) throw new Error(name + ' is not a file.');
    const bytes = Buffer.isBuffer(path) ? path.length : info!.size;
    if (kind !== 'clip') {
      if (bytes > MAX_ASSET_BYTES) throw new Error(name + ' must be a file smaller than 50 MB.');
      if (Buffer.isBuffer(path) && !path.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
        throw new Error('The pasted picture is not a PNG.');
      let seconds = 0;
      if (kind === 'audio' && typeof path === 'string') {
        const input = mediaInput('audio', path);
        const said = await run(ffmpeg, input, 30_000);
        const time = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(said);
        if (time) seconds = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
        if (!/Stream #[^\n]*Audio:/.test(said) || (!seconds && !await readableFrame(ffmpeg, input, 'a')))
          throw new Error(name + ' is not a sound the Studio can read.');
      }
      checked.push({ path, name, bytes, kind, probed: { seconds, width: 0, height: 0, fps: 0, audio: kind === 'audio' } });
      continue;
    }
    if (bytes > MAX_REFERENCE_BYTES) throw new Error(name + ' is larger than 2 GB.');
    const probed = await probeVideo(ffmpeg, path as string);
    if (!probed) throw new Error(name + ' is not a video the Studio can read.');
    checked.push({ path, name, bytes, kind, probed });
  }
  return checked;
}

export const pasteReference = (dir: string, png: Buffer) => addReferences(dir, '', [png]);
export const addReferences = async (dir: string, ffmpeg: string, paths: (string | Buffer)[]) =>
  addCheckedReferences(dir, ffmpeg, await checkReferenceFiles(ffmpeg, paths));

export const addCheckedReferences = (dir: string, ffmpeg: string, checked: CheckedReference[]): Promise<ReferenceList & { taken: string[] }> =>
  serial(dir, async () => {
    const list = await referenceList(dir);
    const taken = new Set<string>();
    for (const { path, name, bytes, kind, probed } of checked) {
      const { id, partial } = await copyHashed(dir, path);
      try {
        const existing = list.references.find(r => r.id === id);
        if (!existing) {
          if (kind === 'clip' && list.references.filter(ref => (ref.kind ?? 'clip') === 'clip').length >= MAX_REFERENCES)
            throw new Error(`A project holds at most ${MAX_REFERENCES} reference videos. Remove one before adding ${name}.`);
          const file = id + extname(name).toLowerCase();
          const target = join(referencesDir(dir), file);
          if (await checkLink(target)) {
            if (await fileId(target) !== id) throw new Error('The stored reference has changed.');
          } else await rename(partial, target);
          const cuts = kind === 'clip' ? await findCuts(ffmpeg, target).catch(() => []) : [];
          list.references.push({ id, name, file, bytes, kind, ...probed, cuts, offset: 0 });
        } else if (existing.missing) {
          await rename(partial, referenceFile(dir, existing));
          delete existing.missing;
        }
      } finally {
        await rm(partial, { force: true });
      }
      if (kind === 'clip' || !list.shown || !checked.some(item => item.kind === 'clip')) list.shown = id;
      taken.add(id);
      await saveList(dir, list);
    }
    return { ...(await referenceList(dir)), taken: [...taken] };
  });

/** Each project's list changes one after another: a change reads the list the one before it wrote. */
const changing = new Map<string, Promise<unknown>>();
function serial<T>(dir: string, change: () => Promise<T>): Promise<T> {
  const next = (changing.get(dir) ?? Promise.resolve()).then(change, change);
  changing.set(dir, next.catch(() => {}));
  return next;
}

/** A duplicate is reusable even after an asset was renamed; never overwrite or hard-link the original. */
async function installMedia(dir: string, source: string, name: string, id: string, ext: string, current?: string): Promise<string> {
  const media = join(dir, 'media');
  await checkLink(media);
  await mkdir(media, { recursive: true });
  const bytes = (await stat(source)).size;
  const entries = await readdir(media, { withFileTypes: true });
  // Never switch an authorized import to a different copy merely because it sorts first.
  const previous = entries.findIndex(entry => `media/${entry.name}` === current);
  if (previous > 0) entries.unshift(...entries.splice(previous, 1));
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.') || extname(entry.name).toLowerCase() !== ext.toLowerCase() || entry.name.includes('\\')) continue;
    const path = join(media, entry.name);
    const info = await lstat(path);
    if (info.isFile() && info.nlink === 1 && info.size === bytes && await fileId(path) === id) return `media/${entry.name}`;
  }
  // A manifest can come from another machine. Only the verified extension and a filename stem may cross over.
  const stem = basename(name, extname(name)).replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60) || id;
  for (let n = 1; ; n++) {
    const leaf = `${stem}${n === 1 ? '' : '-' + n}${ext}`;
    try {
      await copyFile(source, join(media, leaf), constants.COPYFILE_EXCL);
      return `media/${leaf}`;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

/** Only a deliberate import by the person can authorize a matching reference outside use_reference. */
export const importMediaFiles = (dir: string, files: string[]): Promise<string[]> => serial(dir, async () => {
  const list = await referenceList(dir);
  const taken: string[] = [];
  for (const source of files) {
    const id = await fileId(source);
    const ref = list.references.find(item => item.id === id && extname(item.file) === extname(source).toLowerCase());
    const path = await installMedia(dir, source, basename(source), id, extname(source), ref?.mediaPath);
    if (ref && path !== ref.mediaPath) {
      ref.mediaPath = path;
      await saveList(dir, list);
    }
    taken.push(path);
  }
  return taken;
});

/** Keep the one authorized project path in sync when the person moves an unused asset. */
export const movedMedia = (dir: string, path: string, next?: string) => serial(dir, async () => {
  const list = await referenceList(dir);
  const linked = list.references.filter(ref => ref.mediaPath === path);
  if (!linked.length) return;
  for (const ref of linked) ref.mediaPath = next;
  await saveList(dir, list);
});

/** A whole video is authorized by its exact project path and reference digest; a cut is a new independent file. */
export const copyReferenceToMedia = (dir: string, id: string, segment?: { ffmpeg: string; from: number; to: number }): Promise<string> =>
  serial(dir, async () => {
    const list = await referenceList(dir);
    const ref = list.references.find(item => item.id === id);
    if (!ref || ref.missing) throw new Error('The reference is missing.');
    const source = referenceFile(dir, ref);
    if (await fileId(source) !== id) throw new Error('The stored reference has changed.');
    if (!segment) {
      const path = await installMedia(dir, source, ref.name, id, extname(ref.file), ref.mediaPath);
      if (path !== ref.mediaPath) {
        ref.mediaPath = path;
        await saveList(dir, list);
      }
      return path;
    }
    const { ffmpeg, from, to } = segment;
    if ((ref.kind ?? 'clip') !== 'clip' || !Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from || to > ref.seconds)
      throw new Error('Choose a video range within the reference duration.');
    const scratch = await mkdtemp(join(tmpdir(), 'oms-clip-'));
    try {
      const out = join(scratch, 'clip.mp4');
      await promisify(execFile)(ffmpeg, ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-ss', String(from), '-i', source,
        '-t', String(to - from), '-map', '0:V:0', '-map', '0:a:0?', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-pix_fmt', 'yuv420p',
        '-c:v', 'libx264', '-crf', '18', '-c:a', 'aac', '-movflags', '+faststart', out], { windowsHide: true, timeout: 600_000 });
      if (!await probeVideo(ffmpeg, out)) throw new Error('The selected range has no video frames.');
      const stem = basename(ref.name, extname(ref.name));
      return await installMedia(dir, out, `${stem}-${from}-${to}.mp4`, await fileId(out), '.mp4');
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });

/** Changes one listed reference with `change`, or refuses an id the list does not hold; resolves with the list. */
const changeReference = (dir: string, id: unknown, change: (list: ReferenceList, ref: ReferenceVideo) => void): Promise<ReferenceList> =>
  serial(dir, async () => {
  const list = await referenceList(dir);
  const ref = list.references.find((r) => r.id === id);
  if (!ref) throw new Error('The project has no such reference.');
  change(list, ref);
  await saveList(dir, list);
  return referenceList(dir);
  });

async function checkedMedia(dir: string, file: string) {
  if (!isMedia(file)) throw new Error('Invalid project media path.');
  let path = dir;
  let info;
  for (const part of file.split('/')) {
    path = join(path, part);
    info = await checkLink(path);
  }
  if (!info?.isFile() || info.nlink !== 1) throw new Error('The asset is missing or linked.');
  if (info.size > (assetKind(file) === 'clip' ? MAX_REFERENCE_BYTES : MAX_ASSET_BYTES)) throw new Error('The asset exceeds the reference size limit.');
  return { path, info };
}

async function mediaNotes(dir: string, digest: string) {
  await checkLink(join(dir, STATE_DIR));
  const path = join(dir, STATE_DIR, `media-notes-${digest}.json`);
  const info = await checkLink(path);
  if (!info) return { path, notes: undefined };
  if (!info.isFile() || info.nlink !== 1 || info.size > 100_000) throw new Error('Invalid media notes file.');
  const notes = JSON.parse(await readFile(path, 'utf8')) as ReferenceVideo['notes'];
  if (!notes || !Number.isSafeInteger(notes.revision) || typeof notes.observations !== 'string' || notes.observations.length > 16000)
    throw new Error('Invalid media notes.');
  return { path, notes };
}

// Repeated seeks and scans should not decode the entire clip for cuts every time.
const studied = new Map<string, { stamp: string; digest: string; details: CheckedReference['probed']; cuts: number[] }>();

/** Only study tools see these transient rows. Probe just the requested asset, never the whole library. */
export async function studyList(dir: string, ffmpeg: () => string, name: string | undefined, assets: Asset[]): Promise<ReferenceList> {
  const list = await referenceList(dir);
  for (const asset of assets) {
    if (!isMedia(asset.path) || assetKind(asset.path) !== asset.kind) continue;
    list.references.push({ id: asset.path, file: asset.path, name: asset.name, kind: asset.kind, bytes: asset.bytes,
      seconds: 0, width: 0, height: 0, fps: 0, audio: false, cuts: [], offset: 0 });
  }
  const ref = name && findReference(list, name);
  if (!ref || !isMedia(ref.file)) return list;
  const { path, info } = await checkedMedia(dir, ref.file);
  const stamp = `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
  let cached = studied.get(path);
  if (cached?.stamp !== stamp) {
    const bin = ref.kind === 'clip' || ref.kind === 'audio' ? ffmpeg() : '';
    const [checked] = await checkReferenceFiles(bin, [path]);
    const cuts = ref.kind === 'clip' ? await findCuts(bin, path) : [];
    cached = { stamp, digest: await fileId(path), details: checked!.probed, cuts };
    if (studied.size >= 32) studied.delete(studied.keys().next().value!);
    studied.set(path, cached);
  }
  const { notes } = await mediaNotes(dir, cached.digest);
  Object.assign(ref, cached.details, { cuts: cached.cuts, notes });
  return list;
}

/** Recheck the revision inside the serialized list edit, including for two concurrent tool calls. */
export async function saveReferenceNotes(dir: string, id: string, revision: unknown, observations: unknown) {
  if (typeof observations !== 'string' || !observations.trim() || observations.length > 16000)
    throw new Error('Use 1 to 16000 characters of reference observations.');
  const update = (notes: ReferenceVideo['notes']) => {
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || (notes?.revision ?? 0) !== revision)
      throw new Error('Read reference_notes again and merge with the current revision.');
    return { revision: revision + 1, observations };
  };
  if (isMedia(id)) return serial(dir, async () => {
    const source = await checkedMedia(dir, id);
    const { path, notes } = await mediaNotes(dir, await fileId(source.path));
    const next = update(notes);
    await mkdir(join(dir, STATE_DIR), { recursive: true });
    const partial = `${path}.${randomUUID()}.partial`;
    await writeFile(partial, JSON.stringify(next), { flag: 'wx' });
    await rename(partial, path);
  });
  await changeReference(dir, id, (_, ref) => {
    if (ref.missing) throw new Error('The reference is missing.');
    ref.notes = update(ref.notes);
  });
}

/** Sets which reference the Reference view shows. */
export const showReference = (dir: string, id: unknown): Promise<ReferenceList> =>
  changeReference(dir, id, (list, ref) => {
    list.shown = ref.id;
  });

/** Sets a reference's time at the film's start, kept to the reference's own length either way. */
export const setReferenceOffset = (dir: string, id: unknown, seconds: unknown): Promise<ReferenceList> =>
  changeReference(dir, id, (_list, ref) => {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) throw new Error('An offset is a number of seconds.');
    ref.offset = Math.round(Math.min(Math.max(seconds, -ref.seconds), ref.seconds) * 100) / 100;
  });

/** Moves one reference's file to the trash and drops it from the list, the one shown falling back to the last added. */
export const removeReference = (dir: string, id: unknown, trash: (file: string) => Promise<void>): Promise<ReferenceList> =>
  serial(dir, async () => {
  const list = await referenceList(dir);
  const ref = list.references.find((r) => r.id === id);
  if (!ref) throw new Error('The project has no such reference.');
  list.references = list.references.filter((r) => r !== ref);
  if (list.shown === ref.id) delete list.shown;
  await saveList(dir, list);
  forgetScan(referenceFile(dir, ref));
  if (!ref.missing) await trash(referenceFile(dir, ref));
  return referenceList(dir);
  });

/**
 * A reference's file for the Reference view (`/<id>` on the preview scheme's reference host), with the byte ranges a
 * <video> asks for when it seeks, so a long reference is never read whole. Only a listed id is served, never a path.
 */
export async function referenceResponse(dir: string, pathname: string, range: string | null): Promise<Response> {
  const id = pathname.replace(/^\/+/, '');
  const ref = (await referenceList(dir)).references.find((r) => r.id === id && !r.missing);
  if (!ref) return new Response('Not found', { status: 404 });
  const file = referenceFile(dir, ref);
  if (ref.kind === 'font') return new Response('Not found', { status: 404 });
  const ext = extname(file).slice(1);
  const types: Record<string, string> = { jpg: 'image/jpeg', svg: 'image/svg+xml', mp3: 'audio/mpeg', m4a: 'audio/mp4', webm: 'video/webm' };
  const type = types[ext] ?? (ref.kind === 'image' || ref.kind === 'audio' ? `${ref.kind}/${ext}` : 'video/mp4');
  return streamMedia(file, type, range, { 'content-security-policy': "default-src 'none'; sandbox" });
}

/** Only callers that have already validated a project path or reference id may serve a file. */
export async function streamMedia(file: string, type: string, range: string | null, policy: Record<string, string>): Promise<Response> {
  const size = (await stat(file)).size;
  const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff', ...policy };
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  if (!asked || (!asked[1] && !asked[2])) {
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, { status: 200, headers: { ...headers, 'content-length': String(size) } });
  }
  // `bytes=a-b`, `bytes=a-` or the last `bytes=-n`
  const start = asked[1] ? Number(asked[1]) : Math.max(0, size - Number(asked[2]));
  const end = asked[1] && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  return new Response(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
    status: 206,
    headers: { ...headers, 'content-length': String(end - start + 1), 'content-range': `bytes ${start}-${end}/${size}` },
  });
}

/** Moves every reference's file to the trash (`trash`, the system's) and empties the list. */
export const removeReferences = (dir: string, trash: (file: string) => Promise<void>): Promise<ReferenceList> =>
  serial(dir, async () => {
    const list = await referenceList(dir);
    for (const ref of list.references) {
      forgetScan(referenceFile(dir, ref));
      if (!ref.missing) await trash(referenceFile(dir, ref));
    }
    await saveList(dir, { references: [] });
    return { references: [] };
  });

/** An id always wins. Repeated names need an explicit id rather than guessing which file to use. */
export function findReference(list: ReferenceList, name: string): ReferenceVideo | undefined {
  const byId = list.references.find(r => r.id === name || (r.file && !isMedia(r.file) && `${STATE_DIR}/references/${r.file}` === name));
  if (byId) return byId;
  const byName = list.references.filter(r => r.name === name);
  if (byName.length > 1) throw new Error('More than one reference has that name. Use its id instead.');
  return byName[0];
}

/**
 * The times to show of `[from, to]`: just after each cut inside it first (where a shot has settled), then each time the
 * one farthest from those already chosen, so the rest spread over the whole range rather than gather at its start; in
 * order and none closer than a tenth of a second.
 */
export function studyTimes(ref: Pick<ReferenceVideo, 'seconds' | 'cuts'>, from: number, to: number, count: number): number[] {
  const last = Math.max(0, ref.seconds - 0.05);
  const at = (t: number) => Math.round(Math.min(Math.max(t, from), Math.min(to, last)) * 100) / 100;
  const times: number[] = [];
  const add = (t: number) => {
    if (times.length < count && times.every((u) => Math.abs(u - t) >= 0.1)) times.push(t);
  };
  add(at(from));
  const cuts = ref.cuts.filter(cut => cut > from && cut < to);
  if (cuts.length >= count) {
    // Include the last shot even on a dense montage. Leave full coverage to paged scans.
    for (let i = 1; i < count; i++) {
      const j = Math.round(i * cuts.length / (count - 1)) - 1;
      add(at((cuts[j]! + (cuts[j + 1] ?? to)) / 2));
    }
  } else for (const cut of cuts) add(at(cut + 0.1));
  const candidates = Array.from({ length: count * 4 }, (_, i) => at(from + ((to - from) * (i + 1)) / (count * 4 + 1)));
  while (times.length < count) {
    const gap = (t: number) => Math.min(...times.map((u) => Math.abs(u - t)));
    const farthest = candidates.reduce((best, t) => (gap(t) > gap(best) ? t : best), candidates[0]!);
    if (gap(farthest) < 0.1) break;
    add(farthest);
  }
  return times.sort((a, b) => a - b);
}

/** One picture of the frames at `times`, tiled left to right and top to bottom, at most SHEET_WIDTH wide, as JPEG. */
export async function contactSheet(ffmpeg: string, file: string, times: number[], paired?: Buffer[],
    onErrors?: (errors:ReturnType<typeof sheetErrors>)=>void): Promise<Buffer> {
  if (paired && paired.length !== times.length) throw new Error('Each reference frame needs one film frame.');
  const columns = Math.min(4, times.length);
  const rows = Math.ceil(times.length / columns);
  const width = Math.min(480, Math.floor(SHEET_WIDTH / columns / 2) * 2);
  const scratch = await mkdtemp(join(tmpdir(), 'oms-study-'));
  try {
    for (const [i, time] of times.entries()) {
      const out = join(scratch, `f${String(i).padStart(2, '0')}.jpg`);
      await run(ffmpeg, ['-loglevel', 'error', '-ss', String(time), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '3', '-y', out], 60_000);
      if (!(await stat(out).then(() => true, () => false))) throw new Error(`No frame could be read at ${time} s.`);
    }
    if (paired) {
      // Normalize each side before stacking so a changed aspect ratio never distorts the comparison.
      const args: string[] = [];
      for (const [i, bytes] of paired.entries()) {
        const target = join(scratch, 'target' + i + '.jpg');
        await writeFile(target, bytes);
        args.push('-i', join(scratch, 'f' + String(i).padStart(2, '0') + '.jpg'), '-i', target);
      }
      const cells = paired.length * 2;
      const fit = Array.from({ length: cells }, (_, i) =>
        `[${i}:v]scale=512:384:force_original_aspect_ratio=decrease,pad=512:384:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuvj420p[v${i}]`);
      const inputs = fit.map((_, i) => `[v${i}]`).join('');
      const out = join(scratch, 'pairs.jpg');
      const filter = [...fit, inputs + `xstack=inputs=${cells}:grid=2x${paired.length}`].join(';');
      await run(ffmpeg, ['-loglevel', 'error', ...args, '-filter_complex', filter, '-frames:v', '1', '-y', out], 60000);
      if (onErrors && paired.length>=2) {
        const {stdout}=await promisify(execFile)(ffmpeg,['-nostdin','-v','error','-i',out,
          '-vf', 'scale=192:'+54*paired.length+':flags=area','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],
          {encoding:'buffer',windowsHide:true,timeout:30000});
        onErrors(sheetErrors(stdout,paired.length));
      }
      return await readFile(out);
    }
    // A short last row is filled by repeating nothing: the tile is exactly as large as the frames it holds.
    const sheet = join(scratch, 'sheet.jpg');
    const pad = columns * rows - times.length;
    const filter = pad ? `tpad=stop=${pad}:stop_mode=add:color=black,tile=${columns}x${rows}` : `tile=${columns}x${rows}`;
    await run(ffmpeg, ['-loglevel', 'error', '-framerate', '1', '-i', join(scratch, 'f%02d.jpg'), '-vf', filter, '-frames:v', '1', '-q:v', '3', '-y', sheet], 60_000);
    return await readFile(sheet);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
