import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { CHANNELS, EVENTS } from '../../shared/api';
import { createWorkspace } from '../workspace';
import { officialSkills } from '../skill-catalog';
import { BuiltInAdapter, NATIVE_SESSION } from '../agent/builtin';
import { runTool } from '../agent/tools';
import { askCatalogue, forgetCatalogue } from '../models/catalogue';
import { builtinGuide } from '../agent/builtin-guides';
import { rememberProject, projectAt } from '../project';
import { BLENDER, blenderBinding } from '../blender';

const mocks = vi.hoisted(() => ({ root: '', delayAbort: false, usageFails: false, turns: [] as any[], watchers: [] as any[] }));
vi.mock('electron', () => ({
  app: { getPath: () => mocks.root, getVersion: () => '0.0.0' },
  safeStorage: { getSelectedStorageBackend: () => 'gnome_libsecret' },
  BrowserWindow: {},
  Notification: { isSupported: () => false },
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
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  return { state, window };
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
  expect(editor.state.task()?.title).toBe('Keep creating');
  editor.window.isVisible.mockReturnValue(true);
  expect(editor.state.task()?.background).toBe(false);
  mocks.turns[0].done({ ok: true });
  await pending;
  expect(editor.state.task()).toMatchObject({ status: 'done', activity: 'Completed' });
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
  expect(mocks.turns[0].context.content).toEqual([{ type: 'text', text: 'Make it blue' }]);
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
  expect(content.slice(1)).toEqual([{ type: 'text', text: 'Make it blue' }]);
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
const texts = (content: { type: string; text?: string }[]) => content.filter((c) => c.type === 'text').map((c) => c.text!);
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
