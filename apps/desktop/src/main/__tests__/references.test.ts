import ffmpegStatic from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MAX_REFERENCES, addReferences, contactSheet, findReference, referenceList, removeReferences, studyTimes } from '../references';
import { STATE_IMPORT_ERROR, buildFilmOnce } from '../film/film';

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
    expect(await referenceList(dir)).toEqual(list);
    expect(JSON.parse(await readFile(join(dir, '.motion-studio', 'references.json'), 'utf8')).references).toHaveLength(2);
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
    const full = { references: Array.from({ length: MAX_REFERENCES }, (_, i) => ({ id: `${i}`.padStart(16, '0'), name: `${i}.mp4`, file: `${i}.mp4`, bytes: 1, seconds: 1, width: 1, height: 1, fps: 1, audio: false, cuts: [], offset: 0 })) };
    await mkdir(join(dir, '.motion-studio'), { recursive: true });
    await writeFile(join(dir, '.motion-studio', 'references.json'), JSON.stringify(full));
    await expect(addReferences(dir, ffmpeg, [short])).rejects.toThrow(`at most ${MAX_REFERENCES}`);
  }, 60_000);

  it('says a reference whose file has gone is missing, and a list it cannot read is broken', async () => {
    const dir = await project();
    const list = await addReferences(dir, ffmpeg, [short]);
    await rm(join(dir, '.motion-studio', 'references', list.references[0]!.file));
    expect((await referenceList(dir)).references[0]).toMatchObject({ missing: true });
    await writeFile(join(dir, '.motion-studio', 'references.json'), '{');
    await expect(referenceList(dir)).rejects.toThrow('references.json could not be read');
    expect(await referenceList(await project())).toEqual({ references: [] });
  }, 60_000);

  it('moves every file to the trash and empties the list', async () => {
    const dir = await project();
    await addReferences(dir, ffmpeg, [twoShots, short]);
    const trashed: string[] = [];
    expect(await removeReferences(dir, async (file) => void trashed.push(file))).toEqual({ references: [] });
    expect(trashed).toHaveLength(2);
    expect(await referenceList(dir)).toEqual({ references: [] });
  }, 60_000);
});

describe('studying a reference', () => {
  it('takes frames just after each cut first, then evenly, in order', () => {
    const ref = { seconds: 10, cuts: [2, 5, 9.5] };
    expect(studyTimes(ref, 0, 10, 3)).toEqual([0, 2.1, 5.1]);
    const times = studyTimes(ref, 0, 10, 8);
    expect(times).toHaveLength(8);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times.every((t) => t >= 0 && t <= 9.95)).toBe(true);
    // only cuts inside the range count
    expect(studyTimes(ref, 3, 6, 2)).toEqual([3, 5.1]);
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

  it('finds a reference by its name, then by its id', () => {
    const list = { references: [{ id: 'aaaaaaaaaaaaaaaa', name: 'a.mp4' }, { id: 'bbbbbbbbbbbbbbbb', name: 'b.mp4' }] } as never;
    expect(findReference(list, 'b.mp4')).toMatchObject({ id: 'bbbbbbbbbbbbbbbb' });
    expect(findReference(list, 'aaaaaaaaaaaaaaaa')).toMatchObject({ name: 'a.mp4' });
    expect(findReference(list, 'c.mp4')).toBeUndefined();
  });
});

describe("a film and the project's references", () => {
  it('refuses a reference copied out of .motion-studio/, and keeps other clips', async () => {
    const dir = await project();
    await addReferences(dir, ffmpeg, [twoShots]);
    await mkdir(join(dir, 'media'));
    await copyFile(twoShots, join(dir, 'media', 'clip.mp4'));
    await copyFile(short, join(dir, 'media', 'mine.mov'));
    await writeFile(join(dir, 'film.tsx'), "import clip from './media/clip.mp4';\nexport default function Main() { return clip; }\n");
    const refused = await buildFilmOnce(dir, join(dir, 'out'));
    expect(refused).toMatchObject({ ok: false, errors: [expect.stringContaining('a copy of the reference video launch-ref.mp4')] });
    expect(refused.errors[0]).not.toContain(STATE_IMPORT_ERROR);
    await writeFile(join(dir, 'film.tsx'), "import clip from './media/mine.mov';\nexport default function Main() { return clip; }\n");
    expect(await buildFilmOnce(dir, join(dir, 'out'))).toMatchObject({ ok: true });
  }, 60_000);
});
