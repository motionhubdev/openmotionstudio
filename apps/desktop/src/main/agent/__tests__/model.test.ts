import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { askCatalogue, forgetCatalogue } from '../../models/catalogue';
import { caller, clearing } from '../model';
import { reasoningMark } from '../openai';
import { studioFetch } from '../../network';

vi.mock('electron', () => ({}));
vi.mock('../../network', () => ({ studioFetch: vi.fn(), catalogDiagnostic: vi.fn() }));

afterEach(() => vi.resetAllMocks());

// The catalogue as openmotion.studio answers it, for the models' context windows (ADR 0044).
beforeAll(() =>
  askCatalogue((async () => new Response(JSON.stringify({ ways: { anthropic: { baseUrl: 'https://api.anthropic.com', protocol: 'anthropic', models: [{ id: 'claude-opus-5-5', name: 'Claude Opus 5.5', context: 1_000_000 }, { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', context: 200_000 }] } } }))) as unknown as typeof fetch),
);
afterAll(() => forgetCatalogue());

/** Calls a Messages server at `baseUrl` once, and returns the request the SDK sent. */
async function sent(baseUrl: string, model = 'claude-opus-5-5'): Promise<{ url: string; beta: string | null; body: Record<string, unknown> }> {
  let seen: { url: string; beta: string | null; body: Record<string, unknown> } | undefined;
  vi.mocked(studioFetch).mockImplementation(async (url, init = {}) => {
    seen = { url: String(url), beta: new Headers(init.headers).get('anthropic-beta'), body: JSON.parse(String(init.body)) };
    const events = [
      ['message_start', { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 0 } } }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }],
      ['message_stop', { type: 'message_stop' }],
    ];
    return new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  });
  const call = caller({ id: 'p', name: 'P', protocol: 'anthropic', baseUrl, model, offering: 'anthropic', key: 'sk-ant-x' }, 'System.', []);
  await call(
    [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'From DeepSeek.', signature: reasoningMark('https://api.deepseek.com') }, { type: 'text', text: 'Hello.' }] },
      { role: 'user', content: 'Again' },
    ],
    () => {},
    new AbortController().signal,
  );
  return seen!;
}

describe('clearing', () => {
  it('clears old tool results late and in large batches, keeping the last few and the person’s answers', () => {
    expect(clearing({ offering: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' })).toEqual({
      edits: [
        {
          type: 'clear_tool_uses_20250919',
          trigger: { type: 'input_tokens', value: 200_000 },
          keep: { type: 'tool_uses', value: 6 },
          clear_at_least: { type: 'input_tokens', value: 50_000 },
          exclude_tools: ['ask_person'],
        },
      ],
    });
  });

  it('starts at half a smaller context window, and assumes one of 200k for a model the catalogue does not know', () => {
    const trigger = (model: string) => (clearing({ offering: 'anthropic', baseUrl: 'https://api.anthropic.com', model }).edits![0] as { trigger: { value: number } }).trigger.value;
    expect(trigger('claude-haiku-4-5')).toBe(100_000);
    expect(trigger('a-model-nobody-lists')).toBe(100_000);
  });
});

it('streams Chat Completions through the Studio with the provider key and cancellation signal', async () => {
  const baseUrl = 'https://provider.example/v1';
  const call = caller({ id: 'p', name: 'P', protocol: 'openai', baseUrl, model: 'chat', key: 'test-key' }, 'System.', []);
  const signal = new AbortController().signal;
  const text = vi.fn();
  vi.mocked(studioFetch).mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n'));
  await call([{ role: 'user', content: 'Hi' }], text, signal);
  const [url, init] = vi.mocked(studioFetch).mock.calls[0]!;
  expect(url).toBe(`${baseUrl}/chat/completions`);
  expect(init?.signal).toBe(signal);
  expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key');
  expect(text).toHaveBeenCalledWith('Hello');
});

describe('a Messages call', () => {
  it('asks Anthropic’s API to clear old tool results, keeping the conversation cached', async () => {
    const { url, beta, body } = await sent('https://api.anthropic.com');
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(beta).toBe('server-side-fallback-2026-07-01,context-management-2025-06-27');
    expect(body).toMatchObject({
      context_management: clearing({ offering: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' }),
      cache_control: { type: 'ephemeral' },
      system: [{ type: 'text', text: 'System.', cache_control: { type: 'ephemeral' } }],
    });
  });

  it('sends another Messages server none of Anthropic’s own options', async () => {
    const { beta, body } = await sent('https://api.minimax.io/anthropic');
    expect(beta).toBeNull();
    expect(body).not.toHaveProperty('context_management');
    expect(body).not.toHaveProperty('betas');
  });

  it('never sends a Chat Completions server’s reasoning to a Messages server', async () => {
    const { body } = await sent('https://api.anthropic.com');
    expect(body.messages).toEqual([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: [{ type: 'text', text: 'Hello.' }] },
      { role: 'user', content: 'Again' },
    ]);
  });
});
