// The conversation's shape: the Anthropic Messages protocol's own, whatever the provider speaks. A Messages server is
// called through the official SDK (messages.ts), and a Chat Completions server through a translation (chat.ts).

import type Anthropic from '@anthropic-ai/sdk';

export type Message = Anthropic.Beta.BetaMessage;
export type MessageParam = Anthropic.Beta.BetaMessageParam;
/** A block of a message to the model: words, a picture, a tool's result. */
export type Block = Anthropic.Beta.BetaContentBlockParam;
/** What a tool's result says to the model. */
export type ResultContent = Anthropic.Beta.BetaToolResultBlockParam['content'];
/** A tool as the model is told of it. */
export type Tool = Anthropic.Beta.BetaTool;

/** Calls the model with the conversation; `onText` hears the reply as it is written. */
export type Call = (messages: MessageParam[], onText: (text: string) => void, signal: AbortSignal) => Promise<Message>;

/** Where a model is called, by whom, and through which `fetch`. */
export interface Endpoint {
  baseUrl: string;
  /** '' for a server that needs none. */
  key: string;
  model: string;
  fetch: typeof fetch;
}

/** An answer that stopped before the model finished it: what came of it is not an answer. */
export class AnswerLost extends Error {
  constructor() {
    super('The answer stopped before it was finished.');
  }
}

/** A provider's answer that is not a success: its status and its own words. */
export class ProviderError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
