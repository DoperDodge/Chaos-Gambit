import crypto from 'node:crypto';
import type { ServerMsg } from '@cg/shared';

/** A live transport connection (a WebSocket in production, a fake in tests). */
export interface Conn {
  send(msg: ServerMsg): void;
  close(code: number, reason: string): void;
}

export interface Session {
  id: string;
  token: string;
  name: string;
  conn: Conn | null;
  lobby: string | null;
  lastSeen: number;
}

/** Player identities. A 128-bit token in the client's localStorage maps back to the seat (§9). */
export class Sessions {
  private byToken = new Map<string, Session>();
  private byId = new Map<string, Session>();

  constructor(private readonly now: () => number = Date.now) {}

  create(name: string): Session {
    const s: Session = {
      id: crypto.randomBytes(8).toString('hex'),
      token: crypto.randomBytes(16).toString('hex'),
      name,
      conn: null,
      lobby: null,
      lastSeen: this.now(),
    };
    this.byToken.set(s.token, s);
    this.byId.set(s.id, s);
    return s;
  }

  resume(token: string): Session | undefined {
    return this.byToken.get(token);
  }

  get(id: string): Session | undefined {
    return this.byId.get(id);
  }

  get size(): number {
    return this.byId.size;
  }

  /** Drop sessions that are offline, not in a lobby, and idle for `idleMs`. */
  gc(idleMs: number): void {
    const t = this.now();
    for (const s of [...this.byId.values()]) {
      if (s.conn || s.lobby) continue;
      if (t - s.lastSeen < idleMs) continue;
      this.byId.delete(s.id);
      this.byToken.delete(s.token);
    }
  }
}
