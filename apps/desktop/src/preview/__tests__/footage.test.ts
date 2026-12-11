import { afterEach, describe, expect, it, vi } from 'vitest';
import { PART, download, footageLoading, footageSettled, footageTime, loaded, seek, waitFor } from '../footage';

describe('footageTime', () => {
  it('shows nothing before startAt, then the source from trimBefore at playbackRate', () => {
    const props = { startAt: 2, trimBefore: 5, playbackRate: 1.5 };
    expect(footageTime(1.999, props)).toBeNull();
    expect(footageTime(2, props)).toBe(5);
    expect(footageTime(4, props)).toBe(8);
  });

  it('plays from the start of its sequence when given nothing', () => {
    expect(footageTime(0, {})).toBe(0);
    expect(footageTime(3.25, {})).toBe(3.25);
  });

  it('holds the last frame once the source has ended, just before its end', () => {
    expect(footageTime(9, {}, 6)).toBeCloseTo(5.999, 6);
    expect(footageTime(5.5, {}, 6)).toBe(5.5);
  });

  it('starts a looped clip again from trimBefore, a hair before its end', () => {
    const loop = { trimBefore: 2, loop: true };
    expect(footageTime(3, loop, 6)).toBe(5);
    expect(footageTime(4, loop, 6)).toBeCloseTo(2.001, 6);
    expect(footageTime(10, { ...loop, startAt: 1 }, 6)).toBeCloseTo(2 + (9 % 3.999), 6);
    expect(footageTime(9, loop, Number.NaN)).toBe(11);
  });

  it('ignores a length the browser does not know yet', () => {
    expect(footageTime(9, {}, Number.NaN)).toBe(9);
    expect(footageTime(9, {}, Number.POSITIVE_INFINITY)).toBe(9);
  });
});

/** A <video> as far as loading and seeking it goes: its state, and the events it fires. */
const clip = (state: { readyState?: number; error?: { code: number; message: string } | null; currentTime?: number; duration?: number } = {}) =>
  Object.assign(new EventTarget(), { readyState: 0, error: null, currentTime: 0, duration: 4, seeking: false, ...state }) as unknown as HTMLVideoElement;

describe('a clip loading and seeking', () => {
  afterEach(() => vi.useRealTimers());

  it('fails at once on a clip the browser could not play, rather than wait for an event that will not come', async () => {
    await expect(loaded(clip({ error: { code: 4, message: 'unsupported' } }))).rejects.toThrow(/cannot play this clip \(unsupported\)/);
  });

  it('takes any event that says the data has come, so a second wait on the same load is not left waiting', async () => {
    for (const event of ['loadeddata', 'canplay', 'seeked']) {
      const video = clip();
      const waiting = loaded(video);
      video.dispatchEvent(new Event(event));
      await expect(waiting).resolves.toBeUndefined();
    }
  });

  it('gives up on a clip that never loads, with an error the film fails with', async () => {
    vi.useFakeTimers();
    const waiting = expect(loaded(clip())).rejects.toThrow(/did not load in 30 s/);
    await vi.advanceTimersByTimeAsync(30000);
    await waiting;
  });

  it('fails a seek that never arrives, rather than let the frame before be photographed', async () => {
    vi.useFakeTimers();
    const waiting = expect(seek(clip({ readyState: 4 }), 2.5)).rejects.toThrow(/did not reach 2.500 s in 10 s/);
    await vi.advanceTimersByTimeAsync(10000);
    await waiting;
  });

  it('moves a frame on a boundary a millisecond into it, and holds the end just inside it', () => {
    const video = clip({ readyState: 4 });
    void seek(video, 89 / 30).catch(() => {});
    expect(video.currentTime).toBeCloseTo(89 / 30 + 0.001, 9);
    void seek(video, 4).catch(() => {});
    expect(video.currentTime).toBeCloseTo(3.9995, 9);
  });
});

describe('what a still waits for', () => {
  it('stops waiting for a clip that failed, so the frame is drawn and the failure said', async () => {
    let fail = (_: Error) => {};
    waitFor(new Promise((_, reject) => (fail = reject)));
    expect(footageLoading()).toBe(true);
    const settled = footageSettled();
    fail(new Error('the clip did not load'));
    await settled;
    expect(footageLoading()).toBe(false);
  });
});

describe('download', () => {
  afterEach(() => vi.restoreAllMocks());

  it('fetches a clip in parts where the server answers ranges, and whole where it does not', async () => {
    // The clip's bytes as its blob: URL holds them: each Blob made into a URL is kept, by the URL it was given.
    const made = new Map<string, Blob>();
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      const url = `blob:clip-${made.size}`;
      made.set(url, blob as Blob);
      return url;
    });
    const bytesOf = async (url: string) => new Uint8Array(await made.get(url)!.arrayBuffer());
    const size = PART * 2 + 5;
    const bytes = new Uint8Array(size);
    bytes[0] = 1;
    bytes[PART] = 2;
    bytes[size - 1] = 3;
    const asked: string[] = [];
    const ranged = (async (_: string, init?: RequestInit) => {
      const range = (init?.headers as Record<string, string>).Range!;
      asked.push(range);
      const [, a, b] = /bytes=(\d+)-(\d+)/.exec(range)!;
      const last = Math.min(Number(b), size - 1);
      return new Response(bytes.subarray(Number(a), last + 1), { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': `bytes ${a}-${last}/${size}` } });
    }) as typeof fetch;
    const got = await bytesOf(await download('build/clip.mp4', ranged));
    expect(asked).toEqual([`bytes=0-${PART - 1}`, `bytes=${PART}-${2 * PART - 1}`, `bytes=${2 * PART}-${size - 1}`]);
    expect([got.length, got[0], got[PART], got[size - 1]]).toEqual([size, 1, 2, 3]);
    const whole = (async () => new Response(new Uint8Array(10), { status: 200 })) as typeof fetch;
    expect((await bytesOf(await download('build/clip.mp4', whole))).length).toBe(10);
    await expect(download('build/gone.mp4', (async () => new Response('', { status: 404 })) as typeof fetch)).rejects.toThrow('did not load (404)');
  }, 30000);
});
