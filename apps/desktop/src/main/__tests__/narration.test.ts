import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getAppPath: () => '' }, protocol: {}, safeStorage: {} }));

const { clipKey, joinSpeech, readNarration, voiceFilm, voiceOf } = await import('../narration');
const { saidText } = await import('../../shared/preview');

const ffmpeg = ffmpegStatic!;
let dir: string;
let tone: Buffer;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-narration-'));
  // A half-second tone stands for a provider's speech.
  await new Promise<void>((done, fail) =>
    execFile(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=0.5', join(dir, 'tone.mp3')], (e) => (e ? fail(e) : done())),
  );
  tone = await readFile(join(dir, 'tone.mp3'));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const film = (texts: string[], voice: string | null = 'openai:nova') => ({
  voice,
  scenes: [{ id: 'a', start: 0, duration: 4, layers: [], lines: texts.map((text, i) => ({ id: `l${i}`, text, start: i, end: i + 1 })) }],
});

describe('voicing a film', () => {
  it('speaks each line once into voice/, keeps what it has, and removes only its own clips no line uses', async () => {
    const project = join(dir, 'p1');
    await mkdir(join(project, 'voice'), { recursive: true });
    await writeFile(join(project, 'voice', 'notes.txt'), 'mine');
    const speech = vi.fn(async (_setup, _voice, text: string) => ({ audio: tone, words: [{ text: text.split(' ')[0]!, start: 0, end: 0.3 }] }));
    const setupFor = vi.fn(async () => ({ kind: 'openai' as const, key: 'sk' }));

    const first = await voiceFilm(project, film(['Heat moves uphill.', 'If you push it.', '  ']), setupFor, ffmpeg, undefined, speech);
    expect(first).toMatchObject({ spoken: 2, kept: 0, characters: 33 });
    expect(first.seconds).toBeGreaterThan(0.4);
    const narration = (await readNarration(project))!;
    const key = clipKey('openai:nova', undefined, 'Heat moves uphill.');
    expect(narration).toEqual({ voice: 'openai:nova', lines: { l0: key, l1: clipKey('openai:nova', undefined, 'If you push it.') } });
    const clip = JSON.parse(await readFile(join(project, 'voice', `${key}.json`), 'utf8'));
    expect(clip).toMatchObject({ text: 'Heat moves uphill.', voice: 'openai:nova', words: [{ text: 'Heat', start: 0, end: 0.3 }] });

    // Again, nothing changed: nothing is spoken, nothing paid for.
    expect(await voiceFilm(project, film(['Heat moves uphill.', 'If you push it.']), setupFor, ffmpeg, undefined, speech)).toMatchObject({ spoken: 0, kept: 2 });
    expect(speech).toHaveBeenCalledTimes(2);

    // A line changed: it alone is spoken again, and the clip of its old words goes; the person's own file stays.
    await voiceFilm(project, film(['Heat moves uphill.', 'If you push it hard.']), setupFor, ffmpeg, undefined, speech);
    expect(speech).toHaveBeenCalledTimes(3);
    const files = await readdir(join(project, 'voice'));
    expect(files).toContain('notes.txt');
    expect(files.filter((f) => f.endsWith('.mp3'))).toHaveLength(2);
    expect(files).not.toContain(`${clipKey('openai:nova', undefined, 'If you push it.')}.mp3`);
  });

  it('approves only uncached unique speech and leaves other edits and existing clips alone', async () => {
    const project = join(dir, 'scoped');
    const setup = async () => ({ kind: 'openai', key: 'sk' });
    const speech = vi.fn(async () => ({ audio: tone, words: [] }));
    const confirm = vi.fn(async () => true);
    const request = { lines: ['l0', 'l1', 'l2'], confirm };
    await voiceFilm(project, film(['old', 'same', 'old', 'keep']), setup, ffmpeg, undefined, speech);
    expect(speech).toHaveBeenCalledTimes(3);
    const changed = film(['new', 'same', 'new', 'not requested']);
    const run = (lines: unknown) => voiceFilm(project, changed, setup, ffmpeg, undefined, speech, { ...request, lines });
    for (const selection of [undefined, [], ['l0', 'unknown']]) await expect(run(selection)).rejects.toThrow('existing spoken line IDs');
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(false);
    const before = await readNarration(project);
    await expect(run(request.lines)).rejects.toThrow('not approved');
    expect(await readNarration(project)).toEqual(before);
    expect(speech).toHaveBeenCalledTimes(3);
    expect(confirm).toHaveBeenCalledWith({ voice: 'openai:nova', lines: [{ id: 'l0', text: 'new' }], characters: 3 });
    await expect(run(request.lines)).resolves.toMatchObject({ spoken: 1, kept: 2 });
    expect((await readNarration(project))!.lines.l3).toEqual(before!.lines.l3);
    await expect(run(request.lines)).resolves.toMatchObject({ spoken: 0, kept: 3 });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(speech).toHaveBeenCalledTimes(4);
  });

  it('does not widen scope after a provider failure or a change of voice', async () => {
    const project = join(dir, 'voice-scope');
    const setup = async () => ({ kind: 'openai', key: 'sk' });
    const speech = vi.fn(async () => ({ audio: tone, words: [] }));
    const request = { lines: ['l0'], confirm: vi.fn(async () => true) };
    await voiceFilm(project, film(['one', 'two']), setup, ffmpeg, undefined, speech);
    const before = await readNarration(project);
    await expect(voiceFilm(project, film(['other', 'two'], 'openai:onyx'), setup, ffmpeg, undefined, speech, request)).rejects.toThrow('partial update');
    expect(request.confirm).not.toHaveBeenCalled();
    speech.mockRejectedValueOnce(new Error('Provider offline'));
    await expect(voiceFilm(project, film(['other', 'two']), setup, ffmpeg, undefined, speech, request)).rejects.toThrow('Provider offline');
    expect(speech).toHaveBeenCalledTimes(3);
    expect(await readNarration(project)).toEqual(before);
  });

  it('stops before the next paid line and reuses completed speech on retry', async () => {
    const project = join(dir, 'stopped');
    const controller = new AbortController();
    const setup = async () => ({ kind: 'openai', key: 'sk' });
    const speech = vi.fn(async () => ({ audio: tone, words: [] }));
    const confirm = vi.fn(async () => true);
    const source = film(['one', 'two']);
    await expect(voiceFilm(project, source, setup, ffmpeg, () => controller.abort(), speech, { lines: 'all', confirm, signal: controller.signal })).rejects.toThrow();
    expect(speech).toHaveBeenCalledTimes(1);
    await voiceFilm(project, source, setup, ffmpeg, undefined, speech, { lines: 'all', confirm });
    expect(confirm).toHaveBeenLastCalledWith({ voice: source.voice, lines: [{ id: 'l1', text: 'two' }], characters: 3 });
    expect(speech).toHaveBeenCalledTimes(2);
  });

  it('says a line as its speech gives it, keyed by what is said, and keeps its caption as written', async () => {
    const project = join(dir, 'p3');
    const speech = vi.fn(async () => ({ audio: tone, words: [] }));
    const setupFor = async () => ({ kind: 'minimax', key: 'k' });
    const parts = [{ text: 'Thursday:' }, { pause: 0.3 }, { text: 'Mini Max M four.' }];
    const lines = [{ id: 'l0', text: 'Thursday: MiniMax M4.', speech: parts, start: 0, end: 1 }];
    const voiced = await voiceFilm(project, { voice: 'minimax:Narrator', scenes: [{ id: 'a', start: 0, duration: 4, layers: [], lines }] }, setupFor, ffmpeg, undefined, speech);
    expect(voiced).toMatchObject({ spoken: 1, characters: 25 });
    expect(speech).toHaveBeenCalledWith(expect.anything(), 'Narrator', 'Thursday: <pause 0.3> Mini Max M four.', parts);
    const key = clipKey('minimax:Narrator', undefined, saidText(lines[0]!));
    expect((await readNarration(project))!.lines).toEqual({ l0: key });
    expect(JSON.parse(await readFile(join(project, 'voice', `${key}.json`), 'utf8'))).toMatchObject({ text: 'Thursday: MiniMax M4.', said: 'Thursday: <pause 0.3> Mini Max M four.' });
  });

  it('joins a line said a stretch at a time with its pauses between, each word where its stretch is', async () => {
    const folder = join(dir, 'p4');
    await mkdir(folder, { recursive: true });
    const said: string[] = [];
    const speech = await joinSpeech(
      [{ text: 'One' }, { pause: 0.7 }, { text: 'two three' }],
      async (text) => (said.push(text), { audio: tone, words: text.split(' ').map((w, i) => ({ text: w, start: i * 0.2, end: i * 0.2 + 0.1 })) }),
      ffmpeg,
      folder,
    );
    expect(said).toEqual(['One', 'two three']);
    await writeFile(join(folder, 'joined.mp3'), speech.audio);
    const { mediaSeconds } = await import('../film/mix');
    const tone_ = await mediaSeconds(ffmpeg, join(dir, 'tone.mp3'));
    // Within an MP3 frame or two of each stretch's own length: what an MP3's padding moves.
    expect(Math.abs((await mediaSeconds(ffmpeg, join(folder, 'joined.mp3'))) - (tone_ * 2 + 0.7))).toBeLessThan(0.1);
    expect(speech.words.map((w) => w.text)).toEqual(['One', 'two', 'three']);
    expect(speech.words[1]!.start).toBeCloseTo(tone_ + 0.7, 2);
    expect(await readdir(folder)).toEqual(['joined.mp3']);
  });

  it('needs a voice the Studio speaks through, and lines to speak', async () => {
    const setupFor = vi.fn();
    await expect(voiceFilm(join(dir, 'p2'), film(['x'], null), setupFor, ffmpeg)).rejects.toThrow('names no voice');
    await expect(voiceFilm(join(dir, 'p2'), film(['x'], 'edge:aria'), setupFor, ffmpeg)).rejects.toThrow('Azure, ElevenLabs, MiniMax, OpenAI');
    await expect(voiceFilm(join(dir, 'p2'), film(['  ']), setupFor, ffmpeg)).rejects.toThrow('no lines to speak');
    expect(voiceOf('azure:zh-CN-XiaoxiaoNeural')).toEqual({ kind: 'azure', name: 'zh-CN-XiaoxiaoNeural' });
    expect(setupFor).not.toHaveBeenCalled();
  });
});
