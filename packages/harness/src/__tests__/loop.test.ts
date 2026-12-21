import { describe, expect, it, vi } from 'vitest';
import { answerUnanswered, compact, joinSteered, stepCut, turnCut } from '../context';
import { MAX_FAILURES, type ToolResult, type Turn, WAITING, runTurn } from '../loop';
import type { Message, MessageParam } from '../message';

const say = (text: string) => ({ type: 'text', text, citations: null }) as Message['content'][number];
const use = (id: string, name = 'read') => ({ type: 'tool_use', id, name, input: {} }) as Message['content'][number];
const reply = (content: Message['content'], stop: Message['stop_reason'] = content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn') =>
  ({ id: 'm', type: 'message', role: 'assistant', model: 'm', content, stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } }) as unknown as Message;

function turning(replies: Message[], run: Turn['run'], more: Partial<Turn> = {}) {
  const messages: MessageParam[] = [];
  const saved: string[] = [];
  const turn: Turn = {
    messages,
    content: 'Go',
    call: vi.fn(async () => {
      const next = replies.shift();
      if (!next) throw new Error('no more replies');
      return next;
    }),
    run,
    onText: () => {},
    save: async (m) => void saved.push(JSON.stringify(m)),
    signal: new AbortController().signal,
    ...more,
  };
  return { messages, saved, turn };
}
const ok: ToolResult = { ok: true, content: 'ok' };
const bad: ToolResult = { ok: false, content: 'no' };

describe('a tool that waits for the person', () => {
  it('ends the turn, keeping the results of the calls beside it, and goes on once the host has answered it', async () => {
    const { messages, turn } = turning([reply([use('a'), use('b', 'publish')])], async (u) => (u.name === 'publish' ? WAITING : ok));
    expect((await runTurn(turn)).end).toEqual({ why: 'waiting' });
    expect(messages.at(-1)).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: 'ok' }] });

    // The host answers the call the person decided, then goes on with the turn: no new message, nothing "not run".
    (messages.at(-1)!.content as object[]).push({ type: 'tool_result', tool_use_id: 'b', content: 'Published.' });
    const kept = structuredClone(messages);
    const resumed = turning([reply([say('Done.')])], async () => ok, { messages, content: undefined });
    expect((await runTurn(resumed.turn)).end).toEqual({ why: 'done' });
    expect(messages.slice(0, kept.length)).toEqual(kept);
    expect(messages).toHaveLength(kept.length + 1);
  });

  it('takes another turn while it waits, and the decision as a turn of its own', async () => {
    const { messages, turn } = turning([reply([use('b', 'publish')])], async () => WAITING);
    await runTurn(turn);
    // Still waiting, as the host says it, so the other turn's model neither repeats the call nor thinks it was lost.
    messages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'b', content: 'Waiting for the person.' }] });
    await runTurn(turning([reply([say('Noted.')])], async () => ok, { messages, content: 'Something else' }).turn);
    await runTurn(turning([reply([say('Published.')])], async () => ok, { messages, content: 'The person confirmed: it is published.' }).turn);
    const answers = messages.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((b) => b.type === 'tool_result') : []));
    expect(answers).toHaveLength(1);
    expect(messages.at(-1)!.content).toMatchObject([{ text: 'Published.' }]);
  });

  it('ends once every call of the step waits, without an empty message', async () => {
    const { messages, turn } = turning([reply([use('a'), use('b')])], async () => WAITING);
    expect((await runTurn(turn)).end).toEqual({ why: 'waiting' });
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });
});

describe('a turn that gets nowhere', () => {
  it('ends after steps in a row in which nothing worked, whatever they called', async () => {
    const { turn } = turning(Array.from({ length: 9 }, (_, i) => reply([use(`t${i}`, `tool${i}`)])), async () => bad);
    expect(await runTurn(turn)).toMatchObject({ end: { why: 'stuck' }, calls: MAX_FAILURES });
  });

  it('counts a step once however many of its calls failed, and starts again once something worked', async () => {
    const many = (i: number) => reply([use(`${i}a`), use(`${i}b`), use(`${i}c`)]);
    let calls = 0;
    const { turn } = turning([...Array.from({ length: 7 }, (_, i) => many(i)), reply([say('Done.')])], async () => (++calls === 12 ? ok : bad));
    expect((await runTurn(turn)).end).toEqual({ why: 'done' });
  });

  it('starts again once the person says something', async () => {
    let step = 0;
    const { turn } = turning([...Array.from({ length: 7 }, (_, i) => reply([use(`t${i}`)])), reply([say('Done.')])], async () => bad, {
      step: async (m) => {
        if (step++ === 4) joinSteered(m, [{ type: 'text', text: 'Try the other one' }]);
        return m;
      },
    });
    expect((await runTurn(turn)).end).toEqual({ why: 'done' });
  });

  it('ends at the model calls it was given', async () => {
    const { turn } = turning(Array.from({ length: 5 }, (_, i) => reply([use(`t${i}`)])), async () => ok, { maxCalls: 2 });
    expect(await runTurn(turn)).toMatchObject({ end: { why: 'limit' }, calls: 2 });
  });
});

describe('a reply its length limit cut', () => {
  it('runs none of its calls, and lets the model send a shorter one', async () => {
    const run = vi.fn(async () => ok);
    const { messages, turn } = turning([reply([use('a')], 'max_tokens'), reply([use('b')]), reply([say('Done.')])], run);
    expect((await runTurn(turn)).end).toEqual({ why: 'done' });
    expect(run).toHaveBeenCalledTimes(1);
    expect(messages[2]!.content).toMatchObject([{ tool_use_id: 'a', is_error: true, content: expect.stringContaining('Not run') }]);
  });

  it('ends the turn when it is cut again', async () => {
    const { turn } = turning([reply([use('a')], 'max_tokens'), reply([use('b')], 'max_tokens'), reply([say('Never.')])], async () => ok);
    expect(await runTurn(turn)).toMatchObject({ end: { why: 'cut' }, calls: 2 });
  });
});

describe('a turn a crash or a fault cuts short', () => {
  it('keeps the results of the calls that ran beside one that threw, and says the other may have run', async () => {
    const { messages, turn } = turning([reply([use('a', 'send'), use('b')])], async (u) => {
      if (u.id === 'b') throw new Error('gone');
      return ok;
    });
    expect((await runTurn(turn)).end).toMatchObject({ why: 'failed', error: new Error('gone') });
    answerUnanswered(messages);
    expect(messages.at(-1)!.content).toMatchObject([
      { tool_use_id: 'a', content: 'ok' },
      { tool_use_id: 'b', is_error: true, content: expect.stringContaining('may or may not have run') },
    ]);
  });

  it('ends as failed when the person’s message cannot be kept', async () => {
    const { turn } = turning([], async () => ok, { save: async () => Promise.reject(new Error('full')) });
    expect((await runTurn(turn)).end).toMatchObject({ why: 'failed' });
  });
});

describe('a reply that says nothing', () => {
  it('is not kept, and words steered in as it came are still answered', async () => {
    let step = 0;
    const { messages, turn } = turning([reply([use('a')]), reply([]), reply([say('Yes.')])], async () => ok, {
      step: async (m) => {
        if (step++ === 2) joinSteered(m, [{ type: 'text', text: 'And this?' }]);
        return m;
      },
    });
    expect(await runTurn(turn)).toMatchObject({ end: { why: 'done' }, calls: 3 });
    expect(messages.every((m) => m.content?.length)).toBe(true);
    expect(messages.at(-1)!.content).toMatchObject([{ text: 'Yes.' }]);
  });
});

describe('calls that only read', () => {
  it('run beside each other, a write alone in its place, and are answered in the order asked', async () => {
    const running = new Set<string>();
    const beside: Record<string, string[]> = {};
    const run = async (u: { id: string }) => {
      running.add(u.id);
      await Promise.resolve();
      beside[u.id] = [...running].sort();
      await new Promise((done) => setTimeout(done, u.id === 'a' ? 15 : 5));
      running.delete(u.id);
      return { ok: true, content: u.id };
    };
    const { messages, turn } = turning([reply([use('a'), use('b'), use('w', 'write'), use('c')]), reply([say('Done.')])], run, { reads: (u) => u.name === 'read' });
    await runTurn(turn);
    expect(beside).toEqual({ a: ['a', 'b'], b: ['a', 'b'], w: ['w'], c: ['c'] });
    expect((messages[2]!.content as { tool_use_id: string }[]).map((r) => r.tool_use_id)).toEqual(['a', 'b', 'w', 'c']);
  });
});

describe('a long turn compacted inside itself', () => {
  const steps = (n: number): MessageParam[] =>
    Array.from({ length: n }, (_, i) => [
      { role: 'assistant' as const, content: [use(`s${i}`)] },
      { role: 'user' as const, content: [{ type: 'tool_result' as const, tool_use_id: `s${i}`, content: 'ok' }] },
    ]).flat();
  const words = { ask: 'Summarise', keep: (s: string) => `SUMMARY ${s}` };
  const earlier: MessageParam[] = [{ role: 'user', content: 'First' }, { role: 'assistant', content: [say('Made.')] }];
  const asked: MessageParam = { role: 'user', content: 'Now the long one' };

  it('keeps what the person asked and the latest steps, and can be compacted again', async () => {
    const messages = [...earlier, asked, ...steps(8)];
    const call = async () => reply([say('it')]);
    expect((await compact(messages, stepCut(messages)!, call, new AbortController().signal, words)).not).toBeUndefined();
    expect(messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'SUMMARY it' }] }, asked, ...steps(8).slice(-4)]);
    // Nothing left to answer: every call kept has its result.
    const whole = structuredClone(messages);
    answerUnanswered(messages);
    expect(messages).toEqual(whole);

    expect(stepCut(messages)).toBeUndefined();
    messages.push(...steps(6));
    await compact(messages, stepCut(messages)!, call, new AbortController().signal, words);
    expect(messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'SUMMARY it' }] }, asked, ...steps(6).slice(-4)]);
  });

  it('takes the older turns first while the turn is short', () => {
    const messages = [...earlier, asked, ...steps(2)];
    expect(stepCut(messages)).toEqual({ at: 2, kept: [] });
    expect(turnCut(messages, 1)).toEqual({ at: 2, kept: [] });
  });
});
