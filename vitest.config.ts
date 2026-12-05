import { defineConfig } from 'vitest/config';

// Fast suite (runs on every `npm test`). Slow suites (deep perft, 10k fuzz, big bot sims)
// live in *.slow.test.ts and run with `npm run test:slow`.
export default defineConfig({
  test: {
    include: ['shared/test/**/*.test.ts', 'server/test/**/*.test.ts', 'tools/**/*.test.ts'],
    exclude: ['**/*.slow.test.ts', '**/node_modules/**'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
