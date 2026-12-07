import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, Approval } from '../../../shared/api';
import { AcpAgent, type AcpReading, agentCommand, choosingOf, permissionFor, relayedTool, showWaiting, studioTool, translateAcp } from '../acp';
import type { Place } from '../codex';
import { trustedFolder } from '../harness';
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
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), relayed };
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'web_search: {"q":"cats"}', kind: 'read' }, reading)).toContainEqual(
      expect.objectContaining({ type: 'tool', name: 'exa__web_search', summary: 'exa: web_search' }),
    );
    expect(permissionFor({ options, toolCall: { title: 'web_search', kind: 'other' } }, kimi(), place, relayed)).toEqual(yes);
    expect(permissionFor({ options, toolCall: { title: 'web_search', kind: 'other' } }, kimi(), place)).not.toEqual(yes);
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

  it('puts a command to the person, offering “for this session” only where the agent keeps it for the session alone', () => {
    const shell = { options, toolCall: { title: 'echo hi', kind: 'execute', rawInput: { command: 'echo hi' } } };
    const asked = permissionFor(shell, kimi(), place);
    if (!('ask' in asked)) throw new Error('not asked');
    expect(asked.ask).toEqual({ title: 'Kimi Code asks to run a command', detail: 'echo hi' });
    expect(asked.answer('session')).toEqual({ outcome: { outcome: 'selected', optionId: 'always' } });
    expect(asked.answer('deny')).toEqual({ outcome: { outcome: 'selected', optionId: 'no' } });
    expect(asked.answer('cancelled')).toEqual({ outcome: { outcome: 'cancelled' } });
    const once = permissionFor(shell, antigravity(), place);
    if (!('ask' in once)) throw new Error('not asked');
    expect(once.ask.choices).toEqual(['once', 'deny']);
    // An answer that would outlive the session is never given.
    expect(once.answer('session')).toEqual({ outcome: { outcome: 'selected', optionId: 'yes' } });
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
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map() };
    expect(translateAcp({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hm' } }, reading)).toEqual([{ type: 'phase', phase: 'thinking' }]);
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 't', title: 'check', kind: 'other', rawInput: {} }, reading)).toEqual([
      { type: 'phase', phase: 'checking' },
      { type: 'tool', id: 't', name: 'check', summary: expect.any(String), at: undefined },
    ]);
    expect(
      translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 't', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'ok' } }] }, reading),
    ).toEqual([{ type: 'tool-result', id: 't', ok: true, text: 'ok' }]);
    expect(translateAcp({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } }, reading)).toEqual([{ type: 'text', text: 'Hi' }]);
    expect(reading.heard).toBe(true);
  });

  it('shows a call begun under a bare name once its title names its file, and says a read outside the project', () => {
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), place: at('/p') };
    // Kimi Code: `ReadFile`, then its title grows as its input streams in.
    expect(translateAcp({ sessionUpdate: 'tool_call', toolCallId: 'r', title: 'ReadFile', status: 'in_progress' }, reading)).toEqual([]);
    expect(translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 'r', title: 'ReadFile: fil', status: 'in_progress' }, reading)).toEqual([]);
    expect(translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 'r', title: 'ReadFile: film.tsx', status: 'in_progress' }, reading)).toEqual([]);
    expect(translateAcp({ sessionUpdate: 'tool_call_update', toolCallId: 'r', status: 'completed', content: [] }, reading)).toEqual([
      { type: 'phase', phase: 'reviewing' },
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
    expect(allowed.asked).toEqual([{ title: 'Kimi Code asks to run a command', detail: 'echo hi' }]);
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
