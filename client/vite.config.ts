import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER = process.env.CG_SERVER ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/ws': { target: SERVER, ws: true, changeOrigin: true },
      '/health': { target: SERVER, changeOrigin: true },
    },
  },
  preview: { port: 4173 },
  build: {
    target: 'es2020',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
});
