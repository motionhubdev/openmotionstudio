import { audioEvidence } from '../reference-scan';
import { expect, it } from 'vitest';
import { changeBrackets, dynamics, fitMotion } from '../reference-dynamics';
import { spectrumEvidence } from '../reference-spectrum';

const w = 96, h = 64;
it('finds steady translation on a textured field, samples on presentation time and rejects a cut', () => {
  const input = Buffer.alloc(w*h*4);
  let rng=12;
  for (let i=0; i<w*h; i++) {
    rng = (1664525*rng+1013904223) >>> 0;
    const value=96+(rng>>>26);
    input[i]=value;
    input[w*h+i]=value;
    input[w*h*2+(i+2)%(w*h)]=value;
  }
  const {samples}=dynamics(input,[.5,.54,.61,.72]);
  expect(samples.map(s=>s.time)).toEqual([.5,.61,.72]);
  expect(samples[1]?.flow?.[0]).toBeGreaterThan(50);
  expect(samples[1]?.flow?.[1]).toBeCloseTo(2/w,3);
  expect(samples[1]?.flow?.[2]).toBe(0);
  expect(samples[2]?.flow).toBeNull();
});

it('distinguishes local expansion from a static frame and detects motion even with a small global difference', () => {
  const frames=Buffer.alloc(w*h*3);
  for (let i=0;i<3;i++) {
    for(let y=27;y<37;y++) for(let x=48-i*3;x<=48+i*3;x++) frames[i*w*h+y*w+x]=255;
  }
  const {samples}=dynamics(frames,[0,.1,.2]);
  expect(samples[0]?.center).toBeNull();
  expect(samples[2]?.center?.[2]).toBeGreaterThan(samples[1]!.center![2]!);
  expect(samples[2]?.change).toBeLessThan(5);
});

it('retains level changes, spectral contrast, partial windows and silence only on request', () => {
  const pcm=Buffer.alloc(2*4900);
  for(let i=0;i<3200;i++) {
    const tone=i<1600?125:4000;
    const level=i<1600?16000:4000;
    pcm.writeInt16LE(Math.round(level*Math.sin(2*Math.PI*tone*i/16000)),2*i);
  }
  expect(spectrumEvidence(pcm,2).envelope).toBeUndefined();
  const rows=spectrumEvidence(pcm,2,true).envelope!;
  expect(rows.map(r=>r.time)).toEqual([2,2.1,2.2,2.3]);
  expect(rows[0]!.bands![0]).toBeGreaterThan(.9);
  expect(rows[1]!.bands![3]).toBeGreaterThan(.9);
  expect(rows[0]!.db-rows[1]!.db).toBeCloseTo(12,0);
  expect(rows[3]).toMatchObject({db:-100,crest:null,bands:null});
});

it('does not sample a burst of frames to fill a timestamp gap', () => {
  const times = [0,.1,1,1.01,1.02,1.03,1.1];
  expect(dynamics(Buffer.alloc(times.length*w*h), times).samples.map(s=>s.time)).toEqual([0,.1,1,1.1]);
});


it('recovers apparent translation, expansion and rotation and abstains on tiny patches', () => {
  const points=[-.35,-.15,.05,.25].flatMap(x=>[-.35,-.15,.05,.25].map(y=>({
    x,y,u:.02+.05*x-.03*y,v:-.01+.03*x+.05*y,
  })));
  expect(fitMotion(points)).toMatchObject({dx:.02,dy:-.01,zoom:.05,roll:.03,residual:0,zones:[.05,.05,.05]});
  expect(fitMotion(points.slice(0,5))).toBeNull();
  expect(fitMotion(Array(10).fill(points[0]))).toBeNull();
});

it('measures 20 ms RMS on complete blocks only with detail', () => {
  const pcm=Buffer.alloc(320*4+10);
  for(let i=320;i<640;i++) pcm.writeInt16LE(16384,i*2);
  expect(audioEvidence(pcm,3,true).micro).toEqual([-100,-6]);
  expect(audioEvidence(pcm,3).micro).toBeUndefined();
});

it('brackets the fastest change and keeps adjacent peaks together',()=>{
  const rows=[0,5,75,49,42,0,0,1,25].map((change,i)=>({time:i/10,change}));
  expect(changeBrackets(rows)).toEqual([
    {before:.1,peak:.2,after:.4},{before:.7,peak:.8,after:.8},
  ]);
  expect(changeBrackets([{time:1,change:0}])).toEqual([]);
});
