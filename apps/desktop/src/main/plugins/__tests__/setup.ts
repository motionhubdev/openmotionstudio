// Every test suite runs with the Studio's plugins read from their source (the repository's plugins/), as the Studio reads
// its built copy at start (index.ts) and oms its own (apps/cli/worker.ts). Named in vitest.config.mts.

import { fileURLToPath } from 'node:url';
import { loadPlugins } from '../registry';

loadPlugins(fileURLToPath(new URL('../../../../../../plugins/', import.meta.url)));
