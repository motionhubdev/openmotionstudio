// The Chat Completions protocol plugin's code (moved from src/main/agent/openai.ts): the translation to and from the
// Messages shape, the streamed answer, its usage, and a call as its page runs it, through the fetch the host gives,
// with no key in anything it sends (the host adds it, docs/tech/plugins.md).

import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import type { PluginIo } from '../../../src/shared/plugin';
import { ProviderError, call, chatTokens, readStream, toChat } from '../openai/index';

type MessageParam = Anthropic.Beta.BetaMessageParam;

const conversation: MessageParam[] = [
  { role: 'user', content: 'A title card' },
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'hidden', signature: 's' },
      { type: 'text', text: 'Writing it.' },
      { type: 'tool_use', id: 'call_1', name: 'write_file', input: { path: 'film.tsx', content: 'x' } },
      { type: 'tool_use', id: 'call_2', name: 'still', input: { time: 1 } },
    ],
  },
  {
    role: 'user',
    content: [
      { type: 'tool_result', tool_use_id: 'call_1', content: 'Wrote film.tsx.' },
      {
        type: 'tool_result',
        tool_use_id: 'call_2',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } },
          { type: 'text', text: 'The frame at 1.00 s.' },
        ],
      },
    ],
  },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_3', is_error: true, content: 'Not run.' }] },
];

describe('toChat', () => {
  it('turns the conversation into chat messages, a tool call per tool use and a tool message per result', () => {
    const chat = toChat('Be brief.', conversation, true);
    expect(chat).toEqual([
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'A title card' },
      {
        role: 'assistant',
        content: 'Writing it.',
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'write_file', arguments: '{"path":"film.tsx","content":"x"}' } },
          { id: 'call_2', type: 'function', function: { name: 'still', arguments: '{"time":1}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: 'Wrote film.tsx.' },
      { role: 'tool', tool_call_id: 'call_2', content: 'The frame at 1.00 s.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'The picture the tool returned:' },
          { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_3', content: 'Error: Not run.' },
    ]);
  });

  it('sends no picture to a model that does not read images', () => {
    const chat = toChat('', conversation, false);
    expect(JSON.stringify(chat)).not.toContain('image_url');
    expect(chat.filter((m) => m.role === 'tool')).toHaveLength(3);
  });
});

/** A stream of server-sent events, split at awkward places as a network would. */
function stream(events: unknown[], split = 7): ReadableStream<Uint8Array> {
  const text = events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join('');
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += split) controller.enqueue(bytes.slice(i, i + split));
      controller.close();
    },
  });
}

describe('readStream', () => {
  it('assembles text and tool calls whose arguments arrive in pieces', async () => {
    const heard: string[] = [];
    const message = await readStream(
      stream([
        { choices: [{ delta: { content: 'Let me ' } }] },
        { choices: [{ delta: { content: 'look.' } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'still', arguments: '{"ti' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 1, id: 'b', function: { name: 'check', arguments: '' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'me": 2.5}' } }] } }] },
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        { choices: [], usage: { prompt_tokens: 120, completion_tokens: 30 } },
        '[DONE]',
      ]),
      'm',
      (t) => heard.push(t),
    );
    expect(heard.join('')).toBe('Let me look.');
    expect(message.stop_reason).toBe('tool_use');
    expect(message.usage).toMatchObject({ input_tokens: 120, output_tokens: 30 });
    expect(message.content).toEqual([
      { type: 'text', text: 'Let me look.', citations: null },
      { type: 'tool_use', id: 'a', name: 'still', input: { time: 2.5 } },
      { type: 'tool_use', id: 'b', name: 'check', input: {} },
    ]);
  });

  it('takes the tool calls over a server that ends the turn with "stop"', async () => {
    const message = await readStream(
      stream([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'check', arguments: '{}' } }] }, finish_reason: 'stop' }] }]),
      'm',
      () => {},
    );
    expect(message.stop_reason).toBe('tool_use');
  });

  it('maps a cut-off answer and a filtered one, and keeps arguments that are not JSON for the tool to refuse', async () => {
    const cut = await readStream(
      stream([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'write_file', arguments: '{"path": "fi' } }] }, finish_reason: 'length' }] }]),
      'm',
      () => {},
    );
    expect(cut.stop_reason).toBe('max_tokens');
    expect(cut.content[0]).toMatchObject({ type: 'tool_use', input: { invalid_arguments: '{"path": "fi' } });
    const filtered = await readStream(stream([{ choices: [{ delta: {}, finish_reason: 'content_filter' }] }]), 'm', () => {});
    expect(filtered.stop_reason).toBe('refusal');
  });

  it('fails on an error the server sends mid-answer', async () => {
    await expect(readStream(stream([{ error: { message: 'overloaded' } }]), 'm', () => {})).rejects.toThrow('overloaded');
  });
});

describe('chatTokens', () => {
  it('takes the cached part out of a Chat Completions prompt', () => {
    expect(
      chatTokens({ prompt_tokens: 1200, completion_tokens: 300, prompt_tokens_details: { cached_tokens: 1000 }, completion_tokens_details: { reasoning_tokens: 120 } }),
    ).toEqual({ input: 200, cacheRead: 1000, cacheWrite: 0, output: 300, reasoning: 120 });
  });
});

describe('a call', () => {
  /** A fetch that answers as `answer` does, and keeps what it was sent. */
  function io(answer: () => Response) {
    const sent: { url: string; init: RequestInit }[] = [];
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), init: init ?? {} });
      return answer();
    }) as unknown as typeof globalThis.fetch;
    const net: PluginIo = { fetch, socket: () => { throw new Error('none'); } };
    return { net, sent };
  }
  const request = { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', images: false, system: 'System.', tools: [{ name: 'check', description: 'Checks.', input_schema: { type: 'object', properties: {} } }], messages: [{ role: 'user', content: 'Hi' }] };

  it('posts the chat with the tools as functions, streams its text, and sends no key of its own', async () => {
    const { net, sent } = io(() => new Response('data: {"choices":[{"delta":{"content":"Done."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } }));
    const heard: unknown[] = [];
    const message = await call(request, net, { emit: (e) => heard.push(e), signal: new AbortController().signal });
    expect(message.content).toEqual([{ type: 'text', text: 'Done.', citations: null }]);
    expect(heard).toEqual(['Done.']);
    expect(sent[0]!.url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect(new Headers(sent[0]!.init.headers).get('authorization')).toBeNull();
    expect(JSON.parse(String(sent[0]!.init.body))).toMatchObject({
      model: 'deepseek-chat',
      stream: true,
      tools: [{ type: 'function', function: { name: 'check', description: 'Checks.', parameters: { type: 'object', properties: {} } } }],
    });
  });

  it('reports a refusal with its status', async () => {
    const { net } = io(() => new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401, headers: { 'content-type': 'application/json' } }));
    const failure = call(request, net, { emit: () => {}, signal: new AbortController().signal });
    await expect(failure).rejects.toBeInstanceOf(ProviderError);
    await expect(failure).rejects.toMatchObject({ status: 401, message: 'Invalid API key' });
  });
});
