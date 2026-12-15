// The samples a person's voice is cloned from, and the consent a clone is made after (docs/tech/your-own-voice.md,
// "Cloning"; ADR 0058). A sample is recorded in Settings or chosen in a dialog, checked for length, level and clipping
// before anything is kept, and kept as it came in userData/my-voice/<sha256>.<ext>, listed in samples.json, until the
// person deletes it: never in a project. It leaves the computer only when a clone is made, converted to MP3 for the
// provider the person chose.

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { CONSENT_MINE, CONSENT_OTHER, type CloneInput, type MyVoice, type VoiceSample } from '../shared/api';
import { translate } from '../shared/i18n';
import { IMPORT_TYPES, importedAudio, levelsOf, takeExtension, takeSeconds } from './recording';

export const MY_VOICE_DIR = 'my-voice';
const SAMPLES = 'samples.json';
/** The largest sample kept: MiniMax takes a file of at most 20 MB. */
export const MAX_SAMPLE = 20 * 1024 * 1024;
/** A sample's length, in seconds, as both providers take one. */
export const SHORTEST_SAMPLE = 10;
export const LONGEST_SAMPLE = 300;
/** A sample whose loudest moment is quieter than this, in dBFS, was too far from the microphone. */
const QUIET_PEAK = -20;
/** More samples than this at full scale, and the recording clipped. */
const CLIPPED = 100;
/** The longest name a clone is given at its provider, and the longest owner's name. */
export const CLONE_NAME = 40;
export const OWNER_NAME = 60;

const HASH = /^[0-9a-f]{64}$/;
const MIME: Record<string, string> = Object.fromEntries([...Object.entries(IMPORT_TYPES).map(([ext, type]) => [ext.slice(1), type]), ['ogg', 'audio/ogg']]);

const folder = (dir: string) => join(dir, MY_VOICE_DIR);
const listFile = (dir: string) => join(folder(dir), SAMPLES);

/** The samples kept, newest first; none when the folder holds none yet. */
export async function readSamples(dir: string): Promise<VoiceSample[]> {
  try {
    const list = JSON.parse(await readFile(listFile(dir), 'utf8')) as { samples?: VoiceSample[] };
    return [...(list.samples ?? [])].filter((s) => HASH.test(s?.hash ?? '')).sort((a, b) => b.at.localeCompare(a.at));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new Error(`${MY_VOICE_DIR}/${SAMPLES} could not be read: ${(error as Error).message}`);
  }
}

async function writeSamples(dir: string, samples: VoiceSample[]): Promise<void> {
  await mkdir(folder(dir), { recursive: true });
  await writeFile(`${listFile(dir)}.partial`, `${JSON.stringify({ samples }, null, 2)}\n`);
  await rename(`${listFile(dir)}.partial`, listFile(dir));
}

/** Why a sample of `seconds` at these levels cannot be cloned from, or null when it can. */
export function sampleTrouble(seconds: number, levels: { peak: number; full: number }): string | null {
  if (seconds < SHORTEST_SAMPLE) return `A sample is at least ${SHORTEST_SAMPLE} seconds of speech: this is ${Math.round(seconds)}. Read the whole passage.`;
  if (seconds > LONGEST_SAMPLE) return `A sample is at most ${LONGEST_SAMPLE / 60} minutes: this is ${Math.round(seconds / 60)}. Read the passage once, or choose a shorter file.`;
  if (levels.peak < QUIET_PEAK) return 'The sample is too quiet: speak closer to the microphone, or turn its input up, and record it again.';
  if (levels.full > CLIPPED) return 'The sample clipped: move a little further from the microphone, or turn its input down, and record it again.';
  return null;
}

/**
 * A sample checked in a temporary folder (length, level, clipping), then kept in my-voice/ under its hash; one kept
 * already is returned as it is. A sample that cannot be cloned from is refused, and nothing of it kept.
 */
async function keep(dir: string, audio: Uint8Array, ext: string, ffmpeg: string, now: () => Date): Promise<VoiceSample> {
  if (!audio.length) throw new Error('The sample is empty: the microphone gave no sound.');
  if (audio.length > MAX_SAMPLE) throw new Error(`A sample is at most ${MAX_SAMPLE / 1024 / 1024} MB.`);
  const hash = createHash('sha256').update(audio).digest('hex');
  const samples = await readSamples(dir);
  const known = samples.find((s) => s.hash === hash);
  if (known && existsSync(join(folder(dir), `${hash}.${known.ext}`))) return known;
  const scratch = await mkdtemp(join(tmpdir(), 'oms-sample-'));
  try {
    const file = join(scratch, `sample.${ext}`);
    await writeFile(file, audio);
    const seconds = Math.round((await takeSeconds(ffmpeg, file)) * 100) / 100;
    const levels = await levelsOf(ffmpeg, file);
    const trouble = sampleTrouble(seconds, levels);
    if (trouble) throw new Error(trouble);
    await mkdir(folder(dir), { recursive: true });
    const kept = join(folder(dir), `${hash}.${ext}`);
    await writeFile(`${kept}.partial`, audio);
    await rename(`${kept}.partial`, kept);
    const sample: VoiceSample = { hash, ext, at: now().toISOString(), seconds, mean: levels.mean, peak: levels.peak };
    await writeSamples(dir, [sample, ...samples.filter((s) => s.hash !== hash)]);
    return sample;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** A sample recorded in Settings, as the renderer sends it. */
export function recordSample(dir: string, audio: unknown, type: unknown, ffmpeg: string, now = () => new Date()): Promise<VoiceSample> {
  if (!(audio instanceof Uint8Array)) return Promise.reject(new Error('The sample is empty: the microphone gave no sound.'));
  return keep(dir, audio, takeExtension(type), ffmpeg, now);
}

/** A sample from a file the person chose in a dialog. */
export async function importSample(dir: string, file: string, ffmpeg: string, now = () => new Date()): Promise<VoiceSample> {
  const { audio } = await importedAudio(file, MAX_SAMPLE);
  return keep(dir, audio, extname(file).slice(1).toLowerCase(), ffmpeg, now);
}

/** The file of a sample the Studio keeps, or an error. */
export async function sampleFile(dir: string, hash: unknown): Promise<{ file: string; sample: VoiceSample }> {
  const sample = typeof hash === 'string' && HASH.test(hash) ? (await readSamples(dir)).find((s) => s.hash === hash) : undefined;
  const file = sample && join(folder(dir), `${sample.hash}.${sample.ext}`);
  if (!sample || !file || !existsSync(file)) throw new Error('That sample is no longer kept.');
  return { file, sample };
}

/** A sample as a data URL, to hear. */
export async function sampleAudio(dir: string, hash: unknown): Promise<string> {
  const { file, sample } = await sampleFile(dir, hash);
  return `data:${MIME[sample.ext] ?? 'audio/webm'};base64,${(await readFile(file)).toString('base64')}`;
}

/**
 * A sample deleted, file and entry. While a clone the provider still holds was made from it, only once the person
 * confirmed: the clone stays at its provider.
 */
export async function removeSample(dir: string, hash: unknown, confirmed: unknown, mine: MyVoice[]): Promise<VoiceSample[]> {
  const { file, sample } = await sampleFile(dir, hash);
  if (confirmed !== true && mine.some((m) => m.clone?.sample === sample.hash && !m.clone.gone)) {
    throw new Error('A clone was made from this sample: confirm to delete it. The clone stays at its provider.');
  }
  await rm(file, { force: true });
  const left = (await readSamples(dir)).filter((s) => s.hash !== sample.hash);
  await writeSamples(dir, left);
  return left;
}

/** Every sample deleted, for Delete everything about my voice. */
export async function removeSamples(dir: string): Promise<void> {
  for (const sample of await readSamples(dir)) await rm(join(folder(dir), `${sample.hash}.${sample.ext}`), { force: true });
  await writeSamples(dir, []);
}

/** A sample as a provider takes it: MP3 at 192 kbit/s, mono, under MiniMax's 20 MB for five minutes. */
export async function sampleForClone(dir: string, hash: string, ffmpeg: string): Promise<Uint8Array> {
  const { file } = await sampleFile(dir, hash);
  const scratch = await mkdtemp(join(tmpdir(), 'oms-sample-'));
  try {
    const out = join(scratch, 'sample.mp3');
    await new Promise<void>((done, fail) =>
      execFile(ffmpeg, ['-hide_banner', '-nostats', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '192k', out], { timeout: 120_000, windowsHide: true }, (error, _out, stderr) =>
        error ? fail(new Error(`The sample could not be made an MP3: ${String(stderr).trim().split('\n').pop() || error.message}`)) : done(),
      ),
    );
    return new Uint8Array(await readFile(out));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/**
 * After a clone failed to speak, whether its provider still holds it, by the voices the provider lists: false when it
 * is not among them. Null when that cannot be told: a clone not yet spoken (one with an expiry) is not listed by
 * MiniMax until it speaks, and a list that fails says nothing.
 */
export async function cloneHeld(clone: { voiceId: string; expires?: string }, list: () => Promise<{ id: string }[]>): Promise<boolean | null> {
  if (clone.expires) return null;
  try {
    return (await list()).some((v) => v.id === clone.voiceId);
  } catch {
    return null;
  }
}

/** The consent the Studio shows for a clone of `owner`'s voice (null: the person's own), in English or Chinese. */
export function consentFor(owner: string | null, chinese: boolean): string {
  return owner ? translate(CONSENT_OTHER, chinese, { 0: owner }) : translate(CONSENT_MINE, chinese);
}

const plain = (value: unknown, most: number): string | null =>
  typeof value === 'string' && value.trim() && value.trim().length <= most && !/[\x00-\x1f\x7f]/.test(value) ? value.trim() : null;

/**
 * A clone asked for, checked: refused unless the person ticked the consent and its text is the statement the Studio
 * shows for that owner, in either of its languages. What is kept of the consent is its text, as given.
 */
export function checkCloneInput(input: unknown): Omit<CloneInput, 'consent'> & { consent: string } {
  const given = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const consent = (given.consent && typeof given.consent === 'object' ? given.consent : {}) as Record<string, unknown>;
  if (consent.accepted !== true) throw new Error('A voice is cloned only after its consent is given.');
  const owner = given.owner === null || given.owner === undefined || given.owner === '' ? null : plain(given.owner, OWNER_NAME);
  if (owner === null && given.owner) throw new Error(`Name the person whose voice it is, in at most ${OWNER_NAME} characters.`);
  if (typeof consent.text !== 'string' || (consent.text !== consentFor(owner, false) && consent.text !== consentFor(owner, true))) {
    throw new Error('The consent given is not the Studio’s statement for this voice.');
  }
  const name = plain(given.name, CLONE_NAME);
  if (!name) throw new Error(`Name the clone, in at most ${CLONE_NAME} characters.`);
  if (typeof given.provider !== 'string') throw new Error('Choose the provider to clone at.');
  if (typeof given.sample !== 'string' || !HASH.test(given.sample)) throw new Error('Choose a sample to clone from.');
  const language = given.language === 'zh' ? 'zh' : 'en';
  return { provider: given.provider, sample: given.sample, name, owner, language, denoise: given.denoise === true, consent: consent.text };
}
