import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A picture of `width` × `height` that says how it was resized and encoded. */
const fake = (width: number, height: number, tag = 'frame') => {
  const image = {
    getSize: () => ({ width, height }),
    isEmpty: () => false,
    resize: vi.fn(({ width: w }: { width: number }): unknown => fake(w, Math.round((height * w) / width), tag)),
    toJPEG: (quality: number) => Buffer.from(`${tag} jpeg ${width}x${height} q${quality}`),
    toPNG: () => Buffer.from(`${tag} png ${width}x${height}`),
  };
  return image;
};
vi.mock('electron', () => ({ nativeImage: { createFromBuffer: (bytes: Buffer) => (bytes.toString().startsWith('unreadable') ? { isEmpty: () => true } : fake(2560, 1440, 'shot')) } }));
vi.mock('../log', () => ({ log: vi.fn(), logFailure: vi.fn() }));

const { bytesForAgent, fitted, forAgent, keptEvent, keptItem, keptPicture, pictureResponse, picturesKept } = await import('../pictures');

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-pictures-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const decoded = (data: string) => Buffer.from(data, 'base64').toString();
const sentUrl = (sent: { media_type: string; data: string }) => `data:${sent.media_type};base64,${sent.data}`;
const kept = async () => readdir(join(dir, '.oms', 'pictures'));

describe('what an agent is sent', () => {
  it('shrinks a picture to at most 1024 × 1536, and never grows a smaller one', () => {
    expect(fitted(fake(1920, 1080) as never).getSize()).toEqual({ width: 1024, height: 576 });
    expect(fitted(fake(1080, 3000) as never).getSize()).toEqual({ width: 553, height: 1536 });
    const small = fake(800, 600);
    expect(fitted(small as never)).toBe(small);
    expect(small.resize).not.toHaveBeenCalled();
  });

  it('sends JPEG at quality 75, saying the width it was sent at', () => {
    const sent = forAgent(fake(1920, 1080) as never);
    expect(sent).toMatchObject({ media_type: 'image/jpeg', width: 1024 });
    expect(decoded(sent.data)).toBe('frame jpeg 1024x576 q75');
  });

  it('sends a picture it cannot read as it came', async () => {
    const bytes = Buffer.from('unreadable gif');
    expect(await bytesForAgent(bytes, 'image/gif')).toEqual({ media_type: 'image/gif', data: bytes.toString('base64') });
  });
});

describe('what the conversation keeps', () => {
  it('keeps the whole picture a sent one was shrunk from, once, named by its content, and says its address', async () => {
    const sent = forAgent(fake(1920, 1080) as never);
    const address = keptPicture(dir, sentUrl(sent));
    expect(address).toMatch(/^oms-preview:\/\/picture\/[0-9a-f]{64}\.png$/);
    expect(keptPicture(dir, sentUrl(forAgent(fake(1920, 1080) as never)))).toBe(address);
    await picturesKept(dir);
    expect(await kept()).toEqual([address.split('/').pop()]);
    expect((await readFile(join(dir, '.oms', 'pictures', address.split('/').pop()!))).toString()).toBe('frame png 1920x1080');
  });

  it("keeps a screenshot or a server's picture as its own bytes, in its own format", async () => {
    const bytes = Buffer.from('a screenshot as the page gave it');
    const address = keptPicture(dir, sentUrl(await bytesForAgent(bytes, 'image/jpeg')));
    expect(address).toMatch(/\.jpg$/);
    await picturesKept(dir);
    expect(await readFile(join(dir, '.oms', 'pictures', address.split('/').pop()!))).toEqual(bytes);
  });

  it('keeps a picture it never sent (an agent generated it) as it is, and leaves an address alone', async () => {
    const address = keptPicture(dir, `data:image/webp;base64,${Buffer.from('generated').toString('base64')}`);
    expect(address).toMatch(/\.webp$/);
    expect(keptPicture(dir, address)).toBe(address);
    await picturesKept(dir);
    expect(await kept()).toHaveLength(1);
  });

  it("keeps a tool's picture and each marked frame by address, and nothing else of an event or a message", () => {
    const url = `data:image/png;base64,${Buffer.from('still').toString('base64')}`;
    expect(keptEvent(dir, { type: 'tool-result', id: 't', ok: true, text: 'A still.', image: url })).toMatchObject({ image: expect.stringMatching(/^oms-preview:/) });
    const text = { type: 'text', text: 'Hello' } as const;
    expect(keptEvent(dir, text)).toBe(text);
    const said = keptItem(dir, { kind: 'user', text: 'Here', marks: [{ t: 1, note: '', image: url }, { t: 2, note: 'no frame' }] });
    expect(said).toMatchObject({ marks: [{ image: expect.stringMatching(/^oms-preview:/) }, { t: 2, note: 'no frame' }] });
  });
});

describe('the pictures the preview scheme serves', () => {
  it('serves a kept picture by its name, and no other file of .oms', async () => {
    const address = keptPicture(dir, `data:image/png;base64,${Buffer.from('kept').toString('base64')}`);
    const response = await pictureResponse(dir, `/${address.split('/').pop()}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('kept');
    expect((await pictureResponse(dir, '/../agent.json')).status).toBe(404);
    expect((await pictureResponse(dir, `/${'0'.repeat(64)}.png`)).status).toBe(404);
  });
});
