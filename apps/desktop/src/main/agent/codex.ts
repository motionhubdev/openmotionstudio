// The person's own Codex, through `codex app-server` (ADR 0008): JSON-RPC, one message a line, over the stdio of a
// child started in the project folder. The Studio initializes it, opens (or resumes) the project's thread with the
// film's skill as its instructions and the Studio's MCP server (studio-mcp.ts) as its only one, the person's own
// servers switched off for the session and their hooks, notify program, memories, skills list, apps and plugins for
// the process (ISOLATION), and runs a turn as the panel's events: the agent's words as
// text, each command, file change or tool call as a tool line with its result, a Studio tool as the built-in agent's
// would be, a picture its own image generation made as a tool line showing it (kept for save_media by the path Codex
// saved it at), its plan as the panel's plan, how full its context is, and a divider where it compacted the thread. Codex works in its workspace sandbox; what it asks leave to do beyond it is a card the person answers
// (allow once, for the session, or deny), except an edit inside the project's writable files, allowed, and one into
// a protected path, refused. Nothing of the person's sign-in passes through here but whether there is one.

import type Anthropic from '@anthropic-ai/sdk';
import type { AgentChoice, AgentEvent, AgentModel, Approval, ApprovalAnswer } from '../../shared/api';
import { moment, question, summary } from './loop';
import { NO_TOKENS } from '@motionhub/harness';
import { type Spent, addSpent, codexTokens } from '../usage';
import { type Launch, type Opening, type OutsideSession, COMPACTED, agentEnv, planStatus, recovered, relayedServers, withHandoff } from './external';
import { type Params, Refused, RpcChild, RpcError } from './rpc';
import { PROJECT_TOOLS, STUDIO_TOOLS } from './studio-mcp';
import { clonesRepository } from './shell';
import { COMMANDS, COMMANDS_LABEL, OUTSIDE_EDITS, OUTSIDE_EDITS_LABEL, TOOL_LABEL, forSession, toolScope } from '../approvals';

/** The name the Studio's MCP server has in a Codex session. */
export const STUDIO_SERVER = 'open_motion_studio';

/** How long Codex waits for a relayed server's call: the Studio's own limit on one (mcp.ts), and a little over. */
const RELAYED_TIMEOUT_S = 11 * 60;

type ActiveTurn = { thread: string; signal: AbortSignal; id?: string; ended: boolean; deliveries: Set<Promise<boolean>> };

type Notice = { text: string; error: boolean };

/** A JSON-RPC connection to `codex app-server`. */
export type AppServer = RpcChild;

/**
 * What of the person's own Codex configuration is switched off for the Studio's app-server, as `-c` overrides at its
 * start (ADR 0008), so a session runs on the Studio's settings: no hooks, no program run after a turn (`notify`), no
 * memories read or written, no list of their skills in the model's context, no apps or plugins, and web search at
 * Codex's own default. Their global AGENTS.md, rules and `model_instructions_file` have no switch (architecture.md).
 */
export const ISOLATION = [
  'features.hooks=false',
  'notify=[]',
  'features.memories=false',
  'skills.include_instructions=false',
  'features.apps=false',
  'features.plugins=false',
  'web_search="cached"',
];

/** Starts `codex app-server` in the project folder and introduces the Studio to it. */
export async function startCodex(launch: Launch, dir: string, version: string): Promise<AppServer> {
  const args = [...launch.prefix, ...ISOLATION.flatMap((override) => ['-c', override]), 'app-server'];
  const server = new RpcChild(launch.command, args, dir, agentEnv(), 'Codex');
  try {
    await Promise.race([
      server.request('initialize', {
        clientInfo: { name: 'open-motion-studio', title: 'OpenMotionStudio', version },
        capabilities: { experimentalApi: false, requestAttestation: false },
      }),
      server.ended.then(() => {
        throw new Error(`Codex did not start. ${server.lastWords()}`.trim());
      }),
    ]);
  } catch (error) {
    server.close();
    throw error;
  }
  server.notify('initialized');
  return server;
}

/** Whether the person is signed in to Codex (a ChatGPT account or an API key), asked of Codex itself. */
export async function signedIn(server: AppServer): Promise<boolean> {
  const read = await server.request<{ account: unknown; requiresOpenaiAuth: boolean }>('account/read', {});
  return read.account !== null || !read.requiresOpenaiAuth;
}

/** How long a sign-in in the person's browser may take before the Studio stops waiting for it. */
const SIGN_IN_MS = 10 * 60_000;

/**
 * Signs the person in to Codex with their ChatGPT account, through Codex itself: it starts its own sign-in, `open`
 * shows its page in the person's browser, and this settles when Codex says the sign-in completed, or throws its reason.
 * The server must stay up until then, since the sign-in's callback is Codex's.
 */
export async function signInCodex(server: AppServer, open: (url: string) => void): Promise<void> {
  let stop = () => {};
  const done = new Promise<void>((resolve, reject) => {
    stop = server.on((method, params) => {
      if (method !== 'account/login/completed') return;
      if (params.success) resolve();
      else reject(new Error(typeof params.error === 'string' && params.error ? params.error : 'The sign-in did not complete.'));
    });
  });
  try {
    const started = await server.request<{ type: string; authUrl?: string }>('account/login/start', { type: 'chatgpt' });
    if (!started.authUrl || !/^https:\/\//.test(started.authUrl)) throw new Error('Codex did not give a sign-in page to open.');
    open(started.authUrl);
    await Promise.race([
      done,
      server.ended.then(() => {
        throw new Error(`Codex stopped during the sign-in. ${server.lastWords()}`.trim());
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('The sign-in took too long. Try again from Models.')), SIGN_IN_MS)),
    ]);
  } finally {
    stop();
  }
}

/**
 * The configuration a session runs with: the Studio's MCP server, and the person's MCP servers relayed through it
 * (ADR 0032), as the only ones, each of the person's own Codex servers switched off by name (Codex adds a session's
 * servers to theirs rather than replacing them). A relayed call may wait for the person's card
 * and then for a slow tool, so it is given the Studio's own limit rather than Codex's.
 */
export function sessionConfig(own: string[], studioUrl: string, relayed: string[] = []): Record<string, unknown> {
  const names = relayed.map(relayName);
  return {
    mcp_servers: {
      ...Object.fromEntries(own.filter((name) => name !== STUDIO_SERVER && !names.includes(name)).map((name) => [name, { enabled: false }])),
      [STUDIO_SERVER]: { url: studioUrl, enabled: true },
      ...Object.fromEntries(relayed.map((id) => [relayName(id), { url: `${studioUrl}/${id}`, enabled: true, tool_timeout_sec: RELAYED_TIMEOUT_S }])),
    },
  };
}

/**
 * The name a relayed server has in a Codex session: under the Studio's own, never the person's server's id. Codex lays
 * a session's servers over the person's of the same name, and a URL over their own command is a configuration it
 * refuses to load (`url is not supported for stdio`).
 */
export const relayName = (id: string): string => `${STUDIO_SERVER}_${id}`;

/**
 * The project's thread: the one it had, resumed, else a new one; either way with the film's skill as its developer
 * instructions and the session's configuration (sessionConfig), since the Studio's server has a new address each run.
 */
export async function openThread(server: AppServer, dir: string, instructions: string, studioUrl: string, thread?: string, relayed: string[] = []): Promise<string> {
  const read = await server.request<{ config: { mcp_servers?: Record<string, unknown> } }>('config/read', { cwd: dir });
  const config = sessionConfig(Object.keys(read.config.mcp_servers ?? {}), studioUrl, relayed);
  let opened: string | undefined;
  if (thread) {
    try {
      const resumed = await server.request<{ thread: { id: string } }>('thread/resume', {
        threadId: thread,
        developerInstructions: instructions,
        config,
      });
      opened = resumed.thread.id;
    } catch {
      // A thread Codex no longer has starts again; the panel keeps what was said.
    }
  }
  if (!opened) {
    const started = await server.request<{ thread: { id: string } }>('thread/start', {
      cwd: dir,
      sandbox: 'workspace-write',
      approvalPolicy: 'on-request',
      developerInstructions: instructions,
      config,
    });
    opened = started.thread.id;
  }
  // Wait for discovery before spending a turn: a failed local connection otherwise looks like missing tools to the model.
  await requireStudioTools(server, opened);
  return opened;
}

async function requireStudioTools(server: AppServer, threadId: string): Promise<void> {
  const listed = await server.request<{ data: { name: string; tools: Record<string, unknown> }[] }>('mcpServerStatus/list', {
    threadId,
    serverName: STUDIO_SERVER,
    detail: 'toolsAndAuthOnly',
  });
  const tools = listed.data.find((s) => s.name === STUDIO_SERVER)?.tools ?? {};
  const missing = STUDIO_TOOLS.filter((name) => !PROJECT_TOOLS.includes(name) && !tools[name]);
  if (missing.length) throw new Error(`Codex could not connect to the Studio’s tools (${missing.join(', ')}). Reopen the project to reconnect, then try again.`);
}

/** A model in Codex's `model/list`, as far as the Studio reads it. */
interface ListedModel {
  id: string;
  displayName?: string;
  hidden?: boolean;
  isDefault?: boolean;
  supportedReasoningEfforts?: { reasoningEffort: string }[];
  defaultReasoningEffort?: string;
}

/** The models the person's Codex offers (`model/list`), in its order, its default marked. */
export async function codexModels(server: AppServer): Promise<AgentModel[]> {
  const listed = await server.request<{ data: ListedModel[] }>('model/list', {});
  return listed.data
    .filter((m) => !m.hidden)
    .map((m) => ({
      id: m.id,
      name: m.displayName || m.id,
      efforts: (m.supportedReasoningEfforts ?? []).map((e) => e.reasoningEffort),
      ...(m.defaultReasoningEffort ? { effort: m.defaultReasoningEffort } : {}),
      ...(m.isDefault ? { default: true } : {}),
    }));
}

/**
 * The model and effort a turn runs on, both always sent, since Codex keeps a turn's choice for the thread's later
 * turns: a choice of the person's own default is said outright so going back to it takes. The default is what the
 * person's own Codex configuration names (`config/read`), else Codex's default model; an effort the model does not
 * take falls back to the model's own.
 */
export function codexChoice(
  settings: AgentChoice,
  config: { model?: unknown; model_reasoning_effort?: unknown },
  models: AgentModel[],
): { model: string; effort?: string } {
  const configured = typeof config.model === 'string' ? config.model : '';
  const model = settings.model || configured || models[0]?.id;
  if (!model) throw new Error('Codex named no model to run on.');
  const known = models.find((m) => m.id === model);
  const wanted = settings.effort || (typeof config.model_reasoning_effort === 'string' ? config.model_reasoning_effort : '');
  const effort = known && !known.efforts.includes(wanted) ? known.effort : wanted || known?.effort;
  return { model, ...(effort ? { effort } : {}) };
}

type Block = Anthropic.Beta.BetaContentBlockParam;

/** The person's message, as the built-in agent would get it, in Codex's input: its words in one text, its frames as images. */
export function codexInput(content: Block[]): Params[] {
  const text = content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n\n');
  const images = content.flatMap((block) =>
    block.type === 'image' && block.source.type === 'base64' ? [{ type: 'image', url: `data:${block.source.media_type};base64,${block.source.data}` }] : [],
  );
  return [{ type: 'text', text, text_elements: [] }, ...images];
}

/** How far a tool's output is kept for the panel. */
const OUTPUT = 2000;

type Item = Params & { type: string; id: string };

/**
 * Where a turn's translation is: whether the agent has said anything yet, so a second message starts on its own, and
 * how many plans the turn has shown.
 */
export interface Reading {
  said: boolean;
  plans: number;
}

/** The type of a picture Codex sent as base64, by its first bytes: PNG unless it is a JPEG, WebP or GIF. */
function pictureMime(base64: string): string {
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('UklGR')) return 'image/webp';
  if (base64.startsWith('R0lGOD')) return 'image/gif';
  return 'image/png';
}

/** Where Codex saved a picture its image generation made, for save_media to keep: none until one was made. */
export function generatedPicture(method: string, params: Params): string | undefined {
  const item = params.item as Item | undefined;
  if (method !== 'item/completed' || item?.type !== 'imageGeneration' || item.status !== 'completed' || item.failure) return undefined;
  return typeof item.savedPath === 'string' && item.savedPath ? item.savedPath : undefined;
}

/** What one of Codex's notifications means to the panel, for the turn under way. */
export function translate(method: string, params: Params, reading: Reading): AgentEvent[] {
  const item = params.item as Item | undefined;
  if (method === 'turn/plan/updated' && Array.isArray(params.plan)) {
    // Its plan, whole each time: each step's words and status, and the explanation it gives, as the plan's title.
    const steps = (params.plan as { step?: unknown; status?: unknown }[]).map((s) => ({ text: String(s.step ?? ''), status: planStatus(s.status) }));
    const title = typeof params.explanation === 'string' && params.explanation.trim() ? params.explanation.trim() : undefined;
    return [{ type: 'plan', plan: { ...(title ? { title } : {}), steps, revision: ++reading.plans } }];
  }
  // A compaction is an item of the thread's (`contextCompaction`, which replaced the `thread/compacted` notification).
  if (method === 'item/completed' && item?.type === 'contextCompaction') return [COMPACTED];
  if (method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
    reading.said = true;
    return [{ type: 'text', text: params.delta }];
  }
  if (method === 'item/started' && item) {
    switch (item.type) {
      case 'agentMessage':
        return reading.said ? [{ type: 'text', text: '\n\n' }] : [];
      case 'commandExecution': {
        const command = String(item.command ?? '');
        const script = command.replace(/^(?:"[^"]*[\\/](?:pwsh|powershell)\.exe"|(?:pwsh|powershell)(?:\.exe)?)\s+-Command\s+/i, '');
        return [{ type: 'tool', id: item.id, name: 'shell', summary: `Running ${script.slice(0, 120)}`, command }];
      }
      case 'fileChange': {
        const paths = ((item.changes as { path: string }[] | undefined) ?? []).map((c) => c.path);
        const first = paths[0] ?? 'files';
        return [{ type: 'tool', id: item.id, name: 'edit_file', summary: `Editing ${first}${paths.length > 1 ? ` and ${paths.length - 1} more` : ''}` }];
      }
      case 'mcpToolCall': {
        const tool = String(item.tool);
        // A Studio tool reads as the built-in agent's: its words, a still's moment, a question's card.
        if (item.server === STUDIO_SERVER) {
          const ask = question(tool, item.arguments);
          return [{ type: 'tool', id: item.id, name: tool, summary: summary(tool, item.arguments), at: moment(tool, item.arguments), ...(ask ? { ask } : {}) }];
        }
        // A relayed server by its own id, as the person added it.
        const named = String(item.server);
        const server = named.startsWith(relayName('')) ? named.slice(relayName('').length) : named;
        return [{ type: 'tool', id: item.id, name: tool, summary: `${server}: ${tool}` }];
      }
      case 'webSearch':
        return [{ type: 'tool', id: item.id, name: 'web_search', summary: 'Searching the web' }];
      case 'imageGeneration':
        return [{ type: 'tool', id: item.id, name: 'generate_image', summary: 'Generating a picture' }];
      default:
        return [];
    }
  }
  if (method === 'item/completed' && item) {
    switch (item.type) {
      case 'commandExecution': {
        const ok = item.status === 'completed' && (item.exitCode === 0 || item.exitCode === null);
        const output = typeof item.aggregatedOutput === 'string' ? item.aggregatedOutput : '';
        const text = output ? output.slice(-OUTPUT) : item.status === 'declined' ? 'Declined.' : `Exit code ${String(item.exitCode)}.`;
        return [{ type: 'tool-result', id: item.id, ok, text }];
      }
      case 'fileChange': {
        const changes = (item.changes as { path: string; kind?: { type?: string } }[] | undefined) ?? [];
        const text = changes.map((c) => `${c.kind?.type ?? 'update'} ${c.path}`).join('\n') || String(item.status);
        return [{ type: 'tool-result', id: item.id, ok: item.status === 'completed', text }];
      }
      case 'mcpToolCall': {
        const error = (item.error as { message?: string } | null)?.message;
        const result = item.result as { content?: { type: string; text?: string; data?: string; mimeType?: string }[]; isError?: boolean } | null;
        const text = error ?? (result?.content ?? []).flatMap((c) => (c.type === 'text' && c.text ? [c.text] : [])).join('\n');
        const picture = result?.content?.find((c) => c.type === 'image' && c.data);
        return [
          {
            type: 'tool-result',
            id: item.id,
            ok: item.status === 'completed' && !result?.isError,
            text: text.slice(0, OUTPUT),
            ...(picture ? { image: `data:${picture.mimeType ?? 'image/jpeg'};base64,${picture.data}` } : {}),
          },
        ];
      }
      case 'webSearch':
        return [{ type: 'tool-result', id: item.id, ok: true, text: '' }];
      case 'imageGeneration': {
        // Codex's own image tool (OpenAI's account, not an MCP server): the picture shown, its prompt as Codex rewrote
        // it, or why there is none. Its file stays where Codex saved it until save_media keeps it in media/.
        const failure = item.failure as { type?: string } | null | undefined;
        const ok = item.status === 'completed' && !failure;
        const prompt = typeof item.revisedPrompt === 'string' ? item.revisedPrompt : '';
        const result = typeof item.result === 'string' && item.result ? item.result : undefined;
        const why = failure?.type === 'usageLimitExceeded' ? 'Over the image limit of the Codex account.' : `Image generation ${String(item.status)}.`;
        return [{ type: 'tool-result', id: item.id, ok, text: ok ? prompt : why, ...(ok && result ? { image: `data:${pictureMime(result)};base64,${result}` } : {}) }];
      }
      default:
        return [];
    }
  }
  return [];
}

/** How a turn that Codex says has completed ended, for the panel. */
export function turnEnd(params: Params): Notice | undefined {
  const turn = params.turn as { status?: string; error?: { message?: string } | null } | undefined;
  if (turn?.status === 'interrupted') return { text: 'Stopped.', error: false };
  if (turn?.status === 'failed') return { text: turn.error?.message ?? 'Codex could not finish the turn.', error: true };
  return undefined;
}

/** Where a path is to the Studio: in the project's writable files, in a protected part of it, or outside it. */
export type Place = 'project' | 'protected' | 'outside';

/**
 * What the Studio does with a request Codex makes of it: answer it at once, or ask the person with a card and answer
 * by what they choose. `paths` are the files of the file change it concerns (from that item's start), `place` says
 * where a path is.
 */
export function approvalFor(
  method: string,
  params: Params,
  paths: string[],
  place: (path: string) => Place,
  relayed: string[] = [],
): { answer: unknown } | { ask: Omit<Approval, 'id'>; answer(choice: ApprovalAnswer): unknown } {
  // For the session is kept by the Studio (ADR 0062), so Codex is told only yes or no.
  const decision = (choice: ApprovalAnswer) => ({ decision: choice === 'deny' ? 'decline' : 'accept' });
  const reason = typeof params.reason === 'string' && params.reason ? params.reason : undefined;
  switch (method) {
    case 'mcpServer/elicitation/request': {
      // Codex asks before each MCP tool call; the Studio's own tools need no one's leave, and a relayed server's call is
      // put to the person by the Studio as it runs. Any other server's is declined.
      const ours = params.serverName === STUDIO_SERVER || relayed.map(relayName).includes(String(params.serverName));
      return { answer: { action: ours ? 'accept' : 'decline', content: ours ? {} : null, _meta: null } };
    }
    case 'item/commandExecution/requestApproval':
      if (clonesRepository(params.command)) return { answer: decision('deny') };
      return {
        ask: { title: 'Codex asks to run a command', detail: String(params.command ?? 'a command'), ...(reason ? { reason } : {}), ...forSession(COMMANDS, COMMANDS_LABEL) },
        answer: decision,
      };
    case 'item/fileChange/requestApproval': {
      const where = paths.map(place);
      if (where.includes('protected')) return { answer: { decision: 'decline' } };
      if (where.length && where.every((w) => w === 'project')) return { answer: { decision: 'accept' } };
      return {
        ask: { title: 'Codex asks to change files outside the project', detail: paths.join('\n') || String(params.grantRoot ?? 'files'), ...(reason ? { reason } : {}), ...forSession(OUTSIDE_EDITS, OUTSIDE_EDITS_LABEL) },
        answer: decision,
      };
    }
    case 'item/permissions/requestApproval': {
      const wanted = (params.permissions ?? {}) as { network?: unknown; fileSystem?: unknown };
      const granted = Object.fromEntries(Object.entries(wanted).filter(([, value]) => value !== null && value !== undefined));
      const what = Object.keys(granted).map((k) => (k === 'network' ? 'the network' : 'more of the file system'));
      return {
        // Granted for the turn: a later turn's request is answered by the Studio's asker while the session allows it.
        ask: {
          title: `Codex asks for ${what.join(' and ') || 'more permissions'}`,
          detail: JSON.stringify(granted, null, 1).slice(0, 600),
          ...(reason ? { reason } : {}),
          ...forSession(toolScope(`permissions:${Object.keys(granted).sort().join('+')}`), TOOL_LABEL),
        },
        answer: (choice: ApprovalAnswer) => (choice === 'deny' ? { permissions: {}, scope: 'turn' } : { permissions: granted, scope: 'turn' }),
      };
    }
    default:
      throw new Refused(`The Studio does not answer ${method}.`, -32601);
  }
}

/**
 * Runs one turn on the project's thread: the person's input in, Codex's work out as the panel's events, until Codex
 * says the turn completed. With no input, the turn is the thread's compaction on request (`thread/compact/start`),
 * which Codex runs as a turn of its own, its `contextCompaction` item the divider. Stopping interrupts the turn.
 * Never throws: a failure ends the turn with a notice.
 */
export async function codexTurn(
  server: AppServer,
  thread: string,
  input: Params[] | null,
  choice: { model: string; effort?: string },
  emit: (event: AgentEvent) => void,
  signal: AbortSignal,
  ask: (approval: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>,
  place: (path: string) => Place,
  relayed: string[] = [],
  generated: (path: string) => void = () => undefined,
  active?: ActiveTurn,
): Promise<{ ok: boolean; notice?: Notice; spent: Spent }> {
  const reading: Reading = { said: false, plans: 0 };
  // Codex says what each of its model calls took (`last`, under the turn's id); the turn took their sum.
  let spent: Spent = { tokens: NO_TOKENS, calls: 0 };
  /** The files of each file change under way, by item, for the approval it may ask. */
  const changing = new Map<string, string[]>();
  let turnId: string | undefined;
  let finished!: (notice: Notice | undefined) => void;
  const over = new Promise<Notice | undefined>((done) => {
    finished = notice => {
      if (active) active.ended = true;
      done(notice);
    };
  });
  const stop = server.on((method, params) => {
    if (params.threadId !== undefined && params.threadId !== thread) return;
    if (method === 'turn/started') {
      turnId = (params.turn as { id?: string } | undefined)?.id ?? turnId;
      // A compaction stopped before Codex named its turn is stopped now.
      if (signal.aborted) interrupt();
    }
    if (method === 'thread/tokenUsage/updated' && (!turnId || params.turnId === turnId)) {
      const usage = params.tokenUsage as { last?: { inputTokens?: unknown }; modelContextWindow?: unknown } | undefined;
      spent = addSpent(spent, { tokens: codexTokens(usage?.last), calls: 1 });
      // How full the context is (`context` in api.ts): the latest call's input, whose count includes the cached part.
      const used = usage?.last?.inputTokens;
      const window = usage?.modelContextWindow;
      if (typeof used === 'number') emit({ type: 'context', used, ...(typeof window === 'number' && window > 0 ? { window } : {}) });
    }
    const item = params.item as Item | undefined;
    if (method === 'item/started' && item?.type === 'fileChange')
      changing.set(item.id, ((item.changes as { path: string }[] | undefined) ?? []).map((c) => c.path));
    const picture = generatedPicture(method, params);
    if (picture) generated(picture);
    for (const event of translate(method, params, reading)) emit(event);
    if (method === 'turn/completed') finished(turnEnd(params));
    if (method === 'error' && params.willRetry === false) {
      finished({ text: (params.error as { message?: string } | undefined)?.message ?? 'Codex met an error.', error: true });
    }
    // A reply that broke off, which Codex asks for again by itself: the panel says so instead of thinking on.
    if (method === 'error' && params.willRetry === true) {
      const why = (params.error as { message?: string } | undefined)?.message;
      emit({ type: 'retrying', ...(why ? { why } : {}) });
    }
  });
  server.answer = async (method, params) => {
    const decided = approvalFor(method, params, changing.get(String(params.itemId)) ?? [], place, relayed);
    return 'ask' in decided ? decided.answer(await ask(decided.ask)) : decided.answer;
  };
  function interrupt(): void {
    if (!turnId) return;
    server
      .request('turn/interrupt', { threadId: thread, turnId })
      .catch((error: unknown) => emit({ type: 'text', text: `\n\n*Codex did not stop: ${error instanceof Error ? error.message : String(error)}*\n\n` }));
  }
  signal.addEventListener('abort', interrupt);
  let notice: Notice | undefined;
  try {
    if (input) {
      const started = await server.request<{ turn: { id: string } }>('turn/start', { threadId: thread, input, ...choice });
      turnId = started.turn.id;
      if (active) active.id = turnId;
    } else {
      // Answered at once with nothing; the turn it runs is named by its `turn/started`.
      await server.request('thread/compact/start', { threadId: thread });
    }
    if (signal.aborted) interrupt();
    notice = await Promise.race([
      over,
      server.ended.then(() => ({ text: `Codex stopped during the turn. ${server.lastWords()}`.trim(), error: true })),
    ]);
  } catch (error) {
    notice = { text: error instanceof Error ? error.message : String(error), error: true };
  } finally {
    stop();
    signal.removeEventListener('abort', interrupt);
    // A turn/completed notification may precede the response to a steer already sent.
    if (active) {
      active.ended = true;
      await Promise.allSettled(active.deliveries);
    }
  }
  if (signal.aborted && !notice) notice = { text: 'Stopped.', error: false };
  return { ok: !notice?.error && !signal.aborted, notice, spent: { ...spent, model: choice.model } };
}

/**
 * Codex for one project (OutsideSession): its app-server, started on the project's first message, and the project's
 * thread, opened before each turn with the person's MCP servers of the moment and run on the model and effort chosen
 * from their settings, their own Codex configuration (`config/read`) and the models Codex lists.
 */
export class CodexAdapter implements OutsideSession {
  readonly caps = { steer: true, compact: true };
  private active?: ActiveTurn;
  /** The app-server, once started: the Studio asks it whether the person is signed in, and signs them in through it. */
  server?: AppServer;
  private opened?: { thread: string; choice: { model: string; effort?: string }; relayed: string[]; handoff?: string; generated?: (path: string) => void };

  constructor(
    private readonly launch: Launch,
    private readonly dir: string,
    private readonly version: string,
    private readonly place: (path: string) => Place,
    /** The models Codex offers, which the workspace asks once while the app runs. */
    private readonly models: (server: AppServer) => Promise<AgentModel[]>,
  ) {}

  async open(opening: Opening): Promise<string> {
    this.server ??= await startCodex(this.launch, this.dir, this.version);
    const server = this.server;
    const relayed = relayedServers(opening.relayed);
    const thread = await openThread(server, this.dir, await opening.skill(false), opening.studioUrl, opening.thread, relayed);
    // A new thread is given the handoff with the message; one that replaced a lost thread says so (external.ts Opening).
    const handoff = thread !== opening.thread ? await opening.handoff?.() : undefined;
    if (handoff && opening.thread) opening.emit(recovered('Codex'));
    const [read, models] = await Promise.all([
      server.request<{ config: Parameters<typeof codexChoice>[1] }>('config/read', { cwd: this.dir }),
      this.models(server),
    ]);
    this.opened = { thread, choice: codexChoice(opening.settings, read.config, models), relayed, handoff, generated: opening.generated };
    return thread;
  }

  turn(
    content: Block[],
    emit: (event: AgentEvent) => void,
    signal: AbortSignal,
    ask: (approval: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>,
  ): Promise<{ ok: boolean; notice?: Notice; spent: Spent }> {
    const { thread, choice, relayed, handoff, generated } = this.opened!;
    const active: ActiveTurn = { thread, signal, ended: false, deliveries: new Set() };
    this.active = active;
    return codexTurn(this.server!, thread, codexInput(withHandoff(content, handoff)), choice, emit, signal, ask, this.place, relayed, generated, active);
  }

  /** The thread compacted by Codex, on request (`thread/compact/start`), as a turn of its own. */
  compact(emit: (event: AgentEvent) => void, signal: AbortSignal): Promise<{ ok: boolean; notice?: Notice; spent: Spent }> {
    const { thread, choice, relayed } = this.opened!;
    // It asks nothing: no card can come of it.
    return codexTurn(this.server!, thread, null, choice, emit, signal, async () => 'deny', this.place, relayed);
  }

  async steer(content: Block[]): Promise<boolean> {
    const active = this.active;
    if (!this.caps.steer || !active?.id || active.ended || active.signal.aborted || !this.server) return false;
    if (!content.length || content.some(block => block.type !== 'text')) return false;
    const delivery = this.append(this.server, active.thread, active.id, content);
    active.deliveries.add(delivery);
    try {
      return await delivery;
    } finally {
      active.deliveries.delete(delivery);
    }
  }

  private async append(server: AppServer, threadId: string, expectedTurnId: string, content: Block[]): Promise<boolean> {
    try {
      const reply = await server.request<{ turnId: string }>('turn/steer', { threadId, expectedTurnId, input: codexInput(content) });
      if (reply?.turnId === expectedTurnId) return true;
    } catch (error) {
      if (error instanceof RpcError) {
        if (error.code === -32601) {
          this.caps.steer = false;
          return false;
        }
        if (/^(no active turn to steer|expected active turn id .+ but found .+|cannot steer a (review|compact) turn)$/i.test(error.message)) return false;
      }
    }
    throw new Error('Codex did not confirm delivery. Check the conversation before sending again.');
  }

  close(): void {
    if (this.active) this.active.ended = true;
    this.server?.close();
  }
}
