// One call to the model, its answer streamed (ADR 0003). The conversation is kept in Anthropic's Messages shape
// whatever the provider speaks; the protocol it speaks is a protocol plugin (ADR 0028, plugins/protocol/), whose code
// runs in that provider's own page and reaches that provider alone, its key added by the host (docs/tech/plugins.md).
// This is the call into it, and what the person is told when it fails.

import type Anthropic from '@anthropic-ai/sdk';
import { PluginError, pluginHost, type PluginHost } from '../plugins/bridge';
import { providerOrigin } from '../plugins/gate';
import { requireProtocol } from '../plugins/registry';
import type { Provider } from '../providers';

export type Message = Anthropic.Beta.BetaMessage;
export type MessageParam = Anthropic.Beta.BetaMessageParam;

/** Calls the model with the conversation; `onText` hears the reply as it is written. */
export type Call = (messages: MessageParam[], onText: (text: string) => void, signal: AbortSignal) => Promise<Message>;

/** How long one model call may take, streaming a whole film file. */
const CALL_MS = 10 * 60_000;

export function caller(provider: Provider, system: string, tools: Anthropic.Beta.BetaTool[], via?: PluginHost): Call {
  const plugin = requireProtocol(provider.protocol);
  const origin = providerOrigin(provider.baseUrl);
  return async (messages, onText, signal) => {
    const value = await (via ?? pluginHost()).call(
      plugin,
      'call',
      [{ baseUrl: provider.baseUrl, model: provider.model, images: provider.images, system, tools, messages }],
      { key: provider.key, provider: { id: provider.id, origin } },
      CALL_MS,
      { signal, onEvent: (event) => typeof event === 'string' && onText(event) },
    );
    return message(value, plugin.name);
  };
}

/** The plugin's answer, checked as far as the loop and the saved conversation read it. */
function message(value: unknown, who: string): Message {
  const m = value as Partial<Message> | null;
  const blocks = Array.isArray(m?.content) ? m.content : null;
  if (!m || m.role !== 'assistant' || !blocks || !m.usage || typeof m.usage !== 'object') throw new Error(`${who} answered with something that is not a message.`);
  for (const block of blocks as { type?: unknown; id?: unknown; name?: unknown; input?: unknown; text?: unknown }[]) {
    if (typeof block?.type !== 'string') throw new Error(`${who} answered with a part that is nothing.`);
    if (block.type === 'tool_use' && (typeof block.id !== 'string' || typeof block.name !== 'string' || !block.input || typeof block.input !== 'object'))
      throw new Error(`${who} answered with a tool call that names no tool.`);
    if (block.type === 'text' && typeof block.text !== 'string') throw new Error(`${who} answered with text that is not text.`);
  }
  return m as Message;
}

/** What the person is told when a call fails: the provider's own reason, never the key. */
export function failure(error: unknown, provider: string): string {
  if (error instanceof PluginError && error.status !== undefined) {
    if (error.status === 401) return `${provider} refused the key. Check it in Settings.`;
    if (error.status === 403) return `${provider} does not allow this key to use the model.`;
    if (error.status === 404) return `${provider} has no such model, or the address is wrong.`;
    if (error.status === 429) return `${provider} is limiting requests. Try again in a moment.`;
    return `${provider} answered ${error.status}: ${error.reason}`;
  }
  if (error instanceof PluginError) {
    if (/could not be reached|Failed to fetch|fetch failed|ERR_/.test(error.reason)) return `${provider} could not be reached.`;
    return `${provider}: ${error.reason}`;
  }
  return error instanceof Error ? error.message : String(error);
}
