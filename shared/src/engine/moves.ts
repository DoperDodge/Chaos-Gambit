/** Applying a chosen chess move to the real state (captures, castling, en passant, promotion). */
import { deletePiece, mustPiece, relocate } from './board.js';
import { guardBlocks, noteDash, spendParry } from './mythic.js';
import { destroyPiece, forgetPiece } from './ops/pieces.js';
import { SYSTEM, type Ctx } from './registry.js';
import type { Fate, Move, Piece } from './types.js';

/** Record a lost piece in its owner's captured list (revivable later). */
export function recordLoss(ctx: Ctx, p: Piece, fate: Fate): void {
  if (p.type === 'D') return; // neutral monsters are nobody's material
  if (p.st.some((st) => st.k === 'decoy')) return; // decoys simply vanish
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
/** Take `victim` off the board as a capture (loss record + event), without running hooks. */
function removeCaptured(ctx: Ctx, victim: Piece, by: Piece | null): { sq: number; board: number } {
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
  return { sq, board };
}

/**
 * A capture outside a chess move (card effects): remove the victim, then run the capture hooks.
 * False when a Mythic protection stopped it.
 */
export function capturePiece(ctx: Ctx, victim: Piece, by: Piece | null): boolean {
  if (guardBlocks(ctx, victim)) return false;
  const { sq, board } = removeCaptured(ctx, victim, by);
  SYSTEM.moves.afterCapture?.(ctx, by, victim, sq, board);
  forgetPiece(ctx, victim.id);
  return true;
}

/**
 * Parry Terry turns a capture on the capturer (M9): his parry is spent and the capturer is
 * destroyed, or only stopped when it can't be (Shielded / Warded, `m.parry === 2`).
 */
function parryCapture(ctx: Ctx, capturer: Piece, terry: Piece, m: Move): 'reverse' | 'negate' {
  spendParry(ctx, terry);
  if (m.parry === 1 && destroyPiece(ctx, capturer, 'parry', { src: 'parry' })) return 'reverse';
  return 'negate';
}

export interface MoveOutcome {
  captured: boolean;
  /** The capture was intercepted (Divine Retribution / Scapegoat / a parry). */
  intercepted: 'reverse' | 'negate' | null;
}

/**
 * A No Limits dash (M10): the piece runs its whole path in one go. The strikes resolve in order,
 * the first step's (`cap1`) then the last step's (`cap`); one that is intercepted (a parry, a
 * Counter) ends the dash right there: the piece stays on the square it struck from, or is
 * destroyed by a 'reverse'. Capture hooks run once the piece has stopped, then the move hooks
 * for the square it stopped on (the squares it only ran across trigger nothing).
 */
function performDash(ctx: Ctx, m: Move, opts: { extra?: boolean }): MoveOutcome {
  const s = ctx.s;
  const t = s.turn;
  const p = mustPiece(s, m.pid);
  const path = m.path!;
  const taken: { victim: Piece; sq: number }[] = [];
  let ran = path.length;
  let intercepted: MoveOutcome['intercepted'] = null;
  const strike = (id: number, last: boolean): void => {
    const victim = mustPiece(s, id);
    const verdict =
      last && m.parry ? parryCapture(ctx, p, victim, m) : SYSTEM.moves.beforeCapture?.(ctx, p, victim, m);
    if (verdict) {
      intercepted = verdict;
      ran = last ? path.length - 1 : 0;
      return;
    }
    const sq = victim.sq;
    removeCaptured(ctx, victim, p);
    taken.push({ victim, sq });
  };
  if (m.cap1 !== undefined) strike(m.cap1, false);
  if (!intercepted && m.cap !== undefined) strike(m.cap, true);

  const alive = (): boolean => s.pieces.includes(p) && p.sq >= 0;
  const trail = path.slice(0, ran);
  const to = trail.length ? trail[trail.length - 1]! : m.from;
  const captured = taken.length > 0;
  if (alive() && to !== m.from) {
    relocate(s, p, to);
    p.moved = true;
    p.lastMoved = t.ownTurn[p.color];
    ctx.log.emit({
      t: 'PIECE_MOVED',
      board: m.board,
      pid: p.id,
      from: m.from,
      to,
      type: p.type,
      ctrl: p.ctrl,
      path: trail,
      ...(captured ? { capture: true } : {}),
      ...(opts.extra ? { extra: true } : {}),
    });
  }
  for (const c of taken) {
    SYSTEM.moves.afterCapture?.(ctx, p, c.victim, c.sq, m.board);
    forgetPiece(ctx, c.victim.id);
  }

  s.ep = null;
  t.ply++;
  if (captured || intercepted) {
    t.noProgress = 0;
    s.history.reps = [];
  } else t.noProgress++;
  t.captures += taken.length;
  t.lastMove = { board: m.board, from: m.from, to, pid: p.id, capture: captured };
  if (!alive()) return { captured, intercepted };
  if (m.board === 0 && p.ctrl !== 2)
    s.players[p.ctrl].lastMove = { pid: p.id, from: m.from, to, capture: captured, seq: t.seq };
  noteDash(ctx, p);
  if (to === m.from && !captured) return { captured, intercepted };

  const last = taken.find((c) => c.victim.id === m.cap);
  const first = taken.find((c) => c.victim.id === m.cap1);
  SYSTEM.moves.afterMove?.(
    ctx,
    p,
    { ...m, to, path: trail },
    {
      captured,
      extra: !!opts.extra,
      ...(last ? { victim: last.victim, capSq: last.sq } : {}),
      ...(first ? { victim1: first.victim, capSq1: first.sq } : {}),
    },
  );
  return { captured, intercepted };
}

/** Apply a legal move `m` (already validated) to `ctx.s`. */
export function performMove(ctx: Ctx, m: Move, opts: { extra?: boolean } = {}): MoveOutcome {
  if (m.path) return performDash(ctx, m, opts);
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
    const verdict = m.parry
      ? parryCapture(ctx, p, victim, m)
      : SYSTEM.moves.beforeCapture?.(ctx, p, victim, m);
    if (verdict) {
      intercepted = verdict;
    } else {
      removeCaptured(ctx, victim, p);
      captured = true;
    }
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

  // Capture hooks run once the capturer has landed, so anything they place (Safety Net, ...)
  // can never collide with it.
  if (captured && victim) {
    SYSTEM.moves.afterCapture?.(ctx, p, victim, capSq!, m.board);
    // Whatever the hooks did, nothing may keep pointing at the captured piece (realm captures
    // skip the hooks; attached traps that did not fire are lost with their piece).
    forgetPiece(ctx, victim.id);
    if (!s.pieces.includes(p) || p.sq < 0) {
      // The capturer died in the act (Trojan Pawn): the move is spent.
      s.ep = null;
      t.ply++;
      t.noProgress = 0;
      s.history.reps = [];
      t.captures++;
      t.lastMove = { board: m.board, from: m.from, to: m.to, pid: m.pid, capture: true };
      return { captured, intercepted: null };
    }
  }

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
  if (m.board === 0 && p.ctrl !== 2)
    s.players[p.ctrl].lastMove = { pid: p.id, from: m.from, to: m.to, capture: captured, seq: t.seq };

  SYSTEM.moves.afterMove?.(ctx, p, m, {
    captured,
    extra: !!opts.extra,
    ...(victim && captured ? { victim, capSq: capSq! } : {}),
  });
  return { captured, intercepted: null };
}
