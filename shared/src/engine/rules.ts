import {
  buildPosition,
  dashPathOk,
  genLegal,
  givesCheck,
  hasLegal,
  inCheck,
  type Position,
} from './movegen.js';
import { SYSTEM } from './registry.js';
import { phaseOf } from './state.js';
import type { ExtraMove, GameState, Move, PromoType, Side } from './types.js';

/** Does `m` satisfy extra-move constraint `e`? */
export function extraAllows(pos: Position, e: ExtraMove, m: Move, side: Side): boolean {
  if (e.piece !== undefined && e.piece !== m.pid) return false;
  if (e.noCapture && (m.cap !== undefined || m.cap1 !== undefined)) return false;
  if (e.noCheck && givesCheck(pos, m, side)) return false;
  return true;
}

/**
 * Does `side` have a legal move on the main board? The chess generator plus the rules filter, so
 * a move that a visible zone would undo into self-check (a block onto your own Retreat Tile, a
 * block onto a portal) does not count (M7: those positions are mate, not a stuck game).
 * Compulsion / Provoke-style constraints never empty the list, so they don't matter here.
 */
export function hasMainMove(s: GameState, side: Side, pos: Position = buildPosition(s, 0)): boolean {
  if (!hasLegal(pos, side)) return false;
  const filter = SYSTEM.moves.filterMoves;
  return !filter || filter(s, side, genLegal(pos, side)).length > 0;
}

/**
 * The authoritative legal move list for `side` right now (empty when it is not their move).
 * Main board: modifier-aware legal moves, then card constraints (Compulsion, Provoke), then the
 * extra-move constraints when the main move was already made. Realm: plain moves on the realm
 * board for the side to move there.
 */
export function legalMovesFor(s: GameState, side: Side): Move[] {
  const ph = phaseOf(s);
  if (ph === 'realm') {
    const r = s.realm!;
    if (r.toMove !== side) return [];
    return genLegal(buildPosition(s, r.board), side);
  }
  if (ph !== 'main' && ph !== 'extra') return [];
  if (s.turn.side !== side) return [];
  const pos = buildPosition(s, 0);
  let moves = genLegal(pos, side);
  if (SYSTEM.moves.filterMoves) moves = SYSTEM.moves.filterMoves(s, side, moves);
  if (ph === 'extra') {
    const ex = s.turn.extra;
    moves = moves.filter((m) => ex.some((e) => extraAllows(pos, e, m, side)));
  }
  return moves;
}

/** The move a MOVE / REALM_MOVE action names. Dashes are never picked this way (see `findDash`). */
export function findMove(moves: Move[], from: number, to: number, promo?: PromoType): Move | undefined {
  const cands = moves.filter((m) => m.from === from && m.to === to && !m.path);
  if (cands.length === 0) return undefined;
  if (cands.some((m) => m.promo)) return cands.find((m) => m.promo === (promo ?? 'Q'));
  return cands[0];
}

/**
 * The legal dash a DASH action runs (M10). Its path names an outcome (where it stops; what it
 * strikes on the first and on the last step, read from the diagonal steps) that must be a legal
 * move. The player's own path is run when it is a valid way there (`dashPathOk`), else the
 * move's own: the squares it only runs across never change what happens.
 */
export function findDash(
  s: GameState,
  moves: Move[],
  from: number,
  path: readonly number[],
): Move | undefined {
  const n = path.length;
  if (n === 0) return undefined;
  const pos = buildPosition(s, 0);
  const w = pos.w;
  const diag = (a: number, b: number): boolean =>
    Math.abs((a % w) - (b % w)) === 1 && Math.abs(((a / w) | 0) - ((b / w) | 0)) === 1;
  const victim = (sq: number): number | undefined => pos.cells[sq]?.id;
  const to = path[n - 1]!;
  const cap1 = n > 1 && diag(from, path[0]!) ? victim(path[0]!) : undefined;
  const cap = diag(n > 1 ? path[n - 2]! : from, to) ? victim(to) : undefined;
  const m = moves.find((x) => x.path && x.from === from && x.to === to && x.cap1 === cap1 && x.cap === cap);
  if (!m) return undefined;
  return dashPathOk(pos, m, path) ? { ...m, path: [...path] } : m;
}

export function sideInCheck(s: GameState, side: Side): boolean {
  return inCheck(buildPosition(s, 0), side);
}

/**
 * Standard insufficient material on the main board (§2 #17), counting off-board pieces that will
 * return (banished) as material too: K v K, K+minor v K, and bishops-only on one square colour.
 */
export function insufficientMaterial(s: GameState): boolean {
  const others = s.pieces.filter((p) => p.type !== 'K' && p.ctrl !== 2);
  if (others.length === 0) return true;
  if (others.some((p) => p.type !== 'N' && p.type !== 'B')) return false;
  if (others.length === 1) return true;
  if (others.every((p) => p.type === 'B' && p.sq >= 0 && p.board === 0)) {
    const colour = (sq: number) => ((sq % 8) + Math.floor(sq / 8)) % 2;
    const c0 = colour(others[0]!.sq);
    return others.every((p) => colour(p.sq) === c0);
  }
  return false;
}
