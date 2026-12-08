// The agent's turn: the model is called with the conversation, the tools it asks for are
// run in order, their results go back, and so on until it ends its turn, the person stops
// it, or it reaches MAX_CALLS. The conversation is kept as the protocol's own messages, so
// it can be sent back exactly as it was (thinking blocks included).

import type Anthropic from '@anthropic-ai/sdk';
import { type AgentEvent, type ChatItem, type Notice, type Question, type TurnUsage, applyEvent } from '../../shared/api';
import { REFERENCES_TAG, transcriptReferences } from './references';
import { MARKS_TAG, transcriptMarks } from './marks';
import { HANDOFF_TAG } from '../film/film';
import type { Call, MessageParam } from './model';
import { type ToolContext, type ToolOutcome, askOf, planOf, runTool } from './tools';
import { NO_TOKENS, addTokens, messageTokens } from '../usage';

/** Model calls in one turn before the agent is stopped. */
export const MAX_CALLS = 40;

export interface Turn {
  messages: MessageParam[];
  /** The person's message: their words, and anything that goes with them (marks.ts). */
  content: string | Anthropic.Beta.BetaContentBlockParam[];
  call: Call;
  tools: ToolContext;
  emit(event: AgentEvent): void;
  /** Called after every step, to keep the conversation on disk. */
  save(messages: MessageParam[]): Promise<void>;
  /**
   * The step hook: called before each model call with the conversation, it returns what is sent. It may add to the
   * conversation itself (a message the person sent mid-turn), keeping what it adds; what it leaves out of what is sent
   * (an old still) stays in the conversation. Called once more when the model ends its turn: a conversation it grew
   * then goes to the model, and the turn goes on. None sends the conversation as it is.
   */
  step?(messages: MessageParam[]): Promise<MessageParam[]>;
  /** The model's context window, in tokens, where the catalogue knows it. */
  window?: number;
  signal: AbortSignal;
}

/** Stills kept whole in what is sent to the model; older ones become a placeholder (`pruneStills`). */
export const KEEP_STILLS = 3;

/**
 * The conversation as it is sent, with every picture in a tool's result but the latest `keep` replaced by a line naming
 * it: a still is about 1,200 tokens and would otherwise go again in every request. The conversation itself is left as it
 * is, so `.oms/session.json` and the panel keep every still. A picture the person sent with their words is kept.
 */
export function pruneStills(messages: MessageParam[], keep = KEEP_STILLS): MessageParam[] {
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
    const original = sent[message] as Extract<MessageParam, { role: 'user' }>;
    const content = [...(original.content as Anthropic.Beta.BetaContentBlockParam[])];
    const result = content[block] as Anthropic.Beta.BetaToolResultBlockParam;
    const use = named.get(result.tool_use_id);
    content[block] = {
      ...result,
      content: (result.content as Exclude<typeof result.content, string | undefined>).map((c) =>
        c.type === 'image' ? { type: 'text' as const, text: placeholder(use?.name, use?.input) } : c,
      ),
    };
    sent[message] = { ...original, content };
  }
  return sent;
}

/** The line an old picture becomes: what it showed, and how to see it again. */
function placeholder(name: string | undefined, input: unknown): string {
  const time = moment(name ?? '', input);
  if (time !== undefined) return `[The still at ${time.toFixed(2)} s was here, left out to save room. Call still again to see it.]`;
  return `[A picture from ${name ?? 'a tool'} was here, left out to save room. Call it again to see it.]`;
}

/** The question an ask_person call puts, or nothing for any other call or one that does not read. */
export function question(name: string, input: unknown): Question | undefined {
  if (name !== 'ask_person') return undefined;
  try {
    return askOf(input);
  } catch {
    return undefined;
  }
}

/** The moment a still was taken at, so the person can go to it. */
export function moment(name: string, input: unknown): number | undefined {
  const time = (input as { time?: unknown } | null)?.time;
  return name === 'still' && typeof time === 'number' ? time : undefined;
}

/** The command line a shell call runs, shown whole under its step. */
export function commandOf(name: string, input: unknown): string | undefined {
  const command = (input as { command?: unknown } | null)?.command;
  return name === 'shell' && typeof command === 'string' ? command : undefined;
}

export function summary(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  switch (name) {
    case 'list_files':
      return `Listing ${typeof i.path === 'string' ? i.path : 'the project'}`;
    case 'read_file':
      return `Reading ${String(i.path)}`;
    case 'write_file':
      return `Writing ${String(i.path)}`;
    case 'edit_file':
      return `Editing ${String(i.path)}`;
    case 'check':
      return 'Checking the film';
    case 'still':
      return typeof i.time === 'number' ? `Looking at ${i.time.toFixed(1)} s` : 'Looking at a still';
    case 'search_motions':
      return `Searching motionhub for "${typeof i.words === 'string' ? i.words : ''}"`;
    case 'use_motion':
      return `Taking ${String(i.id)}`;
    case 'ask_person':
      return 'Asking you';
    case 'shell':
      return `Running ${typeof i.command === 'string' ? i.command.split(/\s+/)[0] : 'a command'}`;
    default:
      // A tool of one of the person's MCP servers: the server's id, then the tool's name (mcp.ts).
      return name.includes('__') ? name.replace('__', ': ') : name;
  }
}

/**
 * Runs one turn on `messages`, which it extends in place, and says how it ended; the Studio's finishing of the turn
 * (its checkpoint, usage and end event) is the caller's. Never throws: a failure ends the turn with a notice.
 */
export async function runTurn(
  turn: Turn,
  failure: (error: unknown) => string,
): Promise<{ ok: boolean; notice?: Notice; usage: TurnUsage }> {
  const { messages, emit, signal } = turn;
  const step = turn.step ?? (async (conversation: MessageParam[]) => conversation);
  const started = Date.now();
  let tokens = NO_TOKENS;
  let made = 0;
  // Each plan the agent writes is the turn's next revision, from 1.
  let revision = 0;
  const tools: ToolContext = { ...turn.tools, plan: (plan) => emit({ type: 'plan', plan: { ...plan, revision: ++revision } }) };
  // After words that came too late for the last turn (builtin.ts), this follows another user message: the Messages API
  // combines consecutive user turns into one, and Chat Completions takes them as two.
  messages.push({ role: 'user', content: turn.content });
  await turn.save(messages);
  let notice: Notice | undefined;
  /** What the step hook gave when the model ended its turn and the conversation grew, sent next. */
  let next: MessageParam[] | undefined;
  try {
    for (let calls = 0; ; calls++) {
      if (calls === MAX_CALLS) {
        notice = { text: `Stopped after ${MAX_CALLS} model calls. Send a message to let it go on.`, error: false };
        break;
      }
      const sent = next ?? (await step(messages));
      next = undefined;
      const reply = await turn.call(sent, (text) => emit({ type: 'text', text }), signal);
      const spent = messageTokens(reply.usage);
      tokens = addTokens(tokens, spent);
      made++;
      // What this call read: its whole prompt, cached or not, against the model's window.
      emit({ type: 'context', used: spent.input + spent.cacheRead + spent.cacheWrite, ...(turn.window ? { window: turn.window } : {}) });
      messages.push({ role: 'assistant', content: reply.content });
      await turn.save(messages);

      const uses = reply.content.filter((block) => block.type === 'tool_use');
      if (reply.stop_reason === 'refusal') {
        notice = { text: 'The model declined to go on with this.', error: true };
      } else if (reply.stop_reason === 'max_tokens') {
        notice = { text: 'The reply was cut off at its length limit.', error: true };
      }
      if (uses.length === 0 || notice) {
        // A tool call the model never finished is answered, so the conversation stays valid.
        if (uses.length) {
          messages.push({
            role: 'user',
            content: uses.map((use) => ({ type: 'tool_result' as const, tool_use_id: use.id, is_error: true, content: 'Not run.' })),
          });
          await turn.save(messages);
        }
        if (notice || signal.aborted) break;
        // A message the person sent while the model wrote its answer joins now, and the model answers it.
        const length = messages.length;
        const grown = await step(messages);
        if (messages.length === length) break;
        next = grown;
        continue;
      }

      const results: { id: string; outcome: ToolOutcome }[] = [];
      for (const use of uses) {
        if (signal.aborted) {
          results.push({ id: use.id, outcome: { ok: false, content: 'Stopped by the person.', text: 'Stopped.' } });
          continue;
        }
        // A plan is shown as the plan it gives (`plan`), not as a step.
        if (use.name === 'update_plan') {
          results.push({ id: use.id, outcome: await runTool(use.name, use.input, tools) });
          continue;
        }
        emit({
          type: 'tool',
          id: use.id,
          name: use.name,
          summary: summary(use.name, use.input),
          command: commandOf(use.name, use.input),
          at: moment(use.name, use.input),
          ask: question(use.name, use.input),
        });
        const outcome = await runTool(use.name, use.input, tools);
        emit({ type: 'tool-result', id: use.id, ok: outcome.ok, text: outcome.text, image: outcome.image });
        results.push({ id: use.id, outcome });
      }
      messages.push({
        role: 'user',
        content: results.map(({ id, outcome }) => ({
          type: 'tool_result' as const,
          tool_use_id: id,
          content: outcome.content,
          ...(outcome.ok ? {} : { is_error: true }),
        })),
      });
      await turn.save(messages);
      // A question ends the turn: the person's answer is their next message.
      if (signal.aborted || results.some(({ id, outcome }) => outcome.ok && uses.find((u) => u.id === id)?.name === 'ask_person')) break;
    }
  } catch (error) {
    notice = signal.aborted ? { text: 'Stopped.', error: false } : { text: failure(error), error: true };
  }
  if (signal.aborted && !notice) notice = { text: 'Stopped.', error: false };
  return { ok: !notice?.error && !signal.aborted, notice, usage: { ...tokens, calls: made, seconds: (Date.now() - started) / 1000 } };
}

/**
 * The conversation as the assistant panel shows it: words, the tools used between them, and each turn's plan, placed
 * as the panel placed it while the turn ran (`applyEvent`): its last snapshot where its first stood.
 */
export function transcript(messages: MessageParam[]): ChatItem[] {
  let items: ChatItem[] = [];
  /** The plans written since the person's last message, for each plan's revision. */
  let revision = 0;
  const tools = new Map<string, Extract<ChatItem, { kind: 'tool' }>>();
  for (const message of messages) {
    const blocks = typeof message.content === 'string' ? [{ type: 'text' as const, text: message.content }] : (message.content ?? []);
    if (message.role === 'user' && !blocks.some((b) => b.type === 'tool_result')) {
      // The person's words, and how many places they marked: the rest of the message (the handoff too) is for the agent.
      const text = blocks
        .flatMap((b) =>
          b.type === 'text' && !b.text.startsWith(MARKS_TAG) && !b.text.startsWith(REFERENCES_TAG) && !b.text.startsWith(HANDOFF_TAG) && !/^Mark \d+:$/.test(b.text)
            ? [b.text]
            : [],
        )
        .join('\n');
      const marks = transcriptMarks(blocks);
      const referenced = blocks.find((b) => b.type === 'text' && b.text.startsWith(REFERENCES_TAG));
      const references = referenced?.type === 'text' ? transcriptReferences(referenced.text) : {};
      if (text.trim() || marks.length || references.refs?.length) items.push({ kind: 'user', text, marks, ...references });
      revision = 0;
      continue;
    }
    for (const block of blocks) {
      if (block.type === 'text' && block.text.trim()) {
        items.push(message.role === 'user' ? { kind: 'user', text: block.text, marks: [] } : { kind: 'assistant', text: block.text });
      } else if (block.type === 'tool_use' && block.name === 'update_plan') {
        // A plan that did not read was never shown.
        try {
          items = applyEvent(items, { type: 'plan', plan: { ...planOf(block.input), revision: revision + 1 } });
          revision++;
        } catch {
          continue;
        }
      } else if (block.type === 'tool_use') {
        const item = {
          kind: 'tool' as const,
          id: block.id,
          name: block.name,
          summary: summary(block.name, block.input),
          command: commandOf(block.name, block.input),
          at: moment(block.name, block.input),
          ask: question(block.name, block.input),
        };
        tools.set(block.id, item);
        items.push(item);
      } else if (block.type === 'tool_result') {
        const item = tools.get(block.tool_use_id);
        if (!item) continue;
        const content = typeof block.content === 'string' ? block.content : (block.content ?? []);
        const words = typeof content === 'string' ? content : content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n');
        const picture = typeof content === 'string' ? undefined : content.find((c) => c.type === 'image');
        const image =
          picture?.type === 'image' && picture.source.type === 'base64'
            ? `data:${picture.source.media_type};base64,${picture.source.data}`
            : undefined;
        item.result = { ok: !block.is_error, text: words, image };
      }
    }
  }
  return items;
}
