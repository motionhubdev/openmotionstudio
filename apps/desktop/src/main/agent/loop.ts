// The built-in agent's turn: the shared loop (`@motionhub/harness`) with the Studio's tools, the panel's events for each
// step, and what the person reads when the turn ends early.

import {
  type Call,
  type Cut,
  MAX_CALLS,
  MAX_FAILURES,
  type MessageParam,
  PLAN_TOOL,
  type Turn as SharedTurn,
  type Tokens,
  type TurnEnd,
  compact as compactShared,
  prunePictures,
  runTurn as runShared,
} from '@motionhub/harness';
import { type AgentEvent, type Notice, type Question, SUGGEST_TOOL, type TurnUsage } from '../../shared/api';
import { type ToolContext, askOf, runTool } from './tools';

export interface Turn extends Pick<SharedTurn, 'messages' | 'call' | 'save' | 'step' | 'signal'> {
  content: NonNullable<SharedTurn['content']>;
  tools: ToolContext;
  emit(event: AgentEvent): void;
  /** The model's context window, in tokens, where the catalogue knows it. */
  window?: number;
}

/** What is sent of the conversation: every still but the latest few becomes a line naming it. */
export const pruneStills = (messages: MessageParam[], keep?: number): MessageParam[] => prunePictures(messages, placeholder, keep);

/** The line an old picture becomes: what it showed, and how to see it again. */
function placeholder(name: string, input: unknown): string {
  const time = moment(name, input);
  if (time !== undefined) return `[The still at ${time.toFixed(2)} s was here, left out to save room. Call still again to see it.]`;
  return `[A picture from ${name || 'a tool'} was here, left out to save room. Call it again to see it.]`;
}

/** What opens the message a compaction's summary is kept in, so what reads the native session knows it. */
export const SUMMARY_TAG = '<oms-summary>';

/** Whether a message is the summary a compaction left. */
export const isSummary = (message: MessageParam | undefined): boolean =>
  Array.isArray(message?.content) && message.content[0]?.type === 'text' && message.content[0].text.startsWith(SUMMARY_TAG);

/** What the model is asked for when its older turns are compacted. */
const SUMMARY_ASK = `The conversation above is about to be replaced by a summary of it, to save room in your context. Write that summary now, for yourself to go on from: what the person asked for and decided, the film's state (its scenes, files and assets by their paths), what you changed and checked, what failed and why, and what is still open or was promised. Keep exact names, paths, times and numbers. Write only the summary, in plain text, and call no tool.`;

/**
 * Compacts `messages` in place, all before `cut` (`@motionhub/harness`), with the reason the person reads
 * when it did not.
 */
export async function compact(
  messages: MessageParam[],
  cut: Cut,
  call: Call,
  signal: AbortSignal,
  failure: (error: unknown) => string,
): Promise<{ ok: true; tokens: Tokens; calls: number } | { ok: false; reason: string; tokens: Tokens; calls: number }> {
  const kept = (summary: string) => `${SUMMARY_TAG}\nA summary of the conversation before this point, which it replaces:\n\n${summary}`;
  const { not, ...spent } = await compactShared(messages, cut, call, signal, { ask: SUMMARY_ASK, keep: kept }, pruneStills);
  if (!not) return { ok: true, ...spent };
  const reasons = { stopped: 'Stopped.', 'no-summary': 'The model did not write a summary.' };
  return { ok: false, reason: not.why === 'failed' ? failure(not.error) : reasons[not.why], ...spent };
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

/** What the person reads of a turn that ended early. */
function noticeOf(end: TurnEnd, failure: (error: unknown) => string): Notice | undefined {
  switch (end.why) {
    // The Studio holds a turn while its card waits, so none ends waiting.
    case 'waiting':
    case 'done':
      return undefined;
    case 'stopped':
      return { text: 'Stopped.', error: false };
    case 'limit':
      return { text: `Stopped after ${MAX_CALLS} model calls. Send a message to let it go on.`, error: false };
    case 'stuck':
      return { text: `Stopped after ${MAX_FAILURES} attempts in a row that failed. Say what to change and send it again.`, error: false };
    case 'refused':
      return { text: 'The model declined to go on with this.', error: true };
    case 'cut':
      return { text: 'The reply was cut off at its length limit.', error: true };
    case 'failed':
      return { text: failure(end.error), error: true };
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
  const { messages, content, call, save, step, signal, emit, window } = turn;
  const started = Date.now();
  // Each plan the agent writes is the turn's next revision, from 1.
  let revision = 0;
  const tools: ToolContext = { ...turn.tools, plan: (plan) => emit({ type: 'plan', plan: { ...plan, revision: ++revision } }) };
  const { end, tokens, calls } = await runShared({
    messages,
    content,
    call,
    save,
    step,
    signal,
    onText: (text) => emit({ type: 'text', text }),
    onContext: (used) => emit({ type: 'context', used, ...(window ? { window } : {}) }),
    async run({ id, name, input }) {
      // A plan is shown as the plan it gives (`plan`), and a suggestion in the composer (`suggestion`), not as a step.
      const shown = name !== PLAN_TOOL && name !== SUGGEST_TOOL;
      if (shown) emit({ type: 'tool', id, name, summary: summary(name, input), command: commandOf(name, input), at: moment(name, input), ask: question(name, input) });
      const outcome = await runTool(name, input, tools);
      if (shown) emit({ type: 'tool-result', id, ok: outcome.ok, text: outcome.text, image: outcome.image });
      // A question ends the turn: the person's answer is their next message.
      return { ok: outcome.ok, content: outcome.content, ends: outcome.ok && name === 'ask_person' };
    },
  });
  const notice = noticeOf(end, failure);
  return { ok: !notice?.error && !signal.aborted, notice, usage: { ...tokens, calls, seconds: (Date.now() - started) / 1000 } };
}
