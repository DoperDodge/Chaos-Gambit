/** Hand-written ATTACK card tests (§12). Shove: cards-breadth.test.ts. */
import { describe, expect, it } from 'vitest';
import { at, cardGame, giveStatus, hasSt, moves, P, playCardOk, tryPlay } from '../helpers/cards.js';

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
