// The built-in agent as an AgentSession (harness.ts): the Studio's own loop (loop.ts, ADR 0039) on the person's
// provider, with the Studio's tools in-process. Its native session is the conversation the workspace keeps in
// `.oms/session.json`, given with each turn as the protocol's own messages, so an adapter is made for each turn.

import type Anthropic from '@anthropic-ai/sdk';
import type { AgentEvent } from '../../shared/api';
import type { AgentCaps, AgentSession, TurnOutcome } from './harness';
import { type Turn, runTurn } from './loop';

export class BuiltInAdapter implements AgentSession {
  readonly caps: AgentCaps = { steer: false };

  constructor(
    /** The conversation, the model's call and the Studio's tools for this turn. */
    private readonly context: Omit<Turn, 'content' | 'emit' | 'signal'>,
    /** The provider's model, which the turn ran on. */
    private readonly model: string,
    /** What the person reads of a failed call to the provider. */
    private readonly failure: (error: unknown) => string,
  ) {}

  /** Its cards are put by the Studio's tools themselves (`ToolContext`), not through `ask`. */
  async turn(content: Anthropic.Beta.BetaContentBlockParam[], emit: (event: AgentEvent) => void, signal: AbortSignal): Promise<TurnOutcome> {
    const { ok, notice, usage } = await runTurn({ ...this.context, content, emit, signal }, this.failure);
    const { input, cacheRead, cacheWrite, output, reasoning, calls } = usage;
    return { ok, notice, spent: { tokens: { input, cacheRead, cacheWrite, output, reasoning }, calls, model: this.model } };
  }

  steer(): boolean {
    return false;
  }

  close(): void {}
}
