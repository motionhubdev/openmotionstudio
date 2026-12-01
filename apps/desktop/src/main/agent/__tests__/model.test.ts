// model.ts, the call into a protocol plugin: the plugin's own code run in this process through a real gate (the
// in-process host), against a local server. Each provider's page reaches its own address with its own key; text
// streams; a stop ends the call; a failure is worded for the person; an answer that is not a message is refused.

import { type IncomingMessage, type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { directHost } from '../../plugins/__tests__/direct-host';
import type { PluginHost } from '../../plugins/bridge';
import { caller, failure } from '../model';

let server: Server | undefined;
afterEach(() => server?.close());

/** A Chat Completions server on this machine, answering each request as \`answer\` does. */
async function serve(answer: (request: IncomingMessage, write: (text: string) => void, end: (status?: number, body?: string) => void) => void): Promise<string> {
  server = createServer((request, response) => {
    request.resume();
    request.on('end', () =>
      answer(
        request,
        (text) => {
          if (!response.headersSent) response.writeHead(200, { 'content-type': 'text/event-stream' });
          response.write(text);
        },
        (status = 200, body = '') => {
          if (!response.headersSent) response.writeHead(status, { 'content-type': status === 200 ? 'text/event-stream' : 'application/json' });
          response.end(body);
        },
      ),
    );
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`;
}

const provider = (baseUrl: string, id: string, key: string) => ({ id, name: `Provider ${id}`, protocol: 'openai', baseUrl, model: 'm', images: false, key });
const chunk = (text: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
const done = 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
const host = directHost();

describe('a call to the model through its protocol plugin', () => {
  it('sends each provider its own key, even two at once on one address, and streams the text', async () => {
    const keys: string[] = [];
    const base = await serve((request, write, end) => {
      keys.push(String(request.headers.authorization));
      write(chunk('Hel'));
      setTimeout(() => {
        write(chunk('lo'));
        end(200, done);
      }, 50);
    });
    const heard: string[] = [];
    const [a, b] = await Promise.all([
      caller(provider(base, 'a', 'sk-a'), 'S', [], host)([{ role: 'user', content: 'Hi' }], (t) => heard.push(t), new AbortController().signal),
      caller(provider(base, 'b', 'sk-b'), 'S', [], host)([{ role: 'user', content: 'Hi' }], () => {}, new AbortController().signal),
    ]);
    expect(keys.sort()).toEqual(['Bearer sk-a', 'Bearer sk-b']);
    expect(heard).toEqual(['Hel', 'lo']);
    expect([a.content, b.content]).toEqual([
      [{ type: 'text', text: 'Hello', citations: null }],
      [{ type: 'text', text: 'Hello', citations: null }],
    ]);
  });

  it('sends no key to a server on this machine set up without one', async () => {
    let auth: string | undefined = 'unset';
    const base = await serve((request, _write, end) => {
      auth = request.headers.authorization;
      end(200, chunk('ok') + done);
    });
    await caller(provider(base, 'local', ''), 'S', [], host)([{ role: 'user', content: 'Hi' }], () => {}, new AbortController().signal);
    expect(auth).toBeUndefined();
  });

  it('ends when stopped, while the server is still answering', async () => {
    const base = await serve((_request, write) => write(chunk('never ending')));
    const stop = new AbortController();
    const call = caller(provider(base, 'p', 'sk'), 'S', [], host)([{ role: 'user', content: 'Hi' }], () => stop.abort(new Error('Stopped.')), stop.signal);
    await expect(call).rejects.toThrow('Stopped.');
  });

  it('words a refusal and an absent server for the person, never with the key', async () => {
    const base = await serve((_request, _write, end) => end(401, JSON.stringify({ error: { message: 'Invalid API key sk-secret' } })));
    const refused = await caller(provider(base, 'p', 'sk-secret'), 'S', [], host)([{ role: 'user', content: 'Hi' }], () => {}, new AbortController().signal).catch((e: unknown) => e);
    expect(failure(refused, 'DeepSeek')).toBe('DeepSeek refused the key. Check it in Settings.');
    const gone = await caller(provider('http://127.0.0.1:9/v1', 'p', 'sk'), 'S', [], host)([{ role: 'user', content: 'Hi' }], () => {}, new AbortController().signal).catch((e: unknown) => e);
    expect(failure(gone, 'Local')).toBe('Local could not be reached.');
  });

  it('refuses an address a provider cannot have, and an answer that is not a message', async () => {
    expect(() => caller(provider('http://api.example.com/v1', 'p', 'sk'), 'S', [], host)).toThrow('https');
    const odd: PluginHost = { call: async () => ({ role: 'assistant', content: [{ type: 'tool_use', name: 'x' }], usage: {} }) };
    await expect(caller(provider('https://api.example.com/v1', 'p', 'sk'), 'S', [], odd)([], () => {}, new AbortController().signal)).rejects.toThrow('names no tool');
  });
});
