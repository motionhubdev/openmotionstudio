// The Studio's tools for an outside agent (ADR 0008), as a Model Context Protocol server over streamable HTTP: one
// per session, on 127.0.0.1 at a random port, answering only at a path with a random secret in it, and gone when the
// session ends. It speaks the least of MCP an agent needs (initialize, tools/list, tools/call, ping), with each answer
// as a JSON body and no event stream, and runs the same tools the built-in agent has (tools.ts): checking the film,
// a still of it, the motion catalogue, and a question to the person. A request from a page in a browser (it carries an
// Origin) is refused, so no site can reach it.
//
// Beside the Studio's own path, each of the person's MCP servers turned on has one of its own (`<path>/<server id>`,
// ADR 0032): its tools listed and called through the Studio's one client (mcp.ts), each call put to the person first.
// A call is answered as an event stream when the agent takes one: the server's progress passed on, and a comment every
// 15 s while nothing else is said, since Claude Code gives up on a stream silent for 60 s (docs/tech/mcp-servers.md).
// An agent that stops every MCP call at a limit of its own (its plugin's `mcpTimeout`) is answered before it with a
// job, which the call goes on as; the Studio's `wait` tool gives the job's result once it comes.
//
// At `<path>/_permission` it serves one tool, `approve`, which Claude Code asks for leave through
// (`--permission-prompt-tool`, ADR 0038): the answer, the Studio's own or the person's on a card, as one text block.

import { randomUUID } from 'node:crypto';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CallToolResult } from '@modelcontextprotocol/client';
import { BROWSE_TOOLS, TOOLS, type ToolContext, type ToolOutcome, runTool, suggestionReminder } from './tools';
import { GROK_MEDIA } from './grok-media';
import { RENDER_TOOLS } from '../blender-render';
import type { McpProgress, McpTool } from '../mcp';

/** The person's MCP servers as one session reaches them: their tools, and a call as the person chose (mcp.ts, useMcpTool). */
export interface Relay {
  tools(): Promise<McpTool[]>;
  call(tool: McpTool, args: Record<string, unknown>, signal: AbortSignal, onProgress?: (progress: McpProgress) => void): Promise<CallToolResult>;
  /** How long the agent waits for an MCP call before it gives up, in ms; none when it waits as long as a call takes. */
  limit?: number;
}

/** The path, beside the Studio's own, of the permission tool Claude Code asks through: no server's id can be it. */
export const PERMISSION_PATH = '_permission';

/** How the Studio answers Claude Code's request for leave: `{ behavior: 'allow' | 'deny', ... }` (claude.ts). */
export type Permission = (asked: Record<string, unknown>) => Promise<object>;

const APPROVE_TOOL = {
  name: 'approve',
  description: "Claude Code's permission prompt: asks the Studio, and through it the person, whether a tool call may run.",
  inputSchema: {
    type: 'object',
    properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } },
    required: ['tool_name', 'input'],
  },
};

/** The answer to one JSON-RPC message at the permission path, or undefined for a notification. */
export async function permissionAnswer(message: Rpc, permission: Permission): Promise<object | undefined> {
  if (message.id === undefined || message.id === null) return undefined;
  const reply = (result: object) => ({ jsonrpc: '2.0', id: message.id, result });
  switch (message.method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'open-motion-studio-permission', version: '0' },
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: [APPROVE_TOOL] });
    case 'tools/call': {
      if (message.params?.name !== APPROVE_TOOL.name) return { jsonrpc: '2.0', id: message.id, error: { code: -32602, message: `There is no tool named ${String(message.params?.name)}.` } };
      // One text block and no structured content: what Claude Code reads a permission prompt tool's answer from.
      const verdict = await permission((message.params?.arguments ?? {}) as Record<string, unknown>);
      return reply({ content: [{ type: 'text', text: JSON.stringify(verdict) }] });
    }
    default:
      return { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `The Studio does not answer ${String(message.method)}.` } };
  }
}

/** How long before the agent's limit a call still running is handed over as a job. */
export const HANDOVER_MS = 10_000;

/**
 * The Studio's own tools offered beside STUDIO_TOOLS once the person's servers are relayed: `wait` only to an agent with
 * a limit, the render tools only with MCP for Blender, the browser's only in a project open in a window.
 */
export const RELAY_TOOLS = ['wait', ...RENDER_TOOLS, ...BROWSE_TOOLS];

const WAIT_TOOL = {
  name: 'wait',
  description:
    "Waits for a job: a call to one of the person's MCP servers that was still running when it had to answer. Gives the call's result, or says the job is still running, in which case call wait again with it.",
  input_schema: { type: 'object', properties: { job: { type: 'string', description: 'The job the call was answered with.' } }, required: ['job'] },
};

/** A relayed call answered as a job, going on: its result when it comes, and how to stop it. */
interface Job {
  label: string;
  result: Promise<CallToolResult>;
  controller: AbortController;
}

/** `work`'s value, or undefined if it is still running after `ms`. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([work, new Promise<undefined>((done) => (timer = setTimeout(() => done(undefined), Math.max(0, ms))))]);
  } finally {
    clearTimeout(timer);
  }
}

const stillRunning = (job: string, label: string): CallToolResult => ({
  content: [{ type: 'text', text: `${label} is still running, as job ${job}. Call the Studio's wait tool with job "${job}" for its result; it may take minutes.` }],
});

/** How often a relayed call that says nothing sends a comment, so the agent's stream stays open. */
export const KEEPALIVE_MS = 15_000;

/** The tools an outside agent gets from the Studio: what only the Studio can do; files it reads and writes itself. */
export const STUDIO_TOOLS = ['read_command', 'use_reference', 'reference_notes', 'compare_reference', 'check_motion', 'read_file', 'check', 'verify_film', 'still', 'study_reference', 'search_motions', 'use_motion', 'use_font', 'search_media', 'use_media', 'ask_person', 'suggest_next', 'list_voices', 'voice_lines', 'read_playbook', 'start_from_film', 'add_rule', 'propose_change', 'add_lesson', 'checklist', 'draft_playbook', 'draft_skill', 'save_media', 'get_repository', 'propose_title', 'export_film', 'show_workspace'];
/**
 * STUDIO_TOOLS a check that the Studio's server is connected does not wait for: those only a film made from a playbook
 * uses, and tools added after the earliest recorded sessions.
 */
export const PROJECT_TOOLS = ['read_command', 'use_reference', 'reference_notes', 'compare_reference', 'check_motion', 'read_file', 'read_playbook', 'start_from_film', 'add_rule', 'propose_change', 'add_lesson', 'checklist', 'draft_playbook', 'draft_skill', 'save_media', 'get_repository', 'propose_title', 'export_film', 'show_workspace'];

/** The largest request the server reads. */
const MAX_BODY = 1024 * 1024;

type Rpc = { jsonrpc?: string; id?: number | string | null; method?: string; params?: Record<string, unknown> };

/** A tool's outcome as MCP content: its text and, for a still, its picture. */
export function mcpContent(outcome: ToolOutcome): { content: object[]; isError: boolean } {
  type Part = { type: string; text?: string; source?: { type: string; media_type?: string; data?: string } };
  const blocks: Part[] = typeof outcome.content === 'string' ? [{ type: 'text', text: outcome.content }] : (outcome.content as Part[]);
  const content: object[] = blocks.flatMap((block): object[] =>
    block.type === 'text'
      ? [{ type: 'text', text: block.text ?? '' }]
      : block.type === 'image' && block.source?.type === 'base64'
        ? [{ type: 'image', data: block.source.data, mimeType: block.source.media_type }]
        : [],
  );
  return { content, isError: !outcome.ok };
}

/** Tools a session's own path offers beside STUDIO_TOOLS: their definitions, and a call to one (undefined for another name). */
export interface MoreTools {
  tools: { name: string; description?: string; input_schema: object }[];
  call(name: string, args: Record<string, unknown>): Promise<object> | undefined;
}

/** The answer to one JSON-RPC message, or undefined for a notification. */
export async function answer(message: Rpc, tools: ToolContext, version: string, more?: MoreTools): Promise<object | undefined> {
  if (message.id === undefined || message.id === null) return undefined;
  const reply = (result: object) => ({ jsonrpc: '2.0', id: message.id, result });
  switch (message.method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'open-motion-studio', version },
        instructions: 'Before your final reply, call suggest_next({"text":"…"}) once with the next concrete request in the user’s voice and language, including after research or discussion. Skip after ask_person or if no useful action remains. Studio tools: check builds and draws the film, verify_film is the final gate after the last edit, still shows a frame, motions come from motionhub, and ask_person puts one question to the person.',
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({
        tools: [...TOOLS.filter((tool) => STUDIO_TOOLS.includes(tool.name)), ...(more?.tools ?? [])].map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.input_schema,
        })),
      });
    case 'tools/call': {
      const name = message.params?.name;
      const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
      // Clients cache the session's list. Block extra tools at dispatch, not just at discovery.
      const extra = typeof name === 'string' && !tools.builtinId?.() ? more?.call(name, args) : undefined;
      if (extra) return reply(await extra);
      if (typeof name !== 'string' || !STUDIO_TOOLS.includes(name))
        return { jsonrpc: '2.0', id: message.id, error: { code: -32602, message: `There is no Studio tool named ${String(name)}.` } };
      const outcome = await runTool(name, args, tools);
      const result = mcpContent(outcome);
      const reminder = tools.suggest && suggestionReminder(name, outcome);
      if (reminder) result.content.push({ type: 'text', text: reminder, annotations: { audience: ['assistant'] } });
      return reply(result);
    }
    default:
      return { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `The Studio does not answer ${String(message.method)}.` } };
  }
}

const read = (request: IncomingMessage) =>
  new Promise<string>((done, fail) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > MAX_BODY) {
        fail(new Error('Too large.'));
        request.destroy();
      }
    });
    request.on('end', () => done(body));
    request.on('error', fail);
  });

/** A running Studio MCP server: the URL the agent is given, and how to end it. */
export interface StudioMcp {
  url: string;
  close(): void;
}

const send = (response: ServerResponse, status: number, body?: object) => {
  response.writeHead(status, body ? { 'content-type': 'application/json' } : {});
  response.end(body ? JSON.stringify(body) : undefined);
};

/**
 * One message to a relayed server, answered on `response`. `running` holds the calls under way on this session by
 * server and request id, so a cancellation reaches only the call it names; `jobs`, the calls answered as jobs.
 */
export async function relayMessage(
  message: Rpc,
  server: string,
  relay: Relay,
  running: Map<string, AbortController>,
  jobs: Map<string, Job>,
  accept: string,
  response: ServerResponse,
  builtinId: ToolContext['builtinId'],
): Promise<void> {
  const reply = (result: object) => send(response, 200, { jsonrpc: '2.0', id: message.id, result });
  const fail = (code: number, text: string) => send(response, 200, { jsonrpc: '2.0', id: message.id, error: { code, message: text } });
  if (message.id === undefined || message.id === null) {
    if (message.method === 'notifications/cancelled') running.get(`${server}:${String(message.params?.requestId)}`)?.abort();
    return send(response, 202);
  }
  const listed = async () => (await relay.tools()).filter((t) => t.server === server);
  switch (message.method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof message.params?.protocolVersion === 'string' ? message.params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: server, version: '0' },
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: (await listed()).map(({ tool }) => tool) });
    case 'tools/call': {
      const name = message.params?.name;
      const found = (await listed()).find((t) => t.tool.name === name);
      const command = builtinId?.();
      if (command) return fail(-32602, `External tools are not available during /${command}.`);
      if (!found) return fail(-32602, `${server} has no tool named ${String(name)}.`);
      const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
      const token = (message.params?._meta as { progressToken?: unknown } | undefined)?.progressToken;
      const key = `${server}:${String(message.id)}`;
      const controller = new AbortController();
      running.set(key, controller);
      const stream = accept.includes('text/event-stream');
      const event = (body: object) => response.write(`event: message\ndata: ${JSON.stringify(body)}\n\n`);
      let beat: NodeJS.Timeout | undefined;
      response.on('close', () => {
        clearInterval(beat);
        if (!response.writableFinished) controller.abort();
      });
      if (stream) {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        response.flushHeaders();
        beat = setInterval(() => response.write(': keepalive\n\n'), KEEPALIVE_MS);
      }
      const end = (body: object) => {
        clearInterval(beat);
        running.delete(key);
        if (response.destroyed || response.writableEnded) return;
        if (!stream) return send(response, 200, body);
        event(body);
        response.end();
      };
      try {
        const work = relay.call(found, args, controller.signal, stream && token !== undefined ? (p) => event({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, ...p } }) : undefined);
        let result = relay.limit ? await within(work, relay.limit - HANDOVER_MS) : await work;
        if (!result) {
          // The agent would give up on it: the call goes on as a job, the card with it, and `wait` gives its result.
          const job = randomUUID().slice(0, 8);
          const label = `${server}'s ${found.tool.name}`;
          work.catch(() => {});
          running.delete(key);
          jobs.set(job, { label, result: work, controller });
          result = stillRunning(job, label);
        }
        end({ jsonrpc: '2.0', id: message.id, result });
      } catch (error) {
        end({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: error instanceof Error ? error.message : String(error) } });
      }
      return;
    }
    default:
      return fail(-32601, `The Studio does not answer ${String(message.method)}.`);
  }
}

/**
 * Starts a server for one session's tools, the person's MCP servers relayed beside them, and the permission tool
 * Claude Code asks through.
 */
export async function startStudioMcp(tools: ToolContext, version: string, relay?: Relay, permission?: Permission): Promise<StudioMcp> {
  const path = `/mcp/${randomUUID()}`;
  const running = new Map<string, AbortController>();
  const jobs = new Map<string, Job>();
  // With the person's servers relayed, the Studio's own path also keeps their links, and waits on a job for an agent with a limit.
  // The render job tools only while the turn has MCP for Blender's code tool on (blender-render.ts); the browser's
  // while the session has one (ADR 0051).
  const more: MoreTools | undefined = relay && {
    get tools() {
      return [
        ...TOOLS.filter((tool) => (RENDER_TOOLS.includes(tool.name) && tools.render?.offered()) || (BROWSE_TOOLS.includes(tool.name) && tools.browser)),
        ...(tools.importGrokMedia ? [GROK_MEDIA] : []),
        ...(relay.limit ? [WAIT_TOOL] : []),
      ];
    },
    call: (name, args) => {
      if ((RENDER_TOOLS.includes(name) && tools.render) || (BROWSE_TOOLS.includes(name) && tools.browser)) return runTool(name, args, tools).then(mcpContent);
      if (name === GROK_MEDIA.name && tools.importGrokMedia) {
        return tools.importGrokMedia(args.filename).then(
          result => ({ content: [{ type: 'text', text: JSON.stringify(result) }] }),
          error => ({ isError: true, content: [{ type: 'text', text: String(error) }] }),
        );
      }
      if (name !== 'wait' || !relay.limit) return undefined;
      return (async (): Promise<CallToolResult> => {
        const id = String(args.job ?? '');
        const job = jobs.get(id);
        if (!job) return { content: [{ type: 'text', text: `There is no job ${id}: its result was given already, or the session started again.` }], isError: true };
        const settled = job.result.catch((error): CallToolResult => ({ content: [{ type: 'text', text: `${job.label} failed: ${error instanceof Error ? error.message : String(error)}` }], isError: true }));
        const result = await within(settled, relay.limit! - HANDOVER_MS);
        if (!result) return stillRunning(id, job.label);
        jobs.delete(id);
        return result;
      })();
    },
  };
  const server = createServer((request, response) => {
    if (permission && request.url === `${path}/${PERMISSION_PATH}` && !request.headers.origin) {
      if (request.method !== 'POST') return send(response, 405);
      read(request).then(
        async (body) => {
          let message: Rpc;
          try {
            message = JSON.parse(body);
          } catch {
            return send(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON.' } });
          }
          if (!message || typeof message !== 'object' || Array.isArray(message)) return send(response, 400);
          // The person may think for minutes over a card: answered as an event stream where the agent takes one, with
          // a comment every 15 s, as a relayed call is, so the agent does not give up on a silent stream.
          const stream = message.method === 'tools/call' && String(request.headers.accept ?? '').includes('text/event-stream');
          let beat: NodeJS.Timeout | undefined;
          if (stream) {
            response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
            response.flushHeaders();
            beat = setInterval(() => response.write(': keepalive\n\n'), KEEPALIVE_MS);
            response.on('close', () => clearInterval(beat));
          }
          const reply = await permissionAnswer(message, permission).catch((error) => ({
            jsonrpc: '2.0',
            id: message.id ?? null,
            error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
          }));
          clearInterval(beat);
          if (!stream) return send(response, reply ? 200 : 202, reply);
          if (!response.destroyed) response.end(`event: message\ndata: ${JSON.stringify(reply)}\n\n`);
        },
        () => send(response, 413),
      );
      return;
    }
    const relayed = request.url?.startsWith(`${path}/`) ? request.url.slice(path.length + 1) : undefined;
    if ((request.url !== path && !(relay && relayed && /^[a-z0-9-]{1,40}$/.test(relayed))) || request.headers.origin) return send(response, 404);
    if (request.method !== 'POST') return send(response, 405);
    if (relayed) {
      read(request).then(
        (body) => {
          let message: Rpc;
          try {
            message = JSON.parse(body);
          } catch {
            return send(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON.' } });
          }
          if (!message || typeof message !== 'object' || Array.isArray(message)) return send(response, 400);
          void relayMessage(message, relayed, relay!, running, jobs, String(request.headers.accept ?? ''), response, tools.builtinId).catch((error) => {
            if (!response.headersSent) send(response, 500, { jsonrpc: '2.0', id: message.id ?? null, error: { code: -32603, message: String(error) } });
          });
        },
        () => send(response, 413),
      );
      return;
    }
    read(request).then(
      async (body) => {
        let parsed: Rpc | Rpc[];
        try {
          parsed = JSON.parse(body);
        } catch {
          return send(response, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON.' } });
        }
        const messages = Array.isArray(parsed) ? parsed : [parsed];
        const answers = (await Promise.all(messages.map((m) => answer(m, tools, version, more)))).filter((a) => a !== undefined);
        if (!answers.length) return send(response, 202);
        send(response, 200, Array.isArray(parsed) ? answers : answers[0]);
      },
      () => send(response, 413),
    );
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', done);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}${path}`,
    close: () => {
      for (const call of running.values()) call.abort();
      for (const job of jobs.values()) job.controller.abort();
      server.close();
    },
  };
}
