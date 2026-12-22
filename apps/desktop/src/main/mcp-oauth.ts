// Signing in to a remote MCP server in the browser (ADR 0034): OAuth 2.1 with PKCE, the Studio registered with the
// server's authorization server as a public client, and the browser sent back to a loopback address that listens only
// while a sign-in waits. The client package runs the protocol (discovery, registration, the code's exchange, refreshing
// a token on a 401); this file keeps what it saves, sealed in keys.json as `mcp:<id>:@oauth` (providers.ts) and bound
// to the address it was made for, and answers the browser.

import { auth, extractWWWAuthenticateParams, UnauthorizedError, type AuthProvider, type OAuthClientMetadata, type OAuthClientProvider, type OAuthDiscoveryState, type StoredOAuthClientInformation, type StoredOAuthTokens } from '@modelcontextprotocol/client';
import { randomBytes } from 'node:crypto';
import { type ServerResponse, type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { studioFetch } from './network';

/** A server's sign-in as it is kept, sealed: never sent to an address other than its own. */
export interface McpSignIn {
  /** The server's address. */
  url: string;
  /** The loopback address the browser comes back to, which the client was registered with. */
  redirect: string;
  client?: StoredOAuthClientInformation;
  tokens?: StoredOAuthTokens;
  discovery?: OAuthDiscoveryState;
}

/** Where one server's sign-in is kept. */
export interface SignInStore {
  read(): Promise<McpSignIn | undefined>;
  /** Compare inside the store's write queue: a refresh must not undo a newer sign-in or sign-out. */
  write(signIn: McpSignIn | undefined, expected?: McpSignIn): Promise<void>;
}

/** A server asked for a sign-in the Studio cannot make without the person: theirs lapsed or was refused. */
export class SignInNeeded extends Error {}

/** How long a sign-in waits for the person in the browser. */
const SIGN_IN_MS = 5 * 60_000;

/** The client package's view of a sign-in: interactive while the person signs in, else only refreshing. */
class SealedSignIn implements OAuthClientProvider {
  private verifier = '';
  /** The state the browser must come back with, so that no other page can finish this sign-in. */
  readonly expected = randomBytes(24).toString('base64url');

  constructor(
    private readonly url: string,
    private readonly redirect: string,
    private readonly store: SignInStore,
    /** Opens the authorization page; null for a connection, which cannot ask the person. */
    private readonly open: ((page: URL) => Promise<void>) | null,
  ) {}

  get redirectUrl(): string {
    return this.redirect;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'OpenMotionStudio',
      client_uri: 'https://github.com/motionhubdev/openmotionstudio',
      redirect_uris: [this.redirect],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    };
  }

  state(): string {
    return this.expected;
  }

  /** What is kept for this address; a sign-in made for another address counts as none. */
  private async kept(): Promise<McpSignIn> {
    const kept = await this.store.read();
    return kept?.url === this.url ? kept : { url: this.url, redirect: this.redirect };
  }

  private async keep(change: Partial<McpSignIn>): Promise<void> {
    await this.store.write({ ...(await this.kept()), redirect: this.redirect, ...change });
  }

  /** The client registered for this redirect only: a sign-in that came back elsewhere registers again. */
  async clientInformation(): Promise<StoredOAuthClientInformation | undefined> {
    const kept = await this.kept();
    return kept.redirect === this.redirect ? kept.client : undefined;
  }

  saveClientInformation(client: StoredOAuthClientInformation): Promise<void> {
    return this.keep({ client });
  }

  async tokens(): Promise<StoredOAuthTokens | undefined> {
    return (await this.kept()).tokens;
  }

  saveTokens(tokens: StoredOAuthTokens): Promise<void> {
    return this.keep({ tokens });
  }

  async discoveryState(): Promise<OAuthDiscoveryState | undefined> {
    return (await this.kept()).discovery;
  }

  saveDiscoveryState(discovery: OAuthDiscoveryState): Promise<void> {
    return this.keep({ discovery });
  }

  async redirectToAuthorization(page: URL): Promise<void> {
    if (!this.open) throw new SignInNeeded('The sign-in has lapsed.');
    // Only a page on the web goes to the browser, never a file or another program's scheme: https, or http only on
    // this machine, as a server's own address may be.
    if (page.protocol !== 'https:' && !(page.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(page.hostname))) throw new Error(`Not a sign-in page: ${page.origin}`);
    await this.open(page);
  }

  saveCodeVerifier(verifier: string): void {
    this.verifier = verifier;
  }

  codeVerifier(): string {
    return this.verifier;
  }

  /** What a server refused is forgotten: an expired refresh drops the tokens, a refused client its registration. */
  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): Promise<void> {
    if (scope === 'verifier') {
      this.verifier = '';
      return;
    }
    const { client, tokens, discovery, ...rest } = await this.kept();
    const left = scope === 'all' ? {} : { client, tokens, discovery, [scope]: undefined };
    await this.store.write({ ...rest, ...Object.fromEntries(Object.entries(left).filter(([, v]) => v !== undefined)) });
  }
}

/** Connections and windows using the same saved sign-in share the entire refresh, including persistence. */
const refreshing = new WeakMap<SignInStore, { url: string; done: Promise<void> }>();

export async function signedIn(url: string, store: SignInStore): Promise<{ authProvider: AuthProvider; fetch: typeof fetch } | undefined> {
  if (!hasSignIn(await store.read(), url)) return undefined;
  // The SDK passes the response, not the request, to onUnauthorized. A late 401 may refer to a retired token.
  const refused = new WeakMap<Response, string | null>();
  const authProvider: AuthProvider = {
    async token() {
      const current = await store.read();
      return current?.url === url ? current.tokens?.access_token : undefined;
    },
    async onUnauthorized({ response, serverUrl, fetchFn }) {
      const pending = refreshing.get(store);
      if (pending?.url === url) return pending.done;
      const refresh = async () => {
        const current = await store.read();
        if (current?.url !== url || !current.tokens) throw new SignInNeeded('The sign-in has lapsed.');
        if (refused.get(response) !== `Bearer ${current.tokens.access_token}`) return;
        // Stage SDK writes together, including invalid_grant cleanup. Only commit against the sign-in we started with.
        let staged: McpSignIn | undefined = current;
        const provider = new SealedSignIn(url, current.redirect, {
          read: async () => staged,
          write: async (value) => { staged = value; },
        }, null);
        const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(response);
        try {
          if (await auth(provider, { serverUrl, fetchFn, resourceMetadataUrl, scope }) !== 'AUTHORIZED') throw new UnauthorizedError();
        } finally {
          if (staged !== current) await store.write(staged, current);
        }
      };
      const done = refresh().finally(() => {
        if (refreshing.get(store)?.done === done) refreshing.delete(store);
      });
      refreshing.set(store, { url, done });
      return done;
    },
  };
  return {
    authProvider,
    fetch: async (input, init) => {
      const response = await studioFetch(input, init);
      if (response.status === 401) refused.set(response, new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('authorization'));
      return response;
    },
  };
}

/** Whether a kept sign-in holds tokens for this address. */
export const hasSignIn = (kept: McpSignIn | undefined, url: string): boolean => kept?.url === url && !!kept.tokens;

const listen = (server: Server, port: number) =>
  new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

/** The one sign-in waiting in the browser: a new one takes its place. */
let waiting: AbortController | null = null;

/**
 * Signs in to the server at `url` in the browser and keeps the sign-in in `store`. The loopback address is the one the
 * last sign-in used when it is free, so the client registered then is used again. `page` is what the browser shows
 * when it comes back: the error, or none when signed in.
 */
export async function signIn(url: string, store: SignInStore, open: (page: URL) => Promise<void>, page: (error?: string) => string): Promise<void> {
  waiting?.abort();
  const mine = new AbortController();
  waiting = mine;
  const before = await store.read();
  const server = createServer();
  let timer: NodeJS.Timeout | undefined;
  try {
    const port = before?.url === url ? Number(new URL(before.redirect).port) || 0 : 0;
    await listen(server, port).catch(() => listen(server, 0));
    const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;
    const provider = new SealedSignIn(url, redirect, store, open);
    const returned = new Promise<{ query: URLSearchParams; answer: ServerResponse }>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('The sign-in took too long. Try again.')), SIGN_IN_MS);
      mine.signal.addEventListener('abort', () => reject(new Error('Another sign-in took the place of this one.')));
      server.on('request', (request, answer) => {
        const at = new URL(request.url ?? '/', redirect);
        // Only the browser coming back from this sign-in, with its state, is heard.
        if (at.pathname !== '/callback' || at.searchParams.get('state') !== provider.expected) {
          answer.writeHead(404).end();
          return;
        }
        resolve({ query: at.searchParams, answer });
      });
    });
    returned.catch(() => {});
    // A fresh authorization even when a refresh token is kept: the person may be signing in as someone else.
    if ((await auth(provider, { serverUrl: url, fetchFn: studioFetch, forceReauthorization: true })) === 'AUTHORIZED') return;
    const { query, answer } = await returned;
    const done = (error?: string) => answer.writeHead(error ? 400 : 200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }).end(page(error));
    try {
      const code = query.get('code');
      if (!code) throw new Error(`The sign-in did not finish: ${query.get('error_description') ?? query.get('error') ?? 'no code came back'}`);
      await auth(provider, { serverUrl: url, fetchFn: studioFetch, authorizationCode: code, ...(query.get('iss') ? { iss: query.get('iss')! } : {}) });
      done();
    } catch (error) {
      done(error instanceof Error ? error.message : String(error));
      throw error;
    }
  } finally {
    clearTimeout(timer);
    if (waiting === mine) waiting = null;
    server.close();
    server.closeAllConnections();
  }
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What the browser shows when it comes back, in the person's language. */
export function signInPage(name: string, tr: (text: string, values?: Record<string, unknown>) => string, error?: string): string {
  const title = error ? tr('The sign-in to {0} did not finish', { 0: name }) : tr('Signed in to {0}', { 0: name });
  const line = error ?? tr('You can close this tab and go back to OpenMotionStudio.');
  return `<!doctype html><meta charset="utf-8"><title>${escape(title)}</title><body style="font:15px system-ui,sans-serif;max-width:32em;margin:15vh auto;padding:0 1em"><h1 style="font-size:20px">${escape(title)}</h1><p>${escape(line)}</p></body>`;
}
