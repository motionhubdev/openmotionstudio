import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createHash } from 'node:crypto';
import { type IncomingMessage, type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { studioFetch } from '../network';
import { type McpSignIn, type SignInStore, signIn, signInPage, signedIn } from '../mcp-oauth';

vi.mock('../network', () => ({ studioFetch: vi.fn(fetch) }));

/**
 * A stand-in for a vendor's MCP server and its authorization server, as the MCP specification has them: protected
 * resource metadata, dynamic registration, PKCE, and refresh. It answers /mcp only with the token it issued last.
 */
interface Vendor {
  base: string;
  server: Server;
  registered: Record<string, unknown>[];
  /** The access token /mcp takes now; changing it makes the next call refresh. */
  valid: string;
  refreshes: number;
  /** What /authorize was asked for, last. */
  asked?: URLSearchParams;
  /** Where its metadata says the authorization page is, when not its own. */
  authorizeAt?: string;
}

const body = (request: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let text = '';
    request.on('data', (chunk) => (text += chunk));
    request.on('end', () => resolve(text));
  });

async function vendor(): Promise<Vendor> {
  const v: Vendor = { base: '', server: createServer(), registered: [], valid: '', refreshes: 0 };
  const codes = new Map<string, string>();
  v.server.on('request', async (request, response) => {
    const url = new URL(request.url ?? '/', v.base);
    const json = (status: number, value: unknown, headers: Record<string, string> = {}) =>
      response.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(value));
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') return json(200, { resource: `${v.base}/mcp`, authorization_servers: [v.base] });
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return json(200, {
        issuer: v.base,
        authorization_endpoint: v.authorizeAt ?? `${v.base}/authorize`,
        token_endpoint: `${v.base}/token`,
        registration_endpoint: `${v.base}/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
      });
    }
    if (url.pathname === '/register') {
      const client = JSON.parse(await body(request)) as Record<string, unknown>;
      v.registered.push(client);
      return json(201, { ...client, client_id: `client-${v.registered.length}` });
    }
    if (url.pathname === '/authorize') {
      // The person signs in here; the browser is sent back with a code tied to the PKCE challenge.
      v.asked = url.searchParams;
      const code = `code-${codes.size + 1}`;
      codes.set(code, url.searchParams.get('code_challenge')!);
      const back = new URL(url.searchParams.get('redirect_uri')!);
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state')!);
      return response.writeHead(302, { location: back.href }).end();
    }
    if (url.pathname === '/token') {
      const form = new URLSearchParams(await body(request));
      if (form.get('grant_type') === 'authorization_code') {
        const challenge = codes.get(form.get('code')!);
        const verified = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
        if (!challenge || challenge !== verified) return json(400, { error: 'invalid_grant' });
        v.valid = 'access-1';
        return json(200, { access_token: v.valid, refresh_token: 'refresh-1', token_type: 'Bearer', expires_in: 3600 });
      }
      if (form.get('grant_type') === 'refresh_token') {
        v.refreshes++;
        if (form.get('refresh_token') !== `refresh-${v.refreshes}`) return json(400, { error: 'invalid_grant' });
        v.valid = `access-refreshed-${v.refreshes}`;
        return json(200, { access_token: v.valid, refresh_token: `refresh-${v.refreshes + 1}`, token_type: 'Bearer', expires_in: 3600 });
      }
      return json(400, { error: 'invalid_grant' });
    }
    if (url.pathname === '/mcp') {
      if (request.method !== 'POST') return response.writeHead(405).end();
      if (request.headers.authorization !== `Bearer ${v.valid}` || !v.valid) {
        await body(request);
        return json(401, { error: 'invalid_token' }, { 'www-authenticate': `Bearer resource_metadata="${v.base}/.well-known/oauth-protected-resource/mcp"` });
      }
      const message = JSON.parse(await body(request)) as { id?: number; method: string; params?: { protocolVersion?: string } };
      if (message.id === undefined) return response.writeHead(202).end();
      if (message.method === 'initialize') {
        return json(200, { jsonrpc: '2.0', id: message.id, result: { protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'stand-in', version: '1.0.0' } } });
      }
      if (message.method === 'tools/list') return json(200, { jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'find', inputSchema: { type: 'object' } }] } });
      return json(200, { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'no' } });
    }
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => v.server.listen(0, '127.0.0.1', resolve));
  v.base = `http://127.0.0.1:${(v.server.address() as AddressInfo).port}`;
  return v;
}

/** A sign-in kept in memory, as providers.ts keeps it sealed. */
const memory = (): SignInStore & { kept?: McpSignIn } => {
  const store: SignInStore & { kept?: McpSignIn } = {
    read: async () => store.kept && structuredClone(store.kept),
    write: async (signIn) => void (store.kept = signIn && structuredClone(signIn)),
  };
  return store;
};

/** The person's browser: follows the authorization page back to the Studio's loopback address, and reads what it says. */
const browser = (seen: string[]) => async (page: URL) => {
  const back = (await fetch(page, { redirect: 'manual' })).headers.get('location')!;
  void fetch(back).then(async (r) => seen.push(`${r.status} ${await r.text()}`));
};

const tr = (text: string, values?: Record<string, unknown>) => text.replace('{0}', String(values?.[0] ?? ''));
const page = (error?: string) => signInPage('Stand-in', tr, error);

let v: Vendor;
beforeEach(async () => (v = await vendor()));
afterEach(() => new Promise<void>((resolve) => v.server.close(() => resolve())));

describe('signing in to a remote MCP server in the browser (ADR 0034)', () => {
  it('registers, signs in with PKCE on a loopback address, keeps the tokens for that address, and connects with them', async () => {
    const store = memory();
    const seen: string[] = [];
    await signIn(`${v.base}/mcp`, store, browser(seen), page);
    expect(v.registered).toHaveLength(1);
    expect(vi.mocked(studioFetch).mock.calls.map(([url]) => url instanceof Request ? url.url : String(url))).toEqual(expect.arrayContaining([`${v.base}/register`, `${v.base}/token`]));
    expect(v.registered[0]).toMatchObject({ client_name: 'OpenMotionStudio', token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] });
    expect(String((v.registered[0]!.redirect_uris as string[])[0])).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(v.asked?.get('code_challenge_method')).toBe('S256');
    expect(v.asked?.get('resource')).toBe(`${v.base}/mcp`);
    expect(store.kept).toMatchObject({ url: `${v.base}/mcp`, client: { client_id: 'client-1' }, tokens: { access_token: 'access-1', refresh_token: 'refresh-1' } });
    await expect.poll(() => seen).toEqual([expect.stringMatching(/^200 .*Signed in to Stand-in/)]);

    // A connection sends the token, and refreshes it when the server stops taking it, keeping the new one.
    const connect = async () => {
      const options = await signedIn(`${v.base}/mcp`, store);
      const client = new Client({ name: 'test', version: '0.0.0' });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${v.base}/mcp`), options));
      const { tools } = await client.listTools();
      await client.close();
      return tools.map((t) => t.name);
    };
    expect(await connect()).toEqual(['find']);
    v.valid = 'access-rotated';
    expect(await connect()).toEqual(['find']);
    expect(v.refreshes).toBe(1);
    expect(store.kept?.tokens?.access_token).toBe('access-refreshed-1');
    // Not kept for another address.
    expect(await signedIn('https://evil.example/mcp', store)).toBeUndefined();

    // Signing in again on the same loopback address uses the client registered before.
    await signIn(`${v.base}/mcp`, store, browser(seen), page);
    expect(v.registered).toHaveLength(1);
  });

  it('replays four refused calls across two clients after one rotation, including a late 401', async () => {
    const store = memory();
    const url = `${v.base}/mcp`;
    await signIn(url, store, browser([]), page);
    let count = 0;
    let release!: () => void;
    let late!: () => void;
    const together = new Promise<void>((resolve) => { release = resolve; });
    const retried = new Promise<void>((resolve) => { late = resolve; });
    const clients = await Promise.all([1, 2].map(async () => {
      const options = (await signedIn(url, store))!;
      const client = new Client({ name: 'test', version: '1' });
      await client.connect(new StreamableHTTPClientTransport(new URL(url), {
        ...options,
        async fetch(input, init) {
          const response = await options.fetch(input, init);
          if (response.status === 401) {
            if (++count === 4) {
              release();
              await retried;
            } else await together;
          }
          return response;
        },
      }));
      return client;
    }));
    try {
      v.valid = 'expired';
      const calls = clients.flatMap((client) => [client.listTools(), client.listTools()]);
      await Promise.race(calls).finally(late);
      for (const result of await Promise.all(calls)) expect(result.tools[0]?.name).toBe('find');
      expect(count).toBe(4);
      expect(v.refreshes).toBe(1);
      expect(store.kept?.tokens?.refresh_token).toBe('refresh-2');
      v.valid = 'expired-again';
      await clients[0]!.listTools();
      expect(v.refreshes).toBe(2);
      expect(store.kept?.tokens?.refresh_token).toBe('refresh-3');
    } finally {
      await Promise.all(clients.map((client) => client.close()));
    }
  });

  it('clears a genuinely expired grant and allows another refresh after signing back in', async () => {
    const store = memory();
    const url = `${v.base}/mcp`;
    await signIn(url, store, browser([]), page);
    store.kept!.tokens!.refresh_token = 'revoked';
    v.valid = 'expired';
    const connect = async () => {
      const client = new Client({ name: 'test', version: '1' });
      try {
        await client.connect(new StreamableHTTPClientTransport(new URL(url), await signedIn(url, store)));
      } finally {
        await client.close();
      }
    };
    await expect(connect()).rejects.toThrow();
    expect(v.refreshes).toBe(1);
    expect(store.kept?.tokens).toBeUndefined();
    await signIn(url, store, browser([]), page);
    v.refreshes = 0;
    v.valid = 'expired';
    await connect();
    expect(store.kept?.tokens?.refresh_token).toBe('refresh-2');
  });

  it('hears only the browser that comes back with this sign-in’s state', async () => {
    const store = memory();
    const forged: number[] = [];
    const done = signIn(`${v.base}/mcp`, store, async (pageUrl) => {
      const back = new URL((await fetch(pageUrl, { redirect: 'manual' })).headers.get('location')!);
      const wrong = new URL(back);
      wrong.searchParams.set('state', 'forged');
      forged.push((await fetch(wrong)).status);
      void fetch(back);
    }, page);
    await done;
    expect(forged).toEqual([404]);
    expect(store.kept?.tokens?.access_token).toBe('access-1');
  });

  it('says why a sign-in the person refused did not finish, and keeps nothing for it', async () => {
    const store = memory();
    const seen: string[] = [];
    const refused = signIn(`${v.base}/mcp`, store, async (pageUrl) => {
      const back = new URL(pageUrl.searchParams.get('redirect_uri')!);
      back.searchParams.set('error', 'access_denied');
      back.searchParams.set('state', pageUrl.searchParams.get('state')!);
      void fetch(back).then(async (r) => seen.push(`${r.status} ${await r.text()}`));
    }, page);
    await expect(refused).rejects.toThrow('The sign-in did not finish: access_denied');
    expect(store.kept?.tokens).toBeUndefined();
    await expect.poll(() => seen).toEqual([expect.stringMatching(/^400 .*did not finish/)]);
  });

  it('opens nothing but a page on the web in the browser', async () => {
    const opened: URL[] = [];
    v.authorizeAt = 'http://example.com/authorize';
    await expect(signIn(`${v.base}/mcp`, memory(), async (p) => void opened.push(p), page)).rejects.toThrow('Not a sign-in page');
    expect(opened).toEqual([]);
  });
});
