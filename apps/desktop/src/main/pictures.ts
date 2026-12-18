// The pictures of a conversation (ADR 0066): each kept whole for the panel in .oms/pictures/, named by its content and
// shown on the preview scheme; and each picture an agent is sent shrunk to what a model needs to see. A picture sent is
// remembered by what was sent, so that the panel keeps the original it was shrunk from.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NativeImage } from 'electron';
import type { AgentEvent, ChatItem } from '../shared/api';
import { logFailure } from './log';
import { STATE_DIR } from './project';

/** Where a project's pictures are kept, in STATE_DIR. */
export const PICTURES = 'pictures';
/** The preview scheme's host for them (film/preview.ts). */
export const PICTURE_HOST = 'picture';

/** The largest a picture an agent is sent may be, in pixels, and its JPEG quality: shrunk to fit, never grown. */
export const SENT_WIDTH = 1024;
export const SENT_HEIGHT = 1536;
const SENT_QUALITY = 75;

type Original = { bytes: Buffer; ext: string };
/** The originals of the latest pictures sent, by the hash of what was sent, until the panel keeps them. */
const originals = new Map<string, Original>();
const ORIGINALS_HELD = 24;

const MIMES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const extOf = (mime: string): string => Object.entries(MIMES).find(([, m]) => m === mime)?.[0] ?? 'png';
const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const NAME = /^\/([0-9a-f]{64}\.(png|jpg|gif|webp))$/;

/** Holds `original` as what the panel keeps for the picture sent as `data` (base64). */
function remember(data: string, original: Original): void {
  originals.set(sha(data), original);
  while (originals.size > ORIGINALS_HELD) originals.delete(originals.keys().next().value!);
}

/** `image` at most SENT_WIDTH × SENT_HEIGHT, never larger than it is. */
export function fitted(image: NativeImage): NativeImage {
  const { width, height } = image.getSize();
  const scale = Math.min(1, SENT_WIDTH / width, SENT_HEIGHT / height);
  return scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)), quality: 'best' }) : image;
}

/**
 * A picture as an agent is sent it: fitted, as JPEG. The panel keeps `original` for it, by default the picture whole
 * as PNG.
 */
export function forAgent(image: NativeImage, original?: Original): { media_type: 'image/jpeg'; data: string; width: number } {
  const sent = fitted(image);
  const data = sent.toJPEG(SENT_QUALITY).toString('base64');
  remember(data, original ?? { bytes: image.toPNG(), ext: 'png' });
  return { media_type: 'image/jpeg', data, width: sent.getSize().width };
}

/**
 * A picture given as bytes (a screenshot, a sheet, an MCP server's answer) as an agent is sent it: fitted, as JPEG,
 * where the Studio can read it; as it is where it cannot (a GIF or WebP). The panel keeps the bytes as they came.
 * Electron is loaded here, not with the module: the oms command bundles the agent's tools and runs without it.
 */
export async function bytesForAgent(bytes: Buffer, mime: string): Promise<{ media_type: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'; data: string }> {
  const image = mime === 'image/png' || mime === 'image/jpeg' ? (await import('electron')).nativeImage.createFromBuffer(bytes) : null;
  if (!image || image.isEmpty()) return { media_type: mime as 'image/png', data: bytes.toString('base64') };
  const { media_type, data } = forAgent(image, { bytes, ext: extOf(mime) });
  return { media_type, data };
}

/** Pending writes of pictures, by their path: one at a time each. */
const writing = new Map<string, Promise<void>>();

/**
 * What the conversation keeps for a picture: a data URL becomes the address of its original (the one it was shrunk
 * from where it was sent shrunk), kept in `dir`'s pictures, written behind with a failure logged. An address is left as
 * it is.
 */
export function keptPicture(dir: string, url: string): string {
  const parsed = /^data:(image\/[a-z+]+);base64,(.*)$/s.exec(url);
  if (!parsed) return url;
  const [, mime, data] = parsed as unknown as [string, string, string];
  // An original is held until the conversation keeps it, once: a frame whole is several MB.
  const key = sha(data);
  const original = originals.get(key) ?? { bytes: Buffer.from(data, 'base64'), ext: extOf(mime) };
  originals.delete(key);
  const name = `${sha(original.bytes)}.${original.ext}`;
  const path = join(dir, STATE_DIR, PICTURES, name);
  if (!writing.has(path)) {
    const write = mkdir(join(dir, STATE_DIR, PICTURES), { recursive: true })
      .then(() => writeFile(path, original.bytes, { flag: 'wx' }))
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') logFailure('picture.keep', error, { projectPath: dir, name });
      })
      .finally(() => writing.delete(path));
    writing.set(path, write);
  }
  return `oms-preview://${PICTURE_HOST}/${name}`;
}

/** Whether every picture of `dir` asked to be kept so far is written (or failed). */
export async function picturesKept(dir: string): Promise<void> {
  await Promise.all([...writing].filter(([path]) => path.startsWith(join(dir, STATE_DIR, PICTURES))).map(([, write]) => write));
}

/** An event as the conversation keeps it: a tool's picture by its kept address. */
export function keptEvent(dir: string, event: AgentEvent): AgentEvent {
  return event.type === 'tool-result' && event.image ? { ...event, image: keptPicture(dir, event.image) } : event;
}

/** The person's message as the conversation keeps it: each marked frame by its kept address. */
export function keptItem(dir: string, item: ChatItem): ChatItem {
  if (item.kind !== 'user' || !item.marks?.some((m) => m.image)) return item;
  return { ...item, marks: item.marks.map((m) => (m.image ? { ...m, image: keptPicture(dir, m.image) } : m)) };
}

/** A kept picture of `dir`, for the preview scheme: by its name alone, never another file of STATE_DIR. */
export async function pictureResponse(dir: string, pathname: string): Promise<Response> {
  const name = NAME.exec(pathname)?.[1];
  if (!name) return new Response('Not found', { status: 404 });
  const path = join(dir, STATE_DIR, PICTURES, name);
  try {
    // The panel may ask for a picture as it is being written.
    await writing.get(path);
    const bytes = await readFile(path);
    return new Response(bytes, { headers: { 'content-type': MIMES[name.split('.')[1]!]!, 'cache-control': 'max-age=31536000, immutable' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
