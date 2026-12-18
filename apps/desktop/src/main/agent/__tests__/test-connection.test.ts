import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { inflateSync } from 'node:zlib';
import { seesPicture, serviceModels, solidPng, testProvider, familyOrder } from '../test-connection';

let server: Server | undefined;
afterEach(() => server?.close());

async function serve(status: number, body: string): Promise<string> {
  server = createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(status, { 'content-type': status === 200 ? 'text/event-stream' : 'application/json' });
      response.end(body);
    });
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`;
}

const provider = (baseUrl: string, key = 'sk-test-secret') =>
  ({ id: 'p', name: 'Local', protocol: 'openai', baseUrl, model: 'm', key }) as const;

describe('testProvider', () => {
  it('says the connection works and whether the model called the tool', async () => {
    const call = '{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"ping","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}';
    const result = await testProvider(provider(await serve(200, `data: ${call}\n\ndata: [DONE]\n\n`)));
    expect(result).toMatchObject({ ok: true, calledTool: true });
    server?.close();
    const text = await testProvider(provider(await serve(200, 'data: {"choices":[{"delta":{"content":"pong"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')));
    expect(text).toMatchObject({ ok: true, calledTool: false });
  });

  it("reports the provider's refusal, and never the key", async () => {
    const result = await testProvider(provider(await serve(401, JSON.stringify({ error: { message: 'Invalid API key' } }))));
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('sk-test-secret');
    if (!result.ok) expect(result.error).toMatch(/key/i);
  });

  it('reports a server that is not there', async () => {
    const result = await testProvider(provider('http://127.0.0.1:9/v1'));
    expect(result.ok).toBe(false);
  });
});

/** A server that answers each chat call with `text`, its /models with two ids, keeping what it was sent. */
async function says(text: string, sent: string[] = []): Promise<string> {
  server = createServer((request, response) => {
    let body = '';
    request.on('data', (c) => (body += c));
    request.on('end', () => {
      sent.push(body);
      if (request.url?.endsWith('/models')) {
        response.writeHead(200, { 'content-type': 'application/json' });
        return response.end(JSON.stringify({ data: [{ id: 'vision-b' }, { id: 'vision-a' }] }));
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`;
}

describe('the picture test (ADR 0031)', () => {
  it('shows a picture of one colour, sent as an image, and takes only that colour named', async () => {
    const sent: string[] = [];
    expect(await seesPicture(provider(await says('Red.', sent)), 0)).toBe(true);
    expect(sent[0]).toContain('data:image/png;base64,');
    server?.close();
    expect(await seesPicture(provider(await says('红色')), 0)).toBe(true);
    server?.close();
    expect(await seesPicture(provider(await says('Blue')), 0)).toBe(false);
    server?.close();
    // Naming every colour is no answer.
    expect(await seesPicture(provider(await says('red, green or blue')), 0)).toBe(false);
    server?.close();
    expect(await seesPicture(provider(await says('I cannot see images.')), 1)).toBe(false);
  });

  it('draws the picture as a PNG of one colour', () => {
    const png = solidPng([220, 30, 30], 4);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const idat = png.indexOf('IDAT');
    const rows = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    expect([...rows.subarray(0, 7)]).toEqual([0, 220, 30, 30, 220, 30, 30]);
    expect(rows.length).toBe(4 * (1 + 4 * 3));
  });

  it('lists the models a service lists itself', async () => {
    expect(await serviceModels(provider(await says('')))).toEqual(['vision-a', 'vision-b']);
  });

  it('leaves out the models a service says cannot read images or call tools, and keeps those it says nothing of', async () => {
    server = createServer((request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      if (request.url?.endsWith('/models')) {
        return response.end(
          JSON.stringify({
            data: [
              // As OpenRouter says it.
              { id: 'sees-and-calls', architecture: { input_modalities: ['text', 'image'] }, supported_parameters: ['tools'] },
              { id: 'text-only', architecture: { input_modalities: ['text'] }, supported_parameters: ['tools'] },
              { id: 'no-tools', architecture: { input_modalities: ['image'] }, supported_parameters: ['temperature'] },
              // As Ollama lists them: its capabilities asked of /api/show.
              { id: 'llava' },
              { id: 'llama' },
              { id: 'unknown' },
            ],
          }),
        );
      }
      if (request.url === '/api/show') {
        let body = '';
        request.on('data', (c) => (body += c));
        return request.on('end', () => {
          const model = JSON.parse(body).model;
          response.end(JSON.stringify(model === 'llava' ? { capabilities: ['completion', 'vision', 'tools'] } : model === 'llama' ? { capabilities: ['completion', 'tools'] } : {}));
        });
      }
      response.writeHead(404).end();
    });
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    const at = `http://127.0.0.1:${(server!.address() as AddressInfo).port}/v1`;
    expect(await serviceModels(provider(at, ''))).toEqual(['llava', 'sees-and-calls', 'unknown']);
  });
});

describe('the order of a service’s models', () => {
  it('keeps a family together, its words A to Z and its numbers from the largest', () => {
    const ids = ['qwen3:14b', 'llama3.1:8b', 'llama3.10:8b', 'qwen3:235b', 'llama3.2:3b', 'llama3.1:70b', 'gemma3', 'llama3.9:8b'];
    expect([...ids].sort(familyOrder)).toEqual(['gemma3', 'llama3.10:8b', 'llama3.9:8b', 'llama3.2:3b', 'llama3.1:70b', 'llama3.1:8b', 'qwen3:235b', 'qwen3:14b']);
  });
});
