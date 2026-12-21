import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { dshPatch } from '../dsh';

let home: string;
let desktop: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'oms harness test '));
  desktop = join(home, 'profiles', 'desktop');
  await mkdir(desktop, { recursive: true });
});
afterEach(async () => { await rm(home, { recursive: true, force: true }); });

it('starts without desktop overrides, refuses a missing tool filter and restricts each new or resumed agent', async () => {
  const patch = await dshPatch(home);
  try {
    expect(() => patch.verify()).toThrow(/restrictions/);
    const rows = JSON.parse(await readFile(patch.path, 'utf8'));
    expect(rows.filter((row: { disabled: boolean }) => row.disabled).map((row: { id: string }) => row.id)).toEqual([
      'skill-filesystem', 'tool-skill', 'upstream-skills', 'mcp-resources',
    ]);
    const plugin = await import(/* @vite-ignore */ pathToFileURL(rows.at(-1).insert[0].name).href);
    const filters: unknown[] = [];
    plugin.apply({ on(event: string, listener: (payload: unknown) => void) {
      expect(event).toBe('agent/created');
      for (let i = 0; i < 2; i++) listener({ agent: { ctx: { tools: { restrict: (filter: unknown) => filters.push(filter) } } } });
    } });
    patch.verify();
    const files = { allow: ['read', 'edit', 'write', 'glob', 'grep', 'read_image', 'apply_patch'] };
    expect(filters).toEqual([files, files]);
  } finally {
    patch.dispose();
  }
  expect(existsSync(patch.path)).toBe(false);
});

it('selects only model metadata and a known enabled subscription entry, never a desktop plugin path or secret', async () => {
  const codex = 'dsh-codex-subscription';
  const lib = join(desktop, 'node_modules', codex, 'lib');
  await mkdir(lib, { recursive: true });
  await writeFile(join(lib, 'index.js'), '');
  await writeFile(join(desktop, 'cordis.patch.yml'), `
- id: mcp-connector
  config: {token: private-token}
- id: codex-subscription
  name: private-module
- id: llm-pi-ai
  name: private-module
  config:
    providers:
      kimi:
        apiKeyEnv: KIMI_KEY
        headers: {Authorization: private-token}
        models: [{id: k3, headers: {Authorization: private-token}}]
`);
  for (const enabled of [true, false]) {
    await writeFile(join(desktop, 'package.json'), JSON.stringify({ dsh: { profile: { bundles: enabled ? [codex] : [] } } }));
    const patch = await dshPatch(home);
    try {
      const text = await readFile(patch.path, 'utf8');
      expect(text).not.toMatch(/private-|mcp-connector/);
      expect(text.includes(codex)).toBe(enabled);
      expect(JSON.parse(text)).toContainEqual({ id: 'llm-pi-ai', config: { providers: { kimi: { apiKeyEnv: 'KIMI_KEY', models: [{ id: 'k3' }] } } } });
    } finally {
      patch.dispose();
    }
  }
});

it('does not quote settings in a parse error', async () => {
  await writeFile(join(desktop, 'cordis.patch.yml'), 'token: [private-token');
  await expect(dshPatch(home)).rejects.toThrow(/^Cannot read DeepSeek Harness settings\. Check the Desktop profile\.$/);
});
