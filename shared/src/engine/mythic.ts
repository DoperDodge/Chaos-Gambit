/**
 * Mythic passives (M9, M10). Summoned pieces carry abilities that live in intrinsic statuses:
 *
 *  - Parry Terry ('T', status `parry`): on every other enemy turn — the first one right after he
 *    arrives — his parry is up. The first enemy attack on him that turn is parried: an enemy piece
 *    that captures him is destroyed instead (an enemy king can't capture him then), and an enemy
 *    Attack card or Stage effect does nothing to him. One parry per ready turn.
 *  - Bounce Back ('U', status `bounce`): on every other enemy turn (the first one first) nothing
 *    of the enemy's can capture or affect him. While he is on the board his controller's two most
 *    valuable pieces besides him and the king are Warded (status `warded`): no enemy piece can
 *    capture them and no enemy card affects them.
 *
 *  - No Limits ('L', status `overdrive`, M10): its moves are dashes (movegen `genDash`). The
 *    status holds its heat: +1 for each own turn its owner dashes with it, -1 for each own turn
 *    they don't (never below 0). A dash at 3 heat burns it out: the opponent controls it for their
 *    next two turns (`noteDash`, `coolDashers`).
 *
 * Phases flip at the end of every enemy turn (`flipMythicPhases`), so extra turns and changes of
 * controller keep the rhythm. Wards are recomputed whenever the engine settles (`refreshMythics`).
 */
import { PIECE_VALUE } from './board.js';
import type { Ctx } from './registry.js';
import {
  otherSide,
  type CardClass,
  type GameState,
  type Piece,
  type Side,
  type Status,
  type StatusKind,
} from './types.js';

export const MYTHIC_STATUSES: ReadonlySet<StatusKind> = new Set<StatusKind>([
  'parry',
  'bounce',
  'warded',
  'overdrive',
]);

/** Reason passed to removeStatus when the engine itself moves a ward (the only way to drop one). */
export const MYTHIC_REASON = 'mythic';

/** Source of the card effect being resolved (set on the Ctx by the card layer). */
export interface EffectSource {
  side: Side;
  cls: CardClass;
  /** Terrys that already parried this effect: the rest of it can't touch them either. */
  parried?: number[];
}

/** Card class behind a source id (a card id); installed by the card layer. */
let classOf: (src: string) => CardClass | undefined = () => undefined;
export function installSourceClass(f: (src: string) => CardClass | undefined): void {
  classOf = f;
}

/** `ctx` resolving an effect that belongs to `side` (a zone, a timed status...) from card `src`. */
export function withSource(ctx: Ctx, side: Side | 2, src: string | undefined): Ctx {
  if (side === 2) return ctx;
  return { ...ctx, by: { side, cls: (src ? classOf(src) : undefined) ?? 'effect' } };
}

interface PhaseV {
  on: boolean;
  used?: boolean;
}

function phase(st: Status): PhaseV {
  const v = st.v;
  if (v && typeof v === 'object' && !Array.isArray(v)) return { on: v.on === true, used: v.used === true };
  return { on: false };
}

/** The phase value a new Terry / Bounce Back starts with: up on the first enemy turn. */
export const FRESH_PHASE = { on: true, used: false } as const;

function statusOf(p: Piece, k: StatusKind): Status | undefined {
  for (const st of p.st) if (st.k === k) return st;
  return undefined;
}

/** Is the passive `k` up right now (an enemy of the piece's controller is taking its turn)? */
export function mythicUp(s: GameState, p: Piece, k: 'parry' | 'bounce'): boolean {
  if (p.ctrl === 2 || p.board !== 0 || p.sq < 0) return false;
  if (p.type !== (k === 'parry' ? 'T' : 'U')) return false;
  if (s.turn.side === p.ctrl) return false;
  const st = statusOf(p, k);
  if (!st) return false;
  const ph = phase(st);
  return ph.on && !ph.used;
}

/** Will the passive be up on the controller's next enemy turn (UI: "ready" / "recharging")? */
export function mythicNext(p: Piece, k: 'parry' | 'bounce'): boolean {
  const st = statusOf(p, k);
  return !!st && phase(st).on;
}

export function isWarded(p: Piece): boolean {
  return statusOf(p, 'warded') !== undefined;
}

/** Enemy cards can't touch this piece at all right now (Warded, or Bounce Back bouncing). */
export function cardImmune(s: GameState, p: Piece): boolean {
  return isWarded(p) || mythicUp(s, p, 'bounce');
}

function fx(ctx: Ctx, p: Piece, key: string): void {
  if (p.sq >= 0) ctx.log.emit({ t: 'FX', key, board: p.board, sqs: [p.sq], pid: p.id });
}

/** Spend Terry's parry for the rest of this turn. */
export function spendParry(ctx: Ctx, p: Piece): void {
  const st = statusOf(p, 'parry');
  if (!st) return;
  st.v = { on: phase(st).on, used: true };
  fx(ctx, p, 'parry');
}

/**
 * Should a card effect from `ctx.by` on `p` be stopped? Warded pieces and a bouncing Bounce Back
 * ignore every enemy card; a ready Terry parries enemy Attack cards and Stage effects (once).
 * Emits the block FX. Own effects and effects with no known source are never stopped.
 */
export function guardBlocks(ctx: Ctx, p: Piece): boolean {
  const by = ctx.by;
  if (!by || p.ctrl === 2 || by.side === p.ctrl || p.board !== 0 || p.sq < 0) return false;
  if (by.parried?.includes(p.id)) return true;
  if (isWarded(p)) {
    fx(ctx, p, 'warded');
    return true;
  }
  if (mythicUp(ctx.s, p, 'bounce')) {
    fx(ctx, p, 'bounce');
    return true;
  }
  if ((by.cls === 'attack' || by.cls === 'stage') && mythicUp(ctx.s, p, 'parry')) {
    spendParry(ctx, p);
    (by.parried ??= []).push(p.id);
    return true;
  }
  return false;
}

/** End of `side`'s turn: the passives of pieces `side` was attacking flip phase. */
export function flipMythicPhases(ctx: Ctx, side: Side): void {
  for (const p of ctx.s.pieces) {
    if (p.ctrl === side || p.ctrl === 2 || !p.st.length) continue;
    for (const st of p.st) {
      if (st.k !== 'parry' && st.k !== 'bounce') continue;
      st.v = { on: !phase(st).on, used: false };
    }
  }
}

// ---------------------------------------------------------------------------------------------
// No Limits (M10): heat and burnout
// ---------------------------------------------------------------------------------------------

/** The most heat a No Limits carries ("red hot"); a dash at this heat burns it out (Ulo, M10). */
export const HEAT_MAX = 3;
/** How many of the opponent's turns a burnt-out No Limits works for them (Ulo, M10: 2, was 1). */
export const BURNOUT_TURNS = 2;
/** The card that summons No Limits (source of its burnout). */
export const NO_LIMITS_ID = 'EFF-M03';

/** Heat (0 to `HEAT_MAX`) and `turn`, its owner's own-turn count when it last dashed. */
export interface Heat {
  heat: number;
  turn: number;
}

/** The fresh heat a new No Limits starts with. */
export const COLD: Heat = { heat: 0, turn: -1 };

export function heatOf(p: Piece): Heat {
  const v = statusOf(p, 'overdrive')?.v;
  if (v && typeof v === 'object' && !Array.isArray(v))
    return {
      heat: typeof v.heat === 'number' ? v.heat : 0,
      turn: typeof v.turn === 'number' ? v.turn : -1,
    };
  return { ...COLD };
}

function setHeat(p: Piece, h: Heat): void {
  const st = statusOf(p, 'overdrive');
  if (st) st.v = { heat: h.heat, turn: h.turn };
}

/**
 * Its owner dashed with No Limits (any move of it counts): the first dash of an own turn adds 1
 * heat (more dashes that turn, from extra moves, add nothing). A dash at `HEAT_MAX` burns it out
 * instead: its heat resets and the opponent controls it for their next `BURNOUT_TURNS` turns.
 * The burnout is installed by the card layer (`setController` lives in ops), so the engine core
 * stays free of ops imports.
 */
let burnout: ((ctx: Ctx, p: Piece, to: Side) => void) | null = null;
export function installBurnout(f: (ctx: Ctx, p: Piece, to: Side) => void): void {
  burnout = f;
}

export function noteDash(ctx: Ctx, p: Piece): void {
  if (p.type !== 'L' || p.ctrl !== p.color || !statusOf(p, 'overdrive')) return;
  const own = ctx.s.turn.ownTurn[p.color];
  const h = heatOf(p);
  if (h.turn === own) return;
  if (h.heat < HEAT_MAX) {
    setHeat(p, { heat: h.heat + 1, turn: own });
    return;
  }
  setHeat(p, { heat: 0, turn: own });
  fx(ctx, p, 'burnout');
  burnout?.(ctx, p, otherSide(p.color));
}

/**
 * End of `side`'s turn: a No Limits of theirs that did not dash this turn cools by 1 (Ulo, M10:
 * it used to drop straight to 0), so a red-hot one goes 3, 2, 1, 0 over turns without a dash.
 */
export function coolDashers(ctx: Ctx, side: Side): void {
  const own = ctx.s.turn.ownTurn[side];
  for (const p of ctx.s.pieces) {
    if (p.type !== 'L' || p.color !== side) continue;
    const h = heatOf(p);
    if (h.heat > 0 && h.turn !== own) setHeat(p, { heat: h.heat - 1, turn: h.turn });
  }
}

/** The pieces a Bounce Back controlled by `side` wards: the two most valuable besides him and the king. */
export function wardTargets(s: GameState, side: Side): Piece[] {
  const cands = s.pieces.filter(
    (p) => p.ctrl === side && p.board === 0 && p.sq >= 0 && p.type !== 'K' && p.type !== 'U',
  );
  cands.sort((a, b) => PIECE_VALUE[b.type] - PIECE_VALUE[a.type] || a.id - b.id);
  return cands.slice(0, 2);
}

/**
 * Keep the passives consistent with the board: every Terry / Bounce Back has its status (a
 * revived or FEN-loaded one gets a fresh one), and Warded marks sit exactly on the pieces some
 * Bounce Back protects. Cheap when no Mythic piece is around.
 */
export function refreshMythics(
  ctx: Ctx,
  add: (p: Piece, k: StatusKind, by: Side, v: Status['v']) => void,
  remove: (p: Piece, k: StatusKind) => void,
): void {
  const s = ctx.s;
  let any = false;
  for (const p of s.pieces) {
    if (
      p.type === 'T' ||
      p.type === 'U' ||
      p.type === 'L' ||
      (p.st.length && p.st.some((st) => MYTHIC_STATUSES.has(st.k)))
    ) {
      any = true;
      break;
    }
  }
  if (!any) return;
  const want = new Set<number>();
  const owners: [boolean, boolean] = [false, false];
  for (const p of s.pieces) {
    // A Terry / Bounce Back that became something else (a permanent transform) loses the passive.
    if (p.type !== 'T' && statusOf(p, 'parry')) remove(p, 'parry');
    if (p.type !== 'U' && statusOf(p, 'bounce')) remove(p, 'bounce');
    if (p.type !== 'L' && statusOf(p, 'overdrive')) remove(p, 'overdrive');
    if (p.type === 'L' && !statusOf(p, 'overdrive') && p.sq >= 0) add(p, 'overdrive', p.color, { ...COLD });
    if (p.board !== 0 || p.sq < 0 || p.ctrl === 2) continue;
    if (p.type === 'T' && !statusOf(p, 'parry')) add(p, 'parry', p.ctrl, { ...FRESH_PHASE });
    if (p.type === 'U') {
      if (!statusOf(p, 'bounce')) add(p, 'bounce', p.ctrl, { ...FRESH_PHASE });
      owners[p.ctrl] = true;
    }
  }
  for (const side of [0, 1] as const) if (owners[side]) for (const p of wardTargets(s, side)) want.add(p.id);
  for (const p of s.pieces) {
    const has = isWarded(p);
    if (want.has(p.id) && !has) add(p, 'warded', p.ctrl as Side, null);
    else if (!want.has(p.id) && has) remove(p, 'warded');
  }
}
