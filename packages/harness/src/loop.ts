// A turn: the model is called with the conversation, the tools it asks for are run, their results go back, and so on
// until it ends its turn, a tool waits for the person, the person stops it, it gets nowhere, or it reaches MAX_CALLS. The conversation is kept as the protocol's
// own messages, so it can be sent back exactly as it was (thinking blocks included).

import { answerUnanswered } from './context';
import type { Block, Call, MessageParam, ResultContent } from './message';
import { NO_TOKENS, type Tokens, addTokens, messageTokens } from './tokens';

/** Model calls in one turn before the agent is stopped. */
export const MAX_CALLS = 40;

/** A tool the model asked for. */
export interface ToolUse {
  id: string;
  name: string;
  input: unknown;
}

export interface ToolResult {
  ok: boolean;
  /** What the model reads. */
  content: ResultContent;
  /** The turn ends once this step's tools have run: the person's answer is their next message. */
  ends?: boolean;
}

/** A tool that waits for the person, for longer than the host holds a turn: the turn ends, and goes on once it is answered. */
export const WAITING = 'waiting';

export interface Turn {
  messages: MessageParam[];
  /**
   * The person's message: their words, and anything that goes with them. None goes on with a turn that waited, whose
   * calls the host has answered in `messages`. A host that runs another turn while one waits answers the waiting calls
   * first, as still waiting, and brings the decision back as a turn of its own, in its `content`.
   */
  content?: string | Block[];
  call: Call;
  /**
   * Runs one tool; a tool that fails says so in its result. One that throws ends the turn as failed, once the results of
   * the calls beside it are kept.
   */
  run(use: ToolUse): Promise<ToolResult | typeof WAITING>;
  /** Whether a call only reads, so it may run beside the calls next to it that do; none run together without it. */
  reads?(use: ToolUse): boolean;
  /** Hears the reply as the model writes it. */
  onText(text: string): void;
  /** Hears, after each call, how many tokens of context it read. */
  onContext?(used: number): void;
  /** Called after every step, to keep the conversation. */
  save(messages: MessageParam[]): Promise<void>;
  /**
   * The step hook: called before each model call with the conversation, it returns what is sent. It may add to the
   * conversation itself (a message the person sent mid-turn), keeping what it adds; what it leaves out of what is sent
   * (an old picture) stays in the conversation. Called once more when the model ends its turn: a conversation it grew
   * then goes to the model, and the turn goes on. None sends the conversation as it is.
   */
  step?(messages: MessageParam[]): Promise<MessageParam[]>;
  /** Model calls left to the turn; MAX_CALLS without it. */
  maxCalls?: number;
  signal: AbortSignal;
}

/**
 * How a turn ended, for the host to say in its own words: the model finished, a tool waits for the person, the person
 * stopped it, it reached its calls, nothing it tried worked for MAX_FAILURES steps, the model declined, its reply was cut at its length limit, or
 * something failed.
 */
export type TurnEnd = { why: 'done' | 'waiting' | 'stopped' | 'limit' | 'stuck' | 'refused' | 'cut' } | { why: 'failed'; error: unknown };

/** Steps in a row that may do nothing, every call of theirs failed, before the turn ends as stuck. */
export const MAX_FAILURES = 5;
/** Replies in a row their length limit may cut before the turn ends: each is a whole reply's worth of tokens. */
const MAX_CUTS = 2;

/** What the model reads for the calls of a reply its length limit cut: the last may be half written, so none ran. */
const CUT_SHORT = 'Not run: your reply reached its length limit before this was whole. Do not send the same call again; send a shorter one, or split the work into several.';

/**
 * Runs one turn on `messages`, which it extends in place, and says how it ended; finishing the turn (its record and
 * what the person is told) is the host's. Never throws: a failure is how the turn ended.
 */
export async function runTurn(turn: Turn): Promise<{ end: TurnEnd; tokens: Tokens; calls: number }> {
  const { messages, signal } = turn;
  const step = turn.step ?? (async (conversation: MessageParam[]) => conversation);
  let tokens = NO_TOKENS;
  let made = 0;
  let end: TurnEnd | undefined;
  /** What the step hook gave when the model ended its turn and the conversation grew, sent next. */
  let next: MessageParam[] | undefined;
  // After words that came too late for the last turn, this follows another user message: the Messages API combines
  // consecutive user turns into one, and Chat Completions takes them as two.
  let failures = 0;
  let cuts = 0;
  try {
    answerUnanswered(messages);
    if (turn.content !== undefined) {
      messages.push({ role: 'user', content: turn.content });
      await turn.save(messages);
    }
    for (let calls = 0; ; calls++) {
      if (calls === (turn.maxCalls ?? MAX_CALLS)) {
        end = { why: 'limit' };
        break;
      }
      const last = messages.at(-1);
      const sent = next ?? (await step(messages));
      // The person said something new, in a message of its own or joined to the last, so what failed before may not now.
      if (next || messages.at(-1) !== last) failures = 0;
      next = undefined;
      const reply = await turn.call(sent, turn.onText, signal);
      const spent = messageTokens(reply.usage);
      tokens = addTokens(tokens, spent);
      made++;
      // What this call read: its whole prompt, cached or not.
      turn.onContext?.(spent.input + spent.cacheRead + spent.cacheWrite);
      // A reply that says nothing is not kept: no protocol takes an empty message back.
      if (reply.content.length) {
        messages.push({ role: 'assistant', content: reply.content });
        await turn.save(messages);
      }

      const cut = reply.stop_reason === 'max_tokens' || reply.stop_reason === 'model_context_window_exceeded';
      const uses = reply.content.filter((block) => block.type === 'tool_use');
      if (reply.stop_reason === 'refusal') end = { why: 'refused' };
      else if (cut && !uses.length) end = { why: 'cut' };
      if (uses.length === 0 || end) {
        // A tool call the model never finished is answered, so the conversation stays valid.
        if (uses.length) {
          messages.push({
            role: 'user',
            content: uses.map((use) => ({ type: 'tool_result' as const, tool_use_id: use.id, is_error: true, content: 'Not run.' })),
          });
          await turn.save(messages);
        }
        if (end || signal.aborted) break;
        // A message the person sent while the model wrote its answer joins now, and the model answers it.
        const answered = messages.at(-1);
        const grown = await step(messages);
        if (messages.at(-1) === answered) break;
        next = grown;
        cuts = 0;
        continue;
      }

      const run = async (use: ToolUse): Promise<ToolResult | typeof WAITING> => {
        if (cut) return { ok: false, content: CUT_SHORT };
        return signal.aborted ? { ok: false, content: 'Stopped by the person.' } : turn.run(use);
      };
      const results: { use: ToolUse; result: ToolResult | typeof WAITING }[] = [];
      let thrown: { error: unknown } | undefined;
      for (let at = 0; at < uses.length && !thrown; ) {
        let to = at + 1;
        if (turn.reads?.(uses[at]!)) while (to < uses.length && turn.reads(uses[to]!)) to++;
        const ran = await Promise.allSettled(uses.slice(at, to).map(async (use) => ({ use, result: await run(use) })));
        for (const one of ran) {
          if (one.status === 'fulfilled') results.push(one.value);
          else thrown ??= { error: one.reason };
        }
        at = to;
      }
      const content = results.flatMap(({ use, result }) =>
        result === WAITING ? [] : [{ type: 'tool_result' as const, tool_use_id: use.id, content: result.content, ...(result.ok ? {} : { is_error: true }) }],
      );
      if (content.length) {
        messages.push({ role: 'user', content });
        await turn.save(messages);
      }
      if (thrown) throw thrown.error;
      if (signal.aborted) break;
      // The calls beside a waiting one have run: the model asked for them together, not on the person's answer.
      if (results.some(({ result }) => result === WAITING)) {
        end = { why: 'waiting' };
        break;
      }
      if (results.some(({ result }) => result !== WAITING && result.ends)) break;
      cuts = cut ? cuts + 1 : 0;
      failures = results.some(({ result }) => result !== WAITING && result.ok) ? 0 : failures + 1;
      if (cuts === MAX_CUTS) end = { why: 'cut' };
      else if (failures === MAX_FAILURES) end = { why: 'stuck' };
      if (end) break;
    }
  } catch (error) {
    end = signal.aborted ? { why: 'stopped' } : { why: 'failed', error };
  }
  return { end: end ?? { why: signal.aborted ? 'stopped' : 'done' }, tokens, calls: made };
}
