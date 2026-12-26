import ffmpegStatic from 'ffmpeg-static';
import { describe, expect, it, vi } from 'vitest';
import { type AgentEvent, type ChatItem, applyEvent, openQuestion } from '../../../shared/api';
import { KEEP_PICTURES, MAX_CALLS, answerUnanswered, turnCut } from '@motionhub/harness';
import { SUMMARY_TAG, compact, pruneStills, runTurn } from '../loop';
import type { Message, MessageParam } from '@motionhub/harness';
import type { ToolContext } from '../tools';

vi.mock('electron', () => ({}));

const reply = (content: Message['content'], stop: Message['stop_reason'] = 'end_turn', usage?: Record<string, number>) =>
  ({ id: 'msg', type: 'message', role: 'assistant', model: 'm', content, stop_reason: stop, usage }) as unknown as Message;

const use = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input }) as Message['content'][number];
const say = (text: string) => ({ type: 'text', text, citations: null }) as Message['content'][number];

/** The panel's items, as the Studio keeps them from a turn's events. */
const panel = (events: AgentEvent[]): ChatItem[] => events.reduce(applyEvent, []);

function setup(replies: Message[]) {
  const events: AgentEvent[] = [];
  const messages: MessageParam[] = [];
  const call = vi.fn(async (_m: MessageParam[], onText: (t: string) => void) => {
    const next = replies.shift();
    if (!next) throw new Error('no more replies');
    for (const block of next.content) if (block.type === 'text') onText(block.text);
    return next;
  });
  const tools: ToolContext = {
    dir: '/nowhere',
    build: vi.fn(),
    stage: vi.fn(),
    searchMotions: vi.fn().mockResolvedValue([]),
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
  const controller = new AbortController();
  const turn = {
    messages,
    content: 'Make a film',
    call,
    tools,
    emit: (e: AgentEvent) => events.push(e),
    save: vi.fn(),
    signal: controller.signal,
  };
  return { events, messages, call, turn, controller };
}

describe('runTurn', () => {
  it('runs the tools the model asks for and sends their results back, until it ends its turn', async () => {
    const { events, messages, call, turn } = setup([
      reply([say('Looking.'), use('t1', 'search_motions', { words: 'ocean' })], 'tool_use', { input_tokens: 900, cache_read_input_tokens: 4000, output_tokens: 60 }),
      reply([say('Done.')], 'end_turn', { input_tokens: 120, cache_read_input_tokens: 4900, cache_creation_input_tokens: 80, output_tokens: 15 }),
    ]);
    const outcome = await runTurn(turn, String);
    expect(call).toHaveBeenCalledTimes(2);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(messages[2]!.content).toEqual([{ type: 'tool_result', tool_use_id: 't1', content: 'No motion has any of those words. Search with none to list them all.' }]);
    // The turn's account: its two calls' tokens added up, and its time.
    // The Studio finishes the turn (workspace.ts): the loop sends no end of its own.
    expect(events.some((e) => e.type === 'end')).toBe(false);
    expect(outcome).toEqual({
      ok: true,
      notice: undefined,
      usage: { input: 1020, cacheRead: 8900, cacheWrite: 80, output: 75, reasoning: 0, calls: 2, seconds: expect.any(Number) },
    });
    expect(panel(events).map((i) => i.kind)).toEqual(['assistant', 'tool', 'assistant']);
  });

  it('answers every tool call even when the reply is cut off, so the conversation stays valid', async () => {
    const cut = (id: string) => reply([use(id, 'write_file', { path: 'film.tsx' })], 'max_tokens');
    const { events, messages, turn } = setup([cut('t1'), cut('t2')]);
    const outcome = await runTurn(turn, String);
    expect(messages.at(-1)!.content).toEqual([{ type: 'tool_result', tool_use_id: 't2', is_error: true, content: expect.stringMatching(/^Not run: /) }]);
    // Neither ran, so the panel shows no step, and the turn ends once a second reply is cut.
    expect(events.filter((e) => e.type === 'tool')).toEqual([]);
    expect(outcome).toMatchObject({ ok: false, notice: { text: 'The reply was cut off at its length limit.', error: true } });
  });

  it('stops after MAX_CALLS model calls', async () => {
    const replies = Array.from({ length: MAX_CALLS + 1 }, (_, i) => reply([use(`t${i}`, 'search_motions', {})], 'tool_use'));
    const { call, turn } = setup(replies);
    const outcome = await runTurn(turn, String);
    expect(call).toHaveBeenCalledTimes(MAX_CALLS);
    expect(outcome).toMatchObject({ ok: true, notice: { error: false } });
  });

  it('ends with the provider’s reason when a call fails', async () => {
    const { turn } = setup([]);
    expect(await runTurn(turn, () => 'The provider refused the key.')).toMatchObject({
      ok: false,
      notice: { text: 'The provider refused the key.', error: true },
      usage: { calls: 0 },
    });
  });

  it('answers the calls it did not run when the person stops it', async () => {
    const { messages, turn, controller } = setup([reply([use('t1', 'search_motions', {}), use('t2', 'search_motions', {})], 'tool_use')]);
    turn.tools.searchMotions = vi.fn(async () => {
      controller.abort();
      return [];
    });
    await runTurn(turn, String);
    const results = messages.at(-1)!.content as { tool_use_id: string; is_error?: boolean }[];
    expect(results.map((r) => [r.tool_use_id, r.is_error ?? false])).toEqual([
      ['t1', false],
      ['t2', true],
    ]);
  });
});

describe('ask_person', () => {
  it('shows the question with its answers and ends the turn without calling the model again', async () => {
    const { events, messages, call, turn } = setup([
      reply([use('q1', 'ask_person', { question: 'Which look?', options: ['Calm', 'Bold', 'Playful', 'Dark', 'Fifth'] })], 'tool_use'),
      reply([say('Never reached.')]),
    ]);
    await runTurn(turn, String);
    expect(call).toHaveBeenCalledTimes(1);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'tool', name: 'ask_person', ask: { question: 'Which look?', options: ['Calm', 'Bold', 'Playful', 'Dark'] } }),
    );
    expect(panel(events).at(-1)).toMatchObject({ kind: 'tool', ask: { question: 'Which look?' }, result: { ok: true } });
  });

  it('keeps the question open in the panel when the model says more after it, until the person answers', async () => {
    const { events, turn } = setup([
      reply([use('q1', 'ask_person', { question: 'Which look?', options: ['Calm', 'Bold'] }), say('I will wait for your choice.')], 'tool_use'),
    ]);
    await runTurn(turn, String);
    // The panel's items are what a reopened project reads back (.oms/agent.json).
    const items = JSON.parse(JSON.stringify(panel(events))) as ChatItem[];
    expect(items.map((i) => i.kind)).toEqual(['assistant', 'tool']);
    expect(openQuestion(items)).toMatchObject({ id: 'q1', ask: { question: 'Which look?' } });
    expect(openQuestion([...items, { kind: 'user', text: 'Calm', marks: [] }])).toBeUndefined();
  });

  it('leaves no question open when the turn was stopped as it asked', async () => {
    const { events, turn, controller } = setup([reply([use('q1', 'ask_person', { question: 'Which look?', options: ['Calm'] })], 'tool_use')]);
    turn.call.mockImplementationOnce(async () => {
      controller.abort();
      return reply([use('q1', 'ask_person', { question: 'Which look?', options: ['Calm'] })], 'tool_use');
    });
    await runTurn(turn, String);
    // A call not run is never shown, so no question is left to answer.
    expect(panel(events).some((i) => i.kind === 'tool')).toBe(false);
    expect(openQuestion(panel(events))).toBeUndefined();
  });

  it('goes on when the question does not read, so the model can ask again', async () => {
    const { call, turn } = setup([reply([use('q1', 'ask_person', { options: ['A'] })], 'tool_use'), reply([say('Sorry.')])]);
    await runTurn(turn, String);
    expect(call).toHaveBeenCalledTimes(2);
  });
});

describe('the step hook', () => {
  it('is called before each model call with the conversation, and what it returns is what is sent', async () => {
    const { messages, call, turn } = setup([reply([use('t1', 'search_motions', {})], 'tool_use'), reply([say('Done.')])]);
    const order: string[] = [];
    const sent: MessageParam[][] = [];
    call.mockImplementation(async (m: MessageParam[]) => {
      order.push('call');
      sent.push(m);
      return [reply([use('t1', 'search_motions', {})], 'tool_use'), reply([say('Done.')])][order.filter((o) => o === 'call').length - 1]!;
    });
    const step = vi.fn(async (conversation: MessageParam[]) => {
      order.push(`step ${conversation.length}`);
      return [{ role: 'user' as const, content: `sent ${conversation.length}` }];
    });
    await runTurn({ ...turn, step }, String);
    // Before each call, with the conversation as it stands; once more when the model ends its turn, which adds nothing.
    expect(order).toEqual(['step 1', 'call', 'step 3', 'call', 'step 4']);
    expect(sent.map((m) => m[0]!.content)).toEqual(['sent 1', 'sent 3']);
    // What it sent is not what the conversation keeps.
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  });

  it('goes on when the hook grows the conversation after the model ended its turn', async () => {
    const { messages, call, turn } = setup([reply([say('Done.')]), reply([say('Now blue, too.')])]);
    let steered = false;
    const step = async (conversation: MessageParam[]) => {
      if (conversation.length === 2 && !steered) {
        steered = true;
        conversation.push({ role: 'user', content: 'And make it blue.' });
      }
      return conversation;
    };
    await runTurn({ ...turn, step }, String);
    expect(call).toHaveBeenCalledTimes(2);
    expect(messages.map((m) => [m.role, typeof m.content === 'string' ? m.content : (m.content![0] as { text?: string }).text])).toEqual([
      ['user', 'Make a film'],
      ['assistant', 'Done.'],
      ['user', 'And make it blue.'],
      ['assistant', 'Now blue, too.'],
    ]);
  });
});

describe('context', () => {
  it('follows each model call with its prompt tokens, cached or not, and the window', async () => {
    const { events, turn } = setup([
      reply([use('t1', 'search_motions', {})], 'tool_use', { input_tokens: 900, cache_read_input_tokens: 4000, cache_creation_input_tokens: 100, output_tokens: 60 }),
      reply([say('Done.')], 'end_turn', { input_tokens: 120, cache_read_input_tokens: 5000, output_tokens: 15 }),
    ]);
    await runTurn({ ...turn, window: 200_000 }, String);
    expect(events.filter((e) => e.type === 'context')).toEqual([
      { type: 'context', used: 5000, window: 200_000 },
      { type: 'context', used: 5120, window: 200_000 },
    ]);
  });

  it('gives no window where the catalogue does not know the model', async () => {
    const { events, turn } = setup([reply([say('Done.')], 'end_turn', { input_tokens: 10 })]);
    await runTurn(turn, String);
    expect(events.filter((e) => e.type === 'context')).toEqual([{ type: 'context', used: 10 }]);
  });
});

describe('update_plan', () => {
  it('emits each plan whole with a revision rising from 1, answers in one line and shows no step of its own', async () => {
    const first = { title: 'A calm opener', steps: [{ text: 'Draw the title', status: 'active' }, { text: 'Check it', status: 'pending' }] };
    const second = { title: 'A calm opener', steps: [{ text: 'Draw the title', status: 'done' }, { text: 'Check it', status: 'active' }] };
    const { events, messages, turn } = setup([
      reply([use('p1', 'update_plan', first)], 'tool_use'),
      reply([use('p2', 'update_plan', second), use('s1', 'search_motions', {})], 'tool_use'),
      reply([use('p3', 'update_plan', { steps: [{ text: 'Odd', status: 'maybe' }] })], 'tool_use'),
      reply([say('Done.')]),
    ]);
    await runTurn(turn, String);
    expect(events.filter((e) => e.type === 'plan')).toEqual([
      { type: 'plan', plan: { ...first, revision: 1 } },
      { type: 'plan', plan: { ...second, revision: 2 } },
    ]);
    expect(messages[2]!.content).toEqual([
      { type: 'tool_result', tool_use_id: 'p1', content: 'The plan is shown to the person: 0 of 2 steps done.' },
    ]);
    // A plan that does not read goes back to the model as a failed result, and emits nothing.
    expect((messages[6]!.content as { is_error?: boolean }[])[0]!.is_error).toBe(true);
    expect(events.filter((e) => e.type === 'tool').map((e) => (e as { name: string }).name)).toEqual(['search_motions']);
  });

  it('is refused where no turn shows plans', async () => {
    const { runTool } = await import('../tools');
    const outcome = await runTool('update_plan', { steps: [{ text: 'A', status: 'active' }] }, setup([]).turn.tools);
    expect(outcome).toMatchObject({ ok: false, text: 'Plans are not shown here.' });
  });
});

describe('suggest_next', () => {
  it('nudges only the model once after a milestone, without another call or a panel change', async () => {
    const { events, messages, call, turn } = setup([
      reply([use('a', 'draft_skill', {})], 'tool_use'),
      reply([use('b', 'draft_skill', {})], 'tool_use'),
      reply([say('Ready.')]),
    ]);
    turn.tools.suggest = vi.fn();
    turn.tools.draftSkill = async () => 'Draft ready.';
    await runTurn(turn, String);
    expect(call).toHaveBeenCalledTimes(3);
    expect(messages[2]!.content).toMatchObject([{ content: expect.stringContaining('call suggest_next once') }]);
    expect(messages[4]!.content).toMatchObject([{ content: 'Draft ready.' }]);
    expect(events.filter(e => e.type === 'tool-result')).toMatchObject([{ text: 'Draft ready.' }, { text: 'Draft ready.' }]);
  });

  it('offers the person one line of the agent’s, answers without a step of its own, and refuses an empty one', async () => {
    const { events, messages, turn } = setup([
      reply([use('n1', 'suggest_next', { text: '  Make the title\n bigger ' })], 'tool_use'),
      reply([use('n2', 'suggest_next', { text: ' ' })], 'tool_use'),
      reply([say('Done.')]),
    ]);
    const suggest = vi.fn();
    turn.tools.suggest = suggest;
    await runTurn(turn, String);
    expect(suggest.mock.calls).toEqual([['Make the title bigger']]);
    expect(messages[2]!.content).toEqual([
      { type: 'tool_result', tool_use_id: 'n1', content: "The suggestion is in the person's message box. End with your short reply." },
    ]);
    expect((messages[4]!.content as { is_error?: boolean }[])[0]!.is_error).toBe(true);
    expect(events.filter((e) => e.type === 'tool')).toEqual([]);
  });

  it('is refused where no composer shows it', async () => {
    const { runTool } = await import('../tools');
    expect(await runTool('suggest_next', { text: 'Export it' }, setup([]).turn.tools)).toMatchObject({ ok: false, text: 'Suggestions are not shown here.' });
  });
});

describe('pruneStills', () => {
  const picture = (data: string) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } });
  /** A conversation of `count` stills, one a step, then the person's own picture with their words. */
  function stills(count: number): MessageParam[] {
    const messages: MessageParam[] = [{ role: 'user', content: [{ type: 'text', text: 'Make a film' }, picture('mine')] }];
    for (let i = 0; i < count; i++) {
      messages.push({ role: 'assistant', content: [{ type: 'tool_use', id: `s${i}`, name: 'still', input: { time: i / 2 } }] });
      messages.push({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: `s${i}`, content: [picture(`frame${i}`), { type: 'text', text: `The frame at ${(i / 2).toFixed(2)} s.` }] }],
      });
    }
    return messages;
  }
  const sentPictures = (messages: MessageParam[]) =>
    messages.flatMap((m) =>
      typeof m.content === 'string'
        ? []
        : (m.content ?? []).flatMap((b) => (b.type === 'tool_result' && Array.isArray(b.content) ? b.content : [])),
    );

  it('keeps the latest stills whole and sends each older one as a line naming it, leaving the conversation whole', () => {
    const messages = stills(10);
    const before = JSON.stringify(messages);
    const sent = pruneStills(messages);
    const parts = sentPictures(sent);
    expect(parts.filter((p) => p.type === 'image').map((p) => (p as ReturnType<typeof picture>).source.data)).toEqual(['frame7', 'frame8', 'frame9']);
    expect(KEEP_PICTURES).toBe(3);
    expect(parts[0]).toEqual({ type: 'text', text: '[The still at 0.00 s was here, left out to save room. Call still again to see it.]' });
    expect(parts[2]).toEqual({ type: 'text', text: '[The still at 0.50 s was here, left out to save room. Call still again to see it.]' });
    // Its caption stays beside it.
    expect(parts[1]).toEqual({ type: 'text', text: 'The frame at 0.00 s.' });
    // The person's own picture goes as it is, and the conversation (what the native session keeps) is untouched.
    expect((sent[0]!.content as { type: string }[])[1]!.type).toBe('image');
    expect(JSON.stringify(messages)).toBe(before);
  });

  it('sends the conversation as it is with no more stills than it keeps, and names a picture from another tool', () => {
    const few = stills(3);
    expect(pruneStills(few)).toBe(few);
    const messages = stills(4);
    (messages[1]!.content as { name: string }[])[0]!.name = 'study_reference';
    expect(sentPictures(pruneStills(messages))[0]).toEqual({
      type: 'text',
      text: '[A picture from study_reference was here, left out to save room. Call it again to see it.]',
    });
  });
});

describe('compaction', () => {
  const asked = (text: string): MessageParam => ({ role: 'user', content: [{ type: 'text', text }] });
  const answered = (text: string): MessageParam => ({ role: 'assistant', content: [say(text)] });
  const calling = (id: string): MessageParam => ({ role: 'assistant', content: [use(id, 'list_files', {})] });
  const result = (id: string, extra: { type: 'text'; text: string }[] = []): MessageParam => ({
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: id, content: 'film.tsx' }, ...extra],
  });
  /** Three turns, the second with a tool call and words steered in beside its result, and late words before the third. */
  const conversation = (): MessageParam[] => [
    asked('Make a film'), // 0: turn 1
    answered('Done.'),
    asked('Make it blue'), // 2: turn 2
    calling('t1'),
    result('t1', [{ type: 'text', text: 'and red' }]),
    answered('Blue and red.'),
    asked('too late'), // 6: late words, the start of turn 3's run
    asked('Now fade it in'),
    calling('t2'),
    result('t2'),
    answered('Faded.'),
  ];

  it('cuts at the start of a turn of the person’s, never between a tool call and its result', () => {
    const messages = conversation();
    expect(turnCut(messages, 1)).toEqual({ at: 6, kept: [] });
    expect(turnCut(messages, 2)).toEqual({ at: 2, kept: [] });
    // Nothing older than the turns kept: nothing to compact.
    expect(turnCut(messages, 3)).toBeUndefined();
    expect(turnCut([], 1)).toBeUndefined();
    // Wherever it cuts, every tool call kept has its result kept after it.
    for (const keep of [1, 2]) {
      const kept = messages.slice(turnCut(messages, keep)!.at);
      const uses = kept.flatMap((m) => (Array.isArray(m.content) ? m.content : []).flatMap((b) => (b.type === 'tool_use' ? [b.id] : [])));
      const results = kept.flatMap((m) => (Array.isArray(m.content) ? m.content : []).flatMap((b) => (b.type === 'tool_result' ? [b.tool_use_id] : [])));
      expect(results).toEqual(uses);
    }
  });

  it('puts a summary in the place of the older turns, keeping the latest as they were, and says what it took', async () => {
    const messages = conversation();
    const kept = messages.slice(6);
    const sent: MessageParam[][] = [];
    const call = vi.fn(async (m: MessageParam[]) => {
      sent.push(m);
      return reply([say('The film is blue and red.')], 'end_turn', { input_tokens: 900, output_tokens: 30 });
    });
    const done = await compact(messages, turnCut(messages, 1)!, call, new AbortController().signal, String);
    expect(done).toEqual({ ok: true, tokens: { input: 900, cacheRead: 0, cacheWrite: 0, output: 30, reasoning: 0 }, calls: 1 });
    // The model read the older turns and the ask for a summary, and nothing of what is kept.
    expect(sent[0]!.slice(0, 6)).toEqual(conversation().slice(0, 6));
    expect(JSON.stringify(sent[0]!.at(-1))).toContain('Write only the summary');
    expect(messages).toHaveLength(1 + kept.length);
    expect(messages.slice(1)).toEqual(kept);
    const summary = messages[0]!.content as { type: string; text: string }[];
    expect(summary[0]!.text.startsWith(SUMMARY_TAG)).toBe(true);
    expect(summary[0]!.text).toContain('The film is blue and red.');
    // Compacted again with nothing newer, there is nothing more to compact.
    expect(turnCut(messages, 1)).toBeUndefined();
  });

  it.each([
    ['the call fails', async () => Promise.reject(new Error('overloaded')), 'Failed: Error: overloaded', 0],
    ['the model calls a tool', async () => reply([use('t9', 'check', {})], 'tool_use'), 'The model did not write a summary.', 1],
    ['the model says nothing', async () => reply([say('  ')]), 'The model did not write a summary.', 1],
    ['the reply is cut off', async () => reply([say('Half a')], 'max_tokens'), 'The model did not write a summary.', 1],
  ])('leaves the conversation exactly as it was when %s', async (_name, answer, reason, calls) => {
    const messages = conversation();
    const done = await compact(messages, turnCut(messages, 1)!, vi.fn(answer) as never, new AbortController().signal, (e) => `Failed: ${String(e)}`);
    expect(done).toMatchObject({ ok: false, reason, calls });
    expect(messages).toEqual(conversation());
  });
});

describe('a tool call left without its result', () => {
  it('is answered before the turn is sent, at the start of the person’s message that follows', async () => {
    const { messages, call, turn } = setup([reply([say('Here is my view.')], 'end_turn')]);
    // The Studio closed while a command waited on its approval card; the person then sent twice.
    messages.push(
      { role: 'user', content: 'Look at the first scene' },
      { role: 'assistant', content: [say('Checking.'), use('s1', 'shell', { command: 'pip list' }), use('s2', 'check', {})] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 's1', content: 'ok' }] },
      { role: 'assistant', content: [use('s3', 'shell', { command: 'python -c 1' })] },
      { role: 'user', content: 'Any notes?' },
    );
    await runTurn(turn, String);
    expect(call).toHaveBeenCalledTimes(1);
    expect(messages[2]!.content).toEqual([
      { type: 'tool_result', tool_use_id: 's1', content: 'ok' },
      { type: 'tool_result', tool_use_id: 's2', is_error: true, content: 'No result was recorded: this may or may not have run. Check before you do it again.' },
    ]);
    expect(messages[4]!.content).toEqual([
      { type: 'tool_result', tool_use_id: 's3', is_error: true, content: 'No result was recorded: this may or may not have run. Check before you do it again.' },
      { type: 'text', text: 'Any notes?' },
    ]);
    expect(messages.slice(5).map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('is answered in a message of its own when the conversation ends on it', () => {
    const messages: MessageParam[] = [
      { role: 'user', content: 'Go' },
      { role: 'assistant', content: [use('s1', 'shell', { command: 'ls' })] },
    ];
    answerUnanswered(messages);
    expect(messages[2]).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 's1', is_error: true, content: 'No result was recorded: this may or may not have run. Check before you do it again.' }] });
    const whole = structuredClone(messages);
    answerUnanswered(messages);
    expect(messages).toEqual(whole);
  });
});
