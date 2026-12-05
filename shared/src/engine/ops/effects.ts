/** Zones, rule-worlds, hazards and triggers (all live in `state.effects`). */
import { EFFECT_KINDS } from '../kinds.js';
import { withSource } from '../mythic.js';
import type { Ctx } from '../registry.js';
import type { Effect, JsonObject, Side, TickUnit } from '../types.js';

export interface CreateEffectOpts {
  k: string;
  owner: Side;
  src?: string;
  board?: number;
  sqs?: number[];
  pid?: number;
  n: number;
  tick: TickUnit;
  hidden?: boolean;
  d?: JsonObject;
}

export function createEffect(ctx: Ctx, o: CreateEffectOpts): Effect {
  const e: Effect = {
    id: ctx.s.nextId++,
    k: o.k,
    owner: o.owner,
    board: o.board ?? 0,
    n: o.n,
    tick: o.tick,
    born: ctx.s.turn.seq,
  };
  if (o.src) e.src = o.src;
  if (o.sqs) e.sqs = [...o.sqs];
  if (o.pid !== undefined) e.pid = o.pid;
  if (o.hidden) e.hidden = true;
  if (o.d) e.d = o.d;
  ctx.s.effects.push(e);
  const ev = {
    t: 'ZONE_CREATED' as const,
    eid: e.id,
    k: e.k,
    board: e.board,
    sqs: e.sqs ?? [],
    owner: e.owner,
    ...(o.src ? { src: o.src } : {}),
  };
  if (o.hidden) ctx.log.emitPrivate(o.owner, ev);
  else ctx.log.emit(ev);
  return e;
}

export function removeEffect(ctx: Ctx, e: Effect, reason: 'expired' | 'purged' | 'spent'): void {
  const i = ctx.s.effects.indexOf(e);
  if (i < 0) return;
  ctx.s.effects.splice(i, 1);
  if (reason === 'expired') EFFECT_KINDS[e.k]?.onExpire?.(withSource(ctx, e.owner, e.src), e);
  const ev = { t: 'ZONE_EXPIRED' as const, eid: e.id, k: e.k, ...(e.src ? { src: e.src } : {}) };
  if (e.hidden) ctx.log.emitPrivate(e.owner, ev);
  else ctx.log.emit(ev);
}

export function effectsOfKind(ctx: Ctx, k: string): Effect[] {
  return ctx.s.effects.filter((e) => e.k === k);
}

export function effectsAt(ctx: Ctx, board: number, sq: number): Effect[] {
  return ctx.s.effects.filter((e) => e.board === board && !!e.sqs && e.sqs.includes(sq));
}

/** Change an effect's squares (fire spreading, hazards moving). */
export function setEffectSquares(ctx: Ctx, e: Effect, sqs: number[]): void {
  e.sqs = [...sqs];
  const ev = { t: 'ZONE_CHANGED' as const, eid: e.id, k: e.k, sqs: e.sqs };
  if (e.hidden) ctx.log.emitPrivate(e.owner, ev);
  else ctx.log.emit(ev);
}
