// Builds the Studio's preview scripts into resources/preview/, which the main process serves
// at oms-preview://film/studio/: core.js (src/preview/core.tsx: React, @motionhub/runtime and
// the film's player), pick.js (src/preview/pick.ts: pointing at the picture) and model.js
// (src/preview/model.ts: the Code view's GLB viewer). Run before `dev` and `build`.

import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

await build({
  absWorkingDir: root,
  entryPoints: { core: 'src/preview/core.tsx', pick: 'src/preview/pick.ts', model: 'src/preview/model.ts' },
  outdir: 'resources/preview',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome130',
  jsx: 'automatic',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});
