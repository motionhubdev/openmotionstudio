// The person's own coding agent through the Agent Client Protocol (ADR 0030): JSON-RPC 2.0, one message a line, over
// the stdio of a child started in the project folder, as its plugin says to start it (`kimi acp`, `agy acp`,
// `gemini --acp`). The Studio declares its file service (fs/read_text_file, fs/write_text_file) and no terminal, opens
// (or goes on with) the project's session with the Studio's MCP server as its only one and the film's skill as an
// appended system prompt, or the session's first message where the agent offers none, and runs a turn as the panel's
// events. What the agent asks leave to do is answered as Codex's is: a Studio tool allowed, a change inside the
// project allowed, one into a protected path or outside the project refused, anything else a card. Nothing of the
// person's sign-in passes through here.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { AgentManifest } from '../../../../../plugins/sdk/plugin';
import type { AgentChoice, AgentEvent, AgentModel, Approval, ApprovalAnswer } from '../../shared/api';
import { NO_TOKENS } from '@motionhub/harness';
import type { Spent } from '../usage';
import type { Place } from './codex';
import { type AgentCaps, AgentProblem, COMPACTED, type Launch, type Opening, type OutsideSession, envOf, planStatus, recovered, relayedServers, trustedFolder, withHandoff } from './external';
import { GROK_MEDIA } from './grok-media';
import { dshPatch } from './dsh';
import { isRateLimit, retryDeadline } from '../../shared/rate-limit';
import type { Interviews } from './interviews';
import { moment, question, summary } from './loop';
import { type Params, Refused, RpcChild, RpcError } from './rpc';
import { RELAY_TOOLS, STUDIO_TOOLS } from './studio-mcp';
import { clonesRepository } from './shell';
import { COMMANDS, COMMANDS_LABEL, TOOL_LABEL, forSession, toolScope } from '../approvals';
import { writablePath } from './tools';

/** The name the Studio's MCP server has in an ACP session. */
export const ACP_STUDIO_SERVER = 'open_motion_studio';

/** Desktop manages its models in the app, not through a terminal sign-in command. */
const signInHint = (plugin: AgentManifest, terminal: string) => plugin.id === 'dsh' ? plugin.signIn : terminal;

/** The version of ACP the Studio speaks. */
const PROTOCOL_VERSION = 1;

/** How long a stopped turn may take to say it stopped before its agent is ended. */
const STOP_MS = 10_000;
/** ACP's error code for a resource that does not exist, as a file asked to be read. */
const RESOURCE_NOT_FOUND = -32002;

type Block = Anthropic.Beta.BetaContentBlockParam;
type Notice = import('../../shared/api').Notice;

/** What the Studio does with the files an agent asks it to read or write: inside the project only (`agentFiles`). */
export interface FileService {
  read(path: string, line?: number, limit?: number): Promise<string>;
  write(path: string, content: string): Promise<void>;
}

/**
 * A path as the person and the agent are told it: relative to the project when it is in it, with forward slashes, so
 * a message never shows where the project is on disk; one outside (`..`, another drive, a UNC path, the project folder itself) as the agent
 * gave it, never resolved to a fuller one.
 */
export function shownPath(dir: string, path: string): string {
  const inside = relative(dir, resolve(dir, path));
  return !inside || inside.startsWith('..') || isAbsolute(inside) ? path : inside.split(sep).join('/');
}

/** A failed read or write of the file system, said with the path as shown and not the error's absolute one. */
function fileError(error: unknown, shown: string, doing: 'read' | 'write'): Refused {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'ENOENT') return new Refused(`${shown} does not exist.`, RESOURCE_NOT_FOUND);
  return new Refused(`The Studio could not ${doing} ${shown}${code ? ` (${code})` : ''}.`, -32603);
}

/**
 * The file work an ACP agent asks of the Studio (ADR 0030): reading anything in the project, writing only its
 * writable files through no symbolic link, as the built-in agent may. A path elsewhere is refused, and nothing is
 * written there. Every message names the path as `shownPath` does.
 */
export function agentFiles(dir: string, place: (path: string) => Place): FileService {
  return {
    async read(path, line, limit) {
      if (place(path) === 'outside') throw new Refused(`The Studio reads only files in the project, not ${path}.`, -32602);
      const shown = shownPath(dir, path);
      let text: string;
      try {
        text = await readFile(resolve(dir, path), 'utf8');
      } catch (error) {
        throw fileError(error, shown, 'read');
      }
      if (line === undefined && limit === undefined) return text;
      const from = Math.max(0, (line ?? 1) - 1);
      return text
        .split('\n')
        .slice(from, limit === undefined ? undefined : from + limit)
        .join('\n');
    },
    async write(path, content) {
      const where = place(path);
      if (where === 'outside') throw new Refused(`The Studio writes only files in the project, not ${path}.`, -32602);
      const shown = shownPath(dir, path);
      if (where === 'protected') throw new Refused(`${shown} is kept by the Studio (.oms/ but .oms/scratch/, .git/, node_modules/ or a motion from motionhub) or reached through a symbolic link, and may not be changed.`, -32602);
      let full: string;
      try {
        full = await writablePath(dir, shown);
      } catch (error) {
        throw new Refused(error instanceof Error ? error.message : String(error), -32602);
      }
      try {
        await mkdir(dirname(full), { recursive: true });
        await writeFile(full, content);
      } catch (error) {
        throw fileError(error, shown, 'write');
      }
    },
  };
}

/** An ACP config option, as `session/new` lists it: a select whose options may be grouped. */
interface ConfigOption {
  id: string;
  category?: string;
  type?: string;
  currentValue?: unknown;
  options?: ({ value: unknown; name?: string } | { group?: string; name?: string; options?: { value: unknown; name?: string }[] })[];
}

/** The values of a select option, its groups flattened. */
function choicesOf(option: ConfigOption | undefined): { value: string; name: string }[] {
  return (option?.options ?? []).flatMap((entry) =>
    'options' in entry && Array.isArray(entry.options)
      ? entry.options.flatMap((o) => {
          // Identical model names can bill different accounts. Preserve the provider when flattening named groups.
          const prefix = option?.category === 'model' && entry.name ? `${entry.name} · ` : '';
          return typeof o.value === 'string' ? [{ value: o.value, name: prefix + (o.name ?? o.value) }] : [];
        })
      : 'value' in entry && typeof entry.value === 'string'
        ? [{ value: entry.value, name: entry.name ?? entry.value }]
        : [],
  );
}

/**
 * How a session chooses its model and effort: through config options (ACP's own way, by their category) where the
 * agent lists them, else through `session/set_model` and the `models` list some agents send instead.
 */
export interface Choosing {
  models: AgentModel[];
  model?: { configId: string } | { setModel: true };
  effort?: { configId: string };
  current: { model?: string; effort?: string };
}

/** What a session's answer says of its models and efforts. */
export function choosingOf(opened: Params): Choosing {
  const config = (Array.isArray(opened.configOptions) ? opened.configOptions : []) as ConfigOption[];
  const modelOption = config.find((o) => o.category === 'model');
  const effortOption = config.find((o) => o.category === 'thought_level');
  const efforts = choicesOf(effortOption).map((c) => c.value);
  if (modelOption) {
    return {
      models: choicesOf(modelOption).map((c) => ({ id: c.value, name: c.name, efforts })),
      model: { configId: modelOption.id },
      ...(effortOption ? { effort: { configId: effortOption.id } } : {}),
      current: {
        ...(typeof modelOption.currentValue === 'string' ? { model: modelOption.currentValue } : {}),
        ...(typeof effortOption?.currentValue === 'string' ? { effort: effortOption.currentValue } : {}),
      },
    };
  }
  const listed = opened.models as { availableModels?: { modelId?: unknown; name?: unknown }[]; currentModelId?: unknown } | undefined;
  const models = (listed?.availableModels ?? []).flatMap((m) =>
    typeof m.modelId === 'string' ? [{ id: m.modelId, name: typeof m.name === 'string' ? m.name : m.modelId, efforts }] : [],
  );
  return {
    models,
    ...(models.length ? { model: { setModel: true as const } } : {}),
    ...(effortOption ? { effort: { configId: effortOption.id } } : {}),
    current: {
      ...(typeof listed?.currentModelId === 'string' ? { model: listed.currentModelId } : {}),
      ...(typeof effortOption?.currentValue === 'string' ? { effort: effortOption.currentValue } : {}),
    },
  };
}

/** An ACP tool call, as `session/update` and `session/request_permission` carry it. */
interface ToolCall {
  toolCallId?: string;
  title?: string;
  /** Not in ACP: some agents name the tool itself (Antigravity's `mcp_open_motion_studio_ping`). */
  name?: string;
  kind?: string;
  status?: string;
  content?: { type?: string; path?: string; oldText?: string | null; newText?: string; content?: { type?: string; text?: string; data?: string; mimeType?: string } }[];
  locations?: { path?: string }[];
  rawInput?: unknown;
}

/**
 * The Studio tool a call is, if it is one: by its title or name, bare or as its MCP server prefixes it, and with what
 * follows a colon left aside (Kimi Code asks leave for `still: {"time":8}`).
 */
export function studioTool(call: ToolCall, shown = false): string | undefined {
  // Grok searches for a tool by its fully qualified name before invoking it.
  if ((call.rawInput as Params | undefined)?.variant === 'SearchTool' || call.title?.startsWith('Search tools ')) return undefined;
  // Antigravity titles a call to an MCP server's tool `MCP Tool <tool>`, made through its own run_command: named so in
  // the panel (`shown`), never allowed unasked for it, since a command's title is the agent's to write.
  const prefix = shown ? /^(?:Run|MCP Tool) / : /^Run /;
  const words = [call.title, call.name]
    .filter((w): w is string => typeof w === 'string')
    .map((w) => w.replace(prefix, '').split(':')[0]!.trim());
  // read_file is also what an agent may call its own reading of a file: the Studio's is known only by its server's name.
  return [...STUDIO_TOOLS, ...RELAY_TOOLS, GROK_MEDIA.name].find((tool) =>
    words.some((w) => (w === tool && tool !== 'read_file') || w.endsWith(`${ACP_STUDIO_SERVER}_${tool}`) || w.endsWith(`${ACP_STUDIO_SERVER}__${tool}`)),
  );
}

/** A tool of one of the person's MCP servers, relayed by the Studio: its server's id and its name. */
export interface RelayedTool {
  server: string;
  tool: string;
}

/**
 * The relayed server's tool a call is to, if it is one: by its name bare (Kimi Code names it so) or as its server prefixes it.
 */
export function relayedTool(call: ToolCall, relayed: RelayedTool[]): RelayedTool | undefined {
  // An agent's own command or edit is never taken for one, whatever its name.
  if (['execute', ...EDITS].includes(kindOf(call) ?? '')) return undefined;
  const words = [call.title, call.name]
    .filter((w): w is string => typeof w === 'string')
    .map((w) => w.replace(/^Run /, '').split(':')[0]!.trim());
  return relayed.find(({ server, tool }) => words.some((w) => w === tool || w === `${server}_${tool}` || w === `${server}__${tool}` || w.endsWith(`__${server}__${tool}`)));
}

/**
 * Every path a tool call names: its diffs', its locations' and its input's; failing those, a file tool's title after
 * its name, as Kimi Code writes it (`ReadFile: film.tsx`).
 */
export function pathsOf(call: ToolCall): string[] {
  const input = (call.rawInput ?? {}) as Record<string, unknown>;
  const named = [input.path, input.Path, input.file_path, input.filePath].filter((p): p is string => typeof p === 'string');
  const paths = [
    ...(call.content ?? []).flatMap((c) => (c.type === 'diff' && typeof c.path === 'string' ? [c.path] : [])),
    ...(call.locations ?? []).flatMap((l) => (typeof l.path === 'string' ? [l.path] : [])),
    ...named,
  ];
  const titled = /^[\w-]+: (.+)$/.exec(call.title ?? '')?.[1]?.trim();
  if (!paths.length && titled && ['read', ...EDITS].includes(kindOf(call) ?? '')) paths.push(titled);
  return [...new Set(paths)];
}

const EDITS = ['edit', 'delete', 'move'];

/** A tool call's kind, or, where the agent leaves it out (Kimi Code), what its title says it is. */
export function kindOf(call: ToolCall): string | undefined {
  if (call.kind) return call.kind;
  const title = call.title ?? call.name ?? '';
  if (/^(Shell|Bash|run_command)\b/i.test(title)) return 'execute';
  if (/^(Write|Edit|StrReplace)/i.test(title)) return 'edit';
  if (/^Read/i.test(title)) return 'read';
  if (/^(Glob|Grep|Search)/i.test(title)) return 'search';
  return undefined;
}

/**
 * What the Studio answers a permission an agent asks: at once, or by the person's answer on a card. A Studio tool is
 * allowed; a change whose every path is in the project is allowed, and one touching a protected path or the world
 * outside is refused, since the Studio writes nothing there either; a read in the project is allowed; anything else
 * (a command, the web, a path it does not name) is a card.
 */
export function permissionFor(
  params: Params,
  plugin: Pick<AgentManifest, 'name'>,
  place: (path: string) => Place,
  relayed: RelayedTool[] = [],
): { answer: unknown } | { ask: Omit<Approval, 'id'>; answer(choice: ApprovalAnswer | 'cancelled'): unknown } {
  const options = (Array.isArray(params.options) ? params.options : []) as { optionId?: string; kind?: string }[];
  const pick = (...kinds: string[]) => {
    for (const kind of kinds) {
      const found = options.find((o) => o.kind === kind && typeof o.optionId === 'string');
      if (found) return { outcome: { outcome: 'selected', optionId: found.optionId } };
    }
    return { outcome: { outcome: 'cancelled' } };
  };
  const allow = () => pick('allow_once', 'allow_always');
  const refuse = () => pick('reject_once', 'reject_always');
  const call = (params.toolCall ?? {}) as ToolCall;
  if (kindOf(call) === 'execute') {
    const raw = call.rawInput as Params | undefined;
    const title = call.title?.replace(/^(Shell|Bash|run_command|Run):?\s+/i, '');
    if ([raw?.command, raw?.cmd, raw?.commandLine, call.rawInput, title].some(clonesRepository)) return { answer: refuse() };
  }
  // A relayed server's call is put to the person by the Studio as it runs (ADR 0032): one card, not two.
  if ((!['execute', ...EDITS].includes(kindOf(call) ?? '') && studioTool(call)) || relayedTool(call, relayed)) return { answer: allow() };
  const paths = pathsOf(call);
  const where = paths.map(place);
  const kind = kindOf(call);
  const changes = EDITS.includes(kind ?? '') || (call.content ?? []).some((c) => c.type === 'diff');
  if (changes && paths.length) {
    return { answer: where.every((w) => w === 'project') ? allow() : refuse() };
  }
  if ((kind === 'read' || kind === 'search') && paths.length && where.every((w) => w !== 'outside')) return { answer: allow() };
  // For the session is kept by the Studio (ADR 0062): the agent is answered once, never always.
  const scope = kind === 'execute' ? forSession(COMMANDS, COMMANDS_LABEL) : forSession(toolScope(kind === 'fetch' ? 'fetch' : call.title?.split(':')[0]?.trim() || kind || 'tool'), TOOL_LABEL);
  const title =
    kind === 'execute' ? `${plugin.name} asks to run a command` : kind === 'fetch' ? `${plugin.name} asks to reach the web` : `${plugin.name} asks to use a tool`;
  const input = call.rawInput === undefined ? '' : JSON.stringify(call.rawInput, null, 1).slice(0, 600);
  return {
    ask: {
      title,
      detail: [call.title, ...paths].filter(Boolean).join('\n') || input || 'a tool',
      ...scope,
    },
    answer: (choice) => (choice === 'cancelled' ? { outcome: { outcome: 'cancelled' } } : choice === 'deny' ? refuse() : allow()),
  };
}

/** The person's message as ACP content: their words, and their frames as images where the agent reads them. */
export function acpPrompt(content: Block[], images: boolean): Params[] {
  const text = content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n\n');
  const pictures = content.flatMap((block) =>
    block.type === 'image' && block.source.type === 'base64' ? [{ type: 'image', mimeType: block.source.media_type, data: block.source.data }] : [],
  );
  return [{ type: 'text', text }, ...(images ? pictures : [])];
}

/** Where a turn's translation is: whether text has been said, whether it is thinking, and each tool call's name. */
export interface AcpReading {
  said: boolean;
  thinking: boolean;
  /** Whether the agent said or did anything at all this turn. */
  heard: boolean;
  tools: Map<string, string>;
  /**
   * Calls not shown yet: begun under a bare tool name, their title still to name what they work on (Kimi Code streams
   * `ReadFile`, then `ReadFile: film.tsx`). Each is shown when it asks leave or ends, whichever is first.
   */
  waiting: Map<string, ToolCall>;
  /** Where a path is, so a read outside the project says so. */
  place?: (path: string) => Place;
  /** The project, so a path in it is shown relative to it (`shownPath`). */
  dir?: string;
  /** The person's MCP servers' tools the session has, so a call to one is named by its server and tool. */
  relayed?: RelayedTool[];
  /** How many plans the turn has shown. */
  plans: number;
}

/** A call's input where only its title gives it, as JSON after its name (Kimi Code's `still: {"time":8}`). */
function inputInTitle(call: ToolCall): unknown {
  const after = /^[\w-]+: (\{.*\})$/.exec(call.title ?? '')?.[1];
  if (!after) return undefined;
  try {
    return JSON.parse(after);
  } catch {
    return undefined;
  }
}

/** A tool call as the panel names it, so it folds and reads as the built-in agent's. */
function asStudioTool(call: ToolCall, { place, dir, relayed = [] }: Pick<AcpReading, 'place' | 'dir' | 'relayed'>): { name: string; summary: string; input: unknown } {
  const studio = studioTool(call, true);
  const raw = call.rawInput as Params | undefined;
  const input = (raw?.variant === 'MCPTool' ? raw.tool_input : raw) ?? inputInTitle(call) ?? {};
  if (studio) return { name: studio, summary: studio === GROK_MEDIA.name ? 'Importing generated media' : summary(studio, input), input };
  // Kimi Code says a relayed tool reads, which would show it as reading a file.
  const mcp = relayedTool(call, relayed);
  if (mcp) return { name: `${mcp.server}__${mcp.tool}`, summary: `${mcp.server}: ${mcp.tool}`, input };
  const generation = /^Generate (image|video):/i.exec(call.title ?? '');
  if (generation) return { name: 'generate_' + generation[1]!.toLowerCase(), summary: generation[1]!.toLowerCase() === 'image' ? 'Generating an image' : 'Generating a video', input };
  const named = pathsOf(call)[0] ?? '';
  const path = named && dir ? shownPath(dir, named) : named;
  const title = call.title ?? call.name ?? 'a tool';
  switch (kindOf(call)) {
    case 'read':
      return { name: 'read_file', summary: path && place?.(path) === 'outside' ? `Reading outside the project: ${path}` : `Reading ${path || 'a file'}`, input };
    case 'edit':
      return { name: 'edit_file', summary: `Editing ${path || 'a file'}`, input };
    case 'search':
      return { name: 'list_files', summary: `Searching for ${title}`, input };
    case 'execute':
      return { name: 'run_command', summary: `Running ${title}`, input };
    default:
      return { name: call.name ?? title, summary: title, input };
  }
}

/** A tool call shown in the panel. */
function shown(id: string, call: ToolCall, reading: AcpReading): AgentEvent[] {
  const tool = asStudioTool(call, reading);
  reading.tools.set(id, tool.name);
  const ask = question(tool.name, tool.input);
  return [{ type: 'tool', id, name: tool.name, summary: tool.summary, at: moment(tool.name, tool.input), ...(ask ? { ask } : {}) }];
}

/** What a later update says of a call, laid over what was known of it. */
const merged = (call: ToolCall, more: ToolCall): ToolCall => ({
  ...call,
  ...Object.fromEntries(Object.entries(more).filter(([key, value]) => value !== undefined && key !== 'status' && key !== 'sessionUpdate')),
});

/** A call still waiting to be shown, shown now, with what `more` says of it: before it asks leave, or at its end. */
export function showWaiting(id: string, reading: AcpReading, more: ToolCall = {}): AgentEvent[] {
  const call = reading.waiting.get(id);
  if (!call) return [];
  reading.waiting.delete(id);
  return shown(id, merged(call, more), reading);
}

/**
 * What one of an ACP agent's `session/update`s means to the panel. How full its context is goes untold: ACP's
 * `usage_update` and a prompt answer's `usage` are still unstable in the protocol, so no `context` comes from here.
 */
export function translateAcp(update: Params, reading: AcpReading): AgentEvent[] {
  const kind = update.sessionUpdate;
  if (kind === 'plan' && Array.isArray(update.entries)) {
    // Its plan, whole each time: each entry's words and status (its priority has no place in the panel's plan).
    reading.heard = true;
    const steps = (update.entries as { content?: unknown; status?: unknown }[]).map((e) => ({ text: String(e.content ?? ''), status: planStatus(e.status) }));
    return [{ type: 'plan', plan: { steps, revision: ++reading.plans } }];
  }
  if (kind === 'agent_message_chunk') {
    const text = (update.content as { type?: string; text?: string } | undefined)?.text;
    if (!text) return [];
    reading.heard = true;
    const wasThinking = reading.thinking;
    reading.thinking = false;
    const lead = reading.said && wasThinking ? '\n\n' : '';
    reading.said = true;
    return [{ type: 'text', text: lead + text }];
  }
  if (kind === 'agent_thought_chunk') {
    reading.heard = true;
    reading.thinking = true;
    const text = (update.content as { type?: string; text?: string } | undefined)?.text;
    return text ? [{ type: 'thinking', text }] : [];
  }
  if (kind === 'tool_call') {
    const call = update as ToolCall;
    const id = String(call.toolCallId ?? '');
    if (!id) return [];
    reading.heard = true;
    reading.thinking = true;
    // A call begun under a bare name, with nothing yet of what it works on, waits to be named: a Studio tool too,
    // whose line says what it looks at.
    if (/^[\w-]+$/.test(call.title ?? '') && !pathsOf(call).length && (!studioTool(call) || call.rawInput === undefined)) {
      reading.waiting.set(id, call);
      return [];
    }
    return shown(id, call, reading);
  }
  if (kind === 'tool_call_update') {
    const call = update as ToolCall;
    const id = String(call.toolCallId ?? '');
    const ended = call.status === 'completed' || call.status === 'failed';
    const waiting = reading.waiting.get(id);
    if (waiting) {
      if (!ended) {
        const next = merged(waiting, call);
        // Grok names a deferred use_tool before the server receives the call.
        if (studioTool(next) === 'ask_person') return showWaiting(id, reading, call);
        reading.waiting.set(id, next);
        return [];
      }
      return [...showWaiting(id, reading, call), ...resultOf(id, call, reading)];
    }
    if (!reading.tools.has(id) || !ended) return [];
    return resultOf(id, call, reading);
  }
  return [];
}

/** A call's end, as the panel's tool result: its words, and the first picture it answered with, which the panel keeps. */
function resultOf(id: string, call: ToolCall, reading: AcpReading): AgentEvent[] {
  reading.tools.delete(id);
  const text = (call.content ?? [])
    .flatMap((c) => (c.type === 'content' && c.content?.type === 'text' && c.content.text ? [c.content.text] : c.type === 'diff' && c.path ? [`Changed ${reading.dir ? shownPath(reading.dir, c.path) : c.path}`] : []))
    .join('\n');
  const picture = (call.content ?? []).find((c) => c.type === 'content' && c.content?.type === 'image' && c.content.data)?.content;
  return [
    {
      type: 'tool-result',
      id,
      ok: call.status === 'completed',
      text: text.slice(0, 2000),
      ...(picture ? { image: `data:${picture.mimeType ?? 'image/png'};base64,${picture.data}` } : {}),
    },
  ];
}

/** How a turn ended, from its stop reason: nothing to say when it went well. */
export function stopNotice(reason: unknown, name: string): Notice | undefined {
  if (reason === 'max_tokens') return { text: `${name} stopped: its answer reached its longest.`, error: true };
  if (reason === 'max_turn_requests') return { text: `${name} stopped after the most steps it takes in a turn. Send a message to let it go on.`, error: false };
  if (reason === 'refusal') return { text: `${name} refused to go on with this turn.`, error: true };
  return undefined;
}

/** The first word of a message, when it is one of the agent's own commands (`/yolo`), which the Studio never sends. */
export function agentCommand(text: string, commands: Set<string>): string | undefined {
  const word = /^\s*\/([\w-]+)/.exec(text)?.[1];
  return word && commands.has(word) ? word : undefined;
}

/**
 * A running ACP agent for one project: its connection, what it offers, and the project's session once opened. Its
 * turns run one at a time.
 */
export class AcpAgent {
  /** The agent's own commands, as it last listed them. */
  readonly commands = new Set<string>();
  session?: string;
  /** The person's MCP servers the session was opened with, sorted: a session holds the ones it was opened with. */
  private servers = '';
  choosing: Choosing = { models: [], current: {} };
  /** The skill still to go with the session's first message, where the agent takes no system prompt. */
  private skillToSend?: string;
  private updates = new Set<(update: Params) => void>();

  private constructor(
    readonly rpc: RpcChild,
    readonly plugin: AgentManifest,
    private readonly caps: Params,
    /** The project the agent works in. */
    private readonly dir: string,
  ) {
    rpc.on((method, params) => {
      if (method !== 'session/update' || (this.session && params.sessionId !== this.session)) return;
      const update = (params.update ?? {}) as Params;
      if (update.sessionUpdate === 'available_commands_update' && Array.isArray(update.availableCommands)) {
        this.commands.clear();
        for (const command of update.availableCommands as { name?: unknown }[]) if (typeof command.name === 'string') this.commands.add(command.name);
      }
      if (update.sessionUpdate === 'config_option_update' && Array.isArray(update.configOptions)) {
        this.choosing = { ...choosingOf({ configOptions: update.configOptions }), current: this.choosing.current };
      }
      for (const listener of this.updates) listener(update);
    });
  }

  /** Starts the agent and introduces the Studio to it. */
  static async start(plugin: AgentManifest, launch: Launch, dir: string, version: string, files: FileService): Promise<AcpAgent> {
    const patch = plugin.id === 'dsh' ? await dshPatch() : undefined;
    let child: RpcChild | undefined;
    try {
      const args = [...launch.prefix, ...plugin.args];
      if (patch) args.push('--patch', patch.path);
      // Harness resolves startup plugins before it sees the workspace in session/new or session/resume.
      const rpc = new RpcChild(launch.command, args, patch ? dirname(launch.command) : dir, envOf(plugin), plugin.name, true);
      child = rpc;
      const init = await Promise.race([
        rpc.request<{ protocolVersion?: unknown; agentCapabilities?: Params }>('initialize', {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
          clientInfo: { name: 'open-motion-studio', title: 'OpenMotionStudio', version },
        }),
        rpc.ended.then(() => {
          throw new Error(`${plugin.name} did not start. ${rpc.lastWords()}`.trim());
        }),
      ]);
      if (init.protocolVersion !== PROTOCOL_VERSION) throw new Error(`${plugin.name} speaks another version of ACP than the Studio.`);
      patch?.verify();
      const agent = new AcpAgent(rpc, plugin, init.agentCapabilities ?? {}, dir);
      agent.serve(files);
      return agent;
    } catch (error) {
      child?.close();
      throw error;
    } finally {
      // Both discovery and project sessions have consumed their private overlay by initialize.
      try {
        patch?.dispose();
      } catch (error) {
        child?.close();
        throw error;
      }
    }
  }

  /** The agent's requests of the Studio, but permissions (asked during a turn): its file work, inside the project. */
  private serve(files: FileService): void {
    this.rpc.answer = async (method, params) => {
      if (method === 'fs/read_text_file') {
        return { content: await files.read(String(params.path), typeof params.line === 'number' ? params.line : undefined, typeof params.limit === 'number' ? params.limit : undefined) };
      }
      if (method === 'fs/write_text_file') {
        if (typeof params.content !== 'string') throw new Refused('No content to write.', -32602);
        await files.write(String(params.path), params.content);
        return null;
      }
      if (method === '_x.ai/ask_user_question' && this.plugin.id === 'grok') return this.interview(params);
      if (method === 'session/request_permission') return this.ask(params);
      throw new Refused(`The Studio does not answer ${method}.`, -32601);
    };
  }

  /** Outside a turn there is no one to answer either request. */
  private interview: (params: Params) => Promise<object> = async () => ({ outcome: 'cancelled' });
  private ask: (params: Params) => Promise<unknown> = async () => ({ outcome: { outcome: 'cancelled' } });

  /** Whether the agent appends a system prompt the Studio gives it. */
  private get takesSystemPrompt(): boolean {
    return !!(this.caps.sessionCapabilities as Params | undefined)?.systemPrompt;
  }

  /**
   * The project's session: the one it had, gone on with (`session/resume`, else `session/load`), or a new one; either
   * way with the Studio's MCP server, and each of the person's MCP servers relayed through it (ADR 0032), since it has
   * a new address each run. The session already open is kept as it is while the person's servers are the same; a
   * server turned on or off reopens it, so the agent has the new set from the next message.
   */
  async open(dir: string, skill: string, studioUrl: string, thread?: string, relayed: string[] = []): Promise<string> {
    const servers = [...relayed].sort().join('\n');
    if (thread && thread === this.session && servers === this.servers) return thread;
    const mcpServers = [
      { type: 'http', name: ACP_STUDIO_SERVER, url: studioUrl, headers: [] },
      ...relayed.map((id) => ({ type: 'http', name: id, url: `${studioUrl}/${id}`, headers: [] })),
    ];
    const systemPrompt = this.takesSystemPrompt ? { systemPrompt: { mode: 'append', content: [{ type: 'text', text: skill }] } } : {};
    const sessions = (this.caps.sessionCapabilities ?? {}) as Params;
    const how = sessions.resume ? 'session/resume' : this.caps.loadSession ? 'session/load' : null;
    try {
      if (thread && how) {
        // A load replays the session as updates: none of them is this turn's.
        const opened = await this.rpc.request<Params>(how, { sessionId: thread, cwd: dir, mcpServers, ...systemPrompt });
        this.session = thread;
        this.servers = servers;
        this.choosing = choosingOf(opened ?? {});
        return thread;
      }
    } catch (error) {
      if (error instanceof RpcError && isRateLimit(error.message, error.code)) throw error;
      if (error instanceof RpcError && error.code === -32000) throw new AgentProblem(signInHint(this.plugin, `${this.plugin.name} is not signed in. Run \`${this.plugin.signIn}\` in a terminal, then send again.`), 'sign-in');
      // A session the agent no longer has: a new one, below.
    }
    let opened: Params & { sessionId?: unknown };
    try {
      opened = await this.rpc.request<Params & { sessionId?: unknown }>('session/new', { cwd: dir, mcpServers, ...systemPrompt });
    } catch (error) {
      if (error instanceof RpcError && error.code === -32000 && !isRateLimit(error.message))
        throw new AgentProblem(signInHint(this.plugin, `${this.plugin.name} cannot start a session: ${error.message} Sign in with \`${this.plugin.signIn}\` in a terminal, then send again.`), 'sign-in');
      throw error;
    }
    if (typeof opened.sessionId !== 'string') throw new Error(`${this.plugin.name} did not open a session.`);
    this.session = opened.sessionId;
    this.servers = servers;
    this.choosing = choosingOf(opened);
    if (!this.takesSystemPrompt) this.skillToSend = skill;
    return opened.sessionId;
  }

  /** Makes the session run on the person's model and effort, where they chose one and it is not already so. */
  async choose(choice: AgentChoice): Promise<void> {
    const sessionId = this.session!;
    const { model } = this.choosing;
    if (choice.model && choice.model !== this.choosing.current.model && model) {
      const result = await this.rpc.request<Params>('configId' in model ? 'session/set_config_option' : 'session/set_model', 'configId' in model ? { sessionId, configId: model.configId, value: choice.model } : { sessionId, modelId: choice.model });
      // Harness changes or removes the effort selector when the provider changes.
      if (this.plugin.id === 'dsh') this.choosing = choosingOf(result);
      this.choosing.current.model = choice.model;
    }
    const { effort, current } = this.choosing;
    if (choice.effort && choice.effort !== current.effort && effort) {
      await this.rpc.request('session/set_config_option', { sessionId, configId: effort.configId, value: choice.effort });
      current.effort = choice.effort;
    }
  }

  /**
   * Runs one turn: the person's message in, the agent's work out through `emit`, until the prompt's answer. Stopping
   * cancels the turn. Never throws: a failure ends the turn with a notice.
   */
  async turn(
    content: Block[],
    emit: (event: AgentEvent) => void,
    signal: AbortSignal,
    ask: (approval: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>,
    place: (path: string) => Place,
    relayed: RelayedTool[] = [],
    /** The one command of the agent's own the Studio sends this turn, as its Compress does `compact`. */
    allowed?: string,
    interviews?: Interviews,
  ): Promise<{ ok: boolean; notice?: Notice; spent: Spent }> {
    const name = this.plugin.name;
    const spent: Spent = { tokens: NO_TOKENS, calls: 0, ...(this.choosing.current.model ? { model: this.choosing.current.model } : {}) };
    const words = content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    const command = agentCommand(words, this.commands);
    if (command && command !== allowed) return { ok: false, notice: { text: `The Studio does not send ${name}'s own commands, such as /${command}. Say what you want in words.`, error: true }, spent };
    const reading: AcpReading = { said: false, thinking: false, heard: false, tools: new Map(), waiting: new Map(), place, dir: this.dir, relayed, plans: 0 };
    const listener = (update: Params) => {
      for (const event of translateAcp(update, reading)) emit(event);
    };
    this.updates.add(listener);
    const lifetime = new AbortController();
    const live = AbortSignal.any([signal, lifetime.signal]);
    this.interview = async (params) => {
      if (!interviews || params.sessionId !== this.session || live.aborted) return { outcome: 'cancelled' };
      reading.waiting.delete(String(params.toolCallId));
      return interviews.request(params.questions, emit, live);
    };
    this.ask = async (params) => {
      // A call still waiting to be named is shown before what it asks: its request names it in full.
      const call = (params.toolCall ?? {}) as ToolCall;
      for (const event of showWaiting(String(call.toolCallId ?? ''), reading, call)) emit(event);
      const decided = permissionFor(params, this.plugin, place, relayed);
      if (!('ask' in decided)) return decided.answer;
      reading.heard = true;
      const choice = await ask(decided.ask);
      return decided.answer(signal.aborted ? 'cancelled' : choice);
    };
    const sessionId = this.session!;
    let ending: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      this.rpc.notify('session/cancel', { sessionId });
      // An agent that does not say it stopped is ended: the next message starts it again on the same session.
      ending = setTimeout(() => this.close(), STOP_MS);
    };
    signal.addEventListener('abort', cancel);
    let notice: Notice | undefined;
    try {
      const prompt = acpPrompt(content, (this.caps.promptCapabilities as Params | undefined)?.image === true);
      const skill = this.skillToSend;
      const result = await Promise.race([
        this.rpc.request<{ stopReason?: unknown }>('session/prompt', {
          sessionId,
          prompt: skill ? [{ type: 'text', text: `Follow these instructions for the whole of this session.\n\n${skill}` }, ...prompt] : prompt,
        }),
        this.rpc.ended.then(() => {
          throw new Error(signal.aborted ? 'Stopped.' : `${name} stopped during the turn. ${this.rpc.lastWords()}`.trim());
        }),
      ]);
      if (skill) this.skillToSend = undefined;
      notice = stopNotice(result.stopReason, name);
      // A turn that ends having said and done nothing is one the agent could not run: a lapsed sign-in, most often,
      // which some agents only write to their own log.
      if (!notice && !reading.heard && !command && result.stopReason !== 'cancelled' && !signal.aborted)
        notice = { text: signInHint(this.plugin, `${name} ended the turn without a word. If its sign-in has lapsed, run \`${this.plugin.signIn}\` in a terminal, then send again.`), error: true, need: 'sign-in' };
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      const rpc = error instanceof RpcError ? error : undefined;
      const model = spent.model;
      notice = signal.aborted ? undefined : {
        text, error: true,
        ...(isRateLimit(text, rpc?.code) ? { limit: {
          agent: this.plugin.id, name, model, modelName: this.choosing.models.find(m => m.id === model)?.name,
          retryAt: retryDeadline(text, rpc?.data),
        } } : {}),
      };
    } finally {
      clearTimeout(ending);
      lifetime.abort();
      this.interview = async () => ({ outcome: 'cancelled' });
      this.updates.delete(listener);
      this.ask = async () => ({ outcome: { outcome: 'cancelled' } });
      signal.removeEventListener('abort', cancel);
    }
    if (signal.aborted && !notice) notice = { text: 'Stopped.', error: false };
    return { ok: !notice?.error && !signal.aborted, notice, spent };
  }

  close(): void {
    this.rpc.close();
  }
}

/**
 * An ACP agent for one project (OutsideSession): started on the project's first message, and again for the next
 * message once it ended (its own exit, or a stop it did not answer); its session opened before each turn, reopened
 * whenever the person's MCP servers changed, so one turned on mid-conversation reaches the agent with this message
 * (ADR 0032); and run on the person's model and effort.
 */
/** A session's file work refused: the session that only lists models reads and writes nothing. */
const NO_FILES: FileService = {
  read: async () => {
    throw new Refused('This session only lists models.');
  },
  write: async () => {
    throw new Refused('This session only lists models.');
  },
};

/**
 * The models an ACP agent offers, which it lists only in a session: one opened in `dir` for nothing else, with no MCP
 * server or prompt, then closed. Never switch a model where the choice would change the person's default (Kimi CLI).
 */
export async function listAcpModels(plugin: AgentManifest, launch: Launch, dir: string, version: string): Promise<AgentModel[]> {
  const agent = await AcpAgent.start(plugin, launch, dir, version, NO_FILES);
  try {
    const opened = await agent.rpc.request<Params>('session/new', { cwd: dir, mcpServers: [] });
    agent.choosing = choosingOf(opened ?? {});
    const { models } = agent.choosing;
    if (plugin.id === 'dsh' && typeof opened.sessionId === 'string') {
      // Only the active model advertises efforts. These selections belong to this probe's session alone.
      agent.session = opened.sessionId;
      for (const model of models) {
        await agent.choose({ model: model.id, effort: '' });
        model.efforts = agent.choosing.models.find((m) => m.id === model.id)?.efforts ?? [];
      }
    }
    return models;
  } catch (error) {
    if (error instanceof RpcError && error.code === -32000 && !isRateLimit(error.message)) throw new AgentProblem(signInHint(plugin, `${plugin.name} is not signed in. Run \`${plugin.signIn}\` in a terminal.`), 'sign-in');
    throw error;
  } finally {
    agent.close();
  }
}

export class AcpAdapter implements OutsideSession {
  private agent?: AcpAgent;

  /** Compress is offered only where the agent lists a `compact` command of its own in the session open now. */
  get caps(): AgentCaps {
    return { steer: false, compact: !!this.agent?.commands.has('compact') };
  }
  private opened?: { agent: AcpAgent; relayed: RelayedTool[]; handoff?: string };

  constructor(
    private readonly plugin: AgentManifest,
    private readonly launch: Launch,
    private readonly dir: string,
    private readonly version: string,
    private readonly files: FileService,
    private readonly place: (path: string) => Place,
    /** Told the models the agent offers in each session it opens: an agent lists them only in a session. */
    private readonly listed: (models: AgentModel[]) => void,
    private readonly interviews?: Interviews,
  ) {}

  async open(opening: Opening): Promise<string> {
    const name = this.plugin.name;
    if (!this.agent) {
      const started = await AcpAgent.start(this.plugin, this.launch, this.dir, this.version, this.files);
      this.agent = started;
      void started.rpc.ended.then(() => {
        if (this.agent === started) this.agent = undefined;
      });
      // Its own settings may trust a folder holding the project, where it writes without asking (ADR 0030).
      const trusted = await trustedFolder(this.plugin, this.dir);
      if (trusted) opening.emit({ type: 'text', text: `*${name} trusts ${trusted} in its own settings, so it may write files there without asking the Studio.*\n\n` });
    }
    const acp = this.agent;
    // The project's session, gone on with; a new one when the conversation was cleared or a checkpoint restored.
    const before = opening.thread;
    // An agent that reads no AGENTS.md of its own (Gemini CLI reads GEMINI.md) is given the project's as it opens.
    let skill = await opening.skill(this.plugin.agentsMd === 'studio');
    if (this.plugin.id === 'grok') skill += '\nFor explicitly requested AI-generated image or video assets, use GenerateImage or GenerateVideo. After each generation call open_motion_studio import_grok_media with the actual output basename (often .jpg even for a .png request). Use its returned media/ path, dimensions and duration. Do not use shell commands to copy or probe the files. Report any generation failure. Never substitute a placeholder without asking. For a question use either ask_person or native AskQuestion, never both for the same choice.';
    const thread = await acp.open(this.dir, skill, opening.studioUrl, before, relayedServers(opening.relayed));
    this.listed(acp.choosing.models);
    // A new session is given the handoff with the message; one that replaced a lost session says so (external.ts Opening).
    const handoff = thread !== before ? await opening.handoff?.() : undefined;
    if (handoff && before) opening.emit(recovered(name));
    await acp.choose(opening.settings);
    this.opened = { agent: acp, relayed: opening.relayed, handoff };
    return thread;
  }

  turn(
    content: Block[],
    emit: (event: AgentEvent) => void,
    signal: AbortSignal,
    ask: (approval: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>,
  ): Promise<{ ok: boolean; notice?: Notice; spent: Spent }> {
    const { agent, relayed, handoff } = this.opened!;
    return agent.turn(withHandoff(content, handoff), emit, signal, ask, this.place, relayed, undefined, this.interviews);
  }

  /**
   * The session compacted by the agent's own `/compact`, where it lists one. ACP reports no compaction, so the divider
   * is the Studio's, once the agent ran the command without a failure.
   */
  async compact(emit: (event: AgentEvent) => void, signal: AbortSignal): Promise<{ ok: boolean; notice?: Notice; spent: Spent }> {
    const { agent, relayed } = this.opened!;
    const outcome = await agent.turn([{ type: 'text', text: '/compact' }], emit, signal, async () => 'deny', this.place, relayed, 'compact');
    if (outcome.ok) emit(COMPACTED);
    return outcome;
  }

  steer(): boolean {
    return false;
  }

  close(): void {
    this.agent?.close();
  }
}
