import { describe, expect, it, vi } from 'vitest';
import type { AgentEvent } from '../../../shared/api';
import { BuiltInAdapter, type BuiltInOpening } from '../builtin';
import { transcript } from '../loop';
import type { Message, MessageParam } from '../model';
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
    // Kept in the conversation (.oms/session.json) as they were sent.
    expect(JSON.parse(saved.at(-1)!)).toEqual(messages);
    expect(saved.some((s) => s.includes('Make it blue.'))).toBe(true);
    // The panel shows them where they were sent: after the step, before the answer to them.
    expect(transcript(messages).map((i) => [i.kind, 'text' in i ? i.text : (i as { name: string }).name])).toEqual([
      ['user', 'Make a film'],
      ['tool', 'search_motions'],
      ['user', 'Make it blue.'],
      ['assistant', 'Blue it is.'],
    ]);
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
