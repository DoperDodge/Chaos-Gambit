import crypto from 'node:crypto';
import {
  apply,
  createGame,
  eventsFor,
  makeConfig,
  phaseOf,
  projectFor,
  type Action,
  type ClockView,
  type Emitted,
  type GameMeta,
  type GameState,
  type LobbySettings,
  type LoggedAction,
  type ServerMsg,
  type Side,
} from '@cg/shared';
import { LIMITS } from './limits.js';

export interface Timer {
  cancel(): void;
}

export interface RoomDeps {
  send(playerId: string, msg: ServerMsg): void;
  now(): number;
  setTimer(ms: number, fn: () => void): Timer;
  onGameOver(room: GameRoom): void;
  log?(msg: string): void;
}

export const realTimer = (ms: number, fn: () => void): Timer => {
  const h = setTimeout(fn, ms);
  return { cancel: () => clearTimeout(h) };
};

interface Clock {
  key: string;
  side: Side;
  kind: string;
  deadline: number | null;
  timer: Timer | null;
}

export function randomSeed(): number[] {
  const b = crypto.randomBytes(16);
  return [b.readUInt32LE(0), b.readUInt32LE(4), b.readUInt32LE(8), b.readUInt32LE(12)];
}

/** One authoritative game. The seed and full state never leave this object (§7.9). */
export class GameRoom {
  state: GameState;
  readonly log: LoggedAction[] = [];
  readonly rematchVotes = new Set<Side>();
  private clock: Clock | null = null;
  private gone: [Timer | null, Timer | null] = [null, null];
  private goneDeadline: [number | null, number | null] = [null, null];
  private readonly seed: number[];
  private disposed = false;

  constructor(
    readonly code: string,
    readonly settings: LobbySettings,
    /** playerId per side: [white, black]. */
    readonly seats: [string, string],
    readonly names: [string, string],
    private readonly deps: RoomDeps,
    seed: number[] = randomSeed(),
  ) {
    this.seed = seed;
    const config = makeConfig(settings.mode, {
      timer: settings.timer,
      disableLegendary: settings.disableLegendary,
    });
    this.state = createGame(config, this.seed);
    this.reschedule();
  }

  seatOf(playerId: string): Side | null {
    if (this.seats[0] === playerId) return 0;
    if (this.seats[1] === playerId) return 1;
    return null;
  }

  meta(side: Side): GameMeta {
    return { code: this.code, seat: side, names: [...this.names], rematchVotes: [...this.rematchVotes] };
  }

  /** A client intent. Returns an error message for the sender, or null. */
  handleAction(
    playerId: string,
    expectedVersion: number,
    action: Action,
  ): { code: string; message: string } | null {
    const side = this.seatOf(playerId);
    if (side === null) return { code: 'not_seated', message: 'You are not playing in this game.' };
    if (expectedVersion !== this.state.v) {
      // Double-submit / stale client: resync silently.
      this.sync(playerId);
      return { code: 'stale', message: 'The game moved on; your view was refreshed.' };
    }
    return this.applyAs(side, action);
  }

  /** Apply an action for `actor` and broadcast. */
  applyAs(actor: Side | 'system', action: Action): { code: string; message: string } | null {
    if (this.disposed) return { code: 'gone', message: 'Game closed.' };
    const r = apply(this.state, actor, action);
    if (!r.ok) return { code: r.code, message: r.error };
    this.state = r.state;
    this.log.push({ actor, action });
    if (this.log.length > 5000) this.log.shift();
    this.reschedule();
    this.broadcast(r.events);
    if (this.state.result) this.finish();
    return null;
  }

  private finish(): void {
    this.clearClock();
    for (const s of [0, 1] as const) {
      this.gone[s]?.cancel();
      this.gone[s] = null;
      this.goneDeadline[s] = null;
    }
    for (const side of [0, 1] as const) {
      this.deps.send(this.seats[side], {
        v: 1,
        t: 'game.over',
        result: this.state.result!,
        reveal: projectFor(this.state, side, { reveal: true }),
      });
    }
    this.deps.onGameOver(this);
  }

  private clockView(): ClockView | null {
    const c = this.clock;
    if (!c || c.deadline === null) return null;
    return { side: c.side, kind: c.kind, msLeft: Math.max(0, c.deadline - this.deps.now()) };
  }

  private broadcast(events: Emitted[]): void {
    const clock = this.clockView();
    for (const side of [0, 1] as const) {
      this.deps.send(this.seats[side], {
        v: 1,
        t: 'game.update',
        version: this.state.v,
        view: projectFor(this.state, side),
        events: eventsFor(this.state, side, events),
        clock,
        meta: this.meta(side),
      });
    }
  }

  /** Full resync for one player (connect / reconnect / stale). */
  sync(playerId: string): void {
    const side = this.seatOf(playerId);
    if (side === null) return;
    this.deps.send(playerId, {
      v: 1,
      t: 'game.start',
      meta: this.meta(side),
      view: projectFor(this.state, side),
      clock: this.clockView(),
    });
    const other: Side = side === 0 ? 1 : 0;
    const goneAt = this.goneDeadline[other];
    this.deps.send(playerId, {
      v: 1,
      t: 'game.presence',
      presence: { opponentGoneMs: goneAt === null ? null : Math.max(0, goneAt - this.deps.now()) },
    });
    if (this.state.result) {
      this.deps.send(playerId, {
        v: 1,
        t: 'game.over',
        result: this.state.result,
        reveal: projectFor(this.state, side, { reveal: true }),
      });
    }
  }

  playerDisconnected(playerId: string): void {
    const side = this.seatOf(playerId);
    if (side === null || this.state.result || this.gone[side]) return;
    this.goneDeadline[side] = this.deps.now() + LIMITS.disconnectForfeitMs;
    this.gone[side] = this.deps.setTimer(LIMITS.disconnectForfeitMs, () => {
      this.gone[side] = null;
      this.goneDeadline[side] = null;
      this.applyAs('system', { t: 'FORFEIT', side });
    });
    this.deps.send(this.seats[side === 0 ? 1 : 0], {
      v: 1,
      t: 'game.presence',
      presence: { opponentGoneMs: LIMITS.disconnectForfeitMs },
    });
  }

  playerReconnected(playerId: string): void {
    const side = this.seatOf(playerId);
    if (side === null) return;
    this.gone[side]?.cancel();
    this.gone[side] = null;
    this.goneDeadline[side] = null;
    this.deps.send(this.seats[side === 0 ? 1 : 0], {
      v: 1,
      t: 'game.presence',
      presence: { opponentGoneMs: null },
    });
    this.sync(playerId);
  }

  emote(playerId: string, emote: number): void {
    const side = this.seatOf(playerId);
    if (side === null) return;
    for (const pid of this.seats) this.deps.send(pid, { v: 1, t: 'game.emote', side, emote });
  }

  // ----- clocks (§2 #18): per-move timer, wheel Swap/Decline cap, Last Chance, prompts -----

  private clearClock(): void {
    this.clock?.timer?.cancel();
    this.clock = null;
  }

  private reschedule(): void {
    const s = this.state;
    if (s.result) return this.clearClock();
    const ph = phaseOf(s);
    const perMove = s.config.timer * 1000;
    let side: Side;
    let kind: string;
    let ms: number | null;
    let expire: () => void;
    if (ph === 'prompt') {
      side = s.prompt!.side;
      kind = 'prompt';
      ms = LIMITS.promptMs;
      const sd = side;
      expire = () => void this.applyAs(sd, { t: 'PROMPT_RESPONSE', picks: null });
    } else if (ph === 'wheel') {
      side = s.turn.side;
      kind = 'wheel';
      ms = perMove ? LIMITS.wheelChoiceMs + LIMITS.wheelAnimGraceMs : null;
      const sd = side;
      expire = () => void this.applyAs(sd, { t: 'WHEEL_CHOICE', choice: 'decline' });
    } else if (ph === 'realm') {
      side = s.realm!.toMove;
      kind = 'realm';
      ms = perMove || null;
      const sd = side;
      expire = () => void this.applyAs('system', { t: 'TIMEOUT', side: sd });
    } else if (s.turn.lastChance) {
      side = s.turn.side;
      kind = 'lastChance';
      ms = Math.max(LIMITS.lastChanceMinMs, perMove);
      const sd = side;
      expire = () => void this.applyAs(sd, { t: 'END_LAST_CHANCE' });
    } else {
      side = s.turn.side;
      kind = 'move';
      ms = perMove || null;
      const sd = side;
      expire = () => void this.applyAs('system', { t: 'TIMEOUT', side: sd });
    }
    const key = `${kind}:${side}:${s.turn.seq}:${s.realm ? `${s.realm.casterTurnsTaken}.${s.realm.toMove}` : ''}:${s.prompt?.id ?? ''}`;
    if (this.clock && this.clock.key === key) return; // same decision: the clock keeps running
    this.clearClock();
    if (ms === null) {
      this.clock = { key, side, kind, deadline: null, timer: null };
      return;
    }
    // The wheel animation (~3.2 s) at turn start doesn't eat into the move clock.
    if (kind === 'move' && this.wheelSpunThisTurn()) ms += LIMITS.wheelAnimGraceMs;
    const deadline = this.deps.now() + ms;
    this.clock = { key, side, kind, deadline, timer: this.deps.setTimer(ms, expire) };
  }

  private wheelSpunThisTurn(): boolean {
    const s = this.state;
    return s.config.cards && s.turn.ownTurn[s.turn.side] % s.config.wheelEvery === 0;
  }

  dispose(): void {
    this.disposed = true;
    this.clearClock();
    for (const s of [0, 1] as const) this.gone[s]?.cancel();
  }
}
