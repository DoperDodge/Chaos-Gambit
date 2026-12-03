import crypto from 'node:crypto';
import {
  CODE_ALPHABET,
  DEFAULT_LOBBY_SETTINGS,
  normalizeLobbySettings,
  type ClientMsg,
  type LobbySettings,
  type LobbyView,
  type PublicLobby,
  type ServerMsg,
  type Side,
} from '@cg/shared';
import { GameRoom, realTimer, type Timer } from './game.js';
import { LIMITS } from './limits.js';
import { Sessions, type Conn, type Session } from './session.js';

interface LobbyPlayer {
  id: string;
  ready: boolean;
}

export interface Lobby {
  code: string;
  hostId: string;
  settings: LobbySettings;
  players: LobbyPlayer[];
  status: 'waiting' | 'playing' | 'finished';
  room: GameRoom | null;
  emptySince: number | null;
  createdAt: number;
}

export interface HubDeps {
  now: () => number;
  setTimer: (ms: number, fn: () => void) => Timer;
  log: (msg: string) => void;
}

const defaultDeps: HubDeps = { now: Date.now, setTimer: realTimer, log: (m) => console.log(m) };

/** Sessions + lobbies + game rooms. Transport-agnostic: `ws.ts` feeds it messages. */
export class Hub {
  readonly sessions: Sessions;
  readonly lobbies = new Map<string, Lobby>();
  private readonly deps: HubDeps;

  constructor(deps: Partial<HubDeps> = {}) {
    this.deps = { ...defaultDeps, ...deps };
    this.sessions = new Sessions(this.deps.now);
  }

  stats(): Record<string, number> {
    let games = 0;
    for (const l of this.lobbies.values()) if (l.room && !l.room.state.result) games++;
    return { sessions: this.sessions.size, lobbies: this.lobbies.size, games };
  }

  // ------------------------------------------------------------------ connection lifecycle

  /** First message on every connection. Returns the session. */
  hello(conn: Conn, name: string, token?: string): Session {
    let s = token ? this.sessions.resume(token) : undefined;
    if (s) {
      if (s.conn && s.conn !== conn) s.conn.close(4000, 'replaced by a newer connection');
      s.name = name || s.name;
    } else s = this.sessions.create(name);
    s.conn = conn;
    s.lastSeen = this.deps.now();
    conn.send({ v: 1, t: 'welcome', playerId: s.id, token: s.token, name: s.name });
    const lobby = s.lobby ? this.lobbies.get(s.lobby) : undefined;
    if (s.lobby && !lobby) s.lobby = null;
    if (lobby) {
      lobby.emptySince = null;
      this.pushLobby(lobby);
      if (lobby.room) lobby.room.playerReconnected(s.id);
    }
    return s;
  }

  disconnected(s: Session, conn: Conn): void {
    if (s.conn !== conn) return; // an old socket closing after a reconnect
    s.conn = null;
    s.lastSeen = this.deps.now();
    const lobby = s.lobby ? this.lobbies.get(s.lobby) : undefined;
    if (!lobby) return;
    if (lobby.room && !lobby.room.state.result) lobby.room.playerDisconnected(s.id);
    if (lobby.players.every((p) => !this.sessions.get(p.id)?.conn)) lobby.emptySince = this.deps.now();
    this.pushLobby(lobby);
  }

  // ------------------------------------------------------------------ messages

  handle(s: Session, msg: ClientMsg): void {
    s.lastSeen = this.deps.now();
    switch (msg.t) {
      case 'hello':
        return; // handled by the transport
      case 'rename':
        s.name = msg.name;
        if (s.lobby) {
          const l = this.lobbies.get(s.lobby);
          if (l) this.pushLobby(l);
        }
        return;
      case 'ping':
        this.send(s, {
          v: 1,
          t: 'pong',
          now: this.deps.now(),
          ...(msg.ts !== undefined ? { ts: msg.ts } : {}),
        });
        return;
      case 'lobby.create':
        return this.create(s, msg.settings ?? {});
      case 'lobby.join':
        return this.join(s, msg.code);
      case 'lobby.leave':
        return this.leave(s, 'left');
      case 'lobby.settings':
        return this.updateSettings(s, msg.patch);
      case 'lobby.ready':
        return this.ready(s, msg.ready);
      case 'lobby.start':
        return this.start(s);
      case 'lobby.list':
        this.send(s, { v: 1, t: 'lobby.list', lobbies: this.publicLobbies() });
        return;
      case 'game.action': {
        const room = this.roomOf(s);
        if (!room) return this.gameError(s, 'no_game', 'You are not in a game.');
        const err = room.handleAction(s.id, msg.expectedVersion, msg.action);
        if (err) this.gameError(s, err.code, err.message);
        return;
      }
      case 'game.resign': {
        const room = this.roomOf(s);
        const side = room?.seatOf(s.id);
        if (!room || side === null || side === undefined)
          return this.gameError(s, 'no_game', 'You are not in a game.');
        const err = room.applyAs(side, { t: 'RESIGN' });
        if (err) this.gameError(s, err.code, err.message);
        return;
      }
      case 'game.draw': {
        const room = this.roomOf(s);
        const side = room?.seatOf(s.id);
        if (!room || side === null || side === undefined)
          return this.gameError(s, 'no_game', 'You are not in a game.');
        const t = msg.op === 'offer' ? 'OFFER_DRAW' : msg.op === 'accept' ? 'ACCEPT_DRAW' : 'DECLINE_DRAW';
        const err = room.applyAs(side, { t });
        if (err) this.gameError(s, err.code, err.message);
        return;
      }
      case 'game.rematch':
        return this.rematch(s);
      case 'game.emote': {
        this.roomOf(s)?.emote(s.id, msg.emote);
        return;
      }
    }
  }

  // ------------------------------------------------------------------ lobby operations

  private newCode(): string {
    for (;;) {
      const bytes = crypto.randomBytes(5);
      let code = '';
      for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
      if (!this.lobbies.has(code)) return code;
    }
  }

  private create(s: Session, settings: Partial<LobbySettings>): void {
    if (s.lobby) this.leave(s, 'left');
    const code = this.newCode();
    const lobby: Lobby = {
      code,
      hostId: s.id,
      settings: normalizeLobbySettings({ ...DEFAULT_LOBBY_SETTINGS, ...settings }),
      players: [{ id: s.id, ready: false }],
      status: 'waiting',
      room: null,
      emptySince: null,
      createdAt: this.deps.now(),
    };
    this.lobbies.set(code, lobby);
    s.lobby = code;
    this.deps.log(`lobby ${code} created`);
    this.pushLobby(lobby);
  }

  private join(s: Session, code: string): void {
    const lobby = this.lobbies.get(code);
    if (!lobby)
      return this.error(
        s,
        'not_found',
        'That lobby does not exist (it may have expired or the server restarted).',
      );
    if (lobby.players.some((p) => p.id === s.id)) {
      s.lobby = code;
      this.pushLobby(lobby);
      lobby.room?.sync(s.id);
      return;
    }
    if (lobby.status !== 'waiting') return this.error(s, 'in_progress', 'That game has already started.');
    if (lobby.players.length >= 2) return this.error(s, 'full', 'That lobby is full.');
    if (s.lobby) this.leave(s, 'left');
    lobby.players.push({ id: s.id, ready: false });
    lobby.emptySince = null;
    s.lobby = code;
    this.pushLobby(lobby);
  }

  leave(s: Session, reason: string): void {
    const lobby = s.lobby ? this.lobbies.get(s.lobby) : undefined;
    s.lobby = null;
    if (!lobby) return;
    const room = lobby.room;
    if (room && !room.state.result) {
      const side = room.seatOf(s.id);
      if (side !== null) room.applyAs(side, { t: 'RESIGN' });
    }
    lobby.players = lobby.players.filter((p) => p.id !== s.id);
    this.send(s, { v: 1, t: 'lobby.left', reason });
    if (lobby.players.length === 0) {
      lobby.room?.dispose();
      this.lobbies.delete(lobby.code);
      this.deps.log(`lobby ${lobby.code} closed`);
      return;
    }
    if (lobby.hostId === s.id) lobby.hostId = lobby.players[0]!.id;
    if (lobby.status !== 'playing') {
      // A finished game's room stays readable for the remaining player; a new opponent resets it.
      lobby.status = 'waiting';
      lobby.room?.dispose();
      lobby.room = null;
      for (const p of lobby.players) p.ready = false;
    }
    this.pushLobby(lobby);
  }

  private updateSettings(s: Session, patch: Partial<LobbySettings>): void {
    const lobby = this.lobbyOf(s);
    if (!lobby) return this.error(s, 'no_lobby', 'You are not in a lobby.');
    if (lobby.hostId !== s.id) return this.error(s, 'not_host', 'Only the host can change settings.');
    if (lobby.status !== 'waiting') return this.error(s, 'in_progress', 'The game has started.');
    lobby.settings = normalizeLobbySettings({ ...lobby.settings, ...patch });
    for (const p of lobby.players) p.ready = false;
    this.pushLobby(lobby);
  }

  private ready(s: Session, ready: boolean): void {
    const lobby = this.lobbyOf(s);
    if (!lobby) return this.error(s, 'no_lobby', 'You are not in a lobby.');
    const p = lobby.players.find((x) => x.id === s.id);
    if (p) p.ready = ready;
    this.pushLobby(lobby);
  }

  private start(s: Session): void {
    const lobby = this.lobbyOf(s);
    if (!lobby) return this.error(s, 'no_lobby', 'You are not in a lobby.');
    if (lobby.hostId !== s.id) return this.error(s, 'not_host', 'Only the host can start the game.');
    if (lobby.status !== 'waiting') return this.error(s, 'in_progress', 'The game has already started.');
    if (lobby.players.length !== 2) return this.error(s, 'need_two', 'Waiting for an opponent.');
    if (!lobby.players.every((p) => p.ready))
      return this.error(s, 'not_ready', 'Both players must be ready.');
    const host = lobby.hostId;
    const guest = lobby.players.find((p) => p.id !== host)!.id;
    const c = lobby.settings.color;
    const hostWhite = c === 'white' ? true : c === 'black' ? false : crypto.randomInt(2) === 0;
    this.startRoom(lobby, hostWhite ? [host, guest] : [guest, host]);
  }

  private startRoom(lobby: Lobby, seats: [string, string]): void {
    lobby.room?.dispose();
    const names: [string, string] = [this.nameOf(seats[0]), this.nameOf(seats[1])];
    lobby.room = new GameRoom(lobby.code, lobby.settings, seats, names, {
      send: (pid, msg) => {
        const sess = this.sessions.get(pid);
        if (sess) this.send(sess, msg);
      },
      now: this.deps.now,
      setTimer: this.deps.setTimer,
      onGameOver: () => {
        lobby.status = 'finished';
        this.pushLobby(lobby);
        this.deps.log(`game ${lobby.code} over: ${JSON.stringify(lobby.room?.state.result)}`);
      },
    });
    lobby.status = 'playing';
    for (const p of lobby.players) p.ready = false;
    this.deps.log(`game ${lobby.code} started (${lobby.settings.mode})`);
    this.pushLobby(lobby);
    for (const pid of seats) lobby.room.sync(pid);
    // A seat that is offline right now starts its disconnect clock immediately.
    for (const pid of seats) if (!this.sessions.get(pid)?.conn) lobby.room.playerDisconnected(pid);
  }

  private rematch(s: Session): void {
    const lobby = this.lobbyOf(s);
    const room = lobby?.room;
    if (!lobby || !room) return this.gameError(s, 'no_game', 'You are not in a game.');
    if (!room.state.result) return this.gameError(s, 'not_over', 'The game is still running.');
    const side = room.seatOf(s.id);
    if (side === null) return;
    if (lobby.players.length < 2) return this.gameError(s, 'opponent_left', 'Your opponent has left.');
    room.rematchVotes.add(side);
    if (room.rematchVotes.size === 2) {
      this.startRoom(lobby, [room.seats[1], room.seats[0]]); // colours swap
      return;
    }
    for (const sd of [0, 1] as const) room.sync(room.seats[sd]);
  }

  // ------------------------------------------------------------------ helpers

  private lobbyOf(s: Session): Lobby | undefined {
    return s.lobby ? this.lobbies.get(s.lobby) : undefined;
  }

  private roomOf(s: Session): GameRoom | null {
    return this.lobbyOf(s)?.room ?? null;
  }

  private nameOf(id: string): string {
    return this.sessions.get(id)?.name ?? 'Player';
  }

  private send(s: Session, msg: ServerMsg): void {
    s.conn?.send(msg);
  }

  private error(s: Session, code: string, message: string): void {
    this.send(s, { v: 1, t: 'error', code, message });
  }

  private gameError(s: Session, code: string, message: string): void {
    this.send(s, { v: 1, t: 'game.error', code, message });
  }

  lobbyView(lobby: Lobby, you: string): LobbyView {
    return {
      code: lobby.code,
      settings: { ...lobby.settings },
      status: lobby.status,
      you,
      players: lobby.players.map((p) => {
        const sess = this.sessions.get(p.id);
        return {
          id: p.id,
          name: sess?.name ?? 'Player',
          ready: p.ready,
          connected: !!sess?.conn,
          host: p.id === lobby.hostId,
        };
      }),
    };
  }

  private pushLobby(lobby: Lobby): void {
    for (const p of lobby.players) {
      const sess = this.sessions.get(p.id);
      if (sess) this.send(sess, { v: 1, t: 'lobby.state', lobby: this.lobbyView(lobby, p.id) });
    }
  }

  publicLobbies(): PublicLobby[] {
    const out: PublicLobby[] = [];
    for (const l of this.lobbies.values()) {
      if (!l.settings.public || l.status !== 'waiting' || l.players.length !== 1) continue;
      const host = this.sessions.get(l.hostId);
      if (!host?.conn) continue;
      out.push({ code: l.code, host: host.name, mode: l.settings.mode, timer: l.settings.timer, players: 1 });
    }
    return out.sort((a, b) => a.code.localeCompare(b.code)).slice(0, 30);
  }

  /** Lobbies are GC'd 15 min after emptying; offline idle sessions after an hour (§9). */
  gc(): void {
    const t = this.deps.now();
    for (const l of [...this.lobbies.values()]) {
      if (l.emptySince !== null && t - l.emptySince >= LIMITS.lobbyGcMs) {
        l.room?.dispose();
        for (const p of l.players) {
          const sess = this.sessions.get(p.id);
          if (sess?.lobby === l.code) sess.lobby = null;
        }
        this.lobbies.delete(l.code);
        this.deps.log(`lobby ${l.code} garbage-collected`);
      }
    }
    this.sessions.gc(LIMITS.sessionGcMs);
  }

  /** Seat lookup for tests. */
  seatOf(code: string, playerId: string): Side | null {
    return this.lobbies.get(code)?.room?.seatOf(playerId) ?? null;
  }
}
