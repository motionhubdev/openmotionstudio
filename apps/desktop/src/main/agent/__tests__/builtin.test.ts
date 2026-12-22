import { describe, expect, it, vi } from 'vitest';
import type { AgentEvent } from '../../../shared/api';
import { BuiltInAdapter, type BuiltInOpening } from '../builtin';
import type { Message, MessageParam } from '@motionhub/harness';
import type { ToolContext } from '../tools';

vi.mock('electron', () => ({}));

const reply = (content: unknown[], stop: Message['stop_reason'] = 'end_turn') =>
  ({ id: 'msg', type: 'message', role: 'assistant', model: 'm', content, stop_reason: stop, usage: { input_tokens: 10 } }) as unknown as Message;
const use = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input });
const say = (text: string) => ({ type: 'text', text, citations: null });
const words = (text: string) => [{ type: 'text' as const, text }];

/** An adapter opened on a fresh conversation, whose model answers `replies` in order, each call seeing `during` first. */
function opened(replies: Message[], during: (calls: number, adapter: BuiltInAdapter) => void = () => {}) {
  const adapter = new BuiltInAdapter();
  const messages: MessageParam[] = [];
  const saved: string[] = [];
  const sent: MessageParam[][] = [];
  const call = vi.fn(async (m: MessageParam[]) => {
    sent.push(structuredClone(m));
    during(sent.length, adapter);
    const next = replies.shift();
    if (!next) throw new Error('no more replies');
    return next;
  });
  const tools = { dir: '/nowhere', searchMotions: vi.fn().mockResolvedValue([]) } as unknown as ToolContext;
  const opening: BuiltInOpening = {
    messages,
    call,
    tools,
    save: vi.fn(async (m: MessageParam[]) => void saved.push(JSON.stringify(m))),
    model: 'm',
    failure: String,
  };
  adapter.open(opening);
  return { adapter, messages, saved, sent, call };
}

const run = (adapter: BuiltInAdapter, controller = new AbortController()) => {
  const events: AgentEvent[] = [];
  return { events, done: adapter.turn(words('Make a film'), (e) => events.push(e), controller.signal) };
};

describe('the built-in agent’s steer', () => {
  it('says it steers, and takes nothing while no turn runs', () => {
    const adapter = new BuiltInAdapter();
    expect(adapter.caps.steer).toBe(true);
    expect(adapter.steer(words('Too early'))).toBe(false);
  });

  it('joins words sent mid-turn at the next step, after the tools’ results, and keeps them', async () => {
    const { adapter, messages, saved, sent } = opened(
      [reply([use('t1', 'search_motions', {})], 'tool_use'), reply([say('Blue it is.')])],
      (calls, a) => {
        if (calls === 1) expect(a.steer(words('Make it blue.'))).toBe(true);
      },
    );
    const { done } = run(adapter);
    expect(await done).toMatchObject({ ok: true, spent: { calls: 2, model: 'm' } });
    // The model saw them on its next call, after the result it asked for.
    expect(sent[1]!.at(-1)!.content).toEqual([
      { type: 'tool_result', tool_use_id: 't1', content: 'No motion has any of those words. Search with none to list them all.' },
      { type: 'text', text: 'Make it blue.' },
    ]);
    // Kept in the conversation (.oms/native-session.json) as they were sent.
    expect(JSON.parse(saved.at(-1)!)).toEqual(messages);
    expect(saved.some((s) => s.includes('Make it blue.'))).toBe(true);
  });

  it('answers words sent while the model wrote its last answer before the turn ends', async () => {
    const { adapter, messages, call } = opened([reply([say('Done.')]), reply([say('And blue.')])], (calls, a) => {
      if (calls === 1) a.steer(words('Make it blue.'));
    });
    await run(adapter).done;
    expect(call).toHaveBeenCalledTimes(2);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(messages[2]!.content).toEqual(words('Make it blue.'));
  });

  it('keeps words that came as the person stopped the turn, unanswered, and takes no more once it ends', async () => {
    const controller = new AbortController();
    const { adapter, messages, saved, call } = opened([reply([say('Done.')])], (calls, a) => {
      a.steer(words('Wait.'));
      controller.abort();
    });
    const outcome = await run(adapter, controller).done;
    expect(call).toHaveBeenCalledTimes(1);
    expect(outcome.ok).toBe(false);
    expect(messages.at(-1)).toEqual({ role: 'user', content: words('Wait.') });
    expect(JSON.parse(saved.at(-1)!)).toEqual(messages);
    expect(adapter.steer(words('After.'))).toBe(false);
  });
});

describe('the built-in agent’s compaction', () => {
  const summary = reply([say('Earlier: a film was made.')]);
  /** An adapter on a conversation of one finished turn, its model's window 1,000 tokens, answering `replies` in order. */
  function compacting(replies: Message[], window: number | null = 1000) {
    const messages: MessageParam[] = [
      { role: 'user', content: words('Make a film') },
      { role: 'assistant', content: [say('Made.')] },
    ] as MessageParam[];
    const saved: MessageParam[][] = [];
    const sent: MessageParam[][] = [];
    const call = vi.fn(async (m: MessageParam[]) => {
      sent.push(structuredClone(m));
      const next = replies.shift();
      if (!next) throw new Error('no more replies');
      return next;
    });
    const adapter = new BuiltInAdapter();
    const save = vi.fn(async (m: MessageParam[]) => void saved.push(structuredClone(m)));
    adapter.open({ messages, call, tools: { dir: '/nowhere' } as unknown as ToolContext, save, model: 'm', failure: (e) => `Failed: ${String(e)}`, window: window ?? undefined });
    const turn = async (text: string) => {
      const events: AgentEvent[] = [];
      const outcome = await adapter.turn(words(text), (e) => events.push(e), new AbortController().signal);
      return { events, outcome };
    };
    return { adapter, messages, saved, sent, call, save, turn };
  }
  /** A reply whose call read `used` tokens. */
  const reading = (used: number, text = 'Done.') => ({ ...reply([say(text)]), usage: { input_tokens: used, output_tokens: 5 } }) as unknown as Message;
  const marker = { type: 'marker', marker: 'compacted', text: 'The conversation was compacted to fit the model’s context.' };

  it('says it compacts on request', () => {
    expect(new BuiltInAdapter().caps).toEqual({ steer: true, compact: true });
  });

  it('compacts at the start of the turn after one that filled three quarters of the window, keeping the latest turn and the new message', async () => {
    const { messages, saved, sent, turn } = compacting([reading(750), { ...summary, usage: { input_tokens: 700, output_tokens: 20 } } as unknown as Message, reading(300, 'Faded.')]);
    await turn('Make it blue');
    const { events, outcome } = await turn('Now fade it in');
    // The summary call read the turn before the latest, and nothing of what is kept.
    expect(sent[1]!.slice(0, 2)).toEqual([
      { role: 'user', content: words('Make a film') },
      { role: 'assistant', content: [say('Made.')] },
    ]);
    // The model went on from the summary, the latest finished turn and the message, as they were.
    expect(sent[2]!.slice(1)).toEqual([
      { role: 'user', content: words('Make it blue') },
      { role: 'assistant', content: [say('Done.')] },
      { role: 'user', content: words('Now fade it in') },
    ]);
    expect(JSON.stringify(sent[2]![0])).toContain('Earlier: a film was made.');
    // Saved as the model reads it, the summary in the place of the older turn.
    expect(saved.at(-1)).toEqual(messages);
    expect(messages).toHaveLength(5);
    // One divider, before the turn's own work; the summary call counts in the turn's usage.
    expect(events.filter((e) => e.type === 'marker')).toEqual([marker]);
    expect(outcome).toMatchObject({ ok: true, notice: undefined, spent: { calls: 2, tokens: { input: 1000, output: 25 } } });
  });

  it.each([
    ['below three quarters of the window', 749, 1000],
    ['with no window from the catalogue', 1_000_000, null],
  ])('does not compact %s', async (_name, used, window) => {
    const { sent, turn, messages } = compacting([reading(used), reading(100, 'Faded.')], window);
    await turn('Make it blue');
    const { events } = await turn('Now fade it in');
    expect(sent).toHaveLength(2);
    expect(events.some((e) => e.type === 'marker')).toBe(false);
    expect(messages).toHaveLength(6);
  });

  it('goes on as it was when the summary fails, and says so at the turn’s end', async () => {
    const { messages, turn } = compacting([reading(900), reply([use('t1', 'check', {})], 'tool_use'), reading(100, 'Faded.')]);
    await turn('Make it blue');
    const before = structuredClone(messages);
    const { events, outcome } = await turn('Now fade it in');
    // Nothing was lost: the conversation is what it was, with the new turn after it.
    expect(messages.slice(0, 4)).toEqual(before);
    expect(messages).toHaveLength(6);
    expect(events.some((e) => e.type === 'marker')).toBe(false);
    expect(outcome).toMatchObject({
      ok: true,
      notice: { text: 'The conversation could not be compacted: The model did not write a summary. It goes on as it was.', error: false },
      spent: { calls: 2 },
    });
  });

  it('says a failed summary beside the turn’s own notice, never leaving it unsaid', async () => {
    const { turn } = compacting([reading(900), reply([use('t1', 'check', {})], 'tool_use'), reply([say('Half a')], 'max_tokens')]);
    await turn('Make it blue');
    const { outcome } = await turn('Now fade it in');
    expect(outcome).toMatchObject({
      ok: false,
      notice: { text: 'The reply was cut off at its length limit.', error: true },
      compaction: 'The conversation could not be compacted: The model did not write a summary. It goes on as it was.',
    });
  });

  it('keeps the conversation when the compacted one cannot be saved', async () => {
    const { messages, save, turn } = compacting([reading(900), summary, reading(100, 'Faded.')]);
    await turn('Make it blue');
    const before = structuredClone(messages);
    save.mockImplementationOnce(async () => void 0).mockRejectedValueOnce(new Error('disk full'));
    const { outcome } = await turn('Now fade it in');
    expect(messages.slice(0, 4)).toEqual(before);
    expect(outcome.notice).toEqual({ text: 'The compacted conversation could not be kept: disk full It goes on as it was.', error: false });
  });

  it('compacts inside a turn that fills the window by itself, keeping what the person asked and its latest steps', async () => {
    // Each step reads a little more; the seventh call passes three quarters of the window, and the eighth is the summary.
    const step = (i: number, used: number) => ({ ...reply([use(`t${i}`, 'nothing_here', {}), use(`p${i}`, 'update_plan', { steps: [{ text: 'Draw', status: 'active' }] })], 'tool_use'), usage: { input_tokens: used } }) as unknown as Message;
    const { messages, sent, turn } = compacting([...Array.from({ length: 6 }, (_, i) => step(i, 100)), step(6, 800), summary, reading(200, 'Done.')]);
    const { events, outcome } = await turn('A long film');
    expect(outcome).toMatchObject({ ok: true, notice: undefined });
    expect(events.filter((e) => e.type === 'marker')).toEqual([marker]);
    expect(JSON.stringify(messages[0])).toContain('Earlier: a film was made.');
    expect(messages[1]).toEqual({ role: 'user', content: words('A long film') });
    expect(messages.map((m) => m.role)).toEqual(['user', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    // The last call read the compacted conversation.
    expect(sent.at(-1)).toHaveLength(6);
  });

  it('compacts on request between turns, keeping the latest turn, and counts the call', async () => {
    const { adapter, messages, saved, turn } = compacting([reading(100), { ...summary, usage: { input_tokens: 400, output_tokens: 20 } } as unknown as Message]);
    await turn('Make it blue');
    const events: AgentEvent[] = [];
    const outcome = await adapter.compact((e) => events.push(e), new AbortController().signal);
    expect(outcome).toEqual({ ok: true, spent: { tokens: { input: 400, cacheRead: 0, cacheWrite: 0, output: 20, reasoning: 0 }, calls: 1, model: 'm' } });
    expect(events).toEqual([marker]);
    expect(messages.slice(1)).toEqual([
      { role: 'user', content: words('Make it blue') },
      { role: 'assistant', content: [say('Done.')] },
    ]);
    expect(saved.at(-1)).toEqual(messages);
  });

  it('on request, says there is nothing to compact yet, and says a failed summary as an error', async () => {
    const { adapter, messages } = compacting([reply([say('')])]);
    const quiet = await adapter.compact(() => {}, new AbortController().signal);
    expect(quiet).toMatchObject({ ok: true, notice: { text: 'There is nothing to compact yet.', error: false }, spent: { calls: 0 } });
    messages.push({ role: 'user', content: words('Make it blue') }, { role: 'assistant', content: [say('Done.')] } as MessageParam);
    const before = structuredClone(messages);
    const failed = await adapter.compact(() => {}, new AbortController().signal);
    expect(failed).toMatchObject({ ok: false, notice: { text: 'The conversation could not be compacted: The model did not write a summary. It goes on as it was.', error: true }, spent: { calls: 1 } });
    expect(messages).toEqual(before);
  });
});
