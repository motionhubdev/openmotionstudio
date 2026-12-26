// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, expect, it, vi } from 'vitest';
import type { MediaImportEvent } from '../../../shared/api';
import { MediaImports } from '../media-import';

const file = { name: '🌸 歌曲.mp4', seconds: 5195, bytes: 1048576 };
const reply = vi.fn(async () => {});
const host = document.createElement('div');
let emit: (event: MediaImportEvent) => void;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('studio', {
    onMediaImport(listener: typeof emit) { emit = event => act(() => listener(event)); return vi.fn(); },
    respondMediaImport: reply,
  });
  Object.assign(HTMLDialogElement.prototype, { showModal: vi.fn(), close: vi.fn() });
  const root = createRoot(host);
  act(() => root.render(<MediaImports />));
  return () => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    reply.mockClear();
  };
});
const click = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click());

it('offers a non-destructive trim, cancellation and a full-file fallback on failure', () => {
  emit({ id: 'a', type: 'choose', files: [file] });
  expect(host.textContent).toContain(file.name);
  expect(host.textContent).toContain('01:26:35');
  click('.primary');
  click('.primary');
  expect(reply).toHaveBeenCalledExactlyOnceWith('a', ['trim']);
  emit({ id: 'b', type: 'progress', name: file.name, percent: 39, trimming: true });
  expect(host.querySelector('progress')?.value).toBe(39);
  click('.quiet');
  expect(reply).toHaveBeenLastCalledWith('b', []);
  emit({ id: 'c', type: 'choose', files: [file], error: 'No space left' });
  expect(host.querySelector('[role=alert]')?.textContent).toContain('No space left');
  click('.button:not(.primary)');
  expect(reply).toHaveBeenLastCalledWith('c', ['full']);
  emit({ id: 'c', type: 'done' });
  expect(host.childElementCount).toBe(0);
});

it('keeps batch choices in order and never defaults unknown durations to trimming', () => {
  emit({ id: 'batch', type: 'choose', files: [file, { ...file, seconds: 0 }] });
  expect(host.querySelectorAll('[role=combobox]')).toHaveLength(3);
  click('.primary');
  expect(reply).toHaveBeenCalledWith('batch', ['trim', 'skip']);
  emit({ id: 'unknown', type: 'choose', files: [{ ...file, seconds: 0 }] });
  expect(host.querySelectorAll('.button')).toHaveLength(1);
  act(() => { host.querySelector('dialog')!.dispatchEvent(new Event('cancel')); });
  expect(reply).toHaveBeenLastCalledWith('unknown', []);
});
