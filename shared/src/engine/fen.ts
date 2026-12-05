/**
 * FEN in/out for the main board. Castling rights map onto `moved` flags of king and rooks
 * (castling legality in this engine is "king and rook unmoved").
 */
import { FILES, parseSq, sqAt } from './board.js';
import { addPiece, blankState } from './state.js';
import type { GameConfig, GameState, PieceType, Side } from './types.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const FEN_TYPES: Record<string, PieceType> = {
  p: 'P',
  n: 'N',
  b: 'B',
  r: 'R',
  q: 'Q',
  k: 'K',
  t: 'T',
  u: 'U',
  l: 'L',
};

export interface FenExtras {
  side: Side;
  halfmove: number;
  fullmove: number;
}

/** Build pieces/ep/castling from a FEN into a blank state. Turn bookkeeping is left to the caller. */
export function loadFen(
  config: GameConfig,
  seed: readonly number[],
  fen: string,
): { state: GameState } & FenExtras {
  const [placement, active = 'w', castling = '-', epSq = '-', half = '0', full = '1'] = fen
    .trim()
    .split(/\s+/);
  if (!placement) throw new Error('empty FEN');
  const state = blankState(config, seed);
  const rows = placement.split('/');
  if (rows.length !== 8) throw new Error(`bad FEN rows: ${fen}`);
  for (let i = 0; i < 8; i++) {
    const rank = 7 - i;
    let file = 0;
    for (const ch of rows[i]!) {
      if (/\d/.test(ch)) {
        file += Number(ch);
        continue;
      }
      const t = FEN_TYPES[ch.toLowerCase()];
      if (!t) throw new Error(`bad FEN piece ${ch}`);
      const color: Side = ch === ch.toUpperCase() ? 0 : 1;
      const sq = sqAt(8, file, rank);
      const p = addPiece(state, t, color, 0, sq);
      // Pawns off their start rank count as moved; everything else starts "unmoved" except as
      // overridden by castling rights below.
      if (t === 'P') p.moved = color === 0 ? rank !== 1 : rank !== 6;
      file++;
    }
    if (file !== 8) throw new Error(`bad FEN row ${rows[i]}`);
  }
  // Castling rights -> moved flags.
  for (const side of [0, 1] as const) {
    const k = state.pieces.find((p) => p.type === 'K' && p.color === side);
    const back = side === 0 ? 0 : 7;
    const kRight = castling.includes(side === 0 ? 'K' : 'k');
    const qRight = castling.includes(side === 0 ? 'Q' : 'q');
    if (k) k.moved = !(k.sq === sqAt(8, 4, back) && (kRight || qRight));
    for (const p of state.pieces) {
      if (p.type !== 'R' || p.color !== side) continue;
      if (p.sq === sqAt(8, 7, back)) p.moved = !kRight;
      else if (p.sq === sqAt(8, 0, back)) p.moved = !qRight;
      else p.moved = true;
    }
  }
  const side: Side = active === 'b' ? 1 : 0;
  if (epSq !== '-') {
    const sq = parseSq(epSq);
    // The pawn that just double-stepped sits one rank "behind" the target from the mover's view.
    const pawnSq = side === 0 ? sq - 8 : sq + 8;
    const pawn = state.pieces.find((p) => p.sq === pawnSq && p.type === 'P');
    if (pawn) state.ep = { board: 0, sq, pid: pawn.id };
  }
  return { state, side, halfmove: Number(half) || 0, fullmove: Number(full) || 1 };
}

const FEN_CHAR: Record<PieceType, string> = {
  P: 'p',
  N: 'n',
  B: 'b',
  R: 'r',
  Q: 'q',
  K: 'k',
  D: 'd',
  T: 't',
  U: 'u',
  L: 'l',
};

export function fenOf(state: GameState): string {
  const b = state.boards[0]!;
  const rows: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const id = b.cells[sqAt(8, file, rank)]!;
      const p = id ? state.pieces.find((q) => q.id === id) : undefined;
      if (!p) {
        empty++;
        continue;
      }
      if (empty) row += String(empty);
      empty = 0;
      const c = FEN_CHAR[p.type];
      row += p.color === 0 ? c.toUpperCase() : c;
    }
    if (empty) row += String(empty);
    rows.push(row);
  }
  let castling = '';
  for (const side of [0, 1] as const) {
    if (state.players[side].noCastle) continue;
    const back = side === 0 ? 0 : 7;
    const k = state.pieces.find((p) => p.type === 'K' && p.color === side && p.board === 0);
    if (!k || k.moved || k.sq !== sqAt(8, 4, back)) continue;
    const rookAt = (f: number) => {
      const id = b.cells[sqAt(8, f, back)];
      const r = id ? state.pieces.find((q) => q.id === id) : undefined;
      return !!r && r.type === 'R' && r.color === side && r.ctrl === side && !r.moved;
    };
    if (rookAt(7)) castling += side === 0 ? 'K' : 'k';
    if (rookAt(0)) castling += side === 0 ? 'Q' : 'q';
  }
  const ep =
    state.ep && state.ep.board === 0 ? `${FILES[state.ep.sq % 8]}${Math.floor(state.ep.sq / 8) + 1}` : '-';
  const side = state.turn.side === 0 ? 'w' : 'b';
  const full = Math.max(1, state.turn.ownTurn[0] || 1);
  return `${rows.join('/')} ${side} ${castling || '-'} ${ep} ${state.turn.noProgress} ${full}`;
}
