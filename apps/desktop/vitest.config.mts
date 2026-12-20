import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/__tests__/**/*.test.{ts,tsx}', '../cli/__tests__/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'out/**', 'dist/**'],
    // The plugins, read from their source for every suite (docs/tech/plugins.md).
    globalSetup: ['scripts/test-plugins-source.mjs'],
    setupFiles: ['src/main/plugins/__tests__/setup.ts'],
  },
});
