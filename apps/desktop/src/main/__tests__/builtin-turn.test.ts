import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { CHANNELS, EVENTS, type AgentEvent } from '../../shared/api';
import type { Message, MessageParam } from '../agent/model';
import { createWorkspace } from '../workspace';
import { projectAt } from '../project';

// A built-in turn through the workspace with the provider's model replaced: the person's words sent mid-turn reach the
// project's built-in session through steerAgent, join at the next step and are kept in .oms/session.json.
const mocks = vi.hoisted(() => ({
  root: '',
  /** Each model call waits on this, so the test can steer while it runs. */
  calling: null as null | ((messages: MessageParam[]) => Promise<Message>),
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
    }),
  };
});
vi.mock('../agent/model', async (original) => ({
  ...(await original<typeof import('../agent/model')>()),
  caller: () => async (messages: MessageParam[]) => mocks.calling!(messages),
}));

const reply = (content: unknown[], stop: Message['stop_reason'] = 'end_turn') =>
  ({ id: 'msg', type: 'message', role: 'assistant', model: 'm', content, stop_reason: stop, usage: { input_tokens: 40, cache_read_input_tokens: 2000 } }) as unknown as Message;

let project: string;
beforeAll(async () => {
  mocks.root = await mkdtemp(join(tmpdir(), 'oms-builtin-'));
  project = join(mocks.root, 'film');
  await mkdir(project, { recursive: true });
  await writeFile(join(project, 'film.tsx'), 'export default function Film() { return null; }');
});
afterAll(async () => {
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
  const kept = JSON.parse(await readFile(join(project, '.oms', 'session.json'), 'utf8')) as MessageParam[];
  expect(kept).toHaveLength(4);
  const items = (await workspace.handlers.get(CHANNELS.conversation)!({} as never)) as { kind: string; text?: string }[];
  expect(items.filter((i) => i.kind === 'user').map((i) => i.text)).toEqual(['Make a film', 'make it blue']);

  const events = window.webContents.send.mock.calls.filter(([channel]) => channel === EVENTS.agent).map(([, event]) => event as AgentEvent);
  expect(events.filter((e) => e.type === 'context')).toEqual([
    { type: 'context', used: 2040, window: 1_000_000 },
    { type: 'context', used: 2040, window: 1_000_000 },
  ]);
  await workspace.close();
});

it('runs Compress on the built-in agent: a summary in place of the older turns in .oms/session.json, a divider and the turn’s end', async () => {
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
  expect(await workspace.handlers.get(CHANNELS.compactConversation)!({} as never)).toEqual({ ok: true });
  expect(calls).toHaveLength(2);
  const kept = JSON.parse(await readFile(join(project, '.oms', 'session.json'), 'utf8')) as MessageParam[];
  // The summary, then the latest turn as it was.
  expect(kept).toHaveLength(3);
  expect(JSON.stringify(kept[0])).toContain('The film was made, blue.');
  expect(kept.slice(1)).toEqual([
    { role: 'user', content: [{ type: 'text', text: 'Now fade it in' }] },
    expect.objectContaining({ role: 'assistant' }),
  ]);
  const events = window.webContents.send.mock.calls.filter(([channel]) => channel === EVENTS.agent).map(([, event]) => event as AgentEvent);
  const compacted = events.slice(events.findLastIndex((e) => e.type === 'end' && e !== events.at(-1)) + 1);
  expect(compacted.map((e) => e.type)).toEqual(['marker', 'end']);
  expect(compacted.at(-1)).toMatchObject({ usage: { input: 40, cacheRead: 2000, calls: 1 } });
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
