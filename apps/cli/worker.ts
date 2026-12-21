// oms's check, still and render: the Studio's own build, review, sound lookup and export, with the film drawn in
// headless Chrome (chrome.ts) and encoded by the person's ffmpeg (ffmpeg.ts). Bundled into dist/worker.cjs beside the
// Studio's preview scripts (resources/preview/).
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { FilmReview } from '../desktop/src/shared/api';
import { estimatedScenes, estimatedText } from '../desktop/src/shared/preview';
import { exportPreset } from '../desktop/src/shared/export-presets';
import { buildFilmOnce, located } from '../desktop/src/main/film/film';
import { soundFile } from '../desktop/src/main/film/mix';
import { reviewBuild } from '../desktop/src/main/film/review';
import { exportFrames, renderStages } from '../desktop/src/main/film/capture';
import { probeVideo } from '../desktop/src/main/references';
import { scanReference, SCAN_SECONDS } from '../desktop/src/main/reference-scan';
import { findFfmpeg } from './ffmpeg';
import { describePath, drawPath, findChrome, openChromeStage } from '../desktop/src/main/film/chrome';
import { voiceFilm } from '../desktop/src/main/narration';
import { readCleaning, recordingNotes, voiceClips, voiceRecording, type RecordedFilm } from '../desktop/src/main/recording';
import { usePluginHost, voicesOf, type VoiceSetup } from '../desktop/src/main/voice';
import { ChromePluginHost } from '../desktop/src/main/plugins/chrome-host';
import { checkSettings } from '../desktop/src/main/plugins/manifest';
import { loadPlugins, requireVoice, transcribers, voicePlugin, voicePlugins } from '../desktop/src/main/plugins/registry';
import type { Cleaning, ClipsDone, FilmTakeDone, TakeCut, VoiceKind, VoicedFilm } from '../desktop/src/shared/api';
import { removeBuilt, servePlayer, watchProject, writePlayer } from './web';
import { OMS_EXTENSION, packProject } from '../desktop/src/main/oms-file';
import { carriedPlaybook } from '../desktop/src/main/playbooks';

// Motions come from motionhub when a film asks for one, taken into the project as the Studio and @motionhub/cli take them.
export { motionWords, searchMotions, useMotion } from '../desktop/src/main/motions';
// Sound effects from the project's motion's sound, for the cues of its picture.
export { effectsTrack, parseCues } from '../desktop/src/main/film/effects';
import { type Weight, bundledSources, takeFont } from '../desktop/src/main/font';
import { takeMedia } from '../desktop/src/main/media';
// Pictures, clips and sounds a film may use commercially, from Wikimedia Commons and Openverse, with their credit.
export { describeFind, searchMedia, takenReport } from '../desktop/src/main/media';
/** Takes a found file into the project's media/, a clip or sound cut and encoded by the person's ffmpeg. */
export const useMedia = (dir: string, id: string, name: string, cut: { from?: number; seconds?: number }) => takeMedia(dir, id, name, cut, findFfmpeg);
/**
 * A face from Google Fonts cut to the characters the film writes: its project's sources and every source the film is
 * built from, so words it imports from outside the project are in it too. A film that does not build (one whose fonts
 * this is to fetch again, say) is cut from the project's own sources, and `unbuilt` says why the rest was left out.
 */
export async function font(dir: string, scratch: string, family: string, weights: Weight[], ofl: string): Promise<{ files: string[]; characters: number; licence: string; unbuilt?: string }> {
  const output = join(scratch, 'build');
  const build = await buildFilmOnce(dir, output);
  if (!build.ok) return { ...(await takeFont(dir, family, weights, ofl)), unbuilt: build.errors.join('\n') };
  return takeFont(dir, family, weights, ofl, bundledSources(await readFile(join(output, `film-${build.version}.js`), 'utf8')));
}

/** The SIL Open Font License's text, beside this worker. */
export const OFL = join(__dirname, 'OFL.txt');

const studio = join(__dirname, 'resources', 'preview');

// The voices, run in a headless Chrome of their own as the Studio runs them in its pages (docs/tech/plugins.md).
const pluginDir = join(__dirname, 'resources', 'plugins');
loadPlugins(pluginDir);
const pluginHost = new ChromePluginHost(findChrome, pluginDir);
usePluginHost(pluginHost);
/** Closes the voices' Chrome, which a command that spoke leaves open for a few seconds. */
export const closePlugins = () => pluginHost.close();

/**
 * Builds the film in `dir` into `scratch`, which also holds each Chrome's own profile; Chrome is found only to open a
 * built film.
 */
async function opener(dir: string, scratch: string) {
  const output = join(scratch, 'build');
  const build = await buildFilmOnce(dir, output);
  let opened = 0;
  // A page's error, said where in the project's sources it was thrown.
  const where = async (error: unknown) => new Error(await located(error instanceof Error ? error.message : String(error), join(output, `film-${build.version}.js`), dir));
  const open = async () => openChromeStage(await findChrome(), dir, output, studio, join(scratch, `profile-${opened++}`), 1, SEEKS).catch(async (error) => Promise.reject(await where(error)));
  return { build, output, open, where };
}

/** How many Chromes draw a render at once: one a core, as memory allows (about 1.5 GB each, as VisoTalk measured), at most 8. */
export { renderStages } from '../desktop/src/main/film/capture';
export { confirmReminder } from '../desktop/src/main/film/reminders';
import { builtinPlaybooksAt } from '../desktop/src/main/playbooks';
// The built-in playbooks, as oms's package carries them (build-cli.mjs).
builtinPlaybooksAt(join(__dirname, 'resources', 'playbooks'));
export { ruleBullet } from '../desktop/src/main/playbook-md';
export { OMP_MOST, addPlaybookRule, peekPlaybook, builtinFolder, builtinPlaybooks, filmPlaybook, inferNeeds, installPlaybook, listPlaybooks, namedSource, newFromPlaybook, packPlaybook, savePlaybook, playbookLibrary } from '../desktop/src/main/playbooks';

/** The film's review: build errors, its scenes and layers, a draw of its start, each scene's middle and its end, and its sounds. */
export async function check(dir: string, scratch: string): Promise<FilmReview> {
  const { build, output, open } = await opener(dir, scratch);
  // The media check reads clips and sounds with the person's ffmpeg, where they have one.
  const ffmpeg = await findFfmpeg().catch(() => undefined);
  const review = await reviewBuild(build, open, undefined, { bundle: join(output, `film-${build.version}.js`), dir, ffmpeg });
  // The narration, as the Studio's agent hears of it: lines its voice has not spoken yet, and speech cut short.
  const lines = (review.film?.scenes ?? []).flatMap((scene) => scene.lines.map((line) => ({ ...line, scene: scene.id }))).filter((line) => line.text.trim());
  const unvoiced = lines.filter((line) => !line.voiced);
  if (review.film) {
    for (const [i, text] of (await recordingNotes(dir, review.film, 'Record them in the Studio’s Voice view, or import them with oms voice --recording or --clips', 'the Studio’s Voice view fills them with the person’s clone')).entries())
      review.issues.push({ id: `recording-${i}`, kind: 'export', severity: 'warning', text });
  }
  if (review.film?.voice && !review.film.voice.startsWith('recording:') && unvoiced.length)
    review.issues.push({ id: 'unvoiced', kind: 'export', severity: 'warning', text: `Not yet spoken in ${review.film.voice}: ${unvoiced.map((line) => `"${line.text}"`).join(' ')}. oms voice speaks them.` });
  const estimated = review.film ? estimatedScenes(review.film) : [];
  if (estimated.length)
    review.issues.push({ id: 'estimated', kind: 'export', severity: 'warning', text: estimatedText(estimated, review.film?.voice ?? null, 'oms voice') });
  for (const line of lines)
    if (line.over)
      review.issues.push({ id: `voice-over-${line.id}`, kind: 'layout', severity: 'warning', text: `"${line.text}" is cut ${Math.round(line.over * 10) / 10} s short by what follows it: give it more room, or fewer words.`, time: line.start, scene: line.scene });
  for (const sound of review.film?.sounds ?? []) {
    try {
      await soundFile(dir, sound.src, output);
    } catch (error) {
      review.issues.push({ id: 'sound-' + sound.src, kind: 'export', severity: 'error', text: String(error) });
    }
  }
  return review;
}

/** Where a render keeps its finished segments until its video is whole, so the same render started again resumes. */
const RENDERS = join(homedir(), '.cache', 'oms', 'renders');
/**
 * The copies of every film's clips a render seeks in (capture.ts seekCopies, ADR 0063), each named by a hash of its
 * clip's bytes, so a render made again, or another film using the clip, copies it no more.
 */
const SEEKS = join(homedir(), '.cache', 'oms', 'seek');
/** Segments of a render, and copies of clips, not touched for this long are a render nobody came back to, and are removed. */
const KEPT_MS = 7 * 24 * 3600_000;

/**
 * The film as an MP4 at `file`, with its sounds, narration and lines as the Studio exports them (and the lines beside it
 * as SubRip), reporting the share done (0 to 1); stopped, it keeps its finished segments, and the same render started
 * again draws only the rest. Nothing is drawn before ffmpeg is known to have what the render needs.
 */
export async function render(dir: string, scratch: string, file: string, onProgress: (done: number) => void, signal: AbortSignal, presetId = 'original'): Promise<{ drawnOn: string }> {
  const preset = exportPreset(presetId);
  const { build, output, open } = await opener(dir, scratch);
  if (!build.ok) throw new Error(build.errors.join('\n'));
  const ffmpeg = await findFfmpeg();
  const binary = await findChrome();
  const path = await drawPath(binary);
  // Kept by the Chrome and the path that drew them (ADR 0022): another one may draw other pixels.
  const resume = join(RENDERS, createHash('sha256').update(`${binary}\0${path.gpu ? `gpu\0${path.renderer}` : 'cpu'}`).digest('hex').slice(0, 12));
  for (const chrome of await readdir(RENDERS).catch(() => [] as string[]))
    for (const kept of await readdir(join(RENDERS, chrome)).catch(() => [] as string[])) {
      const at = join(RENDERS, chrome, kept);
      if (Date.now() - (await stat(at)).mtimeMs > KEPT_MS) await rm(at, { recursive: true, force: true });
    }
  // Another oms may be removing the same copy.
  for (const copy of await readdir(SEEKS).catch(() => [] as string[]))
    if (Date.now() - ((await stat(join(SEEKS, copy)).catch(() => null))?.mtimeMs ?? Date.now()) > KEPT_MS) await rm(join(SEEKS, copy), { force: true });
  await exportFrames(dir, build.version, file, onProgress, signal, open, ffmpeg, { output, stages: renderStages(), resume, loudness: preset.loudness, seeks: SEEKS });
  return { drawnOn: describePath(path) };
}

/** The preview core and the web player's page script, beside this worker. */
const scripts = { core: join(studio, 'core.js'), player: join(__dirname, 'player.js') };

/** The film's size, length, sounds and lines, read by drawing it once. */
async function filmOf(open: () => Promise<{ film: import('../desktop/src/shared/preview').FilmInfo; close(): void | Promise<void> }>) {
  const stage = await open();
  try {
    return stage.film;
  } finally {
    await stage.close();
  }
}

/** The film as a web player in the new folder `out` (web.ts): plays in a browser without a render. */
/**
 * The project in `dir` packed into the film file `out` (ADR 0019), written whole, then moved into place; with `carry`,
 * the playbook it was made from goes in too (ADR 0056), its House rules and lessons only as `carry` takes them.
 */
export async function pack(dir: string, out: string, carry?: { rules: boolean; lessons: boolean }): Promise<{ files: number; bytes: number; leftOut: { path: string; bytes: number }[] }> {
  if (!out.toLowerCase().endsWith(OMS_EXTENSION)) throw new Error(`Name a film file ending in ${OMS_EXTENSION}.`);
  const { bytes, files, leftOut } = await packProject(dir, carry ? await carriedPlaybook(dir, carry) : undefined);
  const partial = `${out}.partial`;
  await writeFile(partial, bytes);
  await rename(partial, out);
  return { files, bytes: bytes.length, leftOut };
}

export async function player(dir: string, scratch: string, out: string): Promise<{ soundtrack: boolean }> {
  const { build, output, open } = await opener(dir, scratch);
  if (!build.ok) throw new Error(build.errors.join('\n'));
  const film = await filmOf(open);
  return writePlayer(dir, output, film, out, { scripts, work: join(scratch, 'mix'), ffmpeg: findFfmpeg, title: basename(resolve(dir)) });
}

/**
 * Plays the film in `dir` at http://127.0.0.1:`port`/ and builds it again whenever a file in the project changes: a
 * page open there comes back at the time it was at. A build that fails is said, and the last good one stays served.
 */
export async function preview(dir: string, scratch: string, port: number, say: (text: string) => void): Promise<() => Promise<void>> {
  let n = 0;
  let served = '';
  const buildOnce = async () => {
    const at = join(scratch, `build-${++n}`);
    const { build, output, open } = await opener(dir, at);
    if (!build.ok) throw new Error(build.errors.join('\n'));
    const out = join(at, 'player');
    await writePlayer(dir, output, await filmOf(open), out, { scripts, work: join(at, 'mix'), ffmpeg: findFfmpeg, title: basename(resolve(dir)), live: true });
    return { at, out };
  };
  const first = await buildOnce();
  served = first.out;
  let last = first.at;
  const { server, built } = servePlayer(() => served, port);
  await new Promise<void>((done, fail) => server.once('listening', done).once('error', fail));
  let busy: Promise<void> = Promise.resolve();
  const stop = watchProject(dir, () => {
    busy = busy.then(async () => {
      try {
        const next = await buildOnce();
        served = next.out;
        await removeBuilt(last);
        last = next.at;
        built();
        say('Built again.');
      } catch (error) {
        say(`The film did not build; still playing the last one that did:\n${error instanceof Error ? error.message : String(error)}`);
      }
    });
  });
  return async () => {
    stop();
    await busy;
    await new Promise((done) => server.close(done));
  };
}

/**
 * A voice provider set up from the environment, as the Studio sets one up in Models: the key and each setting from the
 * variable its plugin's manifest names. A missing key says which variable; oms keeps no key of its own.
 */
export function voiceSetup(kind: VoiceKind, env: NodeJS.ProcessEnv = process.env): VoiceSetup {
  const plugin = requireVoice(kind);
  const key = env[plugin.credential.env]?.trim();
  const also = Object.values(plugin.settings).flatMap((s) => (s.env ? [s.env] : []));
  if (!key) throw new Error(`${plugin.name} speaks with the key in ${plugin.credential.env}${also.length ? ` (and ${also.join(', ')} where it needs them)` : ''}: set it in the environment oms runs in. oms reads keys from there only and writes them nowhere.`);
  const given = Object.fromEntries(Object.entries(plugin.settings).map(([name, s]) => [name, s.env ? env[s.env] : undefined]));
  // MINIMAX_BASE_URL as VisoTalk read it: an account on minimaxi.com is China's site.
  if (plugin.id === 'minimax' && !given.region?.trim() && /(^|\/\/)api\.minimaxi\.com/.test(env.MINIMAX_BASE_URL?.trim() ?? '')) given.region = 'china';
  try {
    return { kind: plugin.id, ...checkSettings(plugin, given), key };
  } catch (error) {
    const missing = Object.entries(plugin.settings).find(([name, s]) => !s.optional && !s.default && !given[name]?.trim());
    throw missing?.[1].env ? new Error(`${plugin.name} needs ${missing[1].env} beside ${plugin.credential.env}.`) : error;
  }
}

/**
 * Speaks the film's lines in its <Film voice> into the project's voice/, as the Studio's Voice the film does: only lines
 * whose words changed are spoken (and paid for); `onLine` hears each line as it is done.
 */
export async function voice(dir: string, scratch: string, onLine: (done: number, of: number) => void): Promise<VoicedFilm> {
  const { build, open } = await opener(dir, scratch);
  if (!build.ok) throw new Error(build.errors.join('\n'));
  const film = await filmOf(open);
  if (!film.voice) throw new Error('The film names no voice: give its <Film> one, as voice="minimax:Chinese (Mandarin)_News_Anchor".');
  return voiceFilm(dir, film, async (kind) => voiceSetup(kind), await findFfmpeg(), onLine);
}

/** Where the words a recording was heard to say are kept, by its hash and the provider: one take is paid for once. */
const TRANSCRIPTS = join(homedir(), '.cache', 'oms', 'transcripts');

/**
 * How `oms voice --recording | --clips` cleans the takes: as the project's .oms/voice.json says, with the flags over it.
 * oms hears no clip's words, so a clip's fillers stay in; a recording's are heard in its transcript.
 */
const cleaningOf = async (dir: string, flags: Partial<Cleaning>): Promise<Cleaning> => ({ ...(await readCleaning(dir)), ...flags });

/**
 * The film's narration from the person's own recording `file`, one take of its lines in order, in its <Film
 * voice="recording:…">: transcribed by `kind` (else the first voice plugin, in the plugins' order, that transcribes
 * and whose key the environment holds), matched to the lines, each line's stretch kept as its take and cleaned into voice/.
 */
export async function record(dir: string, scratch: string, file: string, kind: VoiceKind | undefined, flags: Partial<Cleaning>, onStep: (text: string) => void): Promise<RecordedFilm> {
  const able = transcribers();
  const by = kind ?? able.find((p) => process.env[p.credential.env]?.trim())?.id;
  if (!by) throw new Error(`A recording is transcribed by ${able.map((p) => p.name).join(', ')}, with its key in ${able.map((p) => p.credential.env).join(', ')}: set one in the environment oms runs in.`);
  if (!able.some((p) => p.id === by)) throw new Error(`${voicePlugin(by)?.name ?? by} does not transcribe a recording here: use ${able.map((p) => p.id).join(', ')}.`);
  const { build, open } = await opener(dir, scratch);
  if (!build.ok) throw new Error(build.errors.join('\n'));
  return voiceRecording(dir, await filmOf(open), file, voiceSetup(by), await findFfmpeg(), TRANSCRIPTS, { cleaning: await cleaningOf(dir, flags) }, onStep);
}

/** The film's narration from clips made elsewhere, one a line named by its id, in `folder`: each kept as its line's take and cleaned into voice/, nothing transcribed. */
export async function clips(dir: string, scratch: string, folder: string, flags: Partial<Cleaning>): Promise<ClipsDone> {
  const { build, open } = await opener(dir, scratch);
  if (!build.ok) throw new Error(build.errors.join('\n'));
  return voiceClips(dir, await filmOf(open), folder, await findFfmpeg(), { cleaning: await cleaningOf(dir, flags), hear: null });
}

/** What `oms voice --recording | --clips` cut from `from`: the lines and their speech, what the cleaning cut, each line with no clip, and each not cut with why. */
export function takesReport(done: FilmTakeDone & { missing?: string[] }, from: string): string[] {
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const cut = (kind: TakeCut['kind']) => done.lines.reduce((n, line) => n + line.cuts.filter((c) => c.kind === kind && !c.restored).length, 0);
  const seconds = done.lines.reduce((n, line) => n + line.seconds, 0);
  const report = [
    `Cut ${plural(done.lines.length, 'line')} (${seconds.toFixed(1)} s of speech) from ${from} into voice/, each kept whole as a take in .oms/takes/; cleaning cut ${plural(cut('filler'), 'filler')} and ${plural(cut('pause'), 'long pause')}.`,
  ];
  if (done.missing?.length) report.push(`No clip for ${done.missing.join(', ')}: ${done.missing.length === 1 ? 'it keeps' : 'they keep'} what ${done.missing.length === 1 ? 'it' : 'they'} had.`);
  if (done.failed.length) report.push(`Not cut, ${plural(done.failed.length, 'line')}:`, ...done.failed.map((line) => `- ${line.line}: ${line.reason}`));
  for (const warning of new Set(done.lines.flatMap((line) => (line.warning ? [line.warning] : [])))) report.push(`warning: ${warning}`);
  return report;
}

/** What `oms voice --recording` says it did: who transcribed, what was cut, and every place the take differs from the script. */
export function recordingReport(done: RecordedFilm, file: string): string[] {
  const quote = (text: string) => `"${text}"`;
  const change = ({ written, heard }: RecordedFilm['changed'][number]['changes'][number]) =>
    !written ? `added ${quote(heard)}` : !heard ? `${quote(written)} not heard` : `${quote(written)} heard as ${quote(heard)}`;
  const by = voicePlugin(done.transcriber)?.name ?? done.transcriber;
  const report = [
    done.cached ? `Used the transcript kept from an earlier import of this take (by ${by}): nothing was paid.` : `Transcribed by ${by}: ${Math.round(done.heard * 100)}% of the script heard as written.`,
    ...takesReport(done, file),
  ];
  if (done.changed.length)
    report.push(
      'Read otherwise than written, and cut all the same: each caption shows the written words, timed by what was said.',
      ...done.changed.map((line) => `- ${line.id}: ${line.changes.map(change).join('; ')}`),
      'A transcriber may spell a homophone or a number its own way: listen where unsure. For a caption that shows what was said, write the line as it was said and run this again (the transcript is kept, so nothing is paid).',
    );
  if (done.asides.length) report.push(`Said between the lines, and in no clip: ${done.asides.map((aside) => `${quote(aside.text)} at ${aside.at.toFixed(1)} s`).join(', ')}.`);
  report.push('Run oms check: each line now lasts as long as it was said.');
  return report;
}

/** The voices a provider offers, with the key in the environment. */
export const voices = (kind: VoiceKind) => voicesOf(voiceSetup(kind));

/** The frame at `seconds`, as a PNG. */
export async function still(dir: string, scratch: string, seconds: number): Promise<Buffer> {
  const { build, open, where } = await opener(dir, scratch);
  if (!build.ok) throw new Error(build.errors.join('\n'));
  const stage = await open();
  try {
    if (!(seconds >= 0 && seconds < stage.film.seconds)) throw new Error(`Time must be in [0, ${stage.film.seconds}) seconds.`);
    return await stage.png(seconds).catch(async (error) => Promise.reject(await where(error)));
  } finally {
    await stage.close();
  }
}

/**
 * Takes the project's cover, `.oms/cover.jpg`, unless it has one: the first scene's frame 60 % through it, as the Studio
 * takes it (capture.ts), made a JPEG 1280 px on its long side by the person's ffmpeg. A playbook carries its cover.
 */
export async function keepCover(dir: string, scratch: string): Promise<void> {
  const file = join(dir, '.oms', 'cover.jpg');
  if (await stat(file).then(() => true, () => false)) return;
  const { build, open, where } = await opener(dir, scratch);
  if (!build.ok) throw new Error(`The film does not build, so it has no cover to take:\n${build.errors.join('\n')}`);
  const stage = await open();
  let png: Buffer;
  try {
    const first = stage.film.scenes[0];
    png = await stage.png(first ? first.start + 0.6 * first.duration : 0).catch(async (error) => Promise.reject(await where(error)));
  } finally {
    await stage.close();
  }
  await writeFile(join(scratch, 'cover.png'), png);
  await mkdir(join(dir, '.oms'), { recursive: true });
  const ffmpeg = await findFfmpeg();
  await new Promise<void>((done, fail) => {
    const child = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-i', join(scratch, 'cover.png'), '-vf', "scale='if(gte(iw,ih),1280,-2)':'if(gte(iw,ih),-2,1280)'", '-q:v', '3', `${file}.partial.jpg`], { stdio: ['ignore', 'ignore', 'pipe'] });
    let said = '';
    child.stderr.on('data', (chunk) => (said += chunk));
    child.on('error', fail);
    child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`ffmpeg could not write the cover: ${said.trim()}`))));
  });
  await rename(`${file}.partial.jpg`, file);
}

/** The voice providers oms speaks through: its voice plugins' ids. */
export const voiceIds = (): string[] => voicePlugins().map((p) => p.id);

/** Same evidence as Studio for a local video, including a rendered MP4. */
export async function scanVideo(file: string, from: number, to?: number, track?: number[], detailed=false) {
  const ffmpeg = await findFfmpeg();
  const ref = await probeVideo(ffmpeg, file);
  if (!ref) throw new Error('Expected a readable local video.');
  const end = to ?? Math.min(ref.seconds, from + (track ? 6 : SCAN_SECONDS));
  if (end > ref.seconds + .01) throw new Error('Scan exceeds the video duration.');
  return { duration: ref.seconds, fps: ref.fps, ...await scanReference(ffmpeg, file, from, Math.min(end, ref.seconds), ref.audio, track, detailed) };
}
export { compareTrials } from './compare';
