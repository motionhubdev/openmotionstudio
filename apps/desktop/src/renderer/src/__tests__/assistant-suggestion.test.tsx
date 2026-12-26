// @ts-expect-error jsdom ships no types. Keep plugin setup in Node.
import { JSDOM } from 'jsdom';
import { act, type ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';
import type { AgentEvent } from '../../../shared/api';

it('restores the project suggestion, takes live updates and never replaces a draft', { timeout: 60_000 }, async () => {
  const page = new JSDOM('<!doctype html>').window;
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', page.document);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const { createRoot } = await import('react-dom/client');
  const { Assistant } = await import('../assistant');
  page.HTMLElement.prototype.scrollTo = vi.fn();
  let emit!: (event: AgentEvent) => void;
  const conversation = vi.fn(async () => ({ items: [], running: false, skills: [], suggestion: 'Design keyframes' }));
  page.studio = {
    conversation, projectUsage: async () => null, skillCommands: async () => [], skills: async () => [],
    messageQueue: async () => ({ items: [], canSteer: false }), onMessageQueue: () => vi.fn(), onSettingsChanged: () => vi.fn(),
    onAgentEvent: (listener: typeof emit) => { emit = listener; return vi.fn(); },
  };
  const props = {
    draft: { text: '' }, marks: [], refs: [], referenceFiles: [], catalogue: [], providers: [], noteRequest: { n: 0 },
    ready: true, onDraft: vi.fn(), onWorking: vi.fn(),
  } as unknown as ComponentProps<typeof Assistant>;
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Assistant {...props} />));
    const field = host.querySelector('textarea[aria-label="Message"]')! as HTMLTextAreaElement;
    const key = (key: string) => act(() => { field.dispatchEvent(new page.KeyboardEvent('keydown', { key, bubbles: true })); });
    expect(field.placeholder).toBe('Design keyframes');
    key('Escape');
    expect(field.placeholder).not.toBe('Design keyframes');
    act(() => emit({ type: 'suggestion', text: 'Draw the tiger' }));
    expect(field.placeholder).toBe('Draw the tiger');
    key('Tab');
    expect(field.value).toBe('Draw the tiger');
    await act(async () => root.render(<Assistant key="other" {...props} draft={{ text: 'My draft' }} />));
    const other = host.querySelector('textarea[aria-label="Message"]')! as HTMLTextAreaElement;
    expect(other.value).toBe('My draft');
    expect(other.classList.contains('suggesting')).toBe(false);
    act(() => {
      Object.getOwnPropertyDescriptor(page.HTMLTextAreaElement.prototype, 'value')!.set!.call(other, '');
      other.dispatchEvent(new page.Event('input', { bubbles: true }));
    });
    expect(other.value).toBe('');
    expect(other.classList.contains('suggesting')).toBe(false);
  } finally {
    act(() => root.unmount());
    page.close();
    vi.unstubAllGlobals();
  }
});
