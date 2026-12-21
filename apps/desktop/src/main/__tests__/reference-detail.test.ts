import { expect, it } from 'vitest';
import { trackRegion, trackSeed, TRACK_WIDTH as w, TRACK_HEIGHT as h } from '../reference-track';
import { spectrumEvidence } from '../reference-spectrum';

it('tracks sub-shot translation, leaves a gap and re-locks beyond the initial search', () => {
  const frames = Buffer.alloc(12*w*h);
  const times = Array.from({ length: 12 }, (_,i) => i/24);
  let state = 42;
  const pattern = Buffer.alloc(w*h);
  for (let i=0; i<pattern.length; i++) {
    state = (1664525*state+1013904223) >>> 0;
    pattern[i] = state >>> 26;
  }
  for (let i=0; i<12; i++) {
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      const target = (i<4 || i>=9) && Math.abs(x-54-3*i)<=5 && Math.abs(y-50)<=5;
      frames[(i*h+y)*w+x] = target ? 230 : pattern[y*w+(x-i+w)%w]!;
    }
  }
  const result = trackRegion(frames,times,[54/w,50/h]);
  expect(result.samples[4]?.center).toBeNull();
  expect(result.samples[9]?.reacquired).toBe(true);
  expect(result.samples[11]?.translation?.[0]).toBeCloseTo(11/w,2);
  expect(result.samples[11]?.center?.[0]).toBeCloseTo(87/w,2);
  expect(result.keyframes).toEqual([[0,3],[9,11]]);
  expect(result.samples[0]?.fixedP95).toBe(230);
  expect(result.samples[11]?.fixedP95).toBeLessThan(70);
});

it('abstains on flat fields and rejects malformed seeds', () => {
  for (const invalid of [[0,NaN],[.5],[-1,0],[.5,'0'],[1,2],null]) expect(() => trackSeed(invalid)).toThrow();
  const result = trackRegion(Buffer.alloc(w*h), [0], [.5,.5]);
  expect(result.coverage).toBe(0);
  expect(result.samples[0]?.translation).toBeNull();
  expect(result.keyframes).toEqual([]);
});

it('finds quiet attacks above a sustained bass and reports silence separately', () => {
  const pcm = Buffer.alloc(16000*4*2);
  for (let i=0; i<pcm.length/2; i++) {
    const t = i/16000;
    const dt = (t+.25)%.5;
    const signal = .18*Math.sin(2*Math.PI*125*t)+.10*Math.exp(-30*dt)*Math.sin(2*Math.PI*880*t);
    pcm.writeInt16LE(Math.round(signal*32767),2*i);
  }
  const evidence = spectrumEvidence(pcm,2);
  expect(evidence.attacks).toHaveLength(8);
  expect(evidence.attacks[0]).toBeCloseTo(2.25,1);
  expect(evidence.spectrum[0]?.fractions?.[0]).toBeGreaterThan(.9);
  expect(evidence.pulse?.bpm).toBe(120);
  expect(spectrumEvidence(Buffer.alloc(16000*4),0)).toMatchObject({pulse:null, attacks:[]});
});
