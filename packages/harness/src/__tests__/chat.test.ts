import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnswerLost, type MessageParam, ProviderError } from '../message';
import { forMessages } from '../messages';
import { chatCaller, readStream, reasoningMark, toChat } from '../chat';

const BASE = 'https://api.deepseek.com';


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
    const chat = toChat('Be brief.', conversation, 'https://api.deepseek.com');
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

});

describe('reasoning (reasoning_content)', () => {
  const mark = reasoningMark(BASE);
  // A turn on a thinking model: it reasons, calls two tools, reasons again and calls one more, then answers; the
  // earlier reply of the conversation came from another server, and the first from Anthropic's.
  const exchange: MessageParam[] = [
    { role: 'user', content: 'A title card' },
    { role: 'assistant', content: [{ type: 'thinking', thinking: 'Anthropic thought.', signature: 'EqQBCkYI' }, { type: 'text', text: 'Hello.' }] },
    { role: 'user', content: 'Make it red' },
    { role: 'assistant', content: [{ type: 'thinking', thinking: 'Elsewhere.', signature: reasoningMark('https://api.moonshot.ai/v1') }, { type: 'text', text: 'Red it is.' }] },
    { role: 'user', content: 'And slower' },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Read the film first.', signature: mark },
        { type: 'tool_use', id: 'call_1', name: 'read_file', input: { path: 'film.tsx' } },
        { type: 'tool_use', id: 'call_2', name: 'check', input: {} },
      ],
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'call_1', content: 'export default …' },
        { type: 'tool_result', tool_use_id: 'call_2', content: 'No problems.' },
      ],
    },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '', signature: mark },
        { type: 'tool_use', id: 'call_3', name: 'edit_file', input: { path: 'film.tsx' } },
      ],
    },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_3', content: 'Edited film.tsx.' }] },
  ];

  it('sends each assistant message of this server its reasoning back, and nothing another wrote', () => {
    expect(toChat('S', exchange, `${BASE}/`)).toEqual([
      { role: 'system', content: 'S' },
      { role: 'user', content: 'A title card' },
      { role: 'assistant', content: 'Hello.' },
      { role: 'user', content: 'Make it red' },
      { role: 'assistant', content: 'Red it is.' },
      { role: 'user', content: 'And slower' },
      {
        role: 'assistant',
        content: null,
        reasoning_content: 'Read the film first.',
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"film.tsx"}' } },
          { id: 'call_2', type: 'function', function: { name: 'check', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'call_1', content: 'export default …' },
      { role: 'tool', tool_call_id: 'call_2', content: 'No problems.' },
      {
        role: 'assistant',
        content: null,
        reasoning_content: '',
        tool_calls: [{ id: 'call_3', type: 'function', function: { name: 'edit_file', arguments: '{"path":"film.tsx"}' } }],
      },
      { role: 'tool', tool_call_id: 'call_3', content: 'Edited film.tsx.' },
    ]);
  });

  it('sends no reasoning_content for a conversation without reasoning', () => {
    const chat = toChat('S', exchange.map((m) => (typeof m.content === 'string' ? m : ({ ...m, content: (m.content ?? []).filter((b) => b.type !== 'thinking') } as MessageParam))), BASE);
    expect(chat.some((m) => 'reasoning_content' in m)).toBe(false);
  });

  it('keeps streamed reasoning as a thinking block marked with the server, never as the reply', async () => {
    const heard: string[] = [];
    const message = await readStream(
      stream([
        { choices: [{ delta: { role: 'assistant', content: null, reasoning_content: '' } }] },
        { choices: [{ delta: { content: null, reasoning_content: 'Look at ' } }] },
        { choices: [{ delta: { content: null, reasoning_content: 'it.' } }] },
        { choices: [{ delta: { content: 'Looking.', reasoning_content: null } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'still', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] },
        { choices: [], usage: { prompt_tokens: 300, completion_tokens: 90, completion_tokens_details: { reasoning_tokens: 54 } } },
      ]),
      'deepseek-flash',
      BASE,
      (t) => heard.push(t),
    );
    expect(heard.join('')).toBe('Looking.');
    expect(message.content).toEqual([
      { type: 'thinking', thinking: 'Look at it.', signature: mark },
      { type: 'text', text: 'Looking.', citations: null },
      { type: 'tool_use', id: 'a', name: 'still', input: {} },
    ]);
    expect(message.usage).toMatchObject({ output_tokens: 90, reasoning_tokens: 54 });
  });

  it('keeps an empty reasoning the server sent, and none from a server that sent none', async () => {
    const call = { choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'check', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] };
    const empty = await readStream(stream([{ choices: [{ delta: { reasoning_content: '' } }] }, call]), 'm', BASE, () => {});
    expect(empty.content[0]).toEqual({ type: 'thinking', thinking: '', signature: mark });
    const none = await readStream(stream([{ choices: [{ delta: { reasoning_content: null } }] }, call]), 'm', BASE, () => {});
    expect(none.content.map((b) => b.type)).toEqual(['tool_use']);
  });

  it('drops this reasoning for a Messages server, and a reply that was only reasoning', () => {
    const only: MessageParam = { role: 'assistant', content: [{ type: 'thinking', thinking: 'Hm.', signature: mark }] };
    const sent = forMessages([...exchange.slice(0, 6), only]);
    expect(sent[1]).toBe(exchange[1]);
    expect(sent[3]).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'Red it is.' }] });
    expect(sent[5]).toEqual({ role: 'assistant', content: (exchange[5]!.content as unknown[]).slice(1) });
    expect(sent).toHaveLength(6);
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
      BASE,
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
      BASE,
      () => {},
    );
    expect(message.stop_reason).toBe('tool_use');
  });

  it('maps a cut-off answer and a filtered one, and keeps arguments that are not JSON for the tool to refuse', async () => {
    const cut = await readStream(
      stream([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'write_file', arguments: '{"path": "fi' } }] }, finish_reason: 'length' }] }]),
      'm',
      BASE,
      () => {},
    );
    expect(cut.stop_reason).toBe('max_tokens');
    expect(cut.content[0]).toMatchObject({ type: 'tool_use', input: { invalid_arguments: '{"path": "fi' } });
    const filtered = await readStream(stream([{ choices: [{ delta: {}, finish_reason: 'content_filter' }] }]), 'm', BASE, () => {});
    expect(filtered.stop_reason).toBe('refusal');
  });

  it('fails on a stream that stopped before its end, and takes one that ended either way', async () => {
    const half = { choices: [{ delta: { content: 'Half a' } }] };
    await expect(readStream(stream([half]), 'm', BASE, () => {})).rejects.toBeInstanceOf(AnswerLost);
    expect((await readStream(stream([half, '[DONE]']), 'm', BASE, () => {})).stop_reason).toBe('end_turn');
    expect((await readStream(stream([half, { choices: [{ delta: {}, finish_reason: 'stop' }] }]), 'm', BASE, () => {})).stop_reason).toBe('end_turn');
  });

  it.each([
    [['<think>Hmm.</think>\n\nDone.'], 'Done.'],
    [['<th', 'ink>Hmm', '.</thi', 'nk>', '\n\n', 'Do', 'ne.'], 'Done.'],
    [['\n<think>\n</think>Done.'], 'Done.'],
    [['Use <think> here.'], 'Use <think> here.'],
    [['<', 'b>'], '<b>'],
    [['<thi'], '<thi'],
    [['<think>never closed'], ''],
  ])('leaves out the thinking a server puts in the text: %j', async (pieces, answer) => {
    const heard: string[] = [];
    const read = await readStream(stream([...pieces.map((content) => ({ choices: [{ delta: { content } }] })), '[DONE]']), 'm', BASE, (t) => heard.push(t));
    expect(read.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')).toBe(answer);
    expect(heard.join('')).toBe(answer);
  });

  it('fails on an error the server sends mid-answer', async () => {
    await expect(readStream(stream([{ error: { message: 'overloaded' } }]), 'm', BASE, () => {})).rejects.toThrow('overloaded');
  });
});

describe('chatCaller', () => {
  let server: Server | undefined;
  afterEach(() => server?.close());

  async function serve(handler: Parameters<typeof createServer>[1]): Promise<string> {
    server = createServer(handler);
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    return `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`;
  }

  const provider = (baseUrl: string, key: string) =>
    ({ baseUrl, model: 'deepseek-chat', key, fetch });

  it('posts the chat with the tools as functions and the key as a bearer, and reads the answer', async () => {
    let seen: { url?: string; auth?: string; body?: Record<string, unknown> } = {};
    const base = await serve((request, response) => {
      let body = '';
      request.on('data', (d) => (body += d));
      request.on('end', () => {
        seen = { url: request.url, auth: request.headers.authorization, body: JSON.parse(body) };
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.end('data: {"choices":[{"delta":{"content":"Done."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      });
    });
    const call = chatCaller(provider(base, 'sk-x'), 'System.', [
      { name: 'check', description: 'Checks.', input_schema: { type: 'object', properties: {} } },
    ]);
    const message = await call([{ role: 'user', content: 'Hi' }], () => {}, new AbortController().signal);
    expect(message.content).toEqual([{ type: 'text', text: 'Done.', citations: null }]);
    expect(seen.url).toBe('/v1/chat/completions');
    expect(seen.auth).toBe('Bearer sk-x');
    expect(seen.body).toMatchObject({
      model: 'deepseek-chat',
      stream: true,
      tools: [{ type: 'function', function: { name: 'check', description: 'Checks.', parameters: { type: 'object', properties: {} } } }],
    });
  });

  it('sends the reasoning it read back on the next call of the tool exchange', async () => {
    const bodies: { messages: { role: string; reasoning_content?: string }[] }[] = [];
    const base = await serve((request, response) => {
      let body = '';
      request.on('data', (d) => (body += d));
      request.on('end', () => {
        bodies.push(JSON.parse(body));
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.end(
          bodies.length === 1
            ? 'data: {"choices":[{"delta":{"reasoning_content":"Check it."}}]}\n\ndata: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"check","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}\n\n'
            : 'data: {"choices":[{"delta":{"content":"Fine."},"finish_reason":"stop"}]}\n\n',
        );
      });
    });
    const call = chatCaller(provider(base, 'k'), 'S', []);
    const messages: MessageParam[] = [{ role: 'user', content: 'Check' }];
    const first = await call(messages, () => {}, new AbortController().signal);
    messages.push({ role: 'assistant', content: first.content }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'Fine.' }] });
    await call(messages, () => {}, new AbortController().signal);
    expect(bodies[0]!.messages.some((m) => 'reasoning_content' in m)).toBe(false);
    expect(bodies[1]!.messages[2]).toMatchObject({ role: 'assistant', reasoning_content: 'Check it.' });
  });

  it('asks for the output and the effort the host names, and names no tools where there are none', async () => {
    let asked: Record<string, unknown> = {};
    const base = await serve(async (request, response) => {
      const parts: Buffer[] = [];
      for await (const part of request) parts.push(part as Buffer);
      asked = JSON.parse(Buffer.concat(parts).toString()) as Record<string, unknown>;
      response.end('data: {"choices":[{"delta":{"content":"Hi."},"finish_reason":"stop"}]}\n\n');
    });
    await chatCaller(provider(base, 'k'), 'S', [], { maxTokens: 900, effort: 'high' })([{ role: 'user', content: 'Hi' }], () => {}, new AbortController().signal);
    expect(asked).toMatchObject({ max_tokens: 900, reasoning_effort: 'high' });
    expect(asked).not.toHaveProperty('tools');
  });

  it('leaves out a reply that said nothing, and reads an answer whose stream closed inside a later line', async () => {
    expect(toChat('S', [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: [] }, { role: 'user', content: 'Hello?' }], 'http://h')).toHaveLength(3);
    const ends = async (last: string) => {
      const base = await serve((_request, response) => response.end(last));
      return chatCaller(provider(base, ''), 'S', [])([{ role: 'user', content: 'Hi' }], () => {}, new AbortController().signal);
    };
    await expect(ends('data: {"choices":[{"delta":{"content":"Hi."},"finish_reason":"stop"}]}\n\ndata: {"usa')).resolves.toMatchObject({ content: [{ text: 'Hi.' }] });
    await expect(ends('data: {"choices":[{"delta":{"content":"Hi."}}]}\n\ndata: {"cho')).rejects.toBeInstanceOf(AnswerLost);
  });

  it('sends no authorization to a server that needs no key, and reports a refusal with its status', async () => {
    let auth: string | undefined = 'unset';
    const base = await serve((request, response) => {
      auth = request.headers.authorization;
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
    });
    const call = chatCaller(provider(base, ''), 'S', []);
    const failure = call([{ role: 'user', content: 'Hi' }], () => {}, new AbortController().signal);
    await expect(failure).rejects.toBeInstanceOf(ProviderError);
    await expect(failure).rejects.toMatchObject({ status: 401, message: 'Invalid API key' });
    expect(auth).toBeUndefined();
  });
});
