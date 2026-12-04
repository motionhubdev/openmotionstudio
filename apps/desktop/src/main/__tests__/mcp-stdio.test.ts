import { Client } from '@modelcontextprotocol/client';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { childEnv, findRuntime, runtimeArgs, stdioTransport } from '../mcp-stdio';

// The machine running the tests is not the one the tests describe: a runner's own Node in /usr/local/bin would be
// found. Only what a test puts in its own folder exists for findRuntime.
const machine = vi.hoisted(() => ({ dir: '' }));
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  const { resolve } = await import('node:path');
  return { ...fs, access: (path: string, mode?: number) => (resolve(path).startsWith(resolve(machine.dir)) ? fs.access(path, mode) : Promise.reject(Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' }))) };
});

let dir: string;
beforeEach(async () => (dir = machine.dir = await mkdtemp(join(tmpdir(), 'oms-stdio-'))));
afterEach(() => rm(dir, { recursive: true, force: true }));

const touch = async (...parts: string[]) => {
  const file = join(dir, ...parts);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, '');
  return file;
};

describe('finding a runtime where its vendor installs it (ADR 0033)', () => {
  it('starts npx as npm’s script under its own node, and takes nvm’s newest version', async () => {
    expect(await findRuntime('npx', 'darwin', dir, {})).toBeNull();
    await touch('.nvm/versions/node/v18.20.0/bin/node');
    await touch('.nvm/versions/node/v18.20.0/lib/node_modules/npm/bin/npx-cli.js');
    await touch('.nvm/versions/node/v22.11.0/bin/node');
    await touch('.nvm/versions/node/v22.11.0/lib/node_modules/npm/bin/npx-cli.js');
    // A node with no npm beside it is passed over.
    await touch('.nvm/versions/node/v23.0.0/bin/node');
    expect(await findRuntime('npx', 'darwin', dir, {})).toEqual({
      command: join(dir, '.nvm/versions/node/v22.11.0/bin/node'),
      prefix: [join(dir, '.nvm/versions/node/v22.11.0/lib/node_modules/npm/bin/npx-cli.js')],
    });
  });

  it('follows nvm-windows’ link and uv’s own installer, and never PATH', async () => {
    const link = join(dir, 'nvm4w', 'nodejs');
    const env = { NVM_SYMLINK: link, ProgramFiles: join(dir, 'Program Files'), PATH: join(dir, 'on-path') };
    await touch('on-path', 'npx.cmd');
    await touch('on-path', 'uvx.exe');
    expect(await findRuntime('npx', 'win32', dir, env)).toBeNull();
    expect(await findRuntime('uvx', 'win32', dir, env)).toBeNull();
    await touch('nvm4w', 'nodejs', 'node.exe');
    await touch('nvm4w', 'nodejs', 'node_modules', 'npm', 'bin', 'npx-cli.js');
    await touch('.local', 'bin', 'uvx.exe');
    expect(await findRuntime('npx', 'win32', dir, env)).toEqual({ command: join(link, 'node.exe'), prefix: [join(link, 'node_modules/npm/bin/npx-cli.js')] });
    expect(await findRuntime('uvx', 'win32', dir, env)).toEqual({ command: join(dir, '.local/bin/uvx.exe'), prefix: [] });
  });

  it('says yes to npx itself, since its question would reach the server', () => {
    expect(runtimeArgs('npx', ['a@1.0.0'])).toEqual(['--yes', 'a@1.0.0']);
    expect(runtimeArgs('uvx', ['a@1.0.0'])).toEqual(['a@1.0.0']);
  });
});

/** A stand-in MCP server over stdio, as the fake ACP agent stands in for one: its one tool answers with its environment. */
const STAND_IN = `
const rl = require('node:readline').createInterface({ input: process.stdin });
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
process.stderr.write('started with ' + (process.env.ACME_KEY || 'no key') + '\\n');
rl.on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') send({ id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'stand-in', version: '1.0.0' } } });
  else if (m.method === 'tools/list') send({ id: m.id, result: { tools: [{ name: 'env', inputSchema: { type: 'object' } }] } });
  else if (m.method === 'tools/call') send({ id: m.id, result: { content: [{ type: 'text', text: JSON.stringify({ env: process.env, argv: process.argv.slice(2), cwd: process.cwd() }) }] } });
});
rl.on('close', () => process.exit(0));
`;

describe('a local server’s child', () => {
  it('gets the platform’s few variables, the person’s proxy, the runtime first on PATH and what was declared, and no other', async () => {
    const env = childEnv({ command: join('/opt', 'node', 'bin', 'node'), prefix: [] }, { ACME_KEY: 'k' }, { PATH: '/usr/bin', HTTPS_PROXY: 'http://proxy:8080', npm_config_registry: 'https://registry.example', ANTHROPIC_API_KEY: 'sk-ant' });
    expect(env).toEqual({ HTTPS_PROXY: 'http://proxy:8080', npm_config_registry: 'https://registry.example', PATH: [join('/opt', 'node', 'bin'), '/usr/bin'].join(delimiter), ACME_KEY: 'k' });
  });

  it('is started with only its declared environment, and its stderr is kept with its secrets masked', async () => {
    const script = join(dir, 'server.js');
    await writeFile(script, STAND_IN);
    process.env.OMS_TEST_STUDIO_SECRET = 'studio-only';
    try {
      const { transport, stderr } = stdioTransport({ command: process.execPath, prefix: [script] }, 'uvx', ['--flag'], { ACME_KEY: 'acme-secret-123' }, ['acme-secret-123']);
      const client = new Client({ name: 'test', version: '0.0.0' });
      await client.connect(transport);
      expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['env']);
      const result = await client.callTool({ name: 'env', arguments: {} });
      const seen = JSON.parse((result.content as { text: string }[])[0]!.text) as { env: Record<string, string>; argv: string[] };
      await client.close();
      expect(seen.argv).toEqual(['--flag']);
      expect(seen.env.ACME_KEY).toBe('acme-secret-123');
      expect(seen.env.OMS_TEST_STUDIO_SECRET).toBeUndefined();
      expect(Object.keys(seen.env).find((k) => k.toUpperCase() === 'PATH') && seen.env[Object.keys(seen.env).find((k) => k.toUpperCase() === 'PATH')!]!.split(delimiter)[0]).toBe(dirname(process.execPath));
      expect(stderr()).toBe('started with ••••');
    } finally {
      delete process.env.OMS_TEST_STUDIO_SECRET;
    }
  });
});
