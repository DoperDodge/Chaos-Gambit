/** Board ops (§7.5). Every op enforces king immunity unless told otherwise. */
import {
  chebyshev,
  deletePiece,
  fileOf,
  inBounds,
  liftPiece,
  placePiece,
  rankOf,
  relocate,
  sqAt,
} from '../board.js';
import { recordLoss } from '../moves.js';
import { guardBlocks } from '../mythic.js';
import type { Ctx } from '../registry.js';
import { NO_LAND, STEP_BLOCK } from '../terrain.js';
import { terrainFor } from '../movegen.js';
import type { GameState, Json, Piece, PieceType, Side, TickUnit } from '../types.js';
import { addStatus, hasStatus, removeStatus } from './status.js';

export type DestroyCause =
  | 'card'
  | 'trap'
  | 'hazard'
  | 'timer'
  | 'occupancy'
  | 'sacrifice'
  | 'realm'
  | 'parry';

/** Causes that Shield does not stop (§8.4: timers, occupancy kills, sacrifices). */
const IGNORES_SHIELD = new Set<DestroyCause>(['timer', 'occupancy', 'sacrifice', 'realm']);

/** Is the piece protected by Shield right now (status, Sanctum or a Standard Bearer aura)? */
export function isShielded(ctx: { s: GameState }, p: Piece): boolean {
  if (p.type === 'K' || p.sq < 0) return false;
  if (hasStatus(p, 'shielded') || hasStatus(p, 'sanctum')) return true;
  if (hasStatus(p, 'marked')) return false; // Marked pieces can't be shielded by an aura
  for (const q of ctx.s.pieces) {
    if (q === p || q.board !== p.board || q.sq < 0 || q.ctrl !== p.ctrl) continue;
    if (hasStatus(q, 'shieldAura') && chebyshev(ctx.s.boards[p.board]!.w, q.sq, p.sq) === 1) return true;
  }
  return false;
}

/** Remove references to a piece that left the game (effects anchored to it, attached traps, ep). */
export function forgetPiece(ctx: Ctx, pid: number): void {
  const s = ctx.s;
  s.effects = s.effects.filter((e) => e.pid !== pid);
  for (const pl of s.players) pl.faceDown = pl.faceDown.filter((fd) => fd.pieceId !== pid);
  if (s.ep?.pid === pid) s.ep = null;
}

export function destroyPiece(
  ctx: Ctx,
  p: Piece,
  cause: DestroyCause,
  opts: { src?: string; allowKing?: boolean } = {},
): boolean {
  if (!ctx.s.pieces.includes(p)) return false;
  if (p.type === 'K' && !opts.allowKing) return false;
  if (guardBlocks(ctx, p)) return false;
  if (!IGNORES_SHIELD.has(cause) && isShielded(ctx, p)) {
    if (p.sq >= 0) ctx.log.emit({ t: 'FX', key: 'shieldBlock', board: p.board, sqs: [p.sq], pid: p.id });
    return false;
  }
  const sq = p.sq;
  const board = p.board;
  deletePiece(ctx.s, p);
  if (!hasStatus(p, 'decoy')) recordLoss(ctx, p, cause === 'sacrifice' ? 'sacrificed' : 'destroyed');
  ctx.log.emit({
    t: 'PIECE_DESTROYED',
    board,
    pid: p.id,
    sq,
    type: p.type,
    color: p.color,
    cause,
    ...(opts.src ? { src: opts.src } : {}),
  });
  forgetPiece(ctx, p.id);
  return true;
}

export function sacrifice(ctx: Ctx, p: Piece, src: string): boolean {
  return destroyPiece(ctx, p, 'sacrifice', { src });
}

/** A decoy or neutral helper disappearing (no captured-list record). */
export function vanish(ctx: Ctx, p: Piece, src?: string): void {
  if (!ctx.s.pieces.includes(p)) return;
  const sq = p.sq;
  deletePiece(ctx.s, p);
  ctx.log.emit({
    t: 'PIECE_DESTROYED',
    board: p.board,
    pid: p.id,
    sq,
    type: p.type,
    color: p.color,
    cause: 'vanish',
    ...(src ? { src } : {}),
  });
  forgetPiece(ctx, p.id);
}

/** Predicate for squares a non-chess displacement may end on: empty, no blocking terrain. */
export function standable(ctx: { s: GameState }, board = 0): (sq: number) => boolean {
  const b = ctx.s.boards[board];
  if (!b) return () => false;
  const terr = board === 0 ? terrainFor(ctx.s, 0).terrain : null;
  return (sq) =>
    sq >= 0 &&
    sq < b.cells.length &&
    b.cells[sq] === 0 &&
    (!terr || (terr[sq]! & (NO_LAND | STEP_BLOCK)) === 0);
}

export function canStandOn(ctx: Ctx, board: number, sq: number): boolean {
  return standable(ctx, board)(sq);
}

/**
 * Move a piece by a card effect (not a chess move). Clears en passant (§4.4) and marks the
 * piece as moved (so a displaced king or rook loses castling). False when a Mythic protection
 * stopped it.
 */
export function displace(
  ctx: Ctx,
  p: Piece,
  to: number,
  how: 'push' | 'teleport' | 'step',
  src?: string,
): boolean {
  const from = p.sq;
  if (from === to) return false;
  if (guardBlocks(ctx, p)) return false;
  relocate(ctx.s, p, to);
  p.moved = true;
  ctx.s.ep = null;
  if (how === 'teleport')
    ctx.log.emit({ t: 'PIECE_TELEPORTED', board: p.board, pid: p.id, from, to, ...(src ? { src } : {}) });
  else ctx.log.emit({ t: 'PIECE_PUSHED', board: p.board, pid: p.id, from, to, ...(src ? { src } : {}) });
  afterDisplace(ctx, p);
  return true;
}

/** Listeners for pieces moved by card effects (Sanctum leaving, etc.). Filled by card modules. */
export const DISPLACE_LISTENERS: ((ctx: Ctx, p: Piece) => void)[] = [];
function afterDisplace(ctx: Ctx, p: Piece): void {
  for (const f of DISPLACE_LISTENERS) f(ctx, p);
}

/**
 * Push `p` up to `n` squares in direction (df, dr) while the next square is free and standable.
 * Returns how many squares it moved.
 */
export function push(ctx: Ctx, p: Piece, df: number, dr: number, n: number, src?: string): number {
  if (p.type === 'K' || p.sq < 0) return 0;
  const b = ctx.s.boards[p.board]!;
  const ok = standable(ctx, p.board);
  let f = fileOf(b.w, p.sq);
  let r = rankOf(b.w, p.sq);
  let moved = 0;
  let target = p.sq;
  for (let i = 0; i < n; i++) {
    const nf = f + df;
    const nr = r + dr;
    if (!inBounds(b, nf, nr)) break;
    const s2 = sqAt(b.w, nf, nr);
    if (!ok(s2)) break;
    f = nf;
    r = nr;
    target = s2;
    moved++;
  }
  return moved && displace(ctx, p, target, 'push', src) ? moved : 0;
}

export function swapPieces(ctx: Ctx, a: Piece, b: Piece, src?: string): boolean {
  if (a.board !== b.board || a.sq < 0 || b.sq < 0) return false;
  if (guardBlocks(ctx, a) || guardBlocks(ctx, b)) return false;
  const s = ctx.s;
  const board = s.boards[a.board]!;
  const sa = a.sq;
  const sb = b.sq;
  board.cells[sa] = b.id;
  board.cells[sb] = a.id;
  a.sq = sb;
  b.sq = sa;
  a.moved = true;
  b.moved = true;
  s.ep = null;
  ctx.log.emit({
    t: 'PIECE_SWAPPED',
    board: a.board,
    a: a.id,
    b: b.id,
    aTo: sb,
    bTo: sa,
    ...(src ? { src } : {}),
  });
  afterDisplace(ctx, a);
  afterDisplace(ctx, b);
  return true;
}

export function spawnPiece(
  ctx: Ctx,
  type: PieceType,
  color: Side,
  sq: number,
  opts: { board?: number; src?: string; frozen?: number; ctrl?: Side | 2; noPromote?: boolean } = {},
): Piece {
  const s = ctx.s;
  const board = opts.board ?? 0;
  const p: Piece = {
    id: s.nextId++,
    type,
    baseType: type,
    color,
    ctrl: opts.ctrl ?? color,
    board,
    sq: -1,
    moved: type !== 'P',
    origin: sq,
    st: [],
    ...(opts.noPromote ? { noPromote: true } : {}),
    ...(opts.src ? { spawnedBy: opts.src } : {}),
  };
  s.pieces.push(p);
  placePiece(s, p, board, sq);
  ctx.log.emit({
    t: 'PIECE_SPAWNED',
    board,
    pid: p.id,
    sq,
    type,
    color,
    ...(opts.src ? { src: opts.src } : {}),
  });
  if (opts.frozen)
    addStatus(ctx, p, 'frozen', { n: opts.frozen, by: color, ...(opts.src ? { src: opts.src } : {}) });
  return p;
}

/**
 * Change a piece's type. `turns` null = permanent (baseType changes too); otherwise a
 * 'transformed' status reverts it to its pre-transform type on expiry.
 */
export function transform(
  ctx: Ctx,
  p: Piece,
  type: PieceType,
  turns: number | null,
  by: Side,
  src?: string,
  opts: { allowKing?: boolean; tick?: TickUnit } = {},
): boolean {
  if (p.type === 'K' && !opts.allowKing) return false;
  if (guardBlocks(ctx, p)) return false;
  const from = p.type;
  if (turns === null) {
    removeStatus(ctx, p, (st) => st.k === 'transformed', 'replaced');
    p.type = type;
    p.baseType = type;
  } else {
    const prev = p.st.find((st) => st.k === 'transformed');
    const revertTo = (prev?.v as PieceType | undefined) ?? from;
    removeStatus(ctx, p, (st) => st.k === 'transformed', 'replaced', true);
    p.type = type;
    addStatus(ctx, p, 'transformed', {
      n: turns,
      tick: opts.tick ?? 'po',
      by,
      v: revertTo,
      ...(src ? { src } : {}),
    });
  }
  if (p.sq >= 0)
    ctx.log.emit({
      t: 'PIECE_TRANSFORMED',
      board: p.board,
      pid: p.id,
      sq: p.sq,
      from,
      to: type,
      ...(src ? { src } : {}),
    });
  return true;
}

/** Give control of `p` to `side`. `turns` null = permanent (ownership changes too). */
export function setController(
  ctx: Ctx,
  p: Piece,
  side: Side,
  turns: number | null,
  by: Side,
  src?: string,
): boolean {
  if (p.type === 'K') return false;
  if (guardBlocks(ctx, p)) return false;
  if (turns === null) {
    removeStatus(ctx, p, (st) => st.k === 'controlled', 'replaced', true);
    p.ctrl = side;
    p.color = side;
  } else {
    const prev = p.st.find((st) => st.k === 'controlled');
    const orig = (prev?.v as Side | undefined) ?? (p.ctrl as Side);
    removeStatus(ctx, p, (st) => st.k === 'controlled', 'replaced', true);
    p.ctrl = side;
    addStatus(ctx, p, 'controlled', { n: turns, tick: 'own', by, v: orig, ...(src ? { src } : {}) });
  }
  if (ctx.s.ep?.pid === p.id) ctx.s.ep = null;
  ctx.log.emit({ t: 'PIECE_CONTROL', board: p.board, pid: p.id, ctrl: p.ctrl, ...(src ? { src } : {}) });
  return true;
}

export type ReturnMode = 'square' | 'firstTwoRanks' | 'backRank';

/** Off-board storage with a timed return (Banish, Oubliette, Pocket Dimension). */
export function banish(
  ctx: Ctx,
  p: Piece,
  turns: number,
  by: Side,
  src: string,
  mode: ReturnMode = 'square',
  tick: TickUnit = 'own',
): boolean {
  if (p.type === 'K' || p.sq < 0) return false;
  if (guardBlocks(ctx, p)) return false;
  const sq = p.sq;
  liftPiece(ctx.s, p);
  if (ctx.s.ep?.pid === p.id) ctx.s.ep = null;
  const v: Json = { sq, mode };
  addStatus(ctx, p, 'banished', { n: turns, tick, by, src, v, force: true });
  ctx.log.emit({ t: 'PIECE_BANISHED', board: p.board, pid: p.id, sq, turns, src });
  return true;
}

/** Nearest standable empty square to `sq` (Chebyshev rings, ties broken by square index). */
export function nearestEmpty(
  ctx: Ctx,
  board: number,
  sq: number,
  filter?: (s: number) => boolean,
): number | null {
  const b = ctx.s.boards[board]!;
  const ok = standable(ctx, board);
  let best: number | null = null;
  let bestD = Infinity;
  for (let s2 = 0; s2 < b.cells.length; s2++) {
    if (!ok(s2) || (filter && !filter(s2))) continue;
    const d = chebyshev(b.w, sq, s2) * 100 + Math.abs(fileOf(b.w, sq) - fileOf(b.w, s2));
    if (d < bestD) {
      bestD = d;
      best = s2;
    }
  }
  return best;
}

/** Empty standable squares on a side's first `n` ranks of the main board. */
export function emptyInFirstRanks(ctx: { s: GameState }, side: Side, n: number): number[] {
  const out: number[] = [];
  const b = ctx.s.boards[0]!;
  const ok = standable(ctx, 0);
  for (let sq = 0; sq < b.cells.length; sq++) {
    const r = rankOf(b.w, sq);
    const rel = side === 0 ? r : b.h - 1 - r;
    if (rel < n && ok(sq)) out.push(sq);
  }
  return out;
}

export { hasStatus };
