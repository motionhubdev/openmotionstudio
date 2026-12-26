import ffmpegStatic from 'ffmpeg-static';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BROWSE_TOOLS, type ToolContext, stripSuggestionReminder, suggestionReminder } from '../tools';
import { HANDOVER_MS, KEEPALIVE_MS, STUDIO_TOOLS, type StudioMcp, answer, mcpContent, startStudioMcp } from '../studio-mcp';
import { claudeApproval } from '../claude';
import type { ApprovalAnswer } from '../../../shared/api';

vi.mock('electron', () => ({}));

const tools: ToolContext = {
  dir: '/nowhere',
  build: vi.fn(),
  stage: vi.fn(),
  searchMotions: vi.fn(async () => [{ id: '@hub/calm', name: 'Calm', line: 'Quiet type', fit: '' }]),
  useMotion: vi.fn(),
  useFont: vi.fn(),
  searchMedia: vi.fn(),
  useMedia: vi.fn(),
  voiceKinds: vi.fn(),
  myVoices: vi.fn().mockResolvedValue([]),
  voiceChoices: vi.fn(),
  voiceFilm: vi.fn(),
  verifyFilm: vi.fn(),
  ffmpeg: () => ffmpegStatic!,
};

describe('the Studio tools an outside agent gets', () => {
  it('announces the completion tool and keeps a reminder separate from the visible MCP result', async () => {
    expect(await answer({ id: 1, method: 'initialize' }, tools, '1')).toMatchObject({ result: { instructions: expect.stringContaining('suggest_next({"text"') } });
    const server = { ...tools, suggest: vi.fn(), draftSkill: async () => 'Draft ready.' };
    const response = await answer({ id: 2, method: 'tools/call', params: { name: 'draft_skill' } }, server, '1') as { result: { content: { text: string }[] } };
    expect(response.result.content).toEqual([
      { type: 'text', text: 'Draft ready.' },
      { type: 'text', text: expect.stringContaining('suggest_next'), annotations: { audience: ['assistant'] } },
    ]);
    expect(stripSuggestionReminder(response.result.content.map(c => c.text).join('\n'))).toBe('Draft ready.');
    expect(server.suggest).not.toHaveBeenCalled();
  });

  it('leaves failed, pending, structured, image and long results alone', () => {
    const result = { ok: true, content: 'Verified.', text: 'Verified.' };
    expect(suggestionReminder('verify_film', result)).toContain('suggest_next');
    expect(suggestionReminder('verify_film', { ...result, ok: false })).toBeUndefined();
    expect(suggestionReminder('draft_skill', { ...result, content: '{"ok":true}' })).toBeUndefined();
    expect(suggestionReminder('verify_film', { ...result, image: 'data:image/png;base64,AA' })).toBeUndefined();
    expect(suggestionReminder('verify_film', { ...result, content: 'x'.repeat(1999) })).toBeUndefined();
    expect(suggestionReminder('save_media', { ...result, content: 'The person declined.' })).toBeUndefined();
    expect(suggestionReminder('export_film', { ...result, content: 'Exporting: 50%' })).toBeUndefined();
    expect(suggestionReminder('ask_person', result)).toBeUndefined();
  });

  it('lists only the Studio’s own tools, with their schemas', async () => {
    const listed = (await answer({ id: 1, method: 'tools/list' }, tools, '1.0.0')) as { result: { tools: { name: string; inputSchema: object }[] } };
    expect(listed.result.tools.map((t) => t.name).sort()).toEqual([...STUDIO_TOOLS].sort());
    expect(listed.result.tools.every((t) => typeof t.inputSchema === 'object')).toBe(true);
  });

  it('offers the same display-only handoff for outside agents without operating the browser', async () => {
    const showWorkspace = vi.fn();
    const browser = { run: vi.fn() };
    const request = { workspace: 'browser', participation: true, message: 'Please sign in.' };
    const call = (args: object) => answer({ id: 1, method: 'tools/call', params: { name: 'show_workspace', arguments: args } }, { ...tools, showWorkspace, browser }, '1.0.0');
    expect(await call(request)).toMatchObject({ result: { isError: false } });
    expect(showWorkspace).toHaveBeenCalledWith(request);
    expect(await call({ ...request, target: 'https://example.com' })).toMatchObject({ result: { isError: true } });
    expect(showWorkspace).toHaveBeenCalledTimes(1);
    const preview = { time: 2, to: 4, region: { x: 0.25, y: 0, width: 0.75, height: 1 }, label: 'Replacing logo' };
    expect(await call({ workspace: 'edit', preview })).toMatchObject({ result: { isError: false } });
    expect(showWorkspace).toHaveBeenLastCalledWith({ workspace: 'edit', participation: false, preview });
    expect(browser.run).not.toHaveBeenCalled();
  });

  it('routes outside agents through the same repository store as the built-in agent', async () => {
    const getRepository = vi.fn(async () => '.oms/repos/github.com/acme/site/');
    const result = await answer({ id: 1, method: 'tools/call', params: { name: 'get_repository', arguments: { repo: 'acme/site', ref: 'main' } } }, { ...tools, getRepository }, '1.0.0');
    expect(getRepository).toHaveBeenCalledWith('acme/site', 'main');
    expect(result).toMatchObject({ result: { content: [{ text: '.oms/repos/github.com/acme/site/' }], isError: false } });
  });

  it('runs a tool as the built-in agent would, and refuses any other', async () => {
    const called = (await answer({ id: 2, method: 'tools/call', params: { name: 'search_motions', arguments: { words: 'calm' } } }, tools, '1.0.0')) as {
      result: { content: { type: string; text: string }[]; isError: boolean };
    };
    expect(called.result).toEqual({ content: [{ type: 'text', text: '@hub/calm: Calm. Quiet type' }], isError: false });
    expect(await answer({ id: 3, method: 'tools/call', params: { name: 'write_file', arguments: {} } }, tools, '1.0.0')).toMatchObject({ error: { code: -32602 } });
    expect(await answer({ id: 4, method: 'resources/list' }, tools, '1.0.0')).toMatchObject({ error: { code: -32601 } });
    expect(await answer({ method: 'notifications/initialized' }, tools, '1.0.0')).toBeUndefined();
  });

  it('refuses an outside request to import a reference during a study-only workflow', async () => {
    const intent = 'Use my footage.';
    const request = { id: 1, method: 'tools/call', params: { name: 'use_reference', arguments: { name: 'clip.mov', intent } } };
    const scoped = { ...tools, requestText: () => intent, officialSkill: () => 'video-breakdown' };
    expect(await answer(request, scoped, '1.0.0')).toMatchObject({ result: { isError: true,
      content: [{ text: expect.stringContaining('study only') }] } });
  });

  it('gives a still’s picture as MCP image content', () => {
    expect(
      mcpContent({
        ok: true,
        text: 'At 1 s',
        content: [
          { type: 'text', text: 'At 1 s' },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
        ] as never,
      }),
    ).toEqual({ content: [{ type: 'text', text: 'At 1 s' }, { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' }], isError: false });
  });
});

describe('the server', () => {
  let server: StudioMcp | undefined;
  afterEach(() => server?.close());

  it('answers only at its secret path, only POST, and never a browser page', async () => {
    server = await startStudioMcp(tools, '1.0.0');
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp\/[0-9a-f-]{36}$/);
    const post = (url: string, headers: Record<string, string> = {}) =>
      fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) });
    const ok = await post(server.url);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ id: 1, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } } });
    expect((await post(server.url.replace(/[0-9a-f-]{36}$/, 'guess'))).status).toBe(404);
    expect((await post(server.url, { origin: 'https://example.com' })).status).toBe(404);
    expect((await fetch(server.url)).status).toBe(405);
    const notified = await fetch(server.url, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
    expect(notified.status).toBe(202);
  });
});

describe('the person’s MCP servers, relayed (ADR 0032)', () => {
  let server: StudioMcp | undefined;
  afterEach(() => server?.close());
  const search = { server: 'exa', serverName: 'Exa', tool: { name: 'search', inputSchema: { type: 'object' as const } }, choice: 'ask' as const };
  const rpc = (url: string, body: object, headers: Record<string, string> = {}) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', ...body }) });
  const listed = async (url: string) => ((await (await rpc(url, { id: 1, method: 'tools/list' })).json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);

  it('applies the current task to cached Studio tools, extra tools and external servers', async () => {
    const relay = { tools: async () => [search], call: vi.fn() };
    let active: ReturnType<NonNullable<ToolContext['builtinId']>>;
    const importGrokMedia = vi.fn();
    const checklist = vi.fn(async () => 'Recorded');
    server = await startStudioMcp({ ...tools, builtinId: () => active, selectBuiltin: id => { active = id; }, importGrokMedia, checklist }, '1', relay);
    const url = server.url;
    const call = async (name: string, args = {}, suffix = '') =>
      (await rpc(url + suffix, { id: 2, method: 'tools/call', params: { name, arguments: args } }, { accept: 'application/json' })).json();
    expect(await listed(url)).toContain('read_command');
    expect(await call('read_command', { id: 'motion-search' })).toMatchObject({ result: { isError: false } });
    expect(await call('search_motions')).toMatchObject({ result: { isError: false } });
    expect(await call('voice_lines', { lines: 'all' })).toMatchObject({ result: { isError: true } });
    expect(await call('read_command', { id: 'export' })).toMatchObject({ result: { isError: true } });
    expect(await call('import_grok_media')).toMatchObject({ error: { code: -32602 } });
    expect(await call('search', {}, '/exa')).toMatchObject({ error: { code: -32602 } });
    expect(relay.call).not.toHaveBeenCalled();
    expect(importGrokMedia).not.toHaveBeenCalled();
    active = undefined;
    expect(await call('read_command', { id: 'review' })).toMatchObject({ result: { isError: false } });
    expect(await call('search_motions')).toMatchObject({ result: { isError: true } });
    const items = [{ item: 'Voice is clear.', ok: false, note: 'No audio available to listen to.' }];
    expect(await call('checklist', { items })).toMatchObject({ result: { isError: false } });
    expect(checklist).toHaveBeenCalledWith(items);
    expect(await call('export_film')).toMatchObject({ result: { isError: true } });
  });

  it('lists a server’s tools at its own path, and nothing at a path for none', async () => {
    const relay = { tools: vi.fn(async () => [search]), call: vi.fn() };
    server = await startStudioMcp(tools, '1.0.0', relay);
    expect(await (await rpc(`${server.url}/exa`, { id: 1, method: 'tools/list' })).json()).toEqual({ jsonrpc: '2.0', id: 1, result: { tools: [search.tool] } });
    expect(await (await rpc(`${server.url}/other`, { id: 2, method: 'tools/list' })).json()).toMatchObject({ result: { tools: [] } });
    expect((await rpc(`${server.url}/EXA`, { id: 3, method: 'tools/list' })).status).toBe(404);
    expect((await rpc(`${server.url}/exa`, { id: 4, method: 'tools/list' }, { origin: 'https://example.com' })).status).toBe(404);
    const without = await startStudioMcp(tools, '1.0.0');
    expect((await rpc(`${without.url}/exa`, { id: 5, method: 'tools/list' })).status).toBe(404);
    // save_media is the Studio's own always; wait only beside relayed servers, for an agent with a limit.
    expect(await listed(without.url)).toContain('save_media');
    expect(await listed(server.url)).toEqual(expect.arrayContaining(['save_media']));
    expect(await listed(server.url)).not.toContain('wait');
    without.close();
  });

  it('offers the Blender render tools beside the relayed servers only while the turn has MCP for Blender on', async () => {
    let offered = false;
    const render = { offered: () => offered, start: vi.fn(), status: vi.fn(async () => ({ ok: true, text: 'Job 1234abcd: rendering, 3 of 6 frames.' })), cancel: vi.fn() };
    server = await startStudioMcp({ ...tools, render }, '1.0.0', { tools: async () => [search], call: vi.fn() });
    expect(await listed(server.url)).not.toContain('render_start');
    offered = true;
    expect(await listed(server.url)).toEqual(expect.arrayContaining(['render_start', 'render_status', 'render_cancel']));
    const said = (await (await rpc(server.url, { id: 2, method: 'tools/call', params: { name: 'render_status', arguments: { job: '1234abcd' } } })).json()) as { result: object };
    expect(said.result).toEqual({ content: [{ type: 'text', text: 'Job 1234abcd: rendering, 3 of 6 frames.' }], isError: false });
    expect(render.status).toHaveBeenCalledWith('1234abcd');
  });

  it('offers the browser’s tools beside the relayed servers only with a browser, and runs a call through it', async () => {
    server = await startStudioMcp(tools, '1.0.0', { tools: async () => [search], call: vi.fn() });
    expect((await listed(server.url)).filter((name) => name.startsWith('browse_'))).toEqual([]);
    const refused = (await (await rpc(server.url, { id: 2, method: 'tools/call', params: { name: 'browse_open', arguments: { url: 'https://x.com' } } })).json()) as { error?: object };
    expect(refused.error).toBeDefined();
    server.close();
    const run = vi.fn(async () => ({ ok: true, content: 'Opened https://x.com.', text: 'Opened https://x.com.' }));
    server = await startStudioMcp({ ...tools, browser: { run } }, '1.0.0', { tools: async () => [search], call: vi.fn() });
    expect(await listed(server.url)).toEqual(expect.arrayContaining(BROWSE_TOOLS));
    const said = (await (await rpc(server.url, { id: 3, method: 'tools/call', params: { name: 'browse_open', arguments: { url: 'https://x.com' } } })).json()) as { result: object };
    expect(said.result).toEqual({ content: [{ type: 'text', text: 'Opened https://x.com.' }], isError: false });
    expect(run).toHaveBeenCalledWith('browse_open', { url: 'https://x.com' });
  });

  it('runs a call, passing its progress on as events', async () => {
    const call = vi.fn(async (_t: unknown, _a: object, _signal: AbortSignal, progress?: (p: { progress: number; total?: number }) => void) => {
      progress?.({ progress: 1, total: 2 });
      return { content: [{ type: 'text' as const, text: 'two results' }] };
    });
    server = await startStudioMcp(tools, '1.0.0', { tools: async () => [search], call });
    const streamed = await rpc(`${server.url}/exa`, { id: 7, method: 'tools/call', params: { name: 'search', arguments: { q: 'cats' }, _meta: { progressToken: 'p1' } } });
    expect(streamed.headers.get('content-type')).toBe('text/event-stream');
    const events = (await streamed.text()).split('\n').filter((line) => line.startsWith('data: ')).map((line) => JSON.parse(line.slice(6)));
    expect(events).toEqual([
      { jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: 'p1', progress: 1, total: 2 } },
      { jsonrpc: '2.0', id: 7, result: { content: [{ type: 'text', text: 'two results' }] } },
    ]);
    expect(call.mock.calls[0]!.slice(0, 2)).toEqual([search, { q: 'cats' }]);
    expect(await (await rpc(`${server.url}/exa`, { id: 9, method: 'tools/call', params: { name: 'nothing' } })).json()).toMatchObject({ error: { code: -32602 } });
  });

  it('keeps a silent call’s stream open with a comment every 15 s', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      let finish!: () => void;
      const call = vi.fn(() => new Promise<{ content: never[] }>((done) => (finish = () => done({ content: [] }))));
      server = await startStudioMcp(tools, '1.0.0', { tools: async () => [search], call });
      const response = await rpc(`${server.url}/exa`, { id: 3, method: 'tools/call', params: { name: 'search', arguments: {} } });
      const reader = response.body!.getReader();
      await vi.waitFor(() => expect(call).toHaveBeenCalled());
      vi.advanceTimersByTime(KEEPALIVE_MS);
      expect(new TextDecoder().decode((await reader.read()).value)).toBe(': keepalive\n\n');
      finish();
      expect(new TextDecoder().decode((await reader.read()).value)).toContain('"id":3');
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers a call that outlives the agent’s limit as a job, and gives its result through wait', async () => {
    let finish!: () => void;
    const call = vi.fn(() => new Promise<{ content: { type: 'text'; text: string }[] }>((done) => (finish = () => done({ content: [{ type: 'text', text: 'the video' }] }))));
    // An agent that gives up after 10.08 s is answered 10 s before: here, at 80 ms.
    server = await startStudioMcp(tools, '1.0.0', { tools: async () => [search], call, limit: HANDOVER_MS + 80 });
    expect(await listed(server.url)).toContain('wait');
    const handed = (await (await rpc(`${server.url}/exa`, { id: 1, method: 'tools/call', params: { name: 'search', arguments: {} } }, { accept: 'application/json' })).json()) as {
      result: { content: { text: string }[]; isError?: boolean };
    };
    expect(handed.result.isError).toBeUndefined();
    const job = /job ([0-9a-f]{8})/.exec(handed.result.content[0]!.text)![1]!;
    const waited = (body: object) => rpc(server!.url, { id: 2, method: 'tools/call', params: { name: 'wait', arguments: body } }, { accept: 'application/json' }).then((r) => r.json());
    expect(await waited({ job })).toMatchObject({ result: { content: [{ text: expect.stringContaining(`job ${job}`) }] } });
    finish();
    expect(await waited({ job })).toMatchObject({ result: { content: [{ type: 'text', text: 'the video' }] } });
    expect(await waited({ job })).toMatchObject({ result: { isError: true } });
  });

  it('cancels only the call a cancellation names, on its own server', async () => {
    const signals: AbortSignal[] = [];
    const call = vi.fn((_t: unknown, _a: object, signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<never>((_, fail) => signal.addEventListener('abort', () => fail(new Error('cancelled'))));
    });
    const other = { ...search, server: 'other' };
    server = await startStudioMcp(tools, '1.0.0', { tools: async () => [search, other], call });
    const url = server.url;
    const running = rpc(`${url}/exa`, { id: 1, method: 'tools/call', params: { name: 'search', arguments: {} } }, { accept: 'application/json' });
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect((await rpc(`${url}/other`, { method: 'notifications/cancelled', params: { requestId: 1 } })).status).toBe(202);
    expect(signals[0]!.aborted).toBe(false);
    await rpc(`${url}/exa`, { method: 'notifications/cancelled', params: { requestId: 1 } });
    expect(signals[0]!.aborted).toBe(true);
    expect(await (await running).json()).toMatchObject({ id: 1, error: { message: 'cancelled' } });
  });
});

describe('the permission tool Claude Code asks through (ADR 0038)', () => {
  let server: StudioMcp | undefined;
  afterEach(() => server?.close());
  const rpc = (url: string, method: string, params: object = {}, accept = 'application/json') =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept }, body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }) });

  it('is served at its own path only when given, and lists only approve', async () => {
    const without = await startStudioMcp(tools, '1.0.0');
    expect((await rpc(`${without.url}/_permission`, 'tools/list')).status).toBe(404);
    without.close();
    server = await startStudioMcp(tools, '1.0.0', undefined, async () => ({ behavior: 'deny', message: 'no' }));
    const listed = (await (await rpc(`${server.url}/_permission`, 'tools/list')).json()) as { result: { tools: { name: string }[] } };
    expect(listed.result.tools.map((t) => t.name)).toEqual(['approve']);
    expect((await fetch(`${server.url}/_permission`, { method: 'POST', headers: { origin: 'https://example.com' }, body: '{}' })).status).toBe(404);
  });

  it('puts a command on a card and answers Claude Code with the person’s choice, as one text block', async () => {
    const cards: string[] = [];
    const choices: ApprovalAnswer[] = ['once', 'deny'];
    server = await startStudioMcp(tools, '1.0.0', undefined, async (asked) => {
      const decided = claudeApproval(asked, () => 'project');
      if (!('ask' in decided)) return decided.answer;
      cards.push(decided.ask.title);
      return decided.answer(choices.shift()!);
    });
    const call = async (input: object, accept?: string) => {
      const response = await rpc(`${server!.url}/_permission`, 'tools/call', { name: 'approve', arguments: { tool_name: 'Bash', input, tool_use_id: 't' } }, accept);
      const text = await response.text();
      const body = text.startsWith('{') ? JSON.parse(text) : JSON.parse(text.split('\n').find((line) => line.startsWith('data: '))!.slice(6));
      expect(body.result.content).toHaveLength(1);
      expect(body.result.structuredContent).toBeUndefined();
      return JSON.parse(body.result.content[0].text);
    };
    expect(await call({ command: 'git status', dangerouslyDisableSandbox: true }, 'application/json, text/event-stream')).toEqual({
      behavior: 'allow',
      updatedInput: { command: 'git status', dangerouslyDisableSandbox: true },
    });
    // Each command is its own card: allowed once, the same command is asked again.
    expect(await call({ command: 'git status', dangerouslyDisableSandbox: true })).toMatchObject({ behavior: 'deny' });
    expect(cards).toEqual(['Claude Code asks to run a command outside its sandbox', 'Claude Code asks to run a command outside its sandbox']);
  });

  it('refuses an edit in a protected path without a card', async () => {
    const ask = vi.fn();
    server = await startStudioMcp(tools, '1.0.0', undefined, async (asked) => {
      const decided = claudeApproval(asked, () => 'protected');
      return 'ask' in decided ? decided.answer(await ask(decided.ask)) : decided.answer;
    });
    const response = await rpc(`${server.url}/_permission`, 'tools/call', { name: 'approve', arguments: { tool_name: 'Edit', input: { file_path: '/p/.oms/agent.json' } } });
    const body = (await response.json()) as { result: { content: { text: string }[] } };
    expect(JSON.parse(body.result.content[0]!.text)).toMatchObject({ behavior: 'deny' });
    expect(ask).not.toHaveBeenCalled();
  });
});
