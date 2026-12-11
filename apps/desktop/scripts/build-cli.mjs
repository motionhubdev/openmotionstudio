// Package the same player, starter and build/review implementation as this Studio.
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const cli = fileURLToPath(new URL('../../cli/', import.meta.url));
const dist = join(cli, 'dist');
const require = createRequire(import.meta.url);
const expected = require('../package.json').devDependencies['@motionhub/runtime'];
if (require('@motionhub/runtime/package.json').version !== expected)
  throw new Error(`Install the locked MotionHub runtime ${expected} before packing the CLI.`);
await import('./build-preview.mjs');
await import('./build-plugins.mjs');
// A pack holds this build alone: nothing left from an earlier one is published.
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await build({
  entryPoints: [join(cli, 'worker.ts')],
  outfile: join(dist, 'worker.cjs'),
  platform: 'node',
  format: 'cjs',
  bundle: true,
  // Packages the oms package installs stay outside; @motionhub/runtime's synth (sound effects) is bundled, the copy the
  // Studio's preview core holds too.
  external: ['@puppeteer/browsers', '@motionhub/cli', '@motionhub/cli/*', 'esbuild', 'three', 'three/*'],
  plugins: [{
    name: 'raw-text',
    setup(builder) {
      builder.onLoad({ filter: /\.(md|txt)\?raw$/ }, async ({ path }) => ({
        contents: await readFile(path.replace(/\?raw$/, ''), 'utf8'), loader: 'text',
      }));
      builder.onResolve({ filter: /\?raw$/ }, ({ path, resolveDir }) => ({ path: join(resolveDir, path) }));
    },
  }],
});
// The web player's page script (apps/cli/player.ts), for the browsers it plays in.
await build({ entryPoints: [join(cli, 'player.ts')], outfile: join(dist, 'player.js'), platform: 'browser', format: 'iife', bundle: true, minify: true, target: 'es2020' });
await cp(join(desktop, 'resources/preview/core.js'), join(dist, 'resources/preview/core.js'));
await cp(join(desktop, 'resources/preview/pick.js'), join(dist, 'resources/preview/pick.js'));
// The voices oms speaks through, run in its headless Chrome as the Studio runs them (docs/tech/plugins.md).
await cp(join(desktop, 'resources/plugins'), join(dist, 'resources/plugins'), { recursive: true });
// The built-in templates, so `oms template new kinetic` makes a film as the Studio does (ADR 0047).
await cp(join(desktop, 'resources/templates'), join(dist, 'resources/templates'), { recursive: true });
await cp(join(desktop, 'src/main/film/starter.tsx.txt'), join(dist, 'starter.tsx'));
// The film format as the Studio's agent has it, written into the skill, so the skill is whole however it is installed
// (`oms install`, or `npx skills add`, which copies the folder from the repository); the skill says which oms command
// stands for each of its tools. A test keeps the committed copy the Studio's (apps/cli/__tests__/skill.test.ts).
const guide = await readFile(join(desktop, '../../plugins/skill/film/SKILL.md'), 'utf8');
await writeFile(join(cli, 'skills/oms/film-format.md'), guide.slice(guide.indexOf('# The film'), guide.indexOf('# How you work')));
await cp(join(desktop, '../../LICENSE'), join(dist, 'LICENSE'));
await cp(join(desktop, 'src/main/ofl.txt'), join(dist, 'OFL.txt'));

