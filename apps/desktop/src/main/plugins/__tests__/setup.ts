// Every test suite runs with the Studio's plugins read from their source (the repository's plugins/), as the Studio reads
// its built copy at start (index.ts) and oms its own (apps/cli/worker.ts). Named in vitest.config.mts.

import { join } from 'node:path';
import { inject, vi } from 'vitest';
import { loadPlugins } from '../registry';

export function loadSourcePlugins() {
  loadPlugins(inject('pluginSource'));
}

loadSourcePlugins();
// Never read a developer's installed commands into test conversations.
vi.stubEnv('OMS_COMMANDS_DIR', join(inject('pluginSource'), 'commands'));

declare module 'vitest' {
  interface ProvidedContext {
    pluginSource: string;
  }
}
