import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { studioFetch } from '../network';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Approval, ApprovalAnswer } from '../../shared/api';
import { keeping } from '../approvals';

vi.mock('../network', () => ({ studioFetch: vi.fn(fetch) }));
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' }, safeStorage: {}, nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) } }));

const { DENIED, McpServers, defaultChoice, mayUse, mcpOutcome, mediaTypeOf, modelName, modelTools, saveLink, useMcpTool } = await import('../mcp');
type McpUser = import('../mcp').McpUser;

const tool = (server: string, name: string, extra: Record<string, unknown> = {}) => ({
  server,
  serverName: server.toUpperCase(),
  tool: { name, description: `does ${name}`, inputSchema: { type: 'object' as const, properties: { q: { type: 'string' } } }, ...extra },
  choice: 'ask' as const,
});

describe('the person’s MCP tools for the built-in agent', () => {
  it('names each by its server and keeps the name to what both model protocols take', () => {
    expect(modelName(tool('exa', 'web_search'))).toBe('exa__web_search');
    expect(modelName(tool('my-tools', 'files.read/all'))).toBe('my-tools__files_read_all');
    expect(modelName(tool('a', 'x'.repeat(80)))).toHaveLength(64);
  });

  it('offers each once, says where it is from, and drops what a schema says of itself', () => {
    const { offered, named } = modelTools([
      tool('exa', 'search', { inputSchema: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: {} } }),
      tool('exa', 'search'),
    ]);
    expect(offered).toHaveLength(1);
    expect(offered[0]).toEqual({
      name: 'exa__search',
      description: 'does search (From EXA, an MCP server the person added.)',
      input_schema: { type: 'object', properties: {} },
    });
    expect(named.get('exa__search')?.tool.name).toBe('search');
  });
});

describe('a tool’s result', () => {
  it('passes text and pictures, and says what it does not pass', async () => {
    const outcome = await mcpOutcome({
      content: [
        { type: 'text', text: 'found 2' },
        { type: 'image', data: 'AAAA', mimeType: 'image/png' },
        { type: 'audio', data: 'BBBB', mimeType: 'audio/mpeg' },
        { type: 'resource_link', uri: 'https://cdn.example/clip.mp4', name: 'clip', mimeType: 'video/mp4' },
      ],
    } as never);
    expect(outcome.ok).toBe(true);
    expect(outcome.image).toBe('data:image/png;base64,AAAA');
    expect(outcome.content).toEqual([
      { type: 'text', text: 'found 2' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
      { type: 'text', text: '(The server sent audio the Studio does not pass on yet.)' },
      { type: 'text', text: 'A link to https://cdn.example/clip.mp4 (video/mp4).' },
    ]);
  });

  it('is a failure when the tool says so, and is cut where it is too long', async () => {
    expect((await mcpOutcome({ content: [{ type: 'text', text: 'no key' }], isError: true } as never)).ok).toBe(false);
    const long = await mcpOutcome({ content: [{ type: 'text', text: 'x'.repeat(150_000) }] } as never);
    expect((long.content as { text: string }[])[0]!.text).toMatch(/cut at 100000 characters\)$/);
    expect((await mcpOutcome({ content: [], structuredContent: { n: 1 } } as never)).content).toEqual([{ type: 'text', text: '{"n":1}' }]);
  });
});

describe('asking the person', () => {
  it('asks every call, on a card that offers that one tool for the session, which the asker keeps', async () => {
    const asked: Omit<Approval, 'id'>[] = [];
    let reply: ApprovalAnswer = 'once';
    const ask = keeping(new Set(), async (a: Omit<Approval, 'id'>) => (asked.push(a), reply));
    const search = tool('exa', 'search');
    expect(await mayUse(ask, 'Codex', search, { q: 'cats' })).toBe(true);
    expect(asked[0]).toEqual({
      title: 'Codex asks to use EXA',
      detail: 'search\n{\n "q": "cats"\n}',
      scope: 'mcp:exa/search',
      labels: { session: 'Allow this tool for this session' },
    });
    reply = 'deny';
    expect(await mayUse(ask, undefined, search, {})).toBe(false);
    expect(asked[1]!.title).toBe('The agent asks to use EXA');
    reply = 'session';
    expect(await mayUse(ask, 'Codex', search, {})).toBe(true);
    expect(await mayUse(ask, 'Codex', search, {})).toBe(true);
    expect(await mayUse(ask, 'Codex', tool('exa', 'fetch'), {})).toBe(true);
    expect(asked).toHaveLength(4);
  });

  it('lets nothing run with no turn to ask through', async () => {
    expect(await mayUse(undefined, 'Codex', tool('exa', 'search'), {})).toBe(false);
  });

  it('says on the card that a tool which spends the person’s credit may charge them', async () => {
    const asked: Omit<Approval, 'id'>[] = [];
    const ask = async (a: Omit<Approval, 'id'>) => (asked.push(a), 'once' as const);
    await mayUse(ask, 'Codex', { ...tool('fal', 'run_model'), serverName: 'fal', costs: true }, {});
    await mayUse(ask, 'Codex', tool('exa', 'search'), {});
    expect(asked.map((a) => a.reason)).toEqual(['fal may charge your account for this call.', undefined]);
  });
});

describe('a tool’s choice', () => {
  it('runs a tool its server says only reads, and asks before any other, unless the person chose', async () => {
    expect(defaultChoice({ name: 'a', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } })).toBe('allow');
    expect(defaultChoice({ name: 'a', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } })).toBe('ask');
    expect(defaultChoice({ name: 'a', inputSchema: { type: 'object' } })).toBe('ask');
    const ask = vi.fn(async () => 'deny' as const);
    expect(await mayUse(ask, 'Codex', { ...tool('exa', 'search'), choice: 'allow' }, {})).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('a call, as every agent makes it', () => {
  let dir: string;
  beforeEach(async () => (dir = await mkdtemp(join(tmpdir(), 'oms-mcp-'))));
  afterEach(() => rm(dir, { recursive: true, force: true }));
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(16)]);
  const user = (over: Partial<McpUser> = {}): McpUser => ({ dir, links: new Set(), ask: async () => 'once', ...over });

  it('is not made when the person denies it, and shows its progress while it runs', async () => {
    const call = vi.fn(async (_s: string, _t: string, _a: object, _signal: AbortSignal, progress?: (p: { progress: number; total?: number; message?: string }) => void) => {
      progress?.({ progress: 1, total: 4, message: 'queued' });
      return { content: [{ type: 'text' as const, text: 'done' }] };
    });
    const denied = await useMcpTool({ call }, user({ ask: async () => 'deny' }), tool('fal', 'video'), {}, new AbortController().signal);
    expect(denied).toEqual({ content: [{ type: 'text', text: DENIED }], isError: true });
    expect(call).not.toHaveBeenCalled();
    const events: unknown[] = [];
    await useMcpTool({ call }, user({ emit: (e) => events.push(e) }), tool('fal', 'video'), {}, new AbortController().signal);
    expect(events).toEqual([
      { type: 'progress', label: 'FAL: video' },
      { type: 'progress', label: 'FAL: video', progress: 1, total: 4, message: 'queued' },
      { type: 'progress' },
    ]);
  });

  it('keeps the pictures, sounds and clips it answers with in media/, and the links for save_media', async () => {
    const links = new Set<string>();
    const call = async () => ({
      content: [
        { type: 'image' as const, data: png, mimeType: 'image/png' },
        { type: 'resource' as const, resource: { uri: 'x:clip', blob: mp4.toString('base64'), mimeType: 'video/mp4' } },
        { type: 'resource' as const, resource: { uri: 'x:doc', blob: Buffer.from('%PDF-1.7').toString('base64') } },
        { type: 'text' as const, text: '{"video":{"url":"https://cdn.fal.media/out.mp4"}}' },
      ],
    });
    const result = await useMcpTool({ call }, user({ links }), tool('fal', 'make video'), {}, new AbortController().signal);
    const texts = result.content.flatMap((c) => (c.type === 'text' ? [c.text] : []));
    expect(result.content[0]).toMatchObject({ type: 'image' });
    expect(texts[0]).toContain('media/fal-make-video.png');
    expect(texts[1]).toContain('media/fal-make-video.mp4');
    expect(texts[1]).toContain('<Video');
    expect(texts[2]).toContain('does not keep');
    expect((await readFile(join(dir, 'media/fal-make-video.mp4'))).equals(mp4)).toBe(true);
    expect([...links]).toEqual(['https://cdn.fal.media/out.mp4']);
    // A second answer is kept beside the first, never over it.
    const again = await useMcpTool({ call }, user({ links }), tool('fal', 'make video'), {}, new AbortController().signal);
    expect(JSON.stringify(again.content)).toContain('media/fal-make-video-2.png');
  });

  it('fetches a link a server answered with as it is, without a key, and only a file a film plays', async () => {
    const links = new Set(['https://cdn.fal.media/out.mp4', 'https://cdn.fal.media/page.html']);
    const get = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => new Response(String(url).endsWith('.mp4') ? mp4 : '<html>'));
    await expect(saveLink({ dir, links }, { url: 'https://cdn.fal.media/out.mp4', name: '../clip' }, { get })).rejects.toThrow('name is');
    await expect(saveLink({ dir, links }, { url: 'http://cdn.fal.media/out.mp4', name: 'clip' }, { get })).rejects.toThrow('only https');
    expect((await saveLink({ dir, links }, { url: 'https://cdn.fal.media/out.mp4', name: 'clip' }, { get }))[0]).toContain('media/clip.mp4');
    await expect(saveLink({ dir, links }, { url: 'https://cdn.fal.media/out.mp4', name: 'clip' }, { get })).rejects.toThrow('there already');
    await expect(saveLink({ dir, links }, { url: 'https://cdn.fal.media/page.html', name: 'page' }, { get })).rejects.toThrow('nothing was saved');
    expect(get.mock.calls.every(([, init]) => !(init as RequestInit | undefined)?.headers)).toBe(true);
    await expect(readFile(join(dir, 'media', 'credits.json'))).rejects.toThrow();
  });

  it("keeps a picture the agent's own image generation saved, by its path, and no other file on this computer", async () => {
    const codex = await mkdtemp(join(tmpdir(), 'oms-generated-'));
    const picture = join(codex, 'exec-1.png');
    const notes = join(codex, 'notes.txt');
    const gone = join(codex, 'exec-2.png');
    await writeFile(picture, Buffer.from(png, 'base64'));
    await writeFile(notes, 'not a picture');
    const links = new Set([picture, notes, gone]);
    const get = vi.fn(async () => new Response(''));
    await expect(saveLink({ dir, links }, { url: join(codex, 'other.png'), name: 'kite' }, { get })).rejects.toThrow('only when it is a picture your image generation made');
    const saved = await saveLink({ dir, links }, { url: picture, name: 'kite' }, { get });
    expect(saved[0]).toContain('media/kite.png');
    expect((await readFile(join(dir, 'media', 'kite.png'))).equals(Buffer.from(png, 'base64'))).toBe(true);
    // The original stays where the agent saved it, and a second keep never writes over the first.
    expect((await readFile(picture)).length).toBeGreaterThan(0);
    await expect(saveLink({ dir, links }, { url: picture, name: 'kite' }, { get })).rejects.toThrow('there already');
    await expect(saveLink({ dir, links }, { url: notes, name: 'notes' }, { get })).rejects.toThrow('not a picture');
    await expect(saveLink({ dir, links }, { url: gone, name: 'gone' }, { get })).rejects.toThrow('not there any more');
    expect(get).not.toHaveBeenCalled();
    await expect(readFile(join(dir, 'media', 'credits.json'))).rejects.toThrow();
    await rm(codex, { recursive: true, force: true });
  });

  it("fetches a work's file found elsewhere only once the person, shown its source and size, says yes, and credits it", async () => {
    const links = new Set<string>();
    const url = 'https://video.example/amplify/work.mp4';
    const get = vi.fn(async (_url: string | URL | Request, init?: RequestInit) =>
      init?.method === 'HEAD' ? new Response(null, { headers: { 'content-length': String(3 * 1024 * 1024) } }) : new Response(mp4),
    );
    await expect(saveLink({ dir, links }, { url, name: 'work' }, { get })).rejects.toThrow('needs source');
    await expect(saveLink({ dir, links, ask: async () => 'once' }, { url: 'https://192.168.1.1/a.mp4', name: 'a', source: 'https://x.com/a' }, { get })).rejects.toThrow('own network');
    await expect(saveLink({ dir, links, ask: async () => 'once' }, { url: 'https://localhost/a.mp4', name: 'a', source: 'https://x.com/a' }, { get })).rejects.toThrow('own network');
    await expect(saveLink({ dir, links }, { url, name: 'work', source: 'https://x.com/a/status/1' }, { get })).rejects.toThrow('No turn is running');
    const deny = vi.fn(async (_asked: Omit<Approval, 'id'>) => 'deny' as const);
    expect((await saveLink({ dir, links, ask: deny }, { url, name: 'work', source: 'https://x.com/a/status/1', author: '@a' }, { get }))[0]).toContain('declined');
    expect(deny.mock.calls[0]![0]).toMatchObject({
      title: 'Download “work” from video.example?',
      scope: 'download:video.example',
      labels: { session: 'Allow downloads from this site for this session' },
    });
    expect(deny.mock.calls[0]![0].detail).toContain('Size: 3.0 MB');
    expect(deny.mock.calls[0]![0].detail).toContain('From: https://x.com/a/status/1');
    expect(get.mock.calls.filter(([, init]) => init?.method !== 'HEAD')).toHaveLength(0);
    const yes = vi.fn(async (_asked: Omit<Approval, 'id'>) => 'once' as const);
    const said = await saveLink({ dir, links, ask: yes }, { url, name: 'work', source: 'https://x.com/a/status/1', author: '@a', title: 'A work' }, { get });
    expect(said[0]).toContain('media/work.mp4');
    expect(JSON.parse(await readFile(join(dir, 'media', 'credits.json'), 'utf8'))).toEqual({
      'media/work.mp4': { title: 'A work', author: '@a', licence: 'not stated', source: 'video.example', page: 'https://x.com/a/status/1' },
    });
  });

  it("keeps only the part a film plays of a long clip, with its sound, and the whole file out of media/", async () => {
    const ffmpeg = (await import('ffmpeg-static')).default!;
    const whole = join(dir, 'whole.mp4');
    await new Promise<void>((done, fail) =>
      execFile(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=320x180:d=4:r=24', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-shortest', '-c:v', 'libx264', '-c:a', 'aac', whole], (error) => (error ? fail(error) : done())),
    );
    const bytes = await readFile(whole);
    const get = vi.fn(async () => new Response(bytes));
    const links = new Set(['https://cdn.fal.media/long.mp4']);
    const said = await saveLink({ dir, links }, { url: 'https://cdn.fal.media/long.mp4', name: 'long', from: 1, seconds: 2 }, { get, ffmpeg: () => ffmpeg });
    expect(said[0]).toContain('media/long.mp4');
    expect(said[0]).toContain('.oms/originals/long.mp4');
    expect((await readFile(join(dir, '.oms', 'originals', 'long.mp4'))).equals(bytes)).toBe(true);
    const probe = await new Promise<string>((done) => execFile(ffmpeg, ['-hide_banner', '-i', join(dir, 'media', 'long.mp4')], (_e, _o, err) => done(String(err))));
    expect(probe).toMatch(/Duration: 00:00:0(1\.9|2\.0)/);
    expect(probe).toContain('Audio: aac');
    await expect(saveLink({ dir, links }, { url: 'https://cdn.fal.media/long.mp4', name: 'bad', from: 1 }, { get })).rejects.toThrow('seconds above 0');
  });

  it('knows a file by its first bytes', () => {
    expect(mediaTypeOf(Buffer.from(png, 'base64'))).toEqual({ kind: 'image', ext: 'png' });
    expect(mediaTypeOf(mp4)).toEqual({ kind: 'video', ext: 'mp4' });
    expect(mediaTypeOf(Buffer.from('ID3\u0004'))).toEqual({ kind: 'sound', ext: 'mp3' });
    expect(mediaTypeOf(Buffer.from('<svg/>'))).toBeUndefined();
  });
});

describe('a remote server that asks for a sign-in (ADR 0034)', () => {
  it('says to sign in when it refuses a request with no sign-in, and not when it refuses a key', async () => {
    const server = createServer((request, response) => {
      request.resume();
      response.writeHead(401, { 'www-authenticate': 'Bearer resource_metadata="https://example.com/.well-known/oauth-protected-resource"' }).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
      const reach = (headers: Record<string, string>) =>
        new McpServers(async () => [{ id: 'notes', name: 'Notes', transport: 'http' as const, url, headers, tools: {}, defaults: {}, costs: false, secrets: [] }], '0.0.0').test('notes');
      await expect(reach({})).rejects.toThrow('Notes asks you to sign in: open Set up and choose Sign in.');
      await expect(reach({ Authorization: 'Bearer wrong' })).rejects.not.toThrow('sign in');
      expect(vi.mocked(studioFetch).mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['POST', 'POST', 'GET']);
    } finally {
      server.close();
    }
  });
});

describe('credits written together', () => {
  let dir: string;
  beforeEach(async () => (dir = await mkdtemp(join(tmpdir(), 'oms-credit-'))));
  afterEach(() => rm(dir, { recursive: true, force: true }));
  it('keeps every credit when several files come in at once', async () => {
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(16)]);
    const get = vi.fn(async () => new Response(mp4));
    const ask = async () => 'once' as const;
    await Promise.all(['a', 'b', 'c', 'd'].map((name) => saveLink({ dir, links: new Set(), ask }, { url: `https://v.example/${name}.mp4`, name, source: `https://x.com/${name}` }, { get })));
    expect(Object.keys(JSON.parse(await readFile(join(dir, 'media', 'credits.json'), 'utf8'))).sort()).toEqual(['media/a.mp4', 'media/b.mp4', 'media/c.mp4', 'media/d.mp4']);
  });
});

describe('a download the panel follows', () => {
  let dir: string;
  beforeEach(async () => (dir = await mkdtemp(join(tmpdir(), 'oms-progress-'))));
  afterEach(() => rm(dir, { recursive: true, force: true }));
  it('says the file and the bytes come so far, and clears the line when done', async () => {
    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(4000)]);
    const get = vi.fn(async () => new Response(mp4, { headers: { 'content-length': String(mp4.length) } }));
    const events: unknown[] = [];
    await saveLink({ dir, links: new Set(), ask: async () => 'once', emit: (event) => events.push(event) }, { url: 'https://v.example/a.mp4', name: 'clip', source: 'https://x.com/a' }, { get });
    expect(events[0]).toEqual({ type: 'progress', label: 'clip · v.example', unit: 'bytes', progress: 0 });
    expect(events).toContainEqual({ type: 'progress', label: 'clip · v.example', unit: 'bytes', progress: mp4.length, total: mp4.length });
    expect(events.at(-1)).toEqual({ type: 'progress' });
  });
});
