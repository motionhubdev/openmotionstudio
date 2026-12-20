// Builds the Studio's plugins into resources/plugins/ (ADR 0028, docs/tech/plugins.md): each plugin's oms.json as it
// is, its code bundled into one ES module for a browser page, and the Studio's own page script (host.js) beside them.
// A plugin's code that reaches for Node fails the build: it only ever runs in a page. Run before `dev` and `build`.

import { writeStudioSkills } from './skills.mjs';
import { build } from 'esbuild';
import { builtinModules } from 'node:module';
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
// The plugins sit at the repository's root (plugins/), apart from the Studio that hosts them.
const source = join(root, '..', '..', 'plugins');
const out = join(root, 'resources', 'plugins');

const page = { bundle: true, format: 'esm', platform: 'browser', target: 'chrome130', minify: true, logLevel: 'warning', absWorkingDir: root };
const noNode = {
  name: 'no-node',
  setup(builder) {
    const node = new RegExp(`^(node:.*|${builtinModules.map((m) => m.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|')})$`);
    builder.onResolve({ filter: node }, ({ path, importer }) => ({ errors: [{ text: `${importer} imports ${path}: a plugin's code runs in a page, with no Node.` }] }));
  },
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await writeStudioSkills(out);
await build({ ...page, entryPoints: ['src/plugin-page/host.ts'], outfile: join(out, 'host.js'), plugins: [noNode] });
// What the catalogue says of its plugins: which are required, which wait to be installed (ADR 0029).
await cp(join(source, 'catalogue.json'), join(out, 'catalogue.json'));
for (const kind of await readdir(source, { withFileTypes: true })) {
  if (!kind.isDirectory()) continue;
  for (const plugin of await readdir(join(source, kind.name), { withFileTypes: true })) {
    // A kind's tests sit beside its plugins.
    if (!plugin.isDirectory() || plugin.name === '__tests__') continue;
    const from = join(source, kind.name, plugin.name);
    const to = join(out, kind.name, plugin.name);
    const manifest = JSON.parse(await readFile(join(from, 'oms.json'), 'utf8'));
    // The manifest and every file the plugin carries but its sources and tests (a skill's Markdown); code is bundled below.
    await cp(from, to, { recursive: true, filter: (path) => !/[\\/]__tests__([\\/]|$)|\.ts$/.test(path) });
    // A data plugin (a preset, a skill) has no code to bundle.
    if (manifest.main) await build({ ...page, entryPoints: [join(from, manifest.main.replace(/\.js$/, '.ts'))], outfile: join(to, manifest.main), plugins: [noNode] });
  }
}
