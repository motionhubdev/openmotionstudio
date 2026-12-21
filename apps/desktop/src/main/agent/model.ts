// The model a person's provider offers, called through the Studio's network by the protocol it speaks
// (`@motionhub/harness`), and what the person reads when a call fails.

import Anthropic from '@anthropic-ai/sdk';
import { AnswerLost, type Call, ProviderError, type Tool, chatCaller, messagesCaller } from '@motionhub/harness';
import { studioFetch } from '../network';
import type { Provider } from '../providers';
import { contextWindow } from '../models/catalogue';

export function caller(provider: Provider, system: string, tools: Tool[]): Call {
  const endpoint = { baseUrl: provider.baseUrl, key: provider.key, model: provider.model, fetch: studioFetch };
  if (provider.protocol === 'openai') return chatCaller(endpoint, system, tools);
  // A person's answer is never cleared from a long conversation.
  return messagesCaller(endpoint, system, tools, { window: contextWindow(provider), kept: ['ask_person'] });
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
  if (error instanceof AnswerLost) return `${provider} stopped before its answer was finished. Send the message again.`;
  if (error instanceof TypeError && error.message === 'fetch failed') return `${provider} could not be reached.`;
  if (error instanceof Anthropic.AuthenticationError) return `${provider} refused the key. Check it in Settings.`;
  if (error instanceof Anthropic.PermissionDeniedError) return `${provider} does not allow this key to use the model.`;
  if (error instanceof Anthropic.NotFoundError) return `${provider} has no such model, or the address is wrong.`;
  if (error instanceof Anthropic.RateLimitError) return `${provider} is limiting requests. Try again in a moment.`;
  if (error instanceof Anthropic.APIConnectionError) return `${provider} could not be reached: ${error.message}`;
  if (error instanceof Anthropic.APIError) return `${provider} answered ${error.status ?? 'with an error'}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}
