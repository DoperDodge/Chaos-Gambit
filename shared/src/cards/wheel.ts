/**
 * The wheel and card economy (§2 #3-8, §5). Server-authoritative: all rolls use state.rng.
 */
import { addPlayerStatus, consumeCharge, getPlayerStatus, playerStatuses } from '../engine/ops/player.js';
import type { Ctx } from '../engine/registry.js';
import { rngInt, rngPick, rngWeighted } from '../engine/rng.js';
import { RuleError } from '../engine/actions.js';
import type { CardInstance, GameState, PendingWheel, Rarity, Side } from '../engine/types.js';
import { allCards, mustCard } from './catalog.js';
import { RARITY_BY_RANK, rarityRank } from './classMeta.js';

/** 20 wedges, 10/6/3/1, so the picture equals the odds (§2 #5). */
export const WEDGES: readonly Rarity[] = [
  'common',
  'rare',
  'common',
  'epic',
  'common',
  'rare',
  'common',
  'common',
  'rare',
  'legendary',
  'common',
  'rare',
  'common',
  'epic',
  'common',
  'rare',
  'common',
  'common',
  'rare',
  'epic',
];

/** Special wheels used by cards. `normal` uses the configured weights (+ pity and modifiers). */
export type WheelKind =
  | 'normal'
  | 'cr'
  | 'common'
  | 'rare'
  | 'epic'
  | 'legendary'
  | 'scratch'
  | 'altar'
  | 'deck';

/** Odds of the special wheels (the client draws their tickets from these, §2 #5). */
export const SPECIAL_WEIGHTS: Record<Exclude<WheelKind, 'normal'>, Partial<Record<Rarity, number>>> = {
  cr: { common: 50, rare: 30 },
  common: { common: 1 },
  rare: { rare: 1 },
  epic: { epic: 1 },
  legendary: { legendary: 1 },
  scratch: { common: 60, rare: 30, epic: 10 },
  altar: { epic: 80, legendary: 20 },
  deck: { rare: 60, epic: 30, legendary: 10 },
};

export function handCapacity(s: GameState, side: Side): number {
  let cap = s.players[side].slots;
  for (const st of playerStatuses(s, side, 'slotBonus')) cap += typeof st.v === 'number' ? st.v : 1;
  return cap;
}

/** Card ids `side` may not receive now: held, set face-down, primed or pending (§2 #7). */
export function excludedIds(s: GameState, side: Side): Set<string> {
  const p = s.players[side];
  const out = new Set<string>();
  for (const c of p.hand) out.add(c.id);
  for (const c of p.faceDown) out.add(c.id);
  for (const c of p.primed) out.add(c.id);
  for (const w of p.pendingWheel) out.add(w.card.id);
  return out;
}

/** Eligible card ids of a rarity (catalog order). */
export function eligiblePool(s: GameState, side: Side, rarity: Rarity, extraExclude?: Set<string>): string[] {
  if (rarity === 'mythic' && s.config.disableMythic) return [];
  const ex = excludedIds(s, side);
  const allow = s.config.cardPool && s.config.cardPool.length ? new Set(s.config.cardPool) : null;
  return allCards()
    .filter(
      (d) => d.rarity === rarity && !ex.has(d.id) && !extraExclude?.has(d.id) && (!allow || allow.has(d.id)),
    )
    .map((d) => d.id);
}

/** Pick a card of `rarity`, stepping down a rarity when the pool is empty (§5). */
export function pickCardId(
  ctx: Ctx,
  side: Side,
  rarity: Rarity,
  extraExclude?: Set<string>,
): { id: string; rarity: Rarity } | null {
  for (let r = rarityRank(rarity); r >= 0; r--) {
    const rr = RARITY_BY_RANK[r]!;
    const pool = eligiblePool(ctx.s, side, rr, extraExclude);
    if (pool.length) return { id: rngPick(ctx.s.rng, pool), rarity: rr };
  }
  // Nothing below: try above (tiny pools in Sandbox / wave fuzz).
  for (let r = rarityRank(rarity) + 1; r < RARITY_BY_RANK.length; r++) {
    const rr = RARITY_BY_RANK[r]!;
    const pool = eligiblePool(ctx.s, side, rr, extraExclude);
    if (pool.length) return { id: rngPick(ctx.s.rng, pool), rarity: rr };
  }
  return null;
}

function weightsFor(ctx: Ctx, side: Side, kind: WheelKind): Record<Rarity, number> {
  const s = ctx.s;
  // Mythics only ever come off the regular wheel (M9).
  const base: Record<Rarity, number> =
    kind === 'normal'
      ? // configs from before M9 carry no Mythic weight
        { ...s.config.wheelWeights, mythic: s.config.wheelWeights.mythic ?? 0 }
      : { common: 0, rare: 0, epic: 0, legendary: 0, mythic: 0, ...SPECIAL_WEIGHTS[kind] };
  if (kind === 'normal') {
    const pl = s.players[side];
    if (pl.spinsSinceEpic >= s.config.pityAfter) {
      base.epic *= 2;
      base.legendary *= 2;
    }
    if (getPlayerStatus(s, side, 'wheelRareBoost')) base.rare *= 2;
    if (getPlayerStatus(s, side, 'wheelMinRare')) base.common = 0;
  }
  if (s.config.disableLegendary) base.legendary = 0;
  if (s.config.disableMythic) base.mythic = 0;
  return base;
}

function rollRarity(ctx: Ctx, side: Side, kind: WheelKind): Rarity {
  const w = weightsFor(ctx, side, kind);
  const order = RARITY_BY_RANK;
  let r =
    order[
      rngWeighted(
        ctx.s.rng,
        order.map((x) => w[x]),
      )
    ]!;
  if (kind === 'normal') {
    const clover = getPlayerStatus(ctx.s, side, 'wheelCommonReroll');
    if (r === 'common' && clover) {
      consumeCharge(ctx, side, clover);
      r =
        order[
          rngWeighted(
            ctx.s.rng,
            order.map((x) => w[x]),
          )
        ]!;
    }
    const boost = getPlayerStatus(ctx.s, side, 'wheelRareBoost');
    if (boost) consumeCharge(ctx, side, boost);
    const min = getPlayerStatus(ctx.s, side, 'wheelMinRare');
    if (min) consumeCharge(ctx, side, min);
  }
  return r;
}

function wedgeFor(ctx: Ctx, rarity: Rarity, kind: WheelKind): number {
  if (kind !== 'normal') return 0;
  const idx: number[] = [];
  WEDGES.forEach((r, i) => r === rarity && idx.push(i));
  return idx.length ? idx[rngInt(ctx.s.rng, idx.length)]! : 0;
}

export function newInstance(ctx: Ctx, id: string): CardInstance {
  return { iid: ctx.s.nextId++, id, got: ctx.s.turn.seq };
}

export interface SpinOpts {
  kind?: WheelKind;
  /** Why the spin happened (event text): 'turn', card id, ... */
  how: string;
  /** Allow the owner to reroll once (Foresight). */
  foresight?: boolean;
  exclude?: Set<string>;
}

/** Spin a wheel for `side` and deliver the card (full-hand rules). Returns the instance or null. */
export function spinWheel(ctx: Ctx, side: Side, o: SpinOpts): CardInstance | null {
  const s = ctx.s;
  const kind = o.kind ?? 'normal';
  const rolled = rollRarity(ctx, side, kind);
  const picked = pickCardId(ctx, side, rolled, o.exclude);
  if (!picked) return null;
  const rarity = picked.rarity;
  const wedge = wedgeFor(ctx, rarity, kind);
  if (kind === 'normal') {
    const pl = s.players[side];
    pl.spinsSinceEpic = rarityRank(rarity) >= 2 ? 0 : pl.spinsSinceEpic + 1;
  }
  ctx.log.emitPrivate(
    side,
    { t: 'WHEEL_SPUN', side, wheel: kind, rarity, wedge, card: picked.id },
    s.config.publicRarity ? { t: 'WHEEL_SPUN', side, wheel: kind, rarity, wedge } : undefined,
  );
  const inst = newInstance(ctx, picked.id);
  let foresight = !!o.foresight;
  const fs = kind === 'normal' ? getPlayerStatus(s, side, 'foresight') : undefined;
  if (fs) {
    foresight = true;
    consumeCharge(ctx, side, fs);
  }
  deliver(ctx, side, inst, rarity, wedge, kind, o.how, foresight);
  return inst;
}

/** Put a card into the hand, or queue a Swap/Decline (or Keep/Reroll) decision. */
export function deliver(
  ctx: Ctx,
  side: Side,
  inst: CardInstance,
  rarity: Rarity,
  wedge: number,
  wheel: string,
  how: string,
  canReroll = false,
): void {
  const pl = ctx.s.players[side];
  if (!canReroll && pl.hand.length < handCapacity(ctx.s, side) && pl.pendingWheel.length === 0) {
    pl.hand.push(inst);
    ctx.log.emitPrivate(
      side,
      { t: 'CARD_GAINED', side, rarity, iid: inst.iid, card: inst.id, how },
      { t: 'CARD_GAINED', side, rarity, how },
    );
    return;
  }
  const pw: PendingWheel = { card: inst, rarity, wedge, wheel };
  if (canReroll) pw.canReroll = true;
  pl.pendingWheel.push(pw);
  ctx.log.emitPrivate(
    side,
    { t: 'WHEEL_PENDING', side, card: inst.id, rarity },
    { t: 'WHEEL_PENDING', side, rarity },
  );
}

/** Give a specific card (Heist, Stolen Fate...). Full-hand rules apply. */
export function grantCard(ctx: Ctx, side: Side, id: string, how: string): CardInstance {
  const inst = newInstance(ctx, id);
  deliver(ctx, side, inst, mustCard(id).rarity, 0, 'grant', how);
  return inst;
}

/** A free card of a fixed rarity (Looter, Salvage, Bluff...). Shown as a small special wheel. */
export function freeCard(ctx: Ctx, side: Side, rarity: Rarity, how: string): CardInstance | null {
  const kind: WheelKind =
    rarity === 'common' ? 'common' : rarity === 'rare' ? 'rare' : rarity === 'epic' ? 'epic' : 'altar';
  return spinWheel(ctx, side, { kind, how });
}

export function discardCard(
  ctx: Ctx,
  side: Side,
  iid: number,
  reason: string,
  opts: { force?: boolean; reveal?: boolean } = {},
): CardInstance | null {
  const pl = ctx.s.players[side];
  const i = pl.hand.findIndex((c) => c.iid === iid);
  if (i < 0) return null;
  const card = pl.hand[i]!;
  if (card.keep && !opts.force) return null;
  pl.hand.splice(i, 1);
  pl.discardCount++;
  const rarity = mustCard(card.id).rarity;
  const full = { t: 'CARD_DISCARDED' as const, side, rarity, iid, card: card.id, reason };
  if (opts.reveal) ctx.log.emit(full);
  else ctx.log.emitPrivate(side, full, { t: 'CARD_DISCARDED', side, rarity, reason });
  return card;
}

/** Resolve the first pending wheel decision of `side`. */
export function wheelChoice(
  ctx: Ctx,
  side: Side,
  choice: 'take' | 'decline' | 'reroll' | 'swap',
  swap?: number,
): void {
  const s = ctx.s;
  const pl = s.players[side];
  const pw = pl.pendingWheel[0];
  if (!pw) throw new RuleError('no_wheel', 'There is no wheel result waiting.');
  const cap = handCapacity(s, side);
  switch (choice) {
    case 'take': {
      if (pl.hand.length >= cap) throw new RuleError('hand_full', 'Your hand is full: swap or decline.');
      pl.pendingWheel.shift();
      pl.hand.push(pw.card);
      ctx.log.emitPrivate(
        side,
        { t: 'CARD_GAINED', side, rarity: pw.rarity, iid: pw.card.iid, card: pw.card.id, how: 'wheel' },
        { t: 'CARD_GAINED', side, rarity: pw.rarity, how: 'wheel' },
      );
      return;
    }
    case 'swap': {
      const out = pl.hand.find((c) => c.iid === swap);
      if (!out) throw new RuleError('bad_swap', 'Pick a held card to swap out.');
      if (out.keep) throw new RuleError('keepsake', 'A Keepsake card cannot be discarded.');
      pl.pendingWheel.shift();
      discardCard(ctx, side, out.iid, 'swap');
      pl.hand.push(pw.card);
      ctx.log.emitPrivate(
        side,
        { t: 'CARD_GAINED', side, rarity: pw.rarity, iid: pw.card.iid, card: pw.card.id, how: 'swap' },
        { t: 'CARD_GAINED', side, rarity: pw.rarity, how: 'swap' },
      );
      return;
    }
    case 'decline': {
      pl.pendingWheel.shift();
      pl.discardCount++;
      ctx.log.emitPrivate(
        side,
        {
          t: 'CARD_DISCARDED',
          side,
          rarity: pw.rarity,
          iid: pw.card.iid,
          card: pw.card.id,
          reason: 'declined',
        },
        { t: 'CARD_DISCARDED', side, rarity: pw.rarity, reason: 'declined' },
      );
      return;
    }
    case 'reroll': {
      if (!pw.canReroll) throw new RuleError('no_reroll', 'No reroll available.');
      pl.pendingWheel.shift();
      const kind = (pw.wheel === 'grant' ? 'normal' : pw.wheel) as WheelKind;
      const rolled = rollRarity(ctx, side, kind);
      const picked = pickCardId(ctx, side, rolled, new Set([pw.card.id]));
      if (!picked) return;
      const wedge = wedgeFor(ctx, picked.rarity, kind);
      ctx.log.emitPrivate(
        side,
        { t: 'WHEEL_SPUN', side, wheel: kind, rarity: picked.rarity, wedge, card: picked.id, reroll: true },
        s.config.publicRarity
          ? { t: 'WHEEL_SPUN', side, wheel: kind, rarity: picked.rarity, wedge, reroll: true }
          : undefined,
      );
      deliver(ctx, side, newInstance(ctx, picked.id), picked.rarity, wedge, kind, 'reroll');
      return;
    }
  }
}

/** Redraw (§2 #8): discard held cards (Keepsakes stay), draw up to capacity, distinct. */
export function redraw(ctx: Ctx, side: Side): void {
  const s = ctx.s;
  const pl = s.players[side];
  if (pl.redrawTokens < 1) throw new RuleError('no_token', 'No Redraw token banked.');
  pl.redrawTokens--;
  const discarded = new Set<string>();
  for (const c of [...pl.hand]) {
    if (c.keep) continue;
    discarded.add(c.id);
    discardCard(ctx, side, c.iid, 'redraw');
  }
  const want = handCapacity(s, side) - pl.hand.length;
  ctx.log.emit({ t: 'REDRAW', side, n: want });
  const drawn = new Set<string>();
  for (let i = 0; i < want; i++) {
    const rarity = rollRarity(ctx, side, 'normal');
    const exclude = new Set([...discarded, ...drawn]);
    const picked = pickCardId(ctx, side, rarity, exclude);
    if (!picked) break;
    drawn.add(picked.id);
    const wedge = wedgeFor(ctx, picked.rarity, 'normal');
    ctx.log.emitPrivate(
      side,
      { t: 'WHEEL_SPUN', side, wheel: 'normal', rarity: picked.rarity, wedge, card: picked.id },
      s.config.publicRarity
        ? { t: 'WHEEL_SPUN', side, wheel: 'normal', rarity: picked.rarity, wedge }
        : undefined,
    );
    const inst = newInstance(ctx, picked.id);
    pl.hand.push(inst);
    ctx.log.emitPrivate(
      side,
      { t: 'CARD_GAINED', side, rarity: picked.rarity, iid: inst.iid, card: inst.id, how: 'redraw' },
      { t: 'CARD_GAINED', side, rarity: picked.rarity, how: 'redraw' },
    );
  }
}

/** Turn-start economy: the wheel every `wheelEvery` own turns, Redraw token every `redrawEvery`. */
export function turnStartEconomy(ctx: Ctx, side: Side): void {
  const s = ctx.s;
  const own = s.turn.ownTurn[side];
  if (s.config.redrawEvery > 0 && own % s.config.redrawEvery === 0) {
    const pl = s.players[side];
    pl.redrawTokens = Math.min(1, pl.redrawTokens + 1);
  }
  if (s.config.wheelEvery > 0 && own % s.config.wheelEvery === 0) spinWheel(ctx, side, { how: 'turn' });
}

export function addWheelCharges(
  ctx: Ctx,
  side: Side,
  k: 'wheelRareBoost' | 'wheelCommonReroll' | 'wheelMinRare' | 'foresight',
  charges: number,
  src: string,
): void {
  const existing = getPlayerStatus(ctx.s, side, k);
  if (existing) {
    existing.v = (typeof existing.v === 'number' ? existing.v : 1) + charges;
    return;
  }
  addPlayerStatus(ctx, side, k, { n: -1, tick: 'none', by: side, src, v: charges });
}
