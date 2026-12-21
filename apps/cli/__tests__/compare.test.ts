import { expect, it } from 'vitest';
import { trialErrors } from '../compare';

it('ranks the aligned trial ahead of reversed motion and rejects missing frames',()=>{
  const black=Buffer.alloc(96*54*3);
  const white=Buffer.alloc(black.length,255);
  const ref=[black,white];
  expect(trialErrors(ref,ref).loss).toBe(0);
  const reversed=trialErrors(ref,[white,black]);
  expect(reversed.errors[1]).toEqual({color:1,edge:0,change:2});
  expect(reversed.loss).toBeGreaterThan(trialErrors(ref,[black,black]).loss);
  expect(()=>trialErrors(ref,[black])).toThrow();
  expect(()=>trialErrors(ref,[black,Buffer.alloc(8)])).toThrow();
});
