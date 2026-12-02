/** Hand-written COUNTER card tests (§12). Counter (CTR-C01): anchors.test.ts. */
import { describe, expect, it } from 'vitest';
import { cardGame, hasSt, moves, mv, P, playCardOk } from '../helpers/cards.js';

describe('CTR-R04 Seal of Silence', () => {
  const setup = () => {
    let s = cardGame({ hands: [['EFF-E02', 'EFF-R01', 'STG-E06'], ['CTR-R04']] });
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'CTR-R04');
    return mv(s, 'e7e5');
  };
  it('cancels an Epic Effect: the card is spent with no effect', () => {
    let s = setup();
    s = playCardOk(s, 0, 'EFF-E02');
    expect(hasSt(s, 'd2', 'shielded')).toBe(false);
    expect(s.players[1].faceDown).toHaveLength(0);
    expect(s.players[0].hand.map((c) => c.id)).not.toContain('EFF-E02');
  });
  it('ignores Rare Effects and Epics of other classes', () => {
    let s = setup();
    s = playCardOk(s, 0, 'EFF-R01', [P(s, 'd2')]);
    expect(hasSt(s, 'd2', 'shielded')).toBe(true);
    expect(s.players[1].faceDown).toHaveLength(1);
    s = moves(s, 'g1f3', 'b8c6');
    s = playCardOk(s, 0, 'STG-E06');
    expect(s.effects.some((e) => e.k === 'eclipse')).toBe(true);
    expect(s.players[1].faceDown).toHaveLength(1);
  });
});
