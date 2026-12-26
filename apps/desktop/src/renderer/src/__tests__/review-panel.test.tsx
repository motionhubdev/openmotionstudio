// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { FilmIssue } from '../../../shared/api';
import { ReviewPanel } from '../review-panel';

it('fixes only selected or blocking issues and exposes export only for a current, nonblocking result', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(HTMLDialogElement.prototype, { showModal: vi.fn(), close: vi.fn() });
  const host = document.createElement('div');
  const root = createRoot(host);
  const handlers = { onSeek: vi.fn(), onFix: vi.fn(), onCheck: vi.fn(), onClose: vi.fn(), onExport: vi.fn() };
  const warning: FilmIssue = { id: 'w', severity: 'warning', kind: 'layout', text: 'Large image' };
  const first: FilmIssue = { id: 'a', severity: 'error', kind: 'runtime', text: 'Missing image', time: 0 };
  const second: FilmIssue = { id: 'b', severity: 'error', kind: 'export', text: 'Invalid format' };
  const render = (issues: FilmIssue[], stale = false, checking = false) => act(async () => root.render(
    <ReviewPanel {...handlers} canAsk review={{ issues, checkedFrames: 3, version: 1 }}
      stale={stale} checking={checking} disabled={false} error="" />,
  ));
  const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label);
  try {
    await render([{ ...first, kind: 'build', text: 'X [ERROR] Could not resolve "./missing"\n\n    film.tsx:1:8:' }]);
    expect(host.textContent).toContain('./missing');
    expect(host.textContent).toContain('film.tsx:1');
    await render([warning, first, second]);
    expect(button('Export MP4')).toBeUndefined();
    host.querySelector<HTMLButtonElement>('[data-tip="Show in preview"]')!.click();
    expect(handlers.onSeek).toHaveBeenCalledWith(0);
    button('Ask AI to fix')!.click();
    button('Ask AI to fix all errors')!.click();
    expect(handlers.onFix.mock.calls).toEqual([[[first]], [[first, second]]]);
    await render([warning], true);
    expect(button('Export MP4')).toBeUndefined();
    expect(button('Ask AI to fix')).toBeUndefined();
    await render([], false, true);
    expect(button('Export MP4')).toBeUndefined();
    expect(button('Check again')!.disabled).toBe(true);
    await render([warning]);
    button('Export MP4')!.click();
    expect(handlers.onExport).toHaveBeenCalledOnce();
    expect(handlers.onCheck).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
