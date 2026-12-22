import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, Approval, ApprovalAnswer } from '../../../shared/api';
import { NO_TOKENS } from '@motionhub/harness';
import { projectPath } from '../tools';
import { AcpAdapter, AcpAgent, type AcpReading, agentCommand, agentFiles, choosingOf, listAcpModels, permissionFor, relayedTool, shownPath, showWaiting, studioTool, translateAcp } from '../acp';
import type { Place } from '../codex';
import { Interviews } from '../interviews';
import { atLeast, launchesOf, trustedFolder, versionOf } from '../external';
import { agentPlugin } from '../../plugins/registry';
import { readManifest } from '../../plugins/manifest';

vi.mock('electron', () => ({}));

const kimi = () => agentPlugin('kimi')!;
const antigravity = () => agentPlugin('antigravity')!;
const options = [
  { optionId: 'yes', kind: 'allow_once' },
  { optionId: 'always', kind: 'allow_always' },
  { optionId: 'no', kind: 'reject_once' },
];
const at = (dir: string) => (path: string): Place => {
  const inside = relative(dir, resolve(dir, path));
  return !inside || inside.startsWith('..') ? 'outside' : inside.startsWith('motions') ? 'protected' : 'project';
};

describe('what an ACP agent is answered when it asks leave', () => {
  const place = at('/p');
  it('allows the Studio’s tools, by their title as Kimi Code names them or their name as Antigravity does', () => {
    expect(studioTool({ title: 'check' })).toBe('check');
    expect(studioTool({ title: 'Run mcp_open_motion_studio_still', name: 'mcp_open_motion_studio_still' })).toBe('still');
    expect(studioTool({ title: 'Shell' })).toBeUndefined();
    // An agent's own read_file is not the Studio's, which is known only by its server's name.
    expect(studioTool({ title: 'read_file' })).toBeUndefined();
    expect(studioTool({ title: 'mcp_open_motion_studio_read_file' })).toBe('read_file');
    // Kimi Code asks leave with the call's input after its name.
    expect(studioTool({ title: 'still: {"time":8}' })).toBe('still');
    expect(studioTool({ title: 'Shell: still' })).toBeUndefined();
    expect(permissionFor({ options, toolCall: { title: 'check', kind: 'other' } }, kimi(), place)).toEqual({ answer: { outcome: { outcome: 'selected', optionId: 'yes' } } });
  });

  it('allows a relayed server’s tool, which the Studio asks about as it runs, but never a command or an edit by that name', () => {
    const relayed = [{ server: 'exa', tool: 'web_search' }];
    const yes = { answer: { outcome: { outcome: 'selected', optionId: 'yes' } } };
    expect(relayedTool({ title: 'web_search: {"q":"cats"}' }, relayed)).toEqual(relayed[0]);
    expect(relayedTool({ title: 'Run mcp__exa__web_search', name: 'mcp__exa__web_search' }, relayed)).toEqual(relayed[0]);
    expect(relayedTool({ title: 'exa_web_search' }, relayed)).toEqual(relayed[0]);
    expect(relayedTool({ title: 'fetch' }, relayed)).toBeUndefined();
    expect(relayedTool({ title: 'web_search', kind: 'execute' }, relayed)).toBeUndefined();
    // Kimi Code says a relayed tool reads; the panel names it by its server and tool, not as a file read.
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), relayed, plans: 0 };
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'web_search: {"q":"cats"}', kind: 'read' }, reading)).toContainEqual(
      expect.objectContaining({ type: 'tool', name: 'exa__web_search', summary: 'exa: web_search' }),
    );
    expect(permissionFor({ options, toolCall: { title: 'web_search', kind: 'other' } }, kimi(), place, relayed)).toEqual(yes);
    expect(permissionFor({ options, toolCall: { title: 'web_search', kind: 'other' } }, kimi(), place)).not.toEqual(yes);
  });

  it('names Antigravity’s `MCP Tool <tool>` commands as the Studio’s tools in the panel, but never allows one unasked by its title', () => {
    const call = { title: 'MCP Tool ask_person', kind: 'execute' };
    expect(studioTool(call, true)).toBe('ask_person');
    expect(studioTool(call)).toBeUndefined();
    // A command's title is the agent's to write: one titled as a Studio tool still asks.
    expect(permissionFor({ options, toolCall: { title: 'MCP Tool check', kind: 'execute' } }, kimi(), place)).not.toEqual({ answer: { outcome: { outcome: 'selected', optionId: 'yes' } } });
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), plans: 0 };
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 'a', ...call }, reading)).toContainEqual(expect.objectContaining({ type: 'tool', name: 'ask_person', summary: 'Asking you' }));
  });

  it('allows a change inside the project, and refuses one into a protected path or outside, without a card', () => {
    const edit = (path: string) => ({ options, toolCall: { kind: 'edit', content: [{ type: 'diff', path, newText: 'x' }] } });
    expect(permissionFor(edit('/p/film.tsx'), kimi(), place)).toEqual({ answer: { outcome: { outcome: 'selected', optionId: 'yes' } } });
    expect(permissionFor(edit('/p/motions/@a/b/MOTION.md'), kimi(), place)).toEqual({ answer: { outcome: { outcome: 'selected', optionId: 'no' } } });
    expect(permissionFor(edit('/escape.txt'), kimi(), place)).toEqual({ answer: { outcome: { outcome: 'selected', optionId: 'no' } } });
    // Antigravity names the file in its input and its locations, not in a diff.
    const named = { options, toolCall: { kind: 'edit', rawInput: { Path: '/elsewhere/x' }, locations: [{ path: '/p/a.txt' }] } };
    expect(permissionFor(named, antigravity(), place)).toEqual({ answer: { outcome: { outcome: 'selected', optionId: 'no' } } });
  });

  it('puts a command to the person, offering every command for the session, which the Studio keeps (ADR 0062)', () => {
    for (const toolCall of [{ title: 'Shell: git clone https://github.com/acme/site' }, { kind: 'execute', rawInput: { command: ['gh', 'repo', 'clone', 'acme/site'] } }]) {
      expect(permissionFor({ options, toolCall }, kimi(), place)).toEqual({ answer: { outcome: { outcome: 'selected', optionId: 'no' } } });
    }
    const shell = { options, toolCall: { title: 'echo hi', kind: 'execute', rawInput: { command: 'echo hi' } } };
    for (const plugin of [kimi(), antigravity()]) {
      const asked = permissionFor(shell, plugin, place);
      if (!('ask' in asked)) throw new Error('not asked');
      expect(asked.ask).toEqual({ title: `${plugin.name} asks to run a command`, detail: 'echo hi', scope: 'commands', labels: { session: 'Allow all commands for this session' } });
      // The agent is answered once, never always: an answer of its own could outlive the session.
      expect(asked.answer('session')).toEqual({ outcome: { outcome: 'selected', optionId: 'yes' } });
      expect(asked.answer('deny')).toEqual({ outcome: { outcome: 'selected', optionId: 'no' } });
      expect(asked.answer('cancelled')).toEqual({ outcome: { outcome: 'cancelled' } });
    }
    const fetch = permissionFor({ options, toolCall: { title: 'Fetch: x.com', kind: 'fetch' } }, kimi(), place);
    expect('ask' in fetch && fetch.ask).toMatchObject({ scope: 'tool:fetch', labels: { session: 'Allow this tool for this session' } });
    // Kimi Code leaves out a call's kind: its title says it is a command.
    const kimiShell = permissionFor({ options, toolCall: { title: 'Shell: echo hi > shell.txt' } }, kimi(), place);
    expect('ask' in kimiShell && kimiShell.ask.title).toBe('Kimi Code asks to run a command');
  });
});

describe('an ACP session’s models', () => {
  it('reads config options, their groups flattened and the thought level as efforts', () => {
    const choosing = choosingOf({
      configOptions: [
        { id: 'model', category: 'model', currentValue: 'g', options: [{ group: 'x', options: [{ value: 'g', name: 'Gemini' }] }, { value: 'h', name: 'H' }] },
        { id: 'thought_level', category: 'thought_level', currentValue: 'high', options: [{ value: 'low' }, { value: 'high' }] },
      ],
    });
    expect(choosing.models).toEqual([
      { id: 'g', name: 'Gemini', efforts: ['low', 'high'] },
      { id: 'h', name: 'H', efforts: ['low', 'high'] },
    ]);
    expect(choosing).toMatchObject({ model: { configId: 'model' }, effort: { configId: 'thought_level' }, current: { model: 'g', effort: 'high' } });
  });

  it('reads the models list some agents send instead', () => {
    expect(choosingOf({ models: { availableModels: [{ modelId: 'k', name: 'K' }], currentModelId: 'k' } })).toEqual({
      models: [{ id: 'k', name: 'K', efforts: [] }],
      model: { setModel: true },
      current: { model: 'k' },
    });
  });
});

describe('an ACP agent’s updates as the panel’s events', () => {
  it('reads words, thoughts, a Studio tool and its result', () => {
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), plans: 0 };
    expect(translateAcp({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hm' } }, reading)).toEqual([{ type: 'thinking', text: 'hm' }]);
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'check', kind: 'other', rawInput: {} }, reading)).toEqual([
      { type: 'tool', id: 't', name: 'check', summary: expect.any(String), at: undefined },
    ]);
    expect(
      translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'ok' } }] }, reading),
    ).toEqual([{ type: 'tool-result', id: 't', ok: true, text: 'ok' }]);
    expect(translateAcp({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } }, reading)).toEqual([{ type: 'text', text: 'Hi' }]);
    expect(reading.heard).toBe(true);
  });

  it("shows the picture a tool answered with, for the panel to keep (ADR 0066)", () => {
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), plans: 0 };
    translateAcp({ sessionUpdate: 'tool_call', toolCallId: 's', title: 'still', kind: 'other', rawInput: { time: 1 } }, reading);
    const content = [
      { type: 'content', content: { type: 'image', mimeType: 'image/jpeg', data: 'AAAA' } },
      { type: 'content', content: { type: 'text', text: 'The frame at 1.00 s.' } },
    ];
    expect(translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 's', status: 'completed', content }, reading)).toEqual([
      { type: 'tool-result', id: 's', ok: true, text: 'The frame at 1.00 s.', image: 'data:image/jpeg;base64,AAAA' },
    ]);
  });

  it('shows a call begun under a bare name once its title names its file, and says a read outside the project', () => {
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), place: at('/p'), plans: 0 };
    // Kimi Code: `ReadFile`, then its title grows as its input streams in.
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 'r', title: 'ReadFile', status: 'in_progress' }, reading)).toEqual([]);
    expect(translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 'r', title: 'ReadFile: fil', status: 'in_progress' }, reading)).toEqual([]);
    expect(translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 'r', title: 'ReadFile: film.tsx', status: 'in_progress' }, reading)).toEqual([]);
    expect(translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 'r', status: 'completed', content: [] }, reading)).toEqual([
      { type: 'tool', id: 'r', name: 'read_file', summary: 'Reading film.tsx', at: undefined },
      { type: 'tool-result', id: 'r', ok: true, text: '' },
    ]);
    // A call that asks leave is shown first, named by its request.
    translateAcp({ sessionUpdate: 'tool_call', toolCallId: 's', title: 'Shell', status: 'in_progress' }, reading);
    expect(showWaiting('s', reading, { title: 'Shell: echo hi' })).toContainEqual({ type: 'tool', id: 's', name: 'run_command', summary: 'Running Shell: echo hi', at: undefined });
    expect(showWaiting('s', reading)).toEqual([]);
    // Kimi Code's Studio tool: its input only in the title its request gives.
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 'v', title: 'still', status: 'in_progress' }, reading)).toEqual([]);
    expect(showWaiting('v', reading, { title: 'still: {"time":8}' })).toContainEqual({ type: 'tool', id: 'v', name: 'still', summary: 'Looking at 8.0 s', at: 8 });
    // Antigravity reads a still its own tool kept, outside the project.
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 'o', title: 'View', kind: 'read', locations: [{ path: '/home/.gemini/still.jpg' }] }, reading)).toContainEqual({
      type: 'tool',
      id: 'o',
      name: 'read_file',
      summary: 'Reading outside the project: /home/.gemini/still.jpg',
      at: undefined,
    });
  });

  it('knows the agent’s own commands, which are never sent', () => {
    expect(agentCommand(' /yolo now', new Set(['yolo']))).toBe('yolo');
    expect(agentCommand('/home/me is my folder', new Set(['yolo']))).toBeUndefined();
  });
});

describe('an ACP agent driven over its stdio', () => {
  let dir: string;
  let agent: AcpAgent;
  const written: string[] = [];
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oms-acp-'));
    await writeFile(join(dir, 'hello.txt'), 'hello');
    const place = at(dir);
    agent = await AcpAgent.start(kimi(), { command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-acp.mjs')] }, dir, '0.0.0', {
      read: async (path) => readFile(path, 'utf8'),
      write: async (path, content) => {
        if (place(path) !== 'project') throw new Error('Outside the project.');
        written.push(path);
        await writeFile(path, content);
      },
    });
  });
  afterAll(async () => {
    agent.close();
    await agent.rpc.ended;
    await rm(dir, { recursive: true, force: true });
  });
  const turn = async (text: string, answer: 'once' | 'session' | 'deny' = 'once', signal = new AbortController().signal) => {
    const events: AgentEvent[] = [];
    const asked: Omit<Approval, 'id'>[] = [];
    const result = await agent.turn([{ type: 'text', text }], (e) => events.push(e), signal, async (a) => (asked.push(a), answer), at(dir));
    const words = events.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('');
    return { result, events, asked, words };
  };

  it('opens a session with the skill before the first message, where the agent takes no system prompt', async () => {
    expect(await agent.open(dir, 'SKILL TEXT', 'http://127.0.0.1:1/mcp')).toBe('S1');
    expect(agent.choosing.models.map((m) => m.id)).toEqual(['m-1', 'm-1,thinking']);
    const first = await turn('hello');
    expect(first.words).toBe('heard 2 block(s): hello | first: Follow these instructions for the whole ');
    expect((await turn('again')).words).toBe('heard 1 block(s): again');
  });

  it('keeps the failed model and retry delay across a model change', async () => {
    await agent.choose({ model: 'm-1', effort: '' });
    const start = Date.now();
    const { result } = await turn('throttle');
    expect(result.notice).toMatchObject({text:'Rate limited',error:true,limit:{agent:'kimi',model:'m-1',modelName:'Model One'}});
    expect(result.notice?.limit?.retryAt).toBeGreaterThanOrEqual(start + 45000);
    await agent.choose({ model:'m-1,thinking', effort:'' });
    expect(result.notice?.limit?.model).toBe('m-1');
    await agent.choose({ model:'m-1', effort:'' });
  });

  it('does its file work through the Studio, inside the project', async () => {
    const { result, words } = await turn('read');
    expect(result.ok).toBe(true);
    expect(words).toBe('Done.');
    expect(await readFile(join(dir, 'out.txt'), 'utf8')).toBe('HELLO');
    const outside = await turn('outside');
    expect(outside.words).toBe('leave no; write refused');
    expect(written).toEqual([join(dir, 'out.txt')]);
  });

  it('asks the person before a command, and says a silent turn failed', async () => {
    const allowed = await turn('shell', 'once');
    expect(allowed.asked).toEqual([{ title: 'Kimi Code asks to run a command', detail: 'echo hi', scope: 'commands', labels: { session: 'Allow all commands for this session' } }]);
    expect(allowed.words).toBe('shell yes');
    expect((await turn('shell', 'deny')).words).toBe('shell no');
    const silent = await turn('silent');
    expect(silent.result).toMatchObject({ ok: false, notice: { error: true, need: 'sign-in' } });
    expect(silent.result.notice!.text).toContain('`kimi login`');
  });

  it('keeps the session while the person’s MCP servers stay the same, and reopens it, resumed, when one is turned on', async () => {
    const studio = 'http://127.0.0.1:1/mcp';
    expect(await agent.open(dir, 'SKILL TEXT', studio, 'S1')).toBe('S1');
    expect((await turn('servers')).words).toBe('open 1, session/new S1: open_motion_studio');
    expect(await agent.open(dir, 'SKILL TEXT', studio, 'S1', ['blender'])).toBe('S1');
    expect((await turn('servers')).words).toBe('open 2, session/resume S1: open_motion_studio, blender');
    expect(await agent.open(dir, 'SKILL TEXT', studio, 'S1', ['blender'])).toBe('S1');
    expect(await agent.open(dir, 'SKILL TEXT', studio, 'S1')).toBe('S1');
    expect((await turn('servers')).words).toBe('open 3, session/resume S1: open_motion_studio');
  });

  it('offers Compress only where the agent lists a compact command, and sends it as the agent’s own /compact', async () => {
    const adapter = new AcpAdapter(kimi(), { command: process.execPath, prefix: [] }, dir, '0.0.0', { read: async () => '', write: async () => {} }, at(dir), () => {});
    // Before its session is open, no command is known.
    expect(adapter.caps).toEqual({ steer: false, compact: false });
    Object.assign(adapter, { agent, opened: { agent, relayed: [] } });
    expect(adapter.caps.compact).toBe(true);
    const events: AgentEvent[] = [];
    const outcome = await adapter.compact((e) => events.push(e), new AbortController().signal);
    expect(outcome).toMatchObject({ ok: true, notice: undefined });
    // The agent had /compact as it was sent; ACP reports no compaction, so the divider is the Studio's.
    expect(events.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('')).toBe('heard 1 block(s): /compact');
    expect(events.at(-1)).toEqual({ type: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' });
    // Typed by the person, it is still one of the agent's own commands, never sent.
    expect((await turn('/compact')).result.notice?.text).toContain('/compact');
    agent.commands.delete('compact');
    expect(adapter.caps.compact).toBe(false);
  });

  it('never sends the agent’s own commands, chooses its model, and stops when asked', async () => {
    const yolo = await turn('/yolo');
    expect(yolo.result.notice?.text).toContain('/yolo');
    await agent.choose({ model: 'm-1,thinking', effort: '' });
    expect(agent.choosing.current.model).toBe('m-1,thinking');
    const stop = new AbortController();
    const hanging = turn('hang', 'once', stop.signal);
    setTimeout(() => stop.abort(), 50);
    expect((await hanging).result).toMatchObject({ ok: false, notice: { text: 'Stopped.', error: false } });
  });
});

/** A transcript's lines, its comments left out (fixtures/acp/, played by fake-acp.mjs's `replay`). */
const transcript = (name: string): { agent?: object; studio?: object; wait?: number }[] =>
  readFileSync(join(__dirname, 'fixtures', 'acp', `${name}.jsonl`), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.trimStart().startsWith('//'))
    .map((l) => JSON.parse(l));

/** A transcript's value with its placeholders filled, as fake-acp.mjs fills them. */
const fill = (value: unknown, given: { session: string; cwd: string }): unknown =>
  typeof value === 'string'
    ? value.replaceAll('$session', given.session).replaceAll('$cwd', given.cwd)
    : Array.isArray(value)
      ? value.map((v) => fill(v, given))
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, given)]))
        : value;

describe('an ACP agent through recorded transcripts', () => {
  let dir: string;
  let log: string;
  let agent: AcpAgent;
  const written: string[] = [];
  /** Where a path is, as workspace.ts's placeIn says: the project's writable files, its protected ones, or outside. */
  const place = (path: string) => {
    const inside = relative(dir, resolve(dir, path));
    if (!inside || inside.startsWith('..')) return 'outside' as const;
    try {
      projectPath(dir, inside, true);
      return 'project' as const;
    } catch {
      return 'protected' as const;
    }
  };

  const start = async (plugin = kimi()) => {
    // The Studio's own file service, its writes noted.
    const files = agentFiles(dir, place);
    agent = await AcpAgent.start(plugin, { command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-acp.mjs')] }, dir, '0.0.0', {
      read: files.read,
      write: async (path, content) => {
        await files.write(path, content);
        written.push(path);
      },
    });
    await agent.open(dir, 'SKILL TEXT', 'http://127.0.0.1:1/mcp');
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oms-acp-replay-'));
    await writeFile(join(dir, 'film.tsx'), 'export default () => null;\n');
    await mkdir(join(dir, 'motions', '@acme', 'title'), { recursive: true });
    log = join(dir, '..', `${relative(tmpdir(), dir)}.log`);
    await writeFile(log, '');
    process.env.FAKE_ACP_LOG = log;
    written.length = 0;
  });
  afterEach(async () => {
    delete process.env.FAKE_ACP_LOG;
    agent?.close();
    await agent?.rpc.ended;
    await rm(dir, { recursive: true, force: true });
    await rm(log, { force: true });
  });

  /** Plays a transcript as one turn, answering every card with `answer`; `stopAt` aborts once that event is shown. */
  const replay = async (name: string, answer: ApprovalAnswer = 'once', stopAt?: (event: AgentEvent) => boolean) => {
    const events: AgentEvent[] = [];
    const asked: Omit<Approval, 'id'>[] = [];
    const stop = new AbortController();
    const result = await agent.turn(
      [{ type: 'text', text: `replay ${name}` }],
      (event) => {
        events.push(event);
        if (stopAt?.(event)) stop.abort();
      },
      stop.signal,
      async (approval) => (asked.push(approval), answer),
      place,
    );
    // What the Studio sent from this turn's prompt on, against what the transcript says it sends.
    const lines = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { method?: string });
    const sent = lines.slice(lines.findLastIndex((m) => m.method === 'session/prompt'));
    const expected = transcript(name).flatMap((l) => (l.studio ? [fill(l.studio, { session: agent.session!, cwd: dir })] : []));
    return { result, events, asked, sent, expected };
  };

  it('plays a plain turn: words around a read through the Studio, and the turn’s end', async () => {
    await start();
    const { result, events, asked, sent, expected } = await replay('plain-turn');
    expect(events).toEqual([
      { type: 'thinking', text: 'The title should fade in.' },
      { type: 'text', text: "I'll read " },
      { type: 'text', text: 'the film first.' },
      { type: 'tool', id: 'call_1', name: 'read_file', summary: 'Reading film.tsx', at: undefined },
      { type: 'tool-result', id: 'call_1', ok: true, text: 'export default () => null;' },
      { type: 'text', text: '\n\nIt draws nothing yet.' },
    ]);
    // The usage the agent reports (usage_update, the prompt answer's usage) is not read today: the turn spends nothing.
    expect(result).toEqual({ ok: true, notice: undefined, spent: { tokens: NO_TOKENS, calls: 0, model: 'm-1' } });
    expect(asked).toEqual([]);
    expect(sent).toMatchObject(expected);
    expect(sent[0]).toMatchObject({ params: { prompt: [{ type: 'text', text: expect.stringContaining('SKILL TEXT') }, { type: 'text', text: 'replay plain-turn' }] } });
  });

  it('plays a plan, whole each time, and shows no context: ACP’s usage is unstable and not read', async () => {
    await start();
    const { result, events, sent, expected } = await replay('plan');
    expect(events).toEqual([
      {
        type: 'plan',
        plan: {
          steps: [
            { text: 'Read the film', status: 'active' },
            { text: 'Fade the title in', status: 'pending' },
          ],
          revision: 1,
        },
      },
      { type: 'text', text: 'The title fades in now.' },
      {
        type: 'plan',
        plan: {
          steps: [
            { text: 'Read the film', status: 'done' },
            { text: 'Fade the title in', status: 'done' },
          ],
          revision: 2,
        },
      },
    ]);
    expect(result).toMatchObject({ ok: true, notice: undefined });
    expect(sent).toMatchObject(expected);
  });

  it('plays a question put through the Studio’s MCP server, with words after it, and ends the turn well', async () => {
    await start();
    const { result, events, asked, sent, expected } = await replay('question');
    expect(events).toEqual([
      { type: 'text', text: 'There are two ways to end it.' },
      { type: 'tool', id: 'call_2', name: 'ask_person', summary: expect.any(String), at: undefined, ask: { question: 'Which ending?', options: ['Fade out', 'Hard cut'] } },
      {
        type: 'tool-result',
        id: 'call_2',
        ok: true,
        text: 'The question is shown to the person. Their answer comes as their next message; end your turn now.',
      },
      { type: 'text', text: "\n\nI'll wait for your answer." },
    ]);
    expect(result).toMatchObject({ ok: true, notice: undefined });
    // The Studio's own tool is allowed without a card.
    expect(asked).toEqual([]);
    expect(sent).toMatchObject(expected);
  });

  const command = { title: 'Kimi Code asks to run a command', detail: 'Shell: ls motions', scope: 'commands', labels: { session: 'Allow all commands for this session' } };
  const commandEvents = [
    { type: 'tool', id: 'call_3', name: 'run_command', summary: 'Running Shell: ls motions', at: undefined },
    { type: 'tool-result', id: 'call_3', ok: true, text: '@acme' },
    { type: 'text', text: 'One scope: @acme.' },
  ];

  it('plays a command allowed once: a card, and the agent’s allow_once option', async () => {
    await start();
    const { result, events, asked, sent, expected } = await replay('approval-once', 'once');
    expect(asked).toEqual([command]);
    expect(events).toEqual(commandEvents);
    expect(result).toMatchObject({ ok: true, notice: undefined });
    expect(sent).toMatchObject(expected);
    expect(sent[1]).toMatchObject({ result: { outcome: { outcome: 'selected', optionId: 'approve' } } });
  });

  it('answers “for this session” to the agent as once: the Studio keeps it for the session itself', async () => {
    await start(antigravity());
    const { asked, sent, expected } = await replay('approval-once', 'session');
    expect(asked).toEqual([{ ...command, title: 'Antigravity CLI asks to run a command' }]);
    expect(sent).toMatchObject(expected);
  });

  it('plays a command denied, and refuses a protected write asked and one sent straight to the file service', async () => {
    await start();
    const { result, events, asked, sent, expected } = await replay('approval-denied', 'deny');
    // One card: the protected write asked leave too, and was refused without one.
    expect(asked).toEqual([command]);
    expect(events).toEqual([
      { type: 'tool', id: 'call_4', name: 'run_command', summary: 'Running Shell: ls motions', at: undefined },
      { type: 'tool-result', id: 'call_4', ok: false, text: 'Rejected by the user.' },
      { type: 'tool', id: 'call_5', name: 'edit_file', summary: 'Editing motions/@acme/title/MOTION.md', at: undefined },
      { type: 'tool-result', id: 'call_5', ok: false, text: '' },
      { type: 'tool', id: 'call_6', name: 'edit_file', summary: 'Editing motions/@acme/title/index.tsx', at: undefined },
      { type: 'tool-result', id: 'call_6', ok: false, text: 'The write was refused.' },
      { type: 'text', text: 'I may not change that motion.' },
    ]);
    expect(result).toMatchObject({ ok: true, notice: undefined });
    expect(sent).toMatchObject(expected);
    expect(sent.slice(1)).toMatchObject([
      { result: { outcome: { outcome: 'selected', optionId: 'reject' } } },
      { result: { outcome: { outcome: 'selected', optionId: 'reject' } } },
      { error: { code: -32602, message: 'motions/@acme/title/index.tsx is kept by the Studio (.oms/ but .oms/scratch/, .git/, node_modules/ or a motion from motionhub) or reached through a symbolic link, and may not be changed.' } },
    ]);
    // Neither the agent nor the person is told where the project is on disk.
    expect(JSON.stringify([events, sent])).not.toContain(JSON.stringify(dir).slice(1, -1));
    expect(written).toEqual([]);
    await expect(readFile(join(dir, 'motions', '@acme', 'title', 'index.tsx'), 'utf8')).rejects.toThrow();
  });

  it('plays a stop while a tool runs: session/cancel, a quiet “Stopped.”, and nothing shown after the end', async () => {
    await start();
    const { result, events, sent, expected } = await replay('stop-mid-tool', 'once', (e) => e.type === 'tool' && e.id === 'call_7');
    expect(result).toEqual({ ok: false, notice: { text: 'Stopped.', error: false }, spent: { tokens: NO_TOKENS, calls: 0, model: 'm-1' } });
    const shown = events.length;
    // The agent writes once more after its answer; the Studio no longer listens.
    await new Promise((done) => setTimeout(done, 200));
    expect(events.length).toBe(shown);
    expect(events).toEqual([
      { type: 'text', text: 'Looking for scenes.' },
      { type: 'tool', id: 'call_7', name: 'list_files', summary: 'Searching for Glob: **/*.tsx', at: undefined },
      { type: 'tool-result', id: 'call_7', ok: false, text: '' },
    ]);
    // One session/cancel and nothing else; the agent answered in time, so it is not ended.
    expect(sent).toMatchObject(expected);
    expect(sent).toHaveLength(2);
    let ended = false;
    void agent.rpc.ended.then(() => (ended = true));
    await new Promise((done) => setTimeout(done, 50));
    expect(ended).toBe(false);
  });
});

describe('an agent plugin', () => {
  it('names where its agent is, never along PATH or back up a folder', () => {
    const agent = { manifest: 0, kind: 'agent', id: 'x', version: '1.0.0', name: 'X', note: 'n', order: 1, protocol: 'acp', args: ['acp'], minVersion: '1.0.0', install: 'https://x.example', signIn: 'x login', translations: { zh: { n: 'n' } } };
    expect(readManifest({ ...agent, places: { win32: ['%LOCALAPPDATA%/x/x.exe'], darwin: ['~/.local/bin/x'], linux: [{ node: '/usr/bin/node', script: '/usr/lib/x.js' }] } }, 'agent/x')).toMatchObject({ protocol: 'acp' });
    expect(() => readManifest({ ...agent, places: { win32: ['x.exe'], darwin: [], linux: [] } }, 'agent/x')).toThrow('must start at');
    expect(() => readManifest({ ...agent, places: { win32: ['~/../x.exe'], darwin: [], linux: [] } }, 'agent/x')).toThrow('must start at');
    expect(() => readManifest({ ...agent, args: ['--x; rm'], places: { win32: [], darwin: [], linux: [] } }, 'agent/x')).toThrow('args');
  });

  it('says which folder its own settings trust to be written without asking', async () => {
    const home = await mkdtemp(join(tmpdir(), 'oms-trust-'));
    try {
      const project = join(home, 'films', 'one');
      await writeFile(join(home, 'folders.json'), JSON.stringify({ [join(home, 'films', 'x')]: 'TRUST_PARENT', [join(home, 'other')]: 'TRUST_FOLDER' }));
      await writeFile(join(home, 'settings.json'), JSON.stringify({ trustedWorkspaces: [join(home, 'elsewhere')] }));
      const plugin = { ...antigravity(), trust: ['~/folders.json', '~/settings.json'] };
      expect(await trustedFolder(plugin, project, home, {})).toBe(join(home, 'films'));
      expect(await trustedFolder({ ...plugin, trust: ['~/settings.json', '~/missing.json'] }, project, home, {})).toBeNull();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
});

/**
 * A session the agent no longer has (fake-acp.mjs's GONE), or one it goes on with, through the adapter as workspace.ts
 * opens it with the panel's earlier turns.
 */
describe('an ACP agent’s lost session', () => {
  const HANDOFF = '<handoff>\nWhat the Studio keeps.\n</handoff>';
  let dir: string;
  let log: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oms-acp-lost-'));
    log = join(dir, '..', `${relative(tmpdir(), dir)}.log`);
    await writeFile(log, '');
    process.env.FAKE_ACP_LOG = log;
  });
  afterEach(async () => {
    delete process.env.FAKE_ACP_LOG;
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    await rm(log, { force: true, maxRetries: 10, retryDelay: 100 });
  });

  async function turnOn(thread: string) {
    const files = { read: async () => '', write: async () => undefined };
    const adapter = new AcpAdapter(kimi(), { command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-acp.mjs')] }, dir, '0.0.0', files, at(dir), () => undefined);
    const events: AgentEvent[] = [];
    const handoff = vi.fn(async () => HANDOFF);
    try {
      const opened = await adapter.open({
        thread,
        skill: async () => 'SKILL TEXT',
        studioUrl: 'http://127.0.0.1:1/mcp',
        relayed: [],
        settings: { model: '', effort: '' },
        emit: (event) => events.push(event),
        handoff,
      });
      const outcome = await adapter.turn([{ type: 'text', text: 'hello' }], (event) => events.push(event), new AbortController().signal, async () => 'deny');
      const sent = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { method?: string; params?: { prompt?: { text?: string }[] } });
      const prompt = sent.find((m) => m.method === 'session/prompt')!.params!.prompt!.map((block) => block.text);
      return { opened, outcome, events, handoff, prompt };
    } finally {
      // The stand-in's process runs in `dir`: Windows removes the folder only once it has exited.
      const live = (adapter as unknown as { agent?: AcpAgent }).agent;
      adapter.close();
      await live?.rpc.ended;
    }
  }

  it('opens a new session when the earlier one cannot be loaded, with the handoff before the message and a recovered marker', async () => {
    const { opened, outcome, events, handoff, prompt } = await turnOn('GONE');
    expect(opened).toBe('S1');
    expect(outcome.ok).toBe(true);
    expect(events[0]).toEqual({ type: 'marker', marker: 'recovered', text: 'Kimi Code started a new session; it was given the film, the latest request and the plan.' });
    // No word of the old "does not remember" line: the marker says what was handed over.
    expect(events.some((e) => e.type === 'text' && e.text.includes('could not go on'))).toBe(false);
    expect(handoff).toHaveBeenCalledTimes(1);
    // The skill (this agent takes no system prompt), then the handoff, then the person's words, in the prompt's one text.
    expect(prompt).toEqual([expect.stringMatching(/^Follow these instructions for the whole of this session\.\n\nSKILL TEXT/), `${HANDOFF}\n\nhello`]);
  });

  it('gives a session it goes on with no handoff and no marker', async () => {
    const { opened, events, handoff, prompt } = await turnOn('S7');
    expect(opened).toBe('S7');
    expect(events.some((e) => e.type === 'marker')).toBe(false);
    expect(handoff).not.toHaveBeenCalled();
    expect(prompt).toEqual(['hello']);
  });
});

describe('the file service an ACP agent writes and reads through', () => {
  let dir: string;
  let elsewhere: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'oms-acp-files-'));
    elsewhere = await mkdtemp(join(tmpdir(), 'oms-acp-elsewhere-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(elsewhere, { recursive: true, force: true });
  });
  const files = () => agentFiles(dir, at(dir));
  /** What the agent is answered, as the error the Studio sends it. */
  const refusal = (doing: Promise<unknown>) => doing.then(
    () => undefined,
    (error: { code?: number; message: string }) => ({ code: error.code, message: error.message }),
  );

  it('names a path in the project relative to it, `..` and all, and never where the project is', async () => {
    const given = join(dir, 'parts', '..', 'motions', '@acme', 'title', 'index.tsx');
    expect(await refusal(files().write(given, 'x'))).toEqual({
      code: -32602,
      message: 'motions/@acme/title/index.tsx is kept by the Studio (.oms/ but .oms/scratch/, .git/, node_modules/ or a motion from motionhub) or reached through a symbolic link, and may not be changed.',
    });
    expect(await refusal(files().read(join(dir, 'parts', 'missing.tsx')))).toEqual({ code: -32002, message: 'parts/missing.tsx does not exist.' });
  });

  it('names a path outside the project as the agent gave it, never resolved to a fuller one', async () => {
    const given = join(dir, '..', 'escape.txt');
    expect(await refusal(files().write(given, 'x'))).toEqual({ code: -32602, message: `The Studio writes only files in the project, not ${given}.` });
    expect(await refusal(files().read('../escape.txt'))).toEqual({ code: -32602, message: 'The Studio reads only files in the project, not ../escape.txt.' });
    // The project folder itself is not a file in it.
    expect(shownPath(dir, dir)).toBe(dir);
  });

  it.runIf(process.platform === 'win32')('names another drive or a UNC path as given (not run on this platform where it is not Windows)', () => {
    expect(shownPath('C:\\work\\film', 'D:\\film\\x.tsx')).toBe('D:\\film\\x.tsx');
    expect(shownPath('C:\\work\\film', '\\\\server\\share\\x.tsx')).toBe('\\\\server\\share\\x.tsx');
    expect(shownPath('C:\\work\\film', 'C:\\work\\film\\parts\\x.tsx')).toBe('parts/x.tsx');
  });

  it('writes nothing through a symbolic link, which would land outside the project', async () => {
    await symlink(elsewhere, join(dir, 'parts'), 'junction');
    expect(await refusal(files().write(join(dir, 'parts', 'x.tsx'), 'x'))).toEqual({ code: -32602, message: 'parts/x.tsx passes through a symbolic link.' });
    await expect(readFile(join(elsewhere, 'x.tsx'), 'utf8')).rejects.toThrow();
    await files().write(join(dir, 'film.tsx'), 'ok');
    expect(await files().read(join(dir, 'film.tsx'))).toBe('ok');
  });
});

describe('the models an ACP agent offers, before any project has talked to it', () => {
  it('opens a session for them alone, with no server, prompt or model chosen, and ends the agent', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'oms-acp-models-'));
    const log = join(dir, 'sent.log');
    await writeFile(log, '');
    process.env.FAKE_ACP_LOG = log;
    try {
      const models = await listAcpModels(kimi(), { command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-acp.mjs')] }, dir, '0.0.0');
      expect(models.map((m) => m.id)).toEqual(['m-1', 'm-1,thinking']);
      const sent = readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { method?: string; params?: { mcpServers?: unknown } });
      // Kimi CLI keeps a model chosen in a session as its own default, so none is chosen here.
      expect(sent.flatMap((m) => (m.method ? [m.method] : []))).toEqual(['initialize', 'session/new']);
      expect(sent[1]!.params!.mcpServers).toEqual([]);
    } finally {
      delete process.env.FAKE_ACP_LOG;
      // The agent is closed, not yet gone: Windows keeps its folder locked until it exits.
      await rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
  });
});

it('answers Grok RPC id zero and releases a pending interview on disconnect', async () => {
  const plugin = agentPlugin('grok')!;
  const interviews = new Interviews();
  const dir = await mkdtemp(join(tmpdir(), 'oms-interview-'));
  const agent = await AcpAgent.start(plugin, { command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-acp.mjs')] },
    dir, '1', { read: async () => '', write: async () => {} });
  try {
    await agent.open(dir, '', 'http://127.0.0.1:1/mcp');
    const events: AgentEvent[] = [];
    const turn = (text: string) => agent.turn([{type:'text',text}], event => {
      events.push(event);
      if (event.type === 'tool' && event.interview && text === 'interview') interviews.answer(event.id, [['Teal']]);
    }, new AbortController().signal, async () => 'deny', at(dir), [], undefined, interviews);
    expect((await turn('interview')).ok).toBe(true);
    expect(events).toContainEqual(expect.objectContaining({ type: 'text', text: expect.stringContaining('"Color?":"Teal"') }));
    expect((await turn('disconnect')).ok).toBe(false);
    expect(interviews.waiting).toBe(false);
    expect(events.filter(e => e.type === 'tool-result')).toHaveLength(2);
  } finally {
    agent.close();
    await agent.rpc.ended;
    await rm(dir, {recursive:true,force:true});
  }
});

it('pairs the Harness desktop runtime with its own packaged CLI, never an executable from PATH', () => {
  const plugin = agentPlugin('dsh')!;
  const cli = 'app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js';
  const home = join(tmpdir(), 'A User');
  const win = join(home, 'Programs', 'DeepSeek Harness');
  expect(launchesOf(plugin, 'win32', home, { localappdata: home })).toEqual([
    { command: join(win, 'DeepSeek Harness.exe'), prefix: [join(win, 'resources', cli)] },
  ]);
  expect(launchesOf(plugin, 'win32', home, { PATH: home })).toEqual([]);
  expect(launchesOf(plugin, 'darwin', home, {})).toEqual(['/Applications', join(home, 'Applications')].map(root => {
    const contents = join(root, 'DeepSeek Harness.app', 'Contents');
    return { command: join(contents, 'MacOS', 'DeepSeek Harness'), prefix: [join(contents, 'Resources', cli)] };
  }));
  expect(launchesOf(plugin, 'linux', home, { PATH: home })).toEqual([]);
  expect(atLeast(versionOf('0.3.0-rc.1')!, plugin.minVersion)).toBe(true);
});

it('isolates Harness discovery and project sessions, preserving provider labels and per-model efforts', async () => {
  const plugin = agentPlugin('dsh')!;
  const dir = await mkdtemp(join(tmpdir(), 'oms dsh '));
  const launch = { command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-acp.mjs')] };
  vi.stubEnv('DSH_HOME', dir);
  vi.stubEnv('DSH_PROFILE', 'desktop');
  vi.stubEnv('DSH_PROFILE_DIR', join(dir, 'profiles', 'desktop'));
  try {
    await expect(listAcpModels(plugin, launch, dir, '1')).resolves.toEqual([
      { id: 'a', name: 'a · Shared', efforts: ['high'] },
      { id: 'b', name: 'b · Shared', efforts: [] },
    ]);
    const agent = await AcpAgent.start(plugin, launch, dir, '1', { read: async () => '', write: async () => {} });
    try {
      await agent.open(dir, '', 'http://127.0.0.1:1/mcp');
      await agent.choose({ model: 'b', effort: '' });
      expect(agent.choosing.effort).toBeUndefined();
      await agent.choose({ model: 'a', effort: 'high' });
      expect(agent.choosing.current).toEqual({ model: 'a', effort: 'high' });
    } finally {
      agent.close();
      await agent.rpc.ended;
    }
    await expect(listAcpModels(plugin, { ...launch, prefix: [...launch.prefix, '--unverified'] }, dir, '1')).rejects.toThrow('tool restrictions');
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

it('looks for the unified Grok and agent executables and checks the CLI version, not the public build number', () => {
  const grok = agentPlugin('grok')!;
  for (const platform of ['darwin','linux','win32'] as const) {
    const ext = platform === 'win32' ? '.exe' : '';
    const home = join(tmpdir(), 'A User');
    expect(launchesOf(grok, platform, home, {})).toEqual(['grok','agent'].map(name => ({
      command: join(home, '.grok', 'bin', name + ext), prefix: [],
    })));
  }
  expect(atLeast(versionOf('grok 2.0.21 (87734434fd21, public 1.0.112) [unified]')!, grok.minVersion)).toBe(true);
  expect(atLeast([2,0,20], grok.minVersion)).toBe(false);
});

it('offers grok login for an unauthenticated session without prompting the model', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'oms-signed-out-'));
  const agent = await AcpAgent.start(agentPlugin('grok')!, { command: process.execPath,
    prefix: [join(__dirname, 'fixtures','fake-acp.mjs'), '--signed-out'] }, dir, '1',
    { read: async () => '', write: async () => {} });
  try {
    await expect(agent.open(dir, '', 'http://127.0.0.1:1/mcp')).rejects.toThrow('grok login');
  } finally {
    agent.close();
    await agent.rpc.ended;
    await rm(dir, {recursive:true,force:true});
  }
});

it('keeps generation and unrelated shell commands behind explicit approval', () => {
  for (const call of [{title:'Generate image: boat',kind:'other'}, {title:'Generate video: boat',kind:'other'},
    {title:'open_motion_studio__import_grok_media',kind:'execute'}]) {
    const decision = permissionFor({ options, toolCall:call },agentPlugin('grok')!,at('/p'));
    if (!('ask' in decision)) throw new Error('Unexpected automatic approval.');
    expect(decision.answer('deny')).toEqual({outcome:{outcome:'selected',optionId:'no'}});
  }
});
