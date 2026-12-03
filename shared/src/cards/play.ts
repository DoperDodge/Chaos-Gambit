/**
 * The card play pipeline (§7.6) and every card-layer action (PLAY_CARD, ACTIVATE_PRIMED,
 * WHEEL_CHOICE, REDRAW, PROMPT_RESPONSE, REALM_MOVE, END_LAST_CHANCE).
 *
 *  1 validate   2 pay costs (never refunded)   3 remove card, CARD_PLAYED / CARD_SET
 *  4 Counter window (enemy face-down Counters in set order; first match fires)
 *  5 resolve    6 post-guard: own king not in check (§4.4)   7 onCardPlayed hooks
 */
import { RuleError, type Action } from '../engine/actions.js';
import { buildPosition, inCheck } from '../engine/movegen.js';
import { removeEffect } from '../engine/ops/effects.js';
import { getPlayerStatus } from '../engine/ops/player.js';
import type { Ctx } from '../engine/registry.js';
import { DISCARD_SET_AFTER, canDiscardSet, deepClone, phaseOf } from '../engine/state.js';
import { endGame } from '../engine/turn.js';
import {
  otherSide,
  type CardClass,
  type GameState,
  type Pick,
  type SetCard,
  type Side,
} from '../engine/types.js';
import { cardDef, mustCard } from './catalog.js';
import { CLASS_META } from './classMeta.js';
import { realmMove } from './realms.js';
import { findSequence, validatePicks } from './targets.js';
import type { CardDef, PlayCtx, PlayedInfo, ResolveCtx, TargetSpec, TrapInfo } from './types.js';
import { redraw, wheelChoice } from './wheel.js';

export function playCtx(s: GameState, me: Side, def: CardDef, iid: number): PlayCtx {
  return { s, me, enemy: otherSide(me), def, iid };
}

export function resolveCtx(ctx: Ctx, me: Side, def: CardDef, iid: number): ResolveCtx {
  // Ops see whose card this is (Mythic protections: Warded, Bounce, Parry).
  const by = { side: me, cls: def.cls };
  return { s: ctx.s, me, enemy: otherSide(me), def, iid, ctx: { ...ctx, by }, src: def.id, memo: {} };
}

/** Card plays allowed this turn (base + Double Hand etc.). */
export function cardCap(s: GameState): number {
  return s.config.cardsPerTurn + s.turn.bonusCards;
}

export function isSilenced(s: GameState, side: Side): boolean {
  return !!getPlayerStatus(s, side, 'silenced') || !!getPlayerStatus(s, side, 'cantCard');
}

export function isJammed(s: GameState, side: Side, cls: CardClass): boolean {
  return s.players[side].st.some((st) => st.k === 'jammed' && st.v === cls);
}

/** Why `side` can't play this held card right now (null = playable). Never reads hidden info. */
export function playBlockReason(s: GameState, side: Side, iid: number): string | null {
  const inst = s.players[side].hand.find((c) => c.iid === iid);
  if (!inst) return 'That card is not in your hand.';
  const def = cardDef(inst.id);
  if (!def) return 'This card is not implemented yet.';
  if (s.result) return 'The game is over.';
  if (s.turn.side !== side) return 'Not your turn.';
  const ph = phaseOf(s);
  if (ph !== 'main') return ph === 'extra' ? 'Cards come before your move.' : 'Not now.';
  if (inst.locked && inst.locked > 0)
    return `Locked for ${inst.locked} more turn${inst.locked > 1 ? 's' : ''}.`;
  if (isSilenced(s, side)) return 'You are Silenced.';
  if (isJammed(s, side, def.cls)) return `${CLASS_META[def.cls].name} cards are Jammed.`;
  if (!def.free && s.turn.cardsPlayed >= cardCap(s)) return 'You already played a card this turn.';
  if (def.placement === 'set' && s.players[side].faceDown.length >= s.config.faceDownMax)
    return `You already have ${s.config.faceDownMax} face-down cards.`;
  const c = playCtx(s, side, def, iid);
  const can = def.canPlay ? def.canPlay(c) : true;
  if (can !== true) return can;
  if (def.targets.length && !findSequence(c, def.targets)) return 'No valid targets.';
  return null;
}

/** Does the played card target / affect the counter owner's pieces? (§8.5) */
export function describePlay(s: GameState, side: Side, def: CardDef, picks: Pick[], owner: Side): PlayedInfo {
  let targetPiece: number | undefined;
  let hits = false;
  for (const p of picks) {
    if (p.k === 'piece') {
      const pc = s.pieces.find((x) => x.id === p.id);
      if (pc && pc.ctrl === owner) {
        hits = true;
        targetPiece ??= pc.id;
      }
    }
  }
  if (!hits && def.hostile) hits = true;
  const info: PlayedInfo = { side, def, picks, targetsOwner: hits };
  if (targetPiece !== undefined) info.targetPiece = targetPiece;
  return info;
}

function counterMatches(def: CardDef, played: PlayedInfo): boolean {
  const n = def.counter?.negates;
  if (!n) return false;
  if (played.def.rarity === 'mythic') return false; // Mythics can't be countered (M9)
  if (n.rarity !== 'any' && !n.rarity.includes(played.def.rarity)) return false;
  if (n.cls && !n.cls.includes(played.def.cls)) return false;
  if (n.mustTargetOwner && !played.targetsOwner) return false;
  return true;
}

function revealSet(ctx: Ctx, owner: Side, fd: SetCard, reason: string): void {
  const pl = ctx.s.players[owner];
  pl.faceDown = pl.faceDown.filter((x) => x !== fd);
  ctx.log.emit({ t: 'CARD_REVEALED', side: owner, iid: fd.iid, card: fd.id, reason });
}

/** Step 4. Returns true when the played card is cancelled. */
export function counterWindow(ctx: Ctx, played: PlayedInfo): boolean {
  if (ctx.sim) return false; // rescue search must not read hidden info
  const s = ctx.s;
  const owner = otherSide(played.side);
  for (const fd of [...s.players[owner].faceDown]) {
    const cdef = cardDef(fd.id);
    if (!cdef || !counterMatches(cdef, played)) continue;
    // Bait & Switch on the player's side cancels the first Counter fired at a matching card.
    const bait = s.players[played.side].faceDown.find((x) =>
      cardDef(x.id)?.counter?.baitSwitch?.includes(played.def.rarity),
    );
    if (bait) {
      revealSet(ctx, played.side, bait, 'bait');
      revealSet(ctx, owner, fd, 'baited');
      ctx.log.emit({ t: 'CARD_CANCELLED', side: owner, card: fd.id, by: bait.id, bySide: played.side });
      return false;
    }
    revealSet(ctx, owner, fd, 'counter');
    ctx.log.emit({ t: 'CARD_CANCELLED', side: played.side, card: played.def.id, by: fd.id, bySide: owner });
    cdef.counter?.onFire?.(resolveCtx(ctx, owner, cdef, fd.iid), played, fd);
    return true;
  }
  return false;
}

function ownKingInCheck(s: GameState, side: Side): boolean {
  return inCheck(buildPosition(s, 0), side);
}

function sameRng(a: readonly number[], b: readonly number[]): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function restoreInto(s: GameState, snap: GameState): void {
  const target = s as unknown as Record<string, unknown>;
  const source = snap as unknown as Record<string, unknown>;
  for (const k of Object.keys(target)) if (!(k in source)) delete target[k];
  for (const k of Object.keys(source)) target[k] = deepClone(source[k]);
}

/**
 * Steps 5-6: resolve, then require that the player's own king is not in check (§4.4).
 * Deterministic effects are rejected (the whole action is rolled back); random ones re-resolve
 * with the next RNG draws up to 25 times, then fizzle.
 */
export function resolveGuarded(rc: ResolveCtx, run: () => void): 'ok' | 'fizzled' {
  const s = rc.ctx.s;
  // A card may not put its player's own king into check. (If the king was already in check, the
  // card is allowed; the player still has to get out of check with their move.)
  if (ownKingInCheck(s, rc.me)) {
    run();
    return 'ok';
  }
  const snap = deepClone(s);
  const evLen = rc.ctx.log.list.length;
  const rng0 = [...s.rng];
  run();
  const deferred = () => !!s.realm || !!s.prompt; // checked when the realm / prompt finishes
  if (deferred() || !ownKingInCheck(s, rc.me)) return 'ok';
  if (sameRng(rng0, s.rng)) throw new RuleError('self_check', 'That would leave your king in check.');
  for (let attempt = 1; attempt < 25; attempt++) {
    const rng = [...s.rng];
    restoreInto(s, snap);
    s.rng = rng as GameState['rng'];
    rc.ctx.log.list.length = evLen;
    run();
    if (deferred() || !ownKingInCheck(s, rc.me)) return 'ok';
  }
  const rng = [...s.rng];
  restoreInto(s, snap);
  s.rng = rng as GameState['rng'];
  rc.ctx.log.list.length = evLen;
  rc.ctx.log.emit({ t: 'CARD_FIZZLED', side: rc.me, card: rc.def.id, reason: 'no legal outcome' });
  return 'fizzled';
}

/**
 * Resolve `def` for `side` outside the play pipeline (Mirror Ward, Stolen Fate, Wild Card): no
 * cost, no Counter window, no card-play count. Each attempt draws picks from `pick`; an attempt
 * that would put `side`'s own king in check is rolled back (keeping the advanced RNG). Returns
 * false, with the state untouched, if no attempt works.
 */
export function resolveAs(
  ctx: Ctx,
  side: Side,
  def: CardDef,
  pick: () => Pick[] | null,
  tries = 1,
  o: { withCost?: boolean } = {},
): boolean {
  const s = ctx.s;
  for (let i = 0; i < tries; i++) {
    const picks = pick();
    if (!picks) return false;
    const wasInCheck = ownKingInCheck(s, side);
    const snap = deepClone(s);
    const evLen = ctx.log.list.length;
    const rc = resolveCtx(ctx, side, def, s.nextId++);
    let failed = false;
    try {
      if (o.withCost) def.cost?.(rc, picks);
      def.resolve(rc, picks);
    } catch {
      failed = true; // an effect that can't apply here (stale target...) counts as a failed attempt
    }
    if (!failed && (wasInCheck || !!s.realm || !!s.prompt || !ownKingInCheck(s, side))) return true;
    const rng = [...s.rng];
    restoreInto(s, snap);
    s.rng = rng as GameState['rng'];
    ctx.log.list.length = evLen;
  }
  return false;
}

/** Run `fn`; if it throws, put the state and event log back as they were. */
export function tryRun(ctx: Ctx, fn: () => void): boolean {
  const snap = deepClone(ctx.s);
  const evLen = ctx.log.list.length;
  try {
    fn();
    return true;
  } catch {
    restoreInto(ctx.s, snap);
    ctx.log.list.length = evLen;
    return false;
  }
}

/** Hooks other cards register to react to card plays (Double or Nothing, Harvest...). */
export const CARD_PLAYED_HOOKS: ((ctx: Ctx, side: Side, def: CardDef, picks: Pick[]) => void)[] = [];
/** Wrap a resolution (Double or Nothing: resolve twice / fizzle). */
export const RESOLVE_WRAPPERS: ((rc: ResolveCtx, picks: Pick[], run: () => void) => void)[] = [];

/** Place a set card face-down (Traps / Counters). Not subject to the Counter window. */
export function setFaceDown(rc: ResolveCtx, picks: Pick[]): SetCard {
  const { ctx, def, me } = rc;
  const s = ctx.s;
  const fd: SetCard = {
    iid: rc.iid,
    id: def.id,
    born: s.turn.seq,
    own: s.turn.ownTurn[me],
    n: def.counter ? (def.counter.expiry ?? s.config.counterExpiryTurns) : (def.trap?.expiry ?? -1),
  };
  const sqPick = picks.find((p) => p.k === 'sq');
  const piecePick = picks.find((p) => p.k === 'piece');
  if (def.trap?.anchor === 'square' && sqPick && sqPick.k === 'sq') {
    fd.sq = sqPick.sq;
    fd.board = 0;
  }
  if (def.trap?.anchor === 'piece' && piecePick && piecePick.k === 'piece') fd.pieceId = piecePick.id;
  const typePick = picks.find((p) => p.k === 'type');
  if (typePick && typePick.k === 'type') fd.choice = typePick.t;
  s.players[me].faceDown.push(fd);
  ctx.log.emitPrivate(
    me,
    {
      t: 'CARD_SET',
      side: me,
      iid: fd.iid,
      card: def.id,
      cls: def.cls,
      ...(fd.sq !== undefined ? { sq: fd.sq } : {}),
      ...(fd.pieceId !== undefined ? { pid: fd.pieceId } : {}),
    },
    { t: 'CARD_SET', side: me },
  );
  def.trap?.onSet?.(rc, fd, picks);
  return fd;
}

/** PLAY_CARD (§7.6). */
export function playCard(ctx: Ctx, side: Side, iid: number, picks: Pick[]): void {
  const s = ctx.s;
  const why = playBlockReason(s, side, iid);
  if (why) throw new RuleError('cannot_play', why);
  const pl = s.players[side];
  const inst = pl.hand.find((c) => c.iid === iid)!;
  const def = mustCard(inst.id);
  const c = playCtx(s, side, def, iid);
  const bad = validatePicks(c, def.targets, picks);
  if (bad) throw new RuleError('bad_targets', bad);
  const rc = resolveCtx(ctx, side, def, iid);

  pl.hand = pl.hand.filter((x) => x.iid !== iid);
  if (!def.free) s.turn.cardsPlayed++;
  s.turn.noProgress = 0;
  s.history.reps = [];
  s.turn.mateChecked = false;

  if (def.placement === 'set') {
    setFaceDown(rc, picks);
    for (const h of CARD_PLAYED_HOOKS) h(ctx, side, def, picks);
    return;
  }

  ctx.log.emit({
    t: 'CARD_PLAYED',
    side,
    iid,
    card: def.id,
    rarity: def.rarity,
    cls: def.cls,
    picks,
    ...(def.free ? { free: true } : {}),
  });
  def.cost?.(rc, picks);
  if (counterWindow(ctx, describePlay(s, side, def, picks, otherSide(side)))) {
    if (def.consumesMove) s.turn.moved = true;
    return;
  }
  const run = () => {
    let body = () => def.resolve(rc, picks);
    for (const w of RESOLVE_WRAPPERS) {
      const inner = body;
      body = () => w(rc, picks, inner);
    }
    body();
  };
  resolveGuarded(rc, run);
  if (def.consumesMove && !s.realm) s.turn.moved = true;
  for (const h of CARD_PLAYED_HOOKS) h(ctx, side, def, picks);
}

// ---------------------------------------------------------------------------------------------
// Traps
// ---------------------------------------------------------------------------------------------

/** Spring a face-down trap of `owner` (trap-negating Counters of the victim get a chance first). */
export function springTrap(ctx: Ctx, owner: Side, fd: SetCard, info: TrapInfo): void | 'reverse' | 'negate' {
  const s = ctx.s;
  const def = mustCard(fd.id);
  const victimSide = otherSide(owner);
  revealSet(ctx, owner, fd, 'trap');
  ctx.log.emit({
    t: 'TRAP_SPRUNG',
    side: owner,
    iid: fd.iid,
    card: fd.id,
    ...(info.sq !== undefined ? { sq: info.sq } : {}),
    ...(info.intruder ? { pid: info.intruder.id } : {}),
  });
  if (!ctx.sim) {
    const neg = s.players[victimSide].faceDown.find((x) =>
      cardDef(x.id)?.counter?.trapRarity?.includes(def.rarity),
    );
    if (neg) {
      revealSet(ctx, victimSide, neg, 'counter');
      ctx.log.emit({ t: 'CARD_CANCELLED', side: owner, card: fd.id, by: neg.id, bySide: victimSide });
      return;
    }
  }
  return def.trap!.fire(resolveCtx(ctx, owner, def, fd.iid), info);
}

// ---------------------------------------------------------------------------------------------
// Primed cards (two-phase rituals)
// ---------------------------------------------------------------------------------------------

export function activateBlockReason(s: GameState, side: Side, iid: number): string | null {
  const pr = s.players[side].primed.find((x) => x.iid === iid);
  if (!pr) return 'Nothing primed.';
  if (s.turn.side !== side || phaseOf(s) !== 'main') return 'Activate it on your turn, before your move.';
  if (pr.born === s.turn.seq) return 'It can be activated from your next turn.';
  if (pr.n <= 0) return 'The window has closed.';
  const def = mustCard(pr.id);
  if (!def.primed) return 'Not a primed card.';
  const c = playCtx(s, side, def, iid);
  const can = def.primed.canActivate ? def.primed.canActivate(c, pr) : true;
  if (can !== true) return can;
  if (def.primed.targets.length && !findSequence(c, def.primed.targets)) return 'No valid targets.';
  return null;
}

export function activatePrimed(ctx: Ctx, side: Side, iid: number, picks: Pick[]): void {
  const s = ctx.s;
  const why = activateBlockReason(s, side, iid);
  if (why) throw new RuleError('cannot_activate', why);
  const pr = s.players[side].primed.find((x) => x.iid === iid)!;
  const def = mustCard(pr.id);
  const c = playCtx(s, side, def, iid);
  const bad = validatePicks(c, def.primed!.targets, picks);
  if (bad) throw new RuleError('bad_targets', bad);
  s.players[side].primed = s.players[side].primed.filter((x) => x !== pr);
  ctx.log.emit({ t: 'PRIMED_ACTIVATED', side, iid, card: def.id });
  const rc = resolveCtx(ctx, side, def, iid);
  resolveGuarded(rc, () => def.primed!.activate(rc, picks, pr));
  s.turn.mateChecked = false;
}

// ---------------------------------------------------------------------------------------------
// Prompts: choices a player makes outside their own card play (Switcheroo, Parry, Stolen Fate)
// ---------------------------------------------------------------------------------------------

export interface PromptHandler {
  k: string;
  /** Card whose context is used for target enumeration (attack protection etc.). */
  card(s: GameState, d: Record<string, unknown>): string;
  targets(s: GameState, side: Side, d: Record<string, unknown>): TargetSpec[];
  /** picks === null: declined / timed out (handler applies its default). */
  resolve(ctx: Ctx, side: Side, d: Record<string, unknown>, picks: Pick[] | null): void;
}

export const PROMPTS: Record<string, PromptHandler | undefined> = Object.create(null) as Record<
  string,
  PromptHandler | undefined
>;
export function registerPrompt(h: PromptHandler): void {
  PROMPTS[h.k] = h;
}

export function openPrompt(
  ctx: Ctx,
  side: Side,
  k: string,
  d: Record<string, unknown>,
  optional = true,
): void {
  ctx.s.prompt = { id: ctx.s.nextId++, side, k, optional, d: JSON.parse(JSON.stringify(d)) };
  ctx.log.emit({ t: 'PROMPT', side, k });
}

export function promptCtx(s: GameState, side: Side): PlayCtx | null {
  const p = s.prompt;
  if (!p) return null;
  const h = PROMPTS[p.k];
  if (!h) return null;
  return playCtx(s, side, mustCard(h.card(s, p.d)), 0);
}

function respondPrompt(ctx: Ctx, side: Side, picks: Pick[] | null): void {
  const s = ctx.s;
  const p = s.prompt;
  if (!p || p.side !== side) throw new RuleError('no_prompt', 'Nothing to answer.');
  const h = PROMPTS[p.k];
  if (!h) throw new RuleError('no_prompt', 'Unknown prompt.');
  if (picks) {
    const c = playCtx(s, side, mustCard(h.card(s, p.d)), 0);
    const bad = validatePicks(c, h.targets(s, side, p.d), picks);
    if (bad) throw new RuleError('bad_targets', bad);
  }
  s.prompt = null;
  h.resolve(ctx, side, p.d, picks);
  s.turn.mateChecked = false;
}

// ---------------------------------------------------------------------------------------------

/**
 * DISCARD_SET: take one of your own Traps or Counters off the table once it has been there for
 * DISCARD_SET_AFTER of your turns, making room to set another. Free (no card play, no move); the
 * opponent only sees a face-down card leave the table.
 */
export function discardSet(ctx: Ctx, side: Side, iid: number): void {
  const s = ctx.s;
  if (s.turn.side !== side || phaseOf(s) !== 'main')
    throw new RuleError('phase', 'Discard a set card on your turn, before you move.');
  const pl = s.players[side];
  const fd = pl.faceDown.find((x) => x.iid === iid);
  if (!fd) throw new RuleError('no_card', 'No such face-down card.');
  if (!canDiscardSet(s, side, fd))
    throw new RuleError('too_soon', `A set card can be discarded after ${DISCARD_SET_AFTER} of your turns.`);
  pl.faceDown = pl.faceDown.filter((x) => x !== fd);
  // A trap's hidden zone goes with it (No Man's Land's mines).
  for (const e of [...s.effects])
    if (e.owner === side && e.hidden && e.src === fd.id) removeEffect(ctx, e, 'spent');
  pl.discardCount++;
  ctx.log.emitPrivate(
    side,
    { t: 'CARD_DISCARDED', side, iid, card: fd.id, rarity: mustCard(fd.id).rarity, reason: 'unset' },
    { t: 'CARD_DISCARDED', side, reason: 'unset' },
  );
}

export function handleCardAction(ctx: Ctx, actor: Side, a: Action): void {
  const s = ctx.s;
  switch (a.t) {
    case 'PLAY_CARD':
      if (s.turn.side !== actor) throw new RuleError('not_your_turn', 'It is not your turn.');
      playCard(ctx, actor, a.iid, a.picks);
      return;
    case 'ACTIVATE_PRIMED':
      activatePrimed(ctx, actor, a.iid, a.picks);
      return;
    case 'WHEEL_CHOICE':
      wheelChoice(ctx, actor, a.choice, a.swap);
      return;
    case 'REDRAW':
      if (s.turn.side !== actor || phaseOf(s) !== 'main')
        throw new RuleError('phase', 'Redraw before your move.');
      redraw(ctx, actor);
      s.turn.mateChecked = false;
      return;
    case 'DISCARD_SET':
      discardSet(ctx, actor, a.iid);
      return;
    case 'PROMPT_RESPONSE':
      respondPrompt(ctx, actor, a.picks);
      return;
    case 'REALM_MOVE':
      realmMove(ctx, actor, a.from, a.to);
      return;
    case 'END_LAST_CHANCE': {
      if (s.turn.side !== actor || !s.turn.lastChance) throw new RuleError('phase', 'No Last Chance to end.');
      const kind = s.turn.lastChance.kind;
      endGame(
        ctx,
        kind === 'mate'
          ? { winner: otherSide(actor), reason: 'checkmate' }
          : { winner: null, reason: 'stalemate' },
      );
      return;
    }
    default:
      throw new RuleError('unknown', `Unknown action ${a.t}`);
  }
}
