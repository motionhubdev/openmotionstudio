import ffmpegStatic from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAX_REFERENCES, addReferences, pasteReference, copyReferenceToMedia, probeVideo, contactSheet, findReference, referenceList, referenceResponse, removeReference, removeReferences, setReferenceOffset, showReference, studyTimes } from '../references';
import { STATE_IMPORT_ERROR, buildFilmOnce } from '../film/film';
import { trimMedia } from '../trim-media';

vi.mock('electron', () => ({}));

const ffmpeg = ffmpegStatic!;
let root: string;
/** A 4 s clip that cuts from red to blue at 2 s, with a tone. */
let twoShots: string;
/** A 1 s clip with no sound. */
let short: string;

const make = (args: string[]) =>
  new Promise<void>((done, fail) => execFile(ffmpeg, ['-y', '-loglevel', 'error', ...args], (e) => (e ? fail(e) : done())));

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'oms-references-'));
  twoShots = join(root, 'launch-ref.mp4');
  short = join(root, 'short.mov');
  await make([
    '-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=25:d=2',
    '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=25:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-map', '2:a', '-pix_fmt', 'yuv420p', '-shortest', twoShots,
  ]);
  await make(['-f', 'lavfi', '-i', 'testsrc=s=120x90:r=24:d=1', '-pix_fmt', 'yuv420p', short]);
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const project = async () => {
  const dir = await mkdtemp(join(root, 'project-'));
  return dir;
};

describe('adding references', () => {
  it('persists full long clips and trims a separate playable copy without touching the source', async () => {
    const dir = await project();
    const source = join(root, '🌸 音乐.mp4');
    const output = join(root, '🌸 音乐_0-10min.mp4');
    await make(['-f', 'lavfi', '-i', 'color=s=32x32:r=2:d=602', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono:d=602', source]);
    const before = await readFile(source);
    await addReferences(dir, ffmpeg, [source]);
    expect((await referenceList(dir)).references[0]?.seconds).toBe(602);
    const progress = vi.fn();
    await trimMedia(ffmpeg, source, output, new AbortController().signal, progress);
    expect(progress).toHaveBeenLastCalledWith(100);
    expect(await probeVideo(ffmpeg, output)).toMatchObject({ seconds: 600, audio: true });
    expect(await readFile(source)).toEqual(before);
  }, 30_000);

  it('trims audio alone, refuses overwrites and honors cancellation', async () => {
    const source = join(root, 'long.wav');
    const output = join(root, 'short.wav');
    await make(['-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono:d=610', source]);
    const controller = new AbortController();
    const trim = () => trimMedia(ffmpeg, source, output, controller.signal, vi.fn());
    await trim();
    const { references } = await addReferences(await project(), ffmpeg, [output]);
    expect(references[0]?.seconds).toBe(600);
    await expect(trim()).rejects.toMatchObject({ code: 'EEXIST' });
    controller.abort();
    await expect(trim()).rejects.toMatchObject({ name: 'AbortError' });
  }, 30_000);

  it('keeps mixed inputs as references and copies only selected material, without overwrites or duplicate assets', async () => {
    const dir = await project();
    const png = join(root, 'brand.PNG');
    const audio = join(root, 'music.wav');
    const font = join(root, 'type.woff2');
    await make(['-f', 'lavfi', '-i', 'color=red:s=32x32', '-frames:v', '1', png]);
    await make(['-f', 'lavfi', '-i', 'sine=duration=1', audio]);
    await writeFile(font, 'font');
    const bytes = await readFile(png);
    const list = await addReferences(dir, ffmpeg, [png, short, audio, font, png]);
    expect(list.references.map(r => r.kind)).toEqual(['image', 'clip', 'audio', 'font']);
    const [picture, video, sound] = list.references;
    expect(list.taken).toHaveLength(4);
    expect(list.shown).toBe(video!.id);
    expect(sound!.seconds).toBeCloseTo(1);
    expect((await pasteReference(dir, bytes)).taken).toEqual([picture!.id]);
    expect((await referenceResponse(dir, '/' + picture!.id, null)).headers.get('content-type')).toBe('image/png');
    expect((await referenceResponse(dir, '/' + sound!.id, 'bytes=0-20')).headers.get('content-type')).toBe('audio/wav');
    expect(await readdir(dir)).toEqual(['.oms']);
    await mkdir(join(dir, 'media'));
    await writeFile(join(dir, 'media', 'brand.png'), 'other');
    expect(await Promise.all([copyReferenceToMedia(dir, picture!.id), copyReferenceToMedia(dir, picture!.id)])).toEqual(['media/brand-2.png', 'media/brand-2.png']);
    expect(await readFile(join(dir, 'media', 'brand.png'), 'utf8')).toBe('other');
    expect(await readFile(join(dir, 'media', 'brand-2.png'))).toEqual(bytes);
    await writeFile(join(dir, 'media', 'brand-2.png'), 'edited');
    expect(await readFile(join(dir, '.oms', 'references', picture!.file))).toEqual(bytes);
    expect(await copyReferenceToMedia(dir, picture!.id)).toBe('media/brand-3.png');
  }, 60_000);

  it('cuts only the requested portion with audio and keeps the full video unapproved', async () => {
    const dir = await project();
    const [id] = (await addReferences(dir, ffmpeg, [twoShots])).taken;
    const part = { ffmpeg, from: 1, to: 2 };
    const path = await copyReferenceToMedia(dir, id!, part);
    expect(path).toBe('media/launch-ref-1-2.mp4');
    expect(await probeVideo(ffmpeg, join(dir, path))).toMatchObject({ seconds: expect.closeTo(1, 1), audio: true });
    expect(await copyReferenceToMedia(dir, id!, part)).toBe(path);
    await expect(copyReferenceToMedia(dir, id!, { ...part, to: 20 })).rejects.toThrow('range');
    expect((await referenceList(dir)).references[0]!.mediaPath).toBeUndefined();
  }, 60_000);

  it('keeps a video under its hash with what ffmpeg says of it, its cuts, and shows the last added', async () => {
    const dir = await project();
    const list = await addReferences(dir, ffmpeg, [twoShots, short]);
    expect(list.references).toHaveLength(2);
    const [ref, other] = list.references;
    expect(ref).toMatchObject({ name: 'launch-ref.mp4', width: 160, height: 90, fps: 25, audio: true, offset: 0 });
    expect(ref!.id).toMatch(/^[0-9a-f]{16}$/);
    expect(ref!.file).toBe(`${ref!.id}.mp4`);
    expect(ref!.seconds).toBeCloseTo(4, 0);
    expect(ref!.cuts.some((cut) => Math.abs(cut - 2) < 0.1)).toBe(true);
    expect(other).toMatchObject({ name: 'short.mov', audio: false, file: `${other!.id}.mov` });
    expect(list.shown).toBe(other!.id);
    // the list is on disk as it was answered, without anything partial left beside it
    const { taken, ...listed } = list;
    expect(taken).toEqual([ref!.id, other!.id]);
    expect(await referenceList(dir)).toEqual(listed);
    expect(JSON.parse(await readFile(join(dir, '.oms', 'references.json'), 'utf8')).references).toHaveLength(2);
  }, 60_000);

  it('takes the same file once, and shows it again', async () => {
    const dir = await project();
    await addReferences(dir, ffmpeg, [twoShots, short]);
    const copy = join(root, 'renamed.mp4');
    await copyFile(twoShots, copy);
    const list = await addReferences(dir, ffmpeg, [copy]);
    expect(list.references).toHaveLength(2);
    expect(list.shown).toBe(list.references[0]!.id);
  }, 60_000);

  it('refuses what is not a video it reads, and an eleventh reference', async () => {
    const dir = await project();
    await writeFile(join(root, 'notes.txt'), 'words');
    await expect(addReferences(dir, ffmpeg, [join(root, 'notes.txt')])).rejects.toThrow('not a video');
    await writeFile(join(root, 'fake.mp4'), 'not a video at all');
    await expect(addReferences(dir, ffmpeg, [join(root, 'fake.mp4')])).rejects.toThrow('not a video the Studio can read');
    const full = { references: Array.from({ length: MAX_REFERENCES }, (_, i) => ({ id: `${i}`.padStart(16, '0'), name: `${i}.mp4`, file: `${`${i}`.padStart(16, '0')}.mp4`, bytes: 1, seconds: 1, width: 1, height: 1, fps: 1, audio: false, cuts: [], offset: 0 })) };
    await mkdir(join(dir, '.oms'), { recursive: true });
    await writeFile(join(dir, '.oms', 'references.json'), JSON.stringify(full));
    await expect(addReferences(dir, ffmpeg, [short])).rejects.toThrow(`at most ${MAX_REFERENCES}`);
  }, 60_000);

  it('says a reference whose file has gone is missing, and a list it cannot read is broken', async () => {
    const dir = await project();
    const list = await addReferences(dir, ffmpeg, [short]);
    await rm(join(dir, '.oms', 'references', list.references[0]!.file));
    expect((await referenceList(dir)).references[0]).toMatchObject({ missing: true });
    await writeFile(join(dir, '.oms', 'references.json'), '{');
    await expect(referenceList(dir)).rejects.toThrow('references.json could not be read');
    expect(await referenceList(await project())).toEqual({ references: [] });
  }, 60_000);

  it('checks every file before copying any, and keeps those taken before a later one is refused', async () => {
    const dir = await project();
    await writeFile(join(root, 'notes.txt'), 'words');
    await expect(addReferences(dir, ffmpeg, [short, join(root, 'notes.txt')])).rejects.toThrow('not a video');
    expect(await referenceList(dir)).toEqual({ references: [] });
    // the eleventh is refused after those before it are listed, and nothing partial is left
    const nine = { references: Array.from({ length: MAX_REFERENCES - 1 }, (_, i) => ({ id: `${i}`.padStart(16, 'a'), name: `${i}.mp4`, file: `${`${i}`.padStart(16, 'a')}.mp4`, bytes: 1, seconds: 1, width: 1, height: 1, fps: 1, audio: false, cuts: [], offset: 0 })) };
    await mkdir(join(dir, '.oms'), { recursive: true });
    await writeFile(join(dir, '.oms', 'references.json'), JSON.stringify(nine));
    await expect(addReferences(dir, ffmpeg, [short, twoShots])).rejects.toThrow(`at most ${MAX_REFERENCES}`);
    const after = JSON.parse(await readFile(join(dir, '.oms', 'references.json'), 'utf8'));
    expect(after.references.map((r: { name: string }) => r.name)).toContain('short.mov');
    expect((await readdir(join(dir, '.oms', 'references'))).filter((f) => f.endsWith('.partial'))).toEqual([]);
  }, 60_000);

  it('says which files it took, a file it already held among them', async () => {
    const dir = await project();
    const first = await addReferences(dir, ffmpeg, [short]);
    const again = await addReferences(dir, ffmpeg, [short, twoShots]);
    expect(again.taken).toEqual([first.taken[0], expect.any(String)]);
    expect(again.references).toHaveLength(2);
  }, 60_000);

  it('measures a WebM a browser recorded, whose header has no duration', async () => {
    const live = join(root, 'recording.webm');
    await make(['-f', 'lavfi', '-i', 'testsrc=s=160x90:r=25:d=2', '-c:v', 'libvpx', '-live', '1', '-f', 'webm', live]);
    const [ref] = (await addReferences(await project(), ffmpeg, [live])).references;
    expect(ref).toMatchObject({ name: 'recording.webm', width: 160, height: 90 });
    expect(ref!.seconds).toBeCloseTo(2, 0);
  }, 60_000);

  it('never trusts a listed file name with a path', async () => {
    const dir = await project();
    const outside = join(root, 'thesis.txt');
    await writeFile(outside, 'mine');
    const crafted = [
      { id: 'aaaaaaaaaaaaaaaa', name: 'x.mp4', file: '../../thesis.txt', bytes: 1, seconds: 1, width: 1, height: 1, fps: 1, audio: false, cuts: [], offset: 0 },
      { id: 'bbbbbbbbbbbbbbbb', name: 'y.mp4', file: outside, bytes: 1, seconds: 1, width: 1, height: 1, fps: 1, audio: false, cuts: [], offset: 0 },
    ];
    await mkdir(join(dir, '.oms'), { recursive: true });
    await writeFile(join(dir, '.oms', 'references.json'), JSON.stringify({ references: crafted }));
    expect((await referenceList(dir)).references).toEqual([]);
    const trashed: string[] = [];
    await removeReferences(dir, async (file) => void trashed.push(file));
    expect(trashed).toEqual([]);
    expect(await readFile(outside, 'utf8')).toBe('mine');
  });

  it('moves every file to the trash and empties the list', async () => {
    const dir = await project();
    await addReferences(dir, ffmpeg, [twoShots, short]);
    const trashed: string[] = [];
    expect(await removeReferences(dir, async (file) => void trashed.push(file))).toEqual({ references: [] });
    expect(trashed).toHaveLength(2);
    expect(await referenceList(dir)).toEqual({ references: [] });
  }, 60_000);
});

describe('the Reference view', () => {
  it('shows one, keeps each its own offset, and removes one, the shown falling back to the last added', async () => {
    const dir = await project();
    const { references: [a, b] } = await addReferences(dir, ffmpeg, [twoShots, short]);
    expect((await showReference(dir, a!.id)).shown).toBe(a!.id);
    await setReferenceOffset(dir, a!.id, 1.234);
    const list = await setReferenceOffset(dir, b!.id, -99);
    expect(list.references.map((r) => r.offset)).toEqual([1.23, -b!.seconds]);
    await expect(showReference(dir, 'ffffffffffffffff')).rejects.toThrow('no such reference');
    await expect(setReferenceOffset(dir, a!.id, 'soon')).rejects.toThrow('number of seconds');
    const trashed: string[] = [];
    const after = await removeReference(dir, a!.id, async (file) => void trashed.push(file));
    expect(after.references.map((r) => r.id)).toEqual([b!.id]);
    expect(after.shown).toBeUndefined();
    expect(trashed).toEqual([join(dir, '.oms', 'references', a!.file)]);
  }, 60_000);

  it('changes the list one change after another, so the last asked is the one kept', async () => {
    const dir = await project();
    const { references: [ref] } = await addReferences(dir, ffmpeg, [twoShots]);
    await Promise.all([1, 1.2, 1.25, 3].map((s) => setReferenceOffset(dir, ref!.id, s)));
    expect((await referenceList(dir)).references[0]!.offset).toBe(3);
  }, 60_000);

  it('serves a listed reference by id with the byte ranges a video seeks by, and nothing else', async () => {
    const dir = await project();
    const { references: [ref] } = await addReferences(dir, ffmpeg, [twoShots]);
    const whole = await readFile(join(dir, '.oms', 'references', ref!.file));
    const all = await referenceResponse(dir, `/${ref!.id}`, null);
    expect(all.status).toBe(200);
    expect(all.headers.get('accept-ranges')).toBe('bytes');
    expect(Buffer.from(await all.arrayBuffer()).equals(whole)).toBe(true);
    const part = await referenceResponse(dir, `/${ref!.id}`, 'bytes=10-19');
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 10-19/${whole.length}`);
    expect(Buffer.from(await part.arrayBuffer()).equals(whole.subarray(10, 20))).toBe(true);
    const tail = await referenceResponse(dir, `/${ref!.id}`, 'bytes=-5');
    expect(Buffer.from(await tail.arrayBuffer()).equals(whole.subarray(whole.length - 5))).toBe(true);
    expect((await referenceResponse(dir, `/${ref!.id}`, `bytes=${whole.length}-`)).status).toBe(416);
    for (const path of ['/ffffffffffffffff', `/../${ref!.file}`, '/references.json', `/${ref!.file}`])
      expect((await referenceResponse(dir, path, null)).status).toBe(404);
  }, 60_000);
});

describe('studying a reference', () => {
  it('takes frames just after each cut first, then evenly, in order', () => {
    const ref = { seconds: 10, cuts: [2, 5, 9.5] };
    expect(studyTimes(ref, 0, 10, 3)).toEqual([0, 7.25, 9.75]);
    const times = studyTimes(ref, 0, 10, 8);
    expect(times).toHaveLength(8);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times.every((t) => t >= 0 && t <= 9.95)).toBe(true);
    // only cuts inside the range count
    expect(studyTimes(ref, 3, 6, 2)).toEqual([3, 5.1]);
    // the frames beyond the cuts spread over every shot, not the first: three 2 s shots, six frames, two a shot
    const shots = studyTimes({ seconds: 6, cuts: [2, 4] }, 0, 6, 6);
    expect([shots.filter((t) => t < 2).length, shots.filter((t) => t >= 2 && t < 4).length, shots.filter((t) => t >= 4).length]).toEqual([2, 2, 2]);
  });

  it('tiles the frames into one JPEG at most 1280 wide', async () => {
    /** A baseline JPEG's size, from its start-of-frame marker. */
    const size = (jpeg: Buffer) => {
      const at = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
      return { width: jpeg.readUInt16BE(at + 7), height: jpeg.readUInt16BE(at + 5) };
    };
    const five = await contactSheet(ffmpeg, twoShots, [0.5, 1, 2.5, 3, 3.5]);
    expect(five.subarray(0, 2).toString('hex')).toBe('ffd8');
    // four columns of 320-wide frames (16:9, 180 high), two rows, the last short one filled
    expect(size(five)).toEqual({ width: 1280, height: 360 });
    // two frames are larger, at most 480 wide each
    expect(size(await contactSheet(ffmpeg, twoShots, [0.5, 3]))).toEqual({ width: 960, height: 270 });
  }, 60_000);

  it('refuses links outside either storage root and never resolves duplicate names arbitrarily', async () => {
    const dir = await project();
    const path = join(root, 'test.svg');
    await writeFile(path, '<svg/>');
    const [id] = (await addReferences(dir, ffmpeg, [path])).taken;
    await writeFile(path, '<svg>changed</svg>');
    const list = await addReferences(dir, ffmpeg, [path]);
    expect(() => findReference(list, 'test.svg')).toThrow('id');
    expect(findReference(list, id!)?.id).toBe(id);
    const type = process.platform === 'win32' ? 'junction' : 'dir';
    await symlink(root, join(dir, 'media'), type);
    await expect(copyReferenceToMedia(dir, id!)).rejects.toThrow('symbolic link');
    const linked = await project();
    await symlink(root, join(linked, '.oms'), type);
    await expect(addReferences(linked, ffmpeg, [path])).rejects.toThrow('symbolic link');
  });

  it('finds a reference by id or unique name', () => {
    const list = { references: [{ id: 'aaaaaaaaaaaaaaaa', name: 'a.mp4' }, { id: 'bbbbbbbbbbbbbbbb', name: 'b.mp4' }] } as never;
    expect(findReference(list, 'b.mp4')).toMatchObject({ id: 'bbbbbbbbbbbbbbbb' });
    expect(findReference(list, 'aaaaaaaaaaaaaaaa')).toMatchObject({ name: 'a.mp4' });
    expect(findReference(list, 'c.mp4')).toBeUndefined();
  });
});

describe("a film and the project's references", () => {
  it('refuses a reference copied out of .oms/, and keeps other clips', async () => {
    const dir = await project();
    await addReferences(dir, ffmpeg, [twoShots]);
    await mkdir(join(dir, 'media'));
    await copyFile(twoShots, join(dir, 'media', 'clip.mp4'));
    await copyFile(short, join(dir, 'media', 'mine.mov'));
    await writeFile(join(dir, 'film.tsx'), "import clip from './media/clip.mp4';\nexport default function Main() { return clip; }\n");
    const refused = await buildFilmOnce(dir, join(dir, 'out'));
    expect(refused).toMatchObject({ ok: false, errors: [expect.stringContaining('a copy of the reference video launch-ref.mp4')] });
    expect(refused.errors[0]).not.toContain(STATE_IMPORT_ERROR);
    const ref = (await referenceList(dir)).references[0]!;
    expect(await copyReferenceToMedia(dir, ref.id)).toBe('media/clip.mp4');
    expect(await buildFilmOnce(dir, join(dir, 'out'))).toMatchObject({ ok: true });
    await copyFile(twoShots, join(dir, 'media', 'another.mp4'));
    expect(await copyReferenceToMedia(dir, ref.id)).toBe('media/clip.mp4');
    await writeFile(join(dir, 'film.tsx'), "import clip from './media/another.mp4';\nexport default function Main() { return clip; }\n");
    expect(await buildFilmOnce(dir, join(dir, 'out'))).toMatchObject({ ok: false, errors: [expect.stringContaining('a copy of the reference video')] });
    await writeFile(join(dir, 'film.tsx'), "import clip from './media/mine.mov';\nexport default function Main() { return clip; }\n");
    expect(await buildFilmOnce(dir, join(dir, 'out'))).toMatchObject({ ok: true });
    // a list it cannot read stops the build rather than letting a copy through
    await writeFile(join(dir, '.oms', 'references.json'), '{');
    expect(await buildFilmOnce(dir, join(dir, 'out'))).toMatchObject({ ok: false, errors: [expect.stringContaining('references.json could not be read')] });
  }, 60_000);
});
