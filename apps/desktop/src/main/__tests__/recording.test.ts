import ffmpegStatic from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FilmInfo } from '../../shared/preview';
import type { PluginHost } from '../plugins/bridge';
import { type CleanOptions, alignLines, captionWords, clipTime, discardTake, fillLines, fillerOf, heardFillers, languageOf, lineTakes, measureRoom, planCuts, readCleaning, readFill, readTakes, recordingNotes, recordFilmTake, recordTake, restoreCut, setCleaning, silencesFrom, silencesIn, speechSpan, takeAudio, takeExtension, takeSeconds, useTake, voiceClips, voiceRecording, voicedGaps } from '../recording';
import type { Speech, VoiceSetup, Word } from '../voice';


const ffmpeg = ffmpegStatic as unknown as string;
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-recording-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

/** Words heard a character at a time, as MiniMax gives Chinese, from `at`, each `step` long. */
const heardAt = (text: string, at: number, step = 0.25): Word[] =>
  [...text].filter((c) => /[\p{L}\p{N}]/u.test(c)).map((c, i) => ({ text: c, start: at + i * step, end: at + (i + 1) * step }));

describe('captionWords', () => {
  it('makes each unspaced character a word, each run of letters one, and keeps marks with the word before', () => {
    expect(captionWords('潮汐，来自月球。').map((w) => w.text)).toEqual(['潮', '汐，', '来', '自', '月', '球。']);
    expect(captionWords('Tides come twice, a day.').map((w) => w.text)).toEqual(['Tides', 'come', 'twice,', 'a', 'day.']);
    expect(captionWords('“为什么”有 2 次？').map((w) => [w.text, w.spoken.join('')])).toEqual([['“为', '为'], ['什', '什'], ['么”', '么'], ['有', '有'], ['2', '2'], ['次？', '次']]);
  });

  it('says which language a script is in', () => {
    expect(['潮汐是怎么来的', 'Why tides', 'しお', '조수'].map(languageOf)).toEqual(['zh', 'en', 'ja', 'ko']);
  });
});

describe('alignLines', () => {
  const lines = [
    { id: 'a', text: '潮汐是怎么来的？' },
    { id: 'b', text: '答案在月球。' },
  ];

  it('finds each line where it was read, its words timed by the characters heard for them', () => {
    const heard = [...heardAt('潮汐是怎么来的', 0.5), ...heardAt('答案在月球', 3)];
    const [a, b] = alignLines(lines, heard);
    expect(a).toMatchObject({ id: 'a', start: 0.5, end: 2.25, heard: 1, said: '潮汐是怎么来的' });
    expect(a!.words.at(-1)).toEqual({ text: '的？', start: 2, end: 2.25 });
    expect(b).toMatchObject({ start: 3, end: 4.25, heard: 1 });
  });

  it('keeps a line read with a word changed, and with a pause filled, where it was read', () => {
    const heard = [...heardAt('潮汐是怎样来的', 0), ...heardAt('嗯', 2), ...heardAt('答案在月球', 3)];
    const [a, b] = alignLines(lines, heard);
    expect(a!.heard).toBeCloseTo(6 / 7);
    expect(a!.words[4]).toEqual({ text: '么', start: 1, end: 1.25 }); // heard as 样, at its time
    expect(b).toMatchObject({ start: 3, heard: 1 });
  });

  it('says each stretch read otherwise, and the words said between lines that no line holds', () => {
    const heard = [...heardAt('潮汐是怎样来的', 0), ...heardAt('嗯', 2), ...heardAt('答案嗯在月球', 3)];
    const [a, b] = alignLines(lines, heard);
    expect(a!.changes).toEqual([{ written: '么', heard: '样' }]);
    expect(a!.after).toEqual({ text: '嗯', at: 2 });
    expect(b!.before).toEqual({ text: '嗯', at: 2 });
    // A word said inside a line is a change of that line, not an aside; it is still heard in full as written.
    expect(b).toMatchObject({ heard: 1, changes: [{ written: '', heard: '嗯' }], after: null });
    expect(alignLines(lines, [...heardAt('潮汐是怎么来的', 0), ...heardAt('答案在月球', 3)]).flatMap((fit) => fit.changes)).toEqual([]);
  });

  it('spells what was said between English lines with its blanks', () => {
    const heard: Word[] = [
      { text: 'Tides', start: 0, end: 0.4 },
      { text: 'uh,', start: 0.6, end: 0.8 },
      { text: 'well', start: 0.8, end: 1 },
      { text: 'Moon', start: 1.2, end: 1.6 },
    ];
    const [tides, moon] = alignLines([{ id: 't', text: 'Tides.' }, { id: 'm', text: 'Moon.' }], heard);
    expect(tides!.after).toEqual({ text: 'uh well', at: 0.6 });
    expect(moon!.changes).toEqual([]);
  });

  it('says a line left out as not heard, and times its words between its neighbours', () => {
    const heard = [...heardAt('潮汐是怎么来的', 0), ...heardAt('海水涨了', 3)];
    const [, b] = alignLines([...lines, { id: 'c', text: '海水涨了。' }], heard).slice(1);
    expect(b).toMatchObject({ id: 'c', heard: 1 });
    const [, missing] = alignLines([...lines, { id: 'c', text: '海水涨了。' }], heard);
    expect(missing!.heard).toBe(0);
    expect(missing!.start).toBeGreaterThanOrEqual(1.75);
    expect(missing!.end).toBeLessThanOrEqual(3);
  });

  it('matches English by its letters, whatever the case and marks', () => {
    const heard: Word[] = [
      { text: 'Tides', start: 0, end: 0.4 },
      { text: 'come', start: 0.4, end: 0.7 },
      { text: 'twice', start: 0.7, end: 1.1 },
    ];
    const [line] = alignLines([{ id: 'x', text: 'Tides come twice!' }], heard);
    expect(line!.words).toEqual([
      { text: 'Tides', start: 0, end: 0.4 },
      { text: 'come', start: 0.4, end: 0.7 },
      { text: 'twice!', start: 0.7, end: 1.1 },
    ]);
  });
});

/**
 * A host whose transcriber hears what `answer` gives, as MiniMax's segments, and keeps what it was asked. The plugins'
 * own reading of each provider's answer is tested beside them (plugins/voice/__tests__/).
 */
function io(answer: () => { segments: Word[] }) {
  const asked: { method: string; key: string }[] = [];
  const via: PluginHost = {
    call: async (_plugin, method, _args, key) => {
      asked.push({ method, key });
      return answer().segments.filter((w) => w.text.trim());
    },
  };
  return { asked, io: via };
}

describe('voiceRecording', () => {
  /** A take of `seconds` of tone, as a WAV the transcriber is said to have heard. */
  async function take(seconds: number): Promise<string> {
    const file = join(dir, 'take.wav');
    const rate = 16000;
    const pcm = Buffer.alloc(seconds * rate * 2);
    for (let i = 0; i < seconds * rate; i++) pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 330 * i) / rate) * 6000), i * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0);
    head.writeUInt32LE(36 + pcm.length, 4);
    head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20);
    head.writeUInt16LE(1, 22);
    head.writeUInt32LE(rate, 24);
    head.writeUInt32LE(rate * 2, 28);
    head.writeUInt16LE(2, 32);
    head.writeUInt16LE(16, 34);
    head.write('data', 36);
    head.writeUInt32LE(pcm.length, 40);
    await writeFile(file, Buffer.concat([head, pcm]));
    return file;
  }

  const film = (voice: string | null): Pick<FilmInfo, 'scenes' | 'voice'> => ({
    voice,
    scenes: [{ id: 's', start: 0, duration: 6, layers: [], lines: [{ id: 'a', text: '潮汐是怎么来的？', start: 0, end: 3 }, { id: 'b', text: '答案在月球。', start: 3, end: 6 }] }],
  });

  const cleaning = { cleaning: { pauses: true, fillers: true, denoise: false } };

  it('keeps the recording whole, makes each line’s stretch its take and clip, its words the script’s own, and asks the provider once', async () => {
    const file = await take(6);
    const heard = { segments: [...heardAt('潮汐是怎么来的', 0.5), ...heardAt('答案在月球', 3)] };
    const minimax = io(() => heard);
    const cache = join(dir, 'cache');
    const project = join(dir, 'project');
    const done = await voiceRecording(project, film('recording:take'), file, { kind: 'minimax', key: 'k', region: 'china' }, ffmpeg, cache, cleaning, () => {}, minimax.io);
    expect(done).toMatchObject({ failed: [], heard: 1, transcriber: 'minimax', cached: false, changed: [], asides: [] });
    expect(done.lines.map((line) => [line.line, line.heard])).toEqual([['a', 1], ['b', 1]]);
    // The recording kept as it came, beside each line's take.
    const kept = await readdir(join(project, '.oms', 'takes'));
    expect(kept.filter((f) => f.endsWith('.wav'))).toHaveLength(3);
    const takes = await readTakes(project);
    expect(Object.keys(takes.lines)).toEqual(['a', 'b']);
    const lines = JSON.parse(await readFile(join(project, 'voice', 'lines.json'), 'utf8')) as { voice: string; lines: Record<string, string> };
    expect(lines.voice).toBe('recording:take');
    const clip = JSON.parse(await readFile(join(project, 'voice', `${lines.lines.a}.json`), 'utf8'));
    expect(clip).toMatchObject({ text: '潮汐是怎么来的？', voice: 'recording:take', take: takes.lines.a!.chosen });
    // Cut from 0.12 s before its first word: its words start 0.12 s in.
    expect(clip.words[0]).toEqual({ text: '潮', start: 0.12, end: 0.37 });
    expect(clip.words.map((w: { text: string }) => w.text).join('')).toBe('潮汐是怎么来的？');
    expect(clip.seconds).toBeGreaterThan(1.8);
    const again = await voiceRecording(project, film('recording:take'), file, { kind: 'minimax', key: 'k', region: 'china' }, ffmpeg, cache, cleaning, () => {}, minimax.io);
    expect(minimax.asked).toHaveLength(1);
    expect(again.cached).toBe(true);
    expect((await readTakes(project)).lines.a!.takes).toHaveLength(1);
  }, 60_000);

  it('cuts a take with a word changed and a filler said between lines, and says both', async () => {
    const file = await take(6);
    const heard = io(() => ({ segments: [...heardAt('潮汐是怎样来的', 0.5), ...heardAt('嗯', 2.4), ...heardAt('答案在月球', 3)] }));
    const project = join(dir, 'project');
    const done = await voiceRecording(project, film('recording:take'), file, { kind: 'minimax', key: 'k' }, ffmpeg, join(dir, 'cache'), cleaning, () => {}, heard.io);
    expect(done).toMatchObject({ failed: [], changed: [{ id: 'a', changes: [{ written: '么', heard: '样' }] }], asides: [{ text: '嗯', at: 2.4 }] });
    // The filler at the end of a's stretch is cut by the cleaning.
    expect(done.lines[0]!.cuts.some((cut) => cut.kind === 'filler' && cut.heard === '嗯')).toBe(true);
    // The caption keeps the written word, at the time the changed one was said.
    const lines = JSON.parse(await readFile(join(project, 'voice', 'lines.json'), 'utf8')) as { lines: Record<string, string> };
    const clip = JSON.parse(await readFile(join(project, 'voice', `${lines.lines.a}.json`), 'utf8'));
    expect(clip.words.map((w: { text: string }) => w.text).join('')).toBe('潮汐是怎么来的？');
  }, 60_000);

  it('cuts the lines heard and lists one not heard with what was heard there, its clip left as it was', async () => {
    const file = await take(6);
    const heard = io(() => ({ segments: [...heardAt('潮汐是怎么来的', 0.5), ...heardAt('今天天气很好', 3)] }));
    const project = join(dir, 'project');
    const done = await voiceRecording(project, film('recording:take'), file, { kind: 'minimax', key: 'k' }, ffmpeg, join(dir, 'cache'), cleaning, () => {}, heard.io);
    expect(done.lines.map((line) => line.line)).toEqual(['a']);
    expect(done.failed).toEqual([{ line: 'b', reason: expect.stringContaining('今天天气很好') }]);
    const lines = JSON.parse(await readFile(join(project, 'voice', 'lines.json'), 'utf8')) as { lines: Record<string, string> };
    expect(Object.keys(lines.lines)).toEqual(['a']);
  }, 60_000);

  it('refuses a recording that reads none of the lines, a kind it cannot be, and a film whose voice is not a recording', async () => {
    const file = await take(2);
    const heard = io(() => ({ segments: heardAt('今天天气很好', 0.2) }));
    await expect(voiceRecording(join(dir, 'p'), film('recording:take'), file, { kind: 'minimax', key: 'k' }, ffmpeg, join(dir, 'cache'), cleaning, () => {}, heard.io)).rejects.toThrow('None of the film');
    await writeFile(join(dir, 'take.txt'), 'x');
    await expect(voiceRecording(join(dir, 'p'), film('recording:take'), join(dir, 'take.txt'), { kind: 'minimax', key: 'k' }, ffmpeg, dir, cleaning)).rejects.toThrow('not take.txt');
    await expect(voiceRecording(dir, film('minimax:x'), 'take.wav', { kind: 'minimax', key: 'k' }, ffmpeg, dir, cleaning)).rejects.toThrow('voice="recording:me" instead of "minimax:x"');
  }, 60_000);
});

describe('voiceClips', () => {
  const film = (voice: string | null): Pick<FilmInfo, 'scenes' | 'voice'> => ({
    voice,
    scenes: [{ id: 's', start: 0, duration: 6, layers: [], lines: [{ id: 'a', text: 'Four new models.', start: 0, end: 3 }, { id: 'b', text: 'In six days.', start: 3, end: 6 }] }],
  });
  /** `seconds` of tone as a WAV clip at `file`. */
  async function tone(file: string, seconds: number): Promise<void> {
    const rate = 16000;
    const pcm = Buffer.alloc(seconds * rate * 2);
    for (let i = 0; i < seconds * rate; i++) pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 330 * i) / rate) * 6000), i * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0);
    head.writeUInt32LE(36 + pcm.length, 4);
    head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20);
    head.writeUInt16LE(1, 22);
    head.writeUInt32LE(rate, 24);
    head.writeUInt32LE(rate * 2, 28);
    head.writeUInt16LE(2, 32);
    head.writeUInt16LE(16, 34);
    head.write('data', 36);
    head.writeUInt32LE(pcm.length, 40);
    await writeFile(file, Buffer.concat([head, pcm]));
  }

  const cleaning: CleanOptions = { cleaning: { pauses: true, fillers: true, denoise: false }, hear: null };

  it('makes each line\'s own clip its take and cleans it into voice/, its words timed by their share of its characters', async () => {
    const clips = join(dir, 'clips');
    const project = join(dir, 'project');
    await rm(clips, { recursive: true, force: true });
    await mkdir(clips, { recursive: true });
    await tone(join(clips, 'a.wav'), 2);
    await tone(join(clips, 'b.wav'), 1);
    const done = await voiceClips(project, film('recording:weekly'), clips, ffmpeg, cleaning);
    expect(done).toMatchObject({ failed: [], missing: [] });
    expect(done.lines.map((line) => line.line)).toEqual(['a', 'b']);
    expect(done.lines[0]!.seconds).toBeGreaterThan(1.9);
    const lines = JSON.parse(await readFile(join(project, 'voice', 'lines.json'), 'utf8')) as { voice: string; lines: Record<string, string> };
    expect(lines.voice).toBe('recording:weekly');
    const a = JSON.parse(await readFile(join(project, 'voice', `${lines.lines.a}.json`), 'utf8'));
    expect(a.text).toBe('Four new models.');
    expect(a.words.map((w: { text: string }) => w.text)).toEqual(['Four', 'new', 'models.']);
    expect(a.words[0].start).toBe(0);
    expect(a.words.at(-1).end).toBeCloseTo(a.seconds, 2);
    expect(Object.keys((await readTakes(project)).lines)).toEqual(['a', 'b']);
    // A clip already taken is the same take, cut again from nothing.
    const before = (await readdir(join(project, 'voice'))).sort();
    expect(await voiceClips(project, film('recording:weekly'), clips, ffmpeg, cleaning)).toEqual(done);
    expect((await readdir(join(project, 'voice'))).sort()).toEqual(before);
    expect((await readTakes(project)).lines.a!.takes).toHaveLength(1);
  });

  it('lists the lines without a clip, and refuses a folder with none and a film whose voice is not a recording', async () => {
    const clips = join(dir, 'clips');
    await rm(clips, { recursive: true, force: true });
    await mkdir(clips, { recursive: true });
    await expect(voiceClips(join(dir, 'p'), film('recording:weekly'), clips, ffmpeg, cleaning)).rejects.toThrow('No clip in');
    await tone(join(clips, 'a.wav'), 1);
    const done = await voiceClips(join(dir, 'p'), film('recording:weekly'), clips, ffmpeg, cleaning);
    expect(done.lines.map((line) => line.line)).toEqual(['a']);
    expect(done.failed).toEqual([]);
    expect(done.missing).toEqual(['b']);
    await expect(voiceClips(join(dir, 'p'), film('minimax:x'), clips, ffmpeg, cleaning)).rejects.toThrow('voice="recording:me" instead of "minimax:x"');
  });
});

describe('fillers', () => {
  const w = (text: string, start: number, end: number): Word => ({ text, start, end });

  it('knows a filler by its sound, drawn out or not, in Chinese and English, and nothing in a language with no list', () => {
    expect(['嗯', '嗯嗯', '呃，', '额', '啊'].map((x) => fillerOf(x, 'zh'))).toEqual(['嗯', '嗯嗯', '呃', '额', '啊']);
    expect(['Um,', 'uhh', 'erm', 'Hmm', 'mhm'].map((x) => fillerOf(x, 'en'))).toEqual(['um', 'uhh', 'erm', 'hmm', 'mhm']);
    expect(['热', '嗯好'].map((x) => fillerOf(x, 'zh'))).toEqual([null, null]);
    expect(['umbrella', 'her', 'a', 'm'].map((x) => fillerOf(x, 'en'))).toEqual([null, null, null, null]);
    expect(fillerOf('えー', 'ja')).toBeNull();
  });

  it('cuts each filler heard that the line does not write, and keeps as many as it writes', () => {
    const heard = [w('嗯', 0, 0.3), w('热', 0.4, 0.6), w('量', 0.6, 0.8), w('呃', 1.0, 1.2), w('走', 1.3, 1.5), w('嗯', 1.6, 1.8)];
    expect(heardFillers('热量走。', heard, 'zh')).toEqual([
      { start: 0, end: 0.3, heard: '嗯' },
      { start: 1.0, end: 1.2, heard: '呃' },
      { start: 1.6, end: 1.8, heard: '嗯' },
    ]);
    expect(heardFillers('嗯，热量走。', heard, 'zh').map((c) => c.start)).toEqual([1.0, 1.6]);
    expect(heardFillers('So, um, heat moves.', [w('So', 0, 0.2), w('um', 0.3, 0.5), w('uh', 0.6, 0.8), w('heat', 0.9, 1.1)], 'en')).toEqual([{ start: 0.6, end: 0.8, heard: 'uh' }]);
  });

  it('takes the voice in a gap between words for a filler, and leaves the silence of a pause', () => {
    const heard = [w('heat', 0, 0.4), w('moves', 1.0, 1.4), w('down', 2.4, 2.8), w('slowly', 4.0, 4.4)];
    // 0.4–1.0 holds no silence: a filler the transcriber left out. 1.4–2.4 is a pause with a breath of noise in it.
    // 2.8–4.0 is a filler (2.8–3.3) and then a pause: "嗯……然后".
    const silences = [{ start: 1.45, end: 1.85 }, { start: 1.9, end: 2.35 }, { start: 3.3, end: 3.95 }];
    expect(voicedGaps(heard, silences)).toEqual([
      { start: 0.43, end: 0.97, heard: '' },
      { start: 2.83, end: 3.27, heard: '' },
    ]);
    expect(voicedGaps([w('a', 0, 0.2), w('b', 0.4, 0.6)], [])).toEqual([]);
  });

  it('reads ffmpeg silencedetect, a silence open at the end ending there', () => {
    const log = '[silencedetect @ 0x1] silence_start: -0.002\n[silencedetect @ 0x1] silence_end: 0.51 | silence_duration: 0.51\nsize=N/A\n[silencedetect @ 0x1] silence_start: 2.4\n';
    expect(silencesFrom(log, 3)).toEqual([{ start: 0, end: 0.51 }, { start: 2.4, end: 3 }]);
  });

  it('hears the silences in a real take', async () => {
    const take = join(dir, 'take.wav');
    // 0.5 s of silence, 1 s of tone, 0.6 s of silence.
    await new Promise<void>((done, fail) =>
      execFile(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=0.5', '-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=1', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=0.6',
        '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1', take], (e) => (e ? fail(e) : done())),
    );
    const silences = await silencesIn(ffmpeg, take, 2.1);
    expect(silences).toHaveLength(2);
    expect(silences[0]!.start).toBe(0);
    expect(silences[0]!.end).toBeCloseTo(0.5, 1);
    expect(silences[1]!.start).toBeCloseTo(1.5, 1);
  });
});

describe('a take of a line', () => {
  const film = (voice: string | null): Pick<FilmInfo, 'scenes' | 'voice'> => ({
    voice,
    scenes: [{ id: 's', start: 0, duration: 6, layers: [], lines: [{ id: 'a', text: '潮汐是怎么来的？', start: 0, end: 3 }, { id: 'b', text: '答案在月球。', start: 3, end: 6 }] }],
  });
  /** No transcriber, and the cleaning's defaults. */
  const plain: CleanOptions = { cleaning: { pauses: true, fillers: true, denoise: false }, hear: null };
  /** A take as a microphone gives one: `lead` s of silence, `tone` s of sound, `tail` s of silence. */
  const takeOf = async (lead: number, tone: number, tail: number): Promise<Uint8Array> => {
    const file = join(dir, `take-${lead}-${tone}-${tail}.wav`);
    const sound = tone ? ['-f', 'lavfi', '-i', `sine=f=220:r=48000:d=${tone}`] : ['-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono:d=0.1`];
    await new Promise<void>((done, fail) =>
      execFile(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono:d=${lead}`, ...sound, '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono:d=${tail}`,
        '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1', '-ac', '1', file], (e) => (e ? fail(e) : done())),
    );
    return new Uint8Array(await readFile(file));
  };

  it('keeps the raw take, makes it the line\'s clip cut to its speech, and leaves the other lines', async () => {
    await mkdir(join(dir, 'voice'), { recursive: true });
    await writeFile(join(dir, 'voice', 'lines.json'), JSON.stringify({ voice: 'recording:me', lines: { b: 'kept' } }));
    await writeFile(join(dir, 'voice', 'kept.json'), '{}');
    await writeFile(join(dir, 'voice', 'kept.mp3'), '');
    const audio = await takeOf(0.8, 1, 1);
    const done = await recordTake(dir, film('recording:me'), 'a', audio, 'audio/wav', ffmpeg, plain, () => new Date('2026-12-14T10:00:00Z'));
    expect(done.line).toBe('a');
    // The tone with 0.12 s before it and 0.2 s after.
    expect(done.seconds).toBeGreaterThan(1.2);
    expect(done.seconds).toBeLessThan(1.45);

    const raw = await readFile(join(dir, '.oms', 'takes', `${done.take}.wav`));
    expect(new Uint8Array(raw)).toEqual(audio);
    const takes = await readTakes(dir);
    expect(takes.lines.a).toEqual({ chosen: done.take, takes: [{ hash: done.take, ext: 'wav', at: '2026-12-14T10:00:00.000Z', seconds: 2.8, text: '潮汐是怎么来的？' }] });
    const lines = JSON.parse(await readFile(join(dir, 'voice', 'lines.json'), 'utf8')) as { voice: string; lines: Record<string, string> };
    expect(lines.voice).toBe('recording:me');
    expect(lines.lines.b).toBe('kept');
    const clip = JSON.parse(await readFile(join(dir, 'voice', `${lines.lines.a}.json`), 'utf8')) as { text: string; voice: string };
    expect(clip).toMatchObject({ text: '潮汐是怎么来的？', voice: 'recording:me' });

    // The same take again is the same take, listed once.
    await recordTake(dir, film('recording:me'), 'a', audio, 'audio/wav', ffmpeg, plain);
    expect((await readTakes(dir)).lines.a!.takes).toHaveLength(1);
  });

  it('fills only the lines with no take of their words, by the clone, until a take replaces the fill', async () => {
    const take = await takeOf(0.3, 1, 0.3);
    const notes = (f: Pick<FilmInfo, 'scenes' | 'voice'>) => recordingNotes(dir, f, 'Record them', 'fill them');
    expect(await notes(film('recording:me'))).toEqual(['Not yet recorded: "潮汐是怎么来的？" "答案在月球。". Record them; fill them.']);
    await recordTake(dir, film('recording:me'), 'a', take, 'audio/wav', ffmpeg, plain);
    const said: string[] = [];
    const speech = async (_setup: VoiceSetup, voice: string, text: string): Promise<Speech> => {
      said.push(`${voice}: ${text}`);
      return { audio: Buffer.from(await takeOf(0.1, 1, 0.1)), words: [{ text, start: 0.1, end: 1 }] };
    };
    const setupFor = async (kind: string) => ({ kind, key: 'k' });
    const fill = (approved: boolean) => fillLines(dir, film('recording:me'), 'all', 'minimax:omsabc12345', setupFor, ffmpeg, undefined, speech, {
      lines: 'all', confirm: async (plan) => {
        expect(plan).toEqual({ voice: 'minimax:omsabc12345', lines: [{ id: 'b', text: '答案在月球。' }], characters: 6 });
        return approved;
      },
    });
    const previous = await readFill(dir);
    await expect(fill(false)).rejects.toThrow('not approved');
    expect(await readFill(dir)).toBe(previous);
    expect(said).toEqual([]);
    const filled = await fill(true);
    expect(said).toEqual(['omsabc12345: 答案在月球。']);
    expect(filled).toMatchObject({ spoken: 1, kept: 0, recorded: 1 });
    const lines = JSON.parse(await readFile(join(dir, 'voice', 'lines.json'), 'utf8')) as { lines: Record<string, string> };
    const clip = JSON.parse(await readFile(join(dir, 'voice', `${lines.lines.b}.json`), 'utf8'));
    expect(clip).toMatchObject({ text: '答案在月球。', voice: 'recording:me', by: 'minimax:omsabc12345' });
    expect(JSON.parse(await readFile(join(dir, '.oms', 'voice.json'), 'utf8')).fill).toBe('minimax:omsabc12345');
    expect(await readFill(dir)).toBe('minimax:omsabc12345');
    expect((await lineTakes(dir, film('recording:me'))).find((l) => l.line === 'b')).toMatchObject({ filled: 'minimax:omsabc12345', takes: [] });
    expect(await notes(film('recording:me'))).toEqual(['Filled by a clone, not recorded: "答案在月球。" (minimax:omsabc12345). A take recorded later replaces each.']);
    // A line reworded since its take is named, and a film in a provider's voice has no such notes.
    const reworded = film('recording:me');
    reworded.scenes[0]!.lines[0]!.text = '潮汐从哪里来？';
    expect((await notes(reworded))[0]).toBe('Reworded since their take: "潮汐从哪里来？". Record them; fill them.');
    expect(await notes(film('minimax:x'))).toEqual([]);

    // The same fill again is kept, not spoken twice.
    expect(await fillLines(dir, film('recording:me'), ['b'], 'minimax:omsabc12345', setupFor, ffmpeg, () => {}, speech)).toMatchObject({ spoken: 0, kept: 1, recorded: 0 });
    // A take recorded later replaces the fill, whose clip goes.
    const fillKey = lines.lines.b!;
    await recordTake(dir, film('recording:me'), 'b', take, 'audio/wav', ffmpeg, plain);
    const after = JSON.parse(await readFile(join(dir, 'voice', 'lines.json'), 'utf8')) as { lines: Record<string, string> };
    expect(after.lines.b).not.toBe(fillKey);
    expect(await readdir(join(dir, 'voice'))).not.toContain(`${fillKey}.mp3`);
    expect((await lineTakes(dir, film('recording:me'))).find((l) => l.line === 'b')!.filled).toBeUndefined();
    await expect(fillLines(dir, film('minimax:x'), 'all', 'minimax:omsabc12345', setupFor, ffmpeg)).rejects.toThrow(/recording:me/);
  });

  it('refuses a take it cannot use, saying why, and writes nothing for it', async () => {
    const audio = await takeOf(0.3, 0.5, 0.3);
    await expect(recordTake(dir, film('minimax:x'), 'a', audio, 'audio/wav', ffmpeg, plain)).rejects.toThrow(/recording:me/);
    await expect(recordTake(dir, film('recording:me'), 'z', audio, 'audio/wav', ffmpeg, plain)).rejects.toThrow(/does not have/);
    await expect(recordTake(dir, film('recording:me'), 'a', new Uint8Array(), 'audio/wav', ffmpeg, plain)).rejects.toThrow(/no sound/);
    await expect(recordTake(dir, film('recording:me'), 'a', audio, 'video/mp4', ffmpeg, plain)).rejects.toThrow(/not video\/mp4/);
    await expect(readdir(join(dir, '.oms'))).rejects.toThrow();
    await expect(recordTake(dir, film('recording:me'), 'a', await takeOf(0.5, 0, 0.5), 'audio/wav', ffmpeg, plain)).rejects.toThrow(/silent/);
    expect((await readTakes(dir)).lines).toEqual({});
  });

  it('measures a recorder\'s WebM, whose header holds no length, as far as it decodes', async () => {
    // ffmpeg writing WebM to a pipe cannot go back to write its length, as MediaRecorder cannot.
    const webm = await new Promise<Buffer>((done, fail) =>
      execFile(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=1.5', '-c:a', 'libopus', '-f', 'webm', '-'], { encoding: 'buffer', maxBuffer: 1 << 24 },
        (e, out) => (e ? fail(e) : done(out))),
    );
    const file = join(dir, 'take.webm');
    await writeFile(file, webm);
    expect(await takeSeconds(ffmpeg, file)).toBeCloseTo(1.5, 1);
    await writeFile(join(dir, 'noise.webm'), 'not a take');
    await expect(takeSeconds(ffmpeg, join(dir, 'noise.webm'))).rejects.toThrow(/no sound ffmpeg can read/);
  });

  it('names a take by what MediaRecorder says it is', () => {
    expect(takeExtension('audio/webm;codecs=opus')).toBe('webm');
    expect(takeExtension('audio/mp4')).toBe('m4a');
    expect(() => takeExtension(undefined)).toThrow(/not nothing/);
  });

  it('finds the speech in a take a little wide of it, or none in silence', () => {
    expect(speechSpan([{ start: 0, end: 0.8 }, { start: 1.8, end: 2.8 }], 2.8)).toEqual([0.68, 2]);
    expect(speechSpan([], 1.5)).toEqual([0, 1.5]);
    expect(speechSpan([{ start: 0, end: 1.5 }], 1.5)).toBeNull();
  });
});

describe('a room measured', () => {
  const room = async (filter: string): Promise<Uint8Array> => {
    const file = join(dir, `room-${Math.random().toString(36).slice(2)}.wav`);
    await new Promise<void>((done, fail) =>
      execFile(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', filter, '-ac', '1', file], (e) => (e ? fail(e) : done())));
    return new Uint8Array(await readFile(file));
  };

  it('gives a quiet room\'s floor with nothing to say, and a noisy one\'s with what to do', async () => {
    const quiet = await measureRoom(await room('anoisesrc=d=2:c=white:a=0.0005:r=48000'), 'audio/wav', ffmpeg);
    expect(quiet.floor).toBeLessThan(-60);
    expect(quiet.floor).toBeGreaterThan(-80);
    expect(quiet.warnings).toEqual([]);
    const noisy = await measureRoom(await room('anoisesrc=d=2:c=white:a=0.02:r=48000'), 'audio/wav', ffmpeg);
    expect(noisy.floor).toBeGreaterThan(-50);
    expect(noisy.warnings).toEqual(['The room is noisy: turn on Reduce noise, or record somewhere quieter.']);
    const dead = await measureRoom(await room('anullsrc=r=48000:cl=mono:d=2'), 'audio/wav', ffmpeg);
    expect(dead.floor).toBeLessThanOrEqual(-90);
    expect(dead.warnings[0]).toMatch(/next to nothing/);
    const loud = await measureRoom(await room('sine=f=440:d=2:r=48000'), 'audio/wav', ffmpeg);
    expect(loud.warnings).toContain('Something loud was heard while measuring: measure again in silence.');
  });

  it('refuses what is no room, and keeps nothing of it', async () => {
    await expect(measureRoom(new Uint8Array(), 'audio/wav', ffmpeg)).rejects.toThrow(/no sound/);
    await expect(measureRoom(new Uint8Array(3 * 1024 * 1024), 'audio/wav', ffmpeg)).rejects.toThrow(/five seconds/);
    await expect(measureRoom(new Uint8Array([1, 2, 3]), 'audio/wav', ffmpeg)).rejects.toThrow(/could not be read/);
  });
});

describe('a take cleaned', () => {
  const w = (text: string, start: number, end: number): Word => ({ text, start, end });
  const all = { pauses: true, fillers: true, denoise: false };

  it('trims its ends to its words, cuts a filler and the middle of a long pause, and keeps the rest', () => {
    // 热量 | 嗯 | (1.2 s of silence) | 走
    const heard = [w('热', 0.5, 0.7), w('量', 0.7, 0.9), w('嗯', 1.0, 1.3), w('走', 2.6, 2.9)];
    const plan = planCuts({ seconds: 3.5, silences: [{ start: 1.35, end: 2.55 }], heard, text: '热量走。', cleaning: all })!;
    expect(plan.cuts).toEqual([
      { at: 0, seconds: 0.38, kind: 'end' },
      { at: 1, seconds: 0.3, kind: 'filler', heard: '嗯' },
      { at: 1.6, seconds: 0.7, kind: 'pause' },
      { at: 3.1, seconds: 0.4, kind: 'end' },
    ]);
    expect(plan.kept).toEqual([[0.38, 1], [1.3, 1.6], [2.3, 3.1]]);
    // A word's time in the clip: what was kept before it.
    expect(clipTime(2.6, plan.kept)).toBe(1.22);
    expect(clipTime(1.1, plan.kept)).toBe(0.62);
  });

  it('cuts only what the cleaning asks, and keeps what the person put back', () => {
    const heard = [w('热', 0.5, 0.7), w('量', 0.7, 0.9), w('嗯', 1.0, 1.3), w('走', 2.6, 2.9)];
    const silences = [{ start: 1.35, end: 2.55 }];
    const none = planCuts({ seconds: 3.5, silences, heard, text: '热量走。', cleaning: { pauses: false, fillers: false, denoise: false } })!;
    expect(none.cuts.map((c) => c.kind)).toEqual(['end', 'end']);
    expect(none.kept).toEqual([[0.38, 3.1]]);
    const back = planCuts({ seconds: 3.5, silences, heard, text: '热量走。', cleaning: all, restored: [1] })!;
    expect(back.cuts[1]).toEqual({ at: 1, seconds: 0.3, kind: 'filler', heard: '嗯', restored: true });
    expect(back.kept).toEqual([[0.38, 1.6], [2.3, 3.1]]);
  });

  it('keeps a filler the line writes, and without words trims by sound alone, leaving fillers', () => {
    const heard = [w('嗯', 0.5, 0.8), w('热', 0.9, 1.1)];
    expect(planCuts({ seconds: 2, silences: [], heard, text: '嗯，热。', cleaning: all })!.cuts.map((c) => c.kind)).toEqual(['end', 'end']);
    const bySound = planCuts({ seconds: 3, silences: [{ start: 0, end: 0.8 }, { start: 2.5, end: 3 }], heard: null, text: '热量走。', cleaning: all })!;
    expect(bySound.kept).toEqual([[0.68, 2.7]]);
    expect(planCuts({ seconds: 2, silences: [{ start: 0, end: 2 }], heard: null, text: '热。', cleaning: all })).toBeNull();
  });
});

describe('a line\'s takes', () => {
  const film: Pick<FilmInfo, 'scenes' | 'voice'> = {
    voice: 'recording:me',
    scenes: [{ id: 's', start: 0, duration: 6, layers: [], lines: [{ id: 'a', text: '热量走。', start: 0, end: 3 }] }],
  };
  /** 0.5 s of silence, a tone, 1.2 s of silence, a tone, 0.5 s of silence: two words with a long pause between. */
  const twoWords = async (f: number): Promise<Uint8Array> => {
    const file = join(dir, `two-${f}.wav`);
    await new Promise<void>((done, fail) =>
      execFile(ffmpeg, ['-y', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=0.5', '-f', 'lavfi', '-i', `sine=f=${f}:r=48000:d=0.6`,
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=1.2', '-f', 'lavfi', '-i', `sine=f=${f}:r=48000:d=0.4`,
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=0.5',
        '-filter_complex', '[0][1][2][3][4]concat=n=5:v=0:a=1', '-ac', '1', file], (e) => (e ? fail(e) : done())));
    return new Uint8Array(await readFile(file));
  };
  const hearing = (words: Word[]): CleanOptions => ({ cleaning: { pauses: true, fillers: true, denoise: false }, hear: async () => words });
  const heard = [w('热', 0.5, 0.8), w('量', 0.8, 1.1), w('走', 2.3, 2.7)];
  function w(text: string, start: number, end: number): Word {
    return { text, start, end };
  }

  it('cuts a long pause from the clip, times the caption by the words heard, and keeps what it found', async () => {
    const done = await recordTake(dir, film, 'a', await twoWords(220), 'audio/wav', ffmpeg, hearing(heard));
    expect(done.cuts.map((c) => c.kind)).toEqual(['end', 'pause', 'end']);
    expect(done.heard).toBe(1);
    // 0.38–2.9 kept, less 0.7 s of the pause.
    expect(done.seconds).toBeGreaterThan(1.7);
    expect(done.seconds).toBeLessThan(1.95);
    const lines = JSON.parse(await readFile(join(dir, 'voice', 'lines.json'), 'utf8')) as { lines: Record<string, string> };
    const clip = JSON.parse(await readFile(join(dir, 'voice', `${lines.lines.a}.json`), 'utf8')) as { take: string; words: Word[] };
    expect(clip.take).toBe(done.take);
    expect(clip.words.map((x) => x.text)).toEqual(['热', '量', '走。']);
    expect(clip.words[2]!.start).toBeCloseTo(2.3 - 0.38 - 0.7, 2);
    expect((await readTakes(dir)).lines.a!.takes[0]).toMatchObject({ heard: 1, said: '热量走' });
    expect(await lineTakes(dir, film)).toEqual([{ line: 'a', chosen: done.take, cuts: done.cuts, takes: [expect.objectContaining({ hash: done.take, heard: 1 })] }]);
  });

  it('puts a cut back and takes it out again, choosing and dropping takes without deleting a raw one', async () => {
    const first = await recordTake(dir, film, 'a', await twoWords(220), 'audio/wav', ffmpeg, hearing(heard));
    const pause = first.cuts.find((c) => c.kind === 'pause')!;
    const back = (await restoreCut(dir, film, 'a', first.take, pause.at, true, ffmpeg, hearing(heard)))!;
    expect(back.seconds).toBeCloseTo(first.seconds + pause.seconds, 1);
    expect(back.cuts.find((c) => c.kind === 'pause')!.restored).toBe(true);
    expect((await readTakes(dir)).lines.a!.takes[0]!.restored).toEqual([pause.at]);
    const out = (await restoreCut(dir, film, 'a', first.take, pause.at, false, ffmpeg, hearing(heard)))!;
    expect(out.seconds).toBeCloseTo(first.seconds, 2);

    const second = await recordTake(dir, film, 'a', await twoWords(330), 'audio/wav', ffmpeg, hearing(heard));
    expect((await readTakes(dir)).lines.a!.chosen).toBe(second.take);
    expect((await useTake(dir, film, 'a', first.take, ffmpeg, hearing(heard))).take).toBe(first.take);
    expect(await takeAudio(dir, 'a', first.take, 'clean')).toMatch(/^data:audio\/mpeg;base64,/);
    expect(await takeAudio(dir, 'a', second.take, 'raw')).toMatch(/^data:audio\/wav;base64,/);
    await expect(takeAudio(dir, 'a', second.take, 'clean')).rejects.toThrow(/chosen take/);
    await expect(useTake(dir, film, 'a', 'f'.repeat(64), ffmpeg, hearing(heard))).rejects.toThrow(/not one of the line/);

    await discardTake(dir, film, 'a', first.take, ffmpeg, hearing(heard));
    expect((await readTakes(dir)).lines.a).toMatchObject({ chosen: second.take, takes: [{ hash: second.take }] });
    await discardTake(dir, film, 'a', second.take, ffmpeg, hearing(heard));
    expect((await readTakes(dir)).lines.a).toEqual({ takes: [] });
    expect(JSON.parse(await readFile(join(dir, 'voice', 'lines.json'), 'utf8')).lines).toEqual({});
    // The raw takes stay.
    expect((await readdir(join(dir, '.oms', 'takes'))).filter((f) => f.endsWith('.wav'))).toHaveLength(2);
  }, 60_000);

  it('cleans every take again when the cleaning changes, and keeps it in .oms/voice.json', async () => {
    const first = await recordTake(dir, film, 'a', await twoWords(220), 'audio/wav', ffmpeg, hearing(heard));
    expect(await readCleaning(dir)).toEqual({ pauses: true, fillers: true, denoise: false });
    expect(await setCleaning(dir, film, { pauses: false, denoise: true }, ffmpeg, { hear: async () => heard })).toEqual({ pauses: false, fillers: true, denoise: true });
    expect(JSON.parse(await readFile(join(dir, '.oms', 'voice.json'), 'utf8'))).toEqual({ cleaning: { pauses: false, fillers: true, denoise: true } });
    const [line] = await lineTakes(dir, film);
    expect(line!.cuts.map((c) => c.kind)).toEqual(['end', 'end']);
    const lines = JSON.parse(await readFile(join(dir, 'voice', 'lines.json'), 'utf8')) as { lines: Record<string, string> };
    const clip = JSON.parse(await readFile(join(dir, 'voice', `${lines.lines.a}.json`), 'utf8')) as { seconds: number };
    expect(clip.seconds).toBeGreaterThan(first.seconds + 0.5);
    await expect(setCleaning(dir, film, { pauses: 'yes' }, ffmpeg, { hear: null })).rejects.toThrow('Invalid cleaning');
    await expect(setCleaning(dir, film, { volume: true }, ffmpeg, { hear: null })).rejects.toThrow('Invalid cleaning');
  });

  it('keeps a take a transcriber failed on, trimmed by its sound, and says why', async () => {
    const done = await recordTake(dir, film, 'a', await twoWords(220), 'audio/wav', ffmpeg, {
      cleaning: { pauses: true, fillers: true, denoise: false },
      hear: async () => { throw new Error('MiniMax answered 401.'); },
    });
    expect(done.warning).toBe('The take was not transcribed, so its fillers were left in: MiniMax answered 401.');
    expect(done.heard).toBeUndefined();
    expect(done.cuts.map((c) => c.kind)).toEqual(['end', 'pause', 'end']);
  });
});

describe('a whole take of the film', () => {
  const film: Pick<FilmInfo, 'scenes' | 'voice'> = {
    voice: 'recording:me',
    scenes: [{ id: 's', start: 0, duration: 6, layers: [], lines: [{ id: 'a', text: '潮汐是怎么来的？', start: 0, end: 3 }, { id: 'b', text: '答案在月球。', start: 3, end: 6 }, { id: 'c', text: '没有读。', start: 6, end: 7 }] }],
  };
  const plain: CleanOptions = { cleaning: { pauses: true, fillers: true, denoise: false }, hear: null };

  it('keeps the take whole, makes each line\'s stretch its take, and lists a line it could not', async () => {
    // A: 0.3 s silence, 0.8 s tone, 0.4 s silence | B: 0.8 s tone, 0.4 s silence | C: 1 s silence.
    const file = join(dir, 'film.wav');
    await new Promise<void>((done, fail) =>
      execFile(ffmpeg, ['-y', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=0.3', '-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=0.8',
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=0.4', '-f', 'lavfi', '-i', 'sine=f=330:r=48000:d=0.8',
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=1.4',
        '-filter_complex', '[0][1][2][3][4]concat=n=5:v=0:a=1', '-ac', '1', file], (e) => (e ? fail(e) : done())));
    const audio = new Uint8Array(await readFile(file));
    const done = await recordFilmTake(dir, film, audio, 'audio/wav', [{ line: 'a', start: 0, end: 1.5 }, { line: 'b', start: 1.5, end: 2.7 }, { line: 'c', start: 2.7, end: 3.7 }], ffmpeg, plain);
    expect(done.lines.map((l) => l.line)).toEqual(['a', 'b']);
    expect(done.lines[0]!.seconds).toBeGreaterThan(1);
    expect(done.lines[0]!.seconds).toBeLessThan(1.2);
    expect(done.failed).toEqual([{ line: 'c', reason: expect.stringMatching(/silent/) }]);
    const takes = await readTakes(dir);
    expect(Object.keys(takes.lines)).toEqual(['a', 'b']);
    // The whole take is kept beside each line's, the silent line's stretch too, as any take is kept before it is cleaned.
    const files = await readdir(join(dir, '.oms', 'takes'));
    expect(files.filter((f) => f.endsWith('.wav'))).toHaveLength(4);
  });

  it('refuses marks it cannot use before keeping anything', async () => {
    const audio = new Uint8Array([1, 2, 3]);
    for (const marks of [[], [{ line: 'z', start: 0, end: 1 }], [{ line: 'a', start: 1, end: 0.5 }], [{ line: 'a', start: 1, end: 2 }, { line: 'b', start: 0.5, end: 3 }], 'a'])
      await expect(recordFilmTake(dir, film, audio, 'audio/wav', marks, ffmpeg, plain)).rejects.toThrow(/where its lines were read/);
    await expect(readdir(join(dir, '.oms'))).rejects.toThrow();
  });
});
