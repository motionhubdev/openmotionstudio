// Track one fixed appearance on a short, uninterrupted shot. No pixels leave this module.
export const TRACK_WIDTH = 192, TRACK_HEIGHT = 108;
const w = TRACK_WIDTH, h = TRACK_HEIGHT, stride = w * h;
type Point = [number, number];
const rounded = (x: number) => Math.round(x * 10000) / 10000;
const median = (v: number[]) => v.sort((a,b) => a-b)[Math.floor(v.length / 2)]!;

export function trackSeed(value: unknown): Point {
  if (!Array.isArray(value) || value.length !== 2 || value.some(x => !Number.isFinite(x) || x < 0 || x > 1))
    throw new Error('Track needs a normalized [x,y] pair between 0 and 1.');
  return [value[0], value[1]];
}

// Search using absolute luma residual. Reject flat patches and ambiguous matches.
function match(data: Buffer, reference: number, frame: number, origin: Point, guess: Point, radius: number, search: number) {
  const [ox, oy] = origin;
  if (ox < radius || ox >= w-radius || oy < radius || oy >= h-radius) return null;
  const offset = reference * stride + oy*w + ox;
  const count = (2*radius + 1) ** 2;
  let sum = 0, power = 0;
  for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
    const p = data[offset + y*w + x]!;
    sum += p;
    power += p*p;
  }
  const contrast = Math.sqrt(Math.max(0, power/count - (sum/count)**2));
  if (contrast < 7) return null;
  function error(cx: number, cy: number) {
    if (cx < radius || cy < radius || cx >= w-radius || cy >= h-radius) return Infinity;
    const target = frame * stride + cy*w + cx;
    let delta = 0;
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
      const i = y*w + x;
      delta += Math.abs(data[offset+i]! - data[target+i]!);
    }
    return delta/count;
  }
  const gx = Math.round(guess[0]), gy = Math.round(guess[1]);
  let bx = gx, by = gy, best = Infinity;
  const scores: number[] = [];
  for (let y = gy-search; y <= gy+search; y++) for (let x = gx-search; x <= gx+search; x++) {
    const e = error(x,y);
    scores.push(e);
    if (e < best) { best = e; bx = x; by = y; }
  }
  if (best > Math.min(38, contrast * .6)) return null;
  const size = 2*search+1;
  if (scores.some((e,i) => e <= best + .5 &&
      Math.max(Math.abs(i%size+gx-search-bx), Math.abs(Math.floor(i/size)+gy-search-by)) > 2)) return null;
  const refine = (a: number,b: number) => Number.isFinite(a+b) && a+b > 2*best ? .5*(a-b)/(a+b-2*best) : 0;
  return [bx+refine(error(bx-1,by),error(bx+1,by)), by+refine(error(bx,by-1),error(bx,by+1))] as Point;
}

// Require agreement among independently textured landmarks for a translation estimate.
function background(data: Buffer, frame: number, prev: Point | null): Point | null {
  const offsets: Point[] = [];
  for (const x of [24, 72, 120, 168]) for (const y of [20, 54, 88]) {
    const guess: Point = [x + (prev?.[0] ?? 0), y + (prev?.[1] ?? 0)];
    const p = match(data, 0, frame, [x,y], guess, 6, 4);
    if (p) offsets.push([p[0]-x,p[1]-y]);
  }
  if (offsets.length < 3) return null;
  const dx = median(offsets.map(p => p[0])), dy = median(offsets.map(p => p[1]));
  const votes = offsets.filter(([x,y]) => Math.hypot(x-dx,y-dy) < 1);
  return votes.length > offsets.length/2 && votes.length >= 3 ? [dx,dy] : null;
}

export function trackRegion(data: Buffer, times: number[], seed: Point) {
  const origin: Point = [Math.round(seed[0]*w-.5), Math.round(seed[1]*h-.5)];
  let current = origin, missing = 0, hits = 0;
  let pan: Point | null = null, lastPan: Point | null = null;
  const samples = times.map((time,i) => {
    pan = background(data,i,lastPan);
    if (pan) lastPan = pan;
    // Expand after loss for up to a quarter frame width, then back off on long gaps.
    // Report the gap and re-lock explicitly so callers can verify identity.
    const wide = missing >= 3 && (missing < 12 || missing % 6 === 0);
    const p = match(data,0,i,origin,current,7,wide ? 48 : missing ? 15 : 6);
    const reacquired = p && missing > 0 && hits > 0;
    if (p) { current = p; missing = 0; hits++; } else missing++;
    const center = p ? [rounded(seed[0]+(p[0]-origin[0])/w), rounded(seed[1]+(p[1]-origin[1])/h)] : null;
    const translation = pan ? [rounded(pan[0]/w), rounded(pan[1]/h)] : null;
    // Keep the probe fixed even when the tracked feature disappears (type fades, light changes).
    const patch: number[] = [];
    for (let y=Math.max(0,origin[1]-7); y<=Math.min(h-1,origin[1]+7); y++)
      for (let x=Math.max(0,origin[0]-7); x<=Math.min(w-1,origin[0]+7); x++)
        patch.push(data[i*stride+y*w+x]!);
    const fixedP95 = patch.sort((a,b) => a-b)[Math.floor(.95*patch.length)]!;
    return { time, center, translation, fixedP95, ...(reacquired ? { reacquired: true } : {}) };
  });
  return { coverage: rounded(hits/times.length), samples, keyframes: simplify(samples) };
}

// Piecewise linear approximation using actual presentation time. Never bridge a lost track.
function simplify(samples: { time: number; center: number[] | null }[]) {
  const keys: number[][] = [];
  function reduce(first: number, last: number, keep: number[]) {
    const a = samples[first]!, b = samples[last]!;
    let split = -1, error = 1; // one analysis pixel
    for (let i=first+1; i<last; i++) {
      const point = samples[i]!;
      const u = (point.time-a.time)/(b.time-a.time);
      const diff = (axis: number) => point.center![axis]! - ((1-u)*a.center![axis]! + u*b.center![axis]!);
      const d = Math.hypot(w*diff(0), h*diff(1));
      if (d > error) { error = d; split = i; }
    }
    if (split === -1) return;
    reduce(first,split,keep);
    keep.push(split);
    reduce(split,last,keep);
  }
  for (let i=0; i<samples.length; i++) {
    if (!samples[i]!.center) continue;
    const start = i, keep = [start];
    while (samples[i+1]?.center) i++;
    if (i > start) {
      reduce(start,i,keep);
      keep.push(i);
    }
    keys.push(keep);
  }
  return keys;
}
