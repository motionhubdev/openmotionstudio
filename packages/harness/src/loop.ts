// A turn: the model is called with the conversation, the tools it asks for are run in order, their results go back, and
// so on until it ends its turn, the person stops it, or it reaches MAX_CALLS. The conversation is kept as the protocol's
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

export interface Turn {
  messages: MessageParam[];
  /** The person's message: their words, and anything that goes with them. */
  content: string | Block[];
  call: Call;
  /** Runs one tool; a tool that fails says so in its result and never throws. */
  run(use: ToolUse): Promise<ToolResult>;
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
  signal: AbortSignal;
}

/**
 * How a turn ended, for the host to say in its own words: the model finished, the person stopped it, it reached
 * MAX_CALLS, the model declined, its reply was cut at its length limit, or something failed.
 */
export type TurnEnd = { why: 'done' | 'stopped' | 'limit' | 'refused' | 'cut' } | { why: 'failed'; error: unknown };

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
  answerUnanswered(messages);
  messages.push({ role: 'user', content: turn.content });
  await turn.save(messages);
  try {
    for (let calls = 0; ; calls++) {
      if (calls === MAX_CALLS) {
        end = { why: 'limit' };
        break;
      }
      const sent = next ?? (await step(messages));
      next = undefined;
      const reply = await turn.call(sent, turn.onText, signal);
      const spent = messageTokens(reply.usage);
      tokens = addTokens(tokens, spent);
      made++;
      // What this call read: its whole prompt, cached or not.
      turn.onContext?.(spent.input + spent.cacheRead + spent.cacheWrite);
      messages.push({ role: 'assistant', content: reply.content });
      await turn.save(messages);

      const uses = reply.content.filter((block) => block.type === 'tool_use');
      if (reply.stop_reason === 'refusal') end = { why: 'refused' };
      else if (reply.stop_reason === 'max_tokens') end = { why: 'cut' };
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
        const length = messages.length;
        const grown = await step(messages);
        if (messages.length === length) break;
        next = grown;
        continue;
      }

      const results: { id: string; result: ToolResult }[] = [];
      for (const use of uses) {
        const result = signal.aborted ? { ok: false, content: 'Stopped by the person.' } : await turn.run(use);
        results.push({ id: use.id, result });
      }
      messages.push({
        role: 'user',
        content: results.map(({ id, result }) => ({
          type: 'tool_result' as const,
          tool_use_id: id,
          content: result.content,
          ...(result.ok ? {} : { is_error: true }),
        })),
      });
      await turn.save(messages);
      if (signal.aborted || results.some(({ result }) => result.ends)) break;
    }
  } catch (error) {
    end = signal.aborted ? { why: 'stopped' } : { why: 'failed', error };
  }
  return { end: end ?? { why: signal.aborted ? 'stopped' : 'done' }, tokens, calls: made };
}
