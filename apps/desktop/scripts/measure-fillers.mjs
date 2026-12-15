// Measures the Studio's filler rules against takes marked by hand: scripts/measure-fillers.ts bundled, then run with
// Node. By hand, with the transcribers' keys in the environment; never in CI.
//
//   node scripts/measure-fillers.mjs --passages                 what to record, and how to mark it
//   node scripts/measure-fillers.mjs <folder> [--by minimax,elevenlabs,openai,openai-prompted]

import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
// Bundled beside the Studio's own modules, so ffmpeg-static and the rest resolve from its node_modules.
const out = await mkdtemp(join(root, 'node_modules', '.oms-measure-'));
try {
  const script = join(out, 'measure-fillers.mjs');
  await build({
    absWorkingDir: root,
    entryPoints: ['scripts/measure-fillers.ts'],
    outfile: script,
    bundle: true,
    platform: 'node',
    format: 'esm',
    // The Studio's modules it reaches are written for CommonJS (main's own build): give them require and __dirname.
    banner: {
      js: "import { createRequire as omsRequire } from 'node:module'; import { fileURLToPath as omsPath } from 'node:url'; import { dirname as omsDir } from 'node:path'; const require = omsRequire(import.meta.url); const __filename = omsPath(import.meta.url); const __dirname = omsDir(__filename);",
    },
    target: 'node22',
    external: ['ffmpeg-static', 'electron'],
    logLevel: 'warning',
  });
  const run = spawnSync(process.execPath, [script, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
  process.exitCode = run.status ?? 1;
} finally {
  await rm(out, { recursive: true, force: true });
}
