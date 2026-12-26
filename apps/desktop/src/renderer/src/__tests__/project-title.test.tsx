// @ts-expect-error jsdom ships no types. Keep plugin setup in Node.
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import type { Project } from '../../../shared/api';

it('labels working titles and only confirms an unchanged one with Enter', { timeout: 60_000 }, async () => {
  const page = new JSDOM('<!doctype html>').window;
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', page.document);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const { createRoot } = await import('react-dom/client');
  const { ProjectMenu } = await import('../project-view');
  const { displayTitle } = await import('../project-title');
  const setTitle = vi.fn(async () => {});
  page.studio = { setTitle };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const project = { name: 'OMS-20261226-01', path: '/film', display: '/film', film: true };
  const render = (fields: Partial<Project>) => act(() => root.render(
    <ProjectMenu project={{ ...project, ...fields }} onError={vi.fn()} onVersions={vi.fn()} onReferences={vi.fn()} />,
  ));
  const edit = () => {
    act(() => { host.querySelector('button')!.dispatchEvent(new page.MouseEvent('dblclick', { bubbles: true })); });
    return host.querySelector('input')!;
  };
  try {
    render({});
    expect(host.textContent).toBe(project.name);
    render({ provisionalTitle: '' });
    expect(host.textContent).toBe('Untitled');
    expect(displayTitle({ ...project, provisionalTitle: '' }, '未命名')).toBe('未命名');
    render({ provisionalTitle: 'Tiger' });
    expect(host.textContent).toBe('Untitled Tiger');
    const input = edit();
    expect(input.value).toBe('Tiger');
    expect(input.dataset.updateDraft).toBe('false');
    act(() => input.blur());
    expect(setTitle).not.toHaveBeenCalled();
    const retry = edit();
    act(() => { retry.dispatchEvent(new page.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(setTitle).toHaveBeenCalledExactlyOnceWith('Tiger');
    render({ provisionalTitle: 'Tiger', title: 'Untitled' });
    expect(host.textContent).toBe('Untitled');
    expect(host.querySelector('.untitled-badge')).toBeNull();
  } finally {
    act(() => root.unmount());
    page.close();
    vi.unstubAllGlobals();
  }
});
