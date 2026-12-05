/**
 * Turn structure (§5): TURN_START -> MAIN (cards, then one move) -> TURN_END, driven by `settle`,
 * a small state machine that advances until someone has to act.
 */
import { buildPosition, inCheck } from './movegen.js';
import { positionKey } from './hash.js';
import { MYTHIC_REASON, coolDashers, flipMythicPhases, refreshMythics } from './mythic.js';
import { addStatus, removeStatus } from './ops/status.js';
import { SYSTEM, type Ctx } from './registry.js';
import { hasMainMove, insufficientMaterial, legalMovesFor } from './rules.js';
import { deepClone } from './state.js';
import { otherSide, type GameResult, type Side } from './types.js';

export function endGame(ctx: Ctx, result: GameResult): void {
  if (ctx.s.result) return;
  ctx.s.result = result;
  ctx.log.emit({ t: 'GAME_OVER', result });
}

/** Snapshots for Time Rewind (§7.2): board, effects and losses at each turn start (last 3). */
function takeSnapshot(ctx: Ctx): void {
  const s = ctx.s;
  if (!s.config.cards || ctx.sim) return;
  s.history.snaps.push({
    seq: s.turn.seq,
    side: s.turn.side,
    pieces: deepClone(s.pieces),
    boards: deepClone(s.boards),
    effects: deepClone(s.effects),
    captured: [deepClone(s.players[0].captured), deepClone(s.players[1].captured)],
    ep: s.ep ? { ...s.ep } : null,
    noCastle: [s.players[0].noCastle, s.players[1].noCastle],
    realmSeq: s.realmSeq,
  });
  while (s.history.snaps.length > 3) s.history.snaps.shift();
}

export function startTurn(ctx: Ctx, side: Side): void {
  const s = ctx.s;
  const t = s.turn;
  t.seq++;
  t.side = side;
  t.ownTurn[side]++;
  t.cardsPlayed = 0;
  t.bonusCards = 0;
  t.moved = false;
  t.extra = [];
  t.mateChecked = false;
  t.inCheck = false;
  t.lastChance = null;
  t.hastedUsed = [];
  t.captures = 0;
  takeSnapshot(ctx);
  ctx.log.emit({ t: 'TURN_STARTED', side, seq: t.seq, ownTurn: t.ownTurn[side], round: t.round });
  SYSTEM.moves.turnStart?.(ctx, side);
  if (s.result) return;
  s.history.reps.push(positionKey(s));
  if (s.history.reps.length > 200) s.history.reps.shift();
  if (s.config.cards) SYSTEM.cards.onTurnStart?.(ctx, side);
}

/** End the current turn: hooks, duration ticks, round boundary. Returns the next side. */
export function endTurn(ctx: Ctx): Side {
  const s = ctx.s;
  const side = s.turn.side;
  SYSTEM.moves.turnEnd?.(ctx, side);
  if (s.result) return side;
  SYSTEM.moves.tick?.(ctx, side);
  flipMythicPhases(ctx, side);
  coolDashers(ctx, side);
  ctx.log.emit({ t: 'TURN_ENDED', side, seq: s.turn.seq });
  // A draw offer lapses once its recipient finishes a turn without accepting.
  if (s.drawOffer !== null && s.drawOffer !== side) s.drawOffer = null;
  const pl = s.players[side];
  let next: Side = otherSide(side);
  if (pl.extraTurns > 0) {
    pl.extraTurns--;
    next = side;
    ctx.log.emit({ t: 'EXTRA_TURN', side });
  }
  if (side === 1 && next === 0) {
    SYSTEM.moves.roundEnd?.(ctx);
    ctx.log.emit({ t: 'ROUND_ENDED', round: s.turn.round });
    s.turn.round++;
  }
  return next;
}

function drawChecks(ctx: Ctx): void {
  const s = ctx.s;
  if (insufficientMaterial(s)) return endGame(ctx, { winner: null, reason: 'insufficient' });
  if (s.turn.noProgress >= s.config.noProgressPlies)
    return endGame(ctx, { winner: null, reason: 'noProgress' });
  const reps = s.history.reps;
  const last = reps[reps.length - 1];
  if (last !== undefined) {
    let n = 0;
    for (const k of reps) if (k === last) n++;
    if (n >= 3) endGame(ctx, { winner: null, reason: 'repetition' });
  }
}

/** Mate / stalemate (with Last Chance, §4.3) and draw rules for the side to move. */
export function evaluateTurn(ctx: Ctx): void {
  const s = ctx.s;
  const side = s.turn.side;
  const pos = buildPosition(s, 0);
  const check = inCheck(pos, side);
  if (check && !s.turn.inCheck) ctx.log.emit({ t: 'CHECK', side });
  s.turn.inCheck = check;
  // Card constraints (Compulsion, Provoke) only bind when satisfiable; zone self-check does
  // count (a block that a visible zone would undo is no move at all).
  if (hasMainMove(s, side, pos)) {
    if (s.turn.lastChance) {
      s.turn.lastChance = null;
      ctx.log.emit({ t: 'LAST_CHANCE_CLEARED', side });
    }
    drawChecks(ctx);
    return;
  }
  const kind = check ? 'mate' : 'stalemate';
  if (s.config.cards && SYSTEM.cards.rescuePossible?.(s, side, kind)) {
    if (!s.turn.lastChance) {
      s.turn.lastChance = { kind };
      ctx.log.emit({ t: 'LAST_CHANCE', side, kind });
    }
    return;
  }
  endGame(
    ctx,
    check ? { winner: otherSide(side), reason: 'checkmate' } : { winner: null, reason: 'stalemate' },
  );
}

/** Mythic passives follow the board: fresh statuses for new Terrys / Bounce Backs, wards moved. */
function refreshPassives(ctx: Ctx): void {
  refreshMythics(
    ctx,
    (p, k, by, v) => void addStatus(ctx, p, k, { n: -1, by, v, force: true, allowKing: true }),
    (p, k) => void removeStatus(ctx, p, (st) => st.k === k, MYTHIC_REASON),
  );
}

/** Advance the state machine until a player has to act (or the game is over). */
export function settle(ctx: Ctx): void {
  const s = ctx.s;
  for (let guard = 0; guard < 64; guard++) {
    refreshPassives(ctx);
    if (s.result || s.prompt || s.realm) return;
    const t = s.turn;
    if (s.players[t.side].pendingWheel.length) return;
    if (t.moved) {
      if (t.extra.length && legalMovesFor(s, t.side).length) return;
      t.extra = [];
      const next = endTurn(ctx);
      if (s.result) return;
      startTurn(ctx, next);
      continue;
    }
    if (!t.mateChecked) {
      t.mateChecked = true;
      evaluateTurn(ctx);
      continue;
    }
    return;
  }
  throw new Error('settle: runaway turn loop');
}
