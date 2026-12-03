import http from 'node:http';
import { GAME_NAME } from '@cg/shared';
import { createHttpApp } from './http.js';
import { Hub } from './lobby.js';
import { attachWs } from './ws.js';

export interface RunningServer {
  server: http.Server;
  hub: Hub;
  port: number;
  close(): Promise<void>;
}

/** Build and start the server (used by index.ts and by integration tests). */
export function startServer(opts: {
  port: number;
  host?: string;
  clientDist: string | null;
  quiet?: boolean;
}): Promise<RunningServer> {
  const hub = new Hub({
    log: opts.quiet ? () => {} : (m) => console.log(`[${new Date().toISOString()}] ${m}`),
  });
  const startedAt = Date.now();
  const app = createHttpApp({
    clientDist: opts.clientDist,
    health: () => ({
      name: GAME_NAME,
      // Railway sets this for GitHub deploys: says which commit is live
      commit: process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      uptime: Math.round((Date.now() - startedAt) / 1000),
      ...hub.stats(),
    }),
  });
  const server = http.createServer(app);
  const ws = attachWs(server, hub);
  const gc = setInterval(() => hub.gc(), 60_000);
  return new Promise((resolve) => {
    server.listen(opts.port, opts.host ?? '0.0.0.0', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : opts.port;
      resolve({
        server,
        hub,
        port,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(gc);
            ws.close();
            server.close(() => done());
            server.closeAllConnections?.();
          }),
      });
    });
  });
}
