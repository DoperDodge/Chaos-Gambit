/** Player statuses (Silenced, Jammed, wheel modifiers...), reveals and turn control. */
import { PLAYER_STATUS_KINDS } from '../kinds.js';
import type { Ctx } from '../registry.js';
import { phaseOf } from '../state.js';
import type { ExtraMove, GameState, Json, PlayerStatus, PlayerStatusKind, Side, TickUnit } from '../types.js';

export function getPlayerStatus(s: GameState, side: Side, k: PlayerStatusKind): PlayerStatus | undefined {
  return s.players[side].st.find((st) => st.k === k);
}

export function playerStatuses(s: GameState, side: Side, k: PlayerStatusKind): PlayerStatus[] {
  return s.players[side].st.filter((st) => st.k === k);
}

export function addPlayerStatus(
  ctx: Ctx,
  side: Side,
  k: PlayerStatusKind,
  o: { n: number; tick: TickUnit; by: Side; src?: string; v?: Json; stack?: boolean },
): PlayerStatus {
  const pl = ctx.s.players[side];
  const existing = o.stack
    ? undefined
    : pl.st.find((st) => st.k === k && (o.v === undefined || st.v === o.v));
  if (existing) {
    existing.n = Math.max(existing.n, o.n);
    existing.born = ctx.s.turn.seq;
    ctx.log.emit({ t: 'PLAYER_STATUS', side, k, n: existing.n, on: true, ...(o.src ? { src: o.src } : {}) });
    return existing;
  }
  const st: PlayerStatus = { id: ctx.s.nextId++, k, n: o.n, tick: o.tick, by: o.by, born: ctx.s.turn.seq };
  if (o.src) st.src = o.src;
  if (o.v !== undefined) st.v = o.v;
  pl.st.push(st);
  ctx.log.emit({ t: 'PLAYER_STATUS', side, k, n: o.n, on: true, ...(o.src ? { src: o.src } : {}) });
  return st;
}

export function removePlayerStatus(ctx: Ctx, side: Side, st: PlayerStatus, expired = false): void {
  const pl = ctx.s.players[side];
  if (!pl.st.includes(st)) return;
  pl.st = pl.st.filter((x) => x !== st);
  ctx.log.emit({ t: 'PLAYER_STATUS', side, k: st.k, n: 0, on: false });
  if (expired) PLAYER_STATUS_KINDS[st.k]?.onExpire?.(ctx, side, st);
}

/** Use up one charge of a counted player status (e.g. "your next 2 wheel spins"). */
export function consumeCharge(ctx: Ctx, side: Side, st: PlayerStatus): void {
  const charges = typeof st.v === 'number' ? st.v : 1;
  if (charges <= 1) removePlayerStatus(ctx, side, st);
  else st.v = charges - 1;
}

/**
 * Grant an extra move. During the side's own turn it is available after the main move; at any
 * other time it is banked for their next turn ("immediate extra move" from a trap/link).
 */
export function grantExtraMove(ctx: Ctx, side: Side, em: ExtraMove): void {
  const s = ctx.s;
  const ph = phaseOf(s);
  if (s.turn.side === side && (ph === 'main' || ph === 'extra')) {
    s.turn.extra.push({ ...em });
    return;
  }
  addPlayerStatus(ctx, side, 'pendingExtraMove', {
    n: 1,
    tick: 'none',
    by: side,
    v: JSON.parse(JSON.stringify(em)) as Json,
    stack: true,
    ...(em.src ? { src: em.src } : {}),
  });
}

export function grantExtraTurn(ctx: Ctx, side: Side): void {
  ctx.s.players[side].extraTurns++;
  ctx.log.emit({ t: 'NARRATION', text: 'extra turn', side });
}

export function addReveal(ctx: Ctx, to: Side, what: 'hand' | 'faceDown', n: number, tick: TickUnit): void {
  ctx.s.reveals.push({ id: ctx.s.nextId++, to, what, n, tick, born: ctx.s.turn.seq });
  ctx.log.emit({ t: 'REVEAL', to, what });
}
