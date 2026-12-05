/** Hand-written EFFECT card tests (§12): core rule + edge case per card. */
import { describe, expect, it } from 'vitest';
import {
  addWheelCharges,
  apply,
  applyOrThrow,
  EventLog,
  eventsFor,
  getPlayerStatus,
  handCapacity,
  legalMovesFor,
  mustCard,
  parseSq,
  phaseOf,
  projectFor,
  spinWheel,
  type GameState,
} from '../../src/index.js';
import {
  at,
  CAP,
  canMove,
  CARD,
  cardGame,
  endTurn,
  give,
  giveStatus,
  hasSt,
  iidOf,
  moves,
  mv,
  P,
  pass,
  playCardOk,
  Q,
  tryPlay,
  TY,
} from '../helpers/cards.js';

const KP = '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1';
const D4 = '4k3/7p/8/8/3N4/8/7P/4K3 w - - 0 1';
const rarity = (id: string) => mustCard(id).rarity;
const ids = (s: GameState, side: 0 | 1) => s.players[side].hand.map((c) => c.id);

// ============================================================================== COMMON

describe('EFF-C01 Buckler', () => {
  it('kings cannot be chosen; enemy Attack cards cannot target the shielded piece', () => {
    let s = cardGame({ hands: [['EFF-C01'], ['ATK-C01']] });
    expect(tryPlay(s, 0, 'EFF-C01', [P(s, 'e1')]).ok).toBe(false);
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'd2')]);
    s = mv(s, 'a2a3');
    expect(tryPlay(s, 1, 'ATK-C01', [P(s, 'd2'), Q('d3')]).ok).toBe(false);
  });
});

describe('EFF-C02 Quick Step', () => {
  it('moving a different piece wastes it', () => {
    let s = cardGame({ hands: [['EFF-C02'], []] });
    s = playCardOk(s, 0, 'EFF-C02', [P(s, 'g1')]);
    s = mv(s, 'e2e4');
    expect(s.turn.side).toBe(1);
    expect(hasSt(s, 'g1', 'quickStep')).toBe(false);
  });
});

describe('EFF-C03 Fortune Cookie', () => {
  it('rolls a Common/Rare-only wheel immediately', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      let s = cardGame({ seed, hands: [['EFF-C03'], []] });
      s = playCardOk(s, 0, 'EFF-C03');
      expect(s.players[0].hand).toHaveLength(1);
      seen.add(rarity(s.players[0].hand[0]!.id));
    }
    expect([...seen].sort()).toEqual(['common', 'rare']);
  });
  it('never deals a card you already hold', () => {
    for (let seed = 1; seed <= 30; seed++) {
      let s = cardGame({ seed, hands: [['EFF-C03', 'EFF-C01', 'STG-C01'], []] });
      s = playCardOk(s, 0, 'EFF-C03');
      expect(s.players[0].hand).toHaveLength(3);
      expect(new Set(ids(s, 0)).size).toBe(3);
    }
  });
});

describe('EFF-C04 Peek', () => {
  it('shows you the enemy hand until the end of this turn', () => {
    let s = cardGame({ hands: [['EFF-C04'], ['EFF-C01', 'STG-C01']] });
    expect(projectFor(s, 0).players[1].hand).toBeUndefined();
    s = playCardOk(s, 0, 'EFF-C04');
    expect(projectFor(s, 0).players[1].hand?.map((c) => c.id)).toEqual(['EFF-C01', 'STG-C01']);
    s = mv(s, 'e2e4');
    expect(projectFor(s, 0).players[1].hand).toBeUndefined();
  });
  it('does not reveal face-down cards', () => {
    let s = cardGame({ hands: [['EFF-C04'], ['CTR-C01', 'EFF-C01']] });
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'CTR-C01');
    s = mv(s, 'e7e5');
    s = playCardOk(s, 0, 'EFF-C04');
    const v = projectFor(s, 0);
    expect(v.players[1].hand?.map((c) => c.id)).toEqual(['EFF-C01']);
    expect(v.players[1].faceDown[0]!.id).toBeUndefined();
  });
});

describe('EFF-C05 Sidestep', () => {
  it('free: a piece steps to an adjacent empty square; you still play a card and move', () => {
    let s = cardGame({ fen: D4, hands: [['EFF-C05', 'EFF-C01'], []] });
    s = playCardOk(s, 0, 'EFF-C05', [P(s, 'd4'), Q('d5')]);
    expect(at(s, 'd5')?.type).toBe('N');
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    expect(s.turn.side).toBe(1);
  });
  it('never the king, never two squares, never off a pin', () => {
    const s = cardGame({ fen: '4r1k1/7p/8/8/8/8/4N2P/4K3 w - - 0 1', hands: [['EFF-C05'], []] });
    expect(tryPlay(s, 0, 'EFF-C05', [P(s, 'e1'), Q('d1')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-C05', [P(s, 'e2'), Q('e4')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-C05', [P(s, 'e2'), Q('d3')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-C05', [P(s, 'e2'), Q('e3')]).ok).toBe(true);
  });
});

describe('EFF-C06 Double Time', () => {
  it('an unmoved pawn may advance up to 3 squares this turn', () => {
    let s = cardGame({ hands: [['EFF-C06'], []] });
    s = playCardOk(s, 0, 'EFF-C06', [P(s, 'e2')]);
    expect(canMove(s, 'e2e5')).toBe(true);
    s = mv(s, 'e2e5');
    expect(at(s, 'e5')?.type).toBe('P');
  });
  it('needs a clear path, refuses moved pawns and lapses at turn end', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/4p3/8/4P2P/4K3 w - - 0 1', hands: [['EFF-C06'], []] });
    s = playCardOk(s, 0, 'EFF-C06', [P(s, 'e2')]);
    expect(canMove(s, 'e2e5')).toBe(false);
    expect(canMove(s, 'e2e3')).toBe(true);
    let t = cardGame({ hands: [['EFF-C06'], []] });
    t = playCardOk(t, 0, 'EFF-C06', [P(t, 'd2')]);
    t = moves(t, 'e2e4', 'e7e5');
    expect(canMove(t, 'd2d5')).toBe(false);
    give(t, 0, 'EFF-C06');
    expect(tryPlay(t, 0, 'EFF-C06', [P(t, 'e4')]).ok).toBe(false);
  });
});

describe('EFF-C07 Backpedal', () => {
  it('free: one of your pawns steps back a square', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/4P3/8/7P/4K3 w - - 0 1', hands: [['EFF-C07'], []] });
    s = playCardOk(s, 0, 'EFF-C07', [P(s, 'e4')]);
    expect(at(s, 'e3')?.type).toBe('P');
    expect(s.turn.side).toBe(0);
    expect(phaseOf(s)).toBe('main');
  });
  it('never behind its starting rank, never into an occupied square', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/4P3/4N2P/4K3 w - - 0 1', hands: [['EFF-C07'], []] });
    expect(tryPlay(s, 0, 'EFF-C07', [P(s, 'h2')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-C07', [P(s, 'e3')]).ok).toBe(false);
  });
});

describe('EFF-C08 Leapfrog', () => {
  it('one piece moves through others this turn and still captures normally', () => {
    let s = cardGame({ hands: [['EFF-C08'], []] });
    s = playCardOk(s, 0, 'EFF-C08', [P(s, 'a1')]);
    expect(canMove(s, 'a1a6')).toBe(true);
    expect(canMove(s, 'a1a7')).toBe(true);
    expect(canMove(s, 'a1a2')).toBe(false);
  });
  it('lasts only this turn', () => {
    let s = cardGame({ hands: [['EFF-C08'], []] });
    s = playCardOk(s, 0, 'EFF-C08', [P(s, 'a1')]);
    s = moves(s, 'e2e4', 'e7e5');
    expect(canMove(s, 'a1a6')).toBe(false);
  });
});

describe('EFF-C09 Hop Skip', () => {
  it('a bishop moves like a knight (only) this turn', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/2B1K3 w - - 0 1', hands: [['EFF-C09'], []] });
    s = playCardOk(s, 0, 'EFF-C09', [P(s, 'c1')]);
    expect(canMove(s, 'c1d3')).toBe(true);
    expect(canMove(s, 'c1e3')).toBe(false);
  });
  it('bishops only', () => {
    const s = cardGame({ hands: [['EFF-C09'], []] });
    expect(tryPlay(s, 0, 'EFF-C09', [P(s, 'b1')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-C09', [P(s, 'c1')]).ok).toBe(true);
  });
});

describe('EFF-C10 Pirouette', () => {
  it('a rook moves like a bishop (only) this turn', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['EFF-C10'], []] });
    s = playCardOk(s, 0, 'EFF-C10', [P(s, 'a1')]);
    expect(canMove(s, 'a1c3')).toBe(true);
    expect(canMove(s, 'a1a4')).toBe(false);
  });
  it('rooks only', () => {
    const s = cardGame({ hands: [['EFF-C10'], []] });
    expect(tryPlay(s, 0, 'EFF-C10', [P(s, 'c1')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-C10', [P(s, 'a1')]).ok).toBe(true);
  });
});

describe("EFF-C11 King's Stride", () => {
  it('your king may move up to two squares this turn', () => {
    let s = cardGame({ fen: KP, hands: [['EFF-C11'], []] });
    s = playCardOk(s, 0, 'EFF-C11');
    expect(canMove(s, 'e1e3')).toBe(true);
    expect(canMove(s, 'e1c3')).toBe(true);
  });
  it('never through or into check', () => {
    let s = cardGame({ fen: '4k3/7p/8/7b/8/8/7P/4K3 w - - 0 1', hands: [['EFF-C11'], []] });
    s = playCardOk(s, 0, 'EFF-C11');
    expect(canMove(s, 'e1e3')).toBe(false); // passes e2, watched by the bishop
    expect(canMove(s, 'e1g3')).toBe(true);
  });
});

describe('EFF-C12 Double Hand', () => {
  it('lets you play one additional card this turn', () => {
    let s = cardGame({ hands: [['EFF-C12', 'EFF-C01', 'EFF-C04'], []] });
    s = playCardOk(s, 0, 'EFF-C12');
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'd2')]);
    expect(tryPlay(s, 0, 'EFF-C04').ok).toBe(false);
  });
  it('does not carry over to your next turn', () => {
    let s = cardGame({ hands: [['EFF-C12', 'EFF-C01', 'EFF-C04'], []] });
    s = playCardOk(s, 0, 'EFF-C12');
    s = moves(s, 'e2e4', 'e7e5');
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'd2')]);
    expect(tryPlay(s, 0, 'EFF-C04').ok).toBe(false);
  });
});

describe('EFF-C13 Lucky Charm', () => {
  it('gives 2 charges that the next spins use up', () => {
    let s = cardGame({ hands: [['EFF-C13', 'EFF-R07'], []] });
    s = playCardOk(s, 0, 'EFF-C13');
    expect(getPlayerStatus(s, 0, 'wheelRareBoost')?.v).toBe(2);
    s = moves(s, 'e2e4', 'e7e5');
    s = playCardOk(s, 0, 'EFF-R07');
    expect(getPlayerStatus(s, 0, 'wheelRareBoost')).toBeUndefined();
  });
  it('doubling the Rare weight shows up in the odds', () => {
    const rares = (boost: boolean) => {
      let n = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const s = cardGame({ seed });
        const ctx = { s, log: new EventLog() };
        if (boost) addWheelCharges(ctx, 0, 'wheelRareBoost', 1, 'test');
        const c = spinWheel(ctx, 0, { how: 'test' });
        if (c && rarity(c.id) === 'rare') n++;
      }
      return n;
    };
    expect(rares(true)).toBeGreaterThan(rares(false) * 1.25);
  });
});

describe('EFF-C14 Foresight', () => {
  it('your next normal spin may be rerolled once and the new result is kept', () => {
    let s = cardGame({ hands: [['EFF-C14', 'EFF-R07'], []] });
    s = playCardOk(s, 0, 'EFF-C14');
    s = moves(s, 'e2e4', 'e7e5');
    s = playCardOk(s, 0, 'EFF-R07'); // two spins: the first may be rerolled
    expect(s.players[0].pendingWheel[0]!.canReroll).toBe(true);
    const first = s.players[0].pendingWheel[0]!.card.id;
    s = applyOrThrow(s, 0, { t: 'WHEEL_CHOICE', choice: 'reroll' }).state;
    expect(ids(s, 0)[0]).not.toBe(first);
    expect(getPlayerStatus(s, 0, 'foresight')).toBeUndefined();
  });
  it('only one reroll: the second spin is a normal result', () => {
    let s = cardGame({ hands: [['EFF-C14', 'EFF-R07'], []] });
    s = playCardOk(s, 0, 'EFF-C14');
    s = moves(s, 'e2e4', 'e7e5');
    s = playCardOk(s, 0, 'EFF-R07');
    s = applyOrThrow(s, 0, { t: 'WHEEL_CHOICE', choice: 'take' }).state;
    const r = apply(s, 0, { t: 'WHEEL_CHOICE', choice: 'reroll' });
    if (s.players[0].pendingWheel.length) expect(r.ok).toBe(false);
    expect(s.players[0].hand.length + s.players[0].pendingWheel.length).toBe(2);
  });
});

describe('EFF-C15 Clean Slate', () => {
  it('removes every negative status from one of your pieces', () => {
    let s = cardGame({ fen: KP, hands: [['STG-C01'], ['EFF-C15']] });
    s = playCardOk(s, 0, 'STG-C01', [Q('h6')]);
    s = moves(s, 'h2h3', 'h7h6', 'h3h4');
    expect(canMove(s, 'h6h5')).toBe(false);
    s = playCardOk(s, 1, 'EFF-C15', [P(s, 'h6')]);
    expect(canMove(s, 'h6h5')).toBe(true);
  });
  it('keeps positive statuses and needs a piece with a negative one', () => {
    let s = cardGame({ fen: D4, hands: [['EFF-C15'], []] });
    expect(tryPlay(s, 0, 'EFF-C15', [P(s, 'd4')]).ok).toBe(false);
    giveStatus(s, 'd4', 'slowed', 2, 1);
    giveStatus(s, 'd4', 'shielded', 2, 0);
    s = playCardOk(s, 0, 'EFF-C15', [P(s, 'd4')]);
    expect(hasSt(s, 'd4', 'slowed')).toBe(false);
    expect(hasSt(s, 'd4', 'shielded')).toBe(true);
  });
});

describe('EFF-C16 Recruit', () => {
  it('returns a captured pawn of yours to an empty square on your 2nd rank', () => {
    let s = cardGame({ hands: [['EFF-C16'], []] });
    s = moves(s, 'e2e4', 'd7d5', 'e4d5', 'd8d5');
    expect(s.players[0].captured).toHaveLength(1);
    s = playCardOk(s, 0, 'EFF-C16', [CAP(0), Q('e2')]);
    expect(at(s, 'e2')?.type).toBe('P');
    expect(at(s, 'e2')?.color).toBe(0);
    expect(s.players[0].captured).toHaveLength(0);
  });
  it('needs a captured pawn and a square on your 2nd rank', () => {
    let s = cardGame({ hands: [['EFF-C16'], []] });
    expect(tryPlay(s, 0, 'EFF-C16', [CAP(0), Q('e2')]).ok).toBe(false);
    s = moves(s, 'e2e4', 'd7d5', 'e4d5', 'd8d5');
    expect(tryPlay(s, 0, 'EFF-C16', [CAP(0), Q('e3')]).ok).toBe(false);
  });
});

describe('EFF-C17 Tag Team', () => {
  it('free: swap two of your pieces on the same rank', () => {
    let s = cardGame({ hands: [['EFF-C17', 'EFF-C01'], []] });
    s = playCardOk(s, 0, 'EFF-C17', [P(s, 'b1'), P(s, 'c1')]);
    expect(at(s, 'b1')?.type).toBe('B');
    expect(at(s, 'c1')?.type).toBe('N');
    expect(tryPlay(s, 0, 'EFF-C01', [P(s, 'b1')]).ok).toBe(true);
  });
  it('not across ranks and never the king', () => {
    const s = cardGame({ hands: [['EFF-C17'], []] });
    expect(tryPlay(s, 0, 'EFF-C17', [P(s, 'b1'), P(s, 'b2')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-C17', [P(s, 'e1'), P(s, 'f1')]).ok).toBe(false);
  });
});

describe('EFF-C18 Phalanx', () => {
  it('your pawns next to another of your pawns cannot be captured by pawns', () => {
    let s = cardGame({ fen: '4k3/7p/8/2p5/3PP3/8/7P/4K3 w - - 0 1', hands: [['EFF-C18'], []] });
    s = playCardOk(s, 0, 'EFF-C18');
    s = mv(s, 'h2h3');
    expect(canMove(s, 'c5d4')).toBe(false);
  });
  it('isolated pawns and non-pawn attackers are unaffected', () => {
    let s = cardGame({ fen: '4k3/7p/8/1pp2n2/P2PP3/8/7P/4K3 w - - 0 1', hands: [['EFF-C18'], []] });
    s = playCardOk(s, 0, 'EFF-C18');
    s = mv(s, 'h2h3');
    expect(canMove(s, 'b5a4')).toBe(true);
    expect(canMove(s, 'c5d4')).toBe(false);
    expect(canMove(s, 'f5d4')).toBe(true);
  });
});

describe('EFF-C19 Brawler', () => {
  it('one of your pawns may capture straight forward this turn', () => {
    let s = cardGame({ fen: '4k3/7p/8/4n3/4P3/8/7P/4K3 w - - 0 1', hands: [['EFF-C19'], []] });
    expect(canMove(s, 'e4e5')).toBe(false);
    s = playCardOk(s, 0, 'EFF-C19', [P(s, 'e4')]);
    expect(canMove(s, 'e4e5')).toBe(true);
  });
  it('lapses at the end of the turn', () => {
    let s = cardGame({ fen: '4k3/7p/8/4n3/4P3/8/7P/4K3 w - - 0 1', hands: [['EFF-C19'], []] });
    s = playCardOk(s, 0, 'EFF-C19', [P(s, 'e4')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'e4e5')).toBe(false);
  });
});

describe('EFF-C20 Sidewinder', () => {
  it('one of your pawns may step sideways this turn', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/4P3/8/7P/4K3 w - - 0 1', hands: [['EFF-C20'], []] });
    s = playCardOk(s, 0, 'EFF-C20', [P(s, 'e4')]);
    expect(canMove(s, 'e4d4')).toBe(true);
    expect(canMove(s, 'e4f4')).toBe(true);
  });
  it('the sideways step never captures', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3nP3/8/7P/4K3 w - - 0 1', hands: [['EFF-C20'], []] });
    s = playCardOk(s, 0, 'EFF-C20', [P(s, 'e4')]);
    expect(canMove(s, 'e4d4')).toBe(false);
    expect(canMove(s, 'e4f4')).toBe(true);
  });
});

describe('EFF-C21 Swap Meet', () => {
  it('trades a held card for a different one of the same rarity', () => {
    for (let seed = 1; seed <= 10; seed++) {
      let s = cardGame({ seed, hands: [['EFF-C21', 'EFF-R07'], []] });
      s = playCardOk(s, 0, 'EFF-C21', [CARD(s, 0, 'EFF-R07')]);
      expect(s.players[0].hand).toHaveLength(1);
      expect(ids(s, 0)[0]).not.toBe('EFF-R07');
      expect(rarity(ids(s, 0)[0]!)).toBe('rare');
    }
  });
  it('needs another card, and Keepsakes cannot be traded', () => {
    let s = cardGame({ hands: [['EFF-C21'], []] });
    expect(tryPlay(s, 0, 'EFF-C21').ok).toBe(false);
    s = cardGame({ hands: [['EFF-C21', 'EFF-C01'], []] });
    s.players[0].hand[1]!.keep = true;
    expect(tryPlay(s, 0, 'EFF-C21', [CARD(s, 0, 'EFF-C01')]).ok).toBe(false);
  });
});

describe('EFF-C22 Take Back', () => {
  it('free: your last-moved piece returns to its previous square', () => {
    let s = cardGame({ hands: [['EFF-C22'], []] });
    s = moves(s, 'e2e4', 'e7e5');
    s = playCardOk(s, 0, 'EFF-C22');
    expect(at(s, 'e2')?.type).toBe('P');
    expect(at(s, 'e4')).toBeUndefined();
    expect(s.turn.side).toBe(0);
    s = mv(s, 'd2d4');
    expect(s.turn.side).toBe(1);
  });
  it('not after a capture, and not before you have moved', () => {
    let s = cardGame({ hands: [['EFF-C22'], []] });
    expect(tryPlay(s, 0, 'EFF-C22').ok).toBe(false);
    s = moves(s, 'e2e4', 'd7d5', 'e4d5', 'a7a6');
    expect(tryPlay(s, 0, 'EFF-C22').ok).toBe(false);
  });
});

describe('EFF-C23 Looter', () => {
  it('your next capture gives you a free Common card', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3n4/8/5B1P/4K3 w - - 0 1', hands: [['EFF-C23'], []] });
    s = playCardOk(s, 0, 'EFF-C23');
    s = moves(s, 'h2h3', 'h7h6', 'f2d4');
    expect(s.players[0].hand).toHaveLength(1);
    expect(rarity(ids(s, 0)[0]!)).toBe('common');
    expect(getPlayerStatus(s, 0, 'looter')).toBeUndefined();
  });
  it('runs out after 4 of your turns', () => {
    let s = cardGame({ fen: KP, hands: [['EFF-C23'], []] });
    s = playCardOk(s, 0, 'EFF-C23');
    s = moves(s, 'e1d1', 'e8d8', 'd1c1', 'd8c8', 'c1b1', 'c8b8', 'b1a1');
    expect(getPlayerStatus(s, 0, 'looter')).toBeDefined();
    s = moves(s, 'b8a8', 'a1b1');
    expect(getPlayerStatus(s, 0, 'looter')).toBeUndefined();
  });
});

describe('EFF-C24 Bandolier', () => {
  it('gives you a 4th card slot', () => {
    let s = cardGame({ hands: [['EFF-C24', 'EFF-C03', 'EFF-C01'], []] });
    s = playCardOk(s, 0, 'EFF-C24');
    expect(handCapacity(s, 0)).toBe(4);
    give(s, 0, 'STG-C01');
    s = moves(s, 'e2e4', 'e7e5');
    give(s, 0, 'STG-C04');
    s = playCardOk(s, 0, 'EFF-C03'); // 3 left + the cookie's card = 4, no Swap/Decline
    expect(s.players[0].hand).toHaveLength(4);
    expect(s.players[0].pendingWheel).toHaveLength(0);
  });
  it('when it runs out after 6 turns, the excess card is discarded', () => {
    let s = cardGame({ fen: KP, hands: [['EFF-C24', 'EFF-C03', 'EFF-C01'], []] });
    s = playCardOk(s, 0, 'EFF-C24');
    give(s, 0, 'STG-C01');
    give(s, 0, 'STG-C04');
    s = pass(s, 12, 3); // through Black's 6th turn: White's 6 turns after placing are not all done
    expect(handCapacity(s, 0)).toBe(4);
    s = pass(s, 1, 4); // White's 6th counted turn ends
    expect(handCapacity(s, 0)).toBe(3);
    expect(s.players[0].hand).toHaveLength(3);
  });
});

describe('EFF-C25 Bargain Bin', () => {
  it('discard a held card: your next spin is Rare or better', () => {
    for (let seed = 1; seed <= 8; seed++) {
      let s = cardGame({ seed, hands: [['EFF-C25', 'EFF-C01', 'EFF-R07'], []] });
      s = playCardOk(s, 0, 'EFF-C25', [CARD(s, 0, 'EFF-C01')]);
      expect(ids(s, 0)).toEqual(['EFF-R07']);
      s = moves(s, 'e2e4', 'e7e5');
      s = playCardOk(s, 0, 'EFF-R07');
      expect(['rare', 'epic', 'legendary']).toContain(rarity(ids(s, 0)[0]!));
    }
  });
  it('needs a card to discard', () => {
    const s = cardGame({ hands: [['EFF-C25'], []] });
    expect(tryPlay(s, 0, 'EFF-C25').ok).toBe(false);
  });
});

describe('EFF-C26 Cloak', () => {
  it('a cloaked piece cannot be targeted by Attack cards', () => {
    let s = cardGame({ hands: [['EFF-C26'], ['ATK-C01']] });
    s = playCardOk(s, 0, 'EFF-C26', [P(s, 'd2')]);
    s = mv(s, 'a2a3');
    expect(tryPlay(s, 1, 'ATK-C01', [P(s, 'd2'), Q('d3')]).ok).toBe(false);
    expect(tryPlay(s, 1, 'ATK-C01', [P(s, 'c2'), Q('c3')]).ok).toBe(true);
  });
  it('Marked pieces cannot be cloaked', () => {
    const s = cardGame({ hands: [['EFF-C26'], []] });
    giveStatus(s, 'd2', 'marked', 6, 1);
    expect(tryPlay(s, 0, 'EFF-C26', [P(s, 'd2')]).ok).toBe(false);
  });
});

describe('EFF-C27 Resolve', () => {
  it('the piece ignores new negative statuses', () => {
    let s = cardGame({ hands: [['EFF-C27'], ['STG-C01']] });
    s = playCardOk(s, 0, 'EFF-C27', [P(s, 'g1')]);
    s = mv(s, 'a2a3');
    s = playCardOk(s, 1, 'STG-C01', [Q('f3')]);
    s = mv(s, 'h7h6');
    s = mv(s, 'g1f3');
    expect(hasSt(s, 'f3', 'frozen')).toBe(false);
  });
  it('keeps statuses it already had and still accepts positive ones', () => {
    let s = cardGame({ fen: D4, hands: [['EFF-C27', 'EFF-C01'], []] });
    giveStatus(s, 'd4', 'slowed', 3, 1);
    s = playCardOk(s, 0, 'EFF-C27', [P(s, 'd4')]);
    expect(hasSt(s, 'd4', 'slowed')).toBe(true);
    s = moves(s, 'h2h3', 'h7h6');
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'd4')]);
    expect(hasSt(s, 'd4', 'shielded')).toBe(true);
  });
});

describe('EFF-C28 Escort', () => {
  it('free: a pawn and an adjacent friendly piece both step forward', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/3NP3/7P/4K3 w - - 0 1', hands: [['EFF-C28'], []] });
    s = playCardOk(s, 0, 'EFF-C28', [P(s, 'e3'), P(s, 'd3')]);
    expect(at(s, 'e4')?.type).toBe('P');
    expect(at(s, 'd4')?.type).toBe('N');
    expect(s.turn.side).toBe(0);
  });
  it('the piece in front goes first; no escort onto the last rank', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/4N3/4P3/7P/4K3 w - - 0 1', hands: [['EFF-C28'], []] });
    s = playCardOk(s, 0, 'EFF-C28', [P(s, 'e3'), P(s, 'e4')]);
    expect(at(s, 'e5')?.type).toBe('N');
    expect(at(s, 'e4')?.type).toBe('P');
    const t = cardGame({ fen: '4k3/P1N4p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['EFF-C28'], []] });
    expect(tryPlay(t, 0, 'EFF-C28', [P(t, 'a7'), P(t, 'c7')]).ok).toBe(false);
  });
});

// ============================================================================== RARE

describe('EFF-R01 Bulwark', () => {
  it('shields up to 3 of your pieces for 2 turns', () => {
    let s = cardGame({ hands: [['EFF-R01'], []] });
    s = playCardOk(s, 0, 'EFF-R01', [P(s, 'd2'), P(s, 'e2'), P(s, 'g1')]);
    for (const q of ['d2', 'e2', 'g1']) expect(at(s, q)!.st.find((x) => x.k === 'shielded')?.n).toBe(2);
  });
  it('one piece is enough; the same piece twice or the king is refused', () => {
    const s = cardGame({ hands: [['EFF-R01'], []] });
    expect(tryPlay(s, 0, 'EFF-R01', [P(s, 'd2')]).ok).toBe(true);
    expect(tryPlay(s, 0, 'EFF-R01', [P(s, 'd2'), P(s, 'd2')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-R01', [P(s, 'e1')]).ok).toBe(false);
  });
});

describe('EFF-R02 Overdrive', () => {
  it('after moving, the hasted piece may make one more non-capturing move', () => {
    let s = cardGame({ fen: D4, hands: [['EFF-R02'], []] });
    s = playCardOk(s, 0, 'EFF-R02', [P(s, 'd4')]);
    s = mv(s, 'd4f5');
    expect(phaseOf(s)).toBe('extra');
    const ms = legalMovesFor(s, 0);
    expect(ms.length).toBeGreaterThan(0);
    expect(ms.every((m) => m.from === parseSq('f5') && m.cap === undefined)).toBe(true);
    s = mv(s, 'f5d6');
    expect(s.turn.side).toBe(1);
  });
  it('lasts 3 turns and works again on the next one', () => {
    let s = cardGame({ fen: D4, hands: [['EFF-R02'], []] });
    s = playCardOk(s, 0, 'EFF-R02', [P(s, 'd4')]);
    s = moves(s, 'h2h3', 'h7h6', 'd4b5');
    expect(phaseOf(s)).toBe('extra');
    s = endTurn(s);
    s = moves(s, 'h6h5', 'h3h4', 'e8d8', 'e1d1', 'd8e8');
    expect(hasSt(s, 'b5', 'hasted')).toBe(false);
  });
});

describe('EFF-R03 Field Promotion', () => {
  it('promotes a pawn on rank 5 or beyond to a knight or bishop', () => {
    let s = cardGame({ fen: '4k3/7p/8/4P3/8/8/7P/4K3 w - - 0 1', hands: [['EFF-R03'], []] });
    s = playCardOk(s, 0, 'EFF-R03', [P(s, 'e5'), TY('N')]);
    expect(at(s, 'e5')?.type).toBe('N');
    expect(at(s, 'e5')?.baseType).toBe('N');
  });
  it('not from rank 4, and never to a queen', () => {
    const s = cardGame({ fen: '4k3/7p/8/4P3/3P4/8/7P/4K3 w - - 0 1', hands: [['EFF-R03'], []] });
    expect(tryPlay(s, 0, 'EFF-R03', [P(s, 'd4'), TY('N')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-R03', [P(s, 'e5'), TY('Q')]).ok).toBe(false);
  });
});

describe('EFF-R04 Phase Shift', () => {
  it('Ghost for 3 turns: still passing through pieces on a later turn', () => {
    let s = cardGame({ hands: [['EFF-R04'], []] });
    s = playCardOk(s, 0, 'EFF-R04', [P(s, 'a1')]);
    s = moves(s, 'e2e4', 'e7e5');
    expect(canMove(s, 'a1a6')).toBe(true);
  });
  it('cannot land on a friendly piece', () => {
    let s = cardGame({ hands: [['EFF-R04'], []] });
    s = playCardOk(s, 0, 'EFF-R04', [P(s, 'a1')]);
    expect(canMove(s, 'a1a2')).toBe(false);
    expect(canMove(s, 'a1b1')).toBe(false);
  });
});

describe('EFF-R05 Soulbound', () => {
  const setup = () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3n4/8/2N1N2P/4K3 w - - 0 1', hands: [['EFF-R05'], []] });
    s = playCardOk(s, 0, 'EFF-R05', [P(s, 'c2'), P(s, 'e2')]);
    return moves(s, 'h2h3', 'd4e2'); // Black takes one of the linked knights
  };
  it('when a linked piece is captured you get a free move', () => {
    let s = setup();
    expect(s.turn.side).toBe(0);
    expect(s.turn.extra).toHaveLength(1);
    s = mv(s, 'c2a3');
    expect(phaseOf(s)).toBe('extra');
    s = mv(s, 'a3b5');
    expect(s.turn.side).toBe(1);
  });
  it('the surviving partner loses its link', () => {
    const s = setup();
    expect(hasSt(s, 'c2', 'soulbound')).toBe(false);
  });
});

describe('EFF-R06 Heist', () => {
  it('steals a random card from the enemy hand; both players see which', () => {
    let s = cardGame({ hands: [['EFF-R06'], ['EFF-C01', 'STG-C01']] });
    const r = applyOrThrow(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, 'EFF-R06'), picks: [] });
    s = r.state;
    expect(s.players[0].hand).toHaveLength(1);
    expect(s.players[1].hand).toHaveLength(1);
    expect(['EFF-C01', 'STG-C01']).toContain(ids(s, 0)[0]);
    expect(ids(s, 0)[0]).not.toBe(ids(s, 1)[0]);
    const theirs = eventsFor(s, 1, r.events).find((e) => e.t === 'CARD_STOLEN');
    expect(theirs && theirs.t === 'CARD_STOLEN' ? theirs.card : null).toBe(ids(s, 0)[0]);
  });
  it('needs an enemy card; Keepsakes cannot be stolen', () => {
    let s = cardGame({ hands: [['EFF-R06'], []] });
    expect(tryPlay(s, 0, 'EFF-R06').ok).toBe(false);
    s = cardGame({ hands: [['EFF-R06'], ['EFF-C01']] });
    s.players[1].hand[0]!.keep = true;
    s = playCardOk(s, 0, 'EFF-R06');
    expect(ids(s, 1)).toEqual(['EFF-C01']);
    expect(s.players[0].hand).toHaveLength(0);
  });
});

describe('EFF-R07 Windfall', () => {
  it('rolls the wheel twice', () => {
    let s = cardGame({ hands: [['EFF-R07'], []] });
    s = playCardOk(s, 0, 'EFF-R07');
    expect(s.players[0].hand).toHaveLength(2);
  });
  it('full-hand rules apply to the second card', () => {
    let s = cardGame({ hands: [['EFF-R07', 'EFF-C01', 'STG-C01'], []] });
    s = playCardOk(s, 0, 'EFF-R07');
    expect(s.players[0].hand).toHaveLength(3);
    expect(s.players[0].pendingWheel).toHaveLength(1);
    s = applyOrThrow(s, 0, { t: 'WHEEL_CHOICE', choice: 'swap', swap: iidOf(s, 0, 'EFF-C01') }).state;
    expect(ids(s, 0)).not.toContain('EFF-C01');
    expect(s.players[0].hand).toHaveLength(3);
  });
});

describe('EFF-R08 Mirror Image', () => {
  it('places a Decoy pawn in your half that vanishes after 5 turns', () => {
    let s = cardGame({ fen: KP, hands: [['EFF-R08'], []] });
    s = playCardOk(s, 0, 'EFF-R08', [Q('d3')]);
    expect(at(s, 'd3')?.type).toBe('P');
    expect(at(s, 'd3')?.noPromote).toBe(true);
    expect(hasSt(s, 'd3', 'decoy')).toBe(true);
    s = moves(s, 'e1e2', 'e8e7', 'e2f2', 'e7f7', 'f2g2', 'f7g7', 'g2f2', 'g7f7', 'f2e2', 'f7e7');
    expect(at(s, 'd3')?.type).toBe('P');
    s = mv(s, 'e2f1');
    expect(at(s, 'd3')).toBeUndefined();
    expect(s.players[0].captured).toHaveLength(0);
  });
  it('a captured decoy simply vanishes (it never reaches your captured list); not in the enemy half', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/2n5/7P/4K3 w - - 0 1', hands: [['EFF-R08'], []] });
    expect(tryPlay(s, 0, 'EFF-R08', [Q('d5')]).ok).toBe(false);
    s = playCardOk(s, 0, 'EFF-R08', [Q('e2')]);
    s = mv(s, 'h2h3');
    s = mv(s, 'c3e2');
    expect(at(s, 'e2')?.color).toBe(1);
    expect(s.players[0].captured).toHaveLength(0);
  });
});

describe('EFF-R09 Escape Hatch', () => {
  it('free: your king swaps with one of your pieces within 2 squares', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/4K1N1 w - - 0 1', hands: [['EFF-R09'], []] });
    s = playCardOk(s, 0, 'EFF-R09', [P(s, 'g1')]);
    expect(at(s, 'g1')?.type).toBe('K');
    expect(at(s, 'e1')?.type).toBe('N');
    expect(s.turn.side).toBe(0);
  });
  it('not into check, not beyond 2 squares', () => {
    const s = cardGame({ fen: '4k1r1/7p/8/8/8/8/7P/R3K1N1 w - - 0 1', hands: [['EFF-R09'], []] });
    expect(tryPlay(s, 0, 'EFF-R09', [P(s, 'g1')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-R09', [P(s, 'a1')]).ok).toBe(false);
  });
});

describe('EFF-R10 Conscription', () => {
  it('spawns up to 2 pawns on your 2nd rank, each Frozen 1', () => {
    let s = cardGame({ fen: KP, hands: [['EFF-R10'], []] });
    s = playCardOk(s, 0, 'EFF-R10', [Q('d2'), Q('e2')]);
    expect(at(s, 'd2')?.type).toBe('P');
    expect(at(s, 'e2')?.type).toBe('P');
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'd2d3')).toBe(false);
    s = moves(s, 'h3h4', 'h6h5');
    expect(canMove(s, 'd2d4')).toBe(true);
  });
  it('one pawn is fine; only on your 2nd rank', () => {
    const s = cardGame({ fen: KP, hands: [['EFF-R10'], []] });
    expect(tryPlay(s, 0, 'EFF-R10', [Q('d2')]).ok).toBe(true);
    expect(tryPlay(s, 0, 'EFF-R10', [Q('d3')]).ok).toBe(false);
  });
});

describe('EFF-R11 Squire', () => {
  it('a pawn becomes a knight', () => {
    let s = cardGame({ hands: [['EFF-R11'], []] });
    s = playCardOk(s, 0, 'EFF-R11', [P(s, 'e2')]);
    expect(at(s, 'e2')?.type).toBe('N');
    expect(canMove(s, 'e2c3')).toBe(true);
  });
  it('reverts to a pawn after 3 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/4P2P/4K3 w - - 0 1', hands: [['EFF-R11'], []] });
    s = playCardOk(s, 0, 'EFF-R11', [P(s, 'e2')]);
    s = moves(s, 'e2c3', 'e8d8', 'c3e4', 'd8e8', 'e1d1', 'e8d8');
    expect(at(s, 'e4')?.type).toBe('N');
    s = mv(s, 'd1c1');
    expect(at(s, 'e4')?.type).toBe('P');
  });
});

describe('EFF-R12 Sentinel', () => {
  it('an enemy piece that moves next to the guarded piece is Frozen 1', () => {
    let s = cardGame({ fen: '4k3/7p/6n1/8/3N4/8/7P/4K3 w - - 0 1', hands: [['EFF-R12'], []] });
    s = playCardOk(s, 0, 'EFF-R12', [P(s, 'd4')]);
    s = moves(s, 'h2h3', 'g6e5');
    expect(hasSt(s, 'e5', 'frozen')).toBe(true);
  });
  it('kings are not frozen', () => {
    let s = cardGame({ fen: '8/7p/2k5/8/N7/8/7P/4K3 w - - 0 1', hands: [['EFF-R12'], []] });
    s = playCardOk(s, 0, 'EFF-R12', [P(s, 'a4')]);
    s = moves(s, 'h2h3', 'c6b5');
    expect(hasSt(s, 'b5', 'frozen')).toBe(false);
  });
});

describe('EFF-R13 Double Move', () => {
  it('make two moves this turn', () => {
    let s = cardGame({ hands: [['EFF-R13'], []] });
    s = playCardOk(s, 0, 'EFF-R13');
    s = mv(s, 'e2e4');
    expect(phaseOf(s)).toBe('extra');
    s = mv(s, 'd2d4');
    expect(s.turn.side).toBe(1);
  });
  it('the second move cannot capture or give check', () => {
    let s = cardGame({ fen: '4k3/p6p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['EFF-R13'], []] });
    s = playCardOk(s, 0, 'EFF-R13');
    s = mv(s, 'h2h3');
    expect(canMove(s, 'a1a7')).toBe(false); // capture
    expect(canMove(s, 'a1a8')).toBe(false); // would be check... and through a7
    s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['EFF-R13'], []] });
    s = playCardOk(s, 0, 'EFF-R13');
    s = mv(s, 'h2h3');
    expect(canMove(s, 'a1a8')).toBe(false); // check along the 8th rank
    expect(canMove(s, 'a1a7')).toBe(true);
  });
});

describe('EFF-R14 Keepsake', () => {
  it('the chosen card cannot be stolen', () => {
    let s = cardGame({ hands: [['EFF-R14', 'EFF-C01'], ['EFF-R06']] });
    s = playCardOk(s, 0, 'EFF-R14', [CARD(s, 0, 'EFF-C01')]);
    expect(s.players[0].hand[0]!.keep).toBe(true);
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'EFF-R06');
    expect(ids(s, 0)).toEqual(['EFF-C01']);
  });
  it('cannot be traded away or swapped out', () => {
    let s = cardGame({ hands: [['EFF-R14', 'EFF-C01', 'EFF-C21'], []] });
    s = playCardOk(s, 0, 'EFF-R14', [CARD(s, 0, 'EFF-C01')]);
    s = moves(s, 'e2e4', 'e7e5');
    expect(tryPlay(s, 0, 'EFF-C21', [CARD(s, 0, 'EFF-C01')]).ok).toBe(false);
  });
});

describe('EFF-R15 Blink', () => {
  it('free: teleports one of your pieces to an empty square within 3', () => {
    let s = cardGame({ fen: D4, hands: [['EFF-R15'], []] });
    s = playCardOk(s, 0, 'EFF-R15', [P(s, 'd4'), Q('g6')]);
    expect(at(s, 'g6')?.type).toBe('N');
    expect(s.turn.side).toBe(0);
  });
  it('not 4 squares away, not the king, not off a pin', () => {
    const s = cardGame({ fen: '4r1k1/7p/8/8/3N4/8/4B2P/4K3 w - - 0 1', hands: [['EFF-R15'], []] });
    expect(tryPlay(s, 0, 'EFF-R15', [P(s, 'd4'), Q('h8')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-R15', [P(s, 'e1'), Q('d1')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-R15', [P(s, 'e2'), Q('f3')]).ok).toBe(false);
  });
});

describe('EFF-R16 Pawn Storm', () => {
  it('free: every pawn that can step forward without capturing does so', () => {
    let s = cardGame({ hands: [['EFF-R16'], []] });
    s = playCardOk(s, 0, 'EFF-R16');
    for (const f of 'abcdefgh') expect(at(s, `${f}3`)?.type).toBe('P');
    expect(s.turn.side).toBe(0);
  });
  it('blocked pawns and pawns one step from promotion stay put', () => {
    let s = cardGame({ fen: '4k3/P6p/8/8/8/4p3/4P2P/4K3 w - - 0 1', hands: [['EFF-R16'], []] });
    s = playCardOk(s, 0, 'EFF-R16');
    expect(at(s, 'a7')?.type).toBe('P');
    expect(at(s, 'e2')?.type).toBe('P');
    expect(at(s, 'h3')?.type).toBe('P');
  });
});

describe('EFF-R17 Safety Net', () => {
  it('the next piece of yours to be captured returns to your back rank', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3n4/8/2N4P/4K3 w - - 0 1', hands: [['EFF-R17'], []] });
    s = playCardOk(s, 0, 'EFF-R17');
    s = moves(s, 'h2h3', 'd4c2');
    const knights = s.pieces.filter((p) => p.color === 0 && p.type === 'N');
    expect(knights).toHaveLength(1);
    expect(knights[0]!.sq).toBeLessThan(8);
    expect(s.players[0].captured).toHaveLength(0);
  });
  it('works only once', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3n4/4P3/2N4P/7K w - - 0 1', hands: [['EFF-R17'], []] });
    s = playCardOk(s, 0, 'EFF-R17');
    s = moves(s, 'h2h3', 'd4c2');
    expect(getPlayerStatus(s, 0, 'safetyNet')).toBeUndefined();
    s = moves(s, 'h3h4', 'c2e3');
    expect(s.players[0].captured.map((r) => r.type)).toEqual(['P']);
  });
});

describe('EFF-R18 Mimicry', () => {
  it('your piece gains the movement of an adjacent enemy piece', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3Nr3/8/7P/6K1 w - - 0 1', hands: [['EFF-R18'], []] });
    s = playCardOk(s, 0, 'EFF-R18', [P(s, 'd4'), P(s, 'e4')]);
    expect(canMove(s, 'd4d7')).toBe(true);
    expect(canMove(s, 'd4e4')).toBe(true);
    expect(canMove(s, 'd4f5')).toBe(true); // still a knight too
  });
  it('needs an adjacent enemy piece other than the king', () => {
    const s = cardGame({ fen: '8/7p/8/3k4/3N4/8/7P/4K3 w - - 0 1', hands: [['EFF-R18'], []] });
    expect(tryPlay(s, 0, 'EFF-R18', [P(s, 'd4'), P(s, 'd5')]).ok).toBe(false);
  });
});

// ============================================================================== EPIC

describe('EFF-E01 Ironclad', () => {
  it('only pieces of equal or greater value may capture it', () => {
    let s = cardGame({ fen: '3qk3/7p/4n3/2p5/3R4/8/7P/4K3 w - - 0 1', hands: [['EFF-E01'], []] });
    s = playCardOk(s, 0, 'EFF-E01', [P(s, 'd4')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'c5d4')).toBe(false);
    expect(canMove(s, 'e6d4')).toBe(false);
    expect(canMove(s, 'd8d4')).toBe(true);
  });
  it('lasts 4 turns', () => {
    let s = cardGame({ fen: '3qk3/7p/4n3/2p5/3R4/8/7P/4K3 w - - 0 1', hands: [['EFF-E01'], []] });
    s = playCardOk(s, 0, 'EFF-E01', [P(s, 'd4')]);
    s = moves(s, 'e1f1', 'h7h6', 'f1g1', 'h6h5', 'g1h1', 'e8f8', 'h1g1', 'f8e8');
    expect(hasSt(s, 'd4', 'ironclad')).toBe(true);
    s = mv(s, 'g1f1');
    expect(hasSt(s, 'd4', 'ironclad')).toBe(false);
  });
});

describe('EFF-E02 Steel Wall', () => {
  it('shields all your pawns for 3 turns', () => {
    let s = cardGame({ hands: [['EFF-E02'], []] });
    s = playCardOk(s, 0, 'EFF-E02');
    for (const f of 'abcdefgh') expect(at(s, `${f}2`)!.st.find((x) => x.k === 'shielded')?.n).toBe(3);
    expect(hasSt(s, 'g1', 'shielded')).toBe(false);
  });
  it('needs pawns', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/8/8/R3K3 w - - 0 1', hands: [['EFF-E02'], []] });
    expect(tryPlay(s, 0, 'EFF-E02').ok).toBe(false);
  });
});

describe('EFF-E03 Cavalry Charge', () => {
  it('all your knights are Hasted for 2 turns', () => {
    let s = cardGame({ hands: [['EFF-E03'], []] });
    s = playCardOk(s, 0, 'EFF-E03');
    expect(hasSt(s, 'b1', 'hasted') && hasSt(s, 'g1', 'hasted')).toBe(true);
    s = mv(s, 'b1c3');
    expect(phaseOf(s)).toBe('extra');
  });
  it('needs knights', () => {
    const s = cardGame({ fen: KP, hands: [['EFF-E03'], []] });
    expect(tryPlay(s, 0, 'EFF-E03').ok).toBe(false);
  });
});

describe('EFF-E04 Ethereal Legion', () => {
  it('all your pieces are Ghost this turn and your next one (M7 balance: was 2)', () => {
    let s = cardGame({ hands: [['EFF-E04'], []] });
    s = playCardOk(s, 0, 'EFF-E04');
    expect(canMove(s, 'a1a6')).toBe(true);
    expect(canMove(s, 'd1d7')).toBe(true);
    expect(canMove(s, 'f1b5')).toBe(true);
    s = moves(s, 'g1f3', 'a7a6');
    expect(canMove(s, 'a1a5')).toBe(true);
    s = moves(s, 'f3g1', 'a6a5');
    expect(canMove(s, 'a1a4')).toBe(false);
    expect(hasSt(s, 'a1', 'ghost')).toBe(false);
  });
  it('the king is not a ghost', () => {
    let s = cardGame({ hands: [['EFF-E04'], []] });
    s = playCardOk(s, 0, 'EFF-E04');
    expect(hasSt(s, 'e1', 'ghost')).toBe(false);
  });
});

describe('EFF-E05 Time Stop', () => {
  it('the extra turn is a real turn of yours (durations tick)', () => {
    let s = cardGame({ hands: [['EFF-E05', 'EFF-C01'], []] });
    s = playCardOk(s, 0, 'EFF-E05');
    const own = s.turn.ownTurn[0];
    s = mv(s, 'e2e4');
    expect(s.turn.ownTurn[0]).toBe(own + 1);
    expect(s.turn.cardsPlayed).toBe(0);
  });
});

describe('EFF-E06 Mass Promotion', () => {
  it('promotes up to 2 pawns on rank 6 or beyond to knights or bishops', () => {
    let s = cardGame({ fen: '4k3/1P5p/P7/8/8/8/7P/4K3 w - - 0 1', hands: [['EFF-E06'], []] });
    s = playCardOk(s, 0, 'EFF-E06', [P(s, 'a6'), TY('N'), P(s, 'b7'), TY('B')]);
    expect(at(s, 'a6')?.type).toBe('N');
    expect(at(s, 'b7')?.type).toBe('B');
  });
  it('one pawn is fine; rank 5 is too early', () => {
    const s = cardGame({ fen: '4k3/1P5p/8/P7/8/8/7P/4K3 w - - 0 1', hands: [['EFF-E06'], []] });
    expect(tryPlay(s, 0, 'EFF-E06', [P(s, 'b7'), TY('B')]).ok).toBe(true);
    expect(tryPlay(s, 0, 'EFF-E06', [P(s, 'a5'), TY('N')]).ok).toBe(false);
  });
});

describe('EFF-E07 All-Seeing Eye', () => {
  it('for 3 turns you see the enemy hand and their face-down cards', () => {
    let s = cardGame({ hands: [['EFF-E07'], ['TRP-C01', 'EFF-C01']] });
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'TRP-C01', [Q('e5')]);
    s = mv(s, 'a7a6');
    s = playCardOk(s, 0, 'EFF-E07');
    const v = projectFor(s, 0);
    expect(v.players[1].hand?.map((c) => c.id)).toEqual(['EFF-C01']);
    expect(v.players[1].faceDown[0]!.id).toBe('TRP-C01');
    expect(v.players[1].faceDown[0]!.sq).toBeUndefined(); // the trap square stays secret
  });
  it('wears off after 3 of your turns', () => {
    let s = cardGame({ hands: [['EFF-E07'], ['EFF-C01']] });
    s = playCardOk(s, 0, 'EFF-E07');
    s = moves(s, 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6');
    expect(projectFor(s, 0).players[1].hand).toBeDefined();
    s = moves(s, 'd2d3', 'f8c5', 'c1g5');
    expect(projectFor(s, 0).players[1].hand).toBeUndefined();
  });
});

describe('EFF-E08 Royal Swap', () => {
  it('free: your king trades places with one of your non-pawn pieces', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/4K2R w - - 0 1', hands: [['EFF-E08'], []] });
    s = playCardOk(s, 0, 'EFF-E08', [P(s, 'h1')]);
    expect(at(s, 'h1')?.type).toBe('K');
    expect(at(s, 'e1')?.type).toBe('R');
    expect(s.turn.side).toBe(0);
  });
  it('not with a pawn, not into check', () => {
    const s = cardGame({ fen: '4k2r/8/8/8/8/8/P7/R3K2N w - - 0 1', hands: [['EFF-E08'], []] });
    expect(tryPlay(s, 0, 'EFF-E08', [P(s, 'a2')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-E08', [P(s, 'h1')]).ok).toBe(false); // the h8 rook would check
    expect(tryPlay(s, 0, 'EFF-E08', [P(s, 'a1')]).ok).toBe(true);
  });
});

describe('EFF-E09 Standard Bearer', () => {
  it('your pieces next to the bearer are Shielded; the bearer itself is not', () => {
    let s = cardGame({ fen: '4k3/7p/8/1n2n3/8/2NB4/7P/4K3 w - - 0 1', hands: [['EFF-E09'], []] });
    s = playCardOk(s, 0, 'EFF-E09', [P(s, 'c3')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'e5d3')).toBe(false);
    expect(canMove(s, 'b5c3')).toBe(true);
  });
  it('the aura moves with the bearer', () => {
    let s = cardGame({ fen: '4k3/7p/8/1n2n3/8/2NB4/7P/4K3 w - - 0 1', hands: [['EFF-E09'], []] });
    s = playCardOk(s, 0, 'EFF-E09', [P(s, 'c3')]);
    s = mv(s, 'c3a4');
    expect(canMove(s, 'e5d3')).toBe(true);
  });
});

// ============================================================================== LEGENDARY

describe('EFF-L01 Time Rewind', () => {
  it('undoes the last full round (board only; hands stay)', () => {
    let s = cardGame({ hands: [['EFF-L01'], ['EFF-C01']] });
    s = moves(s, 'e2e4', 'e7e5', 'g1f3', 'b8c6');
    s = playCardOk(s, 0, 'EFF-L01');
    expect(at(s, 'g1')?.type).toBe('N');
    expect(at(s, 'b8')?.type).toBe('N');
    expect(at(s, 'f3')).toBeUndefined();
    expect(at(s, 'e4')?.type).toBe('P');
    expect(ids(s, 1)).toEqual(['EFF-C01']);
    expect(s.players[0].hand).toHaveLength(0);
    s = mv(s, 'd2d4');
    expect(s.turn.side).toBe(1);
  });
  it('needs a full round to undo; the server tells the client so', () => {
    let s = cardGame({ hands: [['EFF-L01'], []] });
    expect(tryPlay(s, 0, 'EFF-L01').ok).toBe(false);
    expect(projectFor(s, 0).players[0].blocked?.[iidOf(s, 0, 'EFF-L01')]).toBeTruthy();
    s = moves(s, 'e2e4', 'e7e5');
    expect(projectFor(s, 0).players[0].blocked?.[iidOf(s, 0, 'EFF-L01')]).toBeUndefined();
  });
});

describe('EFF-L02 Warrior King', () => {
  it('your king also moves like a queen', () => {
    let s = cardGame({ fen: KP, hands: [['EFF-L02'], []] });
    s = playCardOk(s, 0, 'EFF-L02');
    expect(canMove(s, 'e1e4')).toBe(true);
    expect(canMove(s, 'e1a5')).toBe(true);
  });
  it('never into check', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/r7/8/7P/4K3 w - - 0 1', hands: [['EFF-L02'], []] });
    s = playCardOk(s, 0, 'EFF-L02');
    expect(canMove(s, 'e1e4')).toBe(false);
    expect(canMove(s, 'e1e3')).toBe(true);
  });
});

describe('EFF-L03 Grand Mobilization', () => {
  it('spawns up to 3 pieces in your first 3 ranks, each Frozen 1', () => {
    let s = cardGame({ fen: KP, hands: [['EFF-L03'], []] });
    s = playCardOk(s, 0, 'EFF-L03', [TY('N'), Q('c3'), TY('B'), Q('f3'), TY('R'), Q('d2')]);
    expect([at(s, 'c3')?.type, at(s, 'f3')?.type, at(s, 'd2')?.type]).toEqual(['N', 'B', 'R']);
    for (const q of ['c3', 'f3', 'd2']) expect(hasSt(s, q, 'frozen')).toBe(true);
  });
  it('at most one rook; only your first 3 ranks', () => {
    const s = cardGame({ fen: KP, hands: [['EFF-L03'], []] });
    expect(tryPlay(s, 0, 'EFF-L03', [TY('R'), Q('c3'), TY('R'), Q('f3')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-L03', [TY('N'), Q('c4')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'EFF-L03', [TY('N'), Q('c3')]).ok).toBe(true);
  });
});
