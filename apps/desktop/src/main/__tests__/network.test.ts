import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { studioFetch, useNetwork } from '../network';

it('uses the desktop session without ambient credentials and never retries directly', async () => {
  const send = vi.fn().mockRejectedValue(new Error('net::ERR_PROXY_CONNECTION_FAILED'));
  useNetwork({ fetch: send });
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
