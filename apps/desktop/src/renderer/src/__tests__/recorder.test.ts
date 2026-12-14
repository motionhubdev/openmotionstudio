import { expect, it } from 'vitest';
import { decibels, levelOf, meterFill, microphoneTrouble } from '../recorder';

it('reads a block\'s loudness and peak, and a sample at full scale as clipping', () => {
  const half = new Float32Array(480).fill(0.5);
  expect(levelOf(half).rms).toBeCloseTo(-6.02, 1);
  expect(levelOf(half).clipped).toBe(false);
  const clipped = new Float32Array(480);
  clipped[10] = -1;
  expect(levelOf(clipped)).toMatchObject({ peak: 0, clipped: true });
  expect(levelOf(new Float32Array(480)).rms).toBe(-120);
  expect(decibels(0)).toBe(-120);
});

it('fills the meter from -60 dB to full scale', () => {
  expect(meterFill(-120)).toBe(0);
  expect(meterFill(-30)).toBe(0.5);
  expect(meterFill(3)).toBe(1);
});

it('says what to do when the microphone gives nothing', () => {
  expect(microphoneTrouble({ name: 'NotAllowedError' })).toMatch(/privacy settings/);
  expect(microphoneTrouble({ name: 'NotFoundError' })).toBe('No microphone is connected.');
  expect(microphoneTrouble(new Error("Error invoking remote method 'x': Error: The take is silent."))).toBe('The take is silent.');
});
