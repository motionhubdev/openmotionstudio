import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AgentEvent, Approval, ApprovalAnswer } from '../../../shared/api';
import { CLAUDE_DENIED, CLAUDE_TOOLS, ClaudeAdapter, ClaudeSession, claudeApproval, claudeArgs, claudeSkillFile, resultNotice, writeClaudeSkill, translateClaude, type ClaudeReading } from '../claude';
import type { Place } from '../codex';
import { claudeEnv, launchesOf } from '../external';
import { agentPlugin } from '../../plugins/registry';
import { AGENTS_MD_BYTES, filmSkill, skillWithProject } from '../../film/film';
import { type StudioMcp, startStudioMcp } from '../studio-mcp';
import type { ToolContext } from '../tools';

vi.mock('electron', () => ({}));

const DEFAULTS = { model: '', effort: '', fallbackModel: '', budgetUsd: null };

describe('a Claude Code session', () => {
  it('starts with the Studio settings alone: no setting sources, only its MCP server, a fixed set of tools', () => {
    const args = claudeArgs('/p/.oms/claude-skill.md', 'http://127.0.0.1:5/mcp/x', { id: 'abc', resume: false }, DEFAULTS, [], ['/p/.oms', '/p/.git', '/p/motions/@acme']);
    const after = (flag: string) => args[args.indexOf(flag) + 1];
    for (const flag of ['--model', '--effort', '--fallback-model', '--max-budget-usd']) expect(args).not.toContain(flag);
    expect(args[0]).toBe('-p');
    expect(after('--input-format')).toBe('stream-json');
    expect(after('--output-format')).toBe('stream-json');
    expect(after('--setting-sources')).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(JSON.parse(after('--mcp-config')!)).toEqual({
      mcpServers: {
        open_motion_studio: { type: 'http', url: 'http://127.0.0.1:5/mcp/x' },
        open_motion_studio_permission: { type: 'http', url: 'http://127.0.0.1:5/mcp/x/_permission' },
      },
    });
    expect(after('--tools')).toBe('Read,Glob,Grep,Edit,Write,Bash,TodoWrite');
    expect(CLAUDE_TOOLS).not.toContain('WebFetch');
    expect(CLAUDE_TOOLS).not.toContain('WebSearch');
    // Reading and its to-do list run unasked; an edit or a command goes to the Studio's permission tool, in the default mode.
    expect(after('--allowedTools')).toBe('Read,Glob,Grep,TodoWrite,mcp__open_motion_studio');
    expect(after('--permission-mode')).toBe('default');
    expect(after('--permission-prompt-tool')).toBe('mcp__open_motion_studio_permission__approve');
    // Its sandbox, given inline since no settings file is read, writing nowhere the Studio keeps.
    expect(JSON.parse(after('--settings')!)).toEqual({
      sandbox: { enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: true, filesystem: { denyWrite: ['/p/.oms', '/p/.git', '/p/motions/@acme'] } },
    });
    // The skill is a file it reads at start, never text on the command line.
    expect(after('--append-system-prompt-file')).toBe('/p/.oms/claude-skill.md');
    expect(args).not.toContain('--append-system-prompt');
    expect(after('--session-id')).toBe('abc');
    expect(claudeArgs('s', 'u', { id: 'abc', resume: true }, DEFAULTS)).toContain('--resume');
  });

  it("gives the skill with the project's AGENTS.md after it as a file in .oms/, so no AGENTS.md reaches Windows' command-line limit", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'oms-claude-'));
    try {
      const after = async () => {
        const file = await writeClaudeSkill(dir, await skillWithProject(filmSkill(), dir, ''));
        const args = claudeArgs(file, 'http://127.0.0.1:5/mcp/x', { id: 'abc', resume: false }, DEFAULTS, ['exa']);
        return { args, file, prompt: await readFile(args[args.indexOf('--append-system-prompt-file') + 1]!, 'utf8') };
      };
      const first = await after();
      expect(first.file).toBe(claudeSkillFile(dir));
      expect(first.file).toBe(join(dir, '.oms', 'claude-skill.md'));
      expect(first.prompt).toBe(filmSkill());
      await writeFile(join(dir, 'AGENTS.md'), 'Use the brand blue.');
      const { prompt } = await after();
      expect(prompt.startsWith(filmSkill())).toBe(true);
      expect(prompt).toContain('<agents-md>\nUse the brand blue.\n</agents-md>');
      expect(existsSync(`${claudeSkillFile(dir)}.partial`)).toBe(false);
      // The longest AGENTS.md given, of prose with quotes: the command line, each argument quoted as Windows' would be
      // with claude.exe's path before them, holds only the file's path, far inside the limit.
      await writeFile(join(dir, 'AGENTS.md'), 'Set every title in the "Display" face. '.repeat(AGENTS_MD_BYTES / 20));
      const { args } = await after();
      const line = args.map((arg) => `"${arg.replaceAll('"', '\\"')}"`).join(' ');
      expect(line.length + 300).toBeLessThan(8_192);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('relays the person’s MCP servers through the Studio’s, by id, and allows their tools: the Studio asks before each call', () => {
    const args = claudeArgs('s', 'http://127.0.0.1:5/mcp/x', { id: 'abc', resume: false }, DEFAULTS, ['exa', 'my-tools']);
    const after = (flag: string) => args[args.indexOf(flag) + 1];
    expect(JSON.parse(after('--mcp-config')!).mcpServers).toEqual({
      open_motion_studio: { type: 'http', url: 'http://127.0.0.1:5/mcp/x' },
      open_motion_studio_permission: { type: 'http', url: 'http://127.0.0.1:5/mcp/x/_permission' },
      exa: { type: 'http', url: 'http://127.0.0.1:5/mcp/x/exa' },
      'my-tools': { type: 'http', url: 'http://127.0.0.1:5/mcp/x/my-tools' },
    });
    expect(after('--allowedTools')!.split(',')).toEqual(expect.arrayContaining(['mcp__exa', 'mcp__my-tools']));
    expect(args.join(' ')).not.toContain('Authorization');
  });

  it('starts on the model, effort, fallback and cap per turn the person chose', () => {
    const args = claudeArgs('s', 'u', { id: 'abc', resume: true }, { model: 'opus', effort: 'xhigh', fallbackModel: 'sonnet', budgetUsd: 0.5 });
    const after = (flag: string) => args[args.indexOf(flag) + 1];
    expect(after('--model')).toBe('opus');
    expect(after('--effort')).toBe('xhigh');
    expect(after('--fallback-model')).toBe('sonnet');
    expect(after('--max-budget-usd')).toBe('0.5');
    expect(after('--resume')).toBe('abc');
  });

  it('runs without what a Claude Code session it was started from would pass on', () => {
    expect(claudeEnv({ PATH: '/bin', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CODE_MESSAGING_TOKEN: 't', HOME: '/h' })).toEqual({
      PATH: '/bin',
      HOME: '/h',
      NO_PROXY: '127.0.0.1,localhost,::1',
      no_proxy: '127.0.0.1,localhost,::1',
    });
    expect(launchesOf(agentPlugin('claude')!, 'win32', 'C:/Users/me', {})[0]!.command).toMatch(/\.local.bin.claude\.exe$/);
  });

  it('reads its stream as the panel events, a Studio tool as the built-in agent would show it', () => {
    const reading: ClaudeReading = { said: false, tools: new Map(), plans: 0, calls: new Map() };
    const events = [
      { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Looking.' } } },
      {
        type: 'assistant',
        message: {
          content: [
            { type: 'text', text: 'Looking.' },
            { type: 'tool_use', id: 'a', name: 'Edit', input: { file_path: 'film.tsx' } },
            { type: 'tool_use', id: 'b', name: 'mcp__open_motion_studio__still', input: { time: 2 } },
            { type: 'tool_use', id: 'c', name: 'mcp__open_motion_studio__ask_person', input: { question: 'Calm or bold?', options: ['Calm'] } },
          ],
        },
      },
      {
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 'a', content: 'Edited.' },
            {
              type: 'tool_result',
              tool_use_id: 'b',
              content: [
                { type: 'text', text: 'At 2 s' },
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AA' } },
              ],
            },
            { type: 'tool_result', tool_use_id: 'z', content: 'not ours' },
          ],
        },
      },
      { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } },
    ].flatMap((event) => translateClaude(event, reading));
    expect(events).toEqual([
      { type: 'text', text: 'Looking.' },
      { type: 'tool', id: 'a', name: 'edit_file', summary: 'Editing film.tsx', at: undefined },
      { type: 'tool', id: 'b', name: 'still', summary: 'Looking at 2.0 s', at: 2 },
      { type: 'tool', id: 'c', name: 'ask_person', summary: 'Asking you', at: undefined, ask: { question: 'Calm or bold?', options: ['Calm'] } },
      { type: 'tool-result', id: 'a', ok: true, text: 'Edited.' },
      { type: 'tool-result', id: 'b', ok: true, text: 'At 2 s', image: 'data:image/jpeg;base64,AA' },
      { type: 'text', text: '\n\n' },
    ]);
  });

  it('is not offered Compress: its /compact would come through --disable-slash-commands', () => {
    const adapter = new ClaudeAdapter(agentPlugin('claude')!, { command: process.execPath, prefix: [] }, '/project');
    expect(adapter.caps).toEqual({ steer: true, compact: false });
    expect(claudeArgs('S', 'http://127.0.0.1:1/mcp', { id: 'x', resume: false }, DEFAULTS)).toContain('--disable-slash-commands');
  });

  it('says plainly when Claude Code is not signed in', () => {
    expect(resultNotice({ type: 'result', is_error: false })).toBeUndefined();
    expect(resultNotice({ type: 'result', is_error: true, result: 'Not logged in. Please run /login' })).toMatchObject({
      text: expect.stringMatching(/claude auth login/),
      need: 'sign-in',
    });
    expect(resultNotice({ type: 'result', is_error: true, result: 'Rate limited' })).toEqual({ text: 'Rate limited', error: true });
    // As Claude Code 2.1 ends a turn at its --max-budget-usd: no result, the reason in `errors`.
    expect(
      resultNotice({ type: 'result', is_error: true, subtype: 'error_max_budget_usd', errors: ['Reached maximum budget ($0.0001)'] })?.text,
    ).toBe('The turn stopped at its cap: Reached maximum budget ($0.0001). Raise or remove the cap per turn in Settings, under Assistants, then Claude Code, to go on.');
    expect(resultNotice({ type: 'result', is_error: true, subtype: 'error_max_budget_usd', errors: [] })?.need).toBe('cap');
    expect(resultNotice({ type: 'result', is_error: true, errors: ['Overloaded'] })).toEqual({ text: 'Overloaded', error: true });
  });

  it('runs turns one after another on one process, and ends it when Stop brings no result', async () => {
    const script = join(__dirname, 'fixtures', 'fake-claude.mjs');
    const session = new ClaudeSession({ command: process.execPath, prefix: [] }, __dirname, [script], 100);
    const events: AgentEvent[] = [];
    const first = await session.turn([{ type: 'text', text: 'hello' }], (e) => events.push(e), new AbortController().signal);
    // What the turn took, from its result.
    expect(first).toEqual({
      ok: true,
      notice: undefined,
      spent: { tokens: { input: 100, cacheRead: 1000, cacheWrite: 0, output: 20, reasoning: 0 }, calls: 1, model: 'claude-sonnet-5-5', costUsd: 0.01 },
    });
    expect(events).toContainEqual({ type: 'text', text: 'Turn 1: hello' });
    expect(events).toContainEqual({ type: 'tool-result', id: 't1', ok: true, text: 'export default' });
    const second = await session.turn([{ type: 'text', text: 'fail' }], () => undefined, new AbortController().signal);
    expect(second.ok).toBe(false);
    const stop = new AbortController();
    const hanging = session.turn([{ type: 'text', text: 'hang' }], () => undefined, stop.signal);
    stop.abort();
    // It answers no interrupt: the process is ended once the wait for a result is over, and the turn says Stopped.
    expect(await hanging).toMatchObject({ ok: false, notice: { text: 'Stopped.', error: false } });
    await session.ended;
    expect(session.steer([{ type: 'text', text: 'too late' }])).toBe(false);
  });

  it('takes a message sent mid-turn into the turn, whether Claude Code takes it in before its result or after', async () => {
    const script = join(__dirname, 'fixtures', 'fake-claude.mjs');
    const session = new ClaudeSession({ command: process.execPath, prefix: [] }, __dirname, [script]);
    const signal = new AbortController().signal;
    const until = async (seen: () => boolean) => {
      for (let i = 0; i < 200 && !seen(); i++) await new Promise((done) => setTimeout(done, 10));
    };
    try {
      expect(session.steer([{ type: 'text', text: 'too soon' }])).toBe(false);

      // Taken in before the turn's result: one turn, which answers it.
      const joined: AgentEvent[] = [];
      const slow = session.turn([{ type: 'text', text: 'slow' }], (e) => joined.push(e), signal);
      await until(() => joined.some((e) => e.type === 'tool'));
      expect(session.steer([{ type: 'text', text: 'and blue' }])).toBe(true);
      expect(await slow).toMatchObject({ ok: true, notice: undefined, spent: { calls: 1 } });
      expect(joined).toContainEqual({ type: 'text', text: 'Took in: and blue' });

      // Taken in after it: Claude Code runs it as a turn of its own, which the Studio's turn waits for.
      const ran: AgentEvent[] = [];
      const late = session.turn([{ type: 'text', text: 'late' }], (e) => ran.push(e), signal);
      await until(() => ran.some((e) => e.type === 'tool'));
      expect(session.steer([{ type: 'text', text: 'and red' }])).toBe(true);
      // Two results, one turn: their accounts added up.
      expect(await late).toMatchObject({ ok: true, notice: undefined, spent: { calls: 2, tokens: { input: 200, output: 40 }, costUsd: 0.02 } });
      expect(ran).toContainEqual({ type: 'text', text: 'Turn 3: and red' });

      // The next turn is its own: no result of the last one is left to end it early.
      const after: AgentEvent[] = [];
      expect(await session.turn([{ type: 'text', text: 'next' }], (e) => after.push(e), signal)).toMatchObject({ ok: true, notice: undefined, spent: { calls: 1 } });
      expect(after).toContainEqual({ type: 'text', text: 'Turn 4: next' });
      expect(session.steer([{ type: 'text', text: 'between turns' }])).toBe(false);
    } finally {
      session.close();
    }
  });
});

describe('what Claude Code asks leave for (ADR 0038)', () => {
  const place = (path: string): Place => (path.startsWith('/p/.oms/') || path.startsWith('/p/motions/@') ? 'protected' : path.startsWith('/p/') ? 'project' : 'outside');

  it('lets an edit in the project through, and refuses one in a protected path without a card', () => {
    expect(claudeApproval({ tool_name: 'Edit', input: { file_path: '/p/film.tsx', old_string: 'a', new_string: 'b' } }, place)).toEqual({
      answer: { behavior: 'allow', updatedInput: { file_path: '/p/film.tsx', old_string: 'a', new_string: 'b' } },
    });
    for (const path of ['/p/.oms/agent.json', '/p/motions/@acme/neon/MOTION.md']) {
      const decided = claudeApproval({ tool_name: 'Write', input: { file_path: path, content: 'x' } }, place);
      expect('ask' in decided).toBe(false);
      expect(decided.answer).toMatchObject({ behavior: 'deny' });
    }
  });

  it('puts an edit outside the project on a card, once, every such edit for the session, or deny', () => {
    const decided = claudeApproval({ tool_name: 'Write', input: { file_path: '/home/me/notes.md', content: 'x' } }, place);
    if (!('ask' in decided)) throw new Error('Not asked.');
    expect(decided.ask).toEqual({ title: 'Claude Code asks to change a file outside the project', detail: '/home/me/notes.md', scope: 'outside-edits', labels: { session: 'Allow changes outside the project for this session' } });
    expect(decided.answer('once')).toEqual({ behavior: 'allow', updatedInput: { file_path: '/home/me/notes.md', content: 'x' } });
    expect(decided.answer('deny')).toEqual({ behavior: 'deny', message: CLAUDE_DENIED });
  });

  it('asks before a command, once, every command for the session, or deny: one reaching the Studio runs outside a sandbox', () => {
    expect(claudeApproval({ tool_name: 'Bash', input: { command: 'gh repo clone acme/site' } }, place)).toMatchObject({ answer: { behavior: 'deny', message: expect.stringContaining('get_repository') } });
    for (const input of [{ command: 'npm run build', description: 'Build it', dangerouslyDisableSandbox: true }, { command: 'rm tmp.txt' }]) {
      const decided = claudeApproval({ tool_name: 'Bash', input }, place);
      if (!('ask' in decided)) throw new Error('Not asked.');
      expect(decided.ask).toMatchObject({ scope: 'commands', labels: { session: 'Allow all commands for this session' } });
      expect(decided.answer('once')).toEqual({ behavior: 'allow', updatedInput: input });
      expect(decided.answer('session')).toEqual({ behavior: 'allow', updatedInput: input });
      expect(decided.answer('deny')).toEqual({ behavior: 'deny', message: CLAUDE_DENIED });
    }
    const outside = claudeApproval({ tool_name: 'Bash', input: { command: 'npm run build', description: 'Build it', dangerouslyDisableSandbox: true } }, place);
    expect('ask' in outside && outside.ask).toEqual({
      title: 'Claude Code asks to run a command outside its sandbox',
      detail: 'npm run build\n# Build it',
      reason: 'Outside the sandbox it could change any of your files and reach the web and programs on this computer, such as Blender, which runs any Python sent to it.',
      scope: 'commands',
      labels: { session: 'Allow all commands for this session' },
    });
  });

  it('offers each other card’s scope for the session: changes outside the project, or that one tool', () => {
    const write = claudeApproval({ tool_name: 'Write', input: { file_path: '/home/me/notes.md', content: 'x' } }, place);
    expect('ask' in write && write.ask).toMatchObject({ scope: 'outside-edits', labels: { session: 'Allow changes outside the project for this session' } });
    const fetch = claudeApproval({ tool_name: 'WebFetch', input: { url: 'https://x' } }, place);
    expect('ask' in fetch && fetch.ask).toMatchObject({ scope: 'tool:WebFetch', labels: { session: 'Allow this tool for this session' } });
  });

  it('lets the Studio’s tools and a relayed server’s through: the Studio asks about a relayed call itself', () => {
    expect(claudeApproval({ tool_name: 'mcp__open_motion_studio__check', input: {} }, place)).toMatchObject({ answer: { behavior: 'allow' } });
    expect(claudeApproval({ tool_name: 'mcp__exa__search', input: {} }, place, ['exa'])).toMatchObject({ answer: { behavior: 'allow' } });
    expect('ask' in claudeApproval({ tool_name: 'WebFetch', input: { url: 'https://x' } }, place)).toBe(true);
  });
});

/**
 * Claude Code driven through recorded transcripts (fixtures/claude-*.jsonl, replayed by replay-claude.mjs): the
 * Studio's real session, its real MCP server and permission path, wired as workspace.ts wires them for a turn.
 */
describe('Claude Code, replayed from its transcripts', () => {
  const fixtures = join(__dirname, 'fixtures');
  const place = (path: string): Place => (path.startsWith('/project/.oms/') ? 'protected' : path.startsWith('/project/') ? 'project' : 'outside');
  const tools = { dir: '/project' } as ToolContext;
  type Logged = { studio?: unknown; call?: string; status?: number; response?: unknown; signal?: string };
  type Step = { studio?: unknown; call?: string; request?: unknown; response?: unknown };

  /** One recorded transcript, played against a ClaudeSession; the person answers each card from `choices`. */
  async function replay(name: string, choices: ApprovalAnswer[] = []) {
    const dir = await mkdtemp(join(tmpdir(), 'oms-claude-replay-'));
    const log = join(dir, 'log.jsonl');
    await writeFile(log, '');
    const transcript = join(fixtures, `${name}.jsonl`);
    const steps = (await readFile(transcript, 'utf8'))
      .split('\n')
      .filter((line) => line.trim() && !line.startsWith('//'))
      .map((line) => JSON.parse(line) as Step);
    const events: AgentEvent[] = [];
    const emit = (event: AgentEvent) => events.push(event);
    let cards = 0;
    // As workspace.ts answers Claude Code's permission tool: at once, or on a card through the running turn's asker.
    const server: StudioMcp = await startStudioMcp(tools, '1.0.0', undefined, async (asked) => {
      const decided = claudeApproval(asked, place);
      if (!('ask' in decided)) return decided.answer;
      const approval: Approval = { id: `card-${++cards}`, ...decided.ask };
      emit({ type: 'approval', approval });
      const choice = choices.shift()!;
      emit({ type: 'approval-done', id: approval.id, answer: choice });
      return decided.answer(choice);
    });
    const args = claudeArgs('THE SKILL', server.url, { id: 'c0ffee00-0000-4000-8000-000000000001', resume: false }, DEFAULTS);
    const session = new ClaudeSession({ command: process.execPath, prefix: [join(fixtures, 'replay-claude.mjs'), transcript, log] }, dir, args);
    const logged = async () =>
      (await readFile(log, 'utf8'))
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Logged);
    const close = async () => {
      session.close();
      await session.ended;
      server.close();
      await rm(dir, { recursive: true, force: true });
    };
    return { session, events, emit, steps, logged, close };
  }

  /** What the Studio sent and answered, by the log, is what the transcript recorded, in its order. */
  function expectTheStudiosSide(steps: Step[], logged: Logged[]) {
    const recorded = steps.flatMap((step): Logged[] =>
      step.studio ? [{ studio: step.studio }] : step.call ? [{ call: step.call, status: 200, response: step.response }] : [],
    );
    expect(logged.filter((entry) => !entry.signal)).toEqual(recorded);
  }

  const run = (text: string) => [{ type: 'text' as const, text }];

  it('plays a plain turn: its text, a tool call and its result, and the turn’s account', async () => {
    const played = await replay('claude-plain-turn');
    try {
      const outcome = await played.session.turn(run('Make the title bigger.'), played.emit, new AbortController().signal);
      expect(outcome).toEqual({
        ok: true,
        notice: undefined,
        spent: { tokens: { input: 12, cacheRead: 14336, cacheWrite: 2048, output: 210, reasoning: 0 }, calls: 2, model: 'claude-sonnet-5-5', costUsd: 0.0342 },
      });
      expect(played.events).toEqual([
        { type: 'text', text: "I'll make " },
        { type: 'text', text: 'the title bigger.' },
        { type: 'tool', id: 'toolu_01', name: 'edit_file', summary: 'Editing /project/film.tsx', at: undefined },
        {
          type: 'tool-result',
          id: 'toolu_01',
          ok: true,
          text: "The file /project/film.tsx has been updated. Here's the result of running `cat -n` on a snippet of the edited file:\n    12\t<Title fontSize={96}>",
        },
        { type: 'text', text: '\n\n' },
        { type: 'text', text: 'Done: the title ' },
        { type: 'text', text: 'is 96 px now.' },
      ]);
      // The person's message as one stream-json line, and the edit in the project let through without a card.
      expectTheStudiosSide(played.steps, await played.logged());
    } finally {
      await played.close();
    }
  });

  it('plays its to-do list as the plan, its own compaction as a divider, and how full the context ends', async () => {
    const played = await replay('claude-plan-and-compaction');
    try {
      const outcome = await played.session.turn(run('Make the title bigger.'), played.emit, new AbortController().signal);
      expect(outcome).toMatchObject({ ok: true, notice: undefined, spent: { calls: 3, costUsd: 0.1205 } });
      expect(played.events).toEqual([
        {
          type: 'plan',
          plan: {
            steps: [
              { text: 'Read the film', status: 'active' },
              { text: 'Make the title bigger', status: 'pending' },
            ],
            revision: 1,
          },
        },
        { type: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' },
        {
          type: 'plan',
          plan: {
            steps: [
              { text: 'Read the film', status: 'done' },
              { text: 'Make the title bigger', status: 'active' },
            ],
            revision: 2,
          },
        },
        { type: 'text', text: 'Reading the film now.' },
        // The last call's input with the cache, not the turn's sum; the window from the result's modelUsage.
        { type: 'context', used: 21183, window: 200000 },
      ]);
      // TodoWrite runs unasked: no card, no call to the permission tool, no tool line.
      expectTheStudiosSide(played.steps, await played.logged());
    } finally {
      await played.close();
    }
  });

  it('plays a question with text after it: the question keeps its ask, and the turn ends well', async () => {
    const played = await replay('claude-question');
    try {
      const outcome = await played.session.turn(run('Make an intro for the launch.'), played.emit, new AbortController().signal);
      expect(outcome).toMatchObject({ ok: true, notice: undefined, spent: { calls: 2, costUsd: 0.0121 } });
      const shown = 'The question is shown to the person. Their answer comes as their next message; end your turn now.';
      expect(played.events).toEqual([
        { type: 'text', text: 'Before I start: ' },
        { type: 'tool', id: 'toolu_01', name: 'ask_person', summary: 'Asking you', at: undefined, ask: { question: 'Calm or bold?', options: ['Calm', 'Bold'] } },
        { type: 'tool-result', id: 'toolu_01', ok: true, text: shown },
        { type: 'text', text: '\n\n' },
        { type: 'text', text: "I'll wait for " },
        { type: 'text', text: 'your answer.' },
      ]);
      expect(played.events.some((e) => e.type === 'approval')).toBe(false);
      expectTheStudiosSide(played.steps, await played.logged());
    } finally {
      await played.close();
    }
  });

  it('plays an approval allowed once and one denied, each on its card', async () => {
    const played = await replay('claude-approvals', ['once', 'deny']);
    try {
      const outcome = await played.session.turn(run('Save the notes to my home folder, then build.'), played.emit, new AbortController().signal);
      expect(outcome).toMatchObject({ ok: true, notice: undefined, spent: { calls: 3 } });
      const cards = played.events.filter((e) => e.type === 'approval' || e.type === 'approval-done');
      expect(cards).toEqual([
        { type: 'approval', approval: { id: 'card-1', title: 'Claude Code asks to change a file outside the project', detail: '/home/me/notes.md', scope: 'outside-edits', labels: { session: 'Allow changes outside the project for this session' } } },
        { type: 'approval-done', id: 'card-1', answer: 'once' },
        {
          type: 'approval',
          approval: {
            id: 'card-2',
            title: 'Claude Code asks to run a command outside its sandbox',
            detail: 'npm run build\n# Build the project',
            reason: 'Outside the sandbox it could change any of your files and reach the web and programs on this computer, such as Blender, which runs any Python sent to it.',
            scope: 'commands',
            labels: { session: 'Allow all commands for this session' },
          },
        },
        { type: 'approval-done', id: 'card-2', answer: 'deny' },
      ]);
      // Each card is answered before Claude Code writes its tool's result.
      const at = (match: (e: AgentEvent) => boolean) => played.events.findIndex(match);
      expect(at((e) => e.type === 'approval-done' && e.id === 'card-1')).toBeLessThan(at((e) => e.type === 'tool-result' && e.id === 'toolu_01'));
      expect(at((e) => e.type === 'approval-done' && e.id === 'card-2')).toBeLessThan(at((e) => e.type === 'tool-result' && e.id === 'toolu_02'));
      expect(played.events.filter((e) => e.type !== 'approval' && e.type !== 'approval-done')).toEqual([
        { type: 'tool', id: 'toolu_01', name: 'write_file', summary: 'Writing /home/me/notes.md', at: undefined },
        { type: 'tool-result', id: 'toolu_01', ok: true, text: 'File created successfully at: /home/me/notes.md' },
        { type: 'tool', id: 'toolu_02', name: 'run_command', summary: 'Running npm run build', at: undefined },
        { type: 'tool-result', id: 'toolu_02', ok: false, text: CLAUDE_DENIED },
        { type: 'text', text: 'I saved the notes; ' },
        { type: 'text', text: 'the build was not allowed.' },
      ]);
      // Claude Code got `allow` with its input for "once", and `deny` with the Studio's words for "deny".
      expectTheStudiosSide(played.steps, await played.logged());
      // "session" is never offered to Claude Code; were it answered, it would allow this one call, and the same call is asked again.
      const write = { tool_name: 'Write', input: { file_path: '/home/me/notes.md', content: '# Launch film\n' } };
      const decided = claudeApproval(write, place);
      if (!('ask' in decided)) throw new Error('Not asked.');
      expect(decided.answer('session')).toEqual({ behavior: 'allow', updatedInput: write.input });
      expect('ask' in claudeApproval(write, place)).toBe(true);
    } finally {
      await played.close();
    }
  });

  it('plays Stop while a tool runs: an interrupt ends the turn with its result, Stopped., and the process goes on', async () => {
    const played = await replay('claude-stop');
    try {
      // A first turn ends with its result, which says the model's window; its call is not counted again below.
      expect(await played.session.turn(run('Is the film there?'), played.emit, new AbortController().signal)).toMatchObject({
        ok: true,
        spent: { tokens: { input: 5, cacheRead: 12000, cacheWrite: 900, output: 20 }, calls: 1, costUsd: 0.0081 },
      });
      expect(played.events.at(-1)).toEqual({ type: 'context', used: 12905, window: 200000 });
      played.events.length = 0;
      const stop = new AbortController();
      const turn = played.session.turn(run('Run the slow check.'), played.emit, stop.signal);
      for (let i = 0; i < 200 && !played.events.some((e) => e.type === 'tool'); i++) await new Promise((done) => setTimeout(done, 10));
      expect(played.events.at(-1)).toEqual({ type: 'tool', id: 'toolu_01', name: 'run_command', summary: 'Running node scripts/slow-check.mjs', at: undefined });
      stop.abort();
      // Stopped by the person: not an error, though the result says error_during_execution. Its account is the
      // result's, cost included, and its call is not counted twice from the stream.
      expect(await turn).toEqual({
        ok: false,
        notice: { text: 'Stopped.', error: false },
        spent: { tokens: { input: 3, cacheRead: 12905, cacheWrite: 1200, output: 40, reasoning: 0 }, calls: 1, model: 'claude-sonnet-5-5', costUsd: 0.0064 },
      });
      expect(played.events.slice(-2)).toEqual([
        { type: 'tool-result', id: 'toolu_01', ok: false, text: '[Request interrupted by user for tool use]' },
        { type: 'context', used: 14108, window: 200000 },
      ]);
      // The process was not ended: the next message goes to the same session.
      expect(await played.session.turn(run('Still there?'), played.emit, new AbortController().signal)).toMatchObject({
        ok: true,
        spent: { calls: 1, costUsd: 0.0012 },
      });
      const logged = await played.logged();
      expect(logged.some((entry) => entry.signal)).toBe(false);
      expectTheStudiosSide(played.steps, logged);
    } finally {
      await played.close();
    }
  });
  it('plays Stop with a steered message not yet taken in: the turn ends at its result and the process is ended', async () => {
    const played = await replay('claude-stop-steered');
    try {
      const stop = new AbortController();
      const turn = played.session.turn(run('Draw the title.'), played.emit, stop.signal);
      for (let i = 0; i < 200 && !played.events.some((e) => e.type === 'text'); i++) await new Promise((done) => setTimeout(done, 10));
      expect(played.session.steer(run('Make it red.'))).toBe(true);
      // Written before the interrupt, as the transcript has them.
      await new Promise((done) => setTimeout(done, 50));
      stop.abort();
      expect(await turn).toMatchObject({ ok: false, notice: { text: 'Stopped.', error: false }, spent: { calls: 1, costUsd: 0.002 } });
      // The steered message would run as a turn of its own, outside any: the process is ended, and the next message
      // resumes the session in a new one (ClaudeAdapter).
      await played.session.ended;
      expect(played.session.steer(run('too late'))).toBe(false);
      const logged = await played.logged();
      if (process.platform !== 'win32') expect(logged.at(-1)).toEqual({ signal: 'SIGTERM' });
      expectTheStudiosSide(played.steps, logged);
    } finally {
      await played.close();
    }
  });
});

/**
 * A session Claude Code no longer has (fixtures/claude-lost-session.jsonl): the adapter, as workspace.ts opens it with
 * the panel's earlier turns, starts a new session in the same turn and gives it the handoff before the person's words.
 */
describe('Claude Code’s lost session, replayed', () => {
  const fixtures = join(__dirname, 'fixtures');
  const HANDOFF = '<handoff>\nWhat the Studio keeps.\n</handoff>';

  async function opened(name: string, thread: string) {
    const dir = await mkdtemp(join(tmpdir(), 'oms-claude-lost-'));
    const log = join(dir, 'log.jsonl');
    await writeFile(log, '');
    // The stand-in, started as `node replay-claude.mjs <transcript> <log> …`, for `auth status` and each session.
    const launch = { command: process.execPath, prefix: [join(fixtures, 'replay-claude.mjs'), join(fixtures, `${name}.jsonl`), log] };
    const adapter = new ClaudeAdapter(agentPlugin('claude')!, launch, dir);
    const events: AgentEvent[] = [];
    const handoff = vi.fn(async () => HANDOFF);
    const got = await adapter.open({
      thread,
      skill: async () => 'THE SKILL',
      studioUrl: 'http://127.0.0.1:5/mcp/x',
      relayed: [],
      settings: DEFAULTS,
      emit: (event) => events.push(event),
      handoff,
    });
    const logged = async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line) as { studio?: unknown });
    const close = async () => {
      // The stand-in's process runs in `dir`: Windows removes the folder only once it has exited.
      const live = (adapter as unknown as { session?: ClaudeSession }).session;
      adapter.close();
      await live?.ended;
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    };
    return { adapter, events, handoff, got, logged, close };
  }

  it('starts a new session when the resume fails, with the handoff before the message and a recovered marker', async () => {
    const lost = 'c0ffee00-0000-4000-8000-00000000dead';
    const run = await opened('claude-lost-session', lost);
    try {
      expect(run.got).toBe(lost);
      const outcome = await run.adapter.turn([{ type: 'text', text: 'Make the title bigger.' }], (e) => run.events.push(e), new AbortController().signal);
      expect(outcome).toMatchObject({ ok: true, notice: undefined, spent: { costUsd: 0.0051 } });
      // The new session's id, for `.oms/agent.json`: not the lost one.
      expect(outcome.thread).toMatch(/^[0-9a-f-]{36}$/);
      expect(outcome.thread).not.toBe(lost);
      expect(run.events).toEqual([
        { type: 'marker', marker: 'recovered', text: 'Claude Code started a new session; it was given the film, the latest request and the plan.' },
        { type: 'text', text: 'Picking up from film.md.' },
      ]);
      // What the new session read: the handoff, then the person's words, as one stream-json message.
      expect(await run.logged()).toEqual([
        { studio: { type: 'user', message: { role: 'user', content: [{ type: 'text', text: HANDOFF }, { type: 'text', text: 'Make the title bigger.' }] } } },
      ]);
      expect(run.handoff).toHaveBeenCalledTimes(1);
    } finally {
      await run.close();
    }
  });

  it('gives a resumed session no handoff and no marker', async () => {
    const run = await opened('claude-plan-and-compaction', 'c0ffee00-0000-4000-8000-000000000001');
    try {
      const outcome = await run.adapter.turn([{ type: 'text', text: 'Make the title bigger.' }], (e) => run.events.push(e), new AbortController().signal);
      expect(outcome).toMatchObject({ ok: true, notice: undefined });
      expect(outcome.thread).toBeUndefined();
      expect(run.events.some((e) => e.type === 'marker' && e.marker !== 'compacted')).toBe(false);
      expect(run.handoff).not.toHaveBeenCalled();
      expect((await run.logged()).filter((l) => l.studio)).toEqual([{ studio: { type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'Make the title bigger.' }] } } }]);
    } finally {
      await run.close();
    }
  });
});
