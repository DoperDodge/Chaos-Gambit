/** Hand-written ATTACK card tests (§12): core rule + edge case per card. Shove: breadth tests. */
import { describe, expect, it } from 'vitest';
import {
  getPlayerStatus,
  legalMovesFor,
  parseSq,
  phaseOf,
  projectFor,
  sideInCheck,
  type GameState,
} from '../../src/index.js';
import {
  A,
  at,
  canMove,
  cardGame,
  eff,
  give,
  giveStatus,
  hasSt,
  L,
  moves,
  mv,
  P,
  playCardOk,
  Q,
  tryPlay,
} from '../helpers/cards.js';

const ok = (s: GameState, id: string, picks: Parameters<typeof tryPlay>[3] = []) =>
  tryPlay(s, 0, id, picks).ok;

// ============================================================================== COMMON

describe('ATK-C02 Stun', () => {
  it('the enemy piece cannot move on its next turn', () => {
    let s = cardGame({ hands: [['ATK-C02'], []] });
    s = playCardOk(s, 0, 'ATK-C02', [P(s, 'g8')]);
    s = mv(s, 'e2e4');
    expect(legalMovesFor(s, 1).some((m) => m.from === parseSq('g8'))).toBe(false);
  });
  it('kings cannot be stunned', () => {
    const s = cardGame({ hands: [['ATK-C02'], []] });
    expect(ok(s, 'ATK-C02', [P(s, 'e8')])).toBe(false);
  });
});

describe('ATK-C03 Disarm', () => {
  it('the piece cannot capture for 2 of its turns but can still move', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/4P3/8/7P/4K3 w - - 0 1', hands: [['ATK-C03'], []] });
    s = playCardOk(s, 0, 'ATK-C03', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'd5e4')).toBe(false);
    expect(canMove(s, 'd5d4')).toBe(true);
    s = moves(s, 'h7h6', 'h3h4');
    expect(canMove(s, 'd5e4')).toBe(false);
  });
  it('wears off after those 2 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/4P3/8/7P/4K3 w - - 0 1', hands: [['ATK-C03'], []] });
    s = playCardOk(s, 0, 'ATK-C03', [P(s, 'd5')]);
    s = moves(s, 'h2h3', 'h7h6', 'h3h4', 'e8d8', 'e1d1');
    expect(canMove(s, 'd5e4')).toBe(true);
  });
});

describe('ATK-C04 Shackle', () => {
  it('an enemy slider moves at most one square for 3 turns', () => {
    let s = cardGame({ fen: 'r3k3/7p/8/8/8/8/7P/4K3 w - - 0 1', hands: [['ATK-C04'], []] });
    s = playCardOk(s, 0, 'ATK-C04', [P(s, 'a8')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'a8a7')).toBe(true);
    expect(canMove(s, 'a8a4')).toBe(false);
  });
  it('only sliders can be shackled', () => {
    const s = cardGame({ hands: [['ATK-C04'], []] });
    expect(ok(s, 'ATK-C04', [P(s, 'b8')])).toBe(false);
    expect(ok(s, 'ATK-C04', [P(s, 'c8')])).toBe(true);
  });
});

describe('ATK-C05 Cull the Weak', () => {
  it('destroys an enemy pawn that has not moved', () => {
    let s = cardGame({ hands: [['ATK-C05'], []] });
    s = playCardOk(s, 0, 'ATK-C05', [P(s, 'h7')]);
    expect(at(s, 'h7')).toBeUndefined();
  });
  it('moved pawns are safe', () => {
    let s = cardGame({ hands: [['ATK-C05'], []] });
    s = moves(s, 'e2e4', 'h7h6');
    expect(ok(s, 'ATK-C05', [P(s, 'h6')])).toBe(false);
  });
});

describe('ATK-C06 Rust', () => {
  it('the enemy can no longer castle', () => {
    let s = cardGame({ fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', hands: [['ATK-C06'], []] });
    s = playCardOk(s, 0, 'ATK-C06');
    s = mv(s, 'a2a3');
    expect(canMove(s, 'e8g8')).toBe(false);
    expect(canMove(s, 'e8c8')).toBe(false);
  });
  it('cannot be played twice to no effect', () => {
    let s = cardGame({ hands: [['ATK-C06'], []] });
    s = playCardOk(s, 0, 'ATK-C06');
    s = moves(s, 'a2a3', 'a7a6');
    give(s, 0, 'ATK-C06');
    expect(ok(s, 'ATK-C06')).toBe(false);
  });
});

describe('ATK-C07 Provoke', () => {
  it('on their next turn, if the piece can capture, they must capture with it', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/4P3/8/7P/4K3 w - - 0 1', hands: [['ATK-C07'], []] });
    s = playCardOk(s, 0, 'ATK-C07', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    const ms = legalMovesFor(s, 1);
    expect(ms).toHaveLength(1);
    expect(ms[0]!.to).toBe(parseSq('e4'));
  });
  it('without a capture available they move freely', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-C07'], []] });
    s = playCardOk(s, 0, 'ATK-C07', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'h7h6')).toBe(true);
  });
});

describe('ATK-C08 Pawn Punt', () => {
  it('moves an enemy pawn back one square', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-C08'], []] });
    s = playCardOk(s, 0, 'ATK-C08', [P(s, 'd5')]);
    expect(at(s, 'd6')?.color).toBe(1);
  });
  it('never behind its starting rank or into an occupied square', () => {
    const s = cardGame({ fen: '4k3/3n3p/3p4/8/8/8/7P/4K3 w - - 0 1', hands: [['ATK-C08'], []] });
    expect(ok(s, 'ATK-C08', [P(s, 'h7')])).toBe(false);
    expect(ok(s, 'ATK-C08', [P(s, 'd6')])).toBe(false);
  });
});

describe('ATK-C09 Hobble', () => {
  it('the piece cannot move toward its own back rank for 3 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-C09'], []] });
    s = playCardOk(s, 0, 'ATK-C09', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'd5c7')).toBe(false);
    expect(canMove(s, 'd5f6')).toBe(false);
    expect(canMove(s, 'd5c3')).toBe(true);
  });
  it('sideways or forward moves stay legal', () => {
    let s = cardGame({ fen: '4k3/7p/8/3r4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-C09'], []] });
    s = playCardOk(s, 0, 'ATK-C09', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'd5a5')).toBe(true);
    expect(canMove(s, 'd5d2')).toBe(true);
    expect(canMove(s, 'd5d7')).toBe(false);
  });
});

describe('ATK-C10 Static Jam', () => {
  it('the enemy cannot play Effect cards for 2 turns', () => {
    let s = cardGame({ hands: [['ATK-C10'], ['EFF-C01', 'STG-C01']] });
    s = playCardOk(s, 0, 'ATK-C10');
    s = mv(s, 'e2e4');
    expect(tryPlay(s, 1, 'EFF-C01', [P(s, 'd7')]).ok).toBe(false);
  });
  it('other classes are unaffected', () => {
    let s = cardGame({ hands: [['ATK-C10'], ['EFF-C01', 'STG-C01']] });
    s = playCardOk(s, 0, 'ATK-C10');
    s = mv(s, 'e2e4');
    expect(tryPlay(s, 1, 'STG-C01', [Q('d5')]).ok).toBe(true);
  });
});

describe('ATK-C11 Tag', () => {
  it('Marks an enemy piece for 6 turns', () => {
    let s = cardGame({ hands: [['ATK-C11'], []] });
    s = playCardOk(s, 0, 'ATK-C11', [P(s, 'g8')]);
    expect(at(s, 'g8')!.st.find((x) => x.k === 'marked')?.n).toBe(6);
  });
  it('a Marked piece cannot be Shielded by its owner', () => {
    let s = cardGame({ hands: [['ATK-C11'], ['EFF-C01']] });
    s = playCardOk(s, 0, 'ATK-C11', [P(s, 'g8')]);
    s = mv(s, 'e2e4');
    expect(tryPlay(s, 1, 'EFF-C01', [P(s, 'g8')]).ok).toBe(false);
  });
});

describe('ATK-C12 Sweep', () => {
  it('reveals one of their face-down cards to you; it stays set', () => {
    let s = cardGame({ hands: [['ATK-C12'], ['TRP-C01']] });
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'TRP-C01', [Q('d4')]);
    s = mv(s, 'e7e5');
    expect(projectFor(s, 0).players[1].faceDown[0]!.id).toBeUndefined();
    s = playCardOk(s, 0, 'ATK-C12');
    expect(projectFor(s, 0).players[1].faceDown[0]!.id).toBe('TRP-C01');
    expect(projectFor(s, 0).players[1].faceDown[0]!.sq).toBeUndefined();
    expect(s.players[1].faceDown).toHaveLength(1);
  });
  it('is unplayable when they have nothing set', () => {
    const s = cardGame({ hands: [['ATK-C12'], []] });
    expect(ok(s, 'ATK-C12')).toBe(false);
  });
});

describe('ATK-C13 Lasso', () => {
  it('pulls an enemy piece one square toward yours along a clear line', () => {
    let s = cardGame({ fen: '4k3/r6p/8/8/8/8/7P/R3K3 w - - 0 1', hands: [['ATK-C13'], []] });
    s = playCardOk(s, 0, 'ATK-C13', [P(s, 'a1'), P(s, 'a7')]);
    expect(at(s, 'a6')?.color).toBe(1);
  });
  it('needs a clear line with room between', () => {
    const s = cardGame({ fen: '4k3/r6p/8/p7/8/8/7P/R3K3 w - - 0 1', hands: [['ATK-C13'], []] });
    expect(ok(s, 'ATK-C13', [P(s, 'a1'), P(s, 'a7')])).toBe(false); // a5 blocks
    expect(ok(s, 'ATK-C13', [P(s, 'a1'), P(s, 'a5')])).toBe(true);
  });
});

describe('ATK-C14 Needle Prick', () => {
  it('an enemy pawn cannot move forward for 2 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/4P3/8/7P/4K3 w - - 0 1', hands: [['ATK-C14'], []] });
    s = playCardOk(s, 0, 'ATK-C14', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'd5d4')).toBe(false);
  });
  it('captures are still allowed', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/4P3/8/7P/4K3 w - - 0 1', hands: [['ATK-C14'], []] });
    s = playCardOk(s, 0, 'ATK-C14', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    expect(canMove(s, 'd5e4')).toBe(true);
  });
});

// ============================================================================== RARE

describe('ATK-R03 Poison Touch', () => {
  it('Doomed(4): the piece dies at the end of its owner’s 4th turn, Shield or not', () => {
    let s = cardGame({ fen: '4k3/7p/2n5/8/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R03'], []] });
    s = playCardOk(s, 0, 'ATK-R03', [P(s, 'c6')]);
    giveStatus(s, 'c6', 'shielded', 9, 1);
    s = moves(s, 'h2h3', 'h7h6', 'h3h4', 'h6h5', 'e1d1', 'e8d8', 'd1c1');
    expect(at(s, 'c6')?.type).toBe('N');
    s = moves(s, 'd8e8');
    expect(at(s, 'c6')).toBeUndefined();
  });
  it('capturing first clears it; kings are immune', () => {
    let s = cardGame({ fen: '4k3/7p/2n5/8/3P4/8/7P/4K3 w - - 0 1', hands: [['ATK-R03'], []] });
    expect(tryPlay(s, 0, 'ATK-R03', [P(s, 'e8')]).ok).toBe(false);
    s = playCardOk(s, 0, 'ATK-R03', [P(s, 'c6')]);
    s = moves(s, 'h2h3', 'c6d4');
    expect(hasSt(s, 'd4', 'doomed')).toBe(false);
    s = moves(s, 'h3h4', 'h7h6', 'e1d1', 'h6h5', 'd1c1', 'e8d8', 'c1b1', 'd8e8');
    expect(at(s, 'd4')?.type).toBe('N');
  });
});

describe('ATK-R01 Assassinate', () => {
  it('destroys an undefended enemy knight or bishop', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R01'], []] });
    s = playCardOk(s, 0, 'ATK-R01', [P(s, 'd5')]);
    expect(at(s, 'd5')).toBeUndefined();
  });
  it('a defended piece is safe', () => {
    const s = cardGame({ fen: '4k3/2p4p/8/3n4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R01'], []] });
    // c7 pawn does not defend d5 (pawns defend diagonally forward: c7 covers b6/d6)
    expect(ok(s, 'ATK-R01', [P(s, 'd5')])).toBe(true);
    const t = cardGame({ fen: '4k3/7p/2p5/3n4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R01'], []] });
    expect(ok(t, 'ATK-R01', [P(t, 'd5')])).toBe(false);
  });
});

describe('ATK-R02 Snipe', () => {
  it('a slider captures through exactly one blocker; that is the move for the turn', () => {
    let s = cardGame({ fen: '4k3/r6p/8/8/P7/8/7P/R3K3 w - - 0 1', hands: [['ATK-R02'], []] });
    s = playCardOk(s, 0, 'ATK-R02', [P(s, 'a1'), P(s, 'a7')]);
    expect(at(s, 'a7')?.type).toBe('R');
    expect(at(s, 'a7')?.color).toBe(0);
    expect(at(s, 'a4')?.type).toBe('P');
    expect(s.turn.side).toBe(1);
  });
  it('not through two blockers, never the king', () => {
    const s = cardGame({ fen: 'r3k3/p6p/8/8/P7/8/7P/R3K3 w - - 0 1', hands: [['ATK-R02'], []] });
    expect(ok(s, 'ATK-R02', [P(s, 'a1'), P(s, 'a8')])).toBe(false);
    const t = cardGame({ fen: '4k3/4p3/8/8/8/8/7P/4RK2 w - - 0 1', hands: [['ATK-R02'], []] });
    expect(ok(t, 'ATK-R02', [P(t, 'e1'), P(t, 'e8')])).toBe(false);
  });
});

describe('ATK-R04 Banish', () => {
  it('removes an enemy knight, bishop or rook for 3 turns, then it returns to its square', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R04'], []] });
    s = playCardOk(s, 0, 'ATK-R04', [P(s, 'd5')]);
    expect(at(s, 'd5')).toBeUndefined();
    s = moves(s, 'h2h3', 'h7h6', 'h3h4', 'e8d8', 'e1d1', 'd8e8');
    expect(at(s, 'd5')).toBeUndefined();
    s = mv(s, 'd1c1');
    expect(at(s, 'd5')?.type).toBe('N');
  });
  it('pawns and queens cannot be banished; an occupied home means the nearest empty square', () => {
    let s = cardGame({ fen: '3qk3/7p/8/3n4/8/8/7P/3QK3 w - - 0 1', hands: [['ATK-R04'], []] });
    expect(ok(s, 'ATK-R04', [P(s, 'h7')])).toBe(false);
    expect(ok(s, 'ATK-R04', [P(s, 'd8')])).toBe(false);
    s = playCardOk(s, 0, 'ATK-R04', [P(s, 'd5')]);
    s = moves(s, 'd1d5', 'h7h6', 'd5d4', 'e8e7', 'd4d5', 'e7e8', 'h2h3');
    const n = s.pieces.find((p) => p.type === 'N')!;
    expect(n.sq).toBeGreaterThanOrEqual(0);
    expect(n.sq).not.toBe(parseSq('d5'));
  });
});

describe('ATK-R05 Charm', () => {
  it('you control an enemy pawn for 2 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R05'], []] });
    s = playCardOk(s, 0, 'ATK-R05', [P(s, 'd5')]);
    expect(at(s, 'd5')?.ctrl).toBe(0);
    expect(canMove(s, 'd5d6')).toBe(true); // it moves in your direction
  });
  it('control returns afterwards', () => {
    let s = cardGame({ fen: '4k3/7p/8/3p4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R05'], []] });
    s = playCardOk(s, 0, 'ATK-R05', [P(s, 'd5')]);
    s = moves(s, 'h2h3', 'h7h6', 'h3h4', 'e8d8', 'e1d1');
    expect(at(s, 'd5')?.ctrl).toBe(1);
  });
});

describe('ATK-R06 Gale Force', () => {
  it('pushes every enemy piece on the rank one square back', () => {
    let s = cardGame({ fen: '4k3/7p/8/n2p4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R06'], []] });
    s = playCardOk(s, 0, 'ATK-R06', [L('rank', 4)]);
    expect(at(s, 'a6')?.type).toBe('N');
    expect(at(s, 'd6')?.type).toBe('P');
  });
  it('blocked pieces and kings stay', () => {
    let s = cardGame({ fen: '8/3p3p/8/3pk3/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R06'], []] });
    s = playCardOk(s, 0, 'ATK-R06', [L('rank', 4)]);
    expect(at(s, 'd6')?.type).toBe('P');
    expect(at(s, 'e5')?.type).toBe('K');
  });
});

describe('ATK-R07 Chain Lightning', () => {
  it('Freezes an enemy piece for 2 turns and enemy pieces next to it for 1', () => {
    let s = cardGame({ hands: [['ATK-R07'], []] });
    s = playCardOk(s, 0, 'ATK-R07', [P(s, 'd7')]);
    expect(at(s, 'd7')!.st.find((x) => x.k === 'frozen')?.n).toBe(2);
    expect(at(s, 'c7')!.st.find((x) => x.k === 'frozen')?.n).toBe(1);
    expect(hasSt(s, 'e8', 'frozen')).toBe(false); // the king is immune
  });
  it('your own adjacent pieces are unaffected', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/3P4/8/7P/4K3 w - - 0 1', hands: [['ATK-R07'], []] });
    s = playCardOk(s, 0, 'ATK-R07', [P(s, 'd5')]);
    expect(hasSt(s, 'd4', 'frozen')).toBe(false);
  });
});

describe("ATK-R08 Hunter's Mark", () => {
  it('capturing the marked piece gives you an extra move', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/3RK3 w - - 0 1', hands: [['ATK-R08'], []] });
    s = playCardOk(s, 0, 'ATK-R08', [P(s, 'd5')]);
    s = moves(s, 'h2h3', 'h7h6', 'd1d5');
    expect(phaseOf(s)).toBe('extra');
  });
  it('no bonus once the mark is gone', () => {
    let s = cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/3RK3 w - - 0 1', hands: [['ATK-R08'], ['EFF-C15']] });
    s = playCardOk(s, 0, 'ATK-R08', [P(s, 'd5')]);
    s = mv(s, 'h2h3');
    s = playCardOk(s, 1, 'EFF-C15', [P(s, 'd5')]);
    s = moves(s, 'h7h6', 'd1d5');
    expect(s.turn.side).toBe(1);
  });
});

describe('ATK-R09 Scramble', () => {
  it('shuffles the enemy pieces on a rank among their own squares', () => {
    let s = cardGame({ hands: [['ATK-R09'], []] });
    const before = s.pieces.filter((p) => p.color === 1 && Math.floor(p.sq / 8) === 7 && p.type !== 'K');
    s = playCardOk(s, 0, 'ATK-R09', [L('rank', 7)]);
    const after = s.pieces.filter((p) => p.color === 1 && Math.floor(p.sq / 8) === 7);
    expect(after).toHaveLength(8);
    expect(at(s, 'e8')?.type).toBe('K');
    const moved = before.filter((p) => s.pieces.find((q) => q.id === p.id)!.sq !== p.sq);
    expect(moved.length).toBeLessThanOrEqual(4);
  });
  it('needs at least two enemy pieces on the rank', () => {
    const s = cardGame({ fen: '4k3/7p/8/3n4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R09'], []] });
    expect(ok(s, 'ATK-R09', [L('rank', 4)])).toBe(false);
  });
});

describe('ATK-R10 Purge', () => {
  it('removes enemy-made statuses and zones in the area (a Doom simply ends)', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3N4/8/7P/4K3 w - - 0 1', hands: [['ATK-R10'], []] });
    giveStatus(s, 'd4', 'doomed', 1, 1);
    giveStatus(s, 'd4', 'slowed', 2, 1);
    s.effects.push({
      id: s.nextId++,
      k: 'mud',
      owner: 1,
      board: 0,
      sqs: [parseSq('c3'), parseSq('h3')],
      n: 3,
      tick: 'own',
      born: 0,
    });
    s = playCardOk(s, 0, 'ATK-R10', [A('c3')]);
    expect(at(s, 'd4')?.type).toBe('N');
    expect(at(s, 'd4')!.st).toHaveLength(0);
    expect(eff(s, 'mud')!.sqs).toEqual([parseSq('h3')]);
  });
  it('leaves your own statuses and zones alone', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3N4/8/7P/4K3 w - - 0 1', hands: [['ATK-R10'], []] });
    giveStatus(s, 'd4', 'shielded', 2, 0);
    s.effects.push({
      id: s.nextId++,
      k: 'mud',
      owner: 0,
      board: 0,
      sqs: [parseSq('c3')],
      n: 3,
      tick: 'own',
      born: 0,
    });
    s = playCardOk(s, 0, 'ATK-R10', [A('c3')]);
    expect(hasSt(s, 'd4', 'shielded')).toBe(true);
    expect(eff(s, 'mud')).toBeDefined();
  });
});

describe('ATK-R11 Concussion', () => {
  it('Freezes two adjacent enemy pieces for 1 turn', () => {
    let s = cardGame({ hands: [['ATK-R11'], []] });
    s = playCardOk(s, 0, 'ATK-R11', [P(s, 'd7'), P(s, 'e7')]);
    expect(hasSt(s, 'd7', 'frozen') && hasSt(s, 'e7', 'frozen')).toBe(true);
  });
  it('the two pieces must be adjacent', () => {
    const s = cardGame({ hands: [['ATK-R11'], []] });
    expect(ok(s, 'ATK-R11', [P(s, 'a7'), P(s, 'h7')])).toBe(false);
  });
});

describe('ATK-R12 Pincer', () => {
  it('destroys an enemy piece caught between two of yours', () => {
    let s = cardGame({ fen: '4k3/7p/8/2NnN3/8/8/7P/4K3 w - - 0 1', hands: [['ATK-R12'], []] });
    s = playCardOk(s, 0, 'ATK-R12', [P(s, 'd5')]);
    expect(at(s, 'd5')).toBeUndefined();
  });
  it('queens are immune and the sides must be opposite', () => {
    const s = cardGame({ fen: '4k3/7p/8/2NqN3/8/2N5/7P/4K3 w - - 0 1', hands: [['ATK-R12'], []] });
    expect(ok(s, 'ATK-R12', [P(s, 'd5')])).toBe(false);
    const t = cardGame({ fen: '4k3/7p/8/2Nn4/2N5/8/7P/4K3 w - - 0 1', hands: [['ATK-R12'], []] });
    expect(ok(t, 'ATK-R12', [P(t, 'd5')])).toBe(false);
  });
});

// ============================================================================== EPIC

describe('ATK-E02 Execution', () => {
  it('destroys an enemy piece that is Frozen or Marked', () => {
    let s = cardGame({ fen: '4k3/7p/2n5/5b2/8/8/7P/4K3 w - - 0 1', hands: [['ATK-E02'], []] });
    giveStatus(s, 'c6', 'frozen', 1, 0);
    s = playCardOk(s, 0, 'ATK-E02', [P(s, 'c6')]);
    expect(at(s, 'c6')).toBeUndefined();
    expect(s.players[1].captured).toHaveLength(1);
    s = cardGame({ fen: '4k3/7p/2n5/5b2/8/8/7P/4K3 w - - 0 1', hands: [['ATK-E02'], []] });
    giveStatus(s, 'f5', 'marked', 6, 0);
    s = playCardOk(s, 0, 'ATK-E02', [P(s, 'f5')]);
    expect(at(s, 'f5')).toBeUndefined();
  });
  it('needs a Frozen/Marked target that is not Shielded', () => {
    const s = cardGame({ fen: '4k3/7p/2n5/5b2/8/8/7P/4K3 w - - 0 1', hands: [['ATK-E02'], []] });
    expect(tryPlay(s, 0, 'ATK-E02', [P(s, 'c6')]).ok).toBe(false);
    giveStatus(s, 'f5', 'frozen', 1, 0);
    giveStatus(s, 'f5', 'shielded', 2, 1);
    expect(tryPlay(s, 0, 'ATK-E02', [P(s, 'f5')]).ok).toBe(false);
  });
});

describe('ATK-E01 Meteor Strike', () => {
  it('telegraphed: at the start of your next turn every non-king piece inside is destroyed', () => {
    let s = cardGame({ fen: '4k3/7p/2n5/3P4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-E01'], []] });
    s = playCardOk(s, 0, 'ATK-E01', [A('b4')]); // b4-d6
    expect(projectFor(s, 1).effects.some((e) => e.k === 'meteor')).toBe(true);
    s = mv(s, 'h2h3');
    expect(at(s, 'c6')?.type).toBe('N');
    s = mv(s, 'h7h6');
    expect(at(s, 'c6')).toBeUndefined();
    expect(at(s, 'd5')).toBeUndefined(); // your own pawn too
    expect(eff(s, 'meteor')).toBeUndefined();
  });
  it('kings and Shielded pieces survive', () => {
    let s = cardGame({ fen: '8/7p/2nk4/8/8/8/7P/4K3 w - - 0 1', hands: [['ATK-E01'], []] });
    s = playCardOk(s, 0, 'ATK-E01', [A('b4')]);
    giveStatus(s, 'c6', 'shielded', 5, 1);
    s = moves(s, 'h2h3', 'h7h6');
    expect(at(s, 'c6')?.type).toBe('N');
    expect(at(s, 'd6')?.type).toBe('K');
  });
});

describe('ATK-E03 Possession', () => {
  it('you control an enemy non-queen piece for 2 turns', () => {
    let s = cardGame({ fen: '4k3/7p/8/3r4/8/8/7P/4K3 w - - 0 1', hands: [['ATK-E03'], []] });
    s = playCardOk(s, 0, 'ATK-E03', [P(s, 'd5')]);
    expect(canMove(s, 'd5d1')).toBe(true);
  });
  it('queens are immune', () => {
    const s = cardGame({ hands: [['ATK-E03'], []] });
    expect(ok(s, 'ATK-E03', [P(s, 'd8')])).toBe(false);
  });
});

describe('ATK-E04 Return to Sender', () => {
  it('sends an enemy piece back to its starting square, Frozen 2', () => {
    let s = cardGame({ hands: [['ATK-E04'], []] });
    s = moves(s, 'e2e4', 'g8f6');
    s = playCardOk(s, 0, 'ATK-E04', [P(s, 'f6')]);
    expect(at(s, 'g8')?.type).toBe('N');
    expect(at(s, 'g8')!.st.find((x) => x.k === 'frozen')?.n).toBe(2);
  });
  it('an occupied home means the nearest empty square in its first two ranks', () => {
    let s = cardGame({ hands: [['ATK-E04'], []] });
    s = moves(s, 'e2e4', 'g8f6', 'a2a3', 'h8g8', 'b2b3');
    s = mv(s, 'f6h5');
    s = playCardOk(s, 0, 'ATK-E04', [P(s, 'h5')]);
    const n = s.pieces.find(
      (p) => p.color === 1 && p.type === 'N' && p.sq >= 48 && p.origin === parseSq('g8'),
    )!;
    expect(n.sq).toBe(parseSq('h8'));
  });
});

describe('ATK-E05 Scorched Vanguard', () => {
  it('destroys the two most advanced enemy pawns', () => {
    let s = cardGame({ fen: '4k3/p6p/8/3p4/2p5/8/7P/4K3 w - - 0 1', hands: [['ATK-E05'], []] });
    s = playCardOk(s, 0, 'ATK-E05');
    expect(at(s, 'c4')).toBeUndefined();
    expect(at(s, 'd5')).toBeUndefined();
    expect(at(s, 'a7')?.type).toBe('P');
  });
  it('needs enemy pawns', () => {
    const s = cardGame({ fen: '4k3/8/8/8/8/8/7P/4K2R w - - 0 1', hands: [['ATK-E05'], []] });
    expect(ok(s, 'ATK-E05')).toBe(false);
  });
});

describe('ATK-E06 Thunderclap', () => {
  it('on a line: enemy pawns die, other enemy pieces (not the queen) are Frozen 2', () => {
    let s = cardGame({ hands: [['ATK-E06'], []] });
    s = playCardOk(s, 0, 'ATK-E06', [L('file', 3)]);
    expect(at(s, 'd7')).toBeUndefined();
    expect(hasSt(s, 'd8', 'frozen')).toBe(false); // queen spared
    s = cardGame({ hands: [['ATK-E06'], []] });
    s = playCardOk(s, 0, 'ATK-E06', [L('rank', 7)]);
    expect(hasSt(s, 'b8', 'frozen')).toBe(true);
  });
  it('your own pieces on the line are untouched', () => {
    let s = cardGame({ hands: [['ATK-E06'], []] });
    s = playCardOk(s, 0, 'ATK-E06', [L('file', 3)]);
    expect(at(s, 'd2')?.color).toBe(0);
  });
});

describe('ATK-E07 Gravity Crush', () => {
  it('destroys an enemy piece that has not moved in their last 3 turns', () => {
    let s = cardGame({ hands: [[], []] });
    s = moves(s, 'e2e4', 'e7e5', 'd2d3', 'd7d6', 'c2c3', 'c7c6');
    give(s, 0, 'ATK-E07');
    s = playCardOk(s, 0, 'ATK-E07', [P(s, 'g8')]);
    expect(at(s, 'g8')).toBeUndefined();
  });
  it('a piece that moved recently is safe', () => {
    let s = cardGame({ hands: [[], []] });
    s = moves(s, 'e2e4', 'e7e5', 'd2d3', 'd7d6', 'c2c3', 'g8f6');
    give(s, 0, 'ATK-E07');
    expect(ok(s, 'ATK-E07', [P(s, 'f6')])).toBe(false);
  });
});

describe('ATK-E08 Shockwave', () => {
  it('adjacent enemy pieces are blasted 2 squares away', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/3np3/3N4/7P/4K3 w - - 0 1', hands: [['ATK-E08'], []] });
    s = playCardOk(s, 0, 'ATK-E08', [P(s, 'd3')]);
    expect(at(s, 'd6')?.type).toBe('N'); // straight up
    expect(at(s, 'g6')?.type).toBe('P'); // diagonally away
  });
  it('a piece that cannot travel the full 2 squares is destroyed', () => {
    let s = cardGame({ fen: '4k3/7p/3p4/8/3n4/3N4/7P/4K3 w - - 0 1', hands: [['ATK-E08'], []] });
    s = playCardOk(s, 0, 'ATK-E08', [P(s, 'd3')]);
    expect(at(s, 'd4')).toBeUndefined();
    expect(s.players[1].captured.at(-1)?.type).toBe('N');
  });
});

// ============================================================================== LEGENDARY

describe('ATK-L01 Divine Smite', () => {
  it('destroys any enemy piece and Silences the enemy for 2 turns', () => {
    let s = cardGame({ hands: [['ATK-L01'], ['EFF-C01']] });
    s = playCardOk(s, 0, 'ATK-L01', [P(s, 'd8')]);
    expect(at(s, 'd8')).toBeUndefined();
    expect(getPlayerStatus(s, 1, 'silenced')?.n).toBe(2);
    s = mv(s, 'e2e4');
    expect(tryPlay(s, 1, 'EFF-C01', [P(s, 'd7')]).ok).toBe(false);
  });
  it('the king is immune', () => {
    const s = cardGame({ hands: [['ATK-L01'], []] });
    expect(ok(s, 'ATK-L01', [P(s, 'e8')])).toBe(false);
  });
});

describe('ATK-L02 Orbital Lance', () => {
  it('destroys every non-king piece on a file, both colours', () => {
    let s = cardGame({ hands: [['ATK-L02'], []] });
    s = playCardOk(s, 0, 'ATK-L02', [L('file', 0)]);
    for (const q of ['a1', 'a2', 'a7', 'a8']) expect(at(s, q)).toBeUndefined();
  });
  it('kings survive; it cannot open a line onto your own king', () => {
    let s = cardGame({ fen: '4k3/4p3/8/8/8/8/4P2P/R3K3 w - - 0 1', hands: [['ATK-L02'], []] });
    s = playCardOk(s, 0, 'ATK-L02', [L('file', 4)]);
    expect(at(s, 'e1')?.type).toBe('K');
    expect(at(s, 'e8')?.type).toBe('K');
    expect(at(s, 'e2')).toBeUndefined();
    // d2 blocks the a5 bishop's diagonal to e1: lancing the d-file would expose the king.
    const t = cardGame({ fen: '4k3/7p/8/b7/8/8/3N3P/4K3 w - - 0 1', hands: [['ATK-L02'], []] });
    expect(ok(t, 'ATK-L02', [L('file', 3)])).toBe(false);
  });
});

describe("ATK-L03 Coup d'État", () => {
  it('swaps the enemy king with one of their pieces; they lose castling', () => {
    let s = cardGame({ hands: [['ATK-L03'], []] });
    s = playCardOk(s, 0, 'ATK-L03', [P(s, 'a7')]);
    expect(at(s, 'a7')?.type).toBe('K');
    expect(at(s, 'e8')?.type).toBe('P');
    expect(s.players[1].noCastle).toBe(true);
  });
  it('may leave them in check', () => {
    let s = cardGame({ fen: '4k3/7p/8/8/8/1n6/7P/R3K3 w - - 0 1', hands: [['ATK-L03'], []] });
    s = playCardOk(s, 0, 'ATK-L03', [P(s, 'b3')]);
    s = mv(s, 'h2h3');
    expect(sideInCheck(s, 1)).toBe(false);
    s = cardGame({ fen: '4k3/7p/8/8/8/8/n6P/R3K3 w - - 0 1', hands: [['ATK-L03'], []] });
    s = playCardOk(s, 0, 'ATK-L03', [P(s, 'a2')]);
    expect(sideInCheck(s, 1)).toBe(true);
  });
});
