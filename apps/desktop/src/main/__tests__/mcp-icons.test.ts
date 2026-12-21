import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { McpIcons } from '../mcp-icons';

let dir: string;
const endpoint = 'https://host.example/private/mcp?key=secret';
const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
const icon = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
const get = vi.fn<typeof fetch>();
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oms-icons-'));
  vi.stubGlobal('fetch', get.mockReset());
});
afterEach(async () => { vi.unstubAllGlobals(); await rm(dir, { recursive: true, force: true }); });

it('backfills from the site once, never sending endpoint paths, cookies or auth to an icon service', async () => {
  const icons = new McpIcons(dir);
  get.mockResolvedValueOnce(new Response(`<link rel="icon" href="/favicon.ico"><link href='/big.png' rel='apple-touch-icon'>`))
    .mockResolvedValueOnce(new Response(svg));
  expect(await Promise.all([icons.load(endpoint), icons.load(endpoint)])).toEqual([icon, icon]);
  expect(await new McpIcons(dir).load(endpoint)).toBe(icon);
  expect(get.mock.calls.map(([url]) => url)).toEqual(['https://host.example/', 'https://host.example/big.png']);
  for (const [, options] of get.mock.calls) {
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'error' });
    expect(options?.headers).toBeUndefined();
  }
  expect(await readdir(dir)).toEqual([expect.stringMatching(/^[a-f0-9]{64}$/)]);
});

it('upgrades the cached favicon with a server icon and retains the upgrade across restarts', async () => {
  const icons = new McpIcons(dir);
  get.mockResolvedValueOnce(new Response('')).mockResolvedValueOnce(new Response('<svg></svg>'));
  expect(await icons.load(endpoint)).not.toBe(icon);
  get.mockResolvedValueOnce(new Response(svg));
  expect(await icons.load(endpoint, ['/official.svg'])).toBe(icon);
  expect(await new McpIcons(dir).load(endpoint, ['/official.svg'])).toBe(icon);
  expect(await icons.load(endpoint)).toBe(icon);
  expect(get).toHaveBeenCalledTimes(3);
});

it('ignores off-site, unsafe, oversized and non-image responses', async () => {
  get.mockResolvedValueOnce(new Response('<link rel=icon href="https://outside.example/a"><link rel=icon href=/large>'))
    .mockResolvedValueOnce(new Response(svg + ' '.repeat(300000))).mockResolvedValueOnce(new Response('<html>Sign in</html>'));
  expect(await new McpIcons(dir).load(endpoint, ['file:///x', '//elsewhere.example/i', 'https://user:pass@host.example/x'])).toBeUndefined();
  expect(get.mock.calls.map(([url]) => url)).toEqual(['https://host.example/', 'https://host.example/large', 'https://host.example/favicon.ico']);
  expect(await readdir(dir)).toEqual([]);
});

it('does not contact disabled or local servers, and accepts an inline server icon without a request', async () => {
  const icons = new McpIcons(dir);
  expect(await icons.load(endpoint, [], false)).toBeUndefined();
  expect(await icons.load('http://localhost:8080/mcp')).toBeUndefined();
  expect(await icons.load(endpoint, [icon])).toBe(icon);
  expect(get).not.toHaveBeenCalled();
});
