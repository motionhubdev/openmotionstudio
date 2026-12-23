// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ExportDialog } from '../export-dialog';

it('separates review, selected improvements and export without letting the person rewrite findings', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('studio', { filmChecklist: async () => [
    { item: 'Credits', ok: true }, { item: 'Timing', ok: false, note: 'Too long' }, { item: 'Audio' },
  ] });
  Object.assign(HTMLDialogElement.prototype, { showModal: vi.fn(), close: vi.fn() });
  const host = document.createElement('div');
  const root = createRoot(host);
  const onChecklist = vi.fn();
  const onExport = vi.fn();
  const render = (version: number) => act(async () => root.render(<ExportDialog version={version} canAsk review={null}
    checking={false} stale={false} error="" onCheck={vi.fn()} onClose={vi.fn()} onIssues={vi.fn()}
    onExport={onExport} onChecklist={onChecklist} />));
  const click = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click());
  try {
    await render(1);
    expect(host.querySelector('input[type=checkbox]')).toBeNull();
    expect(host.textContent).toMatch(/PassedCredits.*Needs attentionTimingToo long.*Not checkedAudio/);
    expect(onChecklist).not.toHaveBeenCalled();
    click('.checklist-heading button');
    expect(onChecklist.mock.calls).toEqual([[[]]]);
    click('[aria-label$="Timing"]');
    click('[aria-label$="Audio"]');
    click('[aria-label$="Audio"]');
    expect(host.textContent).toContain('Needs attentionTimingToo long');
    click('.export-checklist > button');
    expect(onChecklist.mock.calls).toEqual([[[]], [['Timing']]]);
    expect(onExport).not.toHaveBeenCalled();
    await render(2);
    expect(host.querySelector('.export-checklist > button')).toBeNull();
    click('.dialog-actions .accent');
    expect(onExport).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
