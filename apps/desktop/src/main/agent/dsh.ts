import { existsSync, rmSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { parse } from 'yaml';

export function dshHome(): string {
  const home = process.env.DSH_HOME;
  return home && isAbsolute(home) ? home : join(homedir(), '.dsh');
}

async function settings(path: string, absent: unknown) {
  try {
    return parse(await readFile(path, 'utf8'), { maxAliasCount: 0, prettyErrors: false, logLevel: 'error' }) ?? absent;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return absent;
    // A parser diagnostic can quote unrelated private Desktop settings.
    throw new Error('Cannot read DeepSeek Harness settings. Check the Desktop profile.');
  }
}

// Do not pass the Desktop patch through: it can install arbitrary plugins, connect servers and carry headers.
function models(providers: Record<string, Record<string, unknown>>) {
  return Object.fromEntries(Object.entries(providers).map(([id, route]) => {
    const { displayName, apiKeyEnv, api, baseURL, models } = route;
    if (typeof baseURL === 'string') {
      const url = new URL(baseURL);
      if (url.username || url.password || url.search || url.hash) throw new Error('Use a credential-free model URL in DeepSeek Harness.');
    }
    return [id, { displayName, apiKeyEnv, api, baseURL, models: Array.isArray(models) ? models.map(({ id, name, contextWindow, maxTokens, reasoningEfforts, input }) =>
      ({ id, name, contextWindow, maxTokens, reasoningEfforts, input })) : undefined }];
  }));
}

// ACP's session-local MCP tools are separate from inherited Harness tools. Restrict the latter on every
// creation (including resume), before a prompt can run. A failed restriction must never leave a live agent.
const mask = `import { writeFileSync } from 'node:fs';
export function apply(ctx) {
  ctx.on('agent/created', ({agent}) => {
    try {
      agent.ctx.tools.restrict({allow:['read','edit','write','glob','grep','read_image','apply_patch']});
    } catch {
      process.exit(1);
    }
  });
  writeFileSync(new URL('./ready', import.meta.url), 'ok');
}`;

/** Per-process overlay, removed after initialize. Nothing is installed in the person's Harness profile. */
export async function dshPatch(home = dshHome()) {
  const desktop = join(home, 'profiles', 'desktop');
  const manifest = await settings(join(desktop, 'package.json'), {});
  const rows = await settings(join(desktop, 'cordis.patch.yml'), []);
  if (!Array.isArray(rows)) throw new Error('Invalid DeepSeek Harness Desktop profile.');
  const provider = rows.find(row => row?.id === 'llm-pi-ai');
  const codex = 'dsh-codex-subscription';
  const bundles = manifest.dsh?.profile?.bundles;
  const insert = [];
  if (Array.isArray(bundles) && bundles.includes(codex) && !rows.some(row => row?.id === 'codex-subscription' && row.disabled)) {
    const entry = join(desktop, 'node_modules', codex, 'lib', 'index.js');
    if (!existsSync(entry)) throw new Error('Check the Codex subscription plugin in DeepSeek Harness.');
    insert.push({ id: 'codex-subscription', name: entry.replaceAll('\\', '/') });
  }
  const patch: unknown[] = ['skill-filesystem', 'tool-skill', 'upstream-skills', 'mcp-resources'].map(id => ({ id, disabled: true }));
  if (provider && !provider.disabled) {
    patch.push({ id: 'llm-pi-ai', config: { providers: models(provider.config?.providers ?? {}) } });
  }
  const dir = await mkdtemp(join(tmpdir(), 'oms-dsh-'));
  const path = join(dir, 'studio.yml');
  const plugin = join(dir, 'studio.mjs');
  const dispose = () => rmSync(dir, { recursive: true, force: true });
  try {
    insert.push({ id: 'oms-tools', name: plugin.replaceAll('\\', '/') });
    patch.push({ insert });
    await writeFile(plugin, mask, { mode: 0o600 });
    await writeFile(path, JSON.stringify(patch), { mode: 0o600 });
    return { path, dispose, verify() {
      if (!existsSync(join(dir, 'ready'))) throw new Error('DeepSeek Harness did not load the Studio tool restrictions.');
    } };
  } catch (error) {
    dispose();
    throw error;
  }
}
