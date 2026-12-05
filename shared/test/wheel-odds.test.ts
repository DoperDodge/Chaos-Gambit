/**
 * Wheel odds and pity against their targets (§2 #5, #6; M7). Statistical: tolerances are about
 * 4 standard errors, and every run is seeded, so these never flake.
 */
import { describe, expect, it } from 'vitest';
import {
  EventLog,
  cardDef,
  createGame,
  makeConfig,
  seedFromInt,
  spinWheel,
  type GameConfig,
  type GameState,
  type Rarity,
  type WheelKind,
} from '../src/index.js';

const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];

/** Spin `n` times for White; `before` may set up each spin (e.g. force the pity counter). */
function spins(
  n: number,
  o: { config?: Partial<GameConfig>; before?: (s: GameState) => void; kind?: WheelKind; seed?: number } = {},
) {
  const s = createGame(makeConfig('normal', o.config), seedFromInt(o.seed ?? 11));
  const log = new EventLog();
  const counts: Record<Rarity, number> = { common: 0, rare: 0, epic: 0, legendary: 0, mythic: 0 };
  let pity = 0;
  for (let i = 0; i < n; i++) {
    const pl = s.players[0];
    pl.hand = [];
    pl.pendingWheel = [];
    o.before?.(s);
    if (pl.spinsSinceEpic >= s.config.pityAfter) pity++;
    const inst = spinWheel({ s, log }, 0, { how: 'test', ...(o.kind ? { kind: o.kind } : {}) });
    const got = inst
      ? [...pl.hand, ...pl.pendingWheel.map((w) => w.card)].find((c) => c.iid === inst.iid)
      : null;
    if (!got) throw new Error('no card');
    counts[RARITY_OF(got.id)]++;
  }
  return { counts, pity, s };
}

const RARITY_OF = (id: string): Rarity => cardDef(id)!.rarity;

const share = (c: Record<Rarity, number>, n: number) =>
  Object.fromEntries(RARITIES.map((r) => [r, c[r] / n])) as Record<Rarity, number>;

describe('wheel odds and pity (M7)', () => {
  it('without pity the normal wheel lands 50/30/15/5', () => {
    const n = 20000;
    const { counts } = spins(n, { before: (s) => (s.players[0].spinsSinceEpic = 0) });
    const p = share(counts, n);
    expect(Math.abs(p.common - 0.5)).toBeLessThan(0.015);
    expect(Math.abs(p.rare - 0.3)).toBeLessThan(0.014);
    expect(Math.abs(p.epic - 0.15)).toBeLessThan(0.011);
    expect(Math.abs(p.legendary - 0.05)).toBeLessThan(0.007);
  });

  it('under pity Epic and Legendary weights double (50/30/30/10 of 120)', () => {
    const n = 20000;
    const { counts } = spins(n, { before: (s) => (s.players[0].spinsSinceEpic = s.config.pityAfter) });
    const p = share(counts, n);
    expect(Math.abs(p.epic + p.legendary - 1 / 3)).toBeLessThan(0.014);
    expect(Math.abs(p.legendary - 10 / 120)).toBeLessThan(0.008);
    expect(Math.abs(p.common - 50 / 120)).toBeLessThan(0.015);
  });

  it('the counter resets on Epic+, counts other normal spins, ignores special wheels', () => {
    const s = createGame(makeConfig('normal'), seedFromInt(5));
    const log = new EventLog();
    const pl = s.players[0];
    for (let i = 0; i < 300; i++) {
      pl.hand = [];
      pl.pendingWheel = [];
      const before = pl.spinsSinceEpic;
      const inst = spinWheel({ s, log }, 0, { how: 'test' })!;
      const r = RARITY_OF(inst.id);
      expect(pl.spinsSinceEpic).toBe(r === 'epic' || r === 'legendary' || r === 'mythic' ? 0 : before + 1);
    }
    pl.spinsSinceEpic = 3;
    for (let i = 0; i < 20; i++) {
      pl.hand = [];
      pl.pendingWheel = [];
      spinWheel({ s, log }, 0, { how: 'test', kind: 'altar' });
      spinWheel({ s, log }, 0, { how: 'test', kind: 'cr' });
    }
    expect(pl.spinsSinceEpic).toBe(3);
  });

  it('in the long run the wheel matches the pity chain: about 48.0/28.8/17.2/5.7/0.25, 22.4 % under pity', () => {
    // Markov chain on the counter: P(Epic+) ~ 0.2 below 5, ~1/3 at 5+; the pity state holds
    // pi0 * (1-p)^5 / q of the mass. See stationaryOdds in tools/sim/sim.ts.
    const n = 40000;
    const { counts, pity } = spins(n, { seed: 23 });
    const p = share(counts, n);
    expect(Math.abs(p.common - 0.4801)).toBeLessThan(0.011);
    expect(Math.abs(p.rare - 0.2881)).toBeLessThan(0.01);
    expect(Math.abs(p.epic - 0.172)).toBeLessThan(0.008);
    expect(Math.abs(p.legendary - 0.0573)).toBeLessThan(0.005);
    // M9: ~100 Mythics expected in 40k spins (sd ~10).
    expect(Math.abs(p.mythic - 0.0025)).toBeLessThan(0.0008);
    expect(Math.abs(pity / n - 0.224)).toBeLessThan(0.012);
  });

  it('Mythics never come off special wheels or a wheel with Mythics switched off (M9)', () => {
    const off = spins(4000, { config: { disableMythic: true }, seed: 5 });
    expect(off.counts.mythic).toBe(0);
    expect(off.counts.common).toBeGreaterThan(0);
    // a huge Mythic weight shows the switch and the special wheels really ignore it
    const heavy = { wheelWeights: { common: 50, rare: 30, epic: 15, legendary: 5, mythic: 1000 } };
    expect(spins(200, { config: heavy, seed: 6 }).counts.mythic).toBeGreaterThan(150);
    expect(spins(200, { config: { ...heavy, disableMythic: true }, seed: 6 }).counts.mythic).toBe(0);
    for (const kind of ['cr', 'scratch', 'altar', 'deck', 'legendary'] as const)
      expect(spins(200, { config: heavy, kind, seed: 7 }).counts.mythic, kind).toBe(0);
  });

  it('disableLegendary removes Legendaries from the normal wheel, pity included', () => {
    const { counts } = spins(3000, {
      config: { disableLegendary: true },
      before: (s) => (s.players[0].spinsSinceEpic = 9),
    });
    expect(counts.legendary).toBe(0);
    expect(counts.epic).toBeGreaterThan(0);
  });
});
