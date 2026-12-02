/** Hand-written RITUAL card tests (§12). Hercules: anchors.test.ts; Blood for Cards core: breadth. */
import { describe, expect, it } from 'vitest';
import { at, cardGame, giveStatus, P, playCardOk, tryPlay } from '../helpers/cards.js';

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
