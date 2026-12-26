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
  const clean: FilmReview = { version: 1, checkedFrames: 3, issues: [], film: {
    width: 1920, height: 1080, fps: 30, seconds: 6, scenes: [], layers: [], sounds: [], captions: false, voice: null, narration: [], speech: {},
  } };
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
    expect(onExport).toHaveBeenCalledWith(expect.objectContaining({ resolution: 'original', fps: 0, preset: 'original', codec: 'h264' }));
    await render(clean);
    expect(host.querySelector('.quiet')).toBeNull();
    click('.dialog-actions .accent');
    expect(onExport).toHaveBeenCalledTimes(2);
    // Saved preferences describe a choice, not a copy of the previous film's dimensions.
    await act(async () => root.render(null));
    const saved = { ...onExport.mock.calls[0]![0], resolution: '720', fps: 60, codec: 'hevc', muted: true };
    localStorage.setItem('oms.exportPreferences', JSON.stringify(saved));
    await render({ ...clean, film: { ...clean.film!, width: 1080, height: 1920 } });
    expect(host.querySelector('.export-summary')?.textContent).toContain('720 × 1280 · 60');
    expect(host.querySelector('.export-summary')?.textContent).toContain('H.265');
    click('.dialog-actions .accent');
    expect(onExport).toHaveBeenLastCalledWith(saved);
    await act(async () => root.render(null));
    localStorage.setItem('oms.exportPreferences', 'not JSON');
    await render(clean);
    expect(host.querySelector('.export-summary')?.textContent).toContain('1920 × 1080 · 30');
  } finally {
    act(() => root.unmount());
    localStorage.removeItem('oms.exportPreferences');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
