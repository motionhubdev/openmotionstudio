import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BaseWindow, Rectangle, Screen } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorBounds } from '../editor-bounds';

let root: string;
const primary = { x: 0, y: 32, width: 1280, height: 720 };
const left = { x: -1920, y: 0, width: 1920, height: 1080 };
const saved = { x: -1680, y: 48, width: 1250, height: 750 };

beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'oms-editor-bounds-')); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

function displays(area = primary) {
  const screen = Object.assign(new EventEmitter(), {
    connected: true,
    getPrimaryDisplay: () => ({ workArea: area }),
    getDisplayMatching: (rect: Rectangle) => ({ workArea: screen.connected && rect.x < 0 ? left : area }),
  });
  return screen as unknown as Screen & { connected: boolean };
}

function editor(normal: Rectangle, maximized = false) {
  let current = normal;
  return Object.assign(new EventEmitter(), {
    isDestroyed: () => false, isFullScreen: () => false, isMinimized: () => false,
    isMaximized: () => maximized, getNormalBounds: () => normal,
    getBounds: () => maximized ? left : current,
    setBounds: (rect: Rectangle) => { current = rect; }, setMinimumSize: vi.fn(),
  }) as unknown as BaseWindow;
}

describe('editor window placement', () => {
  it('keeps the normal rectangle, maximization and pending closes at exit without storing project names', async () => {
    const report = vi.fn();
    const store = await EditorBounds.load(root, displays(), report);
    const closing = editor(saved, true);
    store.track('/private/story', closing);
    store.remember('/private/story', closing);
    closing.emit('closed');
    store.rename('/private/story', '/private/film');
    store.track('/private/other', editor(primary));
    await store.flush();
    const text = await readFile(join(root, 'editor-bounds.json'), 'utf8');
    expect(text).not.toMatch(/private|story|film|other/);
    expect(Object.keys(JSON.parse(text))).toHaveLength(2);
    const loaded = await EditorBounds.load(root, displays(), report);
    expect(loaded.forProject('/private/film')).toMatchObject({ ...saved, maximized: true });
    expect(loaded.forProject('/private/other')).toMatchObject({ ...primary, maximized: false });
    expect(report).not.toHaveBeenCalled();
  });

  it('cascades new windows inside the work area without displacing a saved position', async () => {
    const store = await EditorBounds.load(root, displays(), vi.fn());
    const origins = new Set<string>();
    for (const name of ['a', 'b', 'c', 'd']) {
      const rect = store.forProject(name);
      origins.add(`${rect.x}:${rect.y}`);
      expect(rect.x).toBeGreaterThanOrEqual(primary.x);
      expect(rect.y).toBeGreaterThanOrEqual(primary.y);
      expect(rect.x + rect.width).toBeLessThanOrEqual(primary.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(primary.y + primary.height);
      store.track(name, editor(rect));
    }
    expect(origins.size).toBe(4);
    await store.flush();
    expect(store.forProject('a')).toMatchObject({ x: 28, y: 60 });
  });

  it('recovers a disconnected display both on screen removal and when reopening on a smaller screen', async () => {
    const small = { x: 8, y: 16, width: 840, height: 540 };
    const screen = displays(small);
    const store = await EditorBounds.load(root, screen, vi.fn());
    const window = editor(saved);
    store.track('/film', window);
    store.remember('/offline', window);
    screen.connected = false;
    screen.emit('display-removed');
    expect(window.getBounds()).toEqual(small);
    expect(window.setMinimumSize).toHaveBeenCalledWith(small.width, small.height);
    expect(store.forProject('/offline')).toMatchObject({ ...small, minWidth: small.width, minHeight: small.height });
    await store.flush();
  });

  it('reports invalid bounds and leaves the original storage untouched', async () => {
    const file = join(root, 'editor-bounds.json');
    const invalid = JSON.stringify({ ['a'.repeat(64)]: { ...saved, width: -1, maximized: false } });
    await writeFile(file, invalid);
    const report = vi.fn();
    const store = await EditorBounds.load(root, displays(), report);
    expect(report).toHaveBeenCalledWith(expect.any(Error));
    store.remember('/new', editor(primary));
    await store.flush();
    expect(await readFile(file, 'utf8')).toBe(invalid);
  });
});
