import { catalogDiagnostic } from './network';

// Only retry read-only directory requests. Downloads, model calls and authenticated requests
// must never be replayed by the transport.
const transient = new Set([
  'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_CLOSED', 'ERR_CONNECTION_ABORTED',
  'ERR_CONNECTION_TIMED_OUT', 'ERR_TIMED_OUT', 'ERR_NETWORK_CHANGED', 'ERR_PROXY_CONNECTION_FAILED',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'TimeoutError',
]);

function failureCode(error: unknown): string {
  if (!(error instanceof Error)) return 'Error';
  const cause = error.cause as { code?: unknown } | undefined;
  return error.message.match(/^(?:net::)?(ERR_[A-Z_]+|ECONNREFUSED|ECONNRESET|ETIMEDOUT)\b/)?.[1]
    ?? (typeof cause?.code === 'string' ? cause.code : error.name);
}

/** Public catalogues share one in-flight read per site resource. A failed refresh never replaces a good answer. */
export class WebCatalog<T> {
  private freshUntil = 0;
  private failure?: { until: number; reason: string };
  private pending?: Promise<void>;
  value?: T;

  // Installation requires a current, successfully refreshed index, even when a snapshot is cached.
  get fresh() { return !this.failure && Date.now() < this.freshUntil; }
  get failed() { return !!this.failure; }

  constructor(private request: (get: typeof fetch) => Promise<T>, private freshMs: number, private save?: (value: T) => Promise<void>) {}

  static json<T>(url: string, parse: (body: unknown) => T, save?: (value: T) => Promise<void>) {
    return new WebCatalog(async (get) => {
      const response = await get(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
      if (!response.ok) throw new Error(`openmotion.studio answered ${response.status}.`);
      return parse(await response.json());
    }, 60 * 60_000, save);
  }

  private async load(get: typeof fetch): Promise<void> {
    const delays = [1000, 3000];
    for (let attempt = 1; ; attempt++) {
      const start = Date.now();
      let url = '';
      let result = '';
      try {
        // Capture the transport failure before a catalogue library replaces it with its own message.
        const value = await this.request(async (input, init) => {
          url = input instanceof Request ? input.url : String(input);
          try {
            const response = await get(input, init);
            result = String(response.status);
            return response;
          } catch (error) {
            result = failureCode(error);
            throw error;
          }
        });
        this.value = value;
        this.freshUntil = Date.now() + this.freshMs;
        this.failure = undefined;
        await this.save?.(value);
        return;
      } catch (error) {
        if (!result || result.startsWith('2')) result = failureCode(error);
        if (!transient.has(result) || attempt > delays.length) {
          this.failure = { until: Date.now() + 30_000, reason: error instanceof Error ? error.message : String(error) };
          return;
        }
      } finally {
        if (url) void catalogDiagnostic(url, { attempt, elapsedMs: Date.now() - start, result });
      }
      await new Promise((done) => setTimeout(done, delays[attempt - 1]));
    }
  }

  refresh(get: typeof fetch, retry = false): Promise<void> {
    const now = Date.now();
    if (!this.pending && (retry || now >= (this.failure?.until ?? this.freshUntil))) {
      this.pending = this.load(get).finally(() => { this.pending = undefined; });
    }
    return this.pending ?? Promise.resolve();
  }

  async read(get: typeof fetch, retry?: boolean | 'wait') {
    // 'wait' observes the request behind an early result, even if it finished before this call.
    if (retry === 'wait') await this.pending;
    else {
      const request = this.refresh(get, retry);
      if (retry) await request;
      else if (this.value === undefined && this.pending) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([request, new Promise((done) => { timer = setTimeout(done, 5000); })]);
        } finally {
          clearTimeout(timer);
        }
      }
    }
    return { value: this.value, reason: this.failure?.reason, refreshing: !!this.pending };
  }
}
