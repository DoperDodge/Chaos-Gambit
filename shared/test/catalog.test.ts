/** §12 catalog test: the finished card set matches Appendix A exactly. */
import { describe, expect, it } from 'vitest';
import {
  allCards,
  BESPOKE_KEYS,
  catalogInfo,
  createGame,
  enumerateSequences,
  makeConfig,
  playCtx,
  seedFromInt,
  SIGNATURE_EPICS,
} from '../src/index.js';

const count = <T extends string>(xs: T[]) =>
  xs.reduce<Record<string, number>>((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {});

describe('card catalog (§12)', () => {
  const cards = allCards();

  it('has exactly 253 implemented cards (250 + 3 Mythics, M9 and M10)', () => {
    expect(cards).toHaveLength(253);
    expect(catalogInfo().every((c) => c.implemented)).toBe(true);
  });

  it('rarity totals are C100 / R80 / E50 / L20 / M3', () => {
    expect(count(cards.map((c) => c.rarity))).toEqual({
      common: 100,
      rare: 80,
      epic: 50,
      legendary: 20,
      mythic: 3,
    });
  });

  it('class totals match Appendix A', () => {
    expect(count(cards.map((c) => c.cls))).toEqual({
      stage: 35,
      trap: 34,
      attack: 37,
      effect: 61,
      counter: 22,
      ritual: 21,
      realm: 11,
      chaos: 32,
    });
  });

  it('ids and names are unique; every card has text and an animation spec', () => {
    expect(new Set(cards.map((c) => c.id)).size).toBe(253);
    expect(new Set(cards.map((c) => c.name)).size).toBe(253);
    for (const c of cards) {
      expect(c.text.length, c.id).toBeGreaterThan(0);
      expect(c.anim?.template, c.id).toMatch(/^[a-z]+\.[a-z]+$/);
    }
  });

  it('no Common/Rare/Epic card can pick a king as a target', () => {
    const s = createGame(makeConfig('normal', {}), seedFromInt(1));
    // A middlegame where kings stand next to many pieces of both sides.
    const t = createGame(makeConfig('normal', {}), seedFromInt(1), {
      fen: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 1',
    });
    const kings = (st: typeof s) => st.pieces.filter((p) => p.type === 'K').map((p) => p.id);
    for (const c of cards) {
      if (c.rarity === 'legendary' || c.rarity === 'mythic') continue;
      for (const spec of c.targets)
        if (spec.kind === 'enemyPiece' || spec.kind === 'anyPiece' || spec.kind === 'ownPiece')
          expect(spec.allowKing ?? false, `${c.id} allows a king`).toBe(false);
      for (const st of [s, t])
        for (const side of [0, 1] as const) {
          const seqs = c.targets.length ? enumerateSequences(playCtx(st, side, c, 0), c.targets, 200) : [];
          const k = kings(st);
          expect(
            seqs.some((q) => q.some((pk) => pk.k === 'piece' && k.includes(pk.id))),
            `${c.id} offers a king`,
          ).toBe(false);
        }
    }
  });

  it('every Legendary, Mythic and signature Epic has a bespoke animation (§11)', () => {
    const need = cards.filter(
      (c) => c.rarity === 'legendary' || c.rarity === 'mythic' || SIGNATURE_EPICS.includes(c.id),
    );
    expect(need.length).toBe(23 + SIGNATURE_EPICS.length);
    for (const c of need) expect(c.anim.bespoke, c.id).toBeTruthy();
    for (const c of cards) if (c.anim.bespoke) expect(BESPOKE_KEYS, c.id).toContain(c.anim.bespoke);
  });
});
