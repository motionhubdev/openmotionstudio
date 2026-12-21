import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { findFfmpeg } from './ffmpeg';

import { pixels, trialErrors } from '../desktop/src/main/reference-compare';
export { trialErrors };
const run = promisify(execFile);

export async function compareTrials(source:string,candidates:string[],times:number[]) {
  if (times.length<2 || times.length>12 || times.some((t,i)=>!Number.isFinite(t)||t<0||(i>0&&t<=times[i-1]!)))
    throw new Error('Supply 2–12 increasing nonnegative seconds.');
  if (!candidates.length || candidates.length>6) throw new Error('Supply 1–6 trials.');
  const ffmpeg=await findFfmpeg();
  async function decode(path:string) {
    const folder=(await stat(path)).isDirectory();
    const frames=[];
    for (const [index,t] of times.entries()) {
      const args=folder?['-i',join(path,index+'.png')]:['-ss',String(t),'-i',path];
      const {stdout}=await run(ffmpeg,['-v','error','-nostdin','-protocol_whitelist','file,pipe',
        ...args,'-frames:v','1','-vf','scale=96:54:flags=area','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],
        {encoding:'buffer',timeout:30000});
      if (stdout.length!==pixels*3) throw new Error('Missing checkpoint '+t+' in '+path);
      frames.push(stdout);
    }
    return frames;
  }
  const ref=await decode(source);
  const trials=[];
  for (const path of candidates) trials.push({path,...trialErrors(ref,await decode(path))});
  return {times,trials:trials.sort((a,b)=>a.loss-b.loss)};
}
