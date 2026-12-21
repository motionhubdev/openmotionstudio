// The agent's turn: the model is called with the conversation, the tools it asks for are
// run in order, their results go back, and so on until it ends its turn, the person stops
// it, or it reaches MAX_CALLS. The conversation is kept as the protocol's own messages, so
// it can be sent back exactly as it was (thinking blocks included).

import type Anthropic from '@anthropic-ai/sdk';
import { type AgentEvent, type Notice, type Question, SUGGEST_TOOL, type Tokens, type TurnUsage } from '../../shared/api';
import type { Call, MessageParam } from './model';
import { type ToolContext, type ToolOutcome, askOf, runTool } from './tools';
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
 * is, so the native session and the panel keep every still. A picture the person sent with their words is kept.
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

/**
 * The share of the model's context window at which the built-in agent compacts, at the start of a turn. Past it, the
 * turn about to run (the person's message with its stills, a film read whole, a few checks) and the summary call itself,
 * which reads the whole conversation once more and writes a few thousand tokens, still fit: at 75% a 200k window keeps
 * 50k free, and a 32k one 8k.
 */
export const COMPACT_AT = 0.75;

/** What opens the message a compaction's summary is kept in, so what reads the native session knows it. */
export const SUMMARY_TAG = '<oms-summary>';

/** What the model is asked for when its older turns are compacted. */
const SUMMARY_ASK = `The conversation above is about to be replaced by a summary of it, to save room in your context. Write that summary now, for yourself to go on from: what the person asked for and decided, the film's state (its scenes, files and assets by their paths), what you changed and checked, what failed and why, and what is still open or was promised. Keep exact names, paths, times and numbers. Write only the summary, in plain text, and call no tool.`;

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

/**
 * Compacts `messages` in place: a model call writes a summary of everything before the latest `keep` turns, and the
 * summary takes their place. What the call took is returned, for the turn's usage, with `ok` false and a reason when it
 * gave no summary, in which case the conversation is left exactly as it was: nothing is lost either way.
 */
export async function compact(
  messages: MessageParam[],
  keep: number,
  call: Call,
  signal: AbortSignal,
  failure: (error: unknown) => string,
): Promise<{ ok: true; tokens: Tokens; calls: number } | { ok: false; reason: string; tokens: Tokens; calls: number }> {
  const cut = compactionCut(messages, keep);
  if (!cut) return { ok: false, reason: 'There is nothing to compact yet.', tokens: NO_TOKENS, calls: 0 };
  const older = pruneStills(messages.slice(0, cut));
  let reply: Awaited<ReturnType<Call>>;
  try {
    reply = await call([...older, { role: 'user', content: [{ type: 'text', text: SUMMARY_ASK }] }], () => {}, signal);
  } catch (error) {
    return { ok: false, reason: signal.aborted ? 'Stopped.' : failure(error), tokens: NO_TOKENS, calls: 0 };
  }
  const tokens = messageTokens(reply.usage);
  const summary = reply.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
  if (reply.stop_reason !== 'end_turn' || reply.content.some((b) => b.type === 'tool_use') || !summary)
    return { ok: false, reason: 'The model did not write a summary.', tokens, calls: 1 };
  if (signal.aborted) return { ok: false, reason: 'Stopped.', tokens, calls: 1 };
  messages.splice(0, cut, { role: 'user', content: [{ type: 'text', text: `${SUMMARY_TAG}\nA summary of the conversation before this point, which it replaces:\n\n${summary}` }] });
  return { ok: true, tokens, calls: 1 };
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
    case 'verify_film':
      return 'Verifying the film';
    case 'still':
      return typeof i.time === 'number' ? `Looking at ${i.time.toFixed(1)} s` : 'Looking at a still';
    case 'use_reference':
      return `Taking ${typeof i.name === 'string' ? i.name : 'a reference'} into the project`;
    case 'compare_reference':
      return 'Comparing reference and film';
    case 'reference_notes':
      return i.observations === undefined ? 'Reading reference notes' : 'Saving reference notes';
    case 'check_motion':
      return 'Checking the project motion';
    case 'search_motions':
      return `Searching motionhub for "${typeof i.words === 'string' ? i.words : ''}"`;
    case 'use_motion':
      return `Taking ${String(i.id)}`;
    case 'ask_person':
      return 'Asking you';
    case 'shell':
      return `Running ${typeof i.command === 'string' ? i.command.split(/\s+/)[0] : 'a command'}`;
    case 'browse_open':
      return `Opening ${typeof i.url === 'string' ? i.url : 'a page'}`;
    case 'browse_snapshot':
      return 'Reading the page';
    case 'browse_act':
      if (i.action === 'press' && typeof i.key === 'string') return `Pressing ${i.key}`;
      return (
        ({ type: 'Typing in the page', scroll: 'Scrolling the page', hover: 'Pointing in the page', select: 'Choosing in the page', drag: 'Dragging in the page', wait: 'Waiting for the page', back: 'Going back', forward: 'Going forward', reload: 'Reloading the page' }) as Record<string, string>
      )[String(i.action)] ?? 'Clicking in the page';
    case 'browse_edit':
      return 'Editing the page';
    case 'browse_shot':
      return 'Looking at the page';
    case 'browse_take':
      return `Keeping ${typeof i.name === 'string' ? i.name : 'a picture'} from the page`;
    case 'browse_tab':
      return i.action === 'switch' ? `Switching to the tab ${typeof i.tab === 'string' ? i.tab : ''}`.trim() : i.action === 'close' ? 'Closing a tab' : 'Listing the tabs';
    case 'browse_record':
      return `Recording the take ${typeof i.name === 'string' ? i.name : ''}`.trim();
    case 'study_reference':
      return `Studying ${typeof i.name === 'string' ? i.name : 'a reference'}`;
    case 'search_media':
      return `Searching for footage of "${typeof i.words === 'string' ? i.words : ''}"`;
    case 'use_media':
      return `Taking ${typeof i.name === 'string' ? i.name : 'footage'} into the project`;
    case 'save_media':
      return 'Saving media into the project';
    case 'use_font':
      return `Taking the font ${typeof i.family === 'string' ? i.family : ''}`.trim();
    case 'list_voices':
      return 'Listing the voices';
    case 'voice_lines':
      return 'Voicing the lines';
    case 'get_repository':
      return 'Reading a repository';
    case 'propose_title':
      return 'Proposing a title';
    case 'export_film':
      return 'Exporting the MP4';
    case 'suggest_next':
      return 'Suggesting what to do next';
    case 'update_plan':
      return 'Updating the plan';
    case 'read_command':
      return 'Reading command instructions';
    case 'read_playbook':
      return 'Reading the playbook';
    case 'start_from_film':
      return 'Starting from a film';
    case 'add_rule':
      return 'Adding a rule';
    case 'propose_change':
      return 'Proposing a change to the playbook';
    case 'add_lesson':
      return 'Adding a lesson';
    case 'checklist':
      return 'Going through the checklist';
    case 'draft_playbook':
      return 'Drafting a playbook';
    case 'draft_skill':
      return 'Drafting a skill';
    case 'blender_example':
      return 'Reading a Blender example';
    case 'render_start':
      return 'Starting a render';
    case 'render_status':
      return 'Waiting on the render';
    case 'render_cancel':
      return 'Stopping the render';
    default:
      // A tool of one of the person's MCP servers: the server's id, then the tool's name (mcp.ts).
      return name.includes('__') ? name.replace('__', ': ') : name;
  }
}

/** What answers a tool call the Studio never ran because it closed while the call waited or ran. */
const NOT_RUN = 'Not run: the Studio closed before it ran.';

/**
 * Answers, in place, every tool call in `messages` left without its result: the assistant's message is kept before its
 * tools run, so a Studio that closes meanwhile leaves its calls unanswered, and every provider refuses a conversation
 * with one. The results go at the start of the user message that follows, or in one of their own.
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
  answerUnanswered(messages);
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
        // A plan is shown as the plan it gives (`plan`), and a suggestion in the composer (`suggestion`), not as a step.
        if (use.name === 'update_plan' || use.name === SUGGEST_TOOL) {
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
