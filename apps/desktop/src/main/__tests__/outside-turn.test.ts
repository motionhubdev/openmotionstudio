import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { CHANNELS, EVENTS, type AgentEvent } from '../../shared/api';
import { createWorkspace } from '../workspace';
import { createInWorkspace, projectAt, titled } from '../project';
import { ProjectHistory } from '../history';
import { officialSkills } from '../skill-catalog';
import breakdown from '../../../../../skills/oms-video-breakdown/oms.json';

// An outside agent's turn (ADR 0008) with the agent itself replaced: what it does to the project's motions is scripted
// here, through the Studio's tools as the real one reaches them.
const mocks = vi.hoisted(() => ({
  root: '',
  tools: null as null | { suggest(text: string): void; useMotion(id: string): Promise<{ id: string; path: string }>; saveMedia?: unknown; proposeTitle?(titles: unknown, why: string): Promise<string> },
  /** What each turn was sent: the person's message as the agent reads it. */
  sent: [] as unknown[],
  turn: async (_dir: string) => {},
  outcome: { ok: true } as { ok: boolean; notice?: { text: string; error: boolean } },
  /** Whether the agent takes a message mid-turn, and the messages it was steered with. */
  steer: false,
  steered: [] as unknown[],
  /** A card the agent puts to the person during its turn, and the answer it got. */
  asking: null as null | { title: string; detail: string },
  answered: [] as string[],
  /** What the agent reports during its turn, before its work. */
  events: [] as unknown[],
  /** Whether the agent compacts on request, and how many times it was asked to. */
  compact: true,
  compacted: 0,
}));
vi.mock('electron', () => ({
  app: { getPath: () => mocks.root, getVersion: () => '0.0.0' },
  safeStorage: { getSelectedStorageBackend: () => 'gnome_libsecret' },
  BrowserWindow: {},
  Notification: { isSupported: () => false },
}));
vi.mock('../film/film', async (original) => ({
  ...(await original<typeof import('../film/film')>()),
  watchFilm: vi.fn(async (dir, onBuild) => {
    onBuild({ ok: true, version: 1, errors: [] });
    return { dir, dispose: vi.fn(), rebuild: vi.fn() };
  }),
}));
vi.mock('../agent/external', async (original) => ({
  ...(await original<typeof import('../agent/external')>()),
  findAgent: vi.fn(async () => ({ state: 'found', command: 'codex', prefix: [], version: '0.200.0' })),
}));
vi.mock('../agent/studio-mcp', () => ({
  startStudioMcp: vi.fn(async (tools) => {
    mocks.tools = tools;
    return { url: 'http://127.0.0.1:1/mcp', close: vi.fn() };
  }),
}));
vi.mock('../agent/codex', async (original) => ({
  ...(await original<typeof import('../agent/codex')>()),
  CodexAdapter: class {
    get caps() {
      return { steer: mocks.steer, compact: mocks.compact };
    }
    constructor(_launch: unknown, _dir: string, _version: string, private readonly place: (path: string) => string) {}
    async open() {
      return 'thread';
    }
    async turn(content: unknown, emit: (event: unknown) => void, _signal: unknown, ask: (asked: { title: string; detail: string }) => Promise<string>) {
      mocks.sent.push(content);
      mocks.events.forEach(emit);
      if (mocks.asking) mocks.answered.push(await ask(mocks.asking));
      await mocks.turn(this.place('.'));
      return { ...mocks.outcome, spent: { tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0 }, calls: 1 } };
    }
    async compact(emit: (event: unknown) => void) {
      mocks.compacted++;
      emit({ type: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' });
      return { ok: true, spent: { tokens: { input: 900, cacheRead: 0, cacheWrite: 0, output: 30, reasoning: 0 }, calls: 1 } };
    }
    steer(content: unknown) {
      mocks.steered.push(content);
      return true;
    }
    close() {}
  },
}));
// Taking a motion writes it as @motionhub/cli does, without the network.
vi.mock('../motions', async (original) => ({
  ...(await original<typeof import('../motions')>()),
  useMotion: vi.fn(async (dir: string, id: string) => {
    const folder = join(dir, 'motions', ...id.split('/'));
    await mkdir(join(folder, 'react', 'parts'), { recursive: true });
    await writeFile(join(folder, 'react', 'parts', 'ring.tsx'), 'export const Ring = () => null;');
    await writeFile(join(folder, 'MOTION.md'), '# Taken');
    return { id, path: join('motions', ...id.split('/')), name: id, line: '' };
  }),
}));

let project: string;
const workspaces: ReturnType<typeof createWorkspace>[] = [];
beforeAll(async () => {
  mocks.root = await mkdtemp(join(tmpdir(), 'oms-outside-'));
  project = join(mocks.root, 'film');
  await mkdir(join(project, '.oms'), { recursive: true });
  await writeFile(join(project, 'film.tsx'), 'export default function Film() { return null; }');
  await writeFile(join(project, '.oms', 'agent.json'), JSON.stringify({ kind: 'codex', items: [] }));
  await mkdir(join(project, 'motions', '@hub', 'kept'), { recursive: true });
  await writeFile(join(project, 'motions', '@hub', 'kept', 'MOTION.md'), 'as published');
});
afterAll(async () => {
  await rm(mocks.root, { recursive: true, force: true });
});
afterEach(async () => {
  await Promise.all(workspaces.splice(0).map((w) => w.close()));
  mocks.turn = async () => {};
  mocks.outcome = { ok: true };
  mocks.steer = false;
  mocks.steered = [];
  mocks.asking = null;
  mocks.answered = [];
  mocks.events = [];
  mocks.compact = true;
  mocks.compacted = 0;
  mocks.sent = [];
  vi.restoreAllMocks();
});

function windowStub() {
  return { webContents: { send: vi.fn() }, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: () => true, focus: vi.fn(), setTitle: vi.fn() };
}
/** The end events the panel was sent. */
const ends = (window: ReturnType<typeof windowStub>) =>
  window.webContents.send.mock.calls.filter(([channel, event]) => channel === EVENTS.agent && (event as AgentEvent).type === 'end').map(([, event]) => event as Extract<AgentEvent, { type: 'end' }>);

it('keeps a motion the Studio takes during the turn, and puts back what the agent changed in one', async () => {
  const window = { webContents: { send: vi.fn() }, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: () => true, focus: vi.fn(), setTitle: vi.fn() };
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  mocks.turn = async () => {
    await writeFile(join(project, 'motions', '@hub', 'kept', 'MOTION.md'), 'edited by the agent');
    await mocks.tools!.useMotion('@scope/screen-desk');
    await writeFile(join(project, 'parts.tsx'), "import { Ring } from './motions/@scope/screen-desk/react/parts/ring.tsx';");
  };
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Use the screen desk', [], [], 1)).toEqual({ ok: true });
  expect(await readFile(join(project, 'motions', '@scope', 'screen-desk', 'react', 'parts', 'ring.tsx'), 'utf8')).toBe('export const Ring = () => null;');
  expect(await readFile(join(project, 'motions', '@scope', 'screen-desk', 'MOTION.md'), 'utf8')).toBe('# Taken');
  expect(await readFile(join(project, 'motions', '@hub', 'kept', 'MOTION.md'), 'utf8')).toBe('as published');
});

it('reminds Codex on every turn, accepting only the tool and logging outcomes without prompt text', async () => {
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  const send = (text: string) => state.handlers.get(CHANNELS.sendMessage)!({} as never, text, [], [], 1);
  const panel = () => state.handlers.get(CHANNELS.conversation)!({} as never);
  mocks.events = [{ type: 'text', text: 'Next step: a storyboard.\n<!--oms-next: Draft a storyboard. -->' }];
  await send('Plan the film');
  expect(await panel()).not.toHaveProperty('suggestion');
  const suggestion = 'Draft the tiger shot list.';
  mocks.turn = async () => { mocks.tools!.suggest(suggestion); };
  await send('Keep going');
  expect(await panel()).toMatchObject({ suggestion });
  expect(window.webContents.send).toHaveBeenCalledWith(EVENTS.agent, { type: 'suggestion', text: suggestion });
  await send('Show me more');
  expect(await panel()).not.toHaveProperty('suggestion');
  for (const content of mocks.sent) expect((content as { text: string }[]).at(-1)?.text).toContain('mcp__open_motion_studio__suggest_next');
  expect(JSON.stringify(await panel())).not.toContain('turn-completion');
  const log = await readFile(join(project, '.oms', 'usage.jsonl'), 'utf8');
  expect(log.trim().split('\n').slice(-3).map(line => JSON.parse(line).suggestion)).toEqual(['missed', 'offered', 'filtered']);
  expect(log).not.toContain(suggestion);
});

it('scopes slash instructions to explicit turns on an existing coding thread', async () => {
  vi.spyOn(officialSkills(), 'commands').mockReturnValue([{ ...breakdown, current: breakdown.version }]);
  vi.spyOn(officialSkills(), 'guide').mockImplementation(id => id === breakdown.id ? 'Analyze only' : undefined);
  mocks.turn = async () => {};
  const window = { webContents: { send: vi.fn() }, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: () => true, focus: vi.fn(), setTitle: vi.fn() };
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  const send = state.handlers.get(CHANNELS.sendMessage)!;
  const input = () => JSON.stringify(mocks.sent.at(-1));
  await send({} as never, '/video-breakdown', [], [], 1, [], 'video-breakdown');
  expect(input()).toContain('Studio activates /video-breakdown');
  expect(input()).toContain('Analyze only');
  await send({} as never, '/review', [], [], 1, [], 'builtin:review');
  expect(input()).toContain('Studio activates /review');
  expect(input()).not.toContain('Analyze only');
  await expect(send({} as never, '/playbook-query', [], [], 1, [], 'builtin:playbook-query')).rejects.toThrow('linked to a playbook');
  await send({} as never, 'Discuss /video-breakdown', [], [], 1);
  expect(input()).not.toContain('Studio activates');
  expect(JSON.stringify(await state.handlers.get(CHANNELS.conversation)!({} as never))).not.toContain('Analyze only');
  await expect(send({} as never, 'Try this', [], [], 1, [], 'film')).rejects.toThrow('Unknown Studio command');
});

it('keeps a finished turn ok when History cannot record it, and says Undo is unavailable for it', async () => {
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  vi.spyOn(ProjectHistory.prototype, 'record').mockRejectedValue(new RangeError('Invalid string length'));
  mocks.turn = async () => {
    await writeFile(join(project, 'scene.tsx'), 'export const Scene = () => null;');
  };
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Add a scene', [], [], 1)).toEqual({ ok: true });
  const [end, ...more] = ends(window);
  expect(more).toEqual([]);
  expect(end).toMatchObject({ notice: undefined, checkpoint: undefined });
  expect(end!.unsaved).toEqual(["The Studio could not keep this turn's changes in History, so Undo is unavailable for this turn."]);
  // The notice is kept with the conversation, as the panel shows it.
  const kept = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8'));
  expect(kept.items.at(-1)).toEqual({ kind: 'notice', text: end!.unsaved![0], error: true });
  expect(await readFile(join(project, 'scene.tsx'), 'utf8')).toBe('export const Scene = () => null;');
});

it('still reports a turn the agent failed as failed, finished once', async () => {
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  mocks.outcome = { ok: false, notice: { text: 'Codex lost its connection.', error: true } };
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Try again', [], [], 1)).toEqual({ ok: false });
  const [end, ...more] = ends(window);
  expect(more).toEqual([]);
  expect(end).toMatchObject({ notice: { text: 'Codex lost its connection.', error: true } });
  expect(end!.unsaved).toBeUndefined();
});

it.each([
  { steer: true, taken: true },
  { steer: false, taken: false },
])('steers the running turn only where the agent says it can (caps.steer: $steer)', async ({ steer, taken }) => {
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  mocks.steer = steer;
  let release!: () => void;
  let running!: () => void;
  const started = new Promise<void>((done) => (running = done));
  mocks.turn = () => {
    running();
    return new Promise<void>((done) => (release = done));
  };
  const sent = state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Make it blue', [], [], 1);
  await started;
  expect(await state.handlers.get(CHANNELS.steerAgent)!({} as never, ' and red ')).toBe(taken);
  expect(mocks.steered).toEqual(taken ? [[{ type: 'text', text: 'and red' }]] : []);
  release();
  expect(await sent).toEqual({ ok: true });
  // A message taken in is the person's, in the conversation as it is kept.
  const kept: { kind: string; text?: string }[] = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8')).items;
  const turn = kept.slice(kept.findLastIndex((item) => item.kind === 'user' && item.text === 'Make it blue'));
  expect(turn.some((item) => item.kind === 'user' && item.text === 'and red')).toBe(taken);
});

it.each(['once', 'deny'] as const)("puts an outside agent's card to the person and gives the agent their answer (%s)", async (answer) => {
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  mocks.asking = { title: 'Run a command', detail: 'npm install' };
  const sent = state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Install it', [], [], 1);
  const agentEvents = () => window.webContents.send.mock.calls.filter(([channel]) => channel === EVENTS.agent).map(([, event]) => event as AgentEvent);
  await vi.waitFor(() => expect(agentEvents().some((e) => e.type === 'approval')).toBe(true));
  const card = agentEvents().find((e): e is Extract<AgentEvent, { type: 'approval' }> => e.type === 'approval')!;
  expect(card.approval).toMatchObject({ title: 'Run a command', detail: 'npm install' });
  await state.handlers.get(CHANNELS.answerApproval)!({} as never, card.approval.id, answer);
  expect(await sent).toEqual({ ok: true });
  expect(mocks.answered).toEqual([answer]);
  expect(agentEvents()).toContainEqual({ type: 'approval-done', id: card.approval.id, answer });
});

it("gives the Studio's MCP server for an outside agent save_media, for what the person's servers link to", async () => {
  const state = createWorkspace(windowStub() as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  mocks.tools = null;
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Keep that picture', [], [], 1)).toEqual({ ok: true });
  expect(mocks.tools!.saveMedia).toBeTypeOf('function');
});

it("keeps an outside agent's last plan of the turn and its dividers with the conversation, and gives them back", async () => {
  const state = createWorkspace(windowStub() as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  const last = { title: 'A title card', steps: [{ text: 'Draft it', status: 'done' }, { text: 'Check it', status: 'active' }], revision: 2 };
  mocks.events = [
    { type: 'plan', plan: { steps: [{ text: 'Draft it', status: 'active' }], revision: 1 } },
    { type: 'text', text: 'On it.' },
    { type: 'plan', plan: last },
    { type: 'context', used: 1200, window: 200000 },
    { type: 'marker', marker: 'compacted', text: 'Earlier turns were summarised to make room.' },
  ];
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Make a title card', [], [], 1)).toEqual({ ok: true });
  const kept: { kind: string; text?: string }[] = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8')).items;
  const turn = kept.slice(kept.findLastIndex((item) => item.kind === 'user' && item.text === 'Make a title card') + 1);
  // One plan for the turn, its last snapshot, where the turn first reported one; the context is not a conversation item.
  expect(turn).toEqual([
    { kind: 'plan', plan: last },
    { kind: 'assistant', text: 'On it.' },
    { kind: 'marker', marker: 'compacted', text: 'Earlier turns were summarised to make room.' },
  ]);
  expect(((await state.handlers.get(CHANNELS.conversation)!({} as never)) as { items: unknown[] }).items).toEqual(expect.arrayContaining(turn));
});

it('runs Compress on an outside agent as a turn of its own: its divider kept, no message, finished once', async () => {
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  const before: unknown[] = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8')).items;
  expect(await state.handlers.get(CHANNELS.compactConversation)!({} as never)).toEqual({ ok: true });
  expect(mocks.compacted).toBe(1);
  const kept: unknown[] = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8')).items;
  // Every item before stays; the divider follows them, with no message of the person's.
  expect(kept.slice(0, before.length)).toEqual(before);
  expect(kept.slice(before.length)).toEqual([{ kind: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' }]);
  const [end, ...more] = ends(window);
  expect(more).toEqual([]);
  expect(end).toMatchObject({ usage: { input: 900, output: 30, calls: 1 } });
  expect(end!.notice).toBeUndefined();
});

it('says an outside agent that cannot compact on request cannot, and asks it nothing', async () => {
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  // Its session made, by a turn, says it cannot (an ACP agent with no compact command).
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Hello', [], [], 1)).toEqual({ ok: true });
  mocks.compact = false;
  expect(((await state.handlers.get(CHANNELS.agents)!({} as never)) as { compact: boolean }).compact).toBe(false);
  expect(await state.handlers.get(CHANNELS.compactConversation)!({} as never)).toEqual({ ok: false });
  expect(mocks.compacted).toBe(0);
  expect(ends(window).at(-1)).toMatchObject({ notice: { text: 'Codex cannot compact its conversation on request.', error: true } });
});

it("says a title the agent wrote in film.md in the conversation, and the person's Change back writes the earlier one", async () => {
  await writeFile(join(project, 'film.md'), '# Café opening\n\n- For: the shop\n');
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  expect((await state.open(projectAt(project))).title).toBe('Café opening');
  mocks.turn = async () => {
    await writeFile(join(project, 'film.md'), '# Morning light\n\n- For: the shop\n');
  };
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Call it Morning light', [], [], 1)).toEqual({ ok: true });
  const said = window.webContents.send.mock.calls.filter(([channel, event]) => channel === EVENTS.agent && (event as AgentEvent).type === 'title');
  expect(said.map(([, event]) => event)).toEqual([{ type: 'title', title: 'Morning light', was: 'Café opening' }]);
  // Said before the turn's end, and kept with the conversation.
  const kept = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8'));
  expect(kept.items.at(-1)).toEqual({ kind: 'title', title: 'Morning light', was: 'Café opening' });
  expect(window.setTitle).toHaveBeenLastCalledWith('Morning light — OpenMotionStudio');
  expect(window.webContents.send).toHaveBeenCalledWith(EVENTS.project, expect.objectContaining({ title: 'Morning light' }));

  const back = await state.handlers.get(CHANNELS.setTitle)!({} as never, 'Café opening');
  expect(back).toMatchObject({ title: 'Café opening' });
  expect(await readFile(join(project, 'film.md'), 'utf8')).toBe('# Café opening\n\n- For: the shop\n');
  expect(window.setTitle).toHaveBeenLastCalledWith('Café opening — OpenMotionStudio');
  // The person's own change is in History, as any other change of theirs to take back.
  expect((await new ProjectHistory(project).list())[0]).toMatchObject({ label: 'film.md: # Café opening', files: [{ path: 'film.md', kind: 'modified' }] });
  await expect(state.handlers.get(CHANNELS.setTitle)!({} as never, 'one\ntwo')).rejects.toThrow('A title is one line.');
  await rm(join(project, 'film.md'));
});

it.each(['card', 'manual'])('refines the working name once and confirms it only by %s', async method => {
  const created = await createInWorkspace(mocks.root, { brief: 'Create a tiger music video' });
  const dir = created.path;
  await writeFile(join(dir, 'film.tsx'), 'export default function Film() { return null; }');
  await writeFile(join(dir, '.oms', 'agent.json'), JSON.stringify({ kind: 'codex', items: [] }));
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(dir));
  const call = (channel: string, ...args: unknown[]) => state.handlers.get(channel)!({} as never, ...args);
  const send = (text: string) => call(CHANNELS.sendMessage, text, [], [], 1);
  const card = () => window.webContents.send.mock.calls.filter(([, event]) => event.type === 'title-proposal').at(-1)![1];
  mocks.turn = async () => { await mocks.tools!.proposeTitle!(['Tiger Groove'], ''); };
  await send('Develop the character');
  expect(JSON.stringify(mocks.sent[0])).toContain('Provisional working title');
  expect(await titled(created)).toMatchObject({ provisionalTitle: 'Tiger Groove', path: dir });
  await expect(readFile(join(dir, 'film.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  await call(CHANNELS.answerTitle, card().id, 'keep');
  mocks.turn = async () => { await mocks.tools!.proposeTitle!(['New Beat'], ''); };
  await send('Suggest another name');
  expect(JSON.stringify(mocks.sent[1])).toContain('Do not repeat');
  expect(await call(CHANNELS.currentProject)).toMatchObject({ provisionalTitle: 'Tiger Groove' });
  const name = method === 'manual' ? 'Tiger Groove' : 'New Beat';
  if (method === 'manual') await call(CHANNELS.setTitle, name);
  else await call(CHANNELS.answerTitle, card().id, { use: name });
  await expect(call(CHANNELS.answerTitle, card().id, 'keep')).rejects.toThrow('answered already');
  const confirmed = await titled(created);
  expect(confirmed).toMatchObject({ title: name, path: dir, name: created.name });
  expect(confirmed).not.toHaveProperty('provisionalTitle');
  expect(await readFile(join(dir, 'film.md'), 'utf8')).toBe(`# ${name}\n`);
});

it("puts an agent's titles on a card that waits for the person, and tells the agent their answer with the next message", async () => {
  await writeFile(join(project, 'film.md'), '- For: the shop\n');
  const window = windowStub();
  const state = createWorkspace(window as never, vi.fn());
  workspaces.push(state);
  await state.open(projectAt(project));
  const said: string[] = [];
  mocks.turn = async () => {
    said.push(await mocks.tools!.proposeTitle!(['Café opening'], ''));
    // A second card replaces the first, still open; the film's title as it is, or a list too long, is refused.
    said.push(await mocks.tools!.proposeTitle!(['Morning light', 'Morning light', 'The first cup'], 'From the opening shot.'));
    await expect(mocks.tools!.proposeTitle!(['a', 'b', 'c', 'd'], '')).rejects.toThrow('one to three');
  };
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Make it warm', [], [], 1)).toEqual({ ok: true });
  expect(said[1]).toContain('"Morning light", "The first cup" on a card');
  // A message says nothing of the title while the person did nothing about it: the agent reads it in film.md.
  expect(JSON.stringify(mocks.sent[0])).not.toContain('film-title');
  const events = window.webContents.send.mock.calls.filter(([channel, event]) => channel === EVENTS.agent && String((event as AgentEvent).type).startsWith('title-')).map(([, event]) => event as AgentEvent);
  const [first, replaced, second] = events as [Extract<AgentEvent, { type: 'title-proposal' }>, AgentEvent, Extract<AgentEvent, { type: 'title-proposal' }>];
  expect(replaced).toEqual({ type: 'title-answered', id: first.id, answer: 'replaced' });
  expect(second).toMatchObject({ type: 'title-proposal', titles: ['Morning light', 'The first cup'], why: 'From the opening shot.' });

  // Answered after the turn: film.md takes the title, the card is answered in the saved conversation.
  await state.handlers.get(CHANNELS.answerTitle)!({} as never, second.id, { use: 'The first cup' });
  expect(await readFile(join(project, 'film.md'), 'utf8')).toBe('# The first cup\n\n- For: the shop\n');
  const kept = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8'));
  expect(kept.items.find((item: { id?: string }) => item.id === second.id)).toMatchObject({ kind: 'title-proposal', answer: { used: 'The first cup' } });
  await expect(state.handlers.get(CHANNELS.answerTitle)!({} as never, second.id, 'keep')).rejects.toThrow('answered already');
  await expect(state.handlers.get(CHANNELS.answerTitle)!({} as never, first.id, 'keep')).rejects.toThrow('answered already');

  // The next message tells the agent the title and what the person chose, once.
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Next', [], [], 1)).toEqual({ ok: true });
  const told = JSON.stringify(mocks.sent[1]);
  expect(told).toContain('film.md\'s first heading: \\"The first cup\\"');
  expect(told).toContain('The person used the title \\"The first cup\\" you proposed.');
  expect(await state.handlers.get(CHANNELS.sendMessage)!({} as never, 'Again', [], [], 1)).toEqual({ ok: true });
  expect(JSON.stringify(mocks.sent[2])).not.toContain('The person used');
  await rm(join(project, 'film.md'));
});
