/**
 * Code registries the engine consults by key. State only stores keys (effect kind, prompt kind,
 * card id); behaviour lives here, filled at import time by `effects.ts` and the card catalog.
 * The engine core never imports card modules directly (avoids import cycles).
 */
import type { EventLog } from './events.js';
import type { EffectSource } from './mythic.js';
import type { GameState, Move, Piece, Side } from './types.js';

export interface Ctx {
  s: GameState;
  log: EventLog;
  /** True while simulating (rescue search, previews): skip expensive or irrelevant work. */
  sim?: boolean;
  /**
   * Simulating with public information only (legal-move filters): hidden cards (traps,
   * interceptors, attached triggers) and move listeners must not fire, or the result would leak.
   */
  visibleOnly?: boolean;
  /**
   * The card effect being resolved (card play, trap, zone, timer): who it belongs to and its
   * class. Ops use it for the Mythic protections (Warded, Bounce, Parry).
   */
  by?: EffectSource;
}

/** Hooks the card layer installs. Every member is optional; pure chess needs none. */
export interface CardSystem {
  /** Start of a player's turn after bookkeeping: wheel spins, redraw tokens. */
  onTurnStart?(ctx: Ctx, side: Side): void;
  /** Can any held card / primed activation give `side` a legal move (and out of check)? */
  rescuePossible?(s: GameState, side: Side, kind: 'mate' | 'stalemate'): boolean;
}

export interface MoveInfo {
  captured: boolean;
  extra: boolean;
  /** The piece that was captured (already off the board). */
  victim?: Piece;
  capSq?: number;
  /** A No Limits dash's first-step victim and its square (M10). */
  victim1?: Piece;
  capSq1?: number;
}

export interface MoveHooks {
  /**
   * Before a capture resolves. Return 'reverse' (capture cancelled, capturer destroyed,
   * victim stays), 'negate' (capture cancelled, capturer stays on its square, turn spent),
   * or undefined for a normal capture.
   */
  beforeCapture?(ctx: Ctx, capturer: Piece, victim: Piece, m: Move): 'reverse' | 'negate' | undefined;
  /** After a capture (attached traps, Soulbound...); a capturing piece has already landed. */
  afterCapture?(ctx: Ctx, capturer: Piece | null, victim: Piece, sq: number, board: number): void;
  /** After any chess move resolved (zones onLand, traps, haste, sentinel...). */
  afterMove?(ctx: Ctx, mover: Piece, m: Move, info: MoveInfo): void;
  /** End-of-turn processing for `side` before durations tick (occupancy, permafrost...). */
  turnEnd?(ctx: Ctx, side: Side): void;
  /** Duration ticking for `side` (statuses, effects, set/primed cards...). */
  tick?(ctx: Ctx, side: Side): void;
  /** Round boundary (after Black's turn when play passes to White). */
  roundEnd?(ctx: Ctx): void;
  /** Start of `side`'s turn, before the wheel (Meteor Strike, Necromancy...). */
  turnStart?(ctx: Ctx, side: Side): void;
  /** Extra constraints on the legal move list for the side to move (Compulsion, Provoke). */
  filterMoves?(s: GameState, side: Side, moves: Move[]): Move[];
}

export const SYSTEM: { cards: CardSystem; moves: MoveHooks } = { cards: {}, moves: {} };

export function installCardSystem(cards: CardSystem, moves: MoveHooks): void {
  SYSTEM.cards = cards;
  SYSTEM.moves = moves;
}
