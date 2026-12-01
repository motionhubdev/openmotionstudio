import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/__tests__/**/*.test.{ts,tsx}', 'plugins/**/__tests__/**/*.test.ts', '../cli/__tests__/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'out/**', 'dist/**'],
  },
});
