// The person's MCP servers (ADR 0032, docs/tech/mcp-servers.md): the Studio is their one client. Each server turned on
// in Settings is connected once, on first use, and its tools are offered to every agent: called in this process for
// the built-in one, and relayed through the Studio's loopback server (agent/studio-mcp.ts) for Claude Code, Codex and
// ACP agents. A server is remote, reached at its address, or local, a program started through npx or uvx (ADR 0033,
// mcp-stdio.ts). Its headers' or variables' values, or its sign-in in the browser (ADR 0034, mcp-oauth.ts), are opened
// from keys.json only to connect, and never reach an agent.
//
// Every call, whichever agent makes it, goes through useMcpTool: the person's choice for the tool (allow, ask, off),
// the card when it asks, its progress in the panel, and the pictures, sounds and clips it answers with kept in the
// project's media/. A link it answers with is kept for save_media, which alone fetches one.

import type Anthropic from '@anthropic-ai/sdk';
import { Client, SSEClientTransport, SdkHttpError, StreamableHTTPClientTransport, UnauthorizedError, type CallToolResult, type Tool } from '@modelcontextprotocol/client';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { isAbsolute, join, normalize } from 'node:path';
import type { AgentEvent, Approval, ApprovalAnswer, McpChoice, McpToolView } from '../shared/api';
import type { ToolOutcome } from './agent/tools';
import { app } from 'electron';
import { DOWNLOAD_LABEL, TOOL_LABEL, downloadScope, forSession, mcpScope, siteOf } from './approvals';
import { log, logFailure } from './log';
import { studioFetch } from './network';
import { keepReferenceDownload } from './save-reference-link';
import { bytesForAgent } from './pictures';
import { SignInNeeded, signedIn } from './mcp-oauth';
import { RUNTIME_PAGES, findRuntime, stdioTransport } from './mcp-stdio';
import { CREDITS, type Credit, type MediaKind, NOT_STATED, howToUse, pictureType, readCredits, runFfmpeg } from './media';
import { type McpConnection, providers } from './providers';

/** A tool of one of the person's servers, offered to agents: one the person did not turn off. */
export interface McpTool {
  /** The server's id, as agents see it. */
  server: string;
  /** The server's name, as the person gave it. */
  serverName: string;
  tool: Tool;
  /** Whether it runs without asking. */
  choice: Exclude<McpChoice, 'off'>;
  /** It changes something on a server whose tools spend the person's credit: its card says so. */
  costs?: boolean;
}

/** How long a turn waits for a server to start and list its tools: past it, the server is there from a later turn. */
const LISTING_MS = 30_000;

/** How long a server may take to start: a local one's first start fetches its package. */
const STARTING_MS = 3 * 60_000;

/** How long a relayed call may run, unless the server reports progress, which starts the wait again. */
export const MCP_CALL_MS = 10 * 60_000;

/** The most of a result's text the agent reads. */
const MAX_TEXT = 100_000;

/** The largest file a server's answer or a link it gave is kept as. */
const LARGEST = 400 * 1024 * 1024;

/** The most links a project keeps from servers' answers for save_media. */
const MAX_LINKS = 500;

interface Connected {
  client: Client;
  name: string;
  tools: Tool[];
}

/** A tool's choice when the person has set none: a tool its server says only reads runs; any other asks. */
export const defaultChoice = (tool: Tool): Exclude<McpChoice, 'off'> => (tool.annotations?.readOnlyHint === true ? 'allow' : 'ask');

/** The servers turned on, each connected on first use and kept until the settings change or the Studio quits. */
export class McpServers {
  onIcons?: (endpoint: string, sources: string[]) => void;
  private readonly open = new Map<string, Promise<Connected>>();

  constructor(
    /** The servers turned on, or the one named, with their headers' values opened. */
    private readonly connections: (only?: string) => Promise<McpConnection[]>,
    private readonly version: string,
  ) {}

  /**
   * The tools of every server turned on, but those the person turned off. A server that cannot be reached is left out,
   * and why is in the log; one still starting after LISTING_MS is left out of this turn and keeps starting.
   */
  async tools(): Promise<McpTool[]> {
    const listed = await Promise.all(
      (await this.connections()).map(async (c) => {
        let timer: NodeJS.Timeout | undefined;
        try {
          const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), LISTING_MS)));
          const connected = await Promise.race([this.connected(c), late]);
          if (!connected) {
            log('mcp.slow', { server: c.id });
            return [];
          }
          const { name, tools } = connected;
          return tools.flatMap((tool): McpTool[] => {
            const choice = c.tools[tool.name] ?? c.defaults[tool.name] ?? defaultChoice(tool);
            const costs = c.costs && tool.annotations?.readOnlyHint !== true;
            return choice === 'off' ? [] : [{ server: c.id, serverName: name, tool, choice, ...(costs ? { costs: true } : {}) }];
          });
        } catch (error) {
          logFailure('mcp.failed', error, { server: c.id });
          return [];
        } finally {
          clearTimeout(timer);
        }
      }),
    );
    return listed.flat();
  }

  /** Connects to one server afresh, whether it is on or not, and lists its tools with each one's choice; for Settings. */
  async test(id: string): Promise<McpToolView[]> {
    const [c] = await this.connections(id);
    if (!c) throw new Error('That MCP server no longer exists.');
    this.drop(id);
    return (await this.connected(c)).tools.map((tool) => ({
      name: tool.name,
      description: (tool.description ?? tool.title ?? '').slice(0, 300),
      readOnly: tool.annotations?.readOnlyHint === true,
      choice: c.tools[tool.name] ?? c.defaults[tool.name] ?? defaultChoice(tool),
    }));
  }

  /** Calls a tool; a server that fails is connected again on its next use. */
  async call(server: string, tool: string, args: Record<string, unknown>, signal: AbortSignal, onProgress?: (progress: McpProgress) => void): Promise<CallToolResult> {
    let opening = this.open.get(server);
    if (!opening) {
      const c = (await this.connections()).find((on) => on.id === server);
      if (!c) throw new Error(`The MCP server ${server} is turned off in Settings.`);
      opening = this.connected(c);
    }
    const { client } = await opening;
    try {
      return (await client.callTool(
        { name: tool, arguments: args },
        { signal, timeout: MCP_CALL_MS, resetTimeoutOnProgress: true, ...(onProgress ? { onprogress: onProgress } : {}) },
      )) as CallToolResult;
    } catch (error) {
      if (!signal.aborted) this.drop(server);
      throw error;
    }
  }

  /** Ends every connection, a local server's program with it; the next use connects again with the settings as they are then. */
  close(): Promise<void> {
    return Promise.all([...this.open.keys()].map((id) => this.drop(id))).then(() => {});
  }

  private drop(id: string): Promise<void> {
    const opening = this.open.get(id);
    this.open.delete(id);
    return opening ? opening.then((c) => c.client.close()).catch(() => {}) : Promise.resolve();
  }

  private connected(c: McpConnection): Promise<Connected> {
    let opening = this.open.get(c.id);
    if (!opening) {
      const started = connect(c, this.version);
      opening = started;
      this.open.set(c.id, started);
      started.then(
        // A server that ends (a local one's program exits) is started again on its next use.
        ({ client }) => {
          if (c.transport === 'http' && c.custom && this.open.get(c.id) === started) {
            this.onIcons?.(c.url, client.getServerVersion()?.icons?.slice(0, 3).map(icon => icon.src) ?? []);
          }
          const ended = client.onclose;
          client.onclose = () => {
            if (this.open.get(c.id) === started) this.open.delete(c.id);
            ended?.();
          };
        },
        () => {
          if (this.open.get(c.id) === started) this.open.delete(c.id);
        },
      );
    }
    return opening;
  }
}

/** What a server says of a call under way. */
export interface McpProgress {
  progress: number;
  total?: number;
  message?: string;
}

/** The Studio's one client of the person's MCP servers, shared by every project. */
let shared: McpServers | null = null;
export const mcpServers = (): McpServers => (shared ??= new McpServers((only) => providers().mcpConnections(only), app.getVersion()));

/** A local server's program started through its runtime, or a remote one over Streamable HTTP, else the older SSE. */
async function connect(c: McpConnection, version: string): Promise<Connected> {
  const client = () => new Client({ name: 'open-motion-studio', version });
  if (c.transport === 'stdio') {
    const launch = await findRuntime(c.command);
    if (!launch) throw new Error(`${c.command} is not installed: install ${c.command === 'npx' ? 'Node.js' : 'uv'} (${RUNTIME_PAGES[c.command]}), then try again.`);
    const { transport, stderr } = stdioTransport(launch, c.command, c.args, c.env, c.secrets);
    const connected = client();
    try {
      await connected.connect(transport, { timeout: STARTING_MS });
      const { tools } = await connected.listTools();
      // What a program says as it ends is kept for main.log, its secrets masked.
      const ended = connected.onclose;
      connected.onclose = () => {
        if (stderr()) log('mcp.exited', { server: c.id, stderr: stderr() });
        ended?.();
      };
      return { client: connected, name: c.name, tools };
    } catch (error) {
      await connected.close().catch(() => {});
      const said = stderr();
      if (said) log('mcp.stderr', { server: c.id, stderr: said });
      throw new Error(`${c.name} did not start: ${error instanceof Error ? error.message : String(error)}${said ? `
${said.slice(-600)}` : ''}`);
    }
  }
  const url = new URL(c.url);
  // A server signed in to sends its token, refreshed by the client package when the server refuses it.
  const authorization = c.signIn && (await signedIn(c.url, c.signIn));
  const options = { requestInit: { headers: c.headers }, ...(authorization ?? { fetch: studioFetch }) };
  let connected = client();
  try {
    await connected.connect(new StreamableHTTPClientTransport(url, options));
  } catch (error) {
    // A server that asks for a sign-in is not an older one to try over SSE.
    if (asksSignIn(error) && !Object.keys(c.headers).length) throw new Error(`${c.name} asks you to sign in: open Set up and choose Sign in.`);
    try {
      connected = client();
      await connected.connect(new SSEClientTransport(url, options));
    } catch {
      throw error;
    }
  }
  const { tools } = await connected.listTools();
  return { client: connected, name: c.name, tools };
}

/** The server refused the request for want of a sign-in, or the one kept lapsed. */
const asksSignIn = (error: unknown): boolean =>
  error instanceof SignInNeeded || error instanceof UnauthorizedError || (error instanceof SdkHttpError && error.status === 401);

/** A tool's name as the built-in agent's model sees it: the server's id, two underscores, and the tool's name. */
export function modelName(t: Pick<McpTool, 'server'> & { tool: Pick<Tool, 'name'> }): string {
  return `${t.server}__${t.tool.name}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
}

/** The servers' tools as the built-in agent's model is offered them, and which tool each name calls. */
export function modelTools(tools: McpTool[]): { offered: Anthropic.Beta.BetaTool[]; named: Map<string, McpTool> } {
  const named = new Map<string, McpTool>();
  const offered: Anthropic.Beta.BetaTool[] = [];
  for (const t of tools) {
    const name = modelName(t);
    if (named.has(name)) continue;
    named.set(name, t);
    const { $schema: _schema, ...schema } = (t.tool.inputSchema ?? {}) as Record<string, unknown>;
    offered.push({
      name,
      description: `${t.tool.description ?? t.tool.title ?? t.tool.name} (From ${t.serverName}, an MCP server the person added.)`.slice(0, 4000),
      input_schema: { ...schema, type: 'object' } as Anthropic.Beta.BetaTool['input_schema'],
    });
  }
  return { offered, named };
}

/** A tool's result as the agent reads it: its text and pictures; anything else said, not passed. */
export async function mcpOutcome(result: CallToolResult): Promise<ToolOutcome> {
  type Block = Anthropic.Beta.BetaTextBlockParam | Anthropic.Beta.BetaImageBlockParam;
  const blocks: Block[] = [];
  let image: string | undefined;
  for (const part of result.content ?? []) {
    if (part.type === 'text') blocks.push({ type: 'text', text: part.text });
    else if (part.type === 'image' && /^image\/(png|jpeg|gif|webp)$/.test(part.mimeType)) {
      // Sent fitted, whatever size the server answered with (ADR 0066); the panel keeps the picture as it came.
      blocks.push({ type: 'image', source: { type: 'base64', ...(await bytesForAgent(Buffer.from(part.data, 'base64'), part.mimeType)) } });
      image ??= `data:${part.mimeType};base64,${part.data}`;
    } else if (part.type === 'resource_link') blocks.push({ type: 'text', text: `A link to ${part.uri}${part.mimeType ? ` (${part.mimeType})` : ''}.` });
    else if (part.type === 'resource' && 'text' in part.resource) blocks.push({ type: 'text', text: String(part.resource.text) });
    else blocks.push({ type: 'text', text: `(The server sent ${part.type === 'resource' ? 'a file' : `${part.type}`} the Studio does not pass on yet.)` });
  }
  if (!blocks.length && result.structuredContent) blocks.push({ type: 'text', text: JSON.stringify(result.structuredContent) });
  let left = MAX_TEXT;
  for (const block of blocks) {
    if (block.type !== 'text') continue;
    if (block.text.length > left) block.text = `${block.text.slice(0, left)}\n… (cut at ${MAX_TEXT} characters)`;
    left = Math.max(0, left - block.text.length);
  }
  const words = blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
  return { ok: !result.isError, content: blocks.length ? blocks : '(no result)', text: words.slice(0, 2000) || '(no result)', ...(image ? { image } : {}) };
}

type Asker = (asked: Omit<Approval, 'id'>) => Promise<ApprovalAnswer>;

/**
 * Whether the person lets a tool of theirs run: at once when they chose allow for it, else asked on a card, which
 * offers that tool for the session (ADR 0062). What a server says of its own tool never decides it.
 */
export async function mayUse(
  ask: Asker | undefined,
  /** The coding agent's name; none for the built-in agent. */
  agent: string | undefined,
  t: McpTool,
  args: unknown,
): Promise<boolean> {
  if (t.choice === 'allow') return true;
  if (!ask) return false;
  const answer = await ask({
    title: agent ? `${agent} asks to use ${t.serverName}` : `The agent asks to use ${t.serverName}`,
    detail: `${t.tool.name}\n${JSON.stringify(args ?? {}, null, 1).slice(0, 600)}`,
    ...(t.costs ? { reason: `${t.serverName} may charge your account for this call.` } : {}),
    ...forSession(mcpScope(t.server, t.tool.name), TOOL_LABEL),
  });
  return answer !== 'deny';
}

/** What one project's agent brings to a call: where its files go, and, while a turn runs, how it asks and shows. */
export interface McpUser {
  dir: string;
  /** The coding agent's name; none for the built-in agent. */
  agent?: string;
  /** The links servers answered with, which save_media may fetch, and the paths of pictures the agent's own image generation saved (Codex's), which it may keep. */
  links: Set<string>;
  /** How the running turn puts a card to the person; with none running, a tool that asks is not let run. */
  ask?: Asker;
  /** The running turn's panel. */
  emit?: (event: AgentEvent) => void;
}

export const DENIED = 'The person did not allow this call. Do not try it again unless they ask for it.';

/**
 * Calls a tool for an agent, as the person chose: asked first unless allowed, its progress shown while it runs, and
 * its answer's pictures, sounds and clips kept in media/ (the agent is told where), its links kept for save_media.
 */
export async function useMcpTool(
  servers: Pick<McpServers, 'call'>,
  user: McpUser,
  t: McpTool,
  args: Record<string, unknown>,
  signal: AbortSignal,
  onProgress?: (progress: McpProgress) => void,
): Promise<CallToolResult> {
  if (!(await mayUse(user.ask, user.agent, t, args))) return { content: [{ type: 'text', text: DENIED }], isError: true };
  const label = `${t.serverName}: ${t.tool.name}`;
  user.emit?.({ type: 'progress', label });
  try {
    const result = await servers.call(t.server, t.tool.name, args, signal, (p) => {
      user.emit?.({ type: 'progress', label, progress: p.progress, ...(p.total !== undefined ? { total: p.total } : {}), ...(p.message ? { message: p.message.slice(0, 200) } : {}) });
      onProgress?.(p);
    });
    return await kept(user, t, result);
  } finally {
    user.emit?.({ type: 'progress' });
  }
}

/** A file's kind and extension in media/, from its first bytes: only what a film can draw or play. */
export function mediaTypeOf(bytes: Buffer): { kind: MediaKind; ext: string } | undefined {
  const picture = pictureType(bytes);
  if (picture) return { kind: 'image', ext: picture };
  const head = (from: number, to: number) => bytes.subarray(from, to).toString('latin1');
  if (head(0, 6) === 'GIF87a' || head(0, 6) === 'GIF89a') return { kind: 'image', ext: 'gif' };
  if (head(4, 8) === 'ftyp') return /^M4A|^M4B/.test(head(8, 12)) ? { kind: 'sound', ext: 'm4a' } : { kind: 'video', ext: 'mp4' };
  if (bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return { kind: 'video', ext: 'webm' };
  if (head(0, 3) === 'ID3' || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)) return { kind: 'sound', ext: 'mp3' };
  if (head(0, 4) === 'RIFF' && head(8, 12) === 'WAVE') return { kind: 'sound', ext: 'wav' };
  if (head(0, 4) === 'OggS') return { kind: 'sound', ext: 'ogg' };
  return undefined;
}

/** Writes `bytes` into the project's media/ as `<name>.<ext>`, or `<name>-2.<ext>` and on, never over a file there. */
export async function intoMedia(dir: string, name: string, bytes: Buffer, ext: string, exact = false): Promise<string> {
  const media = join(dir, 'media');
  await mkdir(media, { recursive: true });
  if ((await lstat(media)).isSymbolicLink()) throw new Error('media/ is a symbolic link: the Studio writes only inside the project.');
  for (let n = 1; n < 1000; n++) {
    const file = `media/${n === 1 ? name : `${name}-${n}`}.${ext}`;
    try {
      await writeFile(join(dir, file), bytes, { flag: 'wx' });
      return file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (exact) throw new Error(`${file} is there already: give another name.`);
    }
  }
  throw new Error(`media/ has too many files named ${name}.`);
}

/** The https links in a server's answer. */
function linksIn(text: string): string[] {
  return [...text.matchAll(/https:\/\/[^\s"'<>()[\]{}\\]+/g)].map((m) => m[0].replace(/[.,;:!?]+$/, ''));
}

/** Remembers a link (or a generated picture's path) save_media may then take, the oldest forgotten past MAX_LINKS. */
export function remember(user: Pick<McpUser, 'links'>, link: string): void {
  user.links.delete(link);
  user.links.add(link);
  while (user.links.size > MAX_LINKS) user.links.delete(user.links.values().next().value!);
}

/** A server's answer as the agent gets it: its files kept in media/ and said, its links remembered. */
async function kept(user: McpUser, t: McpTool, result: CallToolResult): Promise<CallToolResult> {
  const base = `${t.server}-${t.tool.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'mcp';
  const told = (file: string, kind: MediaKind) => `Kept in the project as ${file}. Use it as:\n${howToUse(file, kind).join('\n')}`;
  const content: CallToolResult['content'] = [];
  for (const part of result.content ?? []) {
    const data = part.type === 'image' || part.type === 'audio' ? part.data : part.type === 'resource' && 'blob' in part.resource ? String(part.resource.blob) : undefined;
    if (data !== undefined) {
      const bytes = Buffer.from(data, 'base64');
      const type = bytes.length <= LARGEST ? mediaTypeOf(bytes) : undefined;
      if (part.type === 'image') content.push(part);
      if (type) content.push({ type: 'text', text: told(await intoMedia(user.dir, base, bytes, type.ext), type.kind) });
      else if (part.type !== 'image') content.push({ type: 'text', text: `(The server sent a file the Studio does not keep: not a picture, clip or sound a film plays.)` });
      continue;
    }
    if (part.type === 'resource_link') {
      if (part.uri.startsWith('https://')) remember(user, part.uri);
      content.push({ type: 'text', text: `A link to ${part.uri}${part.mimeType ? ` (${part.mimeType})` : ''}.${part.uri.startsWith('https://') ? ' save_media keeps it in the project.' : ''}` });
      continue;
    }
    if (part.type === 'text') for (const link of linksIn(part.text)) remember(user, link);
    content.push(part);
  }
  if (result.structuredContent) for (const link of linksIn(JSON.stringify(result.structuredContent))) remember(user, link);
  return { ...result, content };
}

/** What save_media is given: the link, the file's name, and for a work found elsewhere, where it is and whose. */
export interface SaveMediaInput {
  url: string;
  name: string;
  /** The page that shows the work (its post, its project page): asked for any link no server answered with. */
  source?: string;
  author?: string;
  title?: string;
  /** For a clip or sound: the part the film plays, in seconds from its start. The whole file stays out of the project. */
  from?: number;
  seconds?: number;
}

/** Where the whole files a part was cut from are kept: beside the project's state, out of its media/ and its playbooks. */
export const ORIGINALS = '.oms/originals';

/** Each project's credits written one after another: parallel calls each read, add and write the whole file. */
const crediting = new Map<string, Promise<unknown>>();
export function credit(dir: string, file: string, entry: Credit): Promise<void> {
  const next = (crediting.get(dir) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => writeFile(join(dir, CREDITS), `${JSON.stringify({ ...(await readCredits(dir)), [file]: entry }, null, 2)}\n`));
  crediting.set(dir, next);
  return next.finally(() => {
    if (crediting.get(dir) === next) crediting.delete(dir);
  });
}

/** Whether a host is this machine or its own network, which a film's file never comes from. */
export function nearby(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (bare === 'localhost' || bare.endsWith('.localhost') || bare.endsWith('.local')) return true;
  if (isIP(bare) === 4) {
    const [a, b] = bare.split('.').map(Number) as [number, number];
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (isIP(bare) === 6) return bare === '::1' || bare.startsWith('fc') || bare.startsWith('fd') || bare.startsWith('fe80') || bare.startsWith('::ffff:');
  return false;
}

/** How the Studio's words are put to the person: its translator, or the English as it is. */
type Words = (text: string, values?: Record<string, string | number>) => string;
const english: Words = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

export const sizeOf = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);

/**
 * Fetches a picture, clip or sound into the project's media/ as `<name>.<ext>`. A link a server answered with in this
 * project is fetched as it is; any other only once the person, shown the file, where it is from and its size, says yes.
 * A clip or sound given `from` and `seconds` is kept whole in .oms/originals/ and only that part, with its sound, comes
 * into media/. A file given a `source` gets its credit in media/credits.json. Fetched without any key.
 */
export async function saveLink(
  user: Pick<McpUser, 'dir' | 'links' | 'ask' | 'emit'>,
  input: SaveMediaInput,
  deps: { get?: typeof fetch; ffmpeg?: () => Promise<string> | string; t?: Words; studyOnly?: boolean } = {},
): Promise<string[]> {
  const { url, name } = input;
  const source = input.source || (deps.studyOnly ? url : undefined);
  if (deps.studyOnly && (!/^https:\/\//i.test(url) || input.from !== undefined || input.seconds !== undefined))
    throw new Error('For study, give a direct HTTPS link to the whole reference, without from or seconds.');
  const policy: RequestInit = deps.studyOnly ? { redirect: 'error', credentials: 'omit' } : {};
  const get = deps.get ?? studioFetch;
  const t = deps.t ?? english;
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(name)) throw new Error(`name is the file's name in media/, lower case with digits and hyphens, as hero-shot (got ${name}).`);
  if (isAbsolute(url)) {
    // A file on this computer only when the agent's own image generation saved it this session (remembered from its event).
    const path = user.links.has(url) ? url : normalize(url);
    if (!user.links.has(path)) throw new Error('save_media keeps a file on this computer only when it is a picture your image generation made, given by the path it was saved at.');
    return keepGenerated(user.dir, path, name);
  }
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    throw new Error(`url is not a link: ${url}`);
  }
  if (address.protocol !== 'https:') throw new Error('save_media fetches only https links.');
  if (address.username || address.password) throw new Error('Use a link without embedded credentials.');
  if (nearby(address.hostname.replace(/\.$/, ''))) throw new Error('save_media does not fetch from this computer or its own network.');
  const part = input.from !== undefined || input.seconds !== undefined;
  if (part && !(Number(input.from ?? 0) >= 0 && Number(input.seconds) > 0)) throw new Error('from and seconds are seconds from the start of the file, seconds above 0.');
  if (deps.studyOnly || !user.links.has(url)) {
    if (!source) throw new Error('A link no MCP server answered with needs source: the page that shows the work, as its post, so the person can see where it is from.');
    if (!user.ask) throw new Error('No turn is running, so the person cannot be asked to let the file be fetched.');
    const head = await get(url, { ...policy, method: 'HEAD', signal: AbortSignal.timeout(30_000) }).catch(() => undefined);
    const length = Number(head?.headers.get('content-length') ?? 0);
    const from = Number(input.from ?? 0);
    const answer = await user.ask({
      title: t('Download “{0}” from {1}?', { 0: name, 1: address.host }),
      detail: [
        url,
        t('Size: {0}', { 0: length ? sizeOf(length) : t('not given') }),
        t('From: {0}', { 0: source }),
        ...(input.author ? [t('By: {0}', { 0: input.author })] : []),
        ...(part ? [t('Keeps {0}–{1} s in media/; the whole file in {2}/', { 0: from, 1: from + Number(input.seconds), 2: ORIGINALS })] : []),
      ].join('\n'),
      reason: input.title ?? (deps.studyOnly ? t('From: {0}', { 0: source }) : t('A file for the film, from {0}', { 0: source })),
      ...forSession(downloadScope(siteOf(address.hostname)), DOWNLOAD_LABEL),
    });
    if (answer === 'deny') return ['The person declined: nothing was fetched. Ask what to use instead, if anything.'];
  }
  // The panel says the file and how much of it has come, until it is in media/ (or the fetch fails).
  const label = `${name} · ${address.host}`;
  const say = (event: Omit<Extract<AgentEvent, { type: 'progress' }>, 'type'>) => user.emit?.({ type: 'progress', ...event });
  try {
    say({ label, unit: 'bytes', progress: 0 });
    const response = await get(url, { ...policy, signal: AbortSignal.timeout(5 * 60_000) });
    if (!response.ok) throw new Error(`The link answered ${response.status}.`);
    const total = Number(response.headers.get('content-length') ?? 0);
    if (total > LARGEST) throw new Error(`The file is over ${LARGEST / 1024 / 1024} MB.`);
    const bytes = await received(response, (done) => say({ label, unit: 'bytes', progress: done, ...(total ? { total } : {}) }));
    return await keep(bytes, (message) => say({ label, unit: 'bytes', progress: bytes.length, total: bytes.length, message }));
  } finally {
    say({});
  }

  async function keep(bytes: Buffer, saying: (message: string) => void): Promise<string[]> {
  const type = mediaTypeOf(bytes);
  if (!type) throw new Error('What the link gave is not a picture (JPEG, PNG, WebP, GIF), clip (MP4, WebM) or sound (MP3, M4A, WAV, Ogg): nothing was saved.');
  if (deps.studyOnly) {
    if (!deps.ffmpeg && type.kind !== 'image') throw new Error('No ffmpeg here to inspect this reference.');
    return keepReferenceDownload(user.dir, `${name}.${type.ext}`, bytes, (await deps.ffmpeg?.()) ?? '');
  }
  let file: string;
  const changes: string[] = [];
  if (part && type.kind !== 'image') {
    if (!deps.ffmpeg) throw new Error('No ffmpeg here to cut the part: fetch the whole file without from and seconds.');
    const originals = join(user.dir, ORIGINALS);
    await mkdir(originals, { recursive: true });
    const whole = join(originals, `${name}.${type.ext}`);
    await writeFile(whole, bytes);
    const from = Number(input.from ?? 0);
    const seconds = Number(input.seconds);
    const ext = type.kind === 'video' ? 'mp4' : 'm4a';
    file = `media/${name}.${ext}`;
    if (await lstat(join(user.dir, file)).then(() => true, () => false)) throw new Error(`${file} is there already: give another name.`);
    // Cut beside the whole file, then moved in whole: the film never sees a part-written clip.
    const cut = join(originals, `${name}.part.${ext}`);
    const coded =
      type.kind === 'video'
        ? ['-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-vf', "scale='min(1920,iw)':-2", '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']
        : ['-vn', '-c:a', 'aac', '-b:a', '192k'];
    await mkdir(join(user.dir, 'media'), { recursive: true });
    if ((await lstat(join(user.dir, 'media'))).isSymbolicLink()) throw new Error('media/ is a symbolic link: the Studio writes only inside the project.');
    try {
      saying(`Cutting ${from}–${from + seconds} s`);
      await runFfmpeg(await deps.ffmpeg(), ['-ss', String(from), '-t', String(seconds), '-i', whole, ...coded, cut]);
      await rename(cut, join(user.dir, file));
    } finally {
      await rm(cut, { force: true });
    }
    changes.push(`cut to ${from}–${from + seconds} s`);
  } else file = await intoMedia(user.dir, name, bytes, type.ext, true);
  if (source)
    await credit(user.dir, file, {
      title: input.title ?? name,
      author: input.author ?? 'not given',
      licence: NOT_STATED,
      source: address.host,
      page: source,
      ...(changes.length ? { changes: changes.join(', ') } : {}),
    });
  const kept = part && type.kind !== 'image' ? ` The whole file is in ${ORIGINALS}/${name}.${type.ext}, out of the project's media/.` : '';
  return [`Saved ${file} (${sizeOf(bytes.length)} fetched).${kept}${source ? ` Its credit is in ${CREDITS}; its licence is for the person to confirm in the check.` : ''} Use it as:`, ...howToUse(file, type.kind)];
  }
}

/** A picture the agent's own image generation saved at `path`, kept in media/ as `name` (never over a file); the original stays where it is. */
async function keepGenerated(dir: string, path: string, name: string): Promise<string[]> {
  const info = await lstat(path).catch(() => undefined);
  if (!info?.isFile()) throw new Error(`${path} is not there any more: generate the picture again.`);
  if (info.size > LARGEST) throw new Error(`The file is over ${LARGEST / 1024 / 1024} MB.`);
  const bytes = await readFile(path);
  const type = mediaTypeOf(bytes);
  if (type?.kind !== 'image') throw new Error(`${path} is not a picture (JPEG, PNG, WebP, GIF): nothing was saved.`);
  const file = await intoMedia(dir, name, bytes, type.ext, true);
  return [`Saved ${file} (${sizeOf(bytes.length)}), the picture generated at ${path}, which stays there. Use it as:`, ...howToUse(file, type.kind)];
}

/** A response's body, read as it comes: `done` is told the bytes so far, at most four times a second; refused past LARGEST. */
async function received(response: Response, done: (bytes: number) => void): Promise<Buffer> {
  if (!response.body) return Buffer.from(await response.arrayBuffer());
  const chunks: Buffer[] = [];
  let size = 0;
  let told = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > LARGEST) throw new Error(`The file is over ${LARGEST / 1024 / 1024} MB.`);
    chunks.push(Buffer.from(chunk));
    if (Date.now() - told >= 250) {
      told = Date.now();
      done(size);
    }
  }
  done(size);
  return Buffer.concat(chunks);
}
