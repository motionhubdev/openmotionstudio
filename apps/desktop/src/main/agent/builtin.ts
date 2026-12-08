// The built-in agent as an AgentSession (harness.ts): the Studio's own loop (loop.ts, ADR 0039) on the person's
// provider, with the Studio's tools in-process. Its native session is the protocol's own messages the workspace keeps
// in `.oms/native-session.json` (`NATIVE_SESSION`), given with each turn; what the person sees is the panel's items,
// kept apart (ADR 0040). The adapter is kept for the project, as the person's own agents' are; `open` gives it the turn's conversation, model and tools, which change between turns.
// Its step hook (loop.ts) joins what the person sends mid-turn (steer) and leaves old stills out of what is sent, and
// at a turn's first step compacts the conversation once its last call filled COMPACT_AT of the model's window: a
// summary takes the place of all but the latest finished turn and the new message. The person's Compress does the same
// between turns, keeping the latest turn. Either way only the native session changes; a failed summary changes nothing.

import type Anthropic from '@anthropic-ai/sdk';
import type { AgentEvent, Notice, Tokens } from '../../shared/api';
import { type AgentCaps, type AgentSession, type TurnOutcome, COMPACTED } from './harness';
import { COMPACT_AT, type Turn, compact, compactionCut, pruneStills, runTurn } from './loop';
import type { MessageParam } from './model';
import { NO_TOKENS, addTokens } from '../usage';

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

/** Turns kept as they are by a compaction at a turn's start: the latest finished one, and the message just sent. */
const KEEP_AT_START = 2;
/** Turns kept as they are by the person's Compress, between turns: the latest. */
const KEEP_ON_REQUEST = 1;

/** What compacting took, for the turn's usage. */
interface Compacting {
  tokens: Tokens;
  calls: number;
  /** Why it failed, for the person, when it did. */
  failed?: string;
}

export class BuiltInAdapter implements AgentSession {
  readonly caps: AgentCaps = { steer: true, compact: true };
  private opening?: BuiltInOpening;
  /** What the person sent while the turn runs, joined at its next step; none while no turn runs. */
  private steered?: Anthropic.Beta.BetaContentBlockParam[];
  /** How many tokens the conversation's last model call read, while the project is open; unknown before its first. */
  private used?: number;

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
    let first = true;
    const compacting: Compacting = { tokens: NO_TOKENS, calls: 0 };
    const step = async (messages: MessageParam[]) => {
      // A turn's boundary is its first step: the person's message is in, and nothing of the turn has run.
      if (first && this.full(context.window)) await this.compactKeeping(messages, KEEP_AT_START, emit, signal, compacting);
      first = false;
      return this.step(messages, context.save);
    };
    const heard = (event: AgentEvent) => {
      if (event.type === 'context') this.used = event.used;
      emit(event);
    };
    const { ok, notice, usage } = await runTurn({ ...context, content, emit: heard, signal, step }, failure);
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
    // A compaction that failed changed nothing, and the turn went on: said at its end as its notice, or, when the turn
    // has one of its own, beside it (`compaction`, which the workspace logs and adds to the end).
    let compaction: string | undefined;
    if (compacting.failed && !kept) kept = { text: compacting.failed, error: false };
    else if (compacting.failed) compaction = compacting.failed;
    const { input, cacheRead, cacheWrite, output, reasoning, calls } = usage;
    return {
      ok: ok && (kept === notice || !kept?.error),
      notice: kept,
      ...(compaction ? { compaction } : {}),
      spent: { tokens: addTokens({ input, cacheRead, cacheWrite, output, reasoning }, compacting.tokens), calls: calls + compacting.calls, model },
    };
  }

  /** Whether the conversation's last call filled the model's window past COMPACT_AT; never without a window. */
  private full(window: number | undefined): boolean {
    return !!window && this.used !== undefined && this.used >= window * COMPACT_AT;
  }

  /**
   * Compacts `messages` keeping the latest `keep` turns: written to the native session (`NATIVE_SESSION`) before the
   * conversation in hand changes, so a summary that fails, or cannot be kept, leaves both as they were. The marker says it happened. A
   * conversation with nothing older than those turns is left alone, with no call.
   */
  private async compactKeeping(
    messages: MessageParam[],
    keep: number,
    emit: (event: AgentEvent) => void,
    signal: AbortSignal,
    into: Compacting,
  ): Promise<'compacted' | 'nothing' | 'failed'> {
    if (!compactionCut(messages, keep)) return 'nothing';
    const { call, save, failure } = this.opening!;
    const next = [...messages];
    const done = await compact(next, keep, call, signal, failure);
    into.tokens = addTokens(into.tokens, done.tokens);
    into.calls += done.calls;
    if (!done.ok) {
      into.failed = `The conversation could not be compacted: ${done.reason} It goes on as it was.`;
      return 'failed';
    }
    try {
      await save(next);
    } catch (error) {
      into.failed = `The compacted conversation could not be kept: ${error instanceof Error ? error.message : String(error)} It goes on as it was.`;
      return 'failed';
    }
    messages.splice(0, messages.length, ...next);
    // What the model read is no longer what the conversation holds; the next call says how full it is.
    this.used = undefined;
    emit(COMPACTED);
    return 'compacted';
  }

  /** The person's Compress: the conversation compacted now, between turns, keeping the latest turn. */
  async compact(emit: (event: AgentEvent) => void, signal: AbortSignal): Promise<TurnOutcome> {
    const opening = this.opening;
    if (!opening) throw new Error('The built-in agent was not opened for this turn.');
    const compacting: Compacting = { tokens: NO_TOKENS, calls: 0 };
    const done = await this.compactKeeping(opening.messages, KEEP_ON_REQUEST, emit, signal, compacting);
    const spent = { tokens: compacting.tokens, calls: compacting.calls, model: opening.model };
    if (done === 'compacted') return { ok: true, spent };
    if (done === 'nothing') return { ok: true, notice: { text: 'There is nothing to compact yet.', error: false }, spent };
    const notice: Notice = signal.aborted ? { text: 'Stopped.', error: false } : { text: compacting.failed!, error: true };
    return { ok: false, notice, spent };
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
