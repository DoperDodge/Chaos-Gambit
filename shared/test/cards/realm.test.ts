/** Hand-written REALM card tests (§12, §7.7). Ambush: anchors.test.ts. */
import { describe, expect, it } from 'vitest';
import {
  applyOrThrow,
  getPlayerStatus,
  legalMovesFor,
  mustCard,
  phaseOf,
  sideInCheck,
  type GameState,
  type Side,
} from '../../src/index.js';
import {
  at,
  canMove,
  cardGame,
  eff,
  giveStatus,
  moves,
  mv,
  P,
  playCardOk,
  tryPlay,
} from '../helpers/cards.js';

/** Play realm moves (first non-capturing move when possible) until the realm closes. */
function finishRealm(s: GameState, preferCapture = false): GameState {
  for (let guard = 0; guard < 60 && s.realm; guard++) {
    const side = s.realm.toMove as Side;
    const ms = legalMovesFor(s, side);
    if (!ms.length) break;
    const pick = preferCapture
      ? (ms.find((m) => m.cap !== undefined) ?? ms[0]!)
      : (ms.find((m) => m.cap === undefined) ?? ms[0]!);
    s = applyOrThrow(s, side, { t: 'REALM_MOVE', from: pick.from, to: pick.to }).state;
  }
  return s;
}

describe('RLM-R01 Skirmish', () => {
  it('your champion duels an enemy piece of the same type on a 4x4 board', () => {
    let s = cardGame({ fen: 'r3k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['RLM-R01'], []] });
    s = playCardOk(s, 0, 'RLM-R01', [P(s, 'a1')]);
    expect(phaseOf(s)).toBe('realm');
    expect(s.boards[s.realm!.board]).toMatchObject({ w: 4, h: 4 });
    expect(s.pieces.filter((p) => p.board === s.realm!.board).map((p) => p.type)).toEqual(['R', 'R']);
  });
  it('if nobody falls, both return to their squares', () => {
    let s = cardGame({ fen: 'r3k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['RLM-R01'], []] });
    s = playCardOk(s, 0, 'RLM-R01', [P(s, 'a1')]);
    s = finishRealm(s);
    expect(s.realm).toBeNull();
    expect(at(s, 'a1')?.type).toBe('R');
    expect(at(s, 'a8')?.type).toBe('R');
  });
});

describe('RLM-R02 Pawn Brawl', () => {
  it('up to 3 pawns a side fight on a 6x6 board; survivors return', () => {
    let s = cardGame({ hands: [['RLM-R02'], []] });
    s = playCardOk(s, 0, 'RLM-R02');
    const r = s.realm!;
    expect(s.boards[r.board]).toMatchObject({ w: 6, h: 6 });
    const inRealm = s.pieces.filter((p) => p.board === r.board);
    expect(inRealm.filter((p) => p.color === 0)).toHaveLength(3);
    expect(inRealm.every((p) => p.type === 'P')).toBe(true);
    s = finishRealm(s);
    expect(s.realm).toBeNull();
    expect(s.pieces.filter((p) => p.board === 0 && p.type === 'P').length).toBeLessThanOrEqual(16);
  });
  it('needs pawns on both sides', () => {
    const s = cardGame({ fen: '4k3/8/8/8/8/8/7P/4K3 w - - 0 1', hands: [['RLM-R02'], []] });
    expect(tryPlay(s, 0, 'RLM-R02').ok).toBe(false);
  });
});

describe('RLM-R03 Pocket Dimension', () => {
  it('one of your pieces leaves the board for 4 turns and comes back to its square', () => {
    let s = cardGame({ hands: [['RLM-R03'], []] });
    s = playCardOk(s, 0, 'RLM-R03', [P(s, 'b1')]);
    expect(at(s, 'b1')).toBeUndefined();
    s = moves(s, 'e2e4', 'e7e5', 'd2d4', 'd7d5', 'c2c4', 'c7c6', 'h2h3', 'h7h6');
    expect(at(s, 'b1')).toBeUndefined();
    s = mv(s, 'g2g3');
    expect(at(s, 'b1')?.type).toBe('N');
  });
  it('if its square is taken it returns to the nearest empty one', () => {
    let s = cardGame({ hands: [['RLM-R03'], []] });
    s = playCardOk(s, 0, 'RLM-R03', [P(s, 'g1')]);
    s = moves(s, 'h1g1', 'e7e5', 'e2e4', 'd7d6', 'd2d3', 'c7c6', 'h2h3', 'h7h6');
    expect(s.pieces.filter((p) => p.color === 0 && p.type === 'N' && p.sq >= 0)).toHaveLength(1);
    s = mv(s, 'a2a3');
    const knights = s.pieces.filter((p) => p.color === 0 && p.type === 'N' && p.sq >= 0);
    expect(knights).toHaveLength(2);
    expect(at(s, 'g1')?.type).toBe('R');
  });
});

describe('RLM-R04 Ceasefire', () => {
  it('for 2 rounds no piece may capture', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/4P3/8/7P/4K3 w - - 0 1', hands: [['RLM-R04'], []] });
    s = playCardOk(s, 0, 'RLM-R04');
    expect(canMove(s, 'e4d5')).toBe(false);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'd5e4')).toBe(false);
    s = moves(s, 'h7h6', 'h3h4', 'h6h5', 'e1f1', 'e8f8');
    expect(eff(s, 'ceasefire')).toBeUndefined();
    expect(canMove(s, 'e4d5')).toBe(true);
  });
  it('cards still destroy pieces, and checks still count', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/r6P/4K3 b - - 0 1', hands: [['ATK-E02'], ['RLM-R04']] });
    s = playCardOk(s, 1, 'RLM-R04');
    s = mv(s, 'a2a1');
    expect(sideInCheck(s, 0)).toBe(true);
    giveStatus(s, 'a1', 'frozen', 1, 0);
    s = playCardOk(s, 0, 'ATK-E02', [P(s, 'a1')]);
    expect(at(s, 'a1')).toBeUndefined();
  });
});

describe('RLM-E01 Cavalry Clash', () => {
  it('all knights (max 2 a side) fight on an 8x8 board, then survivors return', () => {
    let s = cardGame({ hands: [['RLM-E01'], []] });
    s = playCardOk(s, 0, 'RLM-E01');
    const r = s.realm!;
    const inRealm = s.pieces.filter((p) => p.board === r.board);
    expect(inRealm).toHaveLength(4);
    expect(inRealm.every((p) => p.type === 'N')).toBe(true);
    s = finishRealm(s);
    expect(s.realm).toBeNull();
  });
  it('needs a knight on both sides', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/1N2K3 w - - 0 1', hands: [['RLM-E01'], []] });
    expect(tryPlay(s, 0, 'RLM-E01').ok).toBe(false);
  });
});

describe('RLM-E02 Underworld Duel', () => {
  const setup = () => {
    let s = cardGame({ hands: [['RLM-E02'], []] });
    s = moves(s, 'e2e4', 'd7d5', 'e4d5', 'c7c6', 'd5c6', 'b8c6', 'd2d4', 'c6d4', 'd1d4', 'd8d4');
    return s;
  };
  it('captured pieces rise to fight; survivors come back to the main board', () => {
    let s = setup();
    expect(s.players[0].captured.length).toBeGreaterThanOrEqual(2);
    expect(s.players[1].captured.length).toBeGreaterThanOrEqual(2);
    const before = s.players[0].captured.length + s.players[1].captured.length;
    s = playCardOk(s, 0, 'RLM-E02');
    expect(s.pieces.filter((p) => p.board === s.realm!.board).length).toBeGreaterThanOrEqual(4);
    s = finishRealm(s);
    expect(s.realm).toBeNull();
    // Every piece is either on the main board or in a captured list again.
    const captured = s.players[0].captured.length + s.players[1].captured.length;
    const onBoard = s.pieces.filter((p) => p.board === 0 && p.sq >= 0).length;
    expect(onBoard + captured).toBe(32);
    expect(before).toBe(6);
  });
  it('needs 2 captured pieces on each side', () => {
    const s = cardGame({ hands: [['RLM-E02'], []] });
    expect(tryPlay(s, 0, 'RLM-E02').ok).toBe(false);
  });
});

describe('RLM-E03 Gladiator Pit', () => {
  it('your rook or queen faces 2 enemy minor pieces', () => {
    let s = cardGame({ hands: [['RLM-E03'], []] });
    s = playCardOk(s, 0, 'RLM-E03', [P(s, 'd1')]);
    const inRealm = s.pieces.filter((p) => p.board === s.realm!.board);
    expect(inRealm.map((p) => p.type).sort()).toEqual(expect.arrayContaining(['Q']));
    expect(inRealm.filter((p) => p.color === 1).every((p) => p.type === 'N' || p.type === 'B')).toBe(true);
    expect(inRealm.filter((p) => p.color === 1)).toHaveLength(2);
  });
  it('needs two enemy minor pieces', () => {
    const s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['RLM-E03'], []] });
    expect(tryPlay(s, 0, 'RLM-E03', [P(s, 'a1')]).ok).toBe(false);
  });
});

describe('RLM-E04 Great Divide', () => {
  it('for 3 rounds only knights cross between the d- and e-files', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/R7/7P/3NK3 w - - 0 1', hands: [['RLM-E04'], []] });
    s = playCardOk(s, 0, 'RLM-E04');
    expect(canMove(s, 'a3d3')).toBe(true);
    expect(canMove(s, 'a3e3')).toBe(false);
    expect(canMove(s, 'a3h3')).toBe(false);
    expect(canMove(s, 'd1f2')).toBe(true); // knights jump the rift
  });
  it('the rift closes after 3 rounds', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/R7/7P/4K3 w - - 0 1', hands: [['RLM-E04'], []] });
    s = playCardOk(s, 0, 'RLM-E04');
    s = moves(s, 'a3a4', 'h7h6', 'a4a5', 'h6h5', 'a5a6', 'e8f8'); // even kings respect the rift
    expect(eff(s, 'divide')).toBeUndefined();
    expect(canMove(s, 'a6h6')).toBe(true);
  });
});

describe('RLM-L02 Chrono Bubble', () => {
  it('on each of your next 3 turns you make a second, non-capturing move', () => {
    let s = cardGame({ hands: [['RLM-L02'], []] });
    s = playCardOk(s, 0, 'RLM-L02');
    s = mv(s, 'e2e4');
    expect(s.turn.side).toBe(1); // not this turn
    s = mv(s, 'e7e5');
    s = mv(s, 'd2d4');
    expect(phaseOf(s)).toBe('extra');
    expect(legalMovesFor(s, 0).every((m) => m.cap === undefined)).toBe(true);
    s = mv(s, 'g1f3');
    expect(s.turn.side).toBe(1);
  });
  it('ends after 3 turns', () => {
    let s = cardGame({ hands: [['RLM-L02'], []] });
    s = playCardOk(s, 0, 'RLM-L02');
    // turn 1: no bonus; turns 2-4: a second move each
    s = moves(s, 'e2e4', 'e7e5', 'd2d3', 'b1c3', 'd7d6', 'c1d2', 'g1f3', 'c7c6', 'f1e2', 'a2a3');
    expect(s.turn.side).toBe(1);
    expect(getPlayerStatus(s, 0, 'chronoBubble')).toBeUndefined();
    s = moves(s, 'h7h6', 'h2h3');
    expect(s.turn.side).toBe(1); // back to one move a turn
  });
});

describe("RLM-L03 Dragon's Lair", () => {
  it('four of your pieces face a neutral Dragon that answers each move', () => {
    let s = cardGame({ hands: [['RLM-L03'], []] });
    s = playCardOk(s, 0, 'RLM-L03');
    const r = s.realm!;
    const inRealm = s.pieces.filter((p) => p.board === r.board);
    expect(inRealm.filter((p) => p.ctrl === 0)).toHaveLength(4);
    const dragon = inRealm.find((p) => p.type === 'D')!;
    expect(dragon.ctrl).toBe(2);
    const before = dragon.sq;
    const m = legalMovesFor(s, 0).find((x) => x.cap === undefined)!;
    s = applyOrThrow(s, 0, { t: 'REALM_MOVE', from: m.from, to: m.to }).state;
    // the Dragon answered at once and it is your move again
    expect(s.realm?.toMove).toBe(0);
    expect(s.pieces.find((p) => p.id === dragon.id)?.sq).not.toBe(before);
  });
  it('slaying the Dragon crowns the slayer a permanent Queen and grants an Epic card', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/R1B1K1NR w - - 0 1', hands: [['RLM-L03'], []] });
    s = playCardOk(s, 0, 'RLM-L03');
    const r = s.realm!;
    const b = s.boards[r.board]!;
    // Put the Dragon where one of the heroes can take it at once.
    const dragon = s.pieces.find((p) => p.board === r.board && p.type === 'D')!;
    const hero = s.pieces.find((p) => p.board === r.board && p.ctrl === 0 && p.type === 'R')!;
    const f = hero.sq % 8;
    const rk = Math.floor(hero.sq / 8);
    const target = [
      [f + 1, rk],
      [f - 1, rk],
      [f, rk + 1],
      [f, rk - 1],
    ]
      .filter(([x, y]) => x! >= 0 && x! < 8 && y! >= 0 && y! < 8)
      .map(([x, y]) => y! * 8 + x!)
      .find((q) => b.cells[q] === 0)!;
    b.cells[dragon.sq] = 0;
    dragon.sq = target;
    b.cells[target] = dragon.id;
    const heroHome = r.returnMap.find(([id]) => id === hero.id)![1];
    s = applyOrThrow(s, 0, { t: 'REALM_MOVE', from: hero.sq, to: target }).state;
    expect(s.realm).toBeNull();
    expect(s.pieces.find((p) => p.id === hero.id)?.type).toBe('Q');
    expect(s.pieces.find((p) => p.id === hero.id)?.sq).toBe(heroHome);
    expect(s.players[0].hand.some((c) => mustCard(c.id).rarity === 'epic')).toBe(true);
  });
});
