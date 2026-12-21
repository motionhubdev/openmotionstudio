// What a model call took, on one footing for every protocol: as the Messages API counts, the input apart from what the
// prompt cache read or wrote.

export interface Tokens {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  reasoning: number;
}

export const NO_TOKENS: Tokens = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0 };

export const addTokens = (a: Tokens, b: Tokens): Tokens => ({
  input: a.input + b.input,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  output: a.output + b.output,
  reasoning: a.reasoning + b.reasoning,
});

/** A count a provider reported, or 0 for what is not one. */
export const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** A Messages API reply's `usage` (the built-in agent, and the Chat Completions reply put in its shape). */
export function messageTokens(usage: unknown): Tokens {
  const u = (usage ?? {}) as Record<string, unknown>;
  return {
    input: count(u.input_tokens),
    cacheRead: count(u.cache_read_input_tokens),
    cacheWrite: count(u.cache_creation_input_tokens),
    output: count(u.output_tokens),
    reasoning: count(u.reasoning_tokens),
  };
}

/** A Chat Completions `usage`, whose prompt tokens include the cached ones and completion tokens the reasoning. */
export function chatTokens(usage: unknown): Tokens {
  const u = (usage ?? {}) as { prompt_tokens?: unknown; completion_tokens?: unknown; prompt_tokens_details?: { cached_tokens?: unknown }; completion_tokens_details?: { reasoning_tokens?: unknown } };
  const cached = count(u.prompt_tokens_details?.cached_tokens);
  return {
    input: Math.max(0, count(u.prompt_tokens) - cached),
    cacheRead: cached,
    cacheWrite: 0,
    output: count(u.completion_tokens),
    reasoning: count(u.completion_tokens_details?.reasoning_tokens),
  };
}
