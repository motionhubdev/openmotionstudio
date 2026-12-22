import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AgentEvent, AgentModel, Approval } from '../../../shared/api';
import {
  CodexAdapter,
  ISOLATION,
  STUDIO_SERVER,
  openThread,
  approvalFor,
  codexChoice,
  codexInput,
  codexModels,
  codexTurn,
  generatedPicture,
  sessionConfig,
  signInCodex,
  startCodex,
  translate,
  turnEnd,
  type AppServer,
  type Place,
  type Reading,
} from '../codex';
import { RpcError } from '../rpc';
import { NO_TOKENS } from '@motionhub/harness';
import { agentEnv, atLeast, launchesOf, versionOf } from '../external';
import { agentPlugin } from '../../plugins/registry';
import { STUDIO_TOOLS } from '../studio-mcp';

vi.mock('electron', () => ({}));

describe('a turn of Codex, as the panel tells it', () => {
  it('turns its words, commands, file changes and tool calls into the panel events', () => {
    const reading: Reading = { said: false, plans: 0 };
    const events = [
      translate('item/started', { item: { type: 'reasoning', id: 'r' } }, reading),
      translate('item/agentMessage/delta', { delta: 'Looking.' }, reading),
      translate('item/started', { item: { type: 'commandExecution', id: 'c', command: 'rg Scene film.tsx' } }, reading),
      translate('item/completed', { item: { type: 'commandExecution', id: 'c', status: 'completed', exitCode: 0, aggregatedOutput: 'film.tsx:7' } }, reading),
      translate('item/started', { item: { type: 'fileChange', id: 'f', changes: [{ path: 'film.tsx' }, { path: 'parts/title.tsx' }] } }, reading),
      translate('item/completed', { item: { type: 'fileChange', id: 'f', status: 'completed', changes: [{ path: 'film.tsx', kind: { type: 'update' } }] } }, reading),
      translate('item/started', { item: { type: 'agentMessage', id: 'm2' } }, reading),
      translate('item/completed', { item: { type: 'commandExecution', id: 'x', status: 'failed', exitCode: 2, aggregatedOutput: null } }, reading),
    ].flat();
    expect(events).toEqual([
      { type: 'text', text: 'Looking.' },
      { type: 'tool', id: 'c', name: 'shell', summary: 'Running rg Scene film.tsx', command: 'rg Scene film.tsx' },
      { type: 'tool-result', id: 'c', ok: true, text: 'film.tsx:7' },
      { type: 'tool', id: 'f', name: 'edit_file', summary: 'Editing film.tsx and 1 more' },
      { type: 'tool-result', id: 'f', ok: true, text: 'update film.tsx' },
      { type: 'text', text: '\n\n' },
      { type: 'tool-result', id: 'x', ok: false, text: 'Exit code 2.' },
    ]);
  });

  it('shows the script after a Windows launcher and retains the full command for inspection', () => {
    const script = 'Get-ChildItem ' + 'x'.repeat(160);
    const command = `"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command ${script}`;
    const events = translate('item/started', { item: { type: 'commandExecution', id: 'c', command } }, { said: false, plans: 0 });
    expect(events[0]).toMatchObject({ summary: `Running ${script.slice(0, 120)}`, command });
  });

  it('says how a turn ended', () => {
    expect(turnEnd({ turn: { status: 'completed' } })).toBeUndefined();
    expect(turnEnd({ turn: { status: 'interrupted' } })).toEqual({ text: 'Stopped.', error: false });
    expect(turnEnd({ turn: { status: 'failed', error: { message: 'Usage limit reached' } } })).toEqual({ text: 'Usage limit reached', error: true });
  });

  it('gives Codex the person’s message as one text and its frames as images', () => {
    expect(
      codexInput([
        { type: 'text', text: 'Make 1 bigger' },
        { type: 'text', text: '<marks>…</marks>' },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
      ]),
    ).toEqual([
      { type: 'text', text: 'Make 1 bigger\n\n<marks>…</marks>', text_elements: [] },
      { type: 'image', url: 'data:image/jpeg;base64,AAAA' },
    ]);
  });
});

describe('a picture Codex’s own image generation makes', () => {
  const made = { type: 'imageGeneration', id: 'exec-1', status: 'completed', revisedPrompt: 'A red paper kite', result: 'iVBORw0KGgo=', failure: null, savedPath: '/home/a/.codex/generated_images/t/exec-1.png' };

  it('is a step that shows it with its prompt, or says why there is none', () => {
    const reading: Reading = { said: false, plans: 0 };
    expect(translate('item/started', { item: { ...made, status: 'in_progress', result: '' } }, reading)).toEqual([
      { type: 'tool', id: 'exec-1', name: 'generate_image', summary: 'Generating a picture' },
    ]);
    expect(translate('item/completed', { item: made }, reading)).toEqual([
      { type: 'tool-result', id: 'exec-1', ok: true, text: 'A red paper kite', image: 'data:image/png;base64,iVBORw0KGgo=' },
    ]);
    const limited = { ...made, status: 'failed', result: '', savedPath: undefined, failure: { type: 'usageLimitExceeded', limitId: 'images', resetsAt: null } };
    expect(translate('item/completed', { item: limited }, reading)).toEqual([
      { type: 'tool-result', id: 'exec-1', ok: false, text: 'Over the image limit of the Codex account.' },
    ]);
    expect(translate('item/completed', { item: { ...made, status: 'failed', result: '', savedPath: undefined } }, reading)[0]).toMatchObject({ ok: false, text: 'Image generation failed.' });
  });

  it('is remembered by the path Codex saved it at only once it was made', () => {
    expect(generatedPicture('item/completed', { item: made })).toBe(made.savedPath);
    expect(generatedPicture('item/started', { item: made })).toBeUndefined();
    expect(generatedPicture('item/completed', { item: { ...made, status: 'failed' } })).toBeUndefined();
    expect(generatedPicture('item/completed', { item: { ...made, savedPath: undefined } })).toBeUndefined();
    expect(generatedPicture('item/completed', { item: { type: 'commandExecution', id: 'c', status: 'completed' } })).toBeUndefined();
  });
});

describe('finding Codex', () => {
  it('looks only where OpenAI installs it', () => {
    const codex = agentPlugin('codex')!;
    expect(launchesOf(codex, 'win32', 'C:/Users/me', { LOCALAPPDATA: 'C:/Users/me/AppData/Local' })[0]!.command).toMatch(/OpenAI.Codex.bin.codex\.exe$/);
    expect(launchesOf(codex, 'darwin', '/Users/me', {}).map((l) => l.command)).toContain(join('/opt/homebrew/bin/codex'));
    // A place naming a variable that is not set is passed over.
    expect(launchesOf(codex, 'win32', 'C:/Users/me', {})).toEqual([]);
  });

  it('reads and compares its version', () => {
    expect(versionOf('codex-cli 0.167.0')).toEqual([0, 167, 0]);
    expect(versionOf('nothing')).toBeNull();
    expect(atLeast([0, 167, 0], '0.167.0')).toBe(true);
    expect(atLeast([0, 168, 1], '0.167.0')).toBe(true);
    expect(atLeast([0, 99, 9], '0.167.0')).toBe(false);
  });
});

describe('a Codex session with the Studio’s tools', () => {
  it('bypasses proxies for the local tools while preserving the person’s remote proxy and exclusions', () => {
    const env = { HTTPS_PROXY: 'http://proxy:8000', NO_PROXY: 'example.org', no_proxy: 'example.net', PATH: '/bin' };
    expect(agentEnv(env)).toEqual({
      ...env,
      NO_PROXY: 'example.org,example.net,127.0.0.1,localhost,::1',
      no_proxy: 'example.org,example.net,127.0.0.1,localhost,::1',
    });
    expect(env.NO_PROXY).toBe('example.org');
  });

  it.each([undefined, 'existing-thread'])('requires the Studio tools before using a new or resumed thread (%s)', async (thread) => {
    const request = vi.fn(async (method: string) => {
      if (method === 'config/read') return { config: {} };
      if (method === 'mcpServerStatus/list') return { data: [{ name: STUDIO_SERVER, tools: Object.fromEntries(STUDIO_TOOLS.map((name) => [name, {}])) }] };
      return { thread: { id: thread ?? 'new-thread' } };
    });
    expect(await openThread({ request } as never, '/project', 'skill', 'http://127.0.0.1:5/mcp/x', thread)).toBe(thread ?? 'new-thread');
    expect(request).toHaveBeenLastCalledWith('mcpServerStatus/list', { threadId: thread ?? 'new-thread', serverName: STUDIO_SERVER, detail: 'toolsAndAuthOnly' });
  });

  it('reports missing tools before a turn and keeps the resumed thread instead of silently starting another', async () => {
    const request = vi.fn(async (method: string) => {
      if (method === 'config/read') return { config: {} };
      if (method === 'mcpServerStatus/list') return { data: [{ name: STUDIO_SERVER, tools: {} }] };
      return { thread: { id: 'existing' } };
    });
    await expect(openThread({ request } as never, '/project', 'skill', 'http://127.0.0.1:5/mcp/x', 'existing')).rejects.toThrow('voice_lines');
    expect(request.mock.calls.map(([method]) => method)).toEqual(['config/read', 'thread/resume', 'mcpServerStatus/list']);
  });

  it('switches off the person’s own servers and adds the Studio’s', () => {
    expect(sessionConfig(['pencil', 'node_repl'], 'http://127.0.0.1:5/mcp/x')).toEqual({
      mcp_servers: { pencil: { enabled: false }, node_repl: { enabled: false }, [STUDIO_SERVER]: { url: 'http://127.0.0.1:5/mcp/x', enabled: true } },
    });
  });

  it('starts the app-server with the person’s hooks, notify, memories, skills list, apps and plugins switched off', async () => {
    expect(ISOLATION).toEqual([
      'features.hooks=false',
      'notify=[]',
      'features.memories=false',
      'skills.include_instructions=false',
      'features.apps=false',
      'features.plugins=false',
      'web_search="cached"',
    ]);
    const server = await startCodex({ command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-codex.mjs')] }, __dirname, '0.0.0');
    try {
      const { argv } = await server.request<{ argv: string[] }>('config/read', {});
      expect(argv).toEqual([...ISOLATION.flatMap((override) => ['-c', override]), 'app-server']);
    } finally {
      server.close();
    }
  });

  it('relays the person’s MCP servers through the Studio’s, waiting long enough for the person’s card', () => {
    // The person's own Codex `blender` runs a command: the relay never shares its name, or Codex refuses the config.
    expect(sessionConfig(['blender', 'pencil'], 'http://127.0.0.1:5/mcp/x', ['blender']).mcp_servers).toEqual({
      blender: { enabled: false },
      pencil: { enabled: false },
      [STUDIO_SERVER]: { url: 'http://127.0.0.1:5/mcp/x', enabled: true },
      open_motion_studio_blender: { url: 'http://127.0.0.1:5/mcp/x/blender', enabled: true, tool_timeout_sec: 660 },
    });
  });

  it('shows a Studio tool as the built-in agent’s, with a still’s picture and a question’s card', () => {
    const reading: Reading = { said: false, plans: 0 };
    expect(translate('item/started', { item: { type: 'mcpToolCall', id: 's', server: STUDIO_SERVER, tool: 'still', arguments: { time: 1.5 } } }, reading)).toEqual([
      { type: 'tool', id: 's', name: 'still', summary: 'Looking at 1.5 s', at: 1.5 },
    ]);
    expect(
      translate('item/completed', { item: { type: 'mcpToolCall', id: 's', status: 'completed', result: { content: [{ type: 'text', text: 'At 1.5 s' }, { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' }] } } }, reading),
    ).toEqual([{ type: 'tool-result', id: 's', ok: true, text: 'At 1.5 s', image: 'data:image/jpeg;base64,AAAA' }]);
    expect(translate('item/started', { item: { type: 'mcpToolCall', id: 'q', server: STUDIO_SERVER, tool: 'ask_person', arguments: { question: 'Calm or bold?', options: ['Calm', 'Bold'] } } }, reading)[0]).toMatchObject({
      ask: { question: 'Calm or bold?', options: ['Calm', 'Bold'] },
    });
  });
});

describe('what Codex asks leave to do', () => {
  const place = (path: string) => (path.startsWith('motions/@') ? 'protected' : path.startsWith('../') ? 'outside' : 'project') as never;

  it('grants the Studio’s own tools and declines any other server’s', () => {
    expect(approvalFor('mcpServer/elicitation/request', { serverName: STUDIO_SERVER }, [], place)).toEqual({ answer: { action: 'accept', content: {}, _meta: null } });
    expect(approvalFor('mcpServer/elicitation/request', { serverName: 'pencil' }, [], place)).toEqual({ answer: { action: 'decline', content: null, _meta: null } });
    // A relayed server's call is put to the person by the Studio as it runs: one card, not two.
    expect(approvalFor('mcpServer/elicitation/request', { serverName: 'open_motion_studio_exa' }, [], place, ['exa'])).toEqual({ answer: { action: 'accept', content: {}, _meta: null } });
    // The person's own server of the same name is not the relay.
    expect(approvalFor('mcpServer/elicitation/request', { serverName: 'exa' }, [], place, ['exa'])).toEqual({ answer: { action: 'decline', content: null, _meta: null } });
  });

  it('allows an edit in the project, refuses one into a protected path, and asks for one elsewhere', () => {
    expect(approvalFor('item/fileChange/requestApproval', {}, ['film.tsx', 'parts/a.tsx'], place)).toEqual({ answer: { decision: 'accept' } });
    expect(approvalFor('item/fileChange/requestApproval', {}, ['film.tsx', 'motions/@hub/look/tokens.json'], place)).toEqual({ answer: { decision: 'decline' } });
    const elsewhere = approvalFor('item/fileChange/requestApproval', { reason: 'Shared styles' }, ['../shared/a.css'], place);
    expect(elsewhere).toMatchObject({ ask: { title: 'Codex asks to change files outside the project', detail: '../shared/a.css', reason: 'Shared styles', scope: 'outside-edits', labels: { session: 'Allow changes outside the project for this session' } } });
    if (!('ask' in elsewhere)) throw new Error('should ask');
    // For the session is kept by the Studio (ADR 0062): Codex is only ever told yes for this one.
    expect([elsewhere.answer('once'), elsewhere.answer('session'), elsewhere.answer('deny')]).toEqual([
      { decision: 'accept' },
      { decision: 'accept' },
      { decision: 'decline' },
    ]);
  });

  it('declines a direct clone before asking for command approval', () => {
    expect(approvalFor('item/commandExecution/requestApproval', { command: 'git clone --depth 1 https://github.com/acme/site .oms/scratch/site' }, [], place)).toEqual({ answer: { decision: 'decline' } });
  });

  it('asks before a command, and grants permissions only as asked', () => {
    expect(approvalFor('item/commandExecution/requestApproval', { command: 'npm install' }, [], place)).toMatchObject({ ask: { title: 'Codex asks to run a command', detail: 'npm install', scope: 'commands', labels: { session: 'Allow all commands for this session' } } });
    const network = approvalFor('item/permissions/requestApproval', { permissions: { network: { enabled: true }, fileSystem: null } }, [], place);
    if (!('ask' in network)) throw new Error('should ask');
    expect(network.ask.title).toBe('Codex asks for the network');
    expect(network.ask).toMatchObject({ scope: 'tool:permissions:network', labels: { session: 'Allow this tool for this session' } });
    expect(network.answer('session')).toEqual({ permissions: { network: { enabled: true } }, scope: 'turn' });
    expect(network.answer('deny')).toEqual({ permissions: {}, scope: 'turn' });
    expect(() => approvalFor('attestation/generate', {}, [], place)).toThrow();
  });
});

describe('signing in to Codex', () => {
  const fake = (authUrl: string, completed: Record<string, unknown> | null) => {
    let listener: (method: string, params: Record<string, unknown>) => void = () => {};
    return {
      server: {
        on: (l: typeof listener) => ((listener = l), () => undefined),
        request: async () => ({ type: 'chatgpt', loginId: 'l', authUrl }),
        ended: new Promise<void>(() => undefined),
        lastWords: () => '',
      } as never,
      open: vi.fn(() => completed && setTimeout(() => listener('account/login/completed', completed))),
    };
  };

  it('opens Codex’s own sign-in page and settles when Codex says it completed', async () => {
    const { server, open } = fake('https://auth.openai.com/oauth?x=1', { success: true, error: null });
    await signInCodex(server, open);
    expect(open).toHaveBeenCalledWith('https://auth.openai.com/oauth?x=1');
  });

  it('says why a sign-in failed, and opens nothing that is not https', async () => {
    const failed = fake('https://auth.openai.com/oauth', { success: false, error: 'Cancelled' });
    await expect(signInCodex(failed.server, failed.open)).rejects.toThrow('Cancelled');
    const odd = fake('file:///etc/passwd', null);
    await expect(signInCodex(odd.server, odd.open)).rejects.toThrow('sign-in page');
    expect(odd.open).not.toHaveBeenCalled();
  });
});

describe('what a Codex turn took', () => {
  it('adds up the model calls Codex reports under the turn, and no other turn’s', async () => {
    let listener: (method: string, params: Record<string, unknown>) => void = () => {};
    const call = (turnId: string, input: number, cached: number, output: number, reasoning: number) =>
      listener('thread/tokenUsage/updated', {
        threadId: 'th',
        turnId,
        tokenUsage: { last: { inputTokens: input, cachedInputTokens: cached, cacheWriteInputTokens: 0, outputTokens: output, reasoningOutputTokens: reasoning } },
      });
    let started: Record<string, unknown> = {};
    const server = {
      on: (l: typeof listener) => ((listener = l), () => undefined),
      request: async (_method: string, params: Record<string, unknown>) => {
        started = params;
        setTimeout(() => {
          call('an-earlier-turn', 5000, 0, 50, 0);
          // As Codex 0.167 reported them: its input includes the cached part, its output the reasoning.
          call('t1', 16784, 0, 54, 0);
          call('t1', 16866, 16640, 31, 6);
          listener('turn/completed', { threadId: 'th', turn: { id: 't1', status: 'completed' } });
        });
        return { turn: { id: 't1' } };
      },
      ended: new Promise<void>(() => undefined),
      lastWords: () => '',
    } as never;
    const choice = { model: 'gpt-6.1-sol', effort: 'high' };
    const outcome = await codexTurn(server, 'th', [], choice, () => undefined, new AbortController().signal, async () => 'deny', () => 'project');
    expect(started).toEqual({ threadId: 'th', input: [], model: 'gpt-6.1-sol', effort: 'high' });
    expect(outcome.spent).toEqual({
      tokens: { input: 17010, cacheRead: 16640, cacheWrite: 0, output: 85, reasoning: 6 },
      calls: 2,
      model: 'gpt-6.1-sol',
    });
  });
});

describe('the model a Codex turn runs on', () => {
  const models: AgentModel[] = [
    { id: 'sol', name: 'Sol', efforts: ['low', 'medium', 'high'], effort: 'low' },
    { id: 'astra', name: 'Astra', efforts: ['medium', 'high', 'max'], effort: 'medium' },
  ];

  it('is the person’s choice, with the effort they chose when the model takes it', () => {
    expect(codexChoice({ model: 'astra', effort: 'max' }, {}, models)).toEqual({ model: 'astra', effort: 'max' });
    expect(codexChoice({ model: 'sol', effort: 'max' }, {}, models)).toEqual({ model: 'sol', effort: 'low' });
  });

  it('says the default outright: their own Codex configuration’s, else Codex’s first model', () => {
    expect(codexChoice({ model: '', effort: '' }, { model: 'astra', model_reasoning_effort: 'high' }, models)).toEqual({ model: 'astra', effort: 'high' });
    expect(codexChoice({ model: '', effort: '' }, {}, models)).toEqual({ model: 'sol', effort: 'low' });
    expect(codexChoice({ model: 'a-model-it-did-not-list', effort: '' }, {}, models)).toEqual({ model: 'a-model-it-did-not-list' });
  });

  it('lists what model/list names in its order, hidden ones left out and the default marked', async () => {
    const server = {
      request: async () => ({
        data: [
          { id: 'astra', displayName: 'Astra', supportedReasoningEfforts: [{ reasoningEffort: 'high' }], defaultReasoningEffort: 'high' },
          { id: 'old', hidden: true },
          { id: 'sol', displayName: 'Sol', isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'low' }] },
        ],
      }),
    } as never;
    expect(await codexModels(server)).toEqual([
      { id: 'astra', name: 'Astra', efforts: ['high'], effort: 'high' },
      { id: 'sol', name: 'Sol', efforts: ['low'], default: true },
    ]);
  });
});

describe('Codex turns replayed from recorded protocol lines', () => {
  type Answer = 'once' | 'session' | 'deny';
  /** The stand-in Codex replaying `fixtures/codex-<name>.jsonl`, started as the Studio starts Codex. */
  const replay = (name: string) =>
    startCodex({ command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-codex.mjs'), join(__dirname, 'fixtures', `codex-${name}.jsonl`)] }, __dirname, '0.0.0');
  /** What the Studio sent the stand-in, and how many transcript lines it left unplayed. */
  const received = (server: AppServer) => server.request<{ received: Record<string, unknown>[]; left: number }>('fixture/received');
  /** Where a path is, as the Studio's placeIn tells it for a project at /project. */
  const place = (path: string): Place => (path.startsWith('/project/motions/@') ? 'protected' : path.startsWith('/project/') ? 'project' : 'outside');
  /** The panel's events, with each card shown as the Studio's asker shows it, answered from `answers` in turn. */
  const panel = (answers: Answer[] = []) => {
    const events: AgentEvent[] = [];
    const cards: Omit<Approval, 'id'>[] = [];
    const emit = (event: AgentEvent) => events.push(event);
    const ask = async (approval: Omit<Approval, 'id'>) => {
      cards.push(approval);
      emit({ type: 'approval', approval: { id: `card-${cards.length}`, ...approval } });
      const answer = answers.shift();
      if (!answer) throw new Error('A card nobody expected.');
      return answer;
    };
    return { events, cards, emit, ask };
  };

  it('a plain turn: words, a command and a file change, and what the turn took', async () => {
    const server = await replay('plain-turn');
    try {
      const thread = await openThread(server, '/project', "The film's skill.", 'http://127.0.0.1:5/mcp/x');
      expect(thread).toBe('thr_1');
      const { events, emit, ask } = panel();
      const outcome = await codexTurn(server, thread, codexInput([{ type: 'text', text: 'Make the title bigger' }]), { model: 'gpt-6.1-sol', effort: 'high' }, emit, new AbortController().signal, ask, place);
      expect(events).toEqual([
        // A reply that broke off, which Codex asks for again: the panel says it reconnects.
        { type: 'retrying', why: 'Reconnecting... 1/5 (stream disconnected before completion)' },
        { type: 'text', text: 'Reading ' },
        { type: 'text', text: 'the film.' },
        // How full the context is after each model call: its tokens, as Codex counts them, and the model's window.
        { type: 'context', used: 16784, window: 272000 },
        { type: 'tool', id: 'call_1', name: 'shell', summary: "Running /bin/bash -lc 'rg -n Title film.tsx'", command: "/bin/bash -lc 'rg -n Title film.tsx'" },
        { type: 'tool-result', id: 'call_1', ok: true, text: '12:  <Title size={48} />\n' },
        { type: 'tool', id: 'call_2', name: 'edit_file', summary: 'Editing /project/film.tsx' },
        { type: 'tool-result', id: 'call_2', ok: true, text: 'update /project/film.tsx' },
        { type: 'text', text: '\n\n' },
        { type: 'text', text: 'The title is 64 now.' },
        { type: 'context', used: 16866, window: 272000 },
      ]);
      expect(outcome).toEqual({
        ok: true,
        notice: undefined,
        spent: { tokens: { input: 17010, cacheRead: 16640, cacheWrite: 0, output: 85, reasoning: 6 }, calls: 2, model: 'gpt-6.1-sol' },
      });
      const { received: sent, left } = await received(server);
      expect(left).toBe(0);
      expect(sent.map((m) => m.method)).toEqual(['initialize', 'initialized', 'config/read', 'thread/start', 'mcpServerStatus/list', 'turn/start']);
    } finally {
      server.close();
    }
  });

  it('a plan, a compaction and the context: Codex’s own plan whole each time, a divider, and how full it is', async () => {
    const server = await replay('plan-and-compaction');
    try {
      const thread = await openThread(server, '/project', "The film's skill.", 'http://127.0.0.1:5/mcp/x');
      const { events, emit, ask } = panel();
      const input = codexInput([{ type: 'text', text: 'Make the title bigger, then fade it in' }]);
      const outcome = await codexTurn(server, thread, input, { model: 'gpt-6.1-sol', effort: 'high' }, emit, new AbortController().signal, ask, place);
      expect(outcome).toMatchObject({ ok: true, notice: undefined, spent: { calls: 2 } });
      expect(events).toEqual([
        {
          type: 'plan',
          plan: {
            title: 'Bigger first, then the fade.',
            steps: [
              { text: 'Make the title bigger', status: 'active' },
              { text: 'Fade the title in', status: 'pending' },
            ],
            revision: 1,
          },
        },
        { type: 'context', used: 240000, window: 272000 },
        { type: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' },
        {
          type: 'plan',
          plan: {
            steps: [
              { text: 'Make the title bigger', status: 'done' },
              { text: 'Fade the title in', status: 'active' },
            ],
            revision: 2,
          },
        },
        { type: 'text', text: 'Now the fade.' },
        { type: 'context', used: 18000, window: 272000 },
      ]);
      expect((await received(server)).left).toBe(0);
    } finally {
      server.close();
    }
  });

  it('Compress: the thread compacted on request, as a turn of its own Codex names, with its divider and tokens', async () => {
    const server = await replay('compact');
    try {
      const thread = await openThread(server, '/project', "The film's skill.", 'http://127.0.0.1:5/mcp/x');
      const { events, emit, ask } = panel();
      const outcome = await codexTurn(server, thread, null, { model: 'gpt-6.1-sol', effort: 'high' }, emit, new AbortController().signal, ask, place);
      expect(outcome).toEqual({
        ok: true,
        notice: undefined,
        spent: { tokens: { input: 20000, cacheRead: 100000, cacheWrite: 0, output: 400, reasoning: 0 }, calls: 1, model: 'gpt-6.1-sol' },
      });
      expect(events).toEqual([
        { type: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' },
        { type: 'context', used: 120000, window: 272000 },
      ]);
      const { received: sent, left } = await received(server);
      expect(left).toBe(0);
      expect(sent.at(-1)).toEqual({ id: 5, method: 'thread/compact/start', params: { threadId: 'thr_1' } });
    } finally {
      server.close();
    }
  });

  it('a question with words after it: the question keeps its card and the turn ends ok', async () => {
    const server = await replay('question');
    try {
      const { events, cards, emit, ask } = panel();
      const outcome = await codexTurn(server, 'thr_1', codexInput([{ type: 'text', text: 'Restyle the title' }]), { model: 'gpt-6.1-sol' }, emit, new AbortController().signal, ask, place);
      expect(events).toEqual([
        { type: 'text', text: 'Two directions fit this film.' },
        { type: 'tool', id: 'call_1', name: 'ask_person', summary: 'Asking you', at: undefined, ask: { question: 'Calm or bold?', options: ['Calm', 'Bold'] } },
        {
          type: 'tool-result',
          id: 'call_1',
          ok: true,
          text: 'The question is shown to the person. Their answer comes as their next message; end your turn now.',
        },
        { type: 'text', text: '\n\n' },
        { type: 'text', text: 'I will wait for your answer.' },
      ]);
      // Codex's leave to call the Studio's own tool is granted without a card.
      expect(cards).toEqual([]);
      expect(outcome).toEqual({ ok: true, notice: undefined, spent: { tokens: NO_TOKENS, calls: 0, model: 'gpt-6.1-sol' } });
      const { received: sent, left } = await received(server);
      expect(left).toBe(0);
      expect(sent.at(-1)).toEqual({ id: 0, result: { action: 'accept', content: {}, _meta: null } });
    } finally {
      server.close();
    }
  });

  it('approvals: a command allowed once and one denied, a file change outside allowed for the session, a protected one declined unasked', async () => {
    const server = await replay('approvals');
    try {
      const { events, cards, emit, ask } = panel(['once', 'deny', 'session']);
      const outcome = await codexTurn(server, 'thr_1', codexInput([{ type: 'text', text: 'Add GSAP and the brand styles' }]), { model: 'gpt-6.1-sol' }, emit, new AbortController().signal, ask, place);
      expect(cards).toEqual([
        { title: 'Codex asks to run a command', detail: 'npm install gsap', reason: 'Install gsap from the npm registry', scope: 'commands', labels: { session: 'Allow all commands for this session' } },
        { title: 'Codex asks to run a command', detail: 'rm -rf ~/.cache/fonts', scope: 'commands', labels: { session: 'Allow all commands for this session' } },
        { title: 'Codex asks to change files outside the project', detail: '/shared/brand.css', reason: 'Shared brand styles', scope: 'outside-edits', labels: { session: 'Allow changes outside the project for this session' } },
      ]);
      expect(events).toEqual([
        { type: 'tool', id: 'call_1', name: 'shell', summary: 'Running npm install gsap', command: 'npm install gsap' },
        { type: 'approval', approval: { id: 'card-1', ...cards[0] } },
        { type: 'tool-result', id: 'call_1', ok: true, text: 'added 1 package\n' },
        { type: 'tool', id: 'call_2', name: 'shell', summary: 'Running rm -rf ~/.cache/fonts', command: 'rm -rf ~/.cache/fonts' },
        { type: 'approval', approval: { id: 'card-2', ...cards[1] } },
        { type: 'tool-result', id: 'call_2', ok: false, text: 'Declined.' },
        { type: 'tool', id: 'call_3', name: 'edit_file', summary: 'Editing /shared/brand.css' },
        { type: 'approval', approval: { id: 'card-3', ...cards[2] } },
        { type: 'tool-result', id: 'call_3', ok: true, text: 'update /shared/brand.css' },
        { type: 'tool', id: 'call_4', name: 'edit_file', summary: 'Editing /project/motions/@hub/look/tokens.json' },
        { type: 'tool-result', id: 'call_4', ok: false, text: 'update /project/motions/@hub/look/tokens.json' },
      ]);
      expect(outcome).toMatchObject({ ok: true, notice: undefined });
      const { received: sent, left } = await received(server);
      expect(left).toBe(0);
      expect(sent.filter((m) => m.result)).toEqual([
        { id: 0, result: { decision: 'accept' } },
        { id: 1, result: { decision: 'decline' } },
        { id: 2, result: { decision: 'accept' } },
        { id: 3, result: { decision: 'decline' } },
      ]);
    } finally {
      server.close();
    }
  });

  it('Stop mid-command: interrupts the turn, says Stopped. and lets nothing through after the end', async () => {
    const server = await replay('stop');
    try {
      const { events, emit: show, ask } = panel();
      const stop = new AbortController();
      // The person presses Stop as the command shows in the panel: a moment later, as Stop comes over IPC. (Aborted
      // within emit itself, the Studio sends turn/interrupt twice: once from the abort, again after turn/start's answer.)
      const emit = (event: AgentEvent) => {
        show(event);
        if (event.type === 'tool') setTimeout(() => stop.abort());
      };
      const outcome = await codexTurn(server, 'thr_1', codexInput([{ type: 'text', text: 'Render a test frame' }]), { model: 'gpt-6.1-sol' }, emit, stop.signal, ask, place);
      expect(outcome).toEqual({ ok: false, notice: { text: 'Stopped.', error: false }, spent: { tokens: NO_TOKENS, calls: 0, model: 'gpt-6.1-sol' } });
      const ended = [...events];
      expect(ended).toEqual([
        { type: 'tool', id: 'call_1', name: 'shell', summary: 'Running sleep 30', command: 'sleep 30' },
      ]);
      // The transcript's late delta has been written once this answers.
      const { received: sent, left } = await received(server);
      expect(left).toBe(0);
      expect(sent.at(-1)).toEqual({ id: 3, method: 'turn/interrupt', params: { threadId: 'thr_1', turnId: 'turn_1' } });
      expect(events).toEqual(ended);
    } finally {
      server.close();
    }
  });
});

/**
 * The project's thread lost (fixtures/codex-lost-thread.jsonl) or gone on with (codex-resumed-thread.jsonl), through
 * the adapter as workspace.ts opens it with the panel's earlier turns.
 */
describe('Codex’s lost thread, replayed', () => {
  const HANDOFF = '<handoff>\nWhat the Studio keeps.\n</handoff>';
  async function turnOn(name: string) {
    const launch = { command: process.execPath, prefix: [join(__dirname, 'fixtures', 'fake-codex.mjs'), join(__dirname, 'fixtures', `codex-${name}.jsonl`)] };
    const adapter = new CodexAdapter(launch, '/project', '0.0.0', () => 'project', async () => []);
    // Started where the test runs; the transcript names the project /project.
    adapter.server = await startCodex(launch, __dirname, '0.0.0');
    const events: AgentEvent[] = [];
    const handoff = vi.fn(async () => HANDOFF);
    try {
      const thread = await adapter.open({
        thread: 'thr_old',
        skill: async () => "The film's skill.",
        studioUrl: 'http://127.0.0.1:5/mcp/x',
        relayed: [],
        settings: { model: '', effort: '' },
        emit: (event) => events.push(event),
        handoff,
      });
      const outcome = await adapter.turn([{ type: 'text', text: 'Make the title bigger' }], (event) => events.push(event), new AbortController().signal, async () => 'deny');
      const { left } = await adapter.server.request<{ left: number }>('fixture/received');
      return { thread, outcome, events, handoff, left };
    } finally {
      const live = adapter.server;
      adapter.close();
      await live?.ended;
    }
  }

  it('starts a new thread when thread/resume fails, with the handoff before the message and a recovered marker', async () => {
    const { thread, outcome, events, handoff, left } = await turnOn('lost-thread');
    expect(thread).toBe('thr_2');
    expect(outcome).toMatchObject({ ok: true, notice: undefined });
    expect(events).toEqual([
      { type: 'marker', marker: 'recovered', text: 'Codex started a new session; it was given the film, the latest request and the plan.' },
      { type: 'text', text: 'Picking up from film.md.' },
    ]);
    expect(handoff).toHaveBeenCalledTimes(1);
    // Every line the transcript says the Studio sends was sent, the handoff in the turn's one text.
    expect(left).toBe(0);
  });

  it('gives a resumed thread no handoff and no marker', async () => {
    const { thread, events, handoff, left } = await turnOn('resumed-thread');
    expect(thread).toBe('thr_old');
    expect(events).toEqual([{ type: 'text', text: 'Going on.' }]);
    expect(handoff).not.toHaveBeenCalled();
    expect(left).toBe(0);
  });
});

describe('Codex active turn delivery', () => {
  const words = (text: string) => [{ type: 'text' as const, text }];
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  }
  async function session() {
    let notify!: (method: string, params: Record<string, unknown>) => void;
    const start = deferred<{ turn: { id: string } }>();
    const responses: ReturnType<typeof deferred<unknown>>[] = [];
    const request = vi.fn(async (method: string, _params: unknown) => {
      if (method === 'config/read') return { config: { model: 'gpt-6.1-sol' } };
      if (method === 'thread/start') return { thread: { id: 'thread' } };
      if (method === 'mcpServerStatus/list') return { data: [{ name: 'open_motion_studio', tools: Object.fromEntries(STUDIO_TOOLS.map(name => [name, {}])) }] };
      if (method === 'turn/interrupt') return {};
      if (method === 'turn/start') return start.promise;
      if (method === 'turn/steer') {
        const response = deferred<unknown>();
        responses.push(response);
        return response.promise;
      }
      throw new Error(method);
    });
    const adapter = new CodexAdapter({ command: 'codex', prefix: [] }, '/project', '0.0.0', () => 'project', async () => []);
    adapter.server = {
      request, ended: new Promise(() => {}), on(listener: typeof notify) { notify = listener; return () => {}; },
    } as unknown as AppServer;
    await adapter.open({ skill: async () => '', studioUrl: 'http://localhost', relayed: [], settings: { model: '', effort: '' }, emit: vi.fn() });
    const stop = new AbortController();
    const done = adapter.turn(words('Initial'), vi.fn(), stop.signal, async () => 'deny');
    const finish = () => notify('turn/completed', { threadId: 'thread', turn: { id: 'turn', status: 'completed' } });
    async function begin() {
      start.resolve({ turn: { id: 'turn' } });
      await start.promise;
      await Promise.resolve();
    }
    return { adapter, done, begin, finish, request, responses, stop };
  }

  it('binds multiple messages to the active turn and waits for its matching receipts even after completion', async () => {
    const { adapter, done, begin, finish, request, responses } = await session();
    expect(adapter.caps.steer).toBe(true);
    expect(await adapter.steer(words('Early'))).toBe(false);
    await begin();
    const first = adapter.steer(words('Blue'));
    const second = adapter.steer(words('Red'));
    expect(request.mock.calls.filter(([method]) => method === 'turn/steer')).toEqual(['Blue', 'Red'].map(text => [
      'turn/steer', { threadId: 'thread', expectedTurnId: 'turn', input: [{ type: 'text', text, text_elements: [] }] },
    ]));
    const settled = vi.fn();
    void done.then(settled);
    finish();
    expect(await adapter.steer(words('Late'))).toBe(false);
    responses[1]!.resolve({ turnId: 'turn' });
    expect(await second).toBe(true);
    expect(settled).not.toHaveBeenCalled();
    responses[0]!.resolve({ turnId: 'turn' });
    expect(await first).toBe(true);
    expect((await done).ok).toBe(true);
    expect(responses).toHaveLength(2);
  });

  it('queues only definite rejections and remembers a missing method', async () => {
    const { adapter, begin, finish, responses, done } = await session();
    await begin();
    for (const error of [new RpcError('no active turn to steer', -32600), new RpcError('expected active turn id `turn` but found `other`', -32600), new RpcError('Method not found', -32601)]) {
      expect(adapter.caps.steer).toBe(true);
      const accepted = adapter.steer(words('Blue'));
      responses.at(-1)!.reject(error);
      expect(await accepted).toBe(false);
    }
    expect(adapter.caps.steer).toBe(false);
    expect(await adapter.steer(words('Again'))).toBe(false);
    expect(responses).toHaveLength(3);
    finish();
    await done;
  });

  it('never automatically resends after a disconnect, unknown error or mismatched receipt', async () => {
    const { adapter, begin, finish, responses, done, stop } = await session();
    await begin();
    for (const reply of [new Error('disconnected'), new RpcError('internal error', -32603), {}, { turnId: 'other' }]) {
      const accepted = adapter.steer(words('Blue'));
      if (reply instanceof Error) responses.at(-1)!.reject(reply);
      else responses.at(-1)!.resolve(reply);
      await expect(accepted).rejects.toThrow('Codex did not confirm delivery');
    }
    stop.abort();
    expect(await adapter.steer(words('Stopped'))).toBe(false);
    expect(responses).toHaveLength(4);
    finish();
    await done;
  });
});
