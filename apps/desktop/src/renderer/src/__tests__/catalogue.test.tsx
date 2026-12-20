// @ts-expect-error jsdom ships no types. Keep the global test setup in Node so it can read plugins from file URLs.
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Providers } from '../../../shared/api';
import { ModelCatalogue, ModelCatalogueNotice, RetryNotice, useCatalogue } from '../catalogue';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  const page: Window = new JSDOM('<!doctype html>').window;
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', page.document);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

type List = { entries: string[]; error?: string; refreshing?: boolean };
function Library({ read, active = true }: { read(retry?: boolean | 'wait'): Promise<List>; active?: boolean }) {
  const list = useCatalogue(read, active);
  return <>{list.data?.entries.join(',')}<RetryNotice busy={list.busy} error={list.error} loading="Loading" retry={() => void list.load(true)} /></>;
}

it('keeps cached entries visible through refresh, failure and retry, and retries on reconnect only while failed', async () => {
  let finish!: (data: List) => void;
  const read = vi.fn<() => Promise<List>>()
    .mockResolvedValueOnce({ entries: ['old'], refreshing: true })
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ entries: ['new'] });
  await act(async () => root.render(<Library read={read} />));
  expect(read.mock.calls).toEqual([[], ['wait']]);
  expect(host.textContent).toBe('oldLoading');
  expect(host.querySelector('button')).toBeNull();
  await act(async () => finish({ entries: ['old'], error: 'unavailable' }));
  expect(host.textContent).toBe('oldunavailableRetry');
  await act(async () => host.querySelector('button')!.click());
  expect(host.textContent).toBe('oldofflineRetry');
  await act(async () => { window.dispatchEvent(new window.Event('online')); });
  expect(host.textContent).toBe('new');
  await act(async () => { window.dispatchEvent(new window.Event('online')); });
  expect(read.mock.calls).toEqual([[], ['wait'], [true], [true]]);
});

it('ignores a late answer from a previous visit', async () => {
  let finish!: (data: List) => void;
  const read = vi.fn<() => Promise<List>>()
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce({ entries: ['current'] });
  await act(async () => root.render(<Library read={read} />));
  await act(async () => root.render(<Library read={read} active={false} />));
  await act(async () => root.render(<Library read={read} />));
  await act(async () => finish({ entries: [], error: 'expired' }));
  expect(host.textContent).toBe('current');
});

it('waits for the model catalogue but never replaces a newer provider edit with the outstanding answer', async () => {
  const snapshot: Providers = { providers: [], active: null, weakKeyStorage: false, catalogue: [] };
  let finish!: (data: Providers) => void;
  const read = vi.fn<() => Promise<Providers>>()
    .mockResolvedValueOnce({ ...snapshot, catalogueRefreshing: true })
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
    .mockResolvedValueOnce({ ...snapshot, active: 'saved' });
  function Models() {
    const models = useCatalogue(read);
    return <ModelCatalogue.Provider value={models}>
      {models.data?.active}<ModelCatalogueNotice />
      <button data-save onClick={() => void models.load({ ...snapshot, active: 'saved', catalogueError: 'offline' })} />
    </ModelCatalogue.Provider>;
  }
  await act(async () => root.render(<Models />));
  expect(host.textContent).toBe('Loading models…');
  await act(async () => host.querySelector<HTMLButtonElement>('[data-save]')!.click());
  await act(async () => finish(snapshot));
  expect(host.textContent).toBe('savedofflineRetry');
  await act(async () => host.querySelector<HTMLButtonElement>('[role="status"] button')!.click());
  expect(host.textContent).toBe('saved');
  expect(read.mock.calls).toEqual([[], ['wait'], [true]]);
});
