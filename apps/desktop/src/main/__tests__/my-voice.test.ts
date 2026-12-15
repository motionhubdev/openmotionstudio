// A clone's samples and consent (ADR 0058): what reaches userData/my-voice/, what is refused before anything is kept,
// and a clone refused without the Studio's own consent statement.

import ffmpegStatic from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONSENT_MINE, CONSENT_OTHER } from '../../shared/api';
import { translate } from '../../shared/i18n';
import { checkCloneInput, cloneHeld, consentFor, readSamples, recordSample, removeSample, sampleAudio, sampleForClone, sampleTrouble } from '../my-voice';

const ffmpeg = ffmpegStatic as unknown as string;
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-my-voice-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

/** A tone of `seconds` at `volume`, as WAV bytes. */
function tone(seconds: number, volume: number): Promise<Uint8Array> {
  const out = join(dir, `tone-${seconds}-${volume}.wav`);
  return new Promise((done, fail) =>
    execFile(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=f=220:r=16000:d=${seconds}`, '-af', `volume=${volume}`, '-ac', '1', out], (error) =>
      error ? fail(error) : readFile(out).then((b) => done(new Uint8Array(b)), fail),
    ),
  );
}

const hash = 'a'.repeat(64);
const input = (change: Record<string, unknown> = {}) => ({ provider: 'minimax', sample: hash, name: 'Me', owner: null, language: 'en', denoise: true, consent: { accepted: true, text: CONSENT_MINE }, ...change });

describe('the consent a clone is made after', () => {
  it('is the Studio’s statement for that owner, in English or Chinese, and is kept as given', () => {
    expect(checkCloneInput(input()).consent).toBe(CONSENT_MINE);
    const zh = translate(CONSENT_MINE, true);
    expect(zh).not.toBe(CONSENT_MINE);
    expect(checkCloneInput(input({ consent: { accepted: true, text: zh } })).consent).toBe(zh);
    const other = consentFor('Ada', false);
    expect(other).toBe(CONSENT_OTHER.replace('{0}', 'Ada'));
    expect(checkCloneInput(input({ owner: ' Ada ', consent: { accepted: true, text: other } })).owner).toBe('Ada');
  });

  it('refuses a clone not consented to, with another text, or the statement for someone else', () => {
    expect(() => checkCloneInput(input({ consent: { accepted: false, text: CONSENT_MINE } }))).toThrow('only after its consent');
    expect(() => checkCloneInput(input({ consent: { accepted: true, text: 'I agree.' } }))).toThrow('not the Studio’s statement');
    expect(() => checkCloneInput(input({ owner: 'Ada' }))).toThrow('not the Studio’s statement');
    expect(() => checkCloneInput(input({ consent: { accepted: true, text: consentFor('Ada', false) } }))).toThrow('not the Studio’s statement');
    expect(() => checkCloneInput(input({ sample: '../keys.json' }))).toThrow('Choose a sample');
    expect(() => checkCloneInput(input({ name: ' ' }))).toThrow('Name the clone');
  });
});

describe('a sample', () => {
  it('is refused too short, too long, too quiet or clipped', () => {
    expect(sampleTrouble(5, { peak: -6, full: 0 })).toContain('at least 10 seconds');
    expect(sampleTrouble(400, { peak: -6, full: 0 })).toContain('at most 5 minutes');
    expect(sampleTrouble(30, { peak: -30, full: 0 })).toContain('too quiet');
    expect(sampleTrouble(30, { peak: 0, full: 5000 })).toContain('clipped');
    expect(sampleTrouble(30, { peak: -3, full: 0 })).toBeNull();
  });

  it('is kept under its hash in my-voice/, heard, made an MP3, and deleted only once confirmed when a clone was made from it', async () => {
    const bytes = await tone(11, 4);
    const sample = await recordSample(dir, bytes, 'audio/wav', ffmpeg, () => new Date('2026-12-14T00:00:00Z'));
    expect(sample).toMatchObject({ ext: 'wav', at: '2026-12-14T00:00:00.000Z' });
    expect(sample.seconds).toBeCloseTo(11, 0);
    expect((await readdir(join(dir, 'my-voice'))).sort()).toEqual([`${sample.hash}.wav`, 'samples.json']);
    expect(await recordSample(dir, bytes, 'audio/wav', ffmpeg)).toEqual(sample);
    expect(await sampleAudio(dir, sample.hash)).toMatch(/^data:audio\/wav;base64,/);
    const mp3 = await sampleForClone(dir, sample.hash, ffmpeg);
    expect(Buffer.from(mp3.slice(0, 3)).toString('latin1')).toMatch(/^ID3|^\xff/);
    const clone = { voice: 'minimax:x', source: 'clone' as const, clone: { provider: 'minimax', voiceId: 'x', owner: null, sample: sample.hash, consent: { text: 't', at: 'now' } } };
    await expect(removeSample(dir, sample.hash, false, [clone])).rejects.toThrow('confirm to delete');
    expect(await removeSample(dir, sample.hash, true, [clone])).toEqual([]);
    expect(await readdir(join(dir, 'my-voice'))).toEqual(['samples.json']);
    await expect(sampleAudio(dir, sample.hash)).rejects.toThrow('no longer kept');
  });

  it('that cannot be cloned from leaves nothing behind', async () => {
    await expect(recordSample(dir, await tone(3, 4), 'audio/wav', ffmpeg)).rejects.toThrow('at least 10 seconds');
    await expect(recordSample(dir, await tone(11, 0.01), 'audio/wav', ffmpeg)).rejects.toThrow('too quiet');
    expect(await readSamples(dir)).toEqual([]);
  });
});

describe('a clone that failed to speak', () => {
  it('is gone when its provider no longer lists it; one not yet spoken, or a list that fails, says nothing', async () => {
    const list = async () => [{ id: 'omsother0000' }];
    expect(await cloneHeld({ voiceId: 'omsabc12345' }, list)).toBe(false);
    expect(await cloneHeld({ voiceId: 'omsother0000' }, list)).toBe(true);
    expect(await cloneHeld({ voiceId: 'omsabc12345', expires: '2026-12-21T00:00:00Z' }, list)).toBeNull();
    expect(await cloneHeld({ voiceId: 'omsabc12345' }, async () => { throw new Error('offline'); })).toBeNull();
  });
});
