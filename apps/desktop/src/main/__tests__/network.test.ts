import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { log } from '../log';
import { catalogDiagnostic, studioFetch, useNetwork } from '../network';

vi.mock('../log', () => ({ log: vi.fn() }));

it('skips proxy diagnostics without a desktop session', async () => {
  vi.resetModules();
  const network = await import('../network');
  vi.mocked(log).mockClear();
  await network.catalogDiagnostic('https://openmotion.studio/api/models', { attempt: 1, elapsedMs: 1, result: '200' });
  expect(log).not.toHaveBeenCalled();
});

it('records only fixed public endpoints, the preferred proxy type and safe outcomes', async () => {
  const resolveProxy = vi.fn().mockResolvedValueOnce('PROXY user:secret@internal:7890; DIRECT')
    .mockResolvedValueOnce('DIRECT').mockResolvedValueOnce('SOCKS5 private:8080');
  useNetwork({ fetch: vi.fn(), resolveProxy });
  for (const [target, proxy, result] of [
    ['openmotion.studio/playbooks/index.json', 'PROXY', 'ERR_CONNECTION_REFUSED'],
    ['openmotion.studio/api/models', 'DIRECT', '200'],
    ['motionhub.dev/api/motions.json', 'SOCKS5', 'TimeoutError'],
  ] as const) {
    const event = { attempt: 2, elapsedMs: 123, result };
    await catalogDiagnostic(`https://user:secret@${target}?token=private#secret`, event);
    expect(resolveProxy).toHaveBeenLastCalledWith(`https://${target}`);
    expect(log).toHaveBeenLastCalledWith('catalog.request', { target, proxy, ...event });
  }
});

it('does not expose custom URLs, proxy failures or arbitrary result text', async () => {
  const resolveProxy = vi.fn().mockRejectedValueOnce(new Error('private address')).mockResolvedValue('PRIVATE secret');
  useNetwork({ fetch: vi.fn(), resolveProxy });
  for (const url of ['https://internal.invalid/private?secret', 'https://openmotion.studio/private', 'malformed']) {
    await catalogDiagnostic(url, { attempt: 1, elapsedMs: 4, result: 'ERR_PRIVATE_SECRET' });
    expect(log).toHaveBeenLastCalledWith('catalog.request', { target: 'custom', proxy: 'unknown', attempt: 1, elapsedMs: 4, result: 'unknown' });
  }
});

it('uses the desktop session without ambient credentials and never retries directly', async () => {
  const send = vi.fn().mockRejectedValue(new Error('net::ERR_PROXY_CONNECTION_FAILED'));
  useNetwork({ fetch: send, resolveProxy: vi.fn() });
  const url = new URL('https://example.invalid/catalog');
  const signal = new AbortController().signal;
  await expect(studioFetch(url, { signal, redirect: 'error', credentials: 'include' })).rejects.toThrow('ERR_PROXY_CONNECTION_FAILED');
  expect(send).toHaveBeenCalledWith(url.href, { signal, redirect: 'error', credentials: 'omit' });
  const request = new Request(url, { method: 'POST', body: 'message' });
  await expect(studioFetch(request)).rejects.toThrow('ERR_PROXY_CONNECTION_FAILED');
  expect(send.mock.calls[1]?.[0]).toBe(request);
  for (const address of ['file:///private', 'oms-preview://project/file']) await expect(studioFetch(address)).rejects.toThrow('HTTP');
  expect(send).toHaveBeenCalledTimes(2);
});

it('routes main-process web requests through studioFetch, not the Node global', () => {
  const root = join(__dirname, '..');
  const bypasses = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => {
    if (!file.endsWith('.ts') || file.includes('__tests__') || file === 'network.ts' || file === join('plugins', 'chrome-host.ts')) return false;
    return readFileSync(join(root, file), 'utf8').split('\n').some((line) =>
      !/^\s*(?:\/\/|\*)/.test(line) && /(?<![\w.])(?:globalThis\.)?fetch\s*\(|(?:=|\?\?)\s*(?:globalThis\.)?fetch\b/.test(line));
  });
  expect(bypasses, 'Use studioFetch from network.ts so desktop requests follow the system proxy.').toEqual([]);
});
