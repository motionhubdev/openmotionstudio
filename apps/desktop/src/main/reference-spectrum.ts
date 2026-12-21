// 16 kHz mono. 32 ms Hann window, 10 ms hop. Spectral evidence is independent of RMS rises.
const size = 512, rate = 16000, hop = 160;
const window = Float64Array.from({ length: size }, (_, i) => .5 - .5*Math.cos(2*Math.PI*i/size));
const cos = Float64Array.from({ length: size/2 }, (_, i) => Math.cos(2*Math.PI*i/size));
const sin = Float64Array.from({ length: size/2 }, (_, i) => -Math.sin(2*Math.PI*i/size));
const round = (n: number) => Math.round(n*1000)/1000;

// Radix-2 FFT, in-place. Use only positive frequencies of real-valued input.
function transform(re: Float64Array, im: Float64Array) {
  for (let i=1, j=0; i<size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i],re[j]] = [re[j]!,re[i]!];
  }
  for (let span=2; span<=size; span*=2) {
    const half = span/2;
    for (let i=0; i<size; i+=span) for (let k=0; k<half; k++) {
      const a = i+k, b = a+half, p = k*size/span;
      const x = cos[p]!*re[b]! - sin[p]!*im[b]!;
      const y = sin[p]!*re[b]! + cos[p]!*im[b]!;
      re[b] = re[a]!-x; im[b] = im[a]!-y;
      re[a] = re[a]!+x; im[a] = im[a]!+y;
    }
  }
}

// Fit a recurring pulse only where repeated intervals and phase coverage agree.
function pulseAt(times: number[]) {
  if (times.length < 5) return null;
  const votes = new Map<number,number>();
  for (let i=0; i<times.length; i++) for (let j=i+1; j<times.length; j++) {
    const dt = times[j]!-times[i]!;
    if (dt > 1.01) break;
    if (dt < .3) continue;
    const bpm = Math.round(60/dt);
    votes.set(bpm, (votes.get(bpm) ?? 0)+1);
  }
  let best = null, score = 0;
  for (const [bpm,count] of [...votes].sort((a,b) => b[1]-a[1]).slice(0,8)) {
    if (count < 3) continue;
    const period = 60/bpm;
    for (const anchor of times.slice(0,12)) {
      const aligned = times.filter(t => Math.abs(t-anchor-period*Math.round((t-anchor)/period)) <= .04);
      const first = aligned[0]!, last = aligned.at(-1)!;
      const slots = 1+Math.round((last-first)/period);
      const hits = new Set(aligned.map(t => Math.round((t-first)/period))).size;
      const support = hits/slots;
      // Dense subdivisions can outnumber the beat. Demand extra phase support above chance.
      const randomHits = times.length * .08 / period;
      if (hits < 5 || support < .65 || hits < 1.9*randomHits || hits*support <= score) continue;
      if (hits < times.length*.45 && (support < .85 || hits < 8)) continue;
      const offsets = aligned.map(t => t-period*Math.round((t-first)/period)).sort((a,b) => a-b);
      const phase = round(offsets[Math.floor(offsets.length/2)]!);
      best = { bpm, phase, first, last, hits, support: round(support) };
      score = hits*support;
    }
  }
  return best;
}

export function spectrumEvidence(pcm: Buffer, from: number, detailed=false) {
  const re = new Float64Array(size), im = new Float64Array(size);
  const prev = new Float64Array(size/2);
  const flux: number[] = [], bassFlux: number[] = [];
  const blocks: number[][] = [];
  const fine: number[][] = [];
  for (let i=0; i+size <= pcm.length/2; i+=hop) {
    for (let k=0; k<size; k++) re[k] = pcm.readInt16LE((i+k)*2)*window[k]!/32768;
    im.fill(0);
    transform(re,im);
    const bands = blocks[Math.floor((i+size/2)/rate)] ??= [0,0,0,0];
    // A loud transient on the other side of a 100 ms boundary can dominate a quiet band.
    const slot = Math.floor(i / (rate / 10));
    const bin = detailed && i + size <= (slot + 1) * (rate / 10)
      ? fine[slot] ??= [0,0,0,0] : undefined;
    let rise = 0, bass = 0;
    for (let k=1; k<size/2; k++) {
      const hz = k*rate/size, band = hz < 160 ? 0 : hz < 500 ? 1 : hz < 2000 ? 2 : 3;
      const power = (re[k]!**2 + im[k]!**2)/(size*size);
      bands[band] = bands[band]! + power;
      if (bin) bin[band] = bin[band]! + power;
      const strength = Math.log1p(1000*power);
      rise += Math.max(0, strength-prev[k]!);
      if (band === 0) bass += Math.max(0, strength-prev[k]!);
      prev[k] = strength;
    }
    bassFlux.push(i ? bass : 0);
    flux.push(i ? rise : 0);
  }
  const spectrum = blocks.map((b,i) => {
    const total = b.reduce((a,x) => a+x,0);
    return { time: round(from+i), fractions: total > 1e-8 ? b.map(x => round(x/total)) : null };
  });
  const times = peakTimes(flux,from);
  const bass = peakTimes(bassFlux,from);
  const lowPulse = pulseAt(bass);
  const pulse = lowPulse ?? pulseAt(times);
  const sections = [];
  if (pcm.length/2 > rate*6) {
    for (let t=from; t<from+pcm.length/2/rate; t+=6) {
      const inside = (x:number) => x >= t && x < t+6;
      sections.push({ time: round(t), pulse: pulseAt(bass.filter(inside)) ?? pulseAt(times.filter(inside)) });
    }
  }
  const envelope = detailed ? Array.from({length:Math.ceil(pcm.length/3200)},(_,i) => {
    const start=i*1600, end=Math.min(pcm.length/2,start+1600);
    let sum=0, peak=0;
    for (let j=start;j<end;j++) {
      const x=pcm.readInt16LE(j*2)/32768;
      sum+=x*x; peak=Math.max(peak,Math.abs(x));
    }
    const rms=Math.sqrt(sum/(end-start));
    const power=fine[i]?.reduce((a,b)=>a+b,0) ?? 0;
    return { time:round(from+i/10), db:round(20*Math.log10(Math.max(1e-5,rms))),
      crest:rms?round(peak/rms):null, bands:power>1e-9 ? fine[i]!.map(x=>round(x/power)) : null };
  }) : undefined;
  return { envelope, spectrum, sections, attacks: times.slice(0,96), attacksOmitted: Math.max(0,times.length-96),
    pulse, pulseBand: lowPulse ? 'bass' : pulse ? 'full' : null };
}

function peakTimes(flux: number[], from: number) {
  const peaks: number[] = [];
  for (let i=1; i<flux.length-1; i++) {
    const strength = flux[i]!;
    if (strength < .12 || strength < flux[i-1]! || strength <= flux[i+1]!) continue;
    const neighborhood = flux.slice(Math.max(0,i-10),i+11).sort((a,b) => a-b);
    if (strength < 2.5*neighborhood[Math.floor(neighborhood.length/2)]! + .1) continue;
    const last = peaks.at(-1);
    if (last === undefined || i-last >= 6) peaks.push(i);
    else if (strength > flux[last]!) peaks[peaks.length-1] = i;
  }
  return peaks.map(i => round(from + (i*hop+size/2)/rate));
}
