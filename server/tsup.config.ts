import { defineConfig } from 'tsup';

// @cg/shared is TypeScript source in the monorepo; bundle it into the server output so the
// runtime image only needs express, ws and zod (see Dockerfile).
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  noExternal: ['@cg/shared'],
  external: ['express', 'ws', 'zod'],
});
