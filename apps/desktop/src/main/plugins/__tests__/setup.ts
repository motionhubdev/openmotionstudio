// Every test suite runs with the Studio's plugins read from their source (the repository's plugins/), as the Studio reads
// its built copy at start (index.ts) and oms its own (apps/cli/worker.ts). Named in vitest.config.mts.

import { inject } from 'vitest';
import { loadPlugins } from '../registry';

export function loadSourcePlugins() {
  loadPlugins(inject('pluginSource'));
}

loadSourcePlugins();

declare module 'vitest' {
  interface ProvidedContext {
    pluginSource: string;
  }
}
