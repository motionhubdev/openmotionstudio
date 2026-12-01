// A plugin host for tests (not a test itself): it runs a plugin's source in this process, as a page would, with the
// page's network through a real gate, one gate a page as the Studio's host keeps them. What it does not do (sandbox,
// scheme, a process of its own) is scripts/test-plugins.mjs's to check, in the real hosts.

import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { CodeManifest, PluginIo } from '../../../shared/plugin';
import { PluginError, pageName, type Access, type CallOptions, type PluginHost } from '../bridge';
import { Gate } from '../gate';

const source = fileURLToPath(new URL('../../../../plugins/', import.meta.url));

export function directHost(): PluginHost {
  const gates = new Map<string, Gate>();
  return {
    async call(plugin: CodeManifest, method: string, args: unknown[], access: Access, _deadlineMs: number, options: CallOptions = {}) {
      const name = pageName(plugin, access);
      let gate = gates.get(name);
      if (!gate) gates.set(name, (gate = new Gate(plugin, access.provider?.origin)));
      const code = (await import(pathToFileURL(join(source, plugin.kind, plugin.id, 'index.ts')).href)) as { default: Record<string, (...a: unknown[]) => Promise<unknown>> };
      const release = gate.hold(access.key);
      const stop = new AbortController();
      options.signal?.addEventListener('abort', () => stop.abort(options.signal?.reason), { once: true });
      const io: PluginIo = {
        fetch: async (input, init) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
          const decision = gate!.decide(method, url);
          if (!decision.allow) throw new TypeError('Failed to fetch');
          const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
          headers.delete(plugin.credential.header);
          for (const [header, value] of Object.entries(decision.headers)) headers.set(header, value);
          return fetch(url, { ...init, method, headers, redirect: 'manual' });
        },
        socket: () => {
          throw new Error('No sockets in a test.');
        },
      };
      try {
        const run = code.default[method];
        if (typeof run !== 'function') throw new Error(`it has no ${method}`);
        return await run(...structuredClone(args), io, { emit: (event: unknown) => options.onEvent?.(event), signal: stop.signal });
      } catch (error) {
        if (options.signal?.aborted) throw options.signal.reason ?? error;
        const status = (error as { status?: unknown } | null)?.status;
        throw new PluginError(plugin.name, error instanceof Error ? error.message : String(error), Number.isInteger(status) ? (status as number) : undefined);
      } finally {
        release();
      }
    },
  };
}
