// The OpenAI Chat Completions protocol, for the servers that speak only it (OpenAI,
// OpenRouter, DeepSeek, Gemini's compatible endpoint, Ollama, LM Studio). The agent keeps
// its conversation in the Messages shape (message.ts); this module translates a call into a
// chat completion and its streamed answer back into a message, so the loop and the saved
// conversation never know which protocol a provider speaks.
//
// A thinking model's reasoning (`reasoning_content`: DeepSeek, Kimi and others) is kept as a thinking block marked
// with the address that wrote it, and goes back to that address on its assistant message: DeepSeek answers 400 to a
// tool exchange whose reasoning is not passed back, and Kimi keeps its reasoning across turns. A Messages server
// never sees these blocks (messages.ts), and a Chat Completions server never sees another's.

import { AnswerLost, type Call, type Endpoint, type Message, type MessageParam, ProviderError, type Tool } from './message';
import { chatTokens } from './tokens';

type ChatPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ChatPart[] }
  | {
      role: 'assistant';
      content: string | null;
      reasoning_content?: string;
      tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

/** The signature of a thinking block that holds the reasoning a Chat Completions server at `baseUrl` sent. */
export const reasoningMark = (baseUrl: string): string => `chat-completions ${baseUrl.replace(/\/+$/, '')}`;

/** Whether a thinking block holds a Chat Completions server's reasoning, which no Messages server can verify. */
export const isChatReasoning = (signature: string): boolean => signature.startsWith('chat-completions ');

/**
 * The conversation as chat messages, for the server at `baseUrl`. A tool's picture follows the tool messages as the person's, and the person's own
 * pictures (each marked frame) go with their words: the model reads images.
 */
export function toChat(system: string, messages: MessageParam[], baseUrl: string): ChatMessage[] {
  const mark = reasoningMark(baseUrl);
  const out: ChatMessage[] = [{ role: 'system', content: system }];
  for (const message of messages) {
    const blocks = typeof message.content === 'string' ? [{ type: 'text' as const, text: message.content }] : (message.content ?? []);
    if (message.role === 'assistant') {
      const text = blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      const calls = blocks.flatMap((b) =>
        b.type === 'tool_use'
          ? [{ id: b.id, type: 'function' as const, function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }]
          : [],
      );
      // Only the reasoning this server wrote goes back, as it came: '' included, where it reasoned nothing aloud.
      const reasoning = blocks.flatMap((b) => (b.type === 'thinking' && b.signature === mark ? [b.thinking] : []));
      // A reply that said and called nothing: servers refuse a message with neither.
      if (!text && !calls.length) continue;
      out.push({
        role: 'assistant',
        content: text || null,
        ...(reasoning.length ? { reasoning_content: reasoning.join('') } : {}),
        ...(calls.length ? { tool_calls: calls } : {}),
      });
      continue;
    }
    const parts: ChatPart[] = [];
    const pictures: ChatPart[] = [];
    for (const block of blocks) {
      if (block.type === 'text') parts.push({ type: 'text', text: block.text });
      else if (block.type === 'image' && block.source.type === 'base64') {
        parts.push({ type: 'image_url', image_url: { url: `data:${block.source.media_type};base64,${block.source.data}` } });
      } else if (block.type === 'tool_result') {
        const content = typeof block.content === 'string' ? [{ type: 'text' as const, text: block.content }] : (block.content ?? []);
        const words = content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n');
        out.push({ role: 'tool', tool_call_id: block.tool_use_id, content: (block.is_error ? 'Error: ' : '') + (words || '(no text)') });
        for (const c of content) {
          if (c.type === 'image' && c.source.type === 'base64') {
            pictures.push({ type: 'image_url', image_url: { url: `data:${c.source.media_type};base64,${c.source.data}` } });
          }
        }
      }
    }
    if (pictures.length) out.push({ role: 'user', content: [{ type: 'text', text: 'The picture the tool returned:' }, ...pictures] });
    if (parts.length) out.push({ role: 'user', content: parts.length === 1 && parts[0]!.type === 'text' ? parts[0]!.text : parts });
  }
  return out;
}

const STOPS: Record<string, Message['stop_reason']> = {
  stop: 'end_turn',
  tool_calls: 'tool_use',
  function_call: 'tool_use',
  length: 'max_tokens',
  content_filter: 'refusal',
};

interface Chunk {
  choices?: {
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: Record<string, unknown> | null;
  error?: { message?: string };
}

const OPEN = '<think>';
const CLOSE = '</think>';

/**
 * Takes a reply's text as it streams and gives what is the answer: some servers put a model's thinking in the text,
 * inside `<think>` tags that open the reply. A tag may come in pieces, so what might still be one is held back; the same
 * tag further on is the answer's own words.
 */
export function withoutThinking(): (piece: string, last?: boolean) => string {
  let held = '';
  let where: 'start' | 'thinking' | 'after' | 'answer' = 'start';
  return (piece, last = false) => {
    if (where === 'answer') return piece;
    held += piece;
    if (where === 'start') {
      const text = held.trimStart();
      if (!last && text.length < OPEN.length && OPEN.startsWith(text)) return '';
      if (text.startsWith(OPEN)) where = 'thinking';
      else {
        where = 'answer';
        return held;
      }
    }
    if (where === 'thinking') {
      const end = held.indexOf(CLOSE);
      if (end < 0) return '';
      held = held.slice(end + CLOSE.length);
      where = 'after';
    }
    // The blank lines between the thinking and the answer are neither's.
    held = held.trimStart();
    if (!held) return '';
    where = 'answer';
    return held;
  };
}

/** Reads the event stream of the server at `baseUrl` into a message in the Messages shape; one cut short is `AnswerLost`. */
export async function readStream(
  body: ReadableStream<Uint8Array>,
  model: string,
  baseUrl: string,
  onText: (text: string) => void,
): Promise<Message> {
  let text = '';
  // Undefined until the server sends the field: a model that does not reason sends none, or null.
  let reasoning: string | undefined;
  let finish: string | null = null;
  let ended = false;
  const answer = withoutThinking();
  const say = (piece: string) => {
    text += piece;
    if (piece) onText(piece);
  };
  // In the Messages shape, the cached prompt apart (tokens.ts).
  let usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, reasoning_tokens: 0 };
  const calls = new Map<number, { id: string; name: string; args: string }>();
  const decoder = new TextDecoder();
  let pending = '';

  const take = (line: string) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (data === '[DONE]') ended = true;
    if (!data || ended) return;
    const chunk = JSON.parse(data) as Chunk;
    if (chunk.error) throw new ProviderError(500, chunk.error.message ?? 'The provider reported an error mid-answer.');
    if (chunk.usage) {
      const tokens = chatTokens(chunk.usage);
      usage = { input_tokens: tokens.input, output_tokens: tokens.output, cache_read_input_tokens: tokens.cacheRead, reasoning_tokens: tokens.reasoning };
    }
    for (const choice of chunk.choices ?? []) {
      const delta = choice.delta ?? {};
      if (typeof delta.reasoning_content === 'string') reasoning = (reasoning ?? '') + delta.reasoning_content;
      if (delta.content) say(answer(delta.content));
      for (const [i, call] of (delta.tool_calls ?? []).entries()) {
        const index = call.index ?? i;
        const known = calls.get(index) ?? { id: '', name: '', args: '' };
        if (call.id) known.id = call.id;
        if (call.function?.name) known.name += call.function.name;
        if (call.function?.arguments) known.args += call.function.arguments;
        calls.set(index, known);
      }
      if (choice.finish_reason) finish = choice.finish_reason;
    }
  };

  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? '';
    lines.forEach(take);
  }
  try {
    take(pending);
  } catch (error) {
    // Half a line, where the connection closed: whether the answer was whole is decided below.
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (!ended && !finish) throw new AnswerLost();
  say(answer('', true));

  const content: Message['content'] = [];
  if (reasoning !== undefined) {
    content.push({ type: 'thinking', thinking: reasoning, signature: reasoningMark(baseUrl) } as Message['content'][number]);
  }
  if (text) content.push({ type: 'text', text, citations: null } as Message['content'][number]);
  for (const [index, call] of [...calls].sort(([a], [b]) => a - b)) {
    let input: unknown;
    try {
      input = call.args.trim() ? JSON.parse(call.args) : {};
    } catch {
      input = { invalid_arguments: call.args };
    }
    content.push({ type: 'tool_use', id: call.id || `call_${index}`, name: call.name, input } as Message['content'][number]);
  }
  // Some servers end a turn with tool calls as `stop`; the calls decide.
  const stop = calls.size && finish !== 'length' ? 'tool_use' : (STOPS[finish ?? 'stop'] ?? 'end_turn');
  return { id: 'chat', type: 'message', role: 'assistant', model, content, stop_reason: stop, usage } as unknown as Message;
}

/** What a host asks of each answer: the most it may write, and how hard the model reasons. The server's own without them. */
export interface ChatOptions {
  maxTokens?: number;
  effort?: string;
}

export function chatCaller(provider: Endpoint, system: string, tools: Tool[], { maxTokens, effort }: ChatOptions = {}): Call {
  const functions = tools.map((t) => ({
    type: 'function' as const,
    function: { name: t.name, description: t.description, parameters: t.input_schema },
  }));
  return async (messages, onText, signal) => {
    const response = await provider.fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        ...(provider.key ? { authorization: `Bearer ${provider.key}` } : {}),
      },
      body: JSON.stringify({
        model: provider.model,
        messages: toChat(system, messages, provider.baseUrl),
        ...(functions.length ? { tools: functions } : {}),
        ...(maxTokens ? { max_tokens: maxTokens } : {}),
        ...(effort ? { reasoning_effort: effort } : {}),
        stream: true,
        stream_options: { include_usage: true },
      }),
    });
    if (!response.ok || !response.body) {
      const detail = (await response.text().catch(() => '')).slice(0, 500);
      let reason = detail;
      try {
        reason = (JSON.parse(detail) as { error?: { message?: string } }).error?.message ?? detail;
      } catch {
        // not JSON: the text as it came
      }
      throw new ProviderError(response.status, reason || response.statusText);
    }
    return readStream(response.body, provider.model, provider.baseUrl, onText);
  };
}
