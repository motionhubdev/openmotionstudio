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
 * Where the conversation is cut to compact it, keeping the latest `keep` turns as they are: the index of the message
 * that opens the `keep`-th last turn (a message of the person's, the first of a run of them), or 0 when nothing older
 * than those turns is left to compact. A turn's start never falls between a tool call and its result, which are always
 * an assistant message and the user message after it.
 */
export function compactionCut(messages: MessageParam[], keep: number): number {
  const starts = messages.flatMap((message, m) => (isAsked(message) && !(m > 0 && isAsked(messages[m - 1]!)) ? [m] : []));
  // A summary opens the run of the person's messages after it, so a conversation that is a summary and the kept turns
  // has nothing more to compact.
  return starts.at(-keep) ?? 0;
}

/** The words a host compacts with: what the model is asked for, and the message its summary is kept in. */
export interface Summary {
  ask: string;
  keep(summary: string): string;
}

/** Why a conversation was left as it was: nothing older to compact, a stop, a failed call, or an answer that is no summary. */
export type NotCompacted = { why: 'nothing' | 'stopped' | 'no-summary' } | { why: 'failed'; error: unknown };

/**
 * Compacts `messages` in place: a model call writes a summary of everything before the latest `keep` turns, and the
 * summary takes their place. What the call took is returned, for the turn's usage; when it gave no summary (`not`), the
 * conversation is left exactly as it was: nothing is lost either way.
 */
export async function compact(
  messages: MessageParam[],
  keep: number,
  call: Call,
  signal: AbortSignal,
  words: Summary,
  send: (messages: MessageParam[]) => MessageParam[] = (older) => older,
): Promise<{ not?: NotCompacted; tokens: Tokens; calls: number }> {
  const cut = compactionCut(messages, keep);
  if (!cut) return { not: { why: 'nothing' }, tokens: NO_TOKENS, calls: 0 };
  const older = send(messages.slice(0, cut));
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
  messages.splice(0, cut, { role: 'user', content: [{ type: 'text', text: words.keep(summary) }] });
  return { tokens, calls: 1 };
}

/** What answers a tool call never run because its host closed while the call waited or ran. */
const NOT_RUN = 'Not run: the app closed before it ran.';

/**
 * Answers, in place, every tool call in `messages` left without its result : the assistant's message is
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
      .map((id) => ({ type: 'tool_result' as const, tool_use_id: id, is_error: true, content: NOT_RUN }));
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
