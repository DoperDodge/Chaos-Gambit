/** Applying a chosen chess move to the real state (captures, castling, en passant, promotion). */
import { deletePiece, mustPiece, relocate } from './board.js';
import { SYSTEM, type Ctx } from './registry.js';
import type { Fate, Move, Piece } from './types.js';

/** Record a lost piece in its owner's captured list (revivable later). */
export function recordLoss(ctx: Ctx, p: Piece, fate: Fate): void {
  if (p.type === 'D') return; // neutral monsters are nobody's material
  ctx.s.players[p.color].captured.push({
    id: p.id,
    type: p.baseType,
    color: p.color,
    origin: p.origin,
    fate,
    seq: ctx.s.turn.seq,
  });
}

/** A chess capture (or card-driven capture such as Snipe) of `victim` by `by`. */
export function capturePiece(ctx: Ctx, victim: Piece, by: Piece | null): void {
  const s = ctx.s;
  const sq = victim.sq;
  const board = victim.board;
  deletePiece(s, victim);
  recordLoss(ctx, victim, board === 0 ? 'captured' : 'realm');
  ctx.log.emit({
    t: 'PIECE_CAPTURED',
    board,
    pid: victim.id,
    sq,
    type: victim.type,
    color: victim.color,
    by: by?.id ?? 0,
  });
  SYSTEM.moves.afterCapture?.(ctx, by, victim, sq, board);
}

export interface MoveOutcome {
  captured: boolean;
  /** The capture was intercepted (Divine Retribution / Scapegoat). */
  intercepted: 'reverse' | 'negate' | null;
}

/** Apply a legal move `m` (already validated) to `ctx.s`. */
export function performMove(ctx: Ctx, m: Move, opts: { extra?: boolean } = {}): MoveOutcome {
  const s = ctx.s;
  const t = s.turn;
  const p = mustPiece(s, m.pid);
  const wasPawn = p.type === 'P';
  let captured = false;
  let intercepted: MoveOutcome['intercepted'] = null;
  let victim: Piece | undefined;
  let capSq: number | undefined;

  if (m.cap !== undefined) {
    victim = mustPiece(s, m.cap);
    capSq = victim.sq;
    const verdict = SYSTEM.moves.beforeCapture?.(ctx, p, victim, m);
    if (verdict) {
      intercepted = verdict;
    } else {
      capturePiece(ctx, victim, p);
      captured = true;
    }
  }

  if (captured && !s.pieces.includes(p)) {
    // The capturer died in the act (Trojan Pawn): the move is spent, nothing lands.
    s.ep = null;
    t.ply++;
    t.noProgress = 0;
    s.history.reps = [];
    t.captures++;
    t.lastMove = { board: m.board, from: m.from, to: m.to, pid: m.pid, capture: true };
    return { captured, intercepted: null };
  }

  if (intercepted) {
    // The capture never happens; for 'reverse' the capturer was destroyed by the hook.
    s.ep = null;
    t.ply++;
    t.noProgress = 0;
    s.history.reps = [];
    t.lastMove = { board: m.board, from: m.from, to: m.from, pid: m.pid, capture: false };
    return { captured: false, intercepted };
  }

  relocate(s, p, m.to);
  p.moved = true;
  p.lastMoved = t.ownTurn[p.color];
  ctx.log.emit({
    t: 'PIECE_MOVED',
    board: m.board,
    pid: p.id,
    from: m.from,
    to: m.to,
    type: p.type,
    ctrl: p.ctrl,
    ...(captured ? { capture: true } : {}),
    ...(m.castle ? { castle: true } : {}),
    ...(m.ep ? { ep: true } : {}),
    ...(opts.extra ? { extra: true } : {}),
  });

  if (m.castle) {
    const rook = mustPiece(s, m.castle.rid);
    relocate(s, rook, m.castle.rto);
    rook.moved = true;
    ctx.log.emit({
      t: 'PIECE_MOVED',
      board: m.board,
      pid: rook.id,
      from: m.castle.rfrom,
      to: m.castle.rto,
      type: 'R',
      ctrl: rook.ctrl,
      castle: true,
    });
  }

  if (m.promo) {
    const from = p.type;
    p.type = m.promo;
    p.baseType = m.promo;
    ctx.log.emit({
      t: 'PIECE_TRANSFORMED',
      board: m.board,
      pid: p.id,
      sq: m.to,
      from,
      to: m.promo,
      promo: true,
    });
  }

  s.ep = m.double ? { board: m.board, sq: (m.from + m.to) / 2, pid: p.id } : null;
  t.ply++;
  if (captured || wasPawn) {
    t.noProgress = 0;
    s.history.reps = [];
  } else {
    t.noProgress++;
  }
  if (captured) t.captures++;
  t.lastMove = { board: m.board, from: m.from, to: m.to, pid: p.id, capture: captured };

  SYSTEM.moves.afterMove?.(ctx, p, m, {
    captured,
    extra: !!opts.extra,
    ...(victim && captured ? { victim, capSq: capSq! } : {}),
  });
  return { captured, intercepted: null };
}
