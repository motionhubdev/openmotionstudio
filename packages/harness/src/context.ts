// What of a conversation is sent, and what takes its place when it grows long: old pictures become a line, older turns
// a summary, and a call that never ran is answered, since every provider refuses a conversation with one unanswered.

import type { Block, Call, MessageParam } from './message';
import { NO_TOKENS, type Tokens, messageTokens } from './tokens';

/** Pictures in tools' results kept whole in what is sent to the model; older ones become a line (`prunePictures`). */
export const KEEP_PICTURES = 3;

/**
 * The conversation as it is sent, with every picture in a tool's result but the latest `keep` replaced by the line
 * `instead` gives for the call that took it: a picture is about 1,200 tokens and would otherwise go again in every
 * request. The conversation itself is left as it is. A picture the person sent with their words is kept.
 */
export function prunePictures(messages: MessageParam[], instead: (tool: string, input: unknown) => string, keep = KEEP_PICTURES): MessageParam[] {
  const named = new Map<string, { name: string; input: unknown }>();
  const pictures: { message: number; block: number }[] = [];
  messages.forEach((message, m) => {
    if (!Array.isArray(message.content)) return;
    message.content.forEach((block, b) => {
      if (block.type === 'tool_use') named.set(block.id, { name: block.name, input: block.input });
      else if (block.type === 'tool_result' && Array.isArray(block.content) && block.content.some((c) => c.type === 'image')) {
        pictures.push({ message: m, block: b });
      }
    });
  });
  const dropped = pictures.slice(0, Math.max(0, pictures.length - keep));
  if (!dropped.length) return messages;
  const sent = [...messages];
  for (const { message, block } of dropped) {
    // A tool's result is only ever in the person's side of the conversation.
    const original = sent[message]!;
    const content = [...(original.content as Block[])];
    const result = content[block] as Extract<Block, { type: 'tool_result' }>;
    const use = named.get(result.tool_use_id);
    content[block] = {
      ...result,
      content: (result.content as Exclude<typeof result.content, string | undefined>).map((c) =>
        c.type === 'image' ? { type: 'text' as const, text: instead(use?.name ?? '', use?.input) } : c,
      ),
    };
    sent[message] = { ...original, content } as MessageParam;
  }
  return sent;
}

/**
 * The share of the model's context window at which a conversation is compacted. Past it, the turn about to run and the
 * summary call itself, which reads the whole conversation once more and writes a few thousand tokens, still fit: at 75%
 * a 200k window keeps 50k free, and a 32k one 8k.
 */
export const COMPACT_AT = 0.75;

/** Whether a message is one the person wrote: a user message with no tool's result in it. */
const isAsked = (message: MessageParam): boolean =>
  message.role === 'user' && !(Array.isArray(message.content) && message.content.some((b) => b.type === 'tool_result'));

/**
 * Where a conversation is cut to compact it: everything before `at` is summarised, but the messages of `kept`, which
 * follow the summary as they are. A cut never falls between a tool call and its result, which are always an assistant
 * message and the user message after it.
 */
export interface Cut {
  at: number;
  kept: MessageParam[];
}

/** Whether a call that read `used` tokens filled a window past COMPACT_AT; never where either is unknown. */
export const isFull = (used: number | undefined, window: number | undefined): boolean => !!window && used !== undefined && used >= window * COMPACT_AT;

/** The first message of the `keep`-th last turn: a message of the person's, the first of a run of them. 0 for none older. */
function turnStart(messages: MessageParam[], keep: number): number {
  const starts = messages.flatMap((message, m) => (isAsked(message) && !(m > 0 && isAsked(messages[m - 1]!)) ? [m] : []));
  // A summary opens the run of the person's messages after it, so a conversation that is a summary and the kept turns
  // has nothing more to compact.
  return starts.at(-keep) ?? 0;
}

/** The cut that keeps the latest `keep` turns as they are; none when nothing older than them is left to compact. */
export function turnCut(messages: MessageParam[], keep: number): Cut | undefined {
  const at = turnStart(messages, keep);
  return at ? { at, kept: [] } : undefined;
}

/** Steps kept as they are by a cut inside a turn. */
const KEEP_STEPS = 2;
/** The fewest steps a cut inside a turn is worth a summary for: one made at every step would cost more than it saves. */
const WORTH_STEPS = 4;

/**
 * The cut inside the latest turn, for one that fills the window by itself: its latest steps and what the person asked
 * stay as they are. None while there is too little before them to be worth a summary.
 */
export function stepCut(messages: MessageParam[]): Cut | undefined {
  const start = turnStart(messages, 1);
  const steps = messages.flatMap((message, m) => (m > start && message.role === 'assistant' ? [m] : []));
  if (steps.length < KEEP_STEPS + WORTH_STEPS) return turnCut(messages, 1);
  // What the person asked last stays in full. What came before it in the same run, a summary or words that came too
  // late for the turn before, goes into the new summary.
  const asked = messages.slice(start, steps[0]);
  return { at: steps.at(-KEEP_STEPS)!, kept: asked.length > 1 ? asked.slice(-1) : asked };
}

/** The words a host compacts with: what the model is asked for, and the message its summary is kept in. */
export interface Summary {
  ask: string;
  keep(summary: string): string;
}

/** Why a conversation was left as it was: a stop, a failed call, or an answer that is no summary. */
export type NotCompacted = { why: 'stopped' | 'no-summary' } | { why: 'failed'; error: unknown };

/**
 * Compacts `messages` in place: a model call writes a summary of everything before the cut, and the summary takes its
 * place. What the call took is returned, for the turn's usage; when it gave no summary (`not`), the
 * conversation is left exactly as it was: nothing is lost either way.
 */
export async function compact(
  messages: MessageParam[],
  { at, kept }: Cut,
  call: Call,
  signal: AbortSignal,
  words: Summary,
  send: (messages: MessageParam[]) => MessageParam[] = (older) => older,
): Promise<{ not?: NotCompacted; tokens: Tokens; calls: number }> {
  const older = send(messages.slice(0, at));
  let reply: Awaited<ReturnType<Call>>;
  try {
    reply = await call([...older, { role: 'user', content: [{ type: 'text', text: words.ask }] }], () => {}, signal);
  } catch (error) {
    return { not: signal.aborted ? { why: 'stopped' } : { why: 'failed', error }, tokens: NO_TOKENS, calls: 0 };
  }
  const tokens = messageTokens(reply.usage);
  const summary = reply.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
  if (reply.stop_reason !== 'end_turn' || reply.content.some((b) => b.type === 'tool_use') || !summary)
    return { not: { why: 'no-summary' }, tokens, calls: 1 };
  if (signal.aborted) return { not: { why: 'stopped' }, tokens, calls: 1 };
  messages.splice(0, at, { role: 'user', content: [{ type: 'text', text: words.keep(summary) }] }, ...kept);
  return { tokens, calls: 1 };
}

/** What answers a tool call whose host closed before its result was kept: it may have run, so the model must look. */
const NO_RESULT = 'No result was recorded: this may or may not have run. Check before you do it again.';

/**
 * Answers, in place, every tool call in `messages` left without its result: the assistant's message is
 * kept before its tools run, so a host that closes meanwhile leaves its calls unanswered. The results go at the start of
 * the user message that follows, or in one of their own.
 */
export function answerUnanswered(messages: MessageParam[]): void {
  for (let at = 0; at < messages.length; at++) {
    const message = messages[at]!;
    if (message.role !== 'assistant' || !Array.isArray(message.content)) continue;
    const ids = message.content.flatMap((block) => (block.type === 'tool_use' ? [block.id] : []));
    if (!ids.length) continue;
    const next = messages[at + 1];
    const following = next?.role === 'user' ? (typeof next.content === 'string' ? [{ type: 'text' as const, text: next.content }] : next.content) : undefined;
    const answered = new Set(following?.flatMap((block) => (block.type === 'tool_result' ? [block.tool_use_id] : [])));
    const missing = ids
      .filter((id) => !answered.has(id))
      .map((id) => ({ type: 'tool_result' as const, tool_use_id: id, is_error: true, content: NO_RESULT }));
    if (!missing.length) continue;
    if (!following) {
      messages.splice(at + 1, 0, { role: 'user', content: missing });
      continue;
    }
    const results = following.filter((block) => block.type === 'tool_result');
    const rest = following.filter((block) => block.type !== 'tool_result');
    messages[at + 1] = { role: 'user', content: [...results, ...missing, ...rest] };
  }
}

/**
 * The person's words joined to the conversation: after the tools' results when the last message holds them (the model
 * reads them together, and a user message may carry text after its results), else as a message of their own.
 */
export function joinSteered(messages: MessageParam[], steered: Block[]): void {
  const last = messages.at(-1);
  if (last?.role === 'user' && Array.isArray(last.content) && last.content.some((b) => b.type === 'tool_result')) {
    messages[messages.length - 1] = { ...last, content: [...last.content, ...steered] };
  } else {
    messages.push({ role: 'user', content: steered });
  }
}
