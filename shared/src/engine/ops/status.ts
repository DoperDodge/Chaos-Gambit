/** Piece statuses (§8.4 keywords). Durations follow §6 + the "never the turn in progress" rule. */
import { STATUS_KINDS } from '../kinds.js';
import { MYTHIC_REASON, MYTHIC_STATUSES, guardBlocks } from '../mythic.js';
import type { Ctx } from '../registry.js';
import type { Json, Piece, Side, Status, StatusKind, TickUnit } from '../types.js';

export const NEGATIVE_STATUSES: ReadonlySet<StatusKind> = new Set<StatusKind>([
  'frozen',
  'disarmed',
  'slowed',
  'marked',
  'doomed',
  'hobbled',
  'needled',
  'provoked',
  'fuse',
  'hunted',
  'reverseFrozen',
]);

export function hasStatus(p: Piece, k: StatusKind): boolean {
  for (const st of p.st) if (st.k === k) return true;
  return false;
}

export function getStatus(p: Piece, k: StatusKind): Status | undefined {
  return p.st.find((st) => st.k === k);
}

export interface AddStatusOpts {
  n: number;
  by: Side;
  tick?: TickUnit;
  src?: string;
  v?: Json;
  /** Allow on a king (cards that name the King). */
  allowKing?: boolean;
  /** Bypass Resolve / Marked rules (engine-internal statuses). */
  force?: boolean;
}

/**
 * Add (or refresh) a status. Returns null when the piece is immune: kings (unless named),
 * Resolve against negative statuses, Marked against Shield/Cloak.
 */
export function addStatus(ctx: Ctx, p: Piece, k: StatusKind, o: AddStatusOpts): Status | null {
  if (p.type === 'K' && !o.allowKing && !o.force) return null;
  if (guardBlocks(ctx, p)) return null;
  if (!o.force) {
    if (NEGATIVE_STATUSES.has(k) && hasStatus(p, 'resolve')) {
      if (p.sq >= 0) ctx.log.emit({ t: 'FX', key: 'resisted', board: p.board, sqs: [p.sq], pid: p.id });
      return null;
    }
    if ((k === 'shielded' || k === 'cloak' || k === 'sanctum') && hasStatus(p, 'marked')) return null;
  }
  if (k === 'marked') removeStatus(ctx, p, (st) => st.k === 'shielded' || st.k === 'cloak', 'marked');
  const tick = o.tick ?? 'po';
  const seq = ctx.s.turn.seq;
  const stackable = k === 'addMove';
  const existing = stackable ? undefined : p.st.find((st) => st.k === k);
  if (existing) {
    existing.n = Math.max(existing.n, o.n);
    existing.born = seq;
    existing.by = o.by;
    existing.tick = tick;
    if (o.src) existing.src = o.src;
    if (o.v !== undefined) existing.v = o.v;
    ctx.log.emit({ t: 'STATUS_ADDED', pid: p.id, k, n: existing.n, ...(o.src ? { src: o.src } : {}) });
    return existing;
  }
  const st: Status = { id: ctx.s.nextId++, k, n: o.n, tick, by: o.by, born: seq };
  if (o.src) st.src = o.src;
  if (o.v !== undefined) st.v = o.v;
  p.st.push(st);
  ctx.log.emit({ t: 'STATUS_ADDED', pid: p.id, k, n: o.n, ...(o.src ? { src: o.src } : {}) });
  return st;
}

/** Remove matching statuses. `silent` skips events (internal replacement). */
export function removeStatus(
  ctx: Ctx,
  p: Piece,
  pred: (st: Status) => boolean,
  reason: string,
  silent = false,
): Status[] {
  // Mythic passives are part of the piece: only the engine moves them (M9).
  const hit = (st: Status) => pred(st) && (reason === MYTHIC_REASON || !MYTHIC_STATUSES.has(st.k));
  const removed = p.st.filter(hit);
  if (!removed.length) return removed;
  p.st = p.st.filter((st) => !hit(st));
  if (!silent) for (const st of removed) ctx.log.emit({ t: 'STATUS_REMOVED', pid: p.id, k: st.k, reason });
  return removed;
}

/** Expire a status: remove it and run its kind's onExpire behaviour. */
export function expireStatus(ctx: Ctx, p: Piece, st: Status): void {
  if (!p.st.includes(st)) return;
  p.st = p.st.filter((x) => x !== st);
  ctx.log.emit({ t: 'STATUS_REMOVED', pid: p.id, k: st.k, reason: 'expired' });
  STATUS_KINDS[st.k]?.onExpire?.(ctx, p, st);
}

export function cleanse(ctx: Ctx, p: Piece, reason = 'cleansed'): Status[] {
  return removeStatus(ctx, p, (st) => NEGATIVE_STATUSES.has(st.k) && st.k !== 'controlled', reason);
}
