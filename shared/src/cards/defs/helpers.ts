/** Small authoring DSL shared by every card definition file. */
import {
  areaSquares,
  fileOf,
  fileSquares,
  getPiece,
  neighbours,
  rankOf,
  rankSquares,
} from '../../engine/board.js';
import type { GameState, Pick, Piece, PieceType, Side } from '../../engine/types.js';
import type { PieceFilter, PlayCtx, ResolveCtx, SquareFilter, TargetSpec } from '../types.js';

type Extra = { prompt?: string; optional?: boolean; role?: 'sacrifice' | 'target' | 'destination' };

/** Target spec builders. */
export const T = {
  own: (filter?: PieceFilter, x: Extra & { allowKing?: boolean } = {}): TargetSpec => ({
    kind: 'ownPiece',
    ...(filter ? { filter } : {}),
    ...x,
  }),
  enemy: (filter?: PieceFilter, x: Extra & { allowKing?: boolean } = {}): TargetSpec => ({
    kind: 'enemyPiece',
    ...(filter ? { filter } : {}),
    ...x,
  }),
  any: (filter?: PieceFilter, x: Extra & { allowKing?: boolean } = {}): TargetSpec => ({
    kind: 'anyPiece',
    ...(filter ? { filter } : {}),
    ...x,
  }),
  empty: (filter?: SquareFilter, x: Extra & { allowTerrain?: boolean } = {}): TargetSpec => ({
    kind: 'emptySquare',
    ...(filter ? { filter } : {}),
    ...x,
  }),
  square: (filter?: SquareFilter, x: Extra = {}): TargetSpec => ({
    kind: 'square',
    ...(filter ? { filter } : {}),
    ...x,
  }),
  area: (
    w: number,
    h: number,
    filter?: (c: PlayCtx, sqs: number[], picks: readonly Pick[]) => boolean,
    x: Extra = {},
  ): TargetSpec => ({
    kind: 'area',
    w,
    h,
    ...(filter ? { filter } : {}),
    ...x,
  }),
  line: (
    axis: 'rank' | 'file' | 'either',
    filter?: (c: PlayCtx, axis: 'rank' | 'file', i: number, picks: readonly Pick[]) => boolean,
    x: Extra = {},
  ): TargetSpec => ({ kind: 'line', axis, ...(filter ? { filter } : {}), ...x }),
  squares: (
    n: number,
    each?: SquareFilter,
    o: { min?: number; filter?: (c: PlayCtx, sqs: number[], picks: readonly Pick[]) => boolean } & Extra = {},
  ): TargetSpec => ({ kind: 'squares', n, ...(each ? { each } : {}), ...o }),
  type: (allowed: PieceType[], x: Extra = {}): TargetSpec => ({ kind: 'pieceType', allowed, ...x }),
  held: (
    filter?: (c: PlayCtx, card: { iid: number; id: string; keep?: boolean }) => boolean,
    x: Extra = {},
  ): TargetSpec => ({
    kind: 'heldCard',
    ...(filter ? { filter } : {}),
    ...x,
  }),
  captured: (
    filter?: (c: PlayCtx, rec: { type: PieceType }, i: number) => boolean,
    x: Extra = {},
  ): TargetSpec => ({
    kind: 'capturedPiece',
    ...(filter ? { filter } : {}),
    ...x,
  }),
  choice: (options: string[], x: Extra = {}): TargetSpec => ({ kind: 'choice', options, ...x }),
};

// ----- pick accessors -----

export function pieceAtPick(s: GameState, pick: Pick | undefined): Piece {
  if (!pick || pick.k !== 'piece') throw new Error('expected a piece pick');
  const p = getPiece(s, pick.id);
  if (!p) throw new Error(`piece ${pick.id} missing`);
  return p;
}
export const pc = (rc: { s: GameState }, picks: readonly Pick[], i: number): Piece =>
  pieceAtPick(rc.s, picks[i]);

export function sqAt(pick: Pick | undefined): number {
  if (!pick || (pick.k !== 'sq' && pick.k !== 'area')) throw new Error('expected a square pick');
  return pick.sq;
}

export function areaAt(s: GameState, pick: Pick | undefined, w: number, h: number): number[] {
  return areaSquares(s.boards[0]!, sqAt(pick), w, h) ?? [];
}

export function lineAt(s: GameState, pick: Pick | undefined): number[] {
  if (!pick || pick.k !== 'line') throw new Error('expected a line pick');
  const b = s.boards[0]!;
  return pick.axis === 'rank' ? rankSquares(b, pick.i) : fileSquares(b, pick.i);
}

export function squaresAt(pick: Pick | undefined): number[] {
  if (!pick || pick.k !== 'squares') throw new Error('expected squares');
  return pick.sqs;
}

export function typeAt(pick: Pick | undefined): PieceType {
  if (!pick || pick.k !== 'type') throw new Error('expected a type pick');
  return pick.t;
}

export function choiceAt(pick: Pick | undefined): number {
  if (!pick || pick.k !== 'choice') throw new Error('expected a choice pick');
  return pick.i;
}

export function cardAt(pick: Pick | undefined): number {
  if (!pick || pick.k !== 'card') throw new Error('expected a card pick');
  return pick.iid;
}

// ----- board geometry from a side's point of view -----

export const W = (s: GameState) => s.boards[0]!.w;

/** 0 = the side's back rank. */
export function relRank(s: GameState, sq: number, side: Side): number {
  const b = s.boards[0]!;
  const r = rankOf(b.w, sq);
  return side === 0 ? r : b.h - 1 - r;
}

export function inOwnHalf(s: GameState, sq: number, side: Side): boolean {
  return relRank(s, sq, side) < s.boards[0]!.h / 2;
}

/** Forward direction (rank delta) for a side. */
export const fwd = (side: Side | 2): 1 | -1 => (side === 1 ? -1 : 1);

export function adjacent(s: GameState, a: number, b: number): boolean {
  const w = W(s);
  return Math.max(Math.abs(fileOf(w, a) - fileOf(w, b)), Math.abs(rankOf(w, a) - rankOf(w, b))) === 1;
}

export function adj(s: GameState, sq: number): number[] {
  return neighbours(s.boards[0]!, sq);
}

export function piecesOn(s: GameState, sqs: readonly number[]): Piece[] {
  const b = s.boards[0]!;
  const out: Piece[] = [];
  for (const sq of sqs) {
    const id = b.cells[sq];
    const p = id ? getPiece(s, id) : undefined;
    if (p) out.push(p);
  }
  return out;
}

export function boardPieces(s: GameState, pred: (p: Piece) => boolean = () => true): Piece[] {
  return s.pieces.filter((p) => p.board === 0 && p.sq >= 0 && pred(p));
}

// ----- piece predicates -----

export const isPawn = (p: Piece) => p.type === 'P';
export const isKnight = (p: Piece) => p.type === 'N';
export const isBishop = (p: Piece) => p.type === 'B';
export const isRook = (p: Piece) => p.type === 'R';
export const isMinor = (p: Piece) => p.type === 'N' || p.type === 'B';
export const isSlider = (p: Piece) => p.type === 'B' || p.type === 'R' || p.type === 'Q';
export const notKing = (p: Piece) => p.type !== 'K';

/** Filter wrappers usable as PieceFilter. */
export const F = {
  pawn: ((_c, p) => isPawn(p)) as PieceFilter,
  nonPawn: ((_c, p) => !isPawn(p)) as PieceFilter,
  minor: ((_c, p) => isMinor(p)) as PieceFilter,
  slider: ((_c, p) => isSlider(p)) as PieceFilter,
  nonQueen: ((_c, p) => p.type !== 'Q') as PieceFilter,
  knight: ((_c, p) => isKnight(p)) as PieceFilter,
  rook: ((_c, p) => isRook(p)) as PieceFilter,
  /** Not one of the previous picks' pieces is implicit (pieces are distinct). */
};

export const ownPawns = (c: { s: GameState; me: Side }) =>
  boardPieces(c.s, (p) => p.ctrl === c.me && p.type === 'P');
export const enemyPieces = (c: { s: GameState; enemy: Side }, pred: (p: Piece) => boolean = notKing) =>
  boardPieces(c.s, (p) => p.ctrl === c.enemy && pred(p));
export const ownPieces = (c: { s: GameState; me: Side }, pred: (p: Piece) => boolean = notKing) =>
  boardPieces(c.s, (p) => p.ctrl === c.me && pred(p));

/** Standard icon-only animation spec. */
export const anim = (
  template: string,
  icon?: string,
  extra: Partial<{ bespoke: string; palette: string }> = {},
) => ({
  template,
  ...(icon ? { icon } : {}),
  ...extra,
});

export type { ResolveCtx, PlayCtx };
