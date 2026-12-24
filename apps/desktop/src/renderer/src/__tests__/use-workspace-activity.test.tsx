// @ts-expect-error jsdom ships no types. Keep plugin setup in Node.
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentEvent, BrowserState } from '../../../shared/api';
import { useWorkspaces } from '../use-workspaces';

let root: Root;
let current: ReturnType<typeof useWorkspaces>;
let agent: (event: AgentEvent) => void;
let browser: (state: Pick<BrowserState, 'driver' | 'seconds'>) => void;
let snapshot: typeof browser;
let voice: (progress: { done: number; of: number }) => void;
const locate = vi.fn();
function Probe() {
  current = useWorkspaces(['edit', 'browser', 'assets', 'voice', 'motions'], locate, false);
  return null;
}

beforeEach(() => {
  const page: Window = new JSDOM('<!doctype html>').window;
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', page.document);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(page, { studio: {
    browserState: () => new Promise<Parameters<typeof browser>[0]>(resolve => { snapshot = resolve; }),
    onBrowserState: (listener: typeof browser) => { browser = listener; return vi.fn(); },
    onAgentEvent: (listener: typeof agent) => { agent = listener; return vi.fn(); },
    onVoiceProgress: (listener: typeof voice) => { voice = listener; return vi.fn(); },
  } });
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
});
afterEach(() => {
  act(() => root.unmount());
  window.close();
  vi.unstubAllGlobals();
});

it('keeps live recording ahead of a stale snapshot and stops when control returns', async () => {
  act(() => browser({ driver: 'agent' }));
  expect(current.activity.browser).toBe('The agent is browsing');
  act(() => browser({ driver: 'recording', seconds: 62 }));
  await act(async () => snapshot({ driver: 'person' }));
  expect(current).toMatchObject({ activity: { browser: 'Recording 1:02' }, recording: true });
  act(() => browser({ driver: 'person' }));
  expect(current).toMatchObject({ activity: {}, recording: false });
});

it('tracks overlapping calls by id, ignores manual narration and clears interrupted turns', () => {
  act(() => voice({ done: 1, of: 2 }));
  expect(current.activity).toEqual({});
  act(() => {
    agent({ type: 'tool', id: 's', name: 'search_motions', summary: '' });
    agent({ type: 'tool', id: 'm', name: 'use_motion', summary: '' });
    agent({ type: 'tool', id: 'v', name: 'voice_lines', summary: '' });
  });
  expect(current.activity).toEqual({ motions: 'Adding a motion', voice: 'Generating narration' });
  act(() => {
    agent({ type: 'tool-result', id: 'm', ok: false, text: '' });
    voice({ done: 2, of: 3 });
  });
  expect(current.activity).toEqual({ motions: 'Searching for motions', voice: 'Voicing 2 of 3 lines' });
  act(() => agent({ type: 'end' }));
  expect(current.activity).toEqual({});
});

it('does not take the editor away and does not resurrect a dismissed recording on every tick', () => {
  act(() => browser({ driver: 'recording', seconds: 1 }));
  expect(current.tabs).toEqual(['edit', 'browser']);
  expect(current.active).toBe('edit');
  act(() => current.onClose('browser'));
  act(() => browser({ driver: 'recording', seconds: 2 }));
  expect(current.tabs).toEqual(['edit']);
  act(() => browser({ driver: 'person' }));
  act(() => browser({ driver: 'agent' }));
  expect(current.tabs).toEqual(['edit', 'browser']);
  act(() => current.onOpen('browser'));
  act(() => browser({ driver: 'person' }));
  expect(current.tabs).toEqual(['edit', 'browser']);
});

it('only follows when invited, yields to manual navigation and defers targeting until a person opens the request', () => {
  act(() => current.follow(true));
  act(() => browser({ driver: 'agent' }));
  expect(current.active).toBe('browser');
  act(() => current.onOpen('edit'));
  expect(current.following).toBe(false);
  const request = { workspace: 'assets', target: 'media/logo.png', participation: true } as const;
  act(() => current.request(request, false));
  expect(current.pending).toBe('assets');
  expect(current.active).toBe('edit');
  expect(locate).not.toHaveBeenCalled();
  act(() => current.onOpen('assets'));
  expect(locate).toHaveBeenCalledWith(request);
  expect(current.pending).toBeNull();
});

it('keeps typing uninterrupted even when following', () => {
  act(() => current.follow(true));
  document.body.appendChild(document.createElement('textarea')).focus();
  act(() => browser({ driver: 'agent' }));
  expect(current.active).toBe('edit');
  expect(current.tabs).toContain('browser');
});
