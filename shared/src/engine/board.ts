import type { Board, GameState, Piece, PieceType, Side } from './types.js';

/** Squares are `rank * w + file`; rank 0 is White's back rank, file 0 is the a-file. */
export const MAIN = 0;
export const FILES = 'abcdefghijklmnop';

export function emptyBoard(w: number, h: number): Board {
  return { w, h, cells: new Array<number>(w * h).fill(0) };
}

export const fileOf = (w: number, sq: number): number => sq % w;
export const rankOf = (w: number, sq: number): number => Math.floor(sq / w);
export const sqAt = (w: number, file: number, rank: number): number => rank * w + file;

export function inBounds(b: Board, file: number, rank: number): boolean {
  return file >= 0 && rank >= 0 && file < b.w && rank < b.h;
}

export function sqName(sq: number, w = 8): string {
  return `${FILES[fileOf(w, sq)]}${rankOf(w, sq) + 1}`;
}

export function parseSq(name: string, w = 8): number {
  const f = FILES.indexOf(name[0] ?? '');
  const r = Number(name.slice(1)) - 1;
  if (f < 0 || f >= w || !Number.isInteger(r) || r < 0) throw new Error(`bad square ${name}`);
  return sqAt(w, f, r);
}

/** Light squares: a1 is dark. */
export function isLight(w: number, sq: number): boolean {
  return (fileOf(w, sq) + rankOf(w, sq)) % 2 === 1;
}

export function chebyshev(w: number, a: number, b: number): number {
  return Math.max(Math.abs(fileOf(w, a) - fileOf(w, b)), Math.abs(rankOf(w, a) - rankOf(w, b)));
}

export function manhattan(w: number, a: number, b: number): number {
  return Math.abs(fileOf(w, a) - fileOf(w, b)) + Math.abs(rankOf(w, a) - rankOf(w, b));
}

/** The 8 neighbours of sq that are on the board. */
export function neighbours(b: Board, sq: number): number[] {
  const out: number[] = [];
  const f = fileOf(b.w, sq);
  const r = rankOf(b.w, sq);
  for (let dr = -1; dr <= 1; dr++)
    for (let df = -1; df <= 1; df++) {
      if (!df && !dr) continue;
      if (inBounds(b, f + df, r + dr)) out.push(sqAt(b.w, f + df, r + dr));
    }
  return out;
}

/** Squares of a w x h rectangle anchored at its bottom-left square, or null if it does not fit. */
export function areaSquares(b: Board, anchor: number, w: number, h: number): number[] | null {
  const f0 = fileOf(b.w, anchor);
  const r0 = rankOf(b.w, anchor);
  if (f0 + w > b.w || r0 + h > b.h) return null;
  const out: number[] = [];
  for (let r = r0; r < r0 + h; r++) for (let f = f0; f < f0 + w; f++) out.push(sqAt(b.w, f, r));
  return out;
}

export function rankSquares(b: Board, rank: number): number[] {
  const out: number[] = [];
  for (let f = 0; f < b.w; f++) out.push(sqAt(b.w, f, rank));
  return out;
}

export function fileSquares(b: Board, file: number): number[] {
  const out: number[] = [];
  for (let r = 0; r < b.h; r++) out.push(sqAt(b.w, file, r));
  return out;
}

/** Relative rank from a side's perspective (0 = that side's back rank). */
export function relRank(b: Board, sq: number, side: Side): number {
  const r = rankOf(b.w, sq);
  return side === 0 ? r : b.h - 1 - r;
}

export const PIECE_VALUE: Record<PieceType, number> = {
  P: 1,
  N: 3,
  B: 3,
  R: 5,
  Q: 9,
  K: 100,
  D: 12,
  // Mythic summons: Terry is a short-range queen; Bounce Back is slow but wards two pieces.
  T: 5,
  U: 3,
  // No Limits: a seven-step dash that only strikes diagonally, on its first and seventh step.
  L: 5,
};
export const PIECE_NAME: Record<PieceType, string> = {
  P: 'pawn',
  N: 'knight',
  B: 'bishop',
  R: 'rook',
  Q: 'queen',
  K: 'king',
  D: 'dragon',
  T: 'Parry Terry',
  U: 'Bounce Back',
  L: 'No Limits',
};
export const SIDE_NAME = ['White', 'Black'] as const;

// ---------------------------------------------------------------------------------------------
// State accessors. `cells` and `piece.sq` must always agree (the invariant checker verifies it).
// ---------------------------------------------------------------------------------------------

export function getPiece(state: GameState, id: number): Piece | undefined {
  const ps = state.pieces;
  for (let i = 0; i < ps.length; i++) if (ps[i]!.id === id) return ps[i];
  return undefined;
}

export function mustPiece(state: GameState, id: number): Piece {
  const p = getPiece(state, id);
  if (!p) throw new Error(`no piece ${id}`);
  return p;
}

export function pieceAt(state: GameState, board: number, sq: number): Piece | undefined {
  const b = state.boards[board];
  if (!b || sq < 0 || sq >= b.cells.length) return undefined;
  const id = b.cells[sq]!;
  return id ? getPiece(state, id) : undefined;
}

export function isEmpty(state: GameState, board: number, sq: number): boolean {
  const b = state.boards[board];
  return !!b && sq >= 0 && sq < b.cells.length && b.cells[sq] === 0;
}

/** Put an off-board piece onto an empty square. */
export function placePiece(state: GameState, p: Piece, board: number, sq: number): void {
  const b = state.boards[board]!;
  if (b.cells[sq] !== 0) throw new Error(`placePiece: square ${sq} on board ${board} occupied`);
  b.cells[sq] = p.id;
  p.board = board;
  p.sq = sq;
}

/** Take a piece off its board (it stays in `state.pieces`, sq = -1). */
export function liftPiece(state: GameState, p: Piece): void {
  if (p.sq >= 0) {
    const b = state.boards[p.board]!;
    if (b.cells[p.sq] === p.id) b.cells[p.sq] = 0;
  }
  p.sq = -1;
}

/** Move a piece to an empty square on the same board. */
export function relocate(state: GameState, p: Piece, sq: number): void {
  const b = state.boards[p.board]!;
  if (b.cells[sq] !== 0 && b.cells[sq] !== p.id) throw new Error(`relocate: ${sq} occupied`);
  if (p.sq >= 0 && b.cells[p.sq] === p.id) b.cells[p.sq] = 0;
  b.cells[sq] = p.id;
  p.sq = sq;
}

/** Remove a piece from the game entirely (cells + pieces list). */
export function deletePiece(state: GameState, p: Piece): void {
  liftPiece(state, p);
  const i = state.pieces.indexOf(p);
  if (i >= 0) state.pieces.splice(i, 1);
}

export function piecesOn(state: GameState, board: number): Piece[] {
  return state.pieces.filter((p) => p.board === board && p.sq >= 0);
}

export function kingOf(state: GameState, side: Side, board = MAIN): Piece | undefined {
  return state.pieces.find((p) => p.board === board && p.sq >= 0 && p.type === 'K' && p.color === side);
}

export function newId(state: GameState): number {
  return state.nextId++;
}
