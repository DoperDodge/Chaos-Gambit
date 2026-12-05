/**
 * Hand-written CHAOS card tests (§12). These cards are random: each test sweeps seeds and checks
 * that every outcome is a legal one and that the different outcomes actually occur.
 */
import { describe, expect, it } from 'vitest';
import {
  allCards,
  apply,
  applyOrThrow,
  getPlayerStatus,
  legalMovesFor,
  mustCard,
  parseSq,
  sideInCheck,
  type Emitted,
  type GameState,
  type Pick,
  type Side,
} from '../../src/index.js';
import {
  at,
  CARD,
  cardGame,
  eff,
  hasSt,
  iidOf,
  L,
  moves,
  mv,
  P,
  playCardOk,
  respond,
  tryPlay,
  TY,
} from '../helpers/cards.js';

function play(
  s: GameState,
  side: Side,
  id: string,
  picks: Pick[] = [],
): { state: GameState; events: Emitted[] } {
  const r = apply(s, side, { t: 'PLAY_CARD', iid: iidOf(s, side, id), picks });
  if (!r.ok) throw new Error(`${id}: ${r.error}`);
  return r;
}
const said = (events: Emitted[]) =>
  events.map((e) => (e.ev.t === 'NARRATION' ? e.ev.text : '')).filter(Boolean);
const seeds = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const squaresOf = (s: GameState, pred: (p: GameState['pieces'][number]) => boolean) =>
  s.pieces
    .filter((p) => p.board === 0 && p.sq >= 0 && pred(p))
    .map((p) => p.sq)
    .sort((a, b) => a - b);

// ============================================================================== COMMON

describe('CHS-C01 Coin Flip', () => {
  it('heads: an extra non-capturing move with that piece; tails: it is Frozen 1', () => {
    const seen = new Set<string>();
    for (const seed of seeds(16)) {
      const s = playCardOk(cardGame({ seed, hands: [['CHS-C01'], []] }), 0, 'CHS-C01', [
        P(cardGame({ seed, hands: [['CHS-C01'], []] }), 'g1'),
      ]);
      if (hasSt(s, 'g1', 'frozen')) seen.add('tails');
      else {
        expect(s.turn.extra).toEqual([expect.objectContaining({ piece: at(s, 'g1')!.id, noCapture: true })]);
        seen.add('heads');
      }
    }
    expect([...seen].sort()).toEqual(['heads', 'tails']);
  });
  it('kings cannot be bet on', () => {
    const s = cardGame({ hands: [['CHS-C01'], []] });
    expect(tryPlay(s, 0, 'CHS-C01', [P(s, 'e1')]).ok).toBe(false);
  });
});

describe('CHS-C02 Lucky Dice', () => {
  it('a pawn advances the rolled 1-4 squares', () => {
    const dist = new Set<number>();
    for (const seed of seeds(16)) {
      let s = cardGame({ seed, fen: '4k3/7p/8/8/8/8/4P2P/4K3 w - - 0 1', hands: [['CHS-C02'], []] });
      s = playCardOk(s, 0, 'CHS-C02', [P(s, 'e2')]);
      const p = s.pieces.find((x) => x.type === 'P' && x.color === 0 && x.sq % 8 === 4)!;
      dist.add(Math.floor(p.sq / 8) - 1);
    }
    expect([...dist].every((d) => d >= 1 && d <= 4)).toBe(true);
    expect(dist.size).toBeGreaterThan(1);
  });
  it('stops at the first obstacle and never promotes', () => {
    for (const seed of seeds(8)) {
      let s = cardGame({ seed, fen: '4k3/8/8/4p3/8/8/4P2P/4K3 w - - 0 1', hands: [['CHS-C02'], []] });
      s = playCardOk(s, 0, 'CHS-C02', [P(s, 'e2')]);
      expect(at(s, 'e5')?.color).toBe(1);
      let t = cardGame({ seed, fen: '4k3/8/3P4/8/8/8/7P/4K3 w - - 0 1', hands: [['CHS-C02'], []] });
      t = playCardOk(t, 0, 'CHS-C02', [P(t, 'd6')]);
      expect(at(t, 'd7')?.type).toBe('P');
    }
  });
});

describe('CHS-C03 Roulette Shove', () => {
  it('one random enemy piece is pushed one square', () => {
    for (const seed of seeds(8)) {
      const s0 = cardGame({ seed, fen: '4k3/7p/8/3n4/8/8/7P/4K3 w - - 0 1', hands: [['CHS-C03'], []] });
      const s = playCardOk(s0, 0, 'CHS-C03');
      const moved = s.pieces.filter(
        (p) => p.color === 1 && p.sq !== s0.pieces.find((q) => q.id === p.id)!.sq,
      );
      expect(moved).toHaveLength(1);
      expect(moved[0]!.type).not.toBe('K');
    }
  });
  it('needs an enemy piece other than the king', () => {
    const s = cardGame({ fen: '4k3/8/8/8/8/8/7P/4K3 w - - 0 1', hands: [['CHS-C03'], []] });
    expect(tryPlay(s, 0, 'CHS-C03').ok).toBe(false);
  });
});

describe('CHS-C04 Wild Card', () => {
  it('becomes a random Common Stage, Attack or Effect card you could play', () => {
    for (const seed of seeds(12)) {
      const r = play(cardGame({ seed, hands: [['CHS-C04'], []] }), 0, 'CHS-C04');
      const line = said(r.events).find((t) => t.startsWith('Wild Card became'))!;
      expect(line).toBeTruthy();
      const name = line.replace('Wild Card became ', '');
      const def = allNamed(name);
      expect(def.rarity).toBe('common');
      expect(['stage', 'attack', 'effect']).toContain(def.cls);
    }
  });
  it('you choose its targets', () => {
    for (const seed of seeds(30)) {
      const r = play(cardGame({ seed, hands: [['CHS-C04'], []] }), 0, 'CHS-C04');
      if (r.state.prompt?.k !== 'wildCard') continue;
      expect(r.state.prompt.side).toBe(0);
      const def = mustCard(String(r.state.prompt.d.card));
      expect(def.targets.length).toBeGreaterThan(0);
      return;
    }
    throw new Error('no targeted Wild Card in 30 seeds');
  });
});

describe('CHS-C05 Spin the Bottle', () => {
  it('a random enemy piece is Frozen 1 and a random piece of yours Hasted this turn', () => {
    for (const seed of seeds(6)) {
      const s = playCardOk(cardGame({ seed, hands: [['CHS-C05'], []] }), 0, 'CHS-C05');
      expect(s.pieces.filter((p) => p.color === 1 && p.st.some((x) => x.k === 'frozen'))).toHaveLength(1);
      expect(s.pieces.filter((p) => p.color === 0 && p.st.some((x) => x.k === 'hasted'))).toHaveLength(1);
    }
  });
  it('the haste lasts this turn only', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-C05'], []] }), 0, 'CHS-C05');
    s = moves(s, 'h2h3', 'h7h6');
    expect(s.pieces.some((p) => p.st.some((x) => x.k === 'hasted'))).toBe(false);
  });
});

describe('CHS-C06 Scratch-Off', () => {
  it('draws a Common, Rare or Epic card', () => {
    const seen = new Set<string>();
    for (const seed of seeds(40)) {
      const s = playCardOk(cardGame({ seed, hands: [['CHS-C06'], []] }), 0, 'CHS-C06');
      seen.add(mustCard(s.players[0].hand[0]!.id).rarity);
    }
    expect(seen.has('legendary')).toBe(false);
    expect(seen.has('common') && seen.has('rare')).toBe(true);
  });
  it('full-hand rules apply', () => {
    const s = playCardOk(
      cardGame({ hands: [['CHS-C06', 'EFF-C01', 'EFF-C04', 'STG-C01'], []] }),
      0,
      'CHS-C06',
    );
    expect(s.players[0].hand).toHaveLength(3);
    expect(s.players[0].pendingWheel).toHaveLength(1);
  });
});

describe('CHS-C07 Gust of Wind', () => {
  it('each piece on the rank shifts one square left or right if it can', () => {
    for (const seed of seeds(8)) {
      let s = cardGame({ seed, fen: '4k3/7p/8/8/1N3n2/8/7P/4K3 w - - 0 1', hands: [['CHS-C07'], []] });
      s = playCardOk(s, 0, 'CHS-C07', [L('rank', 3)]);
      const w = s.pieces.find((p) => p.type === 'N' && p.color === 0)!;
      const b = s.pieces.find((p) => p.type === 'N' && p.color === 1)!;
      expect([parseSq('a4'), parseSq('c4')]).toContain(w.sq);
      expect([parseSq('e4'), parseSq('g4')]).toContain(b.sq);
    }
  });
  it('kings stay and blocked pieces stay', () => {
    for (const seed of seeds(8)) {
      let s = cardGame({ seed, fen: '7k/7p/8/8/KN6/8/7P/8 w - - 0 1', hands: [['CHS-C07'], []] });
      s = playCardOk(s, 0, 'CHS-C07', [L('rank', 3)]);
      expect(at(s, 'a4')?.type).toBe('K');
      expect([parseSq('b4'), parseSq('c4')]).toContain(s.pieces.find((p) => p.type === 'N')!.sq);
    }
  });
});

describe('CHS-C08 Butterfly Effect', () => {
  it('one random pawn on each side advances one square', () => {
    const s = playCardOk(cardGame({ hands: [['CHS-C08'], []] }), 0, 'CHS-C08');
    expect(
      s.pieces.filter((p) => p.color === 0 && p.type === 'P' && Math.floor(p.sq / 8) === 2),
    ).toHaveLength(1);
    expect(
      s.pieces.filter((p) => p.color === 1 && p.type === 'P' && Math.floor(p.sq / 8) === 5),
    ).toHaveLength(1);
  });
  it('a side without a movable pawn simply skips', () => {
    const s = playCardOk(
      cardGame({ fen: '4k3/8/8/8/8/7p/7P/4K3 w - - 0 1', hands: [['CHS-C08'], []] }),
      0,
      'CHS-C08',
    );
    expect(at(s, 'h2')?.type).toBe('P');
    expect(at(s, 'h3')?.color).toBe(1);
  });
});

describe('CHS-C09 Shuffle Seats', () => {
  it('two random enemy pawns trade squares', () => {
    const s0 = cardGame({ hands: [['CHS-C09'], []] });
    const s = playCardOk(s0, 0, 'CHS-C09');
    expect(squaresOf(s, (p) => p.color === 1 && p.type === 'P')).toEqual(
      squaresOf(s0, (p) => p.color === 1 && p.type === 'P'),
    );
    const moved = s.pieces.filter((p) => p.sq !== s0.pieces.find((q) => q.id === p.id)!.sq);
    expect(moved).toHaveLength(2);
  });
  it('needs two enemy pawns', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['CHS-C09'], []] });
    expect(tryPlay(s, 0, 'CHS-C09').ok).toBe(false);
  });
});

describe('CHS-C10 Gambler', () => {
  it('even: an extra non-capturing move this turn; odd: no cards next turn', () => {
    const seen = new Set<string>();
    for (const seed of seeds(16)) {
      const s = playCardOk(cardGame({ seed, hands: [['CHS-C10'], []] }), 0, 'CHS-C10');
      if (s.turn.extra.length) seen.add('even');
      if (getPlayerStatus(s, 0, 'cantCard')) seen.add('odd');
    }
    expect([...seen].sort()).toEqual(['even', 'odd']);
  });
  it('the ban covers exactly your next turn', () => {
    for (const seed of seeds(16)) {
      let s = playCardOk(cardGame({ seed, hands: [['CHS-C10', 'EFF-C01'], []] }), 0, 'CHS-C10');
      if (!getPlayerStatus(s, 0, 'cantCard')) continue;
      s = moves(s, 'h2h3', 'h7h6');
      expect(tryPlay(s, 0, 'EFF-C01', [P(s, 'd2')]).ok).toBe(false);
      s = moves(s, 'h3h4', 'h6h5');
      expect(tryPlay(s, 0, 'EFF-C01', [P(s, 'd2')]).ok).toBe(true);
      return;
    }
  });
});

describe('CHS-C11 Lucky Pawn', () => {
  it('spawns a pawn on your 2nd/3rd rank, sometimes a knight', () => {
    const types = new Set<string>();
    for (const seed of seeds(40)) {
      const s0 = cardGame({ seed, fen: '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['CHS-C11'], []] });
      const s = playCardOk(s0, 0, 'CHS-C11');
      const p = s.pieces.find((x) => x.spawnedBy === 'CHS-C11')!;
      types.add(p.type);
      const rank = Math.floor(p.sq / 8);
      expect(rank).toBeLessThanOrEqual(2);
      if (p.type === 'P') expect(rank).toBeGreaterThanOrEqual(1);
    }
    expect([...types].sort()).toEqual(['N', 'P']);
  });
  it('needs room', () => {
    const s = cardGame({
      fen: '4k3/7p/8/8/8/PPPPPPPP/PPPPPPPP/PPPPKPPP w - - 0 1',
      hands: [['CHS-C11'], []],
    });
    expect(tryPlay(s, 0, 'CHS-C11').ok).toBe(false);
  });
});

describe('CHS-C12 Mood Swing', () => {
  it('a random knight or bishop of yours swaps type for 2 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/2B1K3 w - - 0 1', hands: [['CHS-C12'], []] });
    s = playCardOk(s, 0, 'CHS-C12');
    expect(at(s, 'c1')?.type).toBe('N');
    s = moves(s, 'h2h3', 'h7h6', 'h3h4', 'h6h5', 'e1f1');
    expect(at(s, 'c1')?.type).toBe('B');
  });
  it('needs a knight or bishop', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['CHS-C12'], []] });
    expect(tryPlay(s, 0, 'CHS-C12').ok).toBe(false);
  });
});

describe('CHS-C13 Four-Leaf Clover', () => {
  it('your next 3 spins reroll a Common result once', () => {
    const s = playCardOk(cardGame({ hands: [['CHS-C13'], []] }), 0, 'CHS-C13');
    expect(getPlayerStatus(s, 0, 'wheelCommonReroll')?.v).toBe(3);
  });
  it('charges stack with a second clover', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-C13'], []] }), 0, 'CHS-C13');
    s = moves(s, 'e2e4', 'e7e5');
    s.players[0].hand.push({ iid: s.nextId++, id: 'CHS-C13', got: 0 });
    s = playCardOk(s, 0, 'CHS-C13');
    expect(getPlayerStatus(s, 0, 'wheelCommonReroll')?.v).toBe(6);
  });
});

describe('CHS-C14 Wobbly Board', () => {
  it('non-king pieces on d4, e4, d5 and e5 are Frozen 1', () => {
    const s = playCardOk(
      cardGame({ fen: '8/7k/8/4p3/3NK3/8/7P/8 w - - 0 1', hands: [['CHS-C14'], []] }),
      0,
      'CHS-C14',
    );
    expect(hasSt(s, 'd4', 'frozen')).toBe(true);
    expect(hasSt(s, 'e5', 'frozen')).toBe(true);
    expect(hasSt(s, 'e4', 'frozen')).toBe(false);
  });
  it('pieces elsewhere are untouched', () => {
    const s = playCardOk(cardGame({ hands: [['CHS-C14'], []] }), 0, 'CHS-C14');
    expect(s.pieces.some((p) => p.st.length)).toBe(false);
  });
});

// ============================================================================== RARE

describe('CHS-R01 Mini Roulette', () => {
  it('lands on one of its six outcomes', () => {
    const seen = new Set<string>();
    for (const seed of seeds(40)) {
      const r = play(cardGame({ seed, hands: [['CHS-R01'], []] }), 0, 'CHS-R01');
      const line = said(r.events).find((t) => t.startsWith('Mini Roulette'))!;
      seen.add(line);
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });
  it('"Shields up" shields every pawn of yours', () => {
    for (const seed of seeds(60)) {
      const r = play(cardGame({ seed, hands: [['CHS-R01'], []] }), 0, 'CHS-R01');
      if (!said(r.events).includes('Mini Roulette: Shields up')) continue;
      expect(
        r.state.pieces
          .filter((p) => p.color === 0 && p.type === 'P')
          .every((p) => p.st.some((x) => x.k === 'shielded')),
      ).toBe(true);
      return;
    }
    throw new Error('no Shields up in 60 seeds');
  });
});

describe('CHS-R02 Tornado', () => {
  it('appears on an empty square and wanders at each round end', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-R02'], []] }), 0, 'CHS-R02');
    const t0 = eff(s, 'tornado')!.sqs![0]!;
    expect(s.boards[0]!.cells[t0]).toBe(0);
    s = moves(s, 'a2a3', 'a7a6');
    const t1 = eff(s, 'tornado')!.sqs![0]!;
    expect(Math.max(Math.abs((t1 % 8) - (t0 % 8)), Math.abs((t1 >> 3) - (t0 >> 3)))).toBe(1);
  });
  it('blows over after 3 rounds', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-R02'], []] }), 0, 'CHS-R02');
    s = moves(s, 'a2a3', 'a7a6', 'b2b3', 'b7b6', 'c2c3', 'c7c6');
    expect(eff(s, 'tornado')).toBeUndefined();
  });
});

describe('CHS-R03 Storm Roulette', () => {
  it('lightning hits 3 squares; non-king pieces there are Frozen 2', () => {
    for (const seed of seeds(10)) {
      const r = play(cardGame({ seed, hands: [['CHS-R03'], []] }), 0, 'CHS-R03');
      const fx = r.events.find((e) => e.ev.t === 'FX' && e.ev.key === 'lightning')!.ev as { sqs: number[] };
      expect(new Set(fx.sqs).size).toBe(3);
      for (const p of r.state.pieces) {
        const hit = fx.sqs.includes(p.sq) && p.type !== 'K';
        expect(p.st.some((x) => x.k === 'frozen')).toBe(hit);
      }
    }
  });
  it('kings are never frozen', () => {
    for (const seed of seeds(30)) {
      const s = playCardOk(
        cardGame({ seed, fen: '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['CHS-R03'], []] }),
        0,
        'CHS-R03',
      );
      expect(s.pieces.filter((p) => p.type === 'K').some((p) => p.st.length)).toBe(false);
    }
  });
});

describe('CHS-R04 Russian Roulette', () => {
  it('exactly one non-king piece is destroyed', () => {
    for (const seed of seeds(10)) {
      const s = playCardOk(cardGame({ seed, hands: [['CHS-R04'], []] }), 0, 'CHS-R04');
      expect(s.pieces.filter((p) => p.sq >= 0)).toHaveLength(31);
      expect(s.pieces.filter((p) => p.type === 'K')).toHaveLength(2);
    }
  });
  it('never leaves your own king in check', () => {
    for (const seed of seeds(20)) {
      const s = playCardOk(
        cardGame({ seed, fen: '4r1k1/7p/8/8/8/8/4N2P/4K3 w - - 0 1', hands: [['CHS-R04'], []] }),
        0,
        'CHS-R04',
      );
      expect(sideInCheck(s, 0)).toBe(false);
    }
  });
});

describe('CHS-R05 Double or Nothing', () => {
  it('heads: your next card resolves twice; tails: it fizzles', () => {
    const seen = new Set<number>();
    for (const seed of seeds(16)) {
      let s = playCardOk(cardGame({ seed, hands: [['CHS-R05', 'EFF-C03'], []] }), 0, 'CHS-R05');
      s = moves(s, 'e2e4', 'e7e5');
      s = playCardOk(s, 0, 'EFF-C03');
      seen.add(s.players[0].hand.length);
    }
    expect([...seen].sort()).toEqual([0, 2]);
  });
  it('a second resolution that no longer fits does nothing', () => {
    for (const seed of seeds(16)) {
      let s = playCardOk(
        cardGame({ seed, fen: '4k3/7p/8/8/3N4/8/7P/4K3 w - - 0 1', hands: [['CHS-R05', 'EFF-C05'], []] }),
        0,
        'CHS-R05',
      );
      if (getPlayerStatus(s, 0, 'doubleOrNothing')?.v !== 'double') continue;
      s = moves(s, 'h2h3', 'h7h6');
      s = playCardOk(s, 0, 'EFF-C05', [P(s, 'd4'), { k: 'sq', sq: parseSq('d5') }]);
      expect(at(s, 'd5')?.type).toBe('N');
      return;
    }
  });
});

describe('CHS-R06 Hex Wheel', () => {
  it('one random enemy piece gets one random curse', () => {
    const kinds = new Set<string>();
    for (const seed of seeds(30)) {
      const s = playCardOk(cardGame({ seed, hands: [['CHS-R06'], []] }), 0, 'CHS-R06');
      const cursed = s.pieces.filter((p) => p.st.length);
      expect(cursed).toHaveLength(1);
      expect(cursed[0]!.color).toBe(1);
      kinds.add(cursed[0]!.st[0]!.k);
    }
    expect([...kinds].every((k) => ['frozen', 'disarmed', 'slowed', 'doomed'].includes(k))).toBe(true);
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });
  it('the king is never chosen', () => {
    const s = cardGame({ fen: '4k3/8/8/8/8/8/7P/4K3 w - - 0 1', hands: [['CHS-R06'], []] });
    expect(tryPlay(s, 0, 'CHS-R06').ok).toBe(false);
  });
});

describe('CHS-R07 Chess960 Shuffle', () => {
  it('your back-rank pieces are rearranged and you lose castling', () => {
    const s0 = cardGame({ hands: [['CHS-R07'], []] });
    const s = playCardOk(s0, 0, 'CHS-R07');
    const types = (st: GameState) =>
      st.pieces
        .filter((p) => p.color === 0 && p.sq < 8 && p.type !== 'K')
        .map((p) => p.type)
        .sort();
    expect(types(s)).toEqual(types(s0));
    expect(at(s, 'e1')?.type).toBe('K');
    expect(s.players[0].noCastle).toBe(true);
  });
  it('never leaves your king in check', () => {
    for (const seed of seeds(12)) {
      const s = playCardOk(
        cardGame({ seed, fen: '4k3/7p/8/8/8/8/3PPP1P/R2QKB1R w - - 0 1', hands: [['CHS-R07'], []] }),
        0,
        'CHS-R07',
      );
      expect(sideInCheck(s, 0)).toBe(false);
    }
  });
});

describe("CHS-R08 Gambler's Ruin", () => {
  it('stake a card: half the time you win an Epic', () => {
    const seen = new Set<number>();
    for (const seed of seeds(16)) {
      const s0 = cardGame({ seed, hands: [['CHS-R08', 'EFF-C01'], []] });
      const s = playCardOk(s0, 0, 'CHS-R08', [CARD(s0, 0, 'EFF-C01')]);
      seen.add(s.players[0].hand.length);
      if (s.players[0].hand.length) expect(mustCard(s.players[0].hand[0]!.id).rarity).toBe('epic');
    }
    expect([...seen].sort()).toEqual([0, 1]);
  });
  it('needs a card to stake', () => {
    const s = cardGame({ hands: [['CHS-R08'], []] });
    expect(tryPlay(s, 0, 'CHS-R08').ok).toBe(false);
  });
});

describe('CHS-R09 Poltergeist', () => {
  it('after each enemy turn a random enemy piece drifts one square', () => {
    let s = playCardOk(
      cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/4K3 w - - 0 1', hands: [['CHS-R09'], []] }),
      0,
      'CHS-R09',
    );
    s = mv(s, 'h2h3');
    const before = squaresOf(s, (p) => p.color === 1);
    s = mv(s, 'h7h6');
    const after = squaresOf(s, (p) => p.color === 1);
    const changed = after.filter((q) => !before.includes(q));
    expect(changed.length).toBeGreaterThanOrEqual(1); // the h-pawn moved, plus the haunted piece
    expect(changed.length).toBeLessThanOrEqual(2);
  });
  it('your own pieces are left alone', () => {
    let s = playCardOk(
      cardGame({ fen: '4k3/7p/8/3n4/8/8/1N5P/4K3 w - - 0 1', hands: [['CHS-R09'], []] }),
      0,
      'CHS-R09',
    );
    s = moves(s, 'h2h3', 'h7h6');
    expect(at(s, 'b2')?.type).toBe('N');
  });
});

describe('CHS-R10 Sinkhole Storm', () => {
  it('at each round boundary a random empty square becomes a Hole for 2 rounds', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-R10'], []] }), 0, 'CHS-R10');
    expect(eff(s, 'sinkhole')).toBeUndefined();
    s = moves(s, 'e2e4', 'e7e5');
    const hole = eff(s, 'sinkhole')!;
    expect(hole.sqs).toHaveLength(1);
    expect(s.boards[0]!.cells[hole.sqs![0]!]).toBe(0);
  });
  it('no piece may land in a hole', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-R10'], []] }), 0, 'CHS-R10');
    s = moves(s, 'e2e4', 'e7e5');
    const holes = s.effects.filter((e) => e.k === 'sinkhole').flatMap((e) => e.sqs!);
    expect(legalMovesFor(s, 0).some((m) => holes.includes(m.to))).toBe(false);
  });
});

// ============================================================================== EPIC

describe('CHS-E01 Pandemonium', () => {
  it('at each round end two random pieces swap squares', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-E01'], []] }), 0, 'CHS-E01');
    s = mv(s, 'a2a3');
    const before = s.pieces.map((p) => [p.id, p.sq]);
    s = mv(s, 'a7a6');
    const moved = s.pieces.filter(
      (p) => before.find(([id]) => id === p.id)![1] !== p.sq && p.sq !== parseSq('a6'),
    );
    expect(moved.length).toBe(2);
  });
  it('never leaves a king in check (heavy pieces everywhere)', () => {
    for (const seed of seeds(16)) {
      let s = playCardOk(
        cardGame({ seed, fen: 'r2qk2r/8/8/8/8/8/8/R2QK2R w - - 0 1', hands: [['CHS-E01'], []] }),
        0,
        'CHS-E01',
      );
      s = moves(s, 'a1a2', 'h8h7'); // quiet moves: any check now would come from the swap
      expect(sideInCheck(s, 0) || sideInCheck(s, 1)).toBe(false);
    }
  });
});

describe('CHS-E02 Wild Magic', () => {
  it('becomes a random Rare or Epic card of the allowed classes and resolves it', () => {
    for (const seed of seeds(12)) {
      const r = play(cardGame({ seed, hands: [['CHS-E02'], []] }), 0, 'CHS-E02');
      const line = said(r.events).find((t) => t.startsWith('Wild Magic became'));
      if (!line) continue;
      const def = allNamed(line.replace('Wild Magic became ', ''));
      expect(['rare', 'epic']).toContain(def.rarity);
      expect(['stage', 'attack', 'effect', 'ritual']).toContain(def.cls);
    }
  });
  it('never exposes your king', () => {
    for (const seed of seeds(12)) {
      const s = playCardOk(cardGame({ seed, hands: [['CHS-E02'], []] }), 0, 'CHS-E02');
      expect(sideInCheck(s, 0)).toBe(false);
    }
  });
});

describe('CHS-E03 Dice of Destiny', () => {
  it('the 2d6 roll picks the outcome', () => {
    const rolls = new Set<number>();
    for (const seed of seeds(30)) {
      const r = play(cardGame({ seed, hands: [['CHS-E03'], []] }), 0, 'CHS-E03');
      const roll = Number(
        said(r.events)
          .find((t) => t.startsWith('Dice of Destiny'))!
          .split(' ')
          .pop(),
      );
      rolls.add(roll);
      expect(roll).toBeGreaterThanOrEqual(2);
      expect(roll).toBeLessThanOrEqual(12);
      if (roll >= 5 && roll <= 8)
        expect(
          r.state.pieces
            .filter((p) => p.color === 0 && p.type !== 'K')
            .every((p) => p.st.some((x) => x.k === 'shielded')),
        ).toBe(true);
    }
    expect(rolls.size).toBeGreaterThan(4);
  });
  it('a low roll costs you a pawn', () => {
    for (const seed of seeds(80)) {
      const r = play(cardGame({ seed, hands: [['CHS-E03'], []] }), 0, 'CHS-E03');
      const roll = Number(
        said(r.events)
          .find((t) => t.startsWith('Dice of Destiny'))!
          .split(' ')
          .pop(),
      );
      if (roll > 4) continue;
      expect(r.state.pieces.filter((p) => p.color === 0 && p.type === 'P')).toHaveLength(7);
      return;
    }
  });
});

describe('CHS-E04 Allegiance Flip', () => {
  it('every piece of the chosen type changes sides for 4 turns', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-E04'], []] }), 0, 'CHS-E04', [TY('N')]);
    expect(at(s, 'b1')?.ctrl).toBe(1);
    expect(at(s, 'g8')?.ctrl).toBe(0);
    s = moves(s, 'a2a3', 'a7a6', 'b2b3', 'b7b6', 'c2c3', 'c7c6', 'd2d3', 'd7d6', 'h2h3');
    expect(at(s, 'b1')?.ctrl).toBe(0);
    expect(at(s, 'g8')?.ctrl).toBe(1);
  });
  it('not a type whose flip would check your own king', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/5N2/7P/4K3 w - - 0 1', hands: [['CHS-E04'], []] });
    expect(tryPlay(s, 0, 'CHS-E04', [TY('N')]).ok).toBe(false);
  });
});

describe('CHS-E05 Deck of Many Things', () => {
  it('pick one of three face-down cards blind and gain it', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-E05'], []] }), 0, 'CHS-E05');
    expect(s.prompt?.k).toBe('deck');
    expect(Object.keys(s.prompt!.d)).toEqual(['src']); // nothing to peek at
    s = respond(s, [{ k: 'choice', i: 1 }]);
    expect(['rare', 'epic', 'legendary']).toContain(mustCard(s.players[0].hand[0]!.id).rarity);
  });
  it('full-hand rules apply', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-E05', 'EFF-C01', 'EFF-C04', 'STG-C01'], []] }), 0, 'CHS-E05');
    s = respond(s, [{ k: 'choice', i: 0 }]);
    expect(s.players[0].pendingWheel).toHaveLength(1);
  });
});

describe('CHS-E06 Starfall', () => {
  it('a meteor hits a random square at each round end', () => {
    let s = playCardOk(cardGame({ hands: [['CHS-E06'], []] }), 0, 'CHS-E06');
    s = mv(s, 'a2a3');
    const r = applyOrThrow(s, 1, { t: 'MOVE', from: parseSq('a7'), to: parseSq('a6') });
    expect(r.events.some((e) => e.ev.t === 'FX' && e.ev.key === 'starfall')).toBe(true);
  });
  it('pawns hit are destroyed, other pieces Frozen 1, kings spared', () => {
    for (const seed of seeds(40)) {
      let s = playCardOk(cardGame({ seed, hands: [['CHS-E06'], []] }), 0, 'CHS-E06');
      s = mv(s, 'a2a3');
      const before = s;
      const r = applyOrThrow(s, 1, { t: 'MOVE', from: parseSq('a7'), to: parseSq('a6') });
      const sq = (r.events.find((e) => e.ev.t === 'FX' && e.ev.key === 'starfall')!.ev as { sqs: number[] })
        .sqs[0]!;
      const hit = r.state.boards[0]!.cells[sq];
      const was =
        before.pieces.find((p) => p.sq === sq && p.board === 0) ??
        (sq === parseSq('a6') ? at(r.state, 'a6') : undefined);
      if (was?.type === 'P') expect(hit).toBe(0);
      if (was && was.type !== 'P' && was.type !== 'K')
        expect(r.state.pieces.find((p) => p.id === was.id)!.st.some((x) => x.k === 'frozen')).toBe(true);
    }
  });
});

// ============================================================================== LEGENDARY

describe('CHS-L01 Big Bang', () => {
  it('all non-king, non-pawn pieces are shuffled among their squares', () => {
    const s0 = cardGame({ hands: [['CHS-L01'], []] });
    const s = playCardOk(s0, 0, 'CHS-L01');
    const sqs = (st: GameState) => squaresOf(st, (p) => p.type !== 'K' && p.type !== 'P');
    expect(sqs(s)).toEqual(sqs(s0));
    expect(s.pieces.some((p) => p.sq !== s0.pieces.find((q) => q.id === p.id)!.sq)).toBe(true);
  });
  it('neither king ends in check', () => {
    for (const seed of seeds(12)) {
      const s = playCardOk(
        cardGame({ seed, fen: 'r2qk2r/8/8/8/8/8/8/R2QK2R w - - 0 1', hands: [['CHS-L01'], []] }),
        0,
        'CHS-L01',
      );
      expect(sideInCheck(s, 0) || sideInCheck(s, 1)).toBe(false);
    }
  });
});

describe('CHS-L02 Wheel of Gods', () => {
  it('lands on one of its 12 segments', () => {
    const seen = new Set<string>();
    for (const seed of seeds(60)) {
      const r = play(cardGame({ seed, hands: [['CHS-L02'], []] }), 0, 'CHS-L02');
      for (const t of said(r.events))
        if (t.startsWith('Wheel of Gods')) seen.add(t.replace('Wheel of Gods: ', ''));
    }
    expect(seen.size).toBeGreaterThanOrEqual(8);
  });
  it('Time grants an extra turn and Tribute pays the enemy', () => {
    let time = false;
    let tribute = false;
    for (const seed of seeds(120)) {
      const r = play(cardGame({ seed, hands: [['CHS-L02'], []] }), 0, 'CHS-L02');
      const lines = said(r.events);
      if (lines.includes('Wheel of Gods: Time') && !time) {
        expect(r.state.players[0].extraTurns).toBeGreaterThanOrEqual(1);
        time = true;
      }
      if (lines.length === 1 && lines[0] === 'Wheel of Gods: Tribute' && !tribute) {
        expect(r.state.players[1].hand).toHaveLength(1);
        tribute = true;
      }
      if (time && tribute) return;
    }
    expect(time || tribute).toBe(true);
  });
});

// helpers ------------------------------------------------------------------------------------

function allNamed(name: string) {
  const d = allCards().find((c) => c.name === name);
  if (!d) throw new Error(`no card named ${name}`);
  return d;
}
