/**
 * Decision clocks (§2 #18) as a pure plan: whose clock runs, for which decision, for how long, and
 * what happens when it runs out. The server arms real timers from it; local and bot games run the
 * same plan in the browser, so a timed mode (Blitz) plays the same everywhere.
 */
import type { Action } from './actions.js';
import { phaseOf } from './state.js';
import type { GameState, Side } from './types.js';

export const CLOCK_LIMITS = {
  /** Swap/Decline when the wheel lands with a full hand (timed games). */
  wheelChoiceMs: 20_000,
  /** The wheel animation at turn start doesn't eat into the move clock. */
  wheelAnimGraceMs: 3_500,
  lastChanceMinMs: 60_000,
  promptMs: 30_000,
} as const;

export type ClockKind = 'move' | 'wheel' | 'realm' | 'lastChance' | 'prompt';

export interface ClockPlan {
  /** Same key = same decision: a clock that is already running keeps running. */
  key: string;
  side: Side;
  kind: ClockKind;
  /** null = this decision is untimed. */
  ms: number | null;
  /** What running out of time does. */
  expire: { actor: Side | 'system'; action: Action };
}

export interface ClockOptions {
  /** Prompts and Last Chance are timed even without a move timer (online: nobody can stall a game). */
  antiStall?: boolean;
}

/** The wheel spins at the start of this turn (its animation gets a grace period). */
export function wheelSpunThisTurn(s: GameState): boolean {
  return s.config.cards && s.config.wheelEvery > 0 && s.turn.ownTurn[s.turn.side] % s.config.wheelEvery === 0;
}

export function clockPlan(s: GameState, opts: ClockOptions = {}): ClockPlan | null {
  if (s.result) return null;
  const ph = phaseOf(s);
  const perMove = s.config.timer * 1000;
  let side: Side;
  let kind: ClockKind;
  let ms: number | null;
  let expire: ClockPlan['expire'];
  if (ph === 'prompt') {
    side = s.prompt!.side;
    kind = 'prompt';
    ms = perMove || opts.antiStall ? CLOCK_LIMITS.promptMs : null;
    expire = { actor: side, action: { t: 'PROMPT_RESPONSE', picks: null } };
  } else if (ph === 'wheel') {
    side = s.turn.side;
    kind = 'wheel';
    ms = perMove ? CLOCK_LIMITS.wheelChoiceMs + CLOCK_LIMITS.wheelAnimGraceMs : null;
    expire = { actor: side, action: { t: 'WHEEL_CHOICE', choice: 'decline' } };
  } else if (ph === 'realm') {
    side = s.realm!.toMove;
    kind = 'realm';
    ms = perMove || null;
    expire = { actor: 'system', action: { t: 'TIMEOUT', side } };
  } else if (s.turn.lastChance) {
    side = s.turn.side;
    kind = 'lastChance';
    ms = perMove || opts.antiStall ? Math.max(CLOCK_LIMITS.lastChanceMinMs, perMove) : null;
    expire = { actor: side, action: { t: 'END_LAST_CHANCE' } };
  } else {
    side = s.turn.side;
    kind = 'move';
    ms = perMove || null;
    expire = { actor: 'system', action: { t: 'TIMEOUT', side } };
  }
  const realmKey = s.realm ? `${s.realm.casterTurnsTaken}.${s.realm.toMove}` : '';
  const key = `${kind}:${side}:${s.turn.seq}:${realmKey}:${s.prompt?.id ?? ''}`;
  if (ms !== null && kind === 'move' && wheelSpunThisTurn(s)) ms += CLOCK_LIMITS.wheelAnimGraceMs;
  return { key, side, kind, ms, expire };
}
