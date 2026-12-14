// What the Studio's filler rules find in takes a person recorded and marked by hand (M0 of docs/tech/your-own-voice.md):
// for each transcriber, how many of the marked fillers each rule cuts and how many of its cuts are no filler. Bundled
// and run by scripts/measure-fillers.mjs, by hand, with keys: never in CI. Its numbers decide whether Remove fillers is
// on by default and which transcriber the Studio prefers for a take.
//
// A folder holds, for each take <name>:
//   <name>.wav | .m4a | .mp3 | .flac | .webm   the take, at most 300 s
//   <name>.txt                                 what it reads (empty for a take explained freely from notes)
//   <name>.labels.txt                          each filler marked, as Audacity exports a label track: start, end, text
// Transcripts are kept in <folder>/.transcripts/, so a second run pays nothing. The results go to the console and to
// <folder>/fillers-results.md.
//
// The transcribers are the Studio's own voice plugins' `transcribe`, called here with a fetch that adds the key from the
// environment as the plugin's manifest says (MINIMAX_API_KEY with MINIMAX_REGION, ELEVENLABS_API_KEY, OPENAI_API_KEY),
// and `openai-prompted`, OpenAI's with a prompt written with fillers, which Whisper is known to copy: a candidate change
// to the OpenAI plugin, measured before it is made.

import ffmpegStatic from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import elevenlabs from '../../../plugins/voice/elevenlabs/index';
import minimax from '../../../plugins/voice/minimax/index';
import openai, { openAiWords } from '../../../plugins/voice/openai/index';
import type { PluginIo, VoiceManifest, VoicePlugin, Word } from '../../../plugins/sdk/plugin';
import elevenlabsManifest from '../../../plugins/voice/elevenlabs/oms.json';
import minimaxManifest from '../../../plugins/voice/minimax/oms.json';
import openaiManifest from '../../../plugins/voice/openai/oms.json';
import { mediaSeconds } from '../src/main/film/mix';
import { type Cut, heardFillers, languageOf, silencesIn, voicedGaps } from '../src/main/recording';

const ffmpeg = ffmpegStatic as unknown as string;
const TAKE_TYPES = ['.wav', '.m4a', '.mp3', '.flac', '.webm'];
const MOST_SECONDS = 300;

const PASSAGES = `Record each passage as a take, in a quiet room, with the microphone you would narrate with. Read the
"read" ones as written, at your own pace; speak the "explain" ones freely from their notes, as you would to a viewer,
without trying to avoid fillers (that is what is measured). Save each as <name>.wav (or .m4a), write what you read in
<name>.txt (leave it empty for the explained ones), then mark every filler you hear in Audacity (select it, Ctrl+B or
Cmd+B, type it) and export the labels as <name>.labels.txt (File > Export > Export Labels).

zh-read-1   热量总是从高处流向低处，除非你推它一把。冰箱就是那只推手：压缩机把冷媒压成高温气体，热量在背后的散热片上被带走，冷媒再膨胀，吸走箱内的热。所以冰箱后面总是暖的。
zh-read-2   潮汐来自月球的引力。离月球近的那一面海水被拉得多一些，远的那一面被拉得少一些，地球就像被轻轻拉长了。地球每天自转一圈，所以大多数海岸一天会经历两次涨潮。
zh-read-3   这一集我们讲讲为什么飞机能飞。机翼的形状让上方的气流走得更快，压力更低；下方的压力更高，于是有了向上的升力。速度越快，升力越大，这就是飞机起飞前要在跑道上加速的原因。
zh-explain-1  讲讲你最近做的一个项目：它是什么、为什么做、最难的地方在哪里。（约 40 秒）
zh-explain-2  向一个朋友解释怎么用手机拍出好看的夜景。（约 40 秒）
zh-explain-3  介绍一下你所在的城市，推荐一个地方。（约 40 秒）
en-read-1   Heat always moves downhill, unless you push it. A fridge is that push: the compressor squeezes the coolant into a hot gas, the coils at the back carry the heat away, and the coolant expands again, pulling heat out of the box. That is why the back of a fridge is warm.
en-read-2   Tides come from the Moon's pull. The ocean on the near side is pulled a little more, the far side a little less, so the Earth is stretched ever so slightly. It turns once a day, which is why most coasts see two high tides.
en-read-3   In this episode we look at why planes fly. The shape of the wing makes the air above it move faster, so its pressure drops, while the pressure below stays higher. The faster the plane, the more lift, which is why it races down the runway before it leaves the ground.
en-explain-1  Talk about a project you worked on recently: what it is, why you did it, and what was hardest. (about 40 s)
en-explain-2  Explain to a friend how to take a good photo at night with a phone. (about 40 s)
en-explain-3  Describe the city you live in and recommend one place to visit. (about 40 s)
`;

interface Transcriber {
  id: string;
  /** The environment variable its key is read from. */
  env: string;
  run(flac: Uint8Array, language: string): Promise<Word[]>;
}

/** A plugin's settings from the environment, as oms reads them, and a fetch that adds its key as its manifest says. */
function pluginIo(manifest: VoiceManifest): { io: PluginIo; setup: Record<string, string | undefined> } {
  const key = process.env[manifest.credential.env]?.trim() ?? '';
  const setup: Record<string, string | undefined> = {};
  for (const [name, setting] of Object.entries(manifest.settings ?? {})) {
    const fromEnv = setting.env ? process.env[setting.env]?.trim() : undefined;
    setup[name] = fromEnv || (typeof setting.default === 'string' ? setting.default : undefined);
  }
  const io: PluginIo = {
    fetch: (input, init = {}) => {
      const headers = new Headers(init.headers);
      headers.set(manifest.credential.header ?? 'Authorization', manifest.credential.scheme ? `${manifest.credential.scheme} ${key}` : key);
      return fetch(input, { ...init, headers });
    },
    socket: () => {
      throw new Error('No socket is needed to transcribe.');
    },
  };
  return { io, setup };
}

function fromPlugin(id: string, plugin: VoicePlugin, manifest: unknown): Transcriber {
  const m = manifest as VoiceManifest;
  return {
    id,
    env: m.credential.env,
    run: (flac, language) => {
      const { io, setup } = pluginIo(m);
      return plugin.transcribe!(setup, flac, language, io);
    },
  };
}

const PROMPTS: Record<string, string> = {
  zh: '嗯，那个，我想想……呃，就是说，额，我们先看这个。',
  en: 'Umm, let me think, like, hmm... Okay, uh, so here is what I am, um, thinking.',
};

const TRANSCRIBERS: Transcriber[] = [
  fromPlugin('minimax', minimax, minimaxManifest),
  fromPlugin('elevenlabs', elevenlabs, elevenlabsManifest),
  fromPlugin('openai', openai, openaiManifest),
  {
    id: 'openai-prompted',
    env: 'OPENAI_API_KEY',
    async run(flac, language) {
      const { io } = pluginIo(openaiManifest as unknown as VoiceManifest);
      const form = new FormData();
      form.set('file', new Blob([flac as Uint8Array<ArrayBuffer>], { type: 'audio/flac' }), 'take.flac');
      form.set('model', 'whisper-1');
      form.set('language', language);
      form.set('prompt', PROMPTS[language] ?? PROMPTS.en!);
      form.set('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      const response = await io.fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', body: form });
      if (!response.ok) throw new Error(`OpenAI answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
      return openAiWords((await response.json()) as { words?: { word: string; start: number; end: number }[] });
    },
  },
];

/** The fillers marked in an Audacity label track: one `start<TAB>end<TAB>text` a line; its frequency lines are skipped. */
export function readLabels(text: string): { start: number; end: number; text: string }[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() && !line.startsWith('\\'))
    .map((line) => {
      const [start, end, ...rest] = line.split('\t');
      return { start: Number(start), end: Number(end), text: rest.join('\t').trim() };
    })
    .filter((label) => Number.isFinite(label.start) && Number.isFinite(label.end) && label.end > label.start);
}

const overlap = (a: { start: number; end: number }, b: { start: number; end: number }) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/** How a rule's cuts meet the marked fillers: a filler is found when half of it is cut; a cut is right when half of it is a filler. */
function score(labels: { start: number; end: number }[], cuts: Cut[]) {
  const found = labels.filter((l) => cuts.some((c) => overlap(l, c) >= 0.5 * (l.end - l.start))).length;
  const right = cuts.filter((c) => labels.some((l) => overlap(l, c) >= 0.5 * (c.end - c.start))).length;
  return { fillers: labels.length, found, cuts: cuts.length, wrong: cuts.length - right };
}

type Score = ReturnType<typeof score>;
const add = (a: Score, b: Score): Score => ({ fillers: a.fillers + b.fillers, found: a.found + b.found, cuts: a.cuts + b.cuts, wrong: a.wrong + b.wrong });
const none: Score = { fillers: 0, found: 0, cuts: 0, wrong: 0 };
const pct = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)} %` : '—');

const run = (args: string[]) =>
  new Promise<void>((done, fail) =>
    execFile(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { timeout: 120_000 }, (error, _o, stderr) => (error ? fail(new Error(String(stderr).trim() || error.message)) : done())),
  );

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === '--passages') return void console.log(PASSAGES);
  const folder = args[0];
  if (!folder || !existsSync(folder)) throw new Error('Usage: node scripts/measure-fillers.mjs <folder of takes> [--by minimax,elevenlabs,openai,openai-prompted] | --passages');
  const by = args.includes('--by') ? args[args.indexOf('--by') + 1]!.split(',') : TRANSCRIBERS.map((t) => t.id);
  const cache = join(folder, '.transcripts');
  await mkdir(cache, { recursive: true });
  const work = await mkdtemp(join(tmpdir(), 'oms-fillers-'));
  const totals = new Map<string, { words: Score; gaps: Score; both: Score; heardAsWord: number }>();
  const rows: string[] = [];
  try {
    const names = (await readdir(folder)).filter((f) => TAKE_TYPES.some((t) => f.endsWith(t))).sort();
    if (!names.length) throw new Error(`${folder} holds no take: ${TAKE_TYPES.join(', ')}. Run with --passages for what to record.`);
    for (const file of names) {
      const name = file.slice(0, file.lastIndexOf('.'));
      const take = join(folder, file);
      const labelsFile = join(folder, `${name}.labels.txt`);
      if (!existsSync(labelsFile)) {
        console.error(`${name}: no ${name}.labels.txt, skipped.`);
        continue;
      }
      const labels = readLabels(await readFile(labelsFile, 'utf8'));
      const text = existsSync(join(folder, `${name}.txt`)) ? (await readFile(join(folder, `${name}.txt`), 'utf8')).trim() : '';
      const language = name.startsWith('zh') ? 'zh' : name.startsWith('en') ? 'en' : languageOf(text);
      const seconds = await mediaSeconds(ffmpeg, take);
      if (seconds > MOST_SECONDS) throw new Error(`${file} is ${Math.round(seconds)} s: a take here is at most ${MOST_SECONDS} s.`);
      const silences = await silencesIn(ffmpeg, take, seconds);
      const flac = join(work, `${name}.flac`);
      await run(['-i', take, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'flac', flac]);
      for (const transcriber of TRANSCRIBERS.filter((t) => by.includes(t.id))) {
        const kept = join(cache, `${name}.${transcriber.id}.json`);
        let heard: Word[];
        if (existsSync(kept)) heard = JSON.parse(await readFile(kept, 'utf8')) as Word[];
        else if (!process.env[transcriber.env]?.trim()) {
          console.error(`${name}: ${transcriber.id} skipped, ${transcriber.env} is not set.`);
          continue;
        } else {
          console.error(`${name}: transcribing with ${transcriber.id}…`);
          heard = await transcriber.run(new Uint8Array(await readFile(flac)), language);
          await writeFile(kept, `${JSON.stringify(heard, null, 2)}\n`);
        }
        const words = heardFillers(text, heard, language);
        const gaps = voicedGaps(heard, silences);
        const scores = { words: score(labels, words), gaps: score(labels, gaps), both: score(labels, [...words, ...gaps]) };
        const heardAsWord = labels.filter((l) => heard.some((w) => overlap(l, w) >= 0.5 * (l.end - l.start))).length;
        const total = totals.get(`${language} ${transcriber.id}`) ?? { words: none, gaps: none, both: none, heardAsWord: 0 };
        totals.set(`${language} ${transcriber.id}`, {
          words: add(total.words, scores.words),
          gaps: add(total.gaps, scores.gaps),
          both: add(total.both, scores.both),
          heardAsWord: total.heardAsWord + heardAsWord,
        });
        rows.push(`| ${name} | ${transcriber.id} | ${labels.length} | ${heardAsWord} | ${scores.words.found} / ${scores.words.wrong} | ${scores.gaps.found} / ${scores.gaps.wrong} | ${scores.both.found} / ${scores.both.wrong} |`);
      }
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  const summary = [...totals.entries()].sort().map(([key, t]) => {
    const [language, id] = key.split(' ');
    const cell = (s: Score) => `${pct(s.found, s.fillers)} found, ${pct(s.wrong, s.cuts)} of ${s.cuts} cuts wrong`;
    return `| ${language} | ${id} | ${t.both.fillers} | ${pct(t.heardAsWord, t.both.fillers)} | ${cell(t.words)} | ${cell(t.gaps)} | ${cell(t.both)} |`;
  });
  const report = [
    '# Fillers measured',
    '',
    `Run ${new Date().toISOString()} with the rules in apps/desktop/src/main/recording.ts.`,
    '',
    '| Language | Transcriber | Fillers marked | Heard as a word | Filler words | Voiced gaps | Both |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...summary,
    '',
    'Each take: fillers found / cuts that were no filler.',
    '',
    '| Take | Transcriber | Fillers | Heard as a word | Filler words | Voiced gaps | Both |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
  await writeFile(join(folder, 'fillers-results.md'), report);
  console.log(report);
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
