// Short-window field estimates on the existing grey scan. Never emit the decoded image.
const w = 96, h = 64, size = w*h;
const round = (n:number) => Math.round(n*1000)/1000;
const median = (v:number[]) => v.length ? round(v.sort((a,b)=>a-b)[Math.floor(v.length/2)]!) : null;

// Fit a similarity field to matched points. The residual can include parallax,
// independent objects or bad matches. Do not label this as a 3D camera solve.
type Match = { x:number; y:number; u:number; v:number };
export function fitMotion(points:Match[]) {
  if (points.length<6) return null;
  const mean=(key:keyof Match) => points.reduce((s,p)=>s+p[key],0)/points.length;
  const x=mean('x'), y=mean('y'), u=mean('u'), v=mean('v');
  let sum=0, dot=0, cross=0;
  for (const p of points) {
    const a=p.x-x, b=p.y-y;
    sum+=a*a+b*b;
    dot+=a*(p.u-u)+b*(p.v-v);
    cross+=a*(p.v-v)-b*(p.u-u);
  }
  if (sum/points.length<.015) return null;
  const z=dot/sum, r=cross/sum, tx=u-z*x+r*y, ty=v-r*x-z*y;
  const residual=points.map(p=>Math.hypot(p.u-tx-z*p.x+r*p.y,p.v-ty-r*p.x-z*p.y));
  const zones=[0,1,2].map(k=>median(points.flatMap(p=>{
    const d=p.x*p.x+p.y*p.y;
    if (d<.005 || (d<.04?0:d<.12?1:2)!==k) return [];
    return [((p.u-tx)*p.x+(p.v-ty)*p.y)/d];
  })));
  return {dx:round(tx),dy:round(ty),zoom:round(z),roll:round(r),residual:median(residual),zones};
}

// Match textured blocks only. Fit displacement onto radial and tangential axes around frame centre.
function field(data:Buffer, prev:number, start:number) {
  const points:Match[]=[];
  const dx:number[] = [], dy:number[] = [], expansion:number[] = [], turn:number[] = [];
  for (let y=8;y<h-7;y+=8) for (let x=8;x<w-7;x+=8) {
    const k = y*w+x;
    let sum=0, sq=0;
    for (let j=-2;j<=2;j++) for (let i=-2;i<=2;i++) {
      const p=data[prev+k+j*w+i]!;
      sum+=p; sq+=p*p;
    }
    const sd=Math.sqrt(Math.max(0,sq/25-(sum/25)**2));
    if (sd<9) continue;
    let best=Infinity, second=Infinity, a=0, b=0;
    for (let v=-4;v<=4;v++) for (let u=-4;u<=4;u++) {
      let error=0;
      for (let j=-2;j<=2;j++) for (let i=-2;i<=2;i++) {
        const p=k+j*w+i;
        error+=Math.abs(data[prev+p]!-data[start+p+v*w+u]!);
      }
      if (error<best) { second=best; best=error; a=u; b=v; }
      else if (error<second) second=error;
    }
    if (best>25*sd*.65 || second<=best*1.08+5) continue;
    const rx=(x-w/2)/w, ry=(y-h/2)/h, r2=rx*rx+ry*ry;
    points.push({x:rx,y:ry,u:a/w,v:b/h});
    dx.push(a/w); dy.push(b/h);
    if (r2>.01) {
      expansion.push((rx*a/w+ry*b/h)/r2);
      turn.push((rx*b/h-ry*a/w)/r2);
    }
  }
  return {flow:[dx.length,median(dx),median(dy),median(expansion),median(turn)],fit:fitMotion(points)};
}

// Reserve short brackets around fast changes. A cut can outrank a fast move,
// so callers should also run this on an individual shot.
export function changeBrackets(samples:{time:number;change:number}[]) {
  const picks:{before:number;peak:number;after:number}[]=[];
  const ranked=samples.map((s,i)=>({...s,i})).filter(s=>s.i>0 && s.change>=1);
  for (const {time,i} of ranked.sort((a,b)=>b.change-a.change)) {
    if (picks.some(p=>Math.abs(p.peak-time)<.5)) continue;
    picks.push({before:samples[i-1]!.time,peak:time,after:samples[Math.min(i+2,samples.length-1)]!.time});
    if (picks.length===3) break;
  }
  return picks;
}

export function dynamics(data:Buffer,times:number[]) {
  const samples = [];
  let last=-1, next=times[0]!, textured=0, moving=0, radial=0;
  for (let f=0;f<times.length;f++) {
    const t=times[f]!;
    if (t+1e-6<next) continue;
    next += .1 * (1 + Math.floor((t+1e-6-next)*10));
    const start=f*size;
    let gx=0, gy=0, light=0, radius=0;
    let delta=0, mass=0, sx=0, sy=0, xx=0, yy=0, bright=0, edges=0;
    for (let i=0;i<size;i++) {
      const p=data[start+i]!, x=(i%w+.5)/w, y=(Math.floor(i/w)+.5)/h;
      const d=last<0?0:Math.abs(p-data[last+i]!);
      delta+=d;
      if (i%w && Math.abs(p-data[start+i-1]!)>32) edges++;
      if (i%w) gx+=Math.abs(p-data[start+i-1]!);
      if (i>=w) gy+=Math.abs(p-data[start+i-w]!);
      const weight=Math.max(0,p-80);
      light+=weight;
      radius+=weight*((x-.5)**2+(y-.5)**2);
      if (p>130) bright++;
      if (d>10) { mass+=d; sx+=d*x; sy+=d*y; xx+=d*x*x; yy+=d*y*y; }
    }
    const match=last<0 || delta/size>42 ? null : field(data,last,start);
    const flow=match?.flow??null;
    const center=mass?[sx/mass,sy/mass,Math.sqrt(Math.max(0,xx/mass-(sx/mass)**2)),Math.sqrt(Math.max(0,yy/mass-(sy/mass)**2))].map(round):null;
    if (edges/size>.055) textured++;
    if (delta/size>1) moving++;
    if (flow && flow[0]!>=5 && (Math.abs(flow[3]??0)>.01 || Math.abs(flow[4]??0)>.01)) radial++;
    samples.push({time:t,change:round(delta/size),bright:round(bright/size),edges:round(edges/size),center,flow,
      fit:match?.fit??null,contrast:[round(gx/size),round(gy/size)],
      lightRadius:light?round(Math.sqrt(radius/light)):null});
    last=start;
  }
  // Suggestions for implementation trials, never a claim about the source renderer.
  const trials = ['HTML/CSS for text and editable panels','SVG for sparse geometry and masks'];
  if (moving>samples.length*.2) trials.push('Canvas 2D for repeated independent marks');
  if (radial>=2 || (textured>samples.length*.25 && moving>samples.length*.25))
    trials.push('Test shader for continuous fields or Three.js if parallax and light require depth');
  return { trials,samples,brackets:changeBrackets(samples) };
}
