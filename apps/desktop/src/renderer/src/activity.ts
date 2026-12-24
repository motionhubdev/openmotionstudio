// What the agent did, as the assistant panel tells it: the tool calls between its words folded into
// one line of plain words, what it is doing now, whether it keeps failing at the same thing, and how
// the film changed over a turn.

import { translate, type MessageValues } from '../../shared/i18n';
import type { Tokens } from '@motionhub/harness/tokens';
import { type WorkspaceRequest, type ChatItem, type Reference, type TurnUsage, turnStart } from '../../shared/api';
import type { FilmInfo, LayerBox } from '../../shared/preview';

type Translator = (text: string, values?: MessageValues) => string;
const english: Translator = (text, values) => translate(text, false, values);

type Tool = Extract<ChatItem, { kind: 'tool' }>;

/**
 * Where a turn of the agent ended, as the panel keeps it while the project is open: the film as it was when the
 * person sent the message, the History entry of the files the turn wrote, and what the turn took.
 */
export interface TurnEnd {
  kind: 'turn';
  before: FilmInfo | null;
  checkpoint?: string;
  /** How many files the turn changed. */
  files?: number;
  outcome: 'done' | 'failed' | 'stopped';
  usage?: TurnUsage;
}

/** Every token a turn's account counts. */
export const allTokens = (t: Tokens): number => t.input + t.cacheRead + t.cacheWrite + t.output;

/** A count of tokens as the panel says it: `840`, `18.4k`, `1.2M`. */
export function tokenCount(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

/** What a turn's tokens were, part by part, for a tooltip. */
export function tokenParts(t: Tokens & { calls?: number; model?: string }, tr: Translator = english): string {
  const n = (v: number) => Math.round(v).toLocaleString('en');
  return [
    t.model,
    t.calls ? tr(t.calls === 1 ? '{0} model call' : '{0} model calls', {0: t.calls}) : undefined,
    tr('Input {0}', {0: n(t.input)}),
    t.cacheRead ? tr('cached {0}', {0: n(t.cacheRead)}) : undefined,
    t.cacheWrite ? tr('cache written {0}', {0: n(t.cacheWrite)}) : undefined,
    tr('output {0}{1}', {0: n(t.output), 1: t.reasoning ? tr(' (reasoning {0})', {0: n(t.reasoning)}) : ''}),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** A row of the conversation in the panel: what the transcript holds, and where turns ended. */
export type Row = ChatItem | TurnEnd | { kind: 'workspace-request'; request: WorkspaceRequest };

/** What the agent said before its last tool call of a turn: said while it worked, kept with the work. */
export interface Said {
  kind: 'said';
  text: string;
  index: number;
}

/** A step of a turn's work: a tool call, or what the agent said between them. */
export type Step = Tool | Said;

/**
 * The conversation as the panel draws it: the person's messages; each turn's work as one block (its tool calls, and
 * what the agent said before its last one); the agent's answer after; and each question the agent asked, its leave
 * asked, a notice and where the turn ended, each on its own.
 */
export type Block =
  | { kind: 'item'; item: Exclude<Row, Tool>; index: number }
  | { kind: 'work'; steps: Step[]; tools: Tool[] }
  | { kind: 'ask'; tool: Tool & { ask: NonNullable<Tool['ask']> }; index: number };

const isWork = (item: Row): item is Tool => item.kind === 'tool' && !item.ask;

export function blocks(items: Row[]): Block[] {
  const out: Block[] = [];
  const turn = (from: number, to: number) => {
    let last = -1;
    for (let i = from; i < to; i++) if (isWork(items[i]!)) last = i;
    let work: Extract<Block, { kind: 'work' }> | null = null;
    const take = (step: Step, tool?: Tool) => {
      if (!work) out.push((work = { kind: 'work', steps: [], tools: [] }));
      work.steps.push(step);
      if (tool) work.tools.push(tool);
    };
    for (let index = from; index < to; index++) {
      const item = items[index]!;
      if (item.kind === 'tool') {
        if (item.ask) out.push({ kind: 'ask', tool: { ...item, ask: item.ask }, index });
        else take(item, item);
      } else if (item.kind === 'assistant' && index < last) {
        // Nothing said between two calls (an agent's empty text between its batches) is no step of its own.
        if (item.text.trim()) take({ kind: 'said', text: item.text, index });
      }
      else out.push({ kind: 'item', item, index });
    }
  };
  let from = 0;
  items.forEach((item, index) => {
    // A later tool must never fold a reply across a handoff into a work group with no tools.
    if (item.kind === 'user' || item.kind === 'workspace-request' || item.kind === 'turn') {
      turn(from, index);
      out.push({ kind: 'item', item, index });
      from = index + 1;
    }
  });
  turn(from, items.length);
  return out;
}

/** A path a tool call's summary names, for the calls that name one. */
const pathOf = (tool: Tool) => /^(?:Writing|Editing|Reading) (.+?)(?: and \d+ more)?$/.exec(tool.summary)?.[1];


/** The tools a turn's line has words for; any other is one of its other steps. */
const SAID = new Set(['write_file', 'edit_file', 'read_file', 'list_files', 'check', 'verify_film', 'still', 'shell', 'search_motions', 'use_motion', 'web_search', 'export_film', 'search_media', 'voice_lines', 'browse_open', 'browse_snapshot', 'browse_act', 'browse_shot']);

/** A turn's work in a few words: `read 2 files · edited 3 files · checked twice · looked at 6 frames · 1 failed`. */
export function turnLine(tools: Tool[], tr: Translator = english): string {
  const edited = new Set<string>();
  let read = 0;
  const counts = new Map<string, number>();
  // A step the line has no words for is counted, never named: a tool's name is the agent's, not the person's.
  let other = 0;
  for (const tool of tools) {
    if (tool.name === 'update_plan' || tool.name === 'suggest_next' || tool.name === 'propose_title') continue;
    if (!SAID.has(tool.name)) other++;
    else if (tool.name === 'write_file' || tool.name === 'edit_file') edited.add(pathOf(tool) ?? tool.id);
    else if (tool.name === 'read_file' || tool.name === 'list_files') read++;
    else {
      const key = tool.name.startsWith('browse_') ? 'browse' : tool.name;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const parts = [
    read ? tr(read === 1 ? 'read {0} file' : 'read {0} files', {0: read}) : '',
    edited.size ? tr(edited.size === 1 ? 'edited {0} file' : 'edited {0} files', {0: edited.size}) : '',
    ...[...counts].map(([name, n]) =>
      name === 'check'
        ? tr('checked {0}', {0: n === 1 ? tr('once') : n === 2 ? tr('twice') : tr('{0} times', {0: n})})
        : name === 'verify_film'
          ? tr('verified the film')
          : name === 'still'
          ? tr(n === 1 ? 'looked at {0} frame' : 'looked at {0} frames', {0: n})
          : name === 'shell'
            ? tr(n === 1 ? 'ran {0} command' : 'ran {0} commands', {0: n})
            : name === 'search_motions'
              ? tr('searched motionhub')
              : name === 'use_motion'
                ? tr(n === 1 ? 'took {0} motion' : 'took {0} motions', {0: n})
                : name === 'web_search'
                  ? tr('searched the web')
                  : name === 'export_film'
                    ? tr('exported the film')
                    : name === 'search_media'
                      ? tr('searched for footage')
                      : name === 'voice_lines'
                        ? tr('voiced the lines')
                        : tr('browsed the web'),
    ),
    other ? tr(other === 1 ? '{0} other step' : '{0} other steps', {0: other}) : '',
  ].filter(Boolean);
  const failed = tools.filter((t) => t.result && !t.result.ok).length;
  return [...parts, failed ? tr('{0} failed', {0: failed}) : ''].filter(Boolean).join(' · ');
}

/**
 * What a turn that ended at row `end` gave: its answer (what the agent said after its last tool call) and how its last
 * check of the film came out, if it checked.
 */
export function turnFacts(items: Row[], end: number): { answer: string; check?: boolean } {
  const from = turnStart(items.slice(0, end));
  let last = from - 1;
  for (let i = from; i < end; i++) if (isWork(items[i]!)) last = i;
  const answer = items
    .slice(last + 1, end)
    .flatMap((item) => (item.kind === 'assistant' ? [item.text] : []))
    .join('\n\n');
  const check = items
    .slice(from, end)
    .filter((item): item is Tool => item.kind === 'tool' && item.name === 'check' && !!item.result)
    .pop();
  return { answer, ...(check ? { check: check.result!.ok } : {}) };
}

/** How a turn ended, from its end: done, stopped (a notice that is not an error) or failed. */
export const outcomeOf = (notice?: { error: boolean }): TurnEnd['outcome'] => (!notice ? 'done' : notice.error ? 'failed' : 'stopped');
/** The tool call still running, if any. */
export const running = (tools: Tool[]) => tools.find((tool) => !tool.result);

/** How many times in a row, at the end of the conversation, the same tool has failed, and which. */
export function failingRun(items: Row[]): { name: string; times: number } | null {
  let name = '';
  let times = 0;
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === 'user') break;
    if (item.kind !== 'tool' || !item.result) continue;
    if (item.result.ok) break;
    if (name && item.name !== name) break;
    name = item.name;
    times++;
  }
  return times ? { name, times } : null;
}

/** One thing a turn changed in the film: what it is, how it changed, and a reference that finds it. */
export interface FilmChange {
  change: 'added' | 'removed' | 'changed';
  ref: Reference;
}

const sameBox = (a: LayerBox, b: LayerBox) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.z === b.z;

/**
 * What changed in the film's structure between two builds: its scenes (added, removed, a new length or place), their
 * layers (added, removed, a new box) and lines (added, removed, new words), and its own layers. What a layer draws
 * inside its box is not seen here.
 */
export function filmChanges(before: FilmInfo, after: FilmInfo): FilmChange[] {
  const changes: FilmChange[] = [];
  const layers = (from: LayerBox[], to: LayerBox[], scene: { id?: string; start: number }) => {
    const ref = (layer: LayerBox): Reference => ({
      kind: 'layer',
      label: layer.id,
      layer: layer.id,
      ...(scene.id ? { scene: scene.id } : {}),
      time: scene.start,
    });
    for (const layer of to) {
      const was = from.find((l) => l.id === layer.id);
      if (!was) changes.push({ change: 'added', ref: ref(layer) });
      else if (!sameBox(was, layer)) changes.push({ change: 'changed', ref: ref(layer) });
    }
    for (const layer of from) if (!to.some((l) => l.id === layer.id)) changes.push({ change: 'removed', ref: ref(layer) });
  };
  layers(before.layers, after.layers, { start: 0 });
  for (const scene of after.scenes) {
    const was = before.scenes.find((s) => s.id === scene.id);
    const ref: Reference = { kind: 'scene', label: scene.lines[0]?.text || scene.id, scene: scene.id, time: scene.start };
    if (!was) {
      changes.push({ change: 'added', ref });
      continue;
    }
    if (was.start !== scene.start || was.duration !== scene.duration) changes.push({ change: 'changed', ref });
    layers(was.layers, scene.layers, { id: scene.id, start: scene.start });
    for (const line of scene.lines) {
      const old = was.lines.find((l) => l.id === line.id);
      const lineRef: Reference = { kind: 'line', label: line.text, scene: scene.id, line: line.id, time: scene.start };
      if (!old) changes.push({ change: 'added', ref: lineRef });
      else if (old.text !== line.text) changes.push({ change: 'changed', ref: lineRef });
    }
    for (const line of was.lines)
      if (!scene.lines.some((l) => l.id === line.id))
        changes.push({ change: 'removed', ref: { kind: 'line', label: line.text, scene: scene.id, line: line.id } });
  }
  for (const scene of before.scenes)
    if (!after.scenes.some((s) => s.id === scene.id))
      changes.push({ change: 'removed', ref: { kind: 'scene', label: scene.lines[0]?.text || scene.id, scene: scene.id } });
  return changes;
}

/** A turn's changes summed up by kind, whether added, changed or removed: `2 scenes · 3 layers · 1 line`. */
export function changeLine(changes: FilmChange[], tr: Translator = english): string {
  const parts: string[] = [];
  for (const kind of ['scene', 'layer', 'line'] as const) {
    const n = changes.filter((c) => c.ref.kind === kind).length;
    if (n) parts.push(`${n} ${tr(n > 1 ? `${kind}s` : kind)}`);
  }
  return parts.join(' · ');
}

/** The key by which the outline and the timeline know a scene, a layer or a line the agent just changed. */
export const changeKey = (ref: Pick<Reference, 'kind' | 'scene' | 'layer' | 'line'>) =>
  `${ref.kind}:${ref.scene ?? ''}:${ref.layer ?? ''}:${ref.line ?? ''}`;

/**
 * What the person wrote in this conversation, oldest first, for the composer's ↑ and ↓: each message's words once
 * where they repeat one after another, and none of a message of marks alone.
 */
export function sentMessages(items: readonly Row[]): string[] {
  const sent: string[] = [];
  for (const item of items) {
    if (item.kind !== 'user') continue;
    const text = item.text.trim();
    if (text && sent[sent.length - 1] !== text) sent.push(text);
  }
  return sent;
}
