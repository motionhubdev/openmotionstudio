import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/__tests__/**/*.test.{ts,tsx}', 'plugins/**/__tests__/**/*.test.ts', '../cli/__tests__/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'out/**', 'dist/**'],
    // The plugins, read from their source for every suite (docs/tech/plugins.md).
    setupFiles: ['src/main/plugins/__tests__/setup.ts'],
  },
});
