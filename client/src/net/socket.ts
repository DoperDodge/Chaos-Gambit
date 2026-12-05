/**
 * WebSocket client (§9): hello with the session token, exponential-backoff reconnect, reconnect
 * on visibilitychange/online (iOS suspends background sockets), app-level ping every 25 s.
 * Coming back to the tab probes a socket that still looks open and replaces it if it stays quiet.
 */
import { PROTOCOL_V, type ClientMsg, type ServerMsg } from '@cg/shared';

export type NetStatus = 'idle' | 'connecting' | 'online' | 'offline';

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
export type OutMsg = DistributiveOmit<ClientMsg, 'v'>;

export interface SocketHandlers {
  onStatus(s: NetStatus): void;
  onMessage(m: ServerMsg): void;
  /** Called on every (re)open; must return the hello payload. */
  hello(): { name: string; token?: string };
}

const HEARTBEAT_MS = 25_000;
const DEAD_MS = 60_000;
/** After a return to the tab: how long an open-looking socket gets to answer a ping. */
const PROBE_MS = 3_000;

export class Socket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: number | null = null;
  private beat: number | null = null;
  private probe: number | null = null;
  private lastMsgAt = 0;
  private stopped = true;
  private ready = false;
  private queue: OutMsg[] = [];

  constructor(private readonly h: SocketHandlers) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.kick();
    });
    window.addEventListener('online', () => this.kick());
    window.addEventListener('pageshow', () => this.kick());
  }

  get isOpen(): boolean {
    return this.ready && !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  start(): void {
    this.stopped = false;
    if (!this.ws) this.open();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.ws?.close(1000, 'bye');
    this.ws = null;
  }

  /** The player asked to reconnect: drop whatever connection we have and open a new one now. */
  reconnect(): void {
    this.stopped = false;
    this.reconnectNow();
  }

  /** Reconnect immediately if we're not connected (tab became visible, network came back). */
  kick(): void {
    if (this.stopped) return;
    if (this.ws?.readyState === WebSocket.CONNECTING) return;
    if (this.ws?.readyState === WebSocket.OPEN) {
      // A socket that looks open can be dead after iOS backgrounding: probe it.
      this.probeSocket();
      return;
    }
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    this.open();
  }

  send(m: OutMsg): boolean {
    if (!this.isOpen) {
      // Lobby/control messages are worth sending after reconnect; game actions carry a version
      // and are simply retried by the user, so don't queue those.
      if (m.t !== 'game.action' && m.t !== 'ping') this.queue.push(m);
      return false;
    }
    return this.raw(m);
  }

  private raw(m: OutMsg): boolean {
    try {
      this.ws!.send(JSON.stringify({ v: PROTOCOL_V, ...m }));
      return true;
    } catch {
      return false;
    }
  }

  private url(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private open(): void {
    this.clearTimers();
    this.ready = false;
    this.h.onStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url());
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempt = 0;
      this.lastMsgAt = Date.now();
      const hello = this.h.hello();
      ws.send(JSON.stringify({ v: PROTOCOL_V, t: 'hello', ...hello }));
      this.beat = window.setInterval(() => this.heartbeat(), HEARTBEAT_MS);
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.lastMsgAt = Date.now();
      let m: ServerMsg;
      try {
        m = JSON.parse(String(e.data)) as ServerMsg;
      } catch {
        return;
      }
      if (m.t === 'welcome') {
        this.ready = true;
        this.h.onStatus('online');
        const q = this.queue;
        this.queue = [];
        for (const x of q) this.raw(x);
      }
      this.h.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.ready = false;
      this.clearTimers();
      this.h.onStatus('offline');
      if (!this.stopped) this.scheduleRetry();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private heartbeat(): void {
    if (!this.ws) return;
    if (Date.now() - this.lastMsgAt > DEAD_MS) {
      this.reconnectNow();
      return;
    }
    this.raw({ t: 'ping', ts: Date.now() });
  }

  /** Ping now; if nothing at all comes back within PROBE_MS, the socket is dead: replace it. */
  private probeSocket(): void {
    if (this.probe !== null) return;
    const ws = this.ws;
    const sentAt = Date.now();
    this.raw({ t: 'ping', ts: sentAt });
    this.probe = window.setTimeout(() => {
      this.probe = null;
      if (this.ws === ws && this.lastMsgAt < sentAt) this.reconnectNow();
    }, PROBE_MS);
  }

  /**
   * Drop the current socket without waiting for its close handshake (a dead connection can take
   * minutes to report closed) and connect again at once. The server hands the session over to
   * the new connection and ignores the old one.
   */
  private reconnectNow(): void {
    const old = this.ws;
    this.ws = null; // its late close/message events are ignored
    this.ready = false;
    this.clearTimers();
    try {
      old?.close();
    } catch {
      /* already gone */
    }
    if (this.stopped) return;
    this.h.onStatus('offline');
    this.attempt = 0;
    this.open();
  }

  private scheduleRetry(): void {
    const delay = Math.min(10_000, 500 * 2 ** this.attempt) * (0.75 + Math.random() * 0.5);
    this.attempt++;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  private clearTimers(): void {
    if (this.beat !== null) window.clearInterval(this.beat);
    this.beat = null;
    if (this.probe !== null) window.clearTimeout(this.probe);
    this.probe = null;
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
}
