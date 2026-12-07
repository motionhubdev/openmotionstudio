// One call to the model, its answer streamed. The conversation is kept in the Anthropic
// Messages shape whatever the provider speaks: a Messages server is called through the
// official SDK, and a Chat Completions server through openai.ts, which translates. Anthropic's
// own API gets what only it understands: server-side refusal fallbacks, an effort setting,
// automatic prompt caching of the conversation and the clearing of old tool results.

import Anthropic from '@anthropic-ai/sdk';
import type { Provider } from '../providers';
import { offering, wayAt } from '../models/catalogue';
import { ProviderError, chatCaller, isChatReasoning } from './openai';

export type Message = Anthropic.Beta.BetaMessage;
export type MessageParam = Anthropic.Beta.BetaMessageParam;

/** Calls the model with the conversation; `onText` hears the reply as it is written. */
export type Call = (messages: MessageParam[], onText: (text: string) => void, signal: AbortSignal) => Promise<Message>;

/** Room for a whole film file in one tool call. Streaming keeps a large reply clear of HTTP timeouts. */
const MAX_TOKENS = 64_000;

export function caller(provider: Provider, system: string, tools: Anthropic.Beta.BetaTool[]): Call {
  return provider.protocol === 'openai' ? chatCaller(provider, system, tools) : messagesCaller(provider, system, tools);
}

/** A context window to size the clearing by when the catalogue does not know the model's. */
const ASSUMED_WINDOW = 200_000;

/**
 * Anthropic's clearing of old tool results (context editing), sized by the model's context window. Old stills and
 * file reads are most of a long turn's growth; the oldest results go first, the last few are kept, a person's answer
 * (`ask_person`) and every tool call stay. A clearing rewrites the cached conversation, so it starts late and clears
 * a large batch at once: clears stay rare and each new cached prefix lasts.
 */
export function clearing(provider: Pick<Provider, 'offering' | 'baseUrl' | 'model'>): Anthropic.Beta.BetaContextManagementConfig {
  const way = offering(provider.offering) ?? wayAt(provider.baseUrl);
  const window = way?.offering.models.find((m) => m.id === provider.model)?.context ?? ASSUMED_WINDOW;
  const trigger = Math.min(Math.floor(window / 2), 200_000);
  return {
    edits: [
      {
        type: 'clear_tool_uses_20250919',
        trigger: { type: 'input_tokens', value: trigger },
        keep: { type: 'tool_uses', value: 6 },
        clear_at_least: { type: 'input_tokens', value: Math.floor(trigger / 4) },
        exclude_tools: ['ask_person'],
      },
    ],
  };
}

/**
 * The conversation for a Messages server: without the reasoning a Chat Completions server wrote (openai.ts), whose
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

function messagesCaller(provider: Provider, system: string, tools: Anthropic.Beta.BetaTool[]): Call {
  // Only the provider's own key: nothing the SDK would read from the environment or a profile.
  const client = new Anthropic({ apiKey: provider.key, authToken: null, baseURL: provider.baseUrl, maxRetries: 2 });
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
          context_management: clearing(provider),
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

/** What the person is told when a call fails: the provider's own reason, never the key. */
export function failure(error: unknown, provider: string): string {
  if (error instanceof ProviderError) {
    if (error.status === 401) return `${provider} refused the key. Check it in Settings.`;
    if (error.status === 403) return `${provider} does not allow this key to use the model.`;
    if (error.status === 404) return `${provider} has no such model, or the address is wrong.`;
    if (error.status === 429) return `${provider} is limiting requests. Try again in a moment.`;
    return `${provider} answered ${error.status}: ${error.message}`;
  }
  if (error instanceof TypeError && error.message === 'fetch failed') return `${provider} could not be reached.`;
  if (error instanceof Anthropic.AuthenticationError) return `${provider} refused the key. Check it in Settings.`;
  if (error instanceof Anthropic.PermissionDeniedError) return `${provider} does not allow this key to use the model.`;
  if (error instanceof Anthropic.NotFoundError) return `${provider} has no such model, or the address is wrong.`;
  if (error instanceof Anthropic.RateLimitError) return `${provider} is limiting requests. Try again in a moment.`;
  if (error instanceof Anthropic.APIConnectionError) return `${provider} could not be reached: ${error.message}`;
  if (error instanceof Anthropic.APIError) return `${provider} answered ${error.status ?? 'with an error'}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}
