import WebSocket from 'ws';
import { parseSq, type ClientMsg, type ServerMsg } from '@cg/shared';

type Pred = (m: ServerMsg) => boolean;

/** Minimal protocol client for integration tests. */
export class TestClient {
  readonly msgs: ServerMsg[] = [];
  /** Indexes of messages already handed to a wait() call. */
  private taken = new Set<number>();
  private waiters: { pred: Pred; resolve: (m: ServerMsg) => void }[] = [];
  closed: { code: number; reason: string } | null = null;
  token = '';
  playerId = '';
  version = 0;

  private constructor(readonly ws: WebSocket) {
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMsg;
      if (m.t === 'welcome') {
        this.token = m.token;
        this.playerId = m.playerId;
      }
      if (m.t === 'game.update') this.version = m.version;
      if (m.t === 'game.start') this.version = m.view.v;
      this.msgs.push(m);
      const idx = this.msgs.length - 1;
      for (const w of [...this.waiters]) {
        if (w.pred(m)) {
          this.waiters.splice(this.waiters.indexOf(w), 1);
          this.taken.add(idx);
          w.resolve(m);
          break;
        }
      }
    });
    ws.on('close', (code, reason) => {
      this.closed = { code, reason: reason.toString() };
    });
  }

  static async connect(port: number, name: string, token?: string): Promise<TestClient> {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((res, rej) => {
      ws.once('open', () => res());
      ws.once('error', rej);
    });
    const c = new TestClient(ws);
    c.send({ v: 1, t: 'hello', name, ...(token ? { token } : {}) });
    await c.wait((m) => m.t === 'welcome');
    return c;
  }

  send(msg: ClientMsg | Record<string, unknown>): void {
    this.ws.send(JSON.stringify(msg));
  }

  /** Resolve with the first not-yet-consumed message (already received or future) matching pred. */
  wait<T extends ServerMsg['t']>(pred: Pred | T, timeout = 3000): Promise<Extract<ServerMsg, { t: T }>> {
    const p: Pred = typeof pred === 'string' ? (m) => m.t === pred : pred;
    for (let i = 0; i < this.msgs.length; i++) {
      if (this.taken.has(i) || !p(this.msgs[i]!)) continue;
      this.taken.add(i);
      return Promise.resolve(this.msgs[i] as Extract<ServerMsg, { t: T }>);
    }
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${String(pred)}`)), timeout);
      this.waiters.push({
        pred: p,
        resolve: (m) => {
          clearTimeout(t);
          resolve(m as Extract<ServerMsg, { t: T }>);
        },
      });
    });
  }

  move(mv: string): void {
    this.send({
      v: 1,
      t: 'game.action',
      expectedVersion: this.version,
      action: { t: 'MOVE', from: parseSq(mv.slice(0, 2)), to: parseSq(mv.slice(2, 4)) },
    });
  }

  close(): void {
    this.ws.close();
  }
}
