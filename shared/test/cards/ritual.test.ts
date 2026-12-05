/** Hand-written RITUAL card tests (§12). Hercules: anchors.test.ts; Blood for Cards core: breadth. */
import { describe, expect, it } from 'vitest';
import {
  apply,
  eventsFor,
  getPlayerStatus,
  legalMovesFor,
  mustCard,
  phaseOf,
  projectFor,
} from '../../src/index.js';
import {
  at,
  CARD,
  cardGame,
  giveStatus,
  hasSt,
  iidOf,
  moves,
  mv,
  P,
  playCardOk,
  Q,
  tryPlay,
  TY,
} from '../helpers/cards.js';

const ok = (s: Parameters<typeof tryPlay>[0], id: string, picks: Parameters<typeof tryPlay>[3] = []) =>
  tryPlay(s, 0, id, picks).ok;

describe('RIT-C01 Pawn Offering', () => {
  it('sacrifice a pawn: another of your pieces is Shielded for 3 turns', () => {
    let s = cardGame({ hands: [['RIT-C01'], []] });
    s = playCardOk(s, 0, 'RIT-C01', [P(s, 'a2'), P(s, 'b1')]);
    expect(at(s, 'a2')).toBeUndefined();
    expect(s.players[0].captured.at(-1)?.fate).toBe('sacrificed');
    expect(at(s, 'b1')!.st.find((x) => x.k === 'shielded')?.n).toBe(3);
  });
  it('not the same pawn twice, not a Marked piece', () => {
    const s = cardGame({ hands: [['RIT-C01'], []] });
    expect(ok(s, 'RIT-C01', [P(s, 'a2'), P(s, 'a2')])).toBe(false);
    giveStatus(s, 'b1', 'marked', 6, 1);
    expect(ok(s, 'RIT-C01', [P(s, 'a2'), P(s, 'b1')])).toBe(false);
  });
});

describe('RIT-C02 Blood for Cards', () => {
  it('a Shielded pawn can still be sacrificed; no pawn, no ritual', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['RIT-C02'], []] });
    giveStatus(s, 'h2', 'shielded', 2, 0);
    s = playCardOk(s, 0, 'RIT-C02', [P(s, 'h2')]);
    expect(at(s, 'h2')).toBeUndefined();
    expect(s.players[0].hand).toHaveLength(1);
    const t = cardGame({ fen: '4k3/7p/8/8/8/8/8/R3K3 w - - 0 1', hands: [['RIT-C02'], []] });
    expect(tryPlay(t, 0, 'RIT-C02').ok).toBe(false);
  });
});

describe('RIT-C03 Pact of Speed', () => {
  it('discard another card: take an extra non-capturing move this turn', () => {
    let s = cardGame({ hands: [['RIT-C03', 'EFF-C01'], []] });
    s = playCardOk(s, 0, 'RIT-C03', [CARD(s, 0, 'EFF-C01')]);
    expect(s.players[0].hand).toHaveLength(0);
    s = mv(s, 'e2e4');
    expect(phaseOf(s)).toBe('extra');
    s = mv(s, 'd2d4');
    expect(s.turn.side).toBe(1);
  });
  it('needs another card to discard', () => {
    const s = cardGame({ hands: [['RIT-C03'], []] });
    expect(ok(s, 'RIT-C03')).toBe(false);
  });
});

describe('RIT-C04 Kamikaze Pawn', () => {
  it('your pawn and an adjacent enemy pawn are both destroyed', () => {
    let s = cardGame({ fen: '4k3/7p/8/4p3/3P4/8/7P/4K3 w - - 0 1', hands: [['RIT-C04'], []] });
    s = playCardOk(s, 0, 'RIT-C04', [P(s, 'd4'), P(s, 'e5')]);
    expect(at(s, 'd4')).toBeUndefined();
    expect(at(s, 'e5')).toBeUndefined();
  });
  it('the enemy pawn must be adjacent and not Shielded', () => {
    const s = cardGame({ fen: '4k3/7p/8/4p3/3P4/8/7P/4K3 w - - 0 1', hands: [['RIT-C04'], []] });
    expect(ok(s, 'RIT-C04', [P(s, 'h2'), P(s, 'e5')])).toBe(false);
    giveStatus(s, 'e5', 'shielded', 2, 1);
    expect(ok(s, 'RIT-C04', [P(s, 'd4'), P(s, 'e5')])).toBe(false);
  });
});

describe('RIT-C05 Tithe', () => {
  it('the enemy discards their lowest-rarity card (revealed)', () => {
    let s = cardGame({ hands: [['RIT-C05'], ['EFF-R01', 'EFF-C01']] });
    s = playCardOk(s, 0, 'RIT-C05', [P(s, 'a2')]);
    expect(s.players[1].hand.map((c) => c.id)).toEqual(['EFF-R01']);
  });
  it('Keepsakes are safe; an empty hand makes it unplayable', () => {
    let s = cardGame({ hands: [['RIT-C05'], ['EFF-C01']] });
    s.players[1].hand[0]!.keep = true;
    s = playCardOk(s, 0, 'RIT-C05', [P(s, 'a2')]);
    expect(s.players[1].hand).toHaveLength(1);
    const t = cardGame({ hands: [['RIT-C05'], []] });
    expect(ok(t, 'RIT-C05', [P(t, 'a2')])).toBe(false);
  });
});

describe('RIT-C06 Sacrificial Swap', () => {
  it('sacrifice a pawn: swap two of your other pieces', () => {
    let s = cardGame({ hands: [['RIT-C06'], []] });
    s = playCardOk(s, 0, 'RIT-C06', [P(s, 'h2'), P(s, 'b1'), P(s, 'c1')]);
    expect(at(s, 'b1')?.type).toBe('B');
    expect(at(s, 'c1')?.type).toBe('N');
    expect(at(s, 'h2')).toBeUndefined();
  });
  it('never the king', () => {
    const s = cardGame({ hands: [['RIT-C06'], []] });
    expect(ok(s, 'RIT-C06', [P(s, 'h2'), P(s, 'e1'), P(s, 'c1')])).toBe(false);
  });
});

describe('RIT-R01 Reanimate', () => {
  it('revives your most recently captured knight or bishop in your first 2 ranks', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/2N5/7P/4K3 b - - 0 1', hands: [['RIT-R01'], []] });
    s = mv(s, 'd5c3');
    s = playCardOk(s, 0, 'RIT-R01', [P(s, 'h2'), Q('b1')]);
    expect(at(s, 'b1')?.type).toBe('N');
    expect(s.players[0].captured.some((r) => r.type === 'N')).toBe(false);
  });
  it('needs a captured knight or bishop and a square in your first 2 ranks', () => {
    const s = cardGame({ hands: [['RIT-R01'], []] });
    expect(ok(s, 'RIT-R01', [P(s, 'h2'), Q('a3')])).toBe(false);
  });
});

describe('RIT-R02 Dark Pact', () => {
  it('sacrifice a piece: destroy an enemy piece of equal or lower value', () => {
    let s = cardGame({ fen: '4k3/7p/8/3b4/8/8/7P/1N2K3 w - - 0 1', hands: [['RIT-R02'], []] });
    s = playCardOk(s, 0, 'RIT-R02', [P(s, 'b1'), P(s, 'd5')]);
    expect(at(s, 'd5')).toBeUndefined();
    expect(at(s, 'b1')).toBeUndefined();
  });
  it('a higher-value target is refused; pawns cannot be offered', () => {
    const s = cardGame({ fen: '4k3/7p/8/3r4/8/8/7P/1N2K3 w - - 0 1', hands: [['RIT-R02'], []] });
    expect(ok(s, 'RIT-R02', [P(s, 'b1'), P(s, 'd5')])).toBe(false);
    expect(ok(s, 'RIT-R02', [P(s, 'h2'), P(s, 'h7')])).toBe(false);
  });
});

describe('RIT-R03 Pawn Bomb', () => {
  it('sacrifice a pawn on rank 5+: enemy pawns next to it are destroyed', () => {
    let s = cardGame({ fen: '4k3/7p/3p1p2/4P3/8/8/7P/4K3 w - - 0 1', hands: [['RIT-R03'], []] });
    s = playCardOk(s, 0, 'RIT-R03', [P(s, 'e5')]);
    expect(at(s, 'd6')).toBeUndefined();
    expect(at(s, 'f6')).toBeUndefined();
    expect(at(s, 'e5')).toBeUndefined();
  });
  it('a pawn on rank 4 is not far enough', () => {
    const s = cardGame({ fen: '4k3/7p/8/3p1p2/4P3/8/7P/4K3 w - - 0 1', hands: [['RIT-R03'], []] });
    expect(ok(s, 'RIT-R03', [P(s, 'e4')])).toBe(false);
  });
});

describe('RIT-R04 Conversion Ritual', () => {
  it('sacrifice a pawn: an enemy pawn becomes yours for good', () => {
    let s = cardGame({ hands: [['RIT-R04'], []] });
    s = playCardOk(s, 0, 'RIT-R04', [P(s, 'h2'), P(s, 'd7')]);
    expect(at(s, 'd7')?.color).toBe(0);
    expect(at(s, 'd7')?.ctrl).toBe(0);
  });
  it('it never reverts', () => {
    let s = cardGame({ hands: [['RIT-R04'], []] });
    s = playCardOk(s, 0, 'RIT-R04', [P(s, 'h2'), P(s, 'a7')]);
    s = moves(s, 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8c5');
    expect(at(s, 'a7')?.color).toBe(0);
    expect(at(s, 'a7')?.st.some((x) => x.k === 'controlled')).toBe(false);
  });
});

describe('RIT-R05 Rite of Passage', () => {
  it('sacrifice a pawn: a pawn on rank 4+ becomes a knight or bishop', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/4P3/8/7P/4K3 w - - 0 1', hands: [['RIT-R05'], []] });
    s = playCardOk(s, 0, 'RIT-R05', [P(s, 'h2'), P(s, 'e4'), TY('B')]);
    expect(at(s, 'e4')?.type).toBe('B');
  });
  it('rank 3 is too early', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/4P3/7P/4K3 w - - 0 1', hands: [['RIT-R05'], []] });
    expect(ok(s, 'RIT-R05', [P(s, 'h2'), P(s, 'e3'), TY('N')])).toBe(false);
  });
});

describe('RIT-R06 Ritual of Haste', () => {
  it('your knights are Hasted for 4 turns', () => {
    let s = cardGame({ hands: [['RIT-R06'], []] });
    s = playCardOk(s, 0, 'RIT-R06', [P(s, 'h2')]);
    expect(at(s, 'b1')!.st.find((x) => x.k === 'hasted')?.n).toBe(4);
    expect(hasSt(s, 'g1', 'hasted')).toBe(true);
  });
  it('needs a knight', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['RIT-R06'], []] });
    expect(ok(s, 'RIT-R06', [P(s, 'h2')])).toBe(false);
  });
});

describe('RIT-E02 Phoenix Rite', () => {
  it('sacrifice a knight and a bishop: your captured queen returns to her starting square', () => {
    let s = cardGame({ hands: [['RIT-E02'], []] });
    s = moves(s, 'e2e4', 'e7e5', 'd1h5', 'g8f6', 'h5h7', 'h8h7');
    s = playCardOk(s, 0, 'RIT-E02', [P(s, 'b1'), P(s, 'c1')]);
    expect(at(s, 'd1')?.type).toBe('Q');
    expect(at(s, 'b1')).toBeUndefined();
  });
  it('needs a captured queen', () => {
    const s = cardGame({ hands: [['RIT-E02'], []] });
    expect(ok(s, 'RIT-E02', [P(s, 'b1'), P(s, 'c1')])).toBe(false);
  });
});

describe('RIT-E03 Bloodlust', () => {
  it('for 3 turns each capture on your turn grants an extra non-capturing move', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/3RK3 w - - 0 1', hands: [['RIT-E03'], []] });
    s = playCardOk(s, 0, 'RIT-E03', [P(s, 'h2')]);
    s = moves(s, 'd1d2', 'h7h6', 'd2d5');
    expect(phaseOf(s)).toBe('extra');
    const extra = legalMovesFor(s, 0);
    expect(extra.length).toBeGreaterThan(0);
    expect(extra.every((m) => m.cap === undefined)).toBe(true);
  });
  it('a quiet move grants nothing; it wears off', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/3RK3 w - - 0 1', hands: [['RIT-E03'], []] });
    s = playCardOk(s, 0, 'RIT-E03', [P(s, 'h2')]);
    s = mv(s, 'd1d2');
    expect(s.turn.side).toBe(1);
    s = moves(s, 'h7h6', 'd2d3', 'e8f8', 'd3d4', 'f8e8', 'e1f1');
    expect(getPlayerStatus(s, 0, 'bloodlust')).toBeUndefined();
  });
});

describe('RIT-E04 Altar of Fate', () => {
  it('sacrifice any piece: gain an Epic or Legendary card', () => {
    for (let seed = 1; seed <= 6; seed++) {
      let s = cardGame({ seed, hands: [['RIT-E04'], []] });
      s = playCardOk(s, 0, 'RIT-E04', [P(s, 'g1')]);
      expect(['epic', 'legendary']).toContain(mustCard(s.players[0].hand[0]!.id).rarity);
    }
  });
  it('never the king', () => {
    const s = cardGame({ hands: [['RIT-E04'], []] });
    expect(ok(s, 'RIT-E04', [P(s, 'e1')])).toBe(false);
  });
});

describe('RIT-E05 Coronation Rite', () => {
  // M7 balance: only with no queen, and the price adds a knight or bishop (docs/DECISIONS.md).
  const QUEENLESS = 'r1b1k2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1B1K2R w KQkq - 0 1';
  it('with no queen: two pawns and a knight or bishop crown a third pawn as a permanent Queen', () => {
    let s = cardGame({ fen: QUEENLESS, hands: [['RIT-E05'], []] });
    s = playCardOk(s, 0, 'RIT-E05', [P(s, 'a2'), P(s, 'b2'), P(s, 'c3'), P(s, 'd2')]);
    expect(at(s, 'd2')?.type).toBe('Q');
    expect(at(s, 'd2')?.baseType).toBe('Q');
    for (const sq of ['a2', 'b2', 'c3']) expect(at(s, sq)).toBeUndefined();
  });
  it('not while you still have a queen, and not without a knight or bishop', () => {
    const withQueen = cardGame({ hands: [['RIT-E05'], []] });
    expect(
      tryPlay(withQueen, 0, 'RIT-E05', [
        P(withQueen, 'a2'),
        P(withQueen, 'b2'),
        P(withQueen, 'b1'),
        P(withQueen, 'e2'),
      ]).ok,
    ).toBe(false);
    const noMinor = cardGame({ fen: '4k3/7p/8/8/8/8/5PPP/R3K3 w - - 0 1', hands: [['RIT-E05'], []] });
    expect(
      ok(noMinor, 'RIT-E05', [P(noMinor, 'f2'), P(noMinor, 'g2'), P(noMinor, 'a1'), P(noMinor, 'h2')]),
    ).toBe(false);
  });
});

describe('RIT-E06 Scapegoat Rite', () => {
  it('the first enemy capture of a non-pawn piece is cancelled and their move spent', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/2N5/7P/4K3 w - - 0 1', hands: [['RIT-E06'], []] });
    s = playCardOk(s, 0, 'RIT-E06', [P(s, 'h2')]);
    s = mv(s, 'e1f1');
    s = mv(s, 'd5c3');
    expect(at(s, 'c3')?.color).toBe(0);
    expect(at(s, 'd5')?.color).toBe(1);
    expect(s.turn.side).toBe(0);
    expect(getPlayerStatus(s, 0, 'scapegoat')).toBeUndefined();
  });
  it('pawn captures are not covered', () => {
    let s = cardGame({ hands: [['RIT-E06'], []] });
    s = playCardOk(s, 0, 'RIT-E06', [P(s, 'h2')]);
    s = moves(s, 'e2e4', 'd7d5', 'a2a3', 'd5e4');
    expect(at(s, 'e4')?.color).toBe(1);
    expect(getPlayerStatus(s, 0, 'scapegoat')).toBeDefined();
  });
});

describe('RIT-L01 Rite of Resurrection', () => {
  it('sacrifice your queen: your other captured non-pawn pieces return in your first 3 ranks', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/2N5/1B5P/3QK3 b - - 0 1', hands: [['RIT-L01'], []] });
    s = mv(s, 'd5c3');
    s = playCardOk(s, 0, 'RIT-L01', [P(s, 'd1')]);
    const knights = s.pieces.filter((p) => p.color === 0 && p.type === 'N');
    expect(knights).toHaveLength(1);
    expect(knights[0]!.sq).toBeLessThan(24);
    expect(s.pieces.some((p) => p.color === 0 && p.type === 'Q')).toBe(false);
  });
  it('needs something to resurrect', () => {
    const s = cardGame({ hands: [['RIT-L01'], []] });
    expect(ok(s, 'RIT-L01', [P(s, 'd1')])).toBe(false);
  });
});

describe('RIT-L02 Faustian Bargain', () => {
  it('sacrifice a rook: your hand fills with Epic-or-better cards; the enemy sees the rarities', () => {
    const s0 = cardGame({ hands: [['RIT-L02'], []] });
    const r = applyPlay(s0, 'RIT-L02', [P(s0, 'a1')]);
    expect(r.state.players[0].hand).toHaveLength(3);
    for (const c of r.state.players[0].hand) expect(['epic', 'legendary']).toContain(mustCard(c.id).rarity);
    const seen = eventsFor(r.state, 1, r.events).filter((e) => e.t === 'CARD_GAINED');
    expect(seen).toHaveLength(3);
    expect(seen.every((e) => e.t === 'CARD_GAINED' && !!e.rarity && e.card === undefined)).toBe(true);
  });
  it('needs a rook', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/1N2K3 w - - 0 1', hands: [['RIT-L02'], []] });
    expect(ok(s, 'RIT-L02', [P(s, 'b1')])).toBe(false);
  });
});

describe('RIT-L03 Necromancy', () => {
  it('enemy pieces you capture rise as yours on your back rank at the start of your next turn', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/1N5P/3RK3 w - - 0 1', hands: [['RIT-L03'], []] });
    s = playCardOk(s, 0, 'RIT-L03', [P(s, 'b2')]);
    s = moves(s, 'd1d5', 'h7h6');
    const risen = s.pieces.filter((p) => p.color === 0 && p.type === 'N');
    expect(risen).toHaveLength(1);
    expect(risen[0]!.sq).toBeLessThan(8);
    expect(s.players[1].captured.some((r) => r.type === 'N')).toBe(false);
    expect(projectFor(s, 1).players[0].st.some((x) => x.k === 'necromancy')).toBe(true);
  });
  it('the dark gift ends after 6 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/1N5P/3RK3 w - - 0 1', hands: [['RIT-L03'], []] });
    s = playCardOk(s, 0, 'RIT-L03', [P(s, 'b2')]);
    // 7 White turns without repeating a position (threefold repetition would end the game)
    s = moves(
      s,
      'e1f1',
      'e8f8',
      'f1g1',
      'f8g8',
      'h2h3',
      'g8h8',
      'g1h2',
      'h8g8',
      'h3h4',
      'g8f8',
      'h2g3',
      'f8e8',
      'g3h3',
    );
    expect(getPlayerStatus(s, 0, 'necromancy')).toBeUndefined();
    s = moves(s, 'e8f8', 'd1d5', 'h7h6');
    expect(s.pieces.filter((p) => p.color === 0 && p.type === 'N')).toHaveLength(0);
  });
});

// helpers ------------------------------------------------------------------------------------

function applyPlay(
  s: Parameters<typeof tryPlay>[0],
  id: string,
  picks: NonNullable<Parameters<typeof tryPlay>[3]>,
) {
  const r = apply(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, id), picks });
  if (!r.ok) throw new Error(r.error);
  return r;
}
