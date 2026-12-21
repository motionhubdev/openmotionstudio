// A call to a server that speaks the Anthropic Messages protocol, through the official SDK. Anthropic's own API gets
// what only it understands: server-side refusal fallbacks, an effort setting, automatic prompt caching of the
// conversation and the clearing of old tool results.

import Anthropic from '@anthropic-ai/sdk';
import { isChatReasoning } from './chat';
import type { Call, Endpoint, MessageParam, Tool } from './message';

/** Room for a whole file in one tool call. Streaming keeps a large reply clear of HTTP timeouts. */
const MAX_TOKENS = 64_000;

/** A context window to size the clearing by when the host does not know the model's. */
const ASSUMED_WINDOW = 200_000;

/**
 * Anthropic's clearing of old tool results (context editing), sized by the model's context window. Old stills and
 * file reads are most of a long turn's growth; the oldest results go first, the last few are kept, and every tool
 * call and the results of the `kept` tools stay. A clearing rewrites the cached conversation, so it starts late and clears
 * a large batch at once: clears stay rare and each new cached prefix lasts.
 */
export function clearing(window = ASSUMED_WINDOW, kept: string[] = []): Anthropic.Beta.BetaContextManagementConfig {
  const trigger = Math.min(Math.floor(window / 2), 200_000);
  return {
    edits: [
      {
        type: 'clear_tool_uses_20250919',
        trigger: { type: 'input_tokens', value: trigger },
        keep: { type: 'tool_uses', value: 6 },
        clear_at_least: { type: 'input_tokens', value: Math.floor(trigger / 4) },
        exclude_tools: kept,
      },
    ],
  };
}

/**
 * The conversation for a Messages server: without the reasoning a Chat Completions server wrote (chat.ts), whose
 * thinking blocks carry no signature it could verify. Dropped the same way on every call, so the cached prefix holds;
 * a reply that was nothing but reasoning goes with it.
 */
export function forMessages(messages: MessageParam[]): MessageParam[] {
  return messages.flatMap((message) => {
    if (message.role !== 'assistant' || typeof message.content === 'string') return [message];
    const content = message.content.filter((b) => !(b.type === 'thinking' && isChatReasoning(b.signature)));
    if (content.length === message.content.length) return [message];
    return content.length ? [{ ...message, content }] : [];
  });
}

/** What a Messages call is sized by: the model's window where the host knows it, and the tools whose results stay. */
export interface MessagesOptions {
  window?: number;
  kept?: string[];
}

export function messagesCaller(provider: Endpoint, system: string, tools: Tool[], options: MessagesOptions = {}): Call {
  // Only the provider's own key: nothing the SDK would read from the environment or a profile.
  const client = new Anthropic({ apiKey: provider.key, authToken: null, baseURL: provider.baseUrl, maxRetries: 2, fetch: provider.fetch });
  const anthropic = new URL(provider.baseUrl).hostname === 'api.anthropic.com';
  return async (messages, onText, signal) => {
    const stream = client.beta.messages.stream(
      {
        model: provider.model,
        max_tokens: MAX_TOKENS,
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        tools,
        messages: forMessages(messages),
        ...(anthropic && {
          betas: ['server-side-fallback-2026-07-01', 'context-management-2025-06-27'],
          // A turn a model declines for safety goes on, on the model Anthropic routes it to.
          fallbacks: 'default',
          // Old tool results are cleared once the conversation grows long.
          context_management: clearing(options.window, options.kept),
          // Agentic work that writes and checks code repays more effort than the default.
          output_config: { effort: 'high' },
          // Caches the conversation so far, so each tool round trip reads it from the cache.
          cache_control: { type: 'ephemeral' },
        }),
      },
      { signal },
    );
    stream.on('text', onText);
    return stream.finalMessage();
  };
}
