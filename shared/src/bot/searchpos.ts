/**
 * A movegen `Position` plus what the search needs on top: side to move, a Zobrist hash, the
 * tapered material + piece-square score kept up to date move by move, and stacks to take moves
 * back. Card modifiers (statuses, terrain, rules) come with the Position and stay fixed during a
 * search; the search only moves pieces.
 */
import { fnv1a64 } from '../engine/hash.js';
import { rngFromSeed, rngNext } from '../engine/rng.js';
import {
  buildPosition,
  genPseudo,
  inCheck,
  makeMove,
  unmakeMove,
  type DashGen,
  type PPiece,
  type Position,
  type Undo,
} from '../engine/movegen.js';
import type { GameState, Move, Side } from '../engine/types.js';
import { EG_TABLE, EG_VALUE, MG_TABLE, MG_VALUE, NTYPES, PHASE_INC, TYPE_INDEX } from './tables.js';

const MAX_PLY = 128;

// Zobrist keys (fixed seed, two 32-bit halves): piece (ctrl 0..2, NTYPES types, 64 squares), an
// unmoved king/rook on a square (castling rights), en passant square, side to move.
const KEY_RNG = rngFromSeed([0x43484153, 0x47414d42, 0x49540001, 0x426f7421]);
const rand32 = () => rngNext(KEY_RNG) | 0;
const PIECE_LO = Int32Array.from({ length: 3 * NTYPES * 64 }, rand32);
const PIECE_HI = Int32Array.from({ length: 3 * NTYPES * 64 }, rand32);
const UNMOVED_LO = Int32Array.from({ length: 64 }, rand32);
const UNMOVED_HI = Int32Array.from({ length: 64 }, rand32);
const EP_LO = Int32Array.from({ length: 64 }, rand32);
const EP_HI = Int32Array.from({ length: 64 }, rand32);
const SIDE_LO = rand32();
const SIDE_HI = rand32();

/** Hash of everything besides piece placement that changes how pieces move (see SearchPos). */
export function contextKey(s: GameState, board: number): [number, number] {
  const parts: string[] = [
    String(board),
    s.players[0].noCastle ? '1' : '0',
    s.players[1].noCastle ? '1' : '0',
  ];
  for (const p of s.pieces)
    if (p.st.length && p.sq >= 0) parts.push(`${p.id}:${p.st.map((x) => x.k + x.n).join(',')}`);
  for (const e of s.effects) parts.push(`${e.k}:${e.n}:${e.owner}:${(e.sqs ?? []).join('.')}`);
  if (parts.length === 3) return [0, 0];
  const h = fnv1a64(parts.join('|'));
  return [parseInt(h.slice(0, 8), 16) | 0, parseInt(h.slice(8), 16) | 0];
}

export class SearchPos {
  readonly pos: Position;
  stm: Side;
  /** 8x8 board: piece-square tables apply (realm boards use material only). */
  readonly std: boolean;
  lo = 0;
  hi = 0;
  /** Pawn-only hash (pawn structure cache). */
  plo = 0;
  mg: [number, number] = [0, 0];
  eg: [number, number] = [0, 0];
  phase = 0;
  /** Plies since a capture or pawn move (50-move rule, repetition window). */
  halfmove: number;
  ply = 0;

  private readonly undos: (Undo | null)[] = new Array<Undo | null>(MAX_PLY).fill(null);
  private readonly moves: (Move | null)[] = new Array<Move | null>(MAX_PLY).fill(null);
  private readonly sLo = new Int32Array(MAX_PLY + 1);
  private readonly sHi = new Int32Array(MAX_PLY + 1);
  private readonly sPlo = new Int32Array(MAX_PLY + 1);
  private readonly sMg0 = new Int32Array(MAX_PLY + 1);
  private readonly sMg1 = new Int32Array(MAX_PLY + 1);
  private readonly sEg0 = new Int32Array(MAX_PLY + 1);
  private readonly sEg1 = new Int32Array(MAX_PLY + 1);
  private readonly sPhase = new Int32Array(MAX_PLY + 1);
  private readonly sHalf = new Int32Array(MAX_PLY + 1);

  /**
   * `context` folds the card modifiers (statuses, zones, terrain) into the hash, so a
   * transposition table shared between searches never mixes up positions whose pieces stand on
   * the same squares but move differently.
   */
  constructor(pos: Position, stm: Side, halfmove = 0, context: readonly [number, number] = [0, 0]) {
    this.pos = pos;
    this.stm = stm;
    this.std = pos.w === 8 && pos.h === 8;
    this.halfmove = halfmove;
    this.lo = context[0] | 0;
    this.hi = context[1] | 0;
    for (const p of pos.pieces) if (p.sq >= 0) this.toggle(p, 1);
    if (pos.ep) this.xorEp(pos.ep.sq);
    if (stm === 1) this.xorSide();
  }

  static fromState(s: GameState, board = 0, stm?: Side): SearchPos {
    const side = stm ?? (board !== 0 && s.realm ? s.realm.toMove : s.turn.side);
    return new SearchPos(
      buildPosition(s, board),
      side,
      board === 0 ? s.turn.noProgress : 0,
      contextKey(s, board),
    );
  }

  private xorSide(): void {
    this.lo ^= SIDE_LO;
    this.hi ^= SIDE_HI;
  }

  private xorEp(sq: number): void {
    this.lo ^= EP_LO[sq]!;
    this.hi ^= EP_HI[sq]!;
  }

  /** Add (+1) or remove (-1) a piece's contribution at its current square. */
  private toggle(p: PPiece, sign: 1 | -1): void {
    const sq = p.sq;
    if (sq < 0) return;
    const t = TYPE_INDEX[p.type];
    const c = p.ctrl;
    const k = ((c * NTYPES + t) << 6) | sq;
    this.lo ^= PIECE_LO[k]!;
    this.hi ^= PIECE_HI[k]!;
    if (!p.moved && (t === 5 || t === 3)) {
      this.lo ^= UNMOVED_LO[sq]!;
      this.hi ^= UNMOVED_HI[sq]!;
    }
    if (t === 0) this.plo ^= PIECE_LO[k]!;
    if (c === 2) return;
    if (this.std) {
      this.mg[c] += sign * MG_TABLE[k]!;
      this.eg[c] += sign * EG_TABLE[k]!;
    } else {
      this.mg[c] += sign * MG_VALUE[t]!;
      this.eg[c] += sign * EG_VALUE[t]!;
    }
    this.phase += sign * PHASE_INC[t]!;
  }

  private save(): void {
    const i = this.ply;
    this.sLo[i] = this.lo;
    this.sHi[i] = this.hi;
    this.sPlo[i] = this.plo;
    this.sMg0[i] = this.mg[0];
    this.sMg1[i] = this.mg[1];
    this.sEg0[i] = this.eg[0];
    this.sEg1[i] = this.eg[1];
    this.sPhase[i] = this.phase;
    this.sHalf[i] = this.halfmove;
  }

  private restore(): void {
    const i = this.ply;
    this.lo = this.sLo[i]!;
    this.hi = this.sHi[i]!;
    this.plo = this.sPlo[i]!;
    this.mg[0] = this.sMg0[i]!;
    this.mg[1] = this.sMg1[i]!;
    this.eg[0] = this.sEg0[i]!;
    this.eg[1] = this.sEg1[i]!;
    this.phase = this.sPhase[i]!;
    this.halfmove = this.sHalf[i]!;
  }

  /**
   * Play `m` for the side to move. Returns false (and leaves the position unchanged) when the
   * move would leave that side in check.
   */
  make(m: Move): boolean {
    const pos = this.pos;
    const mover = pos.cells[m.from]!;
    const cap = m.cap !== undefined && !m.parry ? pos.cells[m.capSq ?? m.to] : null;
    // a No Limits dash can also strike on its first step (M10)
    const cap1 = m.cap1 !== undefined ? pos.cells[m.path![0]!] : null;
    const rook = m.castle ? pos.cells[m.castle.rfrom] : null;
    this.save();
    this.toggle(mover, -1);
    if (cap) this.toggle(cap, -1);
    if (cap1) this.toggle(cap1, -1);
    if (rook) this.toggle(rook, -1);
    if (pos.ep) this.xorEp(pos.ep.sq);
    const u = makeMove(pos, m);
    if (inCheck(pos, this.stm)) {
      unmakeMove(pos, m, u);
      this.restore();
      return false;
    }
    this.toggle(mover, 1);
    if (rook) this.toggle(rook, 1);
    if (pos.ep) this.xorEp(pos.ep.sq);
    this.xorSide();
    this.halfmove = cap || cap1 || mover.type === 'P' || m.promo ? 0 : this.halfmove + 1;
    this.undos[this.ply] = u;
    this.moves[this.ply] = m;
    this.ply++;
    this.stm = this.stm === 0 ? 1 : 0;
    return true;
  }

  unmake(): void {
    this.ply--;
    const m = this.moves[this.ply]!;
    unmakeMove(this.pos, m, this.undos[this.ply]!);
    this.restore();
    this.stm = this.stm === 0 ? 1 : 0;
  }

  /** Pass the move (null-move pruning). */
  makeNull(): void {
    this.save();
    if (this.pos.ep) {
      this.xorEp(this.pos.ep.sq);
      this.undos[this.ply] = {
        cap: null,
        ep: this.pos.ep,
        moved: false,
        type: 'P',
        rook: null,
        rookMoved: false,
      };
      this.pos.ep = null;
    } else {
      this.undos[this.ply] = null;
    }
    this.moves[this.ply] = null;
    this.xorSide();
    this.halfmove++;
    this.ply++;
    this.stm = this.stm === 0 ? 1 : 0;
  }

  unmakeNull(): void {
    this.ply--;
    const u = this.undos[this.ply];
    if (u) this.pos.ep = u.ep;
    this.restore();
    this.stm = this.stm === 0 ? 1 : 0;
  }

  inCheck(): boolean {
    return inCheck(this.pos, this.stm);
  }

  /** Pseudo-legal moves; `dashes` narrows No Limits dashes to strikes (the capture search). */
  pseudo(dashes: DashGen = 'all'): Move[] {
    return genPseudo(this.pos, this.stm, dashes);
  }

  /** Same position earlier on this search path (inside the 50-move window). */
  repeated(): boolean {
    const stop = Math.max(0, this.ply - this.halfmove);
    for (let i = this.ply - 2; i >= stop; i -= 2)
      if (this.sLo[i] === this.lo && this.sHi[i] === this.hi) return true;
    return false;
  }

  /** Non-pawn material of `side` (null-move safety: no zugzwang-prone pawn endings). */
  hasPieces(side: Side): boolean {
    for (const p of this.pos.pieces)
      if (p.sq >= 0 && p.ctrl === side && p.type !== 'P' && p.type !== 'K') return true;
    return false;
  }
}
