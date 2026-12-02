import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_NAME } from '@cg/shared';
import { startServer } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = process.env.CLIENT_DIST ?? path.resolve(here, '../../client/dist');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';

const running = await startServer({ port, host, clientDist });
console.log(`[${GAME_NAME}] listening on http://${host}:${running.port} (client: ${clientDist})`);

let stopping = false;
const shutdown = (sig: string) => {
  if (stopping) return;
  stopping = true;
  console.log(`[${GAME_NAME}] ${sig}: shutting down`);
  void running.close().then(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
