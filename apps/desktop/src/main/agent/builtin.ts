// The built-in agent as an AgentSession (harness.ts): the Studio's own loop (loop.ts, ADR 0039) on the person's
// provider, with the Studio's tools in-process. Its native session is the protocol's own messages the workspace keeps
// in `.oms/native-session.json` (`NATIVE_SESSION`), given with each turn; what the person sees is the panel's items,
// kept apart (ADR 0040). The adapter is kept for the project, as the person's own agents' are; `open` gives it the turn's conversation, model and tools, which change between turns.
// Its step hook (loop.ts) joins what the person sends mid-turn (steer) and leaves old stills out of what is sent.

import type Anthropic from '@anthropic-ai/sdk';
import type { AgentEvent } from '../../shared/api';
import type { AgentCaps, AgentSession, TurnOutcome } from './harness';
import { type Turn, pruneStills, runTurn } from './loop';
import type { MessageParam } from './model';

/**
 * The built-in agent's native session in a project's `.oms/`: the protocol's messages, which the Studio may replace
 * (ADR 0040). An earlier release's `session.json` is never read or written.
 */
export const NATIVE_SESSION = 'native-session.json';

/** What a built-in turn runs with: the conversation, the model's call, the Studio's tools and the provider's model. */
export interface BuiltInOpening extends Omit<Turn, 'content' | 'emit' | 'signal' | 'step'> {
  /** The provider's model, which the turn runs on. */
  model: string;
  /** What the person reads of a failed call to the provider. */
  failure(error: unknown): string;
}

/**
 * The person's words joined to the conversation: after the tools' results when the last message holds them (the model
 * reads them together, and a user message may carry text after its results), else as a message of their own.
 */
export function joinSteered(messages: MessageParam[], steered: Anthropic.Beta.BetaContentBlockParam[]): void {
  const last = messages.at(-1);
  if (last?.role === 'user' && Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_result')) {
    messages[messages.length - 1] = { ...last, content: [...last.content, ...steered] };
  } else {
    messages.push({ role: 'user', content: steered });
  }
}

export class BuiltInAdapter implements AgentSession {
  readonly caps: AgentCaps = { steer: true };
  private opening?: BuiltInOpening;
  /** What the person sent while the turn runs, joined at its next step; none while no turn runs. */
  private steered?: Anthropic.Beta.BetaContentBlockParam[];

  /** Gives the next turn its conversation, model and tools. */
  open(opening: BuiltInOpening): void {
    this.opening = opening;
  }

  /** Its cards are put by the Studio's tools themselves (`ToolContext`), not through `ask`. */
  async turn(content: Anthropic.Beta.BetaContentBlockParam[], emit: (event: AgentEvent) => void, signal: AbortSignal): Promise<TurnOutcome> {
    const opening = this.opening;
    if (!opening) throw new Error('The built-in agent was not opened for this turn.');
    const { model, failure, ...context } = opening;
    this.steered = [];
    const { ok, notice, usage } = await runTurn({ ...context, content, emit, signal, step: (messages) => this.step(messages, context.save) }, failure);
    // Words that came after the turn's last step (it was stopped, or ended on a notice) are kept, unanswered.
    const late = this.steered;
    this.steered = undefined;
    let kept = notice;
    if (late?.length) {
      joinSteered(context.messages, late);
      try {
        await context.save(context.messages);
      } catch (error) {
        kept = { text: `What you sent as the turn ended could not be kept: ${error instanceof Error ? error.message : String(error)}`, error: true };
      }
    }
    const { input, cacheRead, cacheWrite, output, reasoning, calls } = usage;
    return { ok: ok && kept === notice, notice: kept, spent: { tokens: { input, cacheRead, cacheWrite, output, reasoning }, calls, model } };
  }

  /** The step hook: the person's words joined and kept, and what is sent without the oldest stills. */
  private async step(messages: MessageParam[], save: (messages: MessageParam[]) => Promise<void>): Promise<MessageParam[]> {
    if (this.steered?.length) {
      joinSteered(messages, this.steered.splice(0));
      await save(messages);
    }
    return pruneStills(messages);
  }

  steer(content: Anthropic.Beta.BetaContentBlockParam[]): boolean {
    if (!this.steered) return false;
    this.steered.push(...content);
    return true;
  }

  close(): void {
    this.steered = undefined;
  }
}
