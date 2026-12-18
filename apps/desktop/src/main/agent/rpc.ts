// A coding agent the Studio speaks JSON-RPC 2.0 with over its stdio, one message a line (ADR 0008, ADR 0030): Codex's
// app-server and every ACP agent. Requests and their answers, notifications, and the agent's requests of the Studio.

import { type ChildProcess, spawn } from 'node:child_process';

export type Params = Record<string, unknown>;

/** An error the agent answered a request with: its message, and its code where the caller needs it (ACP's -32000). */
export class RpcError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

/** An error the Studio answers an agent's request with: its code, as -32602 for a path outside the project. */
export class Refused extends Error {
  constructor(
    message: string,
    readonly code = -32603,
  ) {
    super(message);
  }
}

export class RpcChild {
  private child: ChildProcess;
  private next = 0;
  private pending = new Map<number, { done(result: unknown): void; fail(error: Error): void }>();
  private listeners = new Set<(method: string, params: Params) => void>();
  private stderr = '';
  /** Answers a request the agent makes of the Studio; one that throws is answered as an error. */
  answer: (method: string, params: Params) => Promise<unknown> = async (method) => {
    throw new Refused(`The Studio does not answer ${method}.`, -32601);
  };
  readonly ended: Promise<void>;

  /**
   * `name` is the agent's, for the errors it causes. Codex's app-server leaves JSON-RPC's `"jsonrpc": "2.0"` out of its
   * messages; ACP puts it on every one (`tagged`).
   */
  constructor(
    command: string,
    args: string[],
    dir: string,
    env: NodeJS.ProcessEnv,
    readonly name: string,
    private readonly tagged = false,
  ) {
    this.child = spawn(command, args, { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env });
    let buffer = '';
    this.child.stdout!.setEncoding('utf8');
    this.child.stdout!.on('data', (chunk: string) => {
      buffer += chunk;
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (line) this.receive(line);
      }
    });
    // What the agent says on stderr is kept, short, for an error that needs it.
    this.child.stderr!.on('data', (chunk: Buffer) => (this.stderr = (this.stderr + String(chunk)).slice(-2000)));
    this.ended = new Promise((done) =>
      this.child.on('close', () => {
        for (const { fail } of this.pending.values()) fail(new Error(`${name} stopped. ${this.lastWords()}`.trim()));
        this.pending.clear();
        done();
      }),
    );
    this.child.on('error', (error) => {
      for (const { fail } of this.pending.values()) fail(error);
      this.pending.clear();
    });
  }

  /** The last line of the agent's own errors, without its colour codes. */
  lastWords(): string {
    return (this.stderr.replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').pop() ?? '').slice(0, 300);
  }

  private receive(line: string): void {
    let message: { id?: number | string; method?: string; params?: Params; result?: unknown; error?: { code?: number; message?: string; data?: unknown } };
    try {
      message = JSON.parse(line);
    } catch {
      // A line that is not JSON is the agent talking to a terminal; it is not part of the protocol.
      return;
    }
    if (message.method && message.id !== undefined) {
      const id = message.id;
      this.answer(message.method, message.params ?? {}).then(
        (result) => this.write({ id, result: result ?? null }),
        (error: unknown) =>
          this.write({ id, error: { code: error instanceof Refused ? error.code : -32603, message: error instanceof Error ? error.message : String(error) } }),
      );
    } else if (message.method) {
      for (const listener of this.listeners) listener(message.method, message.params ?? {});
    } else if (typeof message.id === 'number' && this.pending.has(message.id)) {
      const { done, fail } = this.pending.get(message.id)!;
      this.pending.delete(message.id);
      if (message.error) fail(new RpcError(message.error.message ?? `${this.name} refused the request.`, message.error.code, message.error.data));
      else done(message.result);
    }
  }

  private write(message: object): void {
    if (this.child.stdin!.writable) this.child.stdin!.write(`${JSON.stringify(this.tagged ? { jsonrpc: '2.0', ...message } : message)}\n`);
  }

  request<T>(method: string, params: Params = {}): Promise<T> {
    const id = ++this.next;
    return new Promise<T>((done, fail) => {
      this.pending.set(id, { done: done as (result: unknown) => void, fail });
      this.write({ id, method, params });
    });
  }

  notify(method: string, params?: Params): void {
    this.write(params ? { method, params } : { method });
  }

  /** Listens to the agent's notifications until the returned function is called. */
  on(listener: (method: string, params: Params) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.child.kill();
  }
}
