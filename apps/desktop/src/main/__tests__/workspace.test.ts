import { mkdtemp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { ProjectHistory } from '../history';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { CHANNELS, EVENTS } from '../../shared/api';
import { defaultPreferences } from '../../shared/export-presets';
import * as review from '../film/review';
import * as capture from '../film/capture';
import * as chrome from '../film/chrome';
import { answerNextSave, createWorkspace, renamedExport } from '../workspace';
import { CodexAdapter } from '../agent/codex';
import * as harness from '../agent/external';
import * as registry from '../plugins/registry';
import * as studio from '../agent/studio-mcp';
import { shell } from 'electron';
import { officialSkills } from '../skill-catalog';
import { BuiltInAdapter, NATIVE_SESSION } from '../agent/builtin';
import { runTool } from '../agent/tools';
import { askCatalogue, forgetCatalogue } from '../models/catalogue';
import { builtinGuide } from '../agent/builtin-guides';
import { rememberProject, projectAt } from '../project';
import { BLENDER, blenderBinding } from '../blender';

const mocks = vi.hoisted(() => ({ root: '', delayAbort: false, usageFails: false, turns: [] as any[], watchers: [] as any[] }));
vi.mock('electron', () => ({
  powerSaveBlocker: { start: () => 1, stop: vi.fn() },
  app: { getAppPath: () => mocks.root, getPath: () => mocks.root, getVersion: () => '0.0.0', getLocale: () => 'en-US' },
  safeStorage: { getSelectedStorageBackend: () => 'gnome_libsecret' },
  BrowserWindow: { fromWebContents: () => null },
  shell: { showItemInFolder: vi.fn() },
}));
vi.mock('../film/film', async (original) => ({
  ...await original<typeof import('../film/film')>(),
  watchFilm: vi.fn(async (dir, onBuild) => {
    const watcher = { dir, dispose: vi.fn(), rebuild: vi.fn() };
    mocks.watchers.push(watcher);
    onBuild({ ok: true, version: 1, errors: [] });
    return watcher;
  }),
}));
vi.mock('../agent/loop', async (original) => ({
  ...await original<typeof import('../agent/loop')>(),
  // The loop's outcome, with the account every turn carries.
  runTurn: vi.fn(async (context) => ({
    usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0, calls: 1, seconds: 1 },
    ...await new Promise<object>((done) => {
      mocks.turns.push({ context, done });
      context.signal.addEventListener('abort', () => { if (!mocks.delayAbort) done({ ok: false, notice: { text: 'Stopped.', error: false } }); }, { once: true });
    }),
  })),
}));
vi.mock('../usage', async (original) => ({
  ...await original<typeof import('../usage')>(),
  recordUsage: vi.fn(async (...args: Parameters<typeof import('../usage').recordUsage>) => {
    if (mocks.usageFails) throw new Error('EACCES: permission denied');
    return (await original<typeof import('../usage')>()).recordUsage(...args);
  }),
}));
// The local model these tests save is no server: it answers the picture test (ADR 0031) as one that reads images would.
vi.mock('../agent/test-connection', async (original) => ({
  ...await original<typeof import('../agent/test-connection')>(),
  seesPicture: vi.fn(async () => true),
}));

function windowStub() {
  return {
    webContents: { send: vi.fn() },
    isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: vi.fn(() => true),
    focus: vi.fn(), setTitle: vi.fn(),
  };
}
const workspaces: ReturnType<typeof createWorkspace>[] = [];
function workspace() {
  const window = windowStub();
  const changed = vi.fn();
  const state = createWorkspace(window as never, changed);
  workspaces.push(state);
  return { state, window, changed };
}
const call = (state: ReturnType<typeof createWorkspace>, channel: string, ...args: unknown[]) =>
  state.handlers.get(channel)!({} as never, ...args);

let a: string;
let b: string;
beforeAll(async () => {
  mocks.root = await mkdtemp(join(tmpdir(), 'oms-windows-'));
  // Saving the local test provider must not wait on the public model directory.
  await askCatalogue(vi.fn(async () => Response.json({ ways: {} })));
});
afterAll(async () => {
  forgetCatalogue();
  await rm(mocks.root, { recursive: true, force: true });
});
beforeEach(async () => {
  const folder = await mkdtemp(join(mocks.root, 'case-'));
  mocks.turns.length = 0;
  mocks.delayAbort = false;
  mocks.usageFails = false;
  mocks.watchers.length = 0;
  a = join(folder, 'a'); b = join(folder, 'b');
  for (const path of [a, b]) {
    await mkdir(path);
    await writeFile(join(path, 'film.tsx'), 'export default function Film() { return null; }');
    await rememberProject(join(mocks.root, 'projects.json'), projectAt(path));
  }
});
afterEach(async () => {
  await Promise.all(workspaces.splice(0).map((w) => w.close()));
});

it('keeps projects, build events and cleanup with the window that opened them', async () => {
  const first = workspace(); const second = workspace();
  await Promise.all([first.state.open(projectAt(a)), second.state.open(projectAt(b))]);
  expect(first.state.previewSource()).toBe(a);
  expect(second.state.previewSource()).toBe(b);
  // A build is told once, with where its final verification stands, measured after the build.
  await vi.waitFor(() => expect(first.window.webContents.send).toHaveBeenCalledExactlyOnceWith(EVENTS.build, { ok: true, version: 1, errors: [], verification: 'unverified' }));
  await vi.waitFor(() => expect(second.window.webContents.send).toHaveBeenCalledExactlyOnceWith(EVENTS.build, { ok: true, version: 1, errors: [], verification: 'unverified' }));
  await first.state.close();
  expect(mocks.watchers.find((w) => w.dir === a).dispose).toHaveBeenCalledOnce();
  expect(mocks.watchers.find((w) => w.dir === b).dispose).not.toHaveBeenCalled();
  expect(second.state.previewSource()).toBe(b);
});

it('rejects unknown paths and unrelated library films without replacing the editor preview', async () => {
  const { state } = workspace();
  await state.open(projectAt(a));
  await expect(call(state, CHANNELS.playbookExample, { folder: 'weekly' }, join(a, 'unlisted'))).rejects.toThrow('not in your library');
  await expect(call(state, CHANNELS.playbookExample, { folder: 'weekly' }, b)).rejects.toThrow('not made from this playbook');
  expect(state.exampleSource()).toBeNull();
  expect(state.previewSource()).toBe(a);
});

it('previews changed and deleted sources without duplicating media or switching the live project', async () => {
  const { state } = workspace();
  await mkdir(join(a, 'media'));
  await writeFile(join(a, 'media', 'my movie.mp4'), 'not copied');
  const original = `import { headline } from './parts/title'; import movie from './media/my movie.mp4'; export default [headline, movie];`;
  const film = join(a, 'film.tsx');
  await writeFile(film, original);
  const history = new ProjectHistory(a, 'Replace');
  await history.write('film.tsx', 'export default "current";');
  await history.record([{ path: 'parts/title.ts', before: Buffer.from('export const headline = "historical";'), after: null }]);
  await state.open(projectAt(a));
  const result = await call(state, CHANNELS.previewHistory, history.checkpoint);
  expect(result).toMatchObject({ build: { ok: true }, changes: [{ path: 'film.tsx', kind: 'modified' }, { kind: 'added' }] });
  const shown = state.historySource()!;
  const code = await readFile(join(shown.output, 'film-1.js'), 'utf8');
  expect(code).toContain('historical');
  expect(code).toContain('build/asset-0.mp4');
  expect(shown.assets.get('/build/asset-0.mp4')).toBe('/project/media/my%20movie.mp4');
  expect(await readdir(shown.output)).not.toContainEqual(expect.stringMatching(/\.mp4$/));
  expect(await readFile(film, 'utf8')).toBe('export default "current";');
  expect(state.previewSource()).toBe(a);
  expect(state.exampleSource()).toBeNull();
  expect(mocks.watchers[0].rebuild).not.toHaveBeenCalled();
  await call(state, CHANNELS.closeHistoryPreview);
  expect(state.historySource()).toBeNull();
  await expect(readdir(shown.output)).rejects.toMatchObject({ code: 'ENOENT' });
  await writeFile(film, 'external change');
  await expect(call(state, CHANNELS.previewHistory, history.checkpoint)).rejects.toThrow('changed outside the agent');
});

it('never serves a superseded request after another selection or dialog close', async () => {
  const { state } = workspace();
  const history = new ProjectHistory(a, 'Change');
  await history.write('film.tsx', 'export default 3');
  await state.open(projectAt(a));
  const preview = () => call(state, CHANNELS.previewHistory, history.checkpoint);
  const [, latest] = await Promise.all([preview(), preview()]);
  expect(state.historySource()?.key).toBe((latest as { key: number }).key);
  const pending = preview();
  await call(state, CHANNELS.closeHistoryPreview);
  await pending;
  expect(state.historySource()).toBeNull();
});

it('can restore an empty project and preview and undo that restoration', async () => {
  const { state, window } = workspace();
  const history = new ProjectHistory(a, 'Create');
  await history.record([{ path: 'film.tsx', before: null, after: await readFile(join(a, 'film.tsx')) }]);
  await state.open(projectAt(a));
  expect(await call(state, CHANNELS.previewHistory, history.checkpoint)).toMatchObject({ build: null, changes: [{ kind: 'removed' }] });
  await call(state, CHANNELS.restoreCheckpoint, history.checkpoint);
  expect(state.previewSource()).toBeNull();
  expect(window.webContents.send).toHaveBeenCalledWith(EVENTS.project, expect.objectContaining({ film: false }));
  expect(mocks.watchers[0].dispose).toHaveBeenCalledOnce();
  const inverse = (await history.list())[0]!.id;
  expect(await call(state, CHANNELS.previewHistory, inverse)).toMatchObject({ build: { ok: true }, changes: [{ kind: 'added' }] });
  await call(state, CHANNELS.restoreCheckpoint, inverse);
  expect(state.previewSource()).toBe(a);
  expect(state.historySource()).toBeNull();
  expect(window.webContents.send).toHaveBeenCalledWith(EVENTS.project, expect.objectContaining({ film: true }));
  expect(mocks.watchers).toHaveLength(2);
});

it('focuses a project already open elsewhere, and releases it when that window closes', async () => {
  const first = workspace(); const second = workspace();
  await first.state.open(projectAt(a));
  await second.state.open(projectAt(b));
  await expect(second.state.open(projectAt(a))).rejects.toThrow('already open');
  expect(first.window.focus).toHaveBeenCalledOnce();
  expect(second.state.previewSource()).toBe(b);
  await first.state.close();
  await second.state.open(projectAt(a));
  expect(second.state.previewSource()).toBe(a);
});

it('runs two agent turns together and stops only the requesting window’s turn', async () => {
  const first = workspace(); const second = workspace();
  await Promise.all([first.state.open(projectAt(a)), second.state.open(projectAt(b))]);
  await call(first.state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  first.window.webContents.send.mockClear(); second.window.webContents.send.mockClear();
  const one = call(first.state, CHANNELS.sendMessage, 'First film', [], [], 1);
  const two = call(second.state, CHANNELS.sendMessage, 'Second film', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  const turnA = mocks.turns.find((t) => t.context.tools.dir === a);
  const turnB = mocks.turns.find((t) => t.context.tools.dir === b);
  turnA.context.emit({ type: 'text', text: 'Only A' });
  expect(first.window.webContents.send).toHaveBeenCalledWith(EVENTS.agent, { type: 'text', text: 'Only A' });
  expect(second.window.webContents.send).not.toHaveBeenCalled();
  call(first.state, CHANNELS.stopAgent);
  expect(turnA.context.signal.aborted).toBe(true);
  expect(turnB.context.signal.aborted).toBe(false);
  await expect(one).resolves.toEqual({ ok: false });
  expect(first.state.task()?.status).toBe('stopped');
  expect(first.state.canRelease()).toBe(true);
  expect(second.state.canRelease()).toBe(false);
  turnB.done({ ok: true });
  await expect(two).resolves.toEqual({ ok: true });
});

it('waits for a stopped session’s turn to settle before releasing its project to another writer', async () => {
  const first = workspace(); const second = workspace();
  await first.state.open(projectAt(a));
  await call(first.state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  mocks.delayAbort = true;
  const turn = call(first.state, CHANNELS.sendMessage, 'Finish my film', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const disposing = first.state.dispose();
  expect(mocks.turns[0].context.signal.aborted).toBe(true);
  await expect(second.state.open(projectAt(a))).rejects.toThrow('already open');
  mocks.turns[0].done({ ok: false });
  await turn;
  await disposing;
  await second.state.open(projectAt(a));
  expect(second.state.previewSource()).toBe(a);
});

it('accepts only native absolute paths for dropped assets and returns the project location', async () => {
  const editor = workspace();
  await editor.state.open(projectAt(a));
  const logo = join(b, 'logo.png');
  await writeFile(logo, 'image');
  for (const paths of [[], ['logo.png'], [logo, null], 'logo.png']) {
    await expect(call(editor.state, CHANNELS.importAssets, paths)).rejects.toThrow('Drop files from your computer');
  }
  await expect(call(editor.state, CHANNELS.importAssets, [logo])).resolves.toMatchObject({ taken: ['media/logo.png'] });
});

it('keeps a hidden editor’s task running and reports progress without replacing it on a rejected second send', async () => {
  const editor = workspace();
  await editor.state.open(projectAt(a));
  await call(editor.state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  const pending = call(editor.state, CHANNELS.sendMessage, 'Keep creating', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  editor.window.isVisible.mockReturnValue(false);
  mocks.turns[0].context.emit({ type: 'plan', plan: { steps: [{ text: 'Draft the scenes', status: 'done' }, { text: 'Time the captions', status: 'active' }], revision: 1 } });
  expect(editor.state.task()).toMatchObject({ status: 'running', title: 'Keep creating', activity: 'Time the captions', background: true });
  expect(mocks.turns[0].context.signal.aborted).toBe(false);
  await expect(call(editor.state, CHANNELS.sendMessage, 'A duplicate', [], [], 1)).rejects.toThrow('current task');
  await expect(call(editor.state, CHANNELS.importAssets, [])).rejects.toThrow('current task');
  // Inputs for the next message are accepted during a turn, and still checked before reading any file.
  await expect(call(editor.state, CHANNELS.addDroppedReferences, [])).rejects.toThrow('Drop files from your computer');
  await expect(call(editor.state, CHANNELS.references)).resolves.toMatchObject({ references: [] });
  await call(editor.state, CHANNELS.setTitle, 'New title');
  expect(editor.state.task()).toMatchObject({ title: 'Keep creating', status: 'running', project: { title: 'New title' } });
  editor.window.isVisible.mockReturnValue(true);
  expect(editor.state.task()?.background).toBe(false);
  mocks.turns[0].done({ ok: true });
  await pending;
  expect(editor.state.task()).toMatchObject({ status: 'done', activity: 'Completed' });
  expect(editor.state.canRelease()).toBe(true);
});

const draft = (text: string) => ({ text, marks: [], refs: [], version: 1, skills: [] });
async function runningQueue() {
  const { state, window } = workspace();
  await state.open(projectAt(a));
  await call(state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  const current = call(state, CHANNELS.sendMessage, 'First', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const change = (action: unknown) => call(state, CHANNELS.changeQueue, action);
  const add = (text: string) => change({ type: 'add', message: draft(text) });
  const queue = () => call(state, CHANNELS.messageQueue);
  return { state, window, current, change, add, queue };
}

it('does not dispatch behind a quit dialog or after a confirmed exit', async () => {
  const { state, current, add } = await runningQueue();
  await add('Next');
  await add('Not before next launch');
  state.holdDispatch(true);
  mocks.turns[0].done({ ok: true });
  await current;
  expect(state.task()?.status).toBe('running');
  expect(mocks.turns).toHaveLength(1);
  state.holdDispatch(false);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  state.holdDispatch(true);
  mocks.turns[1].done({ ok: true });
  await state.dispose();
  const reopened = workspace().state;
  await reopened.open(projectAt(a));
  expect(await call(reopened, CHANNELS.messageQueue)).toMatchObject({ paused: 'restart', items: [{ text: 'Not before next launch' }] });
  expect(mocks.turns).toHaveLength(2);
});

it('never mistakes a conversation reset for a reply to a pending question', async () => {
  const { state, current, add, queue } = await runningQueue();
  await add('Must not answer');
  const { context, done } = mocks.turns[0];
  context.emit({ type: 'tool', name: 'ask_person', id: 'q', summary: 'Colour?', ask: { question: 'Colour?', options: [] } });
  done({ ok: true });
  await current;
  expect(await queue()).toMatchObject({ paused: 'waiting' });
  await call(state, CHANNELS.resetConversation);
  expect(await queue()).toMatchObject({ paused: 'changed', items: [{ text: 'Must not answer' }] });
  expect(state.canRelease()).toBe(true);
  expect(mocks.turns).toHaveLength(1);
});

it('advances a detached queue in order without a renderer or a false completion between turns', async () => {
  const { state, window, current, add, queue } = await runningQueue();
  window.isVisible.mockReturnValue(false);
  await Promise.all([add('Second'), add('Third')]);
  expect(await queue()).toMatchObject({ canSteer: true, items: [{ text: 'Second' }, { text: 'Third' }] });
  mocks.turns[0].done({ ok: true });
  await current;
  expect(state.task()?.status).toBe('running');
  expect(state.canRelease()).toBe(false);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  expect(await queue()).toMatchObject({ active: { text: 'Second' }, items: [{ text: 'Third' }] });
  mocks.turns[1].done({ ok: true });
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(3));
  expect(state.task()?.title).toBe('Third');
  mocks.turns[2].done({ ok: true });
  await vi.waitFor(() => expect(state.canRelease()).toBe(true));
  expect(state.task()).toMatchObject({ status: 'done', background: true });
});

it('waits for cancellation to settle before the priority turn, without losing subsequent work', async () => {
  const { state, current, change, add, queue } = await runningQueue();
  mocks.delayAbort = true;
  await add('Keep me');
  await change({ type: 'interrupt', message: draft('Priority') });
  expect(mocks.turns[0].context.signal.aborted).toBe(true);
  expect(mocks.turns).toHaveLength(1);
  mocks.turns[0].done({ ok: false });
  await current;
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  expect(state.task()?.title).toBe('Priority');
  mocks.turns[1].done({ ok: false, notice: { text: 'Failure', error: true } });
  await vi.waitFor(() => expect(state.canRelease()).toBe(true));
  expect(await queue()).toMatchObject({ items: [{ text: 'Keep me' }], paused: 'failed' });
  await change({ type: 'resume' });
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(3));
  expect(state.task()?.title).toBe('Keep me');
  mocks.turns[2].done({ ok: true });
  await vi.waitFor(() => expect(state.canRelease()).toBe(true));
});

it('sends one selected message from a paused queue without releasing the backlog', async () => {
  const { state, current, add, change, queue } = await runningQueue();
  await add('Later');
  await add('Now');
  await change({ type: 'pause' });
  mocks.turns[0].done({ ok: true });
  await current;
  const { items } = await queue() as { items: { id: string }[] };
  await change({ type: 'sendNow', id: items[1]!.id, mode: 'send' });
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  expect(state.task()?.title).toBe('Now');
  mocks.turns[1].done({ ok: true });
  await vi.waitFor(() => expect(state.canRelease()).toBe(true));
  expect(await queue()).toMatchObject({ paused: 'manual', items: [{ text: 'Later' }] });
});

it('appends a queued correction once and interrupts only on an explicit interrupt action', async () => {
  const { state, current, add, change, queue } = await runningQueue();
  await add('Correction');
  await add('Replacement');
  const { items } = await queue() as { items: { id: string }[] };
  const steer = vi.spyOn(BuiltInAdapter.prototype, 'steer').mockReturnValue(true);
  try {
    const correction = { type: 'sendNow', id: items[0]!.id, mode: 'steer' };
    await change(correction);
    await expect(change(correction)).rejects.toThrow('no longer available');
    expect(steer).toHaveBeenCalledTimes(1);
    expect(mocks.turns[0].context.signal.aborted).toBe(false);
    await change({ type: 'sendNow', id: items[1]!.id, mode: 'interrupt' });
    await current;
    await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
    expect(state.task()?.title).toBe('Replacement');
    expect(await queue()).toMatchObject({ items: [] });
    mocks.turns[1].done({ ok: true });
    await vi.waitFor(() => expect(state.canRelease()).toBe(true));
  } finally { steer.mockRestore(); }
});

it('rejects malformed queue input and does not send stale frame references or reuse version numbers after reopening', async () => {
  const { state, change, current, queue } = await runningQueue();
  await expect(change({ type: 'deleteAll' })).rejects.toThrow('Invalid queue action');
  await expect(change({ type: 'add', message: { ...draft('Invalid'), refs: [{ kind: 'asset', label: 'File', path: '../private' }] } })).rejects.toThrow('asset');
  await change({ type: 'add', message: { ...draft('Look'), refs: [{ kind: 'scene', label: 'Scene' }] } });
  await call(state, CHANNELS.stopAgent);
  await current;
  expect(await queue()).toMatchObject({ paused: 'stopped' });
  await state.dispose();
  const other = workspace().state;
  await other.open(projectAt(a));
  expect(await call(other, CHANNELS.messageQueue)).toMatchObject({ paused: 'restart', items: [{ text: 'Look', staleFrame: true }] });
  await call(other, CHANNELS.changeQueue, { type: 'resume' });
  await vi.waitFor(async () => expect(await call(other, CHANNELS.messageQueue)).toMatchObject({ paused: 'changed', items: [{ text: 'Look' }] }));
  expect(mocks.turns).toHaveLength(1);
});

it('keeps an explicit suggestion outside chat, restores it and clears it on failure', async () => {
  const { state, window } = workspace();
  await state.open(projectAt(a));
  await call(state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  const sent = call(state, CHANNELS.sendMessage, 'Sketch a character', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const { context, done } = mocks.turns[0];
  const suggestion = 'Try a side view';
  context.tools.suggest(suggestion);
  context.emit({ type: 'text', text: 'Here is the sketch.' });
  done({ ok: true });
  await sent;
  expect(window.webContents.send).toHaveBeenCalledWith(EVENTS.agent, { type: 'suggestion', text: suggestion });
  await state.close();
  const other = workspace().state;
  await other.open(projectAt(a));
  const restored = await call(other, CHANNELS.conversation) as { items: unknown[]; suggestion?: string };
  expect(restored.suggestion).toBe(suggestion);
  expect(JSON.stringify(restored.items)).not.toContain(suggestion);
  expect(JSON.stringify(restored.items)).not.toContain('turn-completion');
  const again = call(other, CHANNELS.sendMessage, 'Keep going', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  mocks.turns[1].context.tools.suggest('Unused');
  mocks.turns[1].done({ ok: false });
  await again;
  expect(await call(other, CHANNELS.conversation)).not.toHaveProperty('suggestion');
});

it('does not resurrect a generic template saved in an existing conversation', async () => {
  await mkdir(join(a, '.oms'), { recursive: true });
  await writeFile(join(a, '.oms', 'agent.json'), JSON.stringify({ kind: 'built-in', suggestion: '下一步你建议做什么？为什么？', items: [
    { kind: 'user', text: '先做思路设计', marks: [] },
    { kind: 'assistant', text: '我建议下一步优先做**角色三视图和五张关键视觉设计**。' },
  ] }));
  const { state } = workspace();
  await state.open(projectAt(a));
  expect(await call(state, CHANNELS.conversation)).not.toHaveProperty('suggestion');
  await call(state, CHANNELS.resetConversation);
  expect(await call(state, CHANNELS.conversation)).not.toHaveProperty('suggestion');
});

it.each(['inline', 'asked'])('retains pending approvals and a follow-up question (%s) after the editor disappears', async source => {
  const { state, window } = workspace();
  await state.open(projectAt(a));
  await call(state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  const sent = call(state, CHANNELS.sendMessage, 'Pick a colour', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const { context, done } = mocks.turns[0];
  const requests = ['First', 'Second'].map(title => context.tools.shell.ask({ title, reason: 'Approve?' }));
  window.isVisible.mockReturnValue(false);
  expect(state.task()).toMatchObject({ status: 'waiting', activity: 'Needs your approval', background: true });
  const ids = window.webContents.send.mock.calls.filter(([, event]) => event.type === 'approval').map(([, event]) => event.approval.id);
  call(state, CHANNELS.answerApproval, ids[0], 'deny');
  expect(state.canRelease()).toBe(false);
  expect(state.task()?.status).toBe('waiting');
  call(state, CHANNELS.answerApproval, ids[1], 'once');
  await expect(Promise.all(requests)).resolves.toEqual(['deny', 'once']);
  expect(state.task()).toMatchObject({ status: 'running', activity: 'Thinking' });
  const ask = { question: 'Colour?', options: [] };
  context.tools.suggest('Use blue');
  context.emit({ type: 'tool', name: 'ask_person', id: 'q', summary: 'Colour?', ask: source === 'inline' ? ask : undefined });
  if (source === 'asked') context.emit({ type: 'asked', ask });
  context.emit({ type: 'tool-result', id: 'q', ok: true, text: 'Asked.' });
  done({ ok: true });
  await sent;
  expect(state.task()).toMatchObject({ status: 'waiting', activity: 'Needs your answer' });
  expect(await call(state, CHANNELS.conversation)).not.toHaveProperty('suggestion');
  expect(window.webContents.send).not.toHaveBeenCalledWith(EVENTS.agent, expect.objectContaining({ type: 'suggestion' }));
  expect(state.canRelease()).toBe(false);
  await expect(call(state, CHANNELS.sendMessage, '', [], [], 1)).rejects.toThrow('Write a message');
  expect(state.task()?.status).toBe('waiting');
  const reply = call(state, CHANNELS.sendMessage, 'Blue', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  mocks.turns[1].done({ ok: true });
  await reply;
  expect(state.canRelease()).toBe(true);
});

it('keeps a detached browser waiting after approval and cancels its window wait only on stop', async () => {
  const window = windowStub();
  const state = createWorkspace({ ...window, editor: () => null } as never);
  workspaces.push(state);
  await state.open(projectAt(a));
  await call(state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  const sent = call(state, CHANNELS.sendMessage, 'Browse', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const { context } = mocks.turns[0];
  const browsing = context.tools.browser.run('browse', {});
  expect(state.task()).toMatchObject({ status: 'waiting', activity: 'Open the editor to continue browsing' });
  const approval = context.tools.shell.ask({ title: 'Approve?', reason: 'A command' });
  expect(state.task()?.activity).toBe('Needs your approval');
  const request = window.webContents.send.mock.calls.find(([, event]) => event.type === 'approval');
  call(state, CHANNELS.answerApproval, request![1].approval.id, 'deny');
  await approval;
  expect(state.task()).toMatchObject({ status: 'waiting', activity: 'Open the editor to continue browsing' });
  expect(state.canRelease()).toBe(false);
  call(state, CHANNELS.stopAgent);
  await Promise.all([sent, browsing]);
  expect(state.task()?.status).toBe('stopped');
  expect(state.canRelease()).toBe(true);
});

it('blocks release through an ordinary title write and updates Home when the detached writer settles', async () => {
  const { state, window, changed } = workspace();
  await state.open(projectAt(a));
  window.isVisible.mockReturnValue(false);
  expect(state.canRelease()).toBe(true);
  const releasing: boolean[] = [];
  changed.mockImplementation(() => releasing.push(state.canRelease()));
  const writing = call(state, CHANNELS.setTitle, 'New title');
  expect(state.canRelease()).toBe(false);
  await writing;
  expect(releasing).toContain(false);
  expect(releasing.at(-1)).toBe(true);
  expect(state.project()?.title).toBe('New title');
  expect(await readFile(join(a, 'film.md'), 'utf8')).toContain('New title');
});

it('validates the requested export against the checked film before choosing a path and reports what it renders', async () => {
  const { state, window } = workspace();
  await state.open(projectAt(a));
  const film = { width: 1920, height: 1080, fps: 30, seconds: 5, scenes: [], layers: [], sounds: [], narration: [], speech: {}, voice: null, captions: true };
  const check = vi.spyOn(review, 'reviewBuild').mockResolvedValue({ film, version: 1, checkedFrames: 1, issues: [] });
  const draw = vi.spyOn(capture, 'exportFrames').mockImplementation(async (_, _version, file, progress) => {
    progress(0.5, { done: 0.5, step: 'draw', redrawn: 0, took: {} });
    await writeFile(file, 'test');
  });
  vi.spyOn(chrome, 'studioChrome').mockResolvedValue('test');
  vi.spyOn(chrome, 'drawPath').mockResolvedValue({ gpu: false, renderer: 'test' });
  try {
    await call(state, CHANNELS.reviewFilm);
    const file = join(b, 'export.mp4');
    answerNextSave(file);
    for (const invalid of [null, 'web', { ...defaultPreferences, fps: -1 }, { ...defaultPreferences, codec: 'unknown' }]) {
      await expect(call(state, CHANNELS.exportFilm, invalid)).rejects.toThrow('Choose valid export settings.');
    }
    expect(draw).not.toHaveBeenCalled();
    const prefs = { ...defaultPreferences, resolution: '720', fps: 60, codec: 'hevc', quality: 'ultra', muted: true, preset: 'web', subtitles: 'srt' };
    await expect(call(state, CHANNELS.exportFilm, prefs)).resolves.toMatchObject({ file });
    const settings = { width: 1280, height: 720, fps: 60, codec: 'hevc', quality: 'ultra', muted: true, subtitles: 'srt', preset: 'web' };
    expect(draw.mock.calls[0]![7]).toMatchObject({ settings, loudness: null });
    expect(window.webContents.send).toHaveBeenCalledWith(EVENTS.exportProgress, expect.objectContaining({ file, settings, done: 0.5 }));
    expect(window.webContents.send).toHaveBeenCalledWith(EVENTS.exportProgress, expect.objectContaining({ settings, ended: expect.objectContaining({ file }) }));
    answerNextSave(join(b, 'original.mp4'));
    await call(state, CHANNELS.exportFilm);
    expect(draw.mock.calls[1]![7]).toMatchObject({ settings: { width: 1920, height: 1080, fps: 30, muted: false, codec: 'h264', subtitles: 'srt' } });
    expect(check).toHaveBeenCalledOnce();
    check.mockResolvedValue({ film, version: 1, checkedFrames: 1, issues: [{ id: 'sound-missing', kind: 'export', severity: 'error', text: 'Missing sound' }] });
    await call(state, CHANNELS.reviewFilm, true);
    await expect(call(state, CHANNELS.exportFilm, prefs)).rejects.toThrow('Missing sound');
    expect(draw).toHaveBeenCalledTimes(2);
  } finally { vi.restoreAllMocks(); }
});

it('keeps archive export and voice work alive without a window through both success and failure', async () => {
  const { state, window } = workspace();
  await state.open(projectAt(a));
  const file = join(b, 'film.oms');
  answerNextSave(file);
  const exporting = call(state, CHANNELS.exportFilmFile);
  window.isVisible.mockReturnValue(false);
  expect(state.task()).toMatchObject({ kind: 'export', status: 'running', background: true });
  expect(state.canRelease()).toBe(false);
  await expect(exporting).resolves.toMatchObject({ file });
  expect(state.task()).toMatchObject({ status: 'done', progress: 1 });
  expect(state.canRelease()).toBe(true);
  mocks.watchers[0].rebuild.mockRejectedValueOnce(new Error('Missing script'));
  const speaking = call(state, CHANNELS.voiceFilm);
  expect(state.task()).toMatchObject({ kind: 'voice', status: 'running' });
  expect(state.canRelease()).toBe(false);
  await expect(speaking).rejects.toThrow('Missing script');
  expect(state.task()).toMatchObject({ status: 'failed', activity: 'Missing script' });
  expect(state.canRelease()).toBe(true);
});

it('restores only the correct project’s trusted export after releasing its background editor', async () => {
  const first = workspace().state;
  await first.open(projectAt(a));
  const file = join(b, 'snapshot.oms');
  answerNextSave(file);
  await call(first, CHANNELS.exportFilmFile);
  const snapshot = first.exportSnapshot()!;
  await first.dispose();
  const other = workspace().state;
  await other.open(projectAt(b));
  expect(() => other.restoreExport(snapshot)).toThrow('another project');
  const next = workspace().state;
  await next.open(projectAt(a));
  next.restoreExport(snapshot);
  call(next, CHANNELS.showExported, join(a, 'untrusted'));
  expect(shell.showItemInFolder).toHaveBeenCalledWith(file);
  const moved = join(a, '..', 'renamed');
  expect(renamedExport({ ...snapshot, exportedFilm: join(a, 'video.mp4') }, projectAt(moved))).toEqual({
    dir: moved, exported: file, exportedFilm: join(moved, 'video.mp4'),
  });
});

it('leaves queued instructions paused for review when the project changes agents', async () => {
  const { state } = workspace();
  await mkdir(join(a, '.oms'), { recursive: true });
  await writeFile(join(a, '.oms', 'agent.json'), JSON.stringify({ kind: 'codex', items: [] }));
  await state.open(projectAt(a));
  const plugin = { id: 'codex', protocol: 'codex-app-server', name: 'Codex' };
  const spy = vi.spyOn(registry, 'agentPlugin').mockReturnValue(plugin as never);
  try {
    state.holdDispatch(true);
    await call(state, CHANNELS.changeQueue, { type: 'add', message: draft('For Codex') });
    await call(state, CHANNELS.useAgent, 'built-in');
    state.holdDispatch(false);
    await call(state, CHANNELS.changeQueue, { type: 'add', message: draft('Another instruction') });
    expect(await call(state, CHANNELS.messageQueue)).toMatchObject({ paused: 'agent', items: [{ text: 'For Codex' }, { text: 'Another instruction' }] });
    expect(state.canRelease()).toBe(true);
    expect(mocks.turns).toHaveLength(0);
  } finally { spy.mockRestore(); }
});

it('releases an external turn awaiting its start reply on quit, after saving the interrupted conversation', async () => {
  const { state, window } = workspace();
  await mkdir(join(a, '.oms'), { recursive: true });
  await writeFile(join(a, '.oms', 'agent.json'), JSON.stringify({ kind: 'codex', items: [] }));
  await state.open(projectAt(a));
  const plugin = { id: 'codex', protocol: 'codex-app-server', name: 'Codex' };
  const close = vi.fn();
  try {
    vi.spyOn(registry, 'agentPlugin').mockReturnValue(plugin as never);
    vi.spyOn(harness, 'findAgent').mockResolvedValue({ state: 'found', version: '1' } as never);
    vi.spyOn(studio, 'startStudioMcp').mockResolvedValue({ url: 'http://localhost', close: vi.fn() } as never);
    vi.spyOn(CodexAdapter.prototype, 'open').mockResolvedValue('thread');
    vi.spyOn(CodexAdapter.prototype, 'close').mockImplementation(close);
    const turn = vi.spyOn(CodexAdapter.prototype, 'turn').mockImplementation(() => new Promise((_, reject) => {
      close.mockImplementation(() => reject(new Error('Transport closed')));
    }));
    const sending = call(state, CHANNELS.sendMessage, 'A film', [], [], 1);
    window.isVisible.mockReturnValue(false);
    await vi.waitFor(() => expect(turn).toHaveBeenCalled());
    expect(close).not.toHaveBeenCalled();
    const quitting = state.dispose();
    expect(close).toHaveBeenCalledOnce();
    await quitting;
    await expect(sending).resolves.toEqual({ ok: false });
    expect(await readFile(join(a, '.oms', 'agent.json'), 'utf8')).toContain('A film');
  } finally {
    vi.restoreAllMocks();
  }
});

it('does not release the only copy of a conversation after a failed save', async () => {
  const { state } = workspace();
  await state.open(projectAt(a));
  await call(state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  const sent = call(state, CHANNELS.sendMessage, 'A film', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const file = join(a, '.oms', 'agent.json');
  await rename(file, `${file}.old`);
  await mkdir(file);
  mocks.turns[0].done({ ok: true });
  await sent;
  expect(state.unsavedConversation()).toBe(true);
  expect(state.task()?.status).toBe('failed');
  expect(state.canRelease()).toBe(false);
  await rename(file, `${file}.obstruction`);
  await call(state, CHANNELS.resetConversation);
  expect(state.unsavedConversation()).toBe(false);
  expect(state.canRelease()).toBe(true);
  expect(await readFile(file, 'utf8')).toContain('A film');
});

it('finishes a built-in turn once, keeping its outcome when the usage log cannot be written', async () => {
  const { state, window } = workspace();
  await state.open(projectAt(a));
  await call(state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  mocks.usageFails = true;
  window.webContents.send.mockClear();
  const sent = call(state, CHANNELS.sendMessage, 'A film', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  // The loop itself sends no end: the Studio's finishing of the turn does, once.
  mocks.turns[0].done({ ok: true });
  await expect(sent).resolves.toEqual({ ok: true });
  const ends = window.webContents.send.mock.calls.filter(([channel, event]) => channel === EVENTS.agent && event.type === 'end');
  expect(ends).toHaveLength(1);
  expect(ends[0]![1]).toMatchObject({ notice: undefined, usage: { model: 'qa' }, unsaved: ["This turn could not be added to the project's usage log."] });
});

it('still reports a built-in turn that failed as failed', async () => {
  const { state, window } = workspace();
  await state.open(projectAt(a));
  await call(state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  window.webContents.send.mockClear();
  const sent = call(state, CHANNELS.sendMessage, 'A film', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  mocks.turns[0].done({ ok: false, notice: { text: 'The provider refused the key.', error: true } });
  await expect(sent).resolves.toEqual({ ok: false });
  const ends = window.webContents.send.mock.calls.filter(([channel, event]) => channel === EVENTS.agent && event.type === 'end');
  expect(ends).toHaveLength(1);
  expect(ends[0]![1]).toMatchObject({ notice: { error: true } });
  expect(ends[0]![1].unsaved).toBeUndefined();
  expect(state.task()).toMatchObject({ status: 'failed', activity: 'The provider refused the key.' });
  expect(state.canRelease()).toBe(true);
});

/** A project whose panel holds a turn of the built-in agent's, with its own session holding `native` messages. */
async function seeded(native: unknown[], last?: object) {
  await mkdir(join(a, '.oms'), { recursive: true });
  const items = [{ kind: 'user', text: 'A film', marks: [] }, { kind: 'assistant', text: 'Made.' }, ...(last ? [last] : [])];
  await writeFile(join(a, '.oms', 'agent.json'), JSON.stringify({ kind: 'built-in', items }));
  await writeFile(join(a, '.oms', NATIVE_SESSION), JSON.stringify(native));
  await writeFile(join(a, 'film.md'), '# A film');
  const { state, window } = workspace();
  await state.open(projectAt(a));
  await call(state, CHANNELS.saveProvider, { name: 'Local', protocol: 'openai', baseUrl: 'http://localhost:1234/v1', model: 'qa' });
  window.webContents.send.mockClear();
  const markers = () => window.webContents.send.mock.calls.filter(([channel, event]) => channel === EVENTS.agent && event.type === 'marker').map(([, event]) => event);
  return { state, markers };
}

it('gives a built-in turn that goes on with its own session no handoff', async () => {
  const { state, markers } = await seeded([{ role: 'user', content: 'A film' }, { role: 'assistant', content: [{ type: 'text', text: 'Made.' }] }]);
  const sent = call(state, CHANNELS.sendMessage, 'Make it blue', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  expect(texts(mocks.turns[0].context.content)).toEqual(['Make it blue']);
  mocks.turns[0].done({ ok: true });
  await sent;
  expect(markers()).toEqual([]);
});

it('hands a lost built-in session the film before the message, keeping the person’s item their own words', async () => {
  const { state, markers } = await seeded([]);
  const sent = call(state, CHANNELS.sendMessage, 'Make it blue', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const content = mocks.turns[0].context.content as { type: string; text: string }[];
  expect(content[0]!.text).toMatch(/^<handoff>\n/);
  expect(content[0]!.text).toContain('# A film');
  expect(content[0]!.text).toContain("## The person's latest request before this message\n\nA film");
  expect(texts(content.slice(1))).toEqual(['Make it blue']);
  // A panel drawn again mid-turn (a reload) learns the turn still runs, so its open cards stay to answer.
  expect(((await call(state, CHANNELS.conversation)) as { running: boolean }).running).toBe(true);
  mocks.turns[0].done({ ok: true });
  await sent;
  const recovered = { type: 'marker', marker: 'recovered', text: 'The agent started a new session; it was given the film, the latest request and the plan.' };
  expect(markers()).toEqual([recovered]);
  // The panel keeps the divider and the person's words, never the handoff.
  const { items, running } = (await call(state, CHANNELS.conversation)) as { items: { kind: string; text?: string }[]; running: boolean };
  expect(running).toBe(false);
  expect(items.slice(2)).toEqual([{ kind: 'user', text: 'Make it blue', at: expect.any(Number), marks: [] }, { kind: 'marker', marker: 'recovered', text: recovered.text }]);
  expect(JSON.stringify(items)).not.toContain('<handoff>');
});

it('adds no recovered divider after a switch of agent, which has its own', async () => {
  const { state, markers } = await seeded([], { kind: 'marker', marker: 'switched', text: 'Now talking to the built-in agent.' });
  const sent = call(state, CHANNELS.sendMessage, 'Make it blue', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  expect(mocks.turns[0].context.content[0].text).toMatch(/^<handoff>\n/);
  mocks.turns[0].done({ ok: true });
  await sent;
  expect(markers()).toEqual([]);
});

it('ends the agent’s session with a reset, so none goes on in the old one', async () => {
  const close = vi.spyOn(BuiltInAdapter.prototype, 'close');
  const { state } = await seeded([{ role: 'user', content: 'A film' }]);
  const sent = call(state, CHANNELS.sendMessage, 'Make it blue', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  mocks.turns[0].done({ ok: true });
  await sent;
  close.mockClear();
  await call(state, CHANNELS.resetConversation);
  expect(close).toHaveBeenCalledTimes(1);
  close.mockRestore();
});

it('lets Blender go when the project holding it closes, and not when another one does', async () => {
  const first = workspace(); const second = workspace();
  await first.state.open(projectAt(a));
  await second.state.open(projectAt(b));
  const read = { server: BLENDER, serverName: 'MCP for Blender', tool: { name: 'get_scene_info', inputSchema: { type: 'object' as const } }, choice: 'allow' as const };
  const run = async () => ({ content: [] as never[] });
  await blenderBinding().use({ call: vi.fn() }, { dir: projectAt(a).path, name: 'a' }, {}, read, {}, new AbortController().signal, run);
  expect(blenderBinding().held()?.dir).toBe(projectAt(a).path);
  await second.state.close();
  expect(blenderBinding().held()?.dir).toBe(projectAt(a).path);
  await first.state.close();
  expect(blenderBinding().held()).toBeNull();
});

/** A library of the person's skills for one test (ADR 0065), with brand-acme in it. */
async function skillLibrary() {
  const library = join(mocks.root, `skills-${Math.random().toString(36).slice(2)}`);
  process.env.OMS_SKILLS_DIR = library;
  await mkdir(join(library, 'brand-acme'), { recursive: true });
  await writeFile(join(library, 'brand-acme', 'SKILL.md'), '---\nname: brand-acme\ndescription: Acme rules.\n---\n\nUse the orange.\n');
  return library;
}
const texts = (content: { type: string; text?: string }[]) => {
  expect(content.at(-1)?.text).toContain('call suggest_next exactly once');
  return content.slice(0, -1).filter(c => c.type === 'text').map(c => c.text!);
};
const agentFile = async () => JSON.parse(await (await import('node:fs/promises')).readFile(join(a, '.oms', 'agent.json'), 'utf8'));

it('gives a named skill in the message that names it, not again, and again after a reset', async () => {
  const library = await skillLibrary();
  const { state } = await seeded([{ role: 'user', content: 'A film' }, { role: 'assistant', content: [{ type: 'text', text: 'Made.' }] }]);
  let sent = call(state, CHANNELS.sendMessage, 'Make it blue', [], [], 1, ['brand-acme']);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const first = texts(mocks.turns[0].context.content);
  expect(first[0]).toBe('Make it blue');
  expect(first[1]).toContain('The person named the skill "brand-acme" for this conversation.');
  expect(first[1]).toContain('<skill name="brand-acme">\n---\nname: brand-acme');
  mocks.turns[0].done({ ok: true });
  await sent;
  const saved = await agentFile();
  expect(saved.skills).toEqual([{ name: 'brand-acme', given: { digest: expect.any(String), at: 2 } }]);
  expect(saved.items[2]).toMatchObject({ kind: 'user', text: 'Make it blue', skills: { named: ['brand-acme'] } });
  expect(((await call(state, CHANNELS.conversation)) as { skills: string[] }).skills).toEqual(['brand-acme']);

  sent = call(state, CHANNELS.sendMessage, 'Now red', [], [], 1, ['brand-acme']);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  expect(texts(mocks.turns[1].context.content)).toEqual(['Now red']);
  mocks.turns[1].done({ ok: true });
  await sent;

  await call(state, CHANNELS.resetConversation);
  expect(((await call(state, CHANNELS.conversation)) as { skills: string[] }).skills).toEqual(['brand-acme']);
  sent = call(state, CHANNELS.sendMessage, 'Again', [], [], 1, ['brand-acme']);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(3));
  expect(texts(mocks.turns[2].context.content).at(-1)).toContain('again, as your session may no longer hold it');
  mocks.turns[2].done({ ok: true });
  await sent;

  sent = call(state, CHANNELS.sendMessage, 'Without it', [], [], 1, []);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(4));
  expect(texts(mocks.turns[3].context.content).at(-1)).toBe('The person stopped using the skill "brand-acme". Disregard it from now on.');
  mocks.turns[3].done({ ok: true });
  await sent;
  expect((await agentFile()).skills).toBeUndefined();
  delete process.env.OMS_SKILLS_DIR;
  await rm(library, { recursive: true, force: true });
});

it('gives a named skill again after a turn that failed', async () => {
  await skillLibrary();
  const { state } = await seeded([{ role: 'user', content: 'A film' }]);
  let sent = call(state, CHANNELS.sendMessage, 'Make it blue', [], [], 1, ['brand-acme']);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  mocks.turns[0].done({ ok: false, notice: { text: 'The provider refused the key.', error: true } });
  await sent;
  expect((await agentFile()).skills).toEqual([{ name: 'brand-acme' }]);
  sent = call(state, CHANNELS.sendMessage, 'Try again', [], [], 1, ['brand-acme']);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
  expect(texts(mocks.turns[1].context.content).at(-1)).toContain('<skill name="brand-acme">');
  mocks.turns[1].done({ ok: true });
  await sent;
  delete process.env.OMS_SKILLS_DIR;
});

it('refuses a message naming too many skills or one that cannot be read, before any turn', async () => {
  const library = await skillLibrary();
  await mkdir(join(library, 'broken'), { recursive: true });
  const { state } = await seeded([]);
  await expect(call(state, CHANNELS.sendMessage, 'x', [], [], 1, ['a', 'b', 'c', 'd'])).rejects.toThrow('At most three skills at once.');
  await expect(call(state, CHANNELS.sendMessage, 'x', [], [], 1, ['../up'])).rejects.toThrow('lowercase letters');
  await expect(call(state, CHANNELS.sendMessage, 'x', [], [], 1, ['broken'])).rejects.toThrow('The skill “broken” cannot be read: It holds no SKILL.md. Remove it to send.');
  await expect(call(state, CHANNELS.sendMessage, 'x', [], [], 1, ['gone'])).rejects.toThrow('cannot be read');
  expect(mocks.turns).toHaveLength(0);
  delete process.env.OMS_SKILLS_DIR;
});

it('loads one built-in guide explicitly or on demand, enforcing the same limits until the turn ends', async () => {
  const { state } = await seeded([]);
  const send = (text: string, id?: string) => call(state, CHANNELS.sendMessage, text, [], [], 1, [], id);
  await expect(send('/playbook-update', 'builtin:playbook-update')).rejects.toThrow('linked to a playbook');
  await expect(send('/unknown', 'builtin:unknown')).rejects.toThrow('Unknown Studio command');
  const guide = builtinGuide('storyboard');
  for (const explicit of [true, false]) {
    const pending = explicit ? send('/storyboard', 'builtin:storyboard') : send('Plan five shots');
    await vi.waitFor(() => expect(mocks.turns).toHaveLength(explicit ? 1 : 2));
    const { context, done } = mocks.turns.at(-1);
    const { tools } = context;
    if (explicit) expect(texts(context.content).at(-1)).toContain(guide);
    else {
      expect(tools.builtinId()).toBeUndefined();
      expect(texts(context.content).at(-1)).toBe('Plan five shots');
      expect(texts(context.content).join('')).not.toContain(guide);
      expect(await runTool('read_command', { id: 'storyboard' }, tools)).toMatchObject({ ok: true, text: guide });
    }
    expect(tools.builtinId()).toBe('storyboard');
    expect((await runTool('read_command', { id: 'export' }, tools)).ok).toBe(false);
    expect((await runTool('write_file', { path: 'test.txt', content: 'bad' }, tools)).text).toContain('not available');
    done({ ok: explicit });
    await pending;
    expect(tools.builtinId()).toBeUndefined();
  }
});

it('uses an installed command as a draft source and activates the edited personal copy independently', async () => {
  await skillLibrary();
  const guide = vi.spyOn(officialSkills(), 'guide').mockImplementation(id => id === 'shot-study' ? 'Inspect each shot.' : undefined);
  try {
    const { state } = await seeded([]);
    const sent = call(state, CHANNELS.sendMessage, 'Customize this skill to cover sound', [], [], 1, [], 'shot-study');
    await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
    const { context, done } = mocks.turns[0];
    const instruction = texts(context.content).at(-1);
    expect(instruction).toContain('Do not run its workflow');
    expect(instruction).toContain('draft_skill');
    expect(instruction).toContain('Inspect each shot.');
    const draft = { name: 'sound-study', description: 'Study sound.', markdown: 'Inspect shots and sound.' };
    for (const name of ['shot-study', 'brand-acme']) {
      await expect(context.tools.draftSkill({ ...draft, name })).rejects.toThrow('already');
    }
    await context.tools.draftSkill(draft);
    done({ ok: true });
    await sent;
    const { id } = (await agentFile()).items.find((item: { kind: string }) => item.kind === 'skill-draft').draft;
    await expect(call(state, CHANNELS.skillText, draft.name)).rejects.toThrow('no skill');
    const edited = { name: draft.name, description: draft.description, body: 'Inspect shots, sound and tempo.' };
    await expect(call(state, CHANNELS.saveSkillDraft, id, { ...edited, name: 'shot-study' })).rejects.toThrow('already');
    await call(state, CHANNELS.saveSkillDraft, id, edited);
    guide.mockReturnValue(undefined);
    await expect(call(state, CHANNELS.sendMessage, 'Analyze', [], [], 1, [], 'shot-study')).rejects.toThrow('Unknown Studio command');
    const next = call(state, CHANNELS.sendMessage, 'Analyze', [], [], 1, [draft.name]);
    await vi.waitFor(() => expect(mocks.turns).toHaveLength(2));
    expect(texts(mocks.turns[1].context.content).at(-1)).toContain(edited.body);
    mocks.turns[1].done({ ok: true });
    await next;
  } finally {
    guide.mockRestore();
    delete process.env.OMS_SKILLS_DIR;
  }
});

it('puts a drafted skill on a card, writes nothing until the person saves it, and saves it once', async () => {
  const library = await skillLibrary();
  const { state } = await seeded([{ role: 'user', content: 'A film' }]);
  const sent = call(state, CHANNELS.sendMessage, 'Keep this as a skill', [], [], 1);
  await vi.waitFor(() => expect(mocks.turns).toHaveLength(1));
  const tools = mocks.turns[0].context.tools;
  await expect(tools.draftSkill({ name: 'Bad Name', description: 'd', markdown: 'm' })).rejects.toThrow('lowercase letters');
  const answer = await tools.draftSkill({ name: 'explainer', description: 'Films that explain.', markdown: '# Explain\n\nOne idea a scene.' });
  expect(answer).toContain('acts only when they name it with /');
  await tools.draftSkill({ name: 'brand-acme', description: 'Acme, changed.', markdown: 'Use the red.', replaces: 'brand-acme' });
  mocks.turns[0].done({ ok: true });
  await sent;
  const { items } = (await call(state, CHANNELS.conversation)) as { items: { kind: string; draft?: { id: string; name: string; previous?: string }; saved?: string }[] };
  const cards = items.filter((item) => item.kind === 'skill-draft');
  expect(cards.map((c) => c.draft!.name)).toEqual(['explainer', 'brand-acme']);
  expect(cards[1]!.draft!.previous).toBe('Use the orange.\n');
  const { readdir: list, readFile: read } = await import('node:fs/promises');
  expect(await list(library)).toEqual(['brand-acme']);

  await call(state, CHANNELS.saveSkillDraft, cards[0]!.draft!.id, { name: 'explainer', description: 'Films that explain.', body: '# Explain\n\nOne idea a scene.' });
  await expect(call(state, CHANNELS.saveSkillDraft, cards[0]!.draft!.id, { name: 'explainer', description: 'x', body: 'y' })).rejects.toThrow('saved already, as explainer');
  await call(state, CHANNELS.saveSkillDraft, cards[1]!.draft!.id, { name: 'brand-acme', description: 'Acme, changed.', body: 'Use the red.' });
  expect(await read(join(library, 'brand-acme', 'SKILL.md'), 'utf8')).toContain('Use the red.');
  const saved = (await agentFile()).items.filter((item: { kind: string }) => item.kind === 'skill-draft');
  expect(saved.map((c: { saved?: string }) => c.saved)).toEqual(['explainer', 'brand-acme']);
  await expect(call(state, CHANNELS.saveSkillDraft, 'gone', { name: 'x', description: 'x', body: 'x' })).rejects.toThrow('no longer in the conversation');
  delete process.env.OMS_SKILLS_DIR;
});
