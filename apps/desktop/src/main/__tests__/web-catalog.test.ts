import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebCatalog } from '../web-catalog';
import { catalogDiagnostic } from '../network';

vi.mock('../network', () => ({ catalogDiagnostic: vi.fn() }));
const url = 'https://openmotion.studio/playbooks/index.json';
const directory = () => WebCatalog.json(url, (body) => body);
const refused = new Error('net::ERR_CONNECTION_REFUSED');
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it('shares a read, retries at 1 and 3 second intervals with fresh signals, and records each outcome', async () => {
  const catalog = directory();
  const get = vi.fn<typeof fetch>().mockRejectedValueOnce(refused).mockRejectedValueOnce(new Error('net::ERR_CONNECTION_RESET')).mockResolvedValueOnce(Response.json(['ok']));
  const first = catalog.read(get);
  const second = catalog.read(get, true);
  await vi.advanceTimersByTimeAsync(999);
  expect(get).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3000);
  expect(get).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(await first).toEqual({ value: ['ok'], refreshing: false, reason: undefined });
  expect(await second).toEqual(await first);
  expect(new Set(get.mock.calls.map(([, init]) => init?.signal)).size).toBe(3);
  expect(get.mock.calls.every(([, init]) => init?.redirect === 'error')).toBe(true);
  expect(vi.mocked(catalogDiagnostic).mock.calls.map(([, e]) => [e.attempt, e.result])).toEqual([
    [1, 'ERR_CONNECTION_REFUSED'], [2, 'ERR_CONNECTION_RESET'], [3, '200'],
  ]);
});

it('caps timeouts at three attempts, throttles background reads but not an explicit retry', async () => {
  const catalog = directory();
  const get = vi.fn<typeof fetch>().mockRejectedValue(new DOMException('timeout', 'TimeoutError'));
  const first = catalog.read(get);
  await vi.advanceTimersByTimeAsync(4000);
  expect((await first).reason).toBe('timeout');
  await catalog.read(get);
  await catalog.read(get, 'wait');
  expect(get).toHaveBeenCalledTimes(3);
  get.mockResolvedValueOnce(Response.json(['back']));
  expect((await catalog.read(get, true)).value).toEqual(['back']);
  expect(get).toHaveBeenCalledTimes(4);
});

it('lets a slow read finish after the initial five seconds without launching a second request', async () => {
  const catalog = directory();
  let finish!: (response: Response) => void;
  const get = vi.fn<typeof fetch>(() => new Promise((resolve) => { finish = resolve; }));
  const early = catalog.read(get);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await early).toMatchObject({ refreshing: true, reason: undefined });
  const late = catalog.read(get, 'wait');
  finish(Response.json(['late']));
  expect((await late).value).toEqual(['late']);
  expect(get).toHaveBeenCalledTimes(1);
});

it('never retries an HTTP refusal, a certificate error, a cancellation or malformed JSON', async () => {
  for (const answer of [new Response('', { status: 403 }), new Error('net::ERR_CERT_AUTHORITY_INVALID'), new DOMException('cancelled', 'AbortError'), new Response('{')]) {
    const get = vi.fn<typeof fetch>(async () => {
      if (answer instanceof Response) return answer;
      throw answer;
    });
    expect((await directory().read(get)).reason).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(1);
  }
});
