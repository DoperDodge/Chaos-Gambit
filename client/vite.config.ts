import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER = process.env.CG_SERVER ?? 'http://localhost:3000';
const VERSION = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
).version;
// Railway passes this to the Docker build (see Dockerfile); empty in local builds.
const COMMIT = (process.env.RAILWAY_GIT_COMMIT_SHA ?? '').slice(0, 7);

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(VERSION), __APP_COMMIT__: JSON.stringify(COMMIT) },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/ws': { target: SERVER, ws: true, changeOrigin: true },
      '/health': { target: SERVER, changeOrigin: true },
    },
  },
  preview: { port: 4173 },
  // Pre-bundle up front so the first page load never races a dependency re-optimization.
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'zustand', 'framer-motion'],
  },
  build: {
    target: 'es2020',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
});
