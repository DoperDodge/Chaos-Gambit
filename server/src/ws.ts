import type http from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseClientMsg, type ServerMsg } from '@cg/shared';
import { LIMITS, TokenBucket } from './limits.js';
import type { Hub } from './lobby.js';
import type { Conn, Session } from './session.js';

interface Live {
  alive: boolean;
}

/** WebSocket endpoint at /ws (§9): validation, size + rate limits, heartbeat. */
export function attachWs(server: http.Server, hub: Hub): { wss: WebSocketServer; close(): void } {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: LIMITS.maxPayload,
    perMessageDeflate: false,
  });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws: WebSocket) => {
    const live: Live = { alive: true };
    const bucket = new TokenBucket(LIMITS.burst, LIMITS.msgsPerSecond);
    let violations = 0;
    let session: Session | null = null;
    const conn: Conn = {
      send(msg: ServerMsg) {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
      },
      close(code, reason) {
        try {
          ws.close(code, reason);
        } catch {
          ws.terminate();
        }
      },
    };
    (ws as WebSocket & { cg?: Live }).cg = live;

    ws.on('pong', () => {
      live.alive = true;
    });

    ws.on('message', (data, isBinary) => {
      live.alive = true;
      if (isBinary) {
        conn.send({ v: 1, t: 'error', code: 'binary', message: 'Binary frames are not supported.' });
        return;
      }
      if (!bucket.take()) {
        violations++;
        if (violations === 1 || violations % 20 === 0)
          conn.send({ v: 1, t: 'error', code: 'rate_limited', message: 'Too many messages; slow down.' });
        if (violations > LIMITS.maxViolations) conn.close(4008, 'rate limit');
        return;
      }
      const raw = data.toString();
      const parsed = parseClientMsg(raw);
      if (!parsed.ok) {
        conn.send({ v: 1, t: 'error', code: 'bad_message', message: parsed.error.slice(0, 300) });
        return;
      }
      const msg = parsed.msg;
      if (msg.t === 'hello') {
        if (session) hub.disconnected(session, conn);
        session = hub.hello(conn, msg.name, msg.token);
        return;
      }
      if (!session) {
        conn.send({ v: 1, t: 'error', code: 'hello_first', message: 'Send hello first.' });
        return;
      }
      try {
        hub.handle(session, msg);
      } catch (e) {
        console.error('handler error', e);
        conn.send({ v: 1, t: 'error', code: 'internal', message: 'Server error.' });
      }
    });

    ws.on('close', () => {
      if (session) hub.disconnected(session, conn);
    });
    ws.on('error', () => {
      /* 'close' follows */
    });
  });

  // Heartbeat: ping every 25 s; sockets that missed a beat are terminated (proxies, iOS sleep).
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      const live = (ws as WebSocket & { cg?: Live }).cg;
      if (!live) continue;
      if (!live.alive) {
        ws.terminate();
        continue;
      }
      live.alive = false;
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, LIMITS.heartbeatMs);

  return {
    wss,
    close() {
      clearInterval(beat);
      for (const ws of wss.clients) ws.close(1001, 'server shutting down');
      wss.close();
    },
  };
}
