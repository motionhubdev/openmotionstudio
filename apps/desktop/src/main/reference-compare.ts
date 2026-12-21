const width=96, height=54;
export const pixels=width*height;
const round=(x:number)=>Math.round(x*10000)/10000;

// Fixed time pairs. Never optimize by sliding or retiming the reference.
export function trialErrors(source:Buffer[], trial:Buffer[]) {
  if (source.length<2 || source.length!==trial.length) throw new Error('Need matching frame sequences.');
  const errors=source.map((a,k)=>{
    const b=trial[k]!;
    if (a.length!==pixels*3 || b.length!==a.length) throw new Error('Incomplete RGB frame.');
    let color=0, edge=0, change=0;
    for (let i=0;i<a.length;i++) {
      color+=Math.abs(a[i]!-b[i]!);
      for (const stride of [3,width*3]) {
        if (i<stride || (stride===3 && i%(width*3)<3)) continue;
        edge+=Math.abs(Math.abs(a[i]!-a[i-stride]!)-Math.abs(b[i]!-b[i-stride]!));
      }
      if (k) change+=Math.abs((a[i]!-source[k-1]![i]!)-(b[i]!-trial[k-1]![i]!));
    }
    const denom=255*a.length;
    return {color:round(color/denom),edge:round(edge/(2*denom)),change:k?round(change/denom):null};
  });
  const loss=errors.reduce((s,e)=>s+(.5*e.color+.2*e.edge)/errors.length+
    .3*(e.change??0)/(errors.length-1),0);
  return {loss:round(loss),errors};
}

// Paired contact sheets contain two equal cells per row with aspect-fit padding.
export function sheetErrors(rgb:Buffer, count:number) {
  if (rgb.length!==pixels*6*count) throw new Error('Incomplete comparison sheet.');
  const side=(x:number)=>Array.from({length:count},(_,i)=>{
    const frame=Buffer.alloc(pixels*3);
    for (let y=0;y<height;y++) {
      const start=((i*height+y)*2+x)*width*3;
      rgb.copy(frame,y*width*3,start,start+width*3);
    }
    return frame;
  });
  return trialErrors(side(0),side(1));
}
