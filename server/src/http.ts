import express from 'express';
import fs from 'node:fs';
import path from 'node:path';

export interface HttpOptions {
  clientDist: string | null;
  health: () => Record<string, unknown>;
}

/** Express app: `/health`, static SPA (hashed assets cached long) and history fallback. */
export function createHttpApp(opts: HttpOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/health', (_req, res) => {
    res.json({ ok: true, ...opts.health() });
  });

  const dist = opts.clientDist;
  if (dist && fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(
      '/assets',
      express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '365d', fallthrough: false }),
    );
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    const indexHtml = path.join(dist, 'index.html');
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtml);
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .type('text/plain')
        .send('CHAOS GAMBIT server is running. Client build not found (run `npm run build`).');
    });
  }
  return app;
}
