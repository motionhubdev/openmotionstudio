// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { FilmReview } from '../../../shared/api';
import { ExportDialog } from '../export-dialog';

it('requires a completed technical check and lets warnings through without calling the agent', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(HTMLDialogElement.prototype, { showModal: vi.fn(), close: vi.fn() });
  const host = document.createElement('div');
  const root = createRoot(host);
  const onReview = vi.fn();
  const onExport = vi.fn();
  const clean: FilmReview = { version: 1, checkedFrames: 3, issues: [] };
  const issue = { id: 'asset', kind: 'export' as const, text: 'Asset unavailable' };
  const render = (review: FilmReview | null, checking = false, checkError = '') => act(async () => root.render(
    <ExportDialog review={review} checking={checking} checkError={checkError} onReview={onReview}
      onClose={vi.fn()} onExport={onExport} />,
  ));
  const click = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    await render(null);
    click('.dialog-actions .accent');
    await render(clean, true);
    click('.dialog-actions .accent');
    await render(clean, false, 'Check failed');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Check failed');
    click('.dialog-actions .primary');
    await render({ ...clean, issues: [{ ...issue, severity: 'error' }] });
    click('.dialog-actions .primary');
    expect(onReview).toHaveBeenCalledTimes(2);
    expect(onExport).not.toHaveBeenCalled();
    await render({ ...clean, issues: [{ ...issue, severity: 'warning' }] });
    click('.quiet');
    expect(onReview).toHaveBeenCalledTimes(3);
    click('.dialog-actions .accent');
    expect(onExport).toHaveBeenCalledWith('original');
    await render(clean);
    expect(host.querySelector('.quiet')).toBeNull();
    click('.dialog-actions .accent');
    expect(onExport).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
