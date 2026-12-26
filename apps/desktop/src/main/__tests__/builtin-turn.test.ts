import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHANNELS, EVENTS, type AgentEvent, type ChatItem, openQuestion } from '../../shared/api';
import { BuiltInAdapter } from '../agent/builtin';
import { CodexAdapter } from '../agent/codex';
import { completionGuide } from '../agent/next-prompt';
import { ProjectHistory } from '../history';
import type { Message, MessageParam } from '@motionhub/harness';
import { createWorkspace } from '../workspace';
import { projectAt } from '../project';
import { askCatalogue, forgetCatalogue } from '../models/catalogue';

const nativeRequest = (text: string) => [{ type: 'text', text }, { type: 'text', text: completionGuide('built-in') }];

// Turns through the workspace with the provider's model and Codex replaced: the person's words sent mid-turn reach the
// project's built-in session through steerAgent, join at the next step and are kept in .oms/native-session.json; and the
// conversation the person sees is kept in .oms/agent.json for every agent, across a reload and a switch (ADR 0040).
const mocks = vi.hoisted(() => ({
  root: '',
  /** Each model call waits on this, so the test can steer while it runs. */
  calling: null as null | ((messages: MessageParam[]) => Promise<Message>),
  /** The threads Codex was opened on, and what it says in a turn. */
  opened: [] as (string | undefined)[],
  /** The handoff each new Codex thread was given, or null for none. */
  handoffs: [] as (string | null)[],
  said: 'Codex here.',
  /** What Codex does in a turn before it answers, where a test sets it. */
  doing: null as null | ((emit: (event: AgentEvent) => void) => Promise<void>),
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
vi.mock('../providers', async (original) => {
  const real = await original<typeof import('../providers')>();
  return {
    ...real,
    providers: () => ({
      active: async () => ({ name: 'Anthropic', protocol: 'anthropic', offering: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-5-5', key: 'k' }),
      mcpConnections: async () => [],
      agentSettings: async () => ({}),
      lastAgent: async () => undefined,
      saveLastAgent: async () => {},
    }),
  };
});
vi.mock('../agent/external', async (original) => ({
  ...(await original<typeof import('../agent/external')>()),
  findAgent: vi.fn(async () => ({ state: 'found', command: 'agent', prefix: [], version: '9.9.9' })),
  claudeSignedIn: vi.fn(async () => true),
}));
vi.mock('../agent/studio-mcp', () => ({
  startStudioMcp: vi.fn(async () => ({ url: 'http://127.0.0.1:1/mcp', close: vi.fn() })),
}));
vi.mock('../agent/codex', async (original) => ({
  ...(await original<typeof import('../agent/codex')>()),
  startCodex: vi.fn(async () => ({ close: vi.fn() })),
  signedIn: vi.fn(async () => true),
  CodexAdapter: class {
    readonly caps = { steer: false, compact: true };
    async compact() {
      throw new Error('A new thread is not compacted.');
    }
    async open({ thread, handoff }: { thread?: string; handoff?: () => Promise<string> }) {
      mocks.opened.push(thread);
      if (!thread) mocks.handoffs.push(handoff ? await handoff() : null);
      return thread ?? `thread-${mocks.opened.length}`;
    }
    async turn(_content: unknown, emit: (event: AgentEvent) => void) {
      await mocks.doing?.(emit);
      emit({ type: 'text', text: mocks.said });
      return { ok: true, spent: { tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0 }, calls: 1 } };
    }
    steer() {
      return false;
    }
    close() {}
  },
}));
vi.mock('../agent/model', async (original) => ({
  ...(await original<typeof import('../agent/model')>()),
  // The model's words are streamed to the panel as the real call streams them.
  caller: () => async (messages: MessageParam[], onText: (text: string) => void) => {
    const answer = await mocks.calling!(messages);
    for (const block of answer.content) if (block.type === 'text') onText(block.text);
    return answer;
  },
}));

const reply = (content: unknown[], stop: Message['stop_reason'] = 'end_turn') =>
  ({ id: 'msg', type: 'message', role: 'assistant', model: 'm', content, stop_reason: stop, usage: { input_tokens: 40, cache_read_input_tokens: 2000 } }) as unknown as Message;

let project: string;
beforeAll(async () => {
  // The catalogue as openmotion.studio answers it, for the model's context window (ADR 0044).
  await askCatalogue((async () => new Response(JSON.stringify({ ways: { anthropic: { baseUrl: 'https://api.anthropic.com', protocol: 'anthropic', models: [{ id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', context: 1_000_000 }] } } }))) as unknown as typeof fetch);
  mocks.root = await mkdtemp(join(tmpdir(), 'oms-builtin-'));
  project = join(mocks.root, 'film');
  await mkdir(project, { recursive: true });
  await writeFile(join(project, 'film.tsx'), 'export default function Film() { return null; }');
});
afterAll(async () => {
  forgetCatalogue();
  await rm(mocks.root, { recursive: true, force: true });
});

it('takes words mid-turn into the built-in agent’s next step, keeps them, and reports the context against the window', async () => {
  const window = { webContents: { send: vi.fn() }, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: () => true, focus: vi.fn(), setTitle: vi.fn() };
  const workspace = createWorkspace(window as never, vi.fn());
  await workspace.open(projectAt(project));
  const seen: MessageParam[][] = [];
  let release!: () => void;
  let started!: () => void;
  const first = new Promise<void>((done) => (started = done));
  mocks.calling = async (messages) => {
    seen.push(structuredClone(messages));
    if (seen.length === 1) {
      started();
      await new Promise<void>((done) => (release = done));
      return reply([{ type: 'tool_use', id: 't1', name: 'list_files', input: {} }], 'tool_use');
    }
    return reply([{ type: 'text', text: 'Blue it is.' }]);
  };
  // No turn runs: the words wait.
  expect(await workspace.handlers.get(CHANNELS.steerAgent)!({} as never, 'too early')).toBe(false);
  const sent = workspace.handlers.get(CHANNELS.sendMessage)!({} as never, 'Make a film', [], [], 1);
  await first;
  expect(await workspace.handlers.get(CHANNELS.steerAgent)!({} as never, ' make it blue ')).toBe(true);
  release();
  expect(await sent).toEqual({ ok: true });

  // The model read the words on its next call, after the result it asked for.
  expect(seen[1]!.at(-1)!.content).toEqual([expect.objectContaining({ type: 'tool_result', tool_use_id: 't1' }), { type: 'text', text: 'make it blue' }]);
  const kept = JSON.parse(await readFile(join(project, '.oms', 'native-session.json'), 'utf8')) as MessageParam[];
  expect(kept).toHaveLength(4);
  const { items } = (await workspace.handlers.get(CHANNELS.conversation)!({} as never)) as { items: { kind: string; text?: string }[] };
  expect(items.filter((i) => i.kind === 'user').map((i) => i.text)).toEqual(['Make a film', 'make it blue']);
  // The panel's items, the steered words among them, are kept beside the agent, not rebuilt from the native session.
  expect(JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8')).items).toEqual(items);

  const events = window.webContents.send.mock.calls.filter(([channel]) => channel === EVENTS.agent).map(([, event]) => event as AgentEvent);
  expect(events.filter((e) => e.type === 'context')).toEqual([
    { type: 'context', used: 2040, window: 1_000_000 },
    { type: 'context', used: 2040, window: 1_000_000 },
  ]);
  await workspace.close();
});

it('runs Compress on the built-in agent: a summary in place of the older turns in its native session, its divider kept with every item', async () => {
  const window = { webContents: { send: vi.fn() }, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: () => true, focus: vi.fn(), setTitle: vi.fn() };
  const workspace = createWorkspace(window as never, vi.fn());
  await workspace.open(projectAt(project));
  // The project's conversation holds the first test's turn; one more, then Compress.
  const calls: MessageParam[][] = [];
  mocks.calling = async (messages) => {
    calls.push(messages);
    return reply([{ type: 'text', text: calls.length === 1 ? 'Faded.' : 'The film was made, blue.' }]);
  };
  expect(((await workspace.handlers.get(CHANNELS.agents)!({} as never)) as { compact: boolean }).compact).toBe(true);
  expect(await workspace.handlers.get(CHANNELS.sendMessage)!({} as never, 'Now fade it in', [], [], 1)).toEqual({ ok: true });
  const before = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8')).items as ChatItem[];
  expect(await workspace.handlers.get(CHANNELS.compactConversation)!({} as never)).toEqual({ ok: true });
  expect(calls).toHaveLength(2);
  const kept = JSON.parse(await readFile(join(project, '.oms', 'native-session.json'), 'utf8')) as MessageParam[];
  // The summary, then the latest turn as it was.
  expect(kept).toHaveLength(3);
  expect(JSON.stringify(kept[0])).toContain('The film was made, blue.');
  expect(kept.slice(1)).toEqual([
    { role: 'user', content: nativeRequest('Now fade it in') },
    expect.objectContaining({ role: 'assistant' }),
  ]);
  const events = window.webContents.send.mock.calls.filter(([channel]) => channel === EVENTS.agent).map(([, event]) => event as AgentEvent);
  const compacted = events.slice(events.findLastIndex((e) => e.type === 'end' && e !== events.at(-1)) + 1);
  expect(compacted.map((e) => e.type)).toEqual(['marker', 'end']);
  expect(compacted.at(-1)).toMatchObject({ usage: { input: 40, cacheRead: 2000, calls: 1 } });
  // The panel keeps every item, the divider after them, through applyEvent into .oms/agent.json.
  const items = JSON.parse(await readFile(join(project, '.oms', 'agent.json'), 'utf8')).items as ChatItem[];
  expect(items.slice(0, before.length)).toEqual(before);
  expect(items.slice(before.length)).toEqual([{ kind: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' }]);
  expect(await workspace.handlers.get(CHANNELS.conversation)!({} as never)).toEqual({ items, running: false, skills: [] });
  await workspace.close();
});

it('says a compaction that failed in a turn that ended with its own notice beside it, in the end event', async () => {
  const window = { webContents: { send: vi.fn() }, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: () => true, focus: vi.fn(), setTitle: vi.fn() };
  const workspace = createWorkspace(window as never, vi.fn());
  await workspace.open(projectAt(project));
  let calls = 0;
  // A turn that fills most of the model's 1,000,000-token window, then one whose summary fails and is cut off itself.
  mocks.calling = async () => {
    calls++;
    if (calls === 1) return { ...reply([{ type: 'text', text: 'Long.' }]), usage: { input_tokens: 10, cache_read_input_tokens: 800_000 } } as unknown as Message;
    if (calls === 2) throw new Error('overloaded');
    return reply([{ type: 'text', text: 'Half a' }], 'max_tokens');
  };
  expect(await workspace.handlers.get(CHANNELS.sendMessage)!({} as never, 'A long one', [], [], 1)).toEqual({ ok: true });
  expect(await workspace.handlers.get(CHANNELS.sendMessage)!({} as never, 'And then', [], [], 1)).toEqual({ ok: false });
  expect(calls).toBe(3);
  const events = window.webContents.send.mock.calls.filter(([channel]) => channel === EVENTS.agent).map(([, event]) => event as AgentEvent);
  const end = events.findLast((e): e is Extract<AgentEvent, { type: 'end' }> => e.type === 'end')!;
  expect(end.notice).toEqual({ text: 'The reply was cut off at its length limit.', error: true });
  expect(end.unsaved).toEqual([expect.stringMatching(/^The conversation could not be compacted: .*overloaded.* It goes on as it was\.$/)]);
  await workspace.close();
});

describe('one visible conversation for every agent', () => {
  const window = () => ({ webContents: { send: vi.fn() }, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: () => true, focus: vi.fn(), setTitle: vi.fn() });
  const workspaces: ReturnType<typeof createWorkspace>[] = [];
  let dir: string;
  /** A workspace with the project open, as the app opens it, again after each reload. */
  const opened = async () => {
    const workspace = createWorkspace(window() as never, vi.fn());
    workspaces.push(workspace);
    await workspace.open(projectAt(dir));
    return workspace;
  };
  const call = (workspace: ReturnType<typeof createWorkspace>, channel: string, ...args: unknown[]) => workspace.handlers.get(channel)!({} as never, ...args);
  const shown = async (workspace: ReturnType<typeof createWorkspace>) => ((await call(workspace, CHANNELS.conversation)) as { items: ChatItem[] }).items;
  const onDisk = async (file: string) => JSON.parse(await readFile(join(dir, '.oms', file), 'utf8'));
  const kinds = (items: ChatItem[]) => items.map((i) => (i.kind === 'marker' ? `marker:${i.text}` : i.kind === 'user' || i.kind === 'assistant' ? `${i.kind}:${i.text}` : i.kind));

  beforeEach(async () => {
    dir = await mkdtemp(join(mocks.root, 'project-'));
    await writeFile(join(dir, 'film.tsx'), 'export default function Film() { return null; }');
    mocks.opened = [];
    mocks.handoffs = [];
    mocks.doing = null;
    // The built-in agent plans, then answers.
    let calls = 0;
    mocks.calling = async () =>
      ++calls % 2
        ? reply([{ type: 'tool_use', id: `p${calls}`, name: 'update_plan', input: { steps: [{ text: 'Draw', status: 'done' }] } }], 'tool_use')
        : reply([{ type: 'text', text: 'Drawn.' }]);
  });
  afterEach(async () => {
    await Promise.all(workspaces.splice(0).map((w) => w.close()));
  });

  it('sends a workspace request to the active window once, never as a replayable conversation step', async () => {
    const w = window();
    const workspace = createWorkspace(w as never, vi.fn());
    workspaces.push(workspace);
    await workspace.open(projectAt(dir));
    const request = { workspace: 'code', target: 'film.tsx', participation: false };
    let calls = 0;
    mocks.calling = async () => ++calls === 1
      ? reply([{ type: 'tool_use', id: 'display', name: 'show_workspace', input: request }], 'tool_use')
      : reply([{ type: 'text', text: 'Here.' }]);
    expect(await call(workspace, CHANNELS.sendMessage, 'Show code', [], [], 1)).toEqual({ ok: true });
    const events = w.webContents.send.mock.calls.filter(([channel]) => channel === EVENTS.agent).map(([, event]) => event as AgentEvent);
    expect(events.filter(event => event.type === 'workspace-request')).toEqual([{ type: 'workspace-request', request }]);
    expect(kinds(await shown(workspace))).toEqual(['user:Show code', 'assistant:Here.']);
  });

  it('keeps a built-in turn’s items, its plan among them, in .oms/agent.json and gives them back after a reload', async () => {
    const first = await opened();
    expect(await call(first, CHANNELS.sendMessage, 'Make a film', [], [], 1)).toEqual({ ok: true });
    const items = await shown(first);
    expect(kinds(items)).toEqual(['user:Make a film', 'plan', 'assistant:Drawn.']);
    expect(await onDisk('agent.json')).toEqual({ kind: 'built-in', items });
    // The native session is only the protocol's messages.
    expect((await onDisk('native-session.json')).map((m: MessageParam) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    await first.close();
    expect(await shown(await opened())).toEqual(items);
  });

  it('answers a window opening from the agents last checked by any window, and asks them again only when told to', async () => {
    const { findAgent } = await import('../agent/external');
    // Windows with no project open, as Home is: each its own workspace.
    const window2 = () => {
      const workspace = createWorkspace(window() as never, vi.fn());
      workspaces.push(workspace);
      return workspace;
    };
    await call(window2(), CHANNELS.agents, true);
    const asked = vi.mocked(findAgent).mock.calls.length;
    // Another window opening: answered at once from the shared check, which is fresh.
    expect(((await call(window2(), CHANNELS.agents)) as { harnesses: { state: string }[] }).harnesses.every((h) => h.state === 'ready')).toBe(true);
    expect(vi.mocked(findAgent).mock.calls.length).toBe(asked);
    // The person's own check asks every agent again.
    await call(window2(), CHANNELS.agents, true);
    expect(vi.mocked(findAgent).mock.calls.length).toBeGreaterThan(asked);
  });

  it('keeps the conversation across a switch, marks it, and starts the new agent with no native session', async () => {
    const workspace = await opened();
    await call(workspace, CHANNELS.sendMessage, 'Make a film', [], [], 1);
    await call(workspace, CHANNELS.useAgent, 'codex');
    expect(kinds(await shown(workspace))).toEqual(['user:Make a film', 'plan', 'assistant:Drawn.', 'marker:Now talking to Codex.']);
    expect(await onDisk('agent.json')).toEqual({ kind: 'codex', items: await shown(workspace) });
    expect(await onDisk('native-session.json')).toEqual([]);
    // Codex's first turn opens a new thread, and the conversation goes on in the same items.
    await call(workspace, CHANNELS.sendMessage, 'Brighter', [], [], 1);
    expect(mocks.opened).toEqual([undefined]);
    expect(await onDisk('agent.json')).toMatchObject({ kind: 'codex', thread: 'thread-1' });
    await workspace.close();
    // The built-in agent's marker survives a reload, as everything else in the items does.
    expect(kinds(await shown(await opened()))).toEqual([
      'user:Make a film', 'plan', 'assistant:Drawn.', 'marker:Now talking to Codex.', 'user:Brighter', 'assistant:Codex here.',
    ]);
  });

  it('opens a new native session for an agent switched back to', async () => {
    const workspace = await opened();
    await call(workspace, CHANNELS.useAgent, 'codex');
    await call(workspace, CHANNELS.sendMessage, 'Hello Codex', [], [], 1);
    await call(workspace, CHANNELS.useAgent, 'built-in');
    expect(await onDisk('agent.json')).not.toHaveProperty('thread');
    await call(workspace, CHANNELS.sendMessage, 'Hello again', [], [], 1);
    // The built-in agent's native session holds only what was said to it: the handoff of what Codex had, then the words.
    const [first] = (await onDisk('native-session.json'))[0].content;
    expect(first.text).toMatch(/^<handoff>\n[\s\S]*## The person's latest request before this message\n\nHello Codex\n/);
    expect((await onDisk('native-session.json'))[0].content.slice(1)).toEqual(nativeRequest('Hello again'));
    await call(workspace, CHANNELS.useAgent, 'codex');
    expect(await onDisk('native-session.json')).toEqual([]);
    await call(workspace, CHANNELS.sendMessage, 'Back to you', [], [], 1);
    expect(mocks.opened).toEqual([undefined, undefined]);
    expect(kinds(await shown(workspace)).filter((k) => k.startsWith('marker') || k.startsWith('user'))).toEqual([
      'marker:Now talking to Codex.', 'user:Hello Codex', 'marker:Now talking to the built-in agent.', 'user:Hello again',
      'marker:Now talking to Codex.', 'user:Back to you',
    ]);
  });

  it('takes a compacted native session for what it is: never lost, so no handoff and no recovered divider', async () => {
    let calls = 0;
    mocks.calling = async () => {
      calls++;
      // The third call is Compress's summary; every other answers.
      return reply([{ type: 'text', text: calls === 3 ? 'Earlier: a film, then brighter.' : `Answer ${calls}.` }]);
    };
    const workspace = await opened();
    await call(workspace, CHANNELS.sendMessage, 'Make a film', [], [], 1);
    await call(workspace, CHANNELS.sendMessage, 'Brighter', [], [], 1);
    expect(await call(workspace, CHANNELS.compactConversation)).toEqual({ ok: true });
    await call(workspace, CHANNELS.sendMessage, 'Slower', [], [], 1);
    const native = (await onDisk('native-session.json')) as MessageParam[];
    expect(JSON.stringify(native[0])).toContain('Earlier: a film, then brighter.');
    expect(JSON.stringify(native)).not.toContain('<handoff>');
    expect(native.at(-2)).toEqual({ role: 'user', content: nativeRequest('Slower') });
    expect(kinds(await shown(workspace)).filter((k) => k.startsWith('marker'))).toEqual(['marker:The conversation was compacted to fit the model’s context.']);
  });

  it('undoes a built-in turn that began with a handoff back to before its message, as the native session holds it', async () => {
    const workspace = await opened();
    await call(workspace, CHANNELS.useAgent, 'codex');
    await call(workspace, CHANNELS.sendMessage, 'Hello Codex', [], [], 1);
    await call(workspace, CHANNELS.useAgent, 'built-in');
    let calls = 0;
    mocks.calling = async () =>
      ++calls === 1
        ? reply([{ type: 'tool_use', id: 'w1', name: 'write_file', input: { path: 'note.txt', content: 'hi' } }], 'tool_use')
        : reply([{ type: 'text', text: 'Written.' }]);
    // Opened again with a window whose events the test reads.
    const w = window();
    const sent = createWorkspace(w as never, vi.fn());
    workspaces.push(sent);
    await workspace.close();
    await sent.open(projectAt(dir));
    expect(await call(sent, CHANNELS.sendMessage, 'Write a note', [], [], 1)).toEqual({ ok: true });
    // The message as the native session holds it: the handoff first, then the words.
    expect(JSON.stringify((await onDisk('native-session.json'))[0])).toContain('<handoff>');
    const end = w.webContents.send.mock.calls.map(([, e]) => e as AgentEvent).findLast((e) => e.type === 'end') as Extract<AgentEvent, { type: 'end' }>;
    expect(end.checkpoint).toBeTruthy();
    expect(await call(sent, CHANNELS.undoTurn, end.checkpoint)).toEqual({ text: 'Write a note' });
    expect(await onDisk('native-session.json')).toEqual([]);
  });

  it('undoes the files of a turn compacted part way, and says the agent still remembers it', async () => {
    let calls = 0;
    mocks.calling = async () => {
      calls++;
      if (calls === 8) return reply([{ type: 'text', text: 'Earlier: notes were written.' }]);
      if (calls === 9) return reply([{ type: 'text', text: 'Written.' }]);
      const read = calls === 7 ? 990_000 : 10;
      return { ...reply([{ type: 'tool_use', id: `w${calls}`, name: 'write_file', input: { path: `note${calls}.txt`, content: 'hi' } }], 'tool_use'), usage: { input_tokens: read } } as unknown as Message;
    };
    const w = window();
    const workspace = createWorkspace(w as never, vi.fn());
    workspaces.push(workspace);
    await workspace.open(projectAt(dir));
    expect(await call(workspace, CHANNELS.sendMessage, 'Write notes', [], [], 1)).toEqual({ ok: true });
    expect(calls).toBe(9);
    const end = w.webContents.send.mock.calls.map(([, e]) => e as AgentEvent).findLast((e) => e.type === 'end') as Extract<AgentEvent, { type: 'end' }>;
    const native = await onDisk('native-session.json');
    await call(workspace, CHANNELS.undoTurn, end.checkpoint);
    // The summary holds steps of the turn, so cutting the session at its message would not forget them.
    expect(await onDisk('native-session.json')).toEqual(native);
    expect((await shown(workspace)).at(-1)).toMatchObject({ kind: 'notice', text: 'The files are back as they were. The agent still remembers the turn you undid.' });
  });

  it('keeps what the agent remembers when an undone turn’s message went into a summary', async () => {
    let calls = 0;
    const w = window();
    const workspace = createWorkspace(w as never, vi.fn());
    workspaces.push(workspace);
    mocks.calling = async () => {
      calls++;
      if (calls === 1) return reply([{ type: 'text', text: 'Hello.' }]);
      if (calls === 2) {
        await workspace.handlers.get(CHANNELS.steerAgent)!({} as never, 'And a second one');
        return reply([{ type: 'text', text: 'Written.' }]);
      }
      if (calls === 3) return { ...reply([{ type: 'tool_use', id: 'w3', name: 'write_file', input: { path: 'note.txt', content: 'hi' } }], 'tool_use'), usage: { input_tokens: 990_000 } } as unknown as Message;
      return reply([{ type: 'text', text: calls === 4 ? 'Earlier: notes were asked for.' : 'Both written.' }]);
    };
    await workspace.open(projectAt(dir));
    await call(workspace, CHANNELS.sendMessage, 'Hello', [], [], 1);
    await call(workspace, CHANNELS.sendMessage, 'Write notes', [], [], 2);
    expect(calls).toBe(5);
    const end = w.webContents.send.mock.calls.map(([, e]) => e as AgentEvent).findLast((e) => e.type === 'end') as Extract<AgentEvent, { type: 'end' }>;
    const native = await onDisk('native-session.json');
    expect(JSON.stringify(native)).toContain('Earlier: notes were asked for.');
    await call(workspace, CHANNELS.undoTurn, end.checkpoint);
    expect(await onDisk('native-session.json')).toEqual(native);
  });

  it('keeps a turn’s one plan updating in place across words steered into it, and undoes the turn whole', async () => {
    const w = window();
    const workspace = createWorkspace(w as never, vi.fn());
    workspaces.push(workspace);
    await workspace.open(projectAt(dir));
    const seen: MessageParam[][] = [];
    let steer!: () => void;
    const planned = new Promise<void>((done) => (steer = done));
    let release!: () => void;
    mocks.calling = async (messages) => {
      seen.push(structuredClone(messages));
      if (seen.length === 1)
        return reply([
          { type: 'tool_use', id: 'p1', name: 'update_plan', input: { steps: [{ text: 'Draw', status: 'active' }] } },
          { type: 'tool_use', id: 'w1', name: 'write_file', input: { path: 'note.txt', content: 'hi' } },
        ], 'tool_use');
      if (seen.length === 2) {
        // The first plan is in; the person steers while this call runs.
        steer();
        await new Promise<void>((done) => (release = done));
        return reply([{ type: 'tool_use', id: 'p2', name: 'update_plan', input: { steps: [{ text: 'Draw', status: 'done' }, { text: 'Blue', status: 'active' }] } }], 'tool_use');
      }
      return reply([{ type: 'text', text: 'Blue it is.' }]);
    };
    const sent = call(workspace, CHANNELS.sendMessage, 'Make a film', [], [], 1);
    await planned;
    expect(await call(workspace, CHANNELS.steerAgent, 'make it blue')).toBe(true);
    release();
    expect(await sent).toEqual({ ok: true });

    // The step hook joined the words before the third call, after the second plan's result.
    expect(seen[2]!.at(-1)!.content).toEqual([expect.objectContaining({ type: 'tool_result', tool_use_id: 'p2' }), { type: 'text', text: 'make it blue' }]);
    const items = await shown(workspace);
    expect(kinds(items)).toEqual(['user:Make a film', 'plan', 'tool', 'user:make it blue', 'assistant:Blue it is.']);
    expect(items[3]).toEqual({ kind: 'user', text: 'make it blue', at: expect.any(Number), marks: [], steered: true });
    // One plan for the turn, its second snapshot, where the turn first reported one.
    expect(items[1]).toMatchObject({ kind: 'plan', plan: { steps: [{ text: 'Draw', status: 'done' }, { text: 'Blue', status: 'active' }] } });
    expect((await onDisk('agent.json')).items).toEqual(items);

    // Undo takes back the turn from its own message, the steered words with it.
    const end = w.webContents.send.mock.calls.map(([, e]) => e as AgentEvent).findLast((e) => e.type === 'end') as Extract<AgentEvent, { type: 'end' }>;
    expect(await call(workspace, CHANNELS.undoTurn, end.checkpoint)).toEqual({ text: 'Make a film' });
    expect(await shown(workspace)).toEqual([]);
    expect(await onDisk('native-session.json')).toEqual([]);
  });

  it.each(['built-in', 'codex'])('resets %s: every item kept and marked once, its native session, question, approvals and Undo gone', async (kind) => {
    const workspace = await opened();
    if (kind !== 'built-in') await call(workspace, CHANNELS.useAgent, kind);
    // A turn that writes a file (so it can be undone) and ends asking the person a question.
    const asking: AgentEvent = { type: 'tool', id: 'q1', name: 'ask_person', summary: 'Asking you', ask: { question: 'Which look?', options: ['Calm', 'Bold'] } };
    if (kind === 'built-in') {
      let calls = 0;
      mocks.calling = async () =>
        ++calls === 1
          ? reply([{ type: 'tool_use', id: 'w1', name: 'write_file', input: { path: 'note.txt', content: 'hi' } }], 'tool_use')
          : reply([{ type: 'tool_use', id: 'q1', name: 'ask_person', input: { question: 'Which look?', options: ['Calm', 'Bold'] } }], 'tool_use');
    } else {
      mocks.doing = async (emit) => {
        await writeFile(join(dir, 'note.txt'), 'hi');
        emit(asking);
        emit({ type: 'tool-result', id: 'q1', ok: true, text: 'Asked.' });
      };
    }
    await call(workspace, CHANNELS.sendMessage, 'Make a film', [], [], 1);
    const before = await shown(workspace);
    expect(openQuestion(before)?.id).toBe('q1');
    // The turn's History entry, which Undo would take back.
    const [entry] = await new ProjectHistory(dir).list();
    const close = vi.spyOn(kind === 'built-in' ? BuiltInAdapter.prototype : CodexAdapter.prototype, 'close');
    await call(workspace, CHANNELS.resetConversation);
    await call(workspace, CHANNELS.resetConversation);
    const marker: ChatItem = { kind: 'marker', marker: 'reset', text: 'Started afresh: the agent no longer remembers what is above.' };
    expect(await shown(workspace)).toEqual([...before, marker]);
    expect(await onDisk('agent.json')).toEqual({ kind, items: [...before, marker] });
    expect(await onDisk('native-session.json')).toEqual([]);
    // The session was closed by the first reset; the second had none to close.
    expect(close).toHaveBeenCalledTimes(1);
    close.mockRestore();
    expect(openQuestion(await shown(workspace))).toBeUndefined();
    await expect(call(workspace, CHANNELS.undoTurn, entry!.id)).rejects.toThrow('Only the last turn can be undone here');
  });

  it.each(['built-in', 'codex'])('opens a new session for %s after a reset, with no handoff and no recovered divider', async (kind) => {
    const workspace = await opened();
    if (kind !== 'built-in') await call(workspace, CHANNELS.useAgent, kind);
    await call(workspace, CHANNELS.sendMessage, 'Make a film', [], [], 1);
    await call(workspace, CHANNELS.resetConversation);
    // Compress on the session opened new after it has nothing to compact.
    expect(await call(workspace, CHANNELS.compactConversation)).toEqual({ ok: true });
    expect((await shown(workspace)).at(-1)).toEqual({ kind: 'notice', text: 'There is nothing to compact yet.', error: false });
    await call(workspace, CHANNELS.sendMessage, 'Start again', [], [], 1);
    if (kind === 'built-in') {
      expect((await onDisk('native-session.json'))[0]).toEqual({ role: 'user', content: nativeRequest('Start again') });
    } else {
      // Compress opened the new thread, with nothing handed to it, and the message went on in it.
      expect(mocks.opened).toEqual([undefined, undefined, 'thread-2']);
      expect(mocks.handoffs).toEqual([null, null]);
    }
    expect(kinds(await shown(workspace)).filter((k) => k.startsWith('marker'))).toEqual(
      [...(kind === 'built-in' ? [] : ['marker:Now talking to Codex.']), 'marker:Started afresh: the agent no longer remembers what is above.'],
    );
  });

  it('hands over only the turns after a reset on a switch of agent', async () => {
    const workspace = await opened();
    await call(workspace, CHANNELS.sendMessage, 'Make a red film', [], [], 1);
    await call(workspace, CHANNELS.resetConversation);
    await call(workspace, CHANNELS.sendMessage, 'Make a blue film', [], [], 1);
    await call(workspace, CHANNELS.useAgent, 'codex');
    await call(workspace, CHANNELS.sendMessage, 'Brighter', [], [], 1);
    expect(mocks.handoffs).toHaveLength(1);
    expect(mocks.handoffs[0]).toContain('Make a blue film');
    expect(mocks.handoffs[0]).not.toContain('Make a red film');
  });

  it('opens a project of an earlier release with an empty panel and a fresh built-in session, leaving its session.json as it was', async () => {
    await mkdir(join(dir, '.oms'), { recursive: true });
    const old = JSON.stringify([{ role: 'user', content: 'An earlier film' }, { role: 'assistant', content: 'Made.' }]);
    await writeFile(join(dir, '.oms', 'session.json'), old);
    const workspace = await opened();
    expect(await shown(workspace)).toEqual([]);
    let sent: MessageParam[] = [];
    mocks.calling = async (messages) => ((sent = structuredClone(messages)), reply([{ type: 'text', text: 'Hello.' }]));
    await call(workspace, CHANNELS.sendMessage, 'A new film', [], [], 1);
    expect(sent).toHaveLength(1);
    await call(workspace, CHANNELS.useAgent, 'codex');
    await call(workspace, CHANNELS.resetConversation);
    expect(await readFile(join(dir, '.oms', 'session.json'), 'utf8')).toBe(old);
  });
});
