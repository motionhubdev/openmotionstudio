// Anthropic's Messages protocol (ADR 0003), for Anthropic and the servers that speak it (MiniMax): one call to the
// model through the official SDK, its answer streamed as it is written. Anthropic's own API gets what only it
// understands: server-side refusal fallbacks, an effort setting and automatic prompt caching of the conversation.
//
// It runs in its provider's page (docs/tech/plugins.md): the SDK's requests go to the host, which sends them to that
// provider alone with the key in place of the placeholder here. The page never has the key, so the SDK's guard
// against keys in a browser is turned off on purpose.

import Anthropic from '@anthropic-ai/sdk';
import type { CallContext, PluginIo, ProtocolRequest } from '../../../src/shared/plugin';

/** Room for a whole film file in one tool call. Streaming keeps a large reply clear of HTTP timeouts. */
const MAX_TOKENS = 64_000;

/** What the SDK sends as its key: the host replaces it with the provider's, or removes it for a server with none. */
const PLACEHOLDER = 'added-by-the-studio';

/** A failure as the Studio words it for the person: the provider's status where it answered with one. */
const failed = (message: string, status?: number) => Object.assign(new Error(message), status ? { status } : {});

export async function call(request: ProtocolRequest, io: PluginIo, context: CallContext): Promise<Anthropic.Beta.BetaMessage> {
  const client = new Anthropic({ apiKey: PLACEHOLDER, authToken: null, baseURL: request.baseUrl, maxRetries: 2, dangerouslyAllowBrowser: true, fetch: io.fetch });
  const anthropic = new URL(request.baseUrl).hostname === 'api.anthropic.com';
  try {
    const stream = client.beta.messages.stream(
      {
        model: request.model,
        max_tokens: MAX_TOKENS,
        system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
        tools: request.tools as Anthropic.Beta.BetaTool[],
        messages: request.messages as Anthropic.Beta.BetaMessageParam[],
        ...(anthropic && {
          // A turn a model declines for safety goes on, on the model Anthropic routes it to.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          // Agentic work that writes and checks code repays more effort than the default.
          output_config: { effort: 'high' },
          // Caches the conversation so far, so each tool round trip reads it from the cache.
          cache_control: { type: 'ephemeral' },
        }),
      },
      { signal: context.signal },
    );
    stream.on('text', (text) => context.emit(text));
    return await stream.finalMessage();
  } catch (error) {
    if (error instanceof Anthropic.APIConnectionError) throw failed(`could not be reached: ${error.message}`);
    if (error instanceof Anthropic.APIError) throw failed(error.message, error.status);
    throw error;
  }
}

/** A connection test is a call (agent/test-connection.ts). */
export default { call };
