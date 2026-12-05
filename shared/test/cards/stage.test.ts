/** Hand-written STAGE card tests (§12): core rule + edge case per card. Graveyard: anchors.test.ts. */
import { describe, expect, it } from 'vitest';
import {
  apply,
  applyOrThrow,
  createGame,
  legalMovesFor,
  makeConfig,
  mustCard,
  parseSq,
  phaseOf,
  projectFor,
  seedFromInt,
  sideInCheck,
} from '../../src/index.js';
import {
  A,
  at,
  canMove,
  cardGame,
  eff,
  hasSt,
  L,
  moves,
  mv,
  P,
  pass,
  playCardOk,
  Q,
  respond,
  SQS,
  tryPlay,
} from '../helpers/cards.js';

const KP = '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1';

describe('STG-C01 Mud Patch', () => {
  it('kings are immune; the patch lasts 3 of its owner’s turns', () => {
    let s = cardGame({ fen: KP, hands: [['STG-C01'], []] });
    s = playCardOk(s, 0, 'STG-C01', [Q('e2')]);
    s = moves(s, 'h2h3', 'h7h6', 'e1e2'); // the king steps onto the mud
    expect(hasSt(s, 'e2', 'frozen')).toBe(false);
    s = moves(s, 'e8d8', 'e2d2');
    expect(eff(s, 'mud')).toBeDefined();
    s = moves(s, 'd8e8', 'h3h4'); // 3rd owner turn after placement ends
    expect(eff(s, 'mud')).toBeUndefined();
  });
});

describe('STG-C02 Bounce Pad', () => {
  const setup = () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/4K1N1 w - - 0 1', hands: [['STG-C02'], []] });
    return mv(playCardOk(s, 0, 'STG-C02', [Q('f3')]), 'g1f3');
  };
  it('the piece that lands there may take a free step to an adjacent empty square', () => {
    let s = setup();
    expect(phaseOf(s)).toBe('prompt');
    expect(s.prompt!.side).toBe(0);
    s = respond(s, [Q('g4')]);
    expect(at(s, 'g4')?.type).toBe('N');
    expect(at(s, 'f3')).toBeUndefined();
    expect(s.turn.side).toBe(1);
  });
  it('the step can be skipped; kings never bounce; a step may not expose your king', () => {
    const s = respond(setup(), null);
    expect(at(s, 'f3')?.type).toBe('N');
    expect(s.turn.side).toBe(1);
    let k = cardGame({ fen: KP, hands: [['STG-C02'], []] });
    k = playCardOk(k, 0, 'STG-C02', [Q('e2')]);
    k = moves(k, 'h2h3', 'h7h6', 'e1e2');
    expect(phaseOf(k)).toBe('main');
    expect(k.turn.side).toBe(1);
    // A knight blocks a rook check by landing on the pad: steps off the e-file are not offered.
    let b = cardGame({ fen: '3r2k1/7p/8/8/8/8/7P/4K1N1 b - - 0 1', hands: [[], ['STG-C02']] });
    b = playCardOk(b, 1, 'STG-C02', [Q('e2')]);
    b = mv(b, 'd8e8');
    b = mv(b, 'g1e2');
    expect(phaseOf(b)).toBe('prompt');
    expect(apply(b, 0, { t: 'PROMPT_RESPONSE', picks: [Q('f3')] }).ok).toBe(false);
    b = respond(b, [Q('e3')]);
    expect(at(b, 'e3')?.type).toBe('N');
    expect(sideInCheck(b, 0)).toBe(false);
  });
});

describe('STG-C03 Ice Patch', () => {
  it('a piece that lands there slides one more square the way it moved', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['STG-C03'], []] });
    s = playCardOk(s, 0, 'STG-C03', [Q('a4')]);
    s = moves(s, 'h2h3', 'h7h6', 'a1a4');
    expect(at(s, 'a5')?.type).toBe('R');
    expect(at(s, 'a4')).toBeUndefined();
  });
  it('no slide into an occupied square; a block that would slide off the line is illegal', () => {
    let s = cardGame({ fen: '4k3/7p/8/p7/8/8/7P/R3K3 w - - 0 1', hands: [['STG-C03'], []] });
    s = playCardOk(s, 0, 'STG-C03', [Q('a4')]);
    s = moves(s, 'h2h3', 'h7h6', 'a1a4');
    expect(at(s, 'a4')?.type).toBe('R');
    // Black ices e3, then checks down the e-file: Bc1-e3 would slide to f4 and re-expose the king.
    let c = cardGame({ fen: '6k1/3r3p/8/8/8/8/7P/2B1K3 b - - 0 1', hands: [[], ['STG-C03']] });
    c = playCardOk(c, 1, 'STG-C03', [Q('e3')]);
    c = mv(c, 'd7e7');
    expect(sideInCheck(c, 0)).toBe(true);
    expect(canMove(c, 'c1e3')).toBe(false);
    expect(canMove(c, 'e1f1')).toBe(true);
  });
});

describe('STG-C04 Rubble', () => {
  it('sliders can neither enter nor pass through it', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['STG-C04'], []] });
    s = playCardOk(s, 0, 'STG-C04', [Q('a4')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'a1a3')).toBe(true);
    expect(canMove(s, 'a1a4')).toBe(false);
    expect(canMove(s, 'a1a6')).toBe(false);
  });
  it('knights still land on it', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/1N5P/4K3 w - - 0 1', hands: [['STG-C04'], []] });
    s = playCardOk(s, 0, 'STG-C04', [Q('a4')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'b2a4')).toBe(true);
  });
});

describe('STG-C05 Smoke Bomb', () => {
  it('pieces inside cannot be targeted by Attack cards', () => {
    let s = cardGame({ hands: [['STG-C05'], ['ATK-C01']] });
    s = playCardOk(s, 0, 'STG-C05', [A('d2')]); // d2 e2 d3 e3
    s = mv(s, 'a2a3');
    expect(tryPlay(s, 1, 'ATK-C01', [P(s, 'd2'), Q('d3')]).ok).toBe(false);
    expect(tryPlay(s, 1, 'ATK-C01', [P(s, 'c2'), Q('c3')]).ok).toBe(true);
  });
  it('your own Effect cards still target inside; the smoke clears after 2 owner turns', () => {
    let s = cardGame({ hands: [['STG-C05', 'EFF-C01'], ['ATK-C01']] });
    s = playCardOk(s, 0, 'STG-C05', [A('d2')]);
    s = moves(s, 'a2a3', 'h7h6');
    expect(tryPlay(s, 0, 'EFF-C01', [P(s, 'd2')]).ok).toBe(true);
    s = moves(s, 'a3a4', 'g7g6', 'b2b3');
    expect(eff(s, 'smoke')).toBeUndefined();
    expect(tryPlay(s, 1, 'ATK-C01', [P(s, 'd2'), Q('d3')]).ok).toBe(true);
  });
});

describe('STG-C06 Sanctuary Tile', () => {
  it('your piece on it cannot be captured by pawns (other pieces still can)', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/4pn2/8/1N5P/4K3 w - - 0 1', hands: [['STG-C06'], []] });
    s = playCardOk(s, 0, 'STG-C06', [Q('d3')]);
    s = mv(s, 'b2d3');
    expect(canMove(s, 'e4d3')).toBe(false);
    expect(canMove(s, 'f4d3')).toBe(true);
  });
  it('must go on an empty square in your own half', () => {
    const s = cardGame({ hands: [['STG-C06'], []] });
    expect(tryPlay(s, 0, 'STG-C06', [Q('d5')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'STG-C06', [Q('d2')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'STG-C06', [Q('d4')]).ok).toBe(true);
  });
});

describe('STG-C07 Treasure Tile', () => {
  it('the first piece to end a move there wins its owner a Common/Rare card; the tile vanishes', () => {
    let s = cardGame({ fen: KP, hands: [['STG-C07'], []] });
    s = playCardOk(s, 0, 'STG-C07', [Q('h6')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(eff(s, 'treasure')).toBeUndefined();
    expect(s.players[1].hand).toHaveLength(1);
    expect(['common', 'rare']).toContain(mustCard(s.players[1].hand[0]!.id).rarity);
  });
  it('a finder with a full hand chooses Swap or Decline', () => {
    let s = cardGame({ fen: KP, hands: [['STG-C07'], ['EFF-C01', 'EFF-C03', 'STG-C01']] });
    s = playCardOk(s, 0, 'STG-C07', [Q('h6')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(s.players[1].pendingWheel).toHaveLength(1);
    s = applyOrThrow(s, 1, { t: 'WHEEL_CHOICE', choice: 'decline' }).state;
    expect(s.players[1].pendingWheel).toHaveLength(0);
    expect(s.players[1].hand.map((c) => c.id)).toEqual(['EFF-C01', 'EFF-C03', 'STG-C01']);
  });
});

describe('STG-C08 Pothole', () => {
  it('no piece may end a move there, but sliders pass over it', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/1N5P/R3K3 w - - 0 1', hands: [['STG-C08'], []] });
    s = playCardOk(s, 0, 'STG-C08', [Q('a4')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'a1a4')).toBe(false);
    expect(canMove(s, 'a1a5')).toBe(true);
    expect(canMove(s, 'b2a4')).toBe(false);
  });
  it('cannot be dug under a piece; fills in after 3 owner turns', () => {
    let s = cardGame({ fen: KP, hands: [['STG-C08'], []] });
    expect(tryPlay(s, 0, 'STG-C08', [Q('h2')]).ok).toBe(false);
    s = playCardOk(s, 0, 'STG-C08', [Q('d4')]);
    s = moves(s, 'h2h3', 'h7h6', 'e1e2', 'e8e7', 'e2e3');
    expect(eff(s, 'pothole')).toBeDefined();
    s = moves(s, 'e7e6', 'e3f3');
    expect(eff(s, 'pothole')).toBeUndefined();
  });
});

describe('STG-C09 Slime Tile', () => {
  it('a piece that starts its move on it cannot capture that move', () => {
    let s = cardGame({ fen: '4k3/7p/5n2/8/8/2P1P3/7P/4K3 w - - 0 1', hands: [['STG-C09'], []] });
    s = playCardOk(s, 0, 'STG-C09', [Q('d5')]);
    s = moves(s, 'h2h3', 'f6d5', 'h3h4');
    expect(canMove(s, 'd5c3')).toBe(false);
    expect(canMove(s, 'd5e3')).toBe(false);
    expect(canMove(s, 'd5b4')).toBe(true);
  });
  it('capturing onto the slime is allowed; it needs an empty square', () => {
    let s = cardGame({ fen: '4k3/7p/5n2/8/4P3/8/7P/4K3 w - - 0 1', hands: [['STG-C09'], []] });
    expect(tryPlay(s, 0, 'STG-C09', [Q('e4')]).ok).toBe(false);
    s = playCardOk(s, 0, 'STG-C09', [Q('d5')]);
    s = moves(s, 'h2h3', 'f6d5');
    expect(canMove(s, 'e4d5')).toBe(true);
  });
});

describe('STG-C10 Campfire', () => {
  it('a piece that ends its move there is Shielded for 2 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/7b/8/8/7P/4K1N1 w - - 0 1', hands: [['STG-C10'], []] });
    s = playCardOk(s, 0, 'STG-C10', [Q('f3')]);
    s = mv(s, 'g1f3');
    expect(at(s, 'f3')!.st.find((x) => x.k === 'shielded')?.n).toBe(2);
    expect(canMove(s, 'h5f3')).toBe(false);
  });
  it('kings are not shielded by it', () => {
    let s = cardGame({ fen: KP, hands: [['STG-C10'], []] });
    s = playCardOk(s, 0, 'STG-C10', [Q('e2')]);
    s = mv(s, 'e1e2');
    expect(hasSt(s, 'e2', 'shielded')).toBe(false);
  });
});

describe('STG-C11 Spike Strip', () => {
  it('a pawn of either colour that moves onto it is destroyed', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/6PP/4K3 w - - 0 1', hands: [['STG-C11'], []] });
    s = playCardOk(s, 0, 'STG-C11', [Q('h6')]);
    s = moves(s, 'g2g3', 'h7h6');
    expect(at(s, 'h6')).toBeUndefined();
    expect(s.players[1].captured.at(-1)?.type).toBe('P');
  });
  it('other pieces cross safely; your own pawns are spiked too', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/6PP/4K1N1 w - - 0 1', hands: [['STG-C11'], []] });
    s = playCardOk(s, 0, 'STG-C11', [Q('h3')]);
    s = mv(s, 'g1h3');
    expect(at(s, 'h3')?.type).toBe('N');
    s = moves(s, 'h7h6', 'h3f4', 'e8d8', 'h2h3');
    expect(at(s, 'h3')).toBeUndefined();
    expect(s.players[0].captured.at(-1)?.type).toBe('P');
  });
});

describe('STG-C12 Retreat Tile', () => {
  it('a piece that lands there is pushed one square toward its own back rank', () => {
    let s = cardGame({ fen: '4k3/7p/6n1/8/8/8/7P/4K3 w - - 0 1', hands: [['STG-C12'], []] });
    s = playCardOk(s, 0, 'STG-C12', [Q('e5')]);
    s = moves(s, 'h2h3', 'g6e5');
    expect(at(s, 'e6')?.type).toBe('N');
    expect(at(s, 'e5')).toBeUndefined();
  });
  it('stays put when the square behind is taken; White retreats toward rank 1', () => {
    let s = cardGame({ fen: '4k3/7p/4p1n1/8/8/8/7P/4K1N1 w - - 0 1', hands: [['STG-C12'], ['STG-C12']] });
    s = playCardOk(s, 0, 'STG-C12', [Q('e5')]);
    s = mv(s, 'h2h3');
    s = playCardOk(s, 1, 'STG-C12', [Q('f3')]);
    s = mv(s, 'g6e5');
    expect(at(s, 'e5')?.type).toBe('N');
    s = mv(s, 'g1f3');
    expect(at(s, 'f2')?.type).toBe('N');
  });
});

describe('STG-R02 Twin Portals', () => {
  it('a piece that lands on one portal comes out of the other', () => {
    let s = cardGame({ fen: '4k3/7p/6n1/8/8/8/7P/4K3 w - - 0 1', hands: [['STG-R02'], []] });
    s = playCardOk(s, 0, 'STG-R02', [SQS('e5', 'b3')]);
    s = moves(s, 'h2h3', 'g6e5');
    expect(at(s, 'b3')?.type).toBe('N');
    expect(at(s, 'e5')).toBeUndefined();
  });
  it('kings are never teleported, and an occupied exit means no jump', () => {
    let s = cardGame({ fen: '4k3/6np/8/8/8/8/7P/4K3 w - - 0 1', hands: [['STG-R02'], []] });
    s = playCardOk(s, 0, 'STG-R02', [SQS('e2', 'f5')]);
    s = mv(s, 'e1e2');
    expect(at(s, 'e2')?.type).toBe('K');
    s = mv(s, 'g7f5');
    expect(at(s, 'f5')?.type).toBe('N');
  });
});

describe('STG-R03 Quagmire', () => {
  it('pieces that start a move inside move at most one square', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['STG-R03'], []] });
    s = playCardOk(s, 0, 'STG-R03', [A('a1')]); // a1-c3
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'a1a2')).toBe(true);
    expect(canMove(s, 'a1a3')).toBe(false);
    expect(canMove(s, 'a1b1')).toBe(true);
    expect(canMove(s, 'a1c1')).toBe(false);
  });
  it('knights are unaffected', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/1N2K3 w - - 0 1', hands: [['STG-R03'], []] });
    s = playCardOk(s, 0, 'STG-R03', [A('a1')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'b1c3')).toBe(true);
    expect(canMove(s, 'b1d2')).toBe(true);
  });
});

describe('STG-R04 Permafrost', () => {
  it('a piece that ends its owner’s turn inside is Frozen 1', () => {
    let s = cardGame({ fen: '4k3/7p/2n5/8/8/8/7P/4K3 w - - 0 1', hands: [['STG-R04'], []] });
    s = playCardOk(s, 0, 'STG-R04', [A('b6')]); // b6 c6 b7 c7
    s = moves(s, 'h2h3', 'h7h6');
    expect(hasSt(s, 'c6', 'frozen')).toBe(true);
    s = mv(s, 'h3h4');
    expect(legalMovesFor(s, 1).some((m) => m.from === parseSq('c6'))).toBe(false);
  });
  it('kings are immune and a piece that leaves in time is spared', () => {
    let s = cardGame({ fen: '4k3/3n3p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['STG-R04'], []] });
    s = playCardOk(s, 0, 'STG-R04', [A('d7')]); // d7 e7 d8 e8
    s = moves(s, 'h2h3', 'd7f6');
    expect(hasSt(s, 'e8', 'frozen')).toBe(false);
    expect(hasSt(s, 'f6', 'frozen')).toBe(false);
  });
});

describe('STG-R05 Rally Ground', () => {
  it('your pawns inside may advance two squares, once each', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/4P3/7P/4K3 w - - 0 1', hands: [['STG-R05'], []] });
    s = playCardOk(s, 0, 'STG-R05', [A('d3')]); // d3-f5
    expect(canMove(s, 'e3e5')).toBe(true);
    s = moves(s, 'e3e5', 'h7h6');
    expect(canMove(s, 'e5e6')).toBe(true);
    expect(canMove(s, 'e5e7')).toBe(false);
  });
  it('enemy pawns inside get nothing', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/8/8/7P/4K3 w - - 0 1', hands: [['STG-R05'], []] });
    s = playCardOk(s, 0, 'STG-R05', [A('d3')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'd5d4')).toBe(true);
    expect(canMove(s, 'd5d3')).toBe(false);
  });
});

describe('STG-R06 Magnetic Square', () => {
  it('at the end of each of your turns the nearest enemy non-pawn piece is pulled one square closer', () => {
    let s = cardGame({ fen: '4k3/3n3p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['STG-R06'], []] });
    s = playCardOk(s, 0, 'STG-R06', [Q('d4')]);
    s = mv(s, 'h2h3');
    expect(at(s, 'd7')?.type).toBe('N'); // the placing turn does not count
    s = moves(s, 'h7h6', 'h3h4');
    expect(at(s, 'd6')?.type).toBe('N');
  });
  it('kings and pawns are never pulled; a blocked pull does nothing', () => {
    let s = cardGame({ fen: '8/4k2p/3n4/3P4/8/8/7P/4K3 w - - 0 1', hands: [['STG-R06'], []] });
    s = playCardOk(s, 0, 'STG-R06', [Q('d3')]);
    s = moves(s, 'h2h3', 'h7h6', 'h3h4', 'h6h5', 'e1f1');
    expect(at(s, 'd6')?.type).toBe('N');
    expect(at(s, 'e7')?.type).toBe('K');
    expect(at(s, 'h5')?.type).toBe('P');
  });
});

describe('STG-R07 Conveyor Belt', () => {
  it('at each round end every piece on the rank shifts one file toward h', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/N1n5/8/7P/4K3 w - - 0 1', hands: [['STG-R07'], []] });
    s = playCardOk(s, 0, 'STG-R07', [L('rank', 3)]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(at(s, 'b4')?.color).toBe(0);
    expect(at(s, 'd4')?.color).toBe(1);
  });
  it('chains move together; blocked pieces and the h-file stay', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/NN4Nn/8/7P/4K3 w - - 0 1', hands: [['STG-R07'], []] });
    s = playCardOk(s, 0, 'STG-R07', [L('rank', 3)]);
    s = moves(s, 'h2h3', 'h7h6');
    expect([at(s, 'a4'), at(s, 'b4'), at(s, 'c4')].map((p) => p?.type ?? '.')).toEqual(['.', 'N', 'N']);
    expect(at(s, 'g4')?.color).toBe(0);
    expect(at(s, 'h4')?.color).toBe(1);
  });
});

describe('STG-R08 Cage Match', () => {
  it('pieces inside only move inside; pieces outside cannot enter', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/R1R5/7P/4K3 w - - 0 1', hands: [['STG-R08'], []] });
    s = playCardOk(s, 0, 'STG-R08', [A('b2')]); // b2-d4
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'c3c4')).toBe(true);
    expect(canMove(s, 'c3c5')).toBe(false);
    expect(canMove(s, 'c3e3')).toBe(false);
    expect(canMove(s, 'a3b3')).toBe(false);
    expect(canMove(s, 'a3a5')).toBe(true);
  });
  it('a knight in the cage has nowhere to land; the cage opens after 3 owner turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/2N5/7P/4K3 w - - 0 1', hands: [['STG-R08'], []] });
    s = playCardOk(s, 0, 'STG-R08', [A('b2')]);
    expect(legalMovesFor(s, 0).some((m) => m.from === parseSq('c3'))).toBe(false);
    s = moves(s, 'h2h3', 'h7h6', 'e1f1', 'e8d8', 'f1g1', 'd8e8', 'g1h1');
    expect(eff(s, 'cage')).toBeUndefined();
    s = mv(s, 'e8d8');
    expect(canMove(s, 'c3e4')).toBe(true);
  });
});

describe('STG-R09 Great Wall', () => {
  it('4 empty squares in a straight line become Walls', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['STG-R09'], []] });
    s = playCardOk(s, 0, 'STG-R09', [SQS('a3', 'a4', 'a5', 'a6')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'a1a2')).toBe(true);
    expect(canMove(s, 'a1a3')).toBe(false);
    expect(canMove(s, 'a1a7')).toBe(false);
  });
  it('bent, gapped or occupied lines are refused', () => {
    const s = cardGame({ hands: [['STG-R09'], []] });
    expect(tryPlay(s, 0, 'STG-R09', [SQS('a4', 'b4', 'c4', 'd5')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'STG-R09', [SQS('a4', 'b4', 'd4', 'e4')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'STG-R09', [SQS('a2', 'a3', 'a4', 'a5')]).ok).toBe(false);
    expect(tryPlay(s, 0, 'STG-R09', [SQS('d4', 'c4', 'b4', 'a4')]).ok).toBe(true);
  });
});

describe('STG-R10 Mutual Destruction', () => {
  it('a piece that captures on a zone square is destroyed too', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3n4/8/5B1P/4K3 w - - 0 1', hands: [['STG-R10'], []] });
    s = playCardOk(s, 0, 'STG-R10', [A('c3')]); // c3 d3 c4 d4
    s = moves(s, 'h2h3', 'h7h6', 'f2d4');
    expect(at(s, 'd4')).toBeUndefined();
    expect(s.pieces.some((p) => p.type === 'B' || p.type === 'N')).toBe(false);
  });
  it('a king may capture there and survives', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/3n3P/4K3 w - - 0 1', hands: [['STG-R10'], []] });
    s = playCardOk(s, 0, 'STG-R10', [A('c1')]); // c1 d1 c2 d2
    s = mv(s, 'e1d2');
    expect(at(s, 'd2')?.type).toBe('K');
    expect(s.pieces.some((p) => p.type === 'N')).toBe(false);
  });
});

describe('STG-R11 Sanctum', () => {
  it('your pieces that end a move inside are Shielded until they leave', () => {
    let s = cardGame({ fen: '4k3/4b2p/8/8/8/8/P6P/1N2K3 w - - 0 1', hands: [['STG-R11'], []] });
    s = playCardOk(s, 0, 'STG-R11', [A('a2')]); // a2 b2 a3 b3 (contains the a2 pawn)
    s = mv(s, 'b1a3');
    expect(hasSt(s, 'a3', 'sanctum')).toBe(true);
    expect(canMove(s, 'e7a3')).toBe(false);
    s = moves(s, 'h7h6', 'a3b5');
    expect(hasSt(s, 'b5', 'sanctum')).toBe(false);
  });
  it('needs one of your pieces in the area; pieces already inside are not shielded', () => {
    let s = cardGame({ fen: '4k3/4b2p/8/8/8/8/P6P/1N2K3 w - - 0 1', hands: [['STG-R11'], []] });
    expect(tryPlay(s, 0, 'STG-R11', [A('d4')]).ok).toBe(false);
    s = playCardOk(s, 0, 'STG-R11', [A('a2')]);
    expect(hasSt(s, 'a2', 'sanctum')).toBe(false);
  });
});

describe('STG-R12 Harvest Field', () => {
  it('a capture inside gives the capturing player a free Common card', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3n4/8/5B1P/4K3 w - - 0 1', hands: [['STG-R12'], []] });
    s = playCardOk(s, 0, 'STG-R12', [A('c3')]);
    s = moves(s, 'h2h3', 'h7h6', 'f2d4');
    expect(s.players[0].hand).toHaveLength(1);
    expect(mustCard(s.players[0].hand[0]!.id).rarity).toBe('common');
  });
  it('pays whichever side captures; a full hand gets Swap/Decline', () => {
    let s = cardGame({
      fen: '4k3/7p/8/8/3n4/8/4P2P/4K3 w - - 0 1',
      hands: [['STG-R12'], ['EFF-C01', 'EFF-C03', 'STG-C01']],
    });
    s = playCardOk(s, 0, 'STG-R12', [A('e2')]); // e2 f2 e3 f3
    s = moves(s, 'h2h3', 'd4e2');
    expect(s.players[1].pendingWheel).toHaveLength(1);
    expect(mustCard(s.players[1].pendingWheel[0]!.card.id).rarity).toBe('common');
    expect(s.players[0].hand).toHaveLength(0);
  });
});

describe('STG-E01 Great Flood', () => {
  it('sliders cannot move into or through ranks 4 and 5', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['STG-E01'], []] });
    s = playCardOk(s, 0, 'STG-E01');
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'a1a3')).toBe(true);
    expect(canMove(s, 'a1a4')).toBe(false);
    expect(canMove(s, 'a1a6')).toBe(false);
  });
  it('a piece starting on the flood moves at most one square; knights are unaffected', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/N1B5/8/7P/4K3 w - - 0 1', hands: [['STG-E01'], []] });
    s = playCardOk(s, 0, 'STG-E01');
    s = moves(s, 'h2h3', 'h7h6');
    expect(canMove(s, 'c4d3')).toBe(true);
    expect(canMove(s, 'c4e2')).toBe(false);
    expect(canMove(s, 'c4d5')).toBe(false);
    expect(canMove(s, 'a4c5')).toBe(true);
    expect(canMove(s, 'a4b6')).toBe(true);
  });
});

describe('STG-E02 Wildfire', () => {
  it('kings are immune to the flames but cannot step into them', () => {
    let s = cardGame({ fen: KP, hands: [['STG-E02'], []] });
    s = playCardOk(s, 0, 'STG-E02', [Q('d2')]);
    s = moves(s, 'h2h3', 'h7h6'); // spreads over e1
    expect(eff(s, 'wildfire')!.sqs).toContain(parseSq('e1'));
    expect(at(s, 'e1')?.type).toBe('K');
    expect(canMove(s, 'e1e2')).toBe(false);
    expect(canMove(s, 'e1f1')).toBe(true);
  });
});

describe('STG-E03 Iron Curtain', () => {
  it('enemy pieces from outside your first two ranks cannot capture on them', () => {
    let s = cardGame({ fen: '4k3/7p/8/7b/8/8/4P2P/4K3 w - - 0 1', hands: [['STG-E03'], []] });
    s = playCardOk(s, 0, 'STG-E03');
    s = mv(s, 'h2h3');
    expect(canMove(s, 'h5e2')).toBe(false);
  });
  it('knights still may, and so may pieces already on those ranks', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/5n2/8/3rP2P/4K3 w - - 0 1', hands: [['STG-E03'], []] });
    s = playCardOk(s, 0, 'STG-E03');
    s = mv(s, 'h2h3');
    expect(canMove(s, 'f4e2')).toBe(true);
    expect(canMove(s, 'd2e2')).toBe(true);
  });
});

describe('STG-E04 Fog of War', () => {
  it('the enemy only sees squares within 2 of their pieces; moves are unaffected', () => {
    let s = cardGame({ hands: [['STG-E04'], []] });
    s = playCardOk(s, 0, 'STG-E04');
    s = mv(s, 'e2e4');
    const v = projectFor(s, 1);
    expect(v.fog).toBeDefined();
    expect(v.pieces.some((p) => p.color === 0)).toBe(false);
    expect(v.turn.lastMove).toBeNull();
    expect(v.players[0].lastMove).toBeNull();
    expect(projectFor(s, 0).pieces).toHaveLength(32);
    expect(legalMovesFor(s, 1)).toHaveLength(20);
  });
  it('lifts after 3 rounds', () => {
    let s = cardGame({ hands: [['STG-E04'], []] });
    s = playCardOk(s, 0, 'STG-E04');
    s = moves(s, 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4');
    expect(projectFor(s, 1).fog).toBeDefined();
    s = mv(s, 'g8f6');
    expect(eff(s, 'fogOfWar')).toBeUndefined();
    expect(projectFor(s, 1).fog).toBeUndefined();
  });
});

describe('STG-E05 Reverse Gravity', () => {
  it('pawns move toward their own back rank; arriving there freezes them (no promotion) until it ends', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/4P3/8/7P/4K3 w - - 0 1', hands: [['STG-E05'], []] });
    s = playCardOk(s, 0, 'STG-E05');
    expect(canMove(s, 'e4e3')).toBe(true);
    expect(canMove(s, 'e4e5')).toBe(false);
    s = mv(s, 'h2h1');
    expect(at(s, 'h1')?.type).toBe('P');
    expect(hasSt(s, 'h1', 'frozen')).toBe(true);
    s = moves(s, 'h7h8', 'e1d1', 'e8d8', 'd1c1', 'd8c8', 'c1b1', 'c8b8');
    expect(eff(s, 'reverseGravity')).toBeUndefined();
    expect(hasSt(s, 'h1', 'frozen')).toBe(false);
    expect(hasSt(s, 'h8', 'frozen')).toBe(false);
  });
  it('cannot be played if reversed enemy pawns would check your king', () => {
    const s = cardGame({ fen: '4k3/8/8/8/4K3/3p4/8/R7 w - - 0 1', hands: [['STG-E05'], []] });
    expect(tryPlay(s, 0, 'STG-E05').ok).toBe(false);
  });
});

describe('STG-E06 Eclipse', () => {
  it('no piece may capture on a light square', () => {
    let s = cardGame({ fen: '4k3/7p/8/n2p4/4P3/8/7P/R3K3 w - - 0 1', hands: [['STG-E06'], []] });
    s = playCardOk(s, 0, 'STG-E06');
    expect(canMove(s, 'e4d5')).toBe(false); // d5 is light
    expect(canMove(s, 'a1a5')).toBe(true); // a5 is dark
  });
  it('a king on a light square is still in check (geometry, not permission)', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/r6P/5K2 b - - 0 1', hands: [[], ['STG-E06']] });
    s = playCardOk(s, 1, 'STG-E06');
    s = mv(s, 'a2a1');
    expect(sideInCheck(s, 0)).toBe(true);
    expect(legalMovesFor(s, 0).every((m) => at(s, 'f1')!.id === m.pid)).toBe(true);
  });
});

describe('STG-E07 Singularity', () => {
  it('at each round end nearby non-king pieces are pulled one square toward it', () => {
    let s = cardGame({ fen: '4k3/7p/1n6/8/8/8/5B1P/4K3 w - - 0 1', hands: [['STG-E07'], []] });
    s = playCardOk(s, 0, 'STG-E07', [Q('d4')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(at(s, 'c5')?.type).toBe('N');
    expect(at(s, 'e3')?.type).toBe('B');
  });
  it('a piece pulled onto it is destroyed; kings are ignored', () => {
    let s = cardGame({ fen: '4k3/7p/8/2n5/8/4K3/7P/8 w - - 0 1', hands: [['STG-E07'], []] });
    s = playCardOk(s, 0, 'STG-E07', [Q('d4')]);
    s = moves(s, 'h2h3', 'h7h6');
    expect(s.pieces.some((p) => p.type === 'N')).toBe(false);
    expect(at(s, 'e3')?.type).toBe('K');
  });
});

describe('STG-E08 Bloodsport Arena', () => {
  it('a capture inside grants an immediate extra non-capturing move', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3n4/8/5B1P/4K3 w - - 0 1', hands: [['STG-E08'], []] });
    s = playCardOk(s, 0, 'STG-E08', [A('a1')]); // a1-d4
    s = moves(s, 'h2h3', 'h7h6', 'f2d4');
    expect(phaseOf(s)).toBe('extra');
    expect(s.turn.side).toBe(0);
    expect(legalMovesFor(s, 0).every((m) => m.cap === undefined)).toBe(true);
    s = mv(s, 'e1e2');
    expect(s.turn.side).toBe(1);
  });
  it('captures outside the arena grant nothing', () => {
    let s = cardGame({ fen: '4k3/7p/8/5n2/8/7B/7P/4K3 w - - 0 1', hands: [['STG-E08'], []] });
    s = playCardOk(s, 0, 'STG-E08', [A('a1')]);
    s = mv(s, 'h3f5');
    expect(s.turn.side).toBe(1);
  });
});

describe('STG-L01 World Spin', () => {
  it('rotates pieces and zones 90° clockwise; clears castling and en passant', () => {
    let s = cardGame({ hands: [['STG-L01'], ['STG-C01']] });
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'STG-C01', [Q('h6')]);
    s = mv(s, 'e7e5');
    s = playCardOk(s, 0, 'STG-L01');
    expect(at(s, 'a4')?.type).toBe('K'); // e1 -> a4
    expect(at(s, 'a4')?.color).toBe(0);
    expect(at(s, 'h4')?.color).toBe(1); // e8 -> h4
    expect(eff(s, 'mud')!.sqs).toEqual([parseSq('f1')]); // h6 -> f1
    expect(s.players[0].noCastle && s.players[1].noCastle).toBe(true);
    expect(s.ep).toBeNull();
  });
  it('is unplayable if it would leave your king in check', () => {
    const s = cardGame({ fen: '4k3/8/8/8/4K3/3p4/8/R7 w - - 0 1', hands: [['STG-L01'], []] });
    expect(tryPlay(s, 0, 'STG-L01').ok).toBe(false);
  });
});

describe('STG-L02 Grim Reaper', () => {
  it('at each round end it moves up to 3 squares toward the nearest piece and destroys it', () => {
    let s = cardGame({ fen: '4k3/7p/1n6/8/8/8/7P/4K2R w - - 0 1', hands: [['STG-L02'], []] });
    s = playCardOk(s, 0, 'STG-L02', [Q('c4')]);
    s = moves(s, 'h1g1', 'e8d8');
    expect(at(s, 'b6')).toBeUndefined();
    expect(eff(s, 'reaper')!.sqs).toEqual([parseSq('b6')]);
  });
  it('skips Shielded pieces and ignores kings', () => {
    let s = cardGame({ fen: '4k3/7p/8/1n6/8/8/3N3P/4K3 w - - 0 1', hands: [['EFF-C01', 'STG-L02'], []] });
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'd2')]);
    s = moves(s, 'e1f1', 'e8d8');
    s = playCardOk(s, 0, 'STG-L02', [Q('d4')]);
    s = moves(s, 'f1g1', 'd8e8');
    expect(at(s, 'b5')).toBeUndefined();
    expect(at(s, 'd2')?.type).toBe('N');
  });
});

describe('STG-L03 Labyrinth', () => {
  it('12 random empty squares, none next to a king, become Walls', () => {
    let s = cardGame({ hands: [['STG-L03'], []] });
    s = playCardOk(s, 0, 'STG-L03');
    const walls = eff(s, 'labyrinth')!.sqs!;
    expect(walls).toHaveLength(12);
    const kings = s.pieces.filter((p) => p.type === 'K').map((p) => p.sq);
    for (const q of walls) {
      expect(s.boards[0]!.cells[q]).toBe(0);
      for (const k of kings)
        expect(Math.max(Math.abs((q % 8) - (k % 8)), Math.abs((q >> 3) - (k >> 3)))).toBeGreaterThan(1);
    }
    expect(legalMovesFor(s, 0).some((m) => walls.includes(m.to))).toBe(false);
    s = pass(s, 1);
    expect(legalMovesFor(s, 1).some((m) => walls.includes(m.to))).toBe(false);
  });
  it('is seeded (replays identically) and crumbles after 5 rounds', () => {
    const mk = (seed: number) => {
      const s = createGame(makeConfig('normal', { wheelEvery: 0, redrawEvery: 0 }), seedFromInt(seed));
      s.players[0].hand.push({ iid: s.nextId++, id: 'STG-L03', got: 0 });
      return playCardOk(s, 0, 'STG-L03');
    };
    expect(eff(mk(5), 'labyrinth')!.sqs).toEqual(eff(mk(5), 'labyrinth')!.sqs);
    let s = mk(5);
    s = pass(s, 9);
    expect(eff(s, 'labyrinth')).toBeDefined();
    s = pass(s, 1);
    expect(eff(s, 'labyrinth')).toBeUndefined();
  });
});
