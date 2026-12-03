import { describe, expect, it } from 'vitest';
import { DISCARD_SET_AFTER, apply, eventsFor, projectFor, type GameState } from '../src/index.js';
import { Q, cardGame, give, moves, playCardOk } from './helpers/cards.js';

/** Kings walk new squares so passing turns never repeats a position. */
const WALK = ['e1d1', 'e8d8', 'd1c1', 'd8c8', 'c1b1', 'c8b8', 'b1a1', 'b8a8', 'a1a2', 'a8a7', 'a2b2', 'a7b7'];
const walker = () => {
  let i = 0;
  return (s: GameState, n: number) => {
    const ms = WALK.slice(i * 2, (i + n) * 2);
    i += n;
    return moves(s, ...ms);
  };
};

const setUp = (ids: string[], picks = [[Q('h5')], [Q('g5')]]) => {
  let s = cardGame({ fen: '4k3/7p/8/8/8/8/7P/4K3 w - - 0 1' });
  ids.forEach((id) => give(s, 0, id));
  // one card per turn: set the first now, the second next turn
  s = playCardOk(s, 0, ids[0]!, picks[0]);
  return s;
};

describe('Discard a set card (M9)', () => {
  it(`unlocks after ${DISCARD_SET_AFTER} of your turns, frees the slot, and hides the card from the opponent`, () => {
    const passRounds = walker();
    let s = setUp(['TRP-C01']);
    const iid = s.players[0].faceDown[0]!.iid;
    expect(projectFor(s, 0).players[0].faceDown[0]!.discardIn).toBe(DISCARD_SET_AFTER);
    for (let r = 0; r < DISCARD_SET_AFTER; r++) {
      const tooSoon = apply(s, 0, { t: 'DISCARD_SET', iid });
      expect(tooSoon.ok ? 'ok' : tooSoon.code).toBe('too_soon');
      s = passRounds(s, 1);
      expect(projectFor(s, 0).players[0].faceDown[0]!.discardIn).toBe(DISCARD_SET_AFTER - r - 1);
    }
    // the opponent never learns the countdown
    expect(projectFor(s, 1).players[0].faceDown[0]!.discardIn).toBeUndefined();
    const r = apply(s, 0, { t: 'DISCARD_SET', iid });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.players[0].faceDown).toHaveLength(0);
    // free: still my turn, no card play used, no move made
    expect(r.state.turn.side).toBe(0);
    expect(r.state.turn.cardsPlayed).toBe(0);
    const mine = eventsFor(r.state, 0, r.events).find((e) => e.t === 'CARD_DISCARDED');
    const theirs = eventsFor(r.state, 1, r.events).find((e) => e.t === 'CARD_DISCARDED');
    expect(mine).toMatchObject({ card: 'TRP-C01', reason: 'unset' });
    expect(theirs).toEqual({ t: 'CARD_DISCARDED', side: 0, reason: 'unset' });
  });

  it('makes room for another trap at the face-down limit', () => {
    const passRounds = walker();
    let s = setUp(['TRP-C01', 'TRP-C02', 'TRP-C03']);
    s = passRounds(s, 1);
    s = playCardOk(s, 0, 'TRP-C02', [Q('g5')]);
    s = passRounds(s, DISCARD_SET_AFTER - 1);
    expect(apply(s, 0, { t: 'PLAY_CARD', iid: s.players[0].hand[0]!.iid, picks: [Q('f5')] }).ok).toBe(false);
    // the first trap is old enough, the second is not yet
    const [first, second] = s.players[0].faceDown;
    expect(apply(s, 0, { t: 'DISCARD_SET', iid: second!.iid }).ok).toBe(false);
    const r = apply(s, 0, { t: 'DISCARD_SET', iid: first!.iid });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    s = playCardOk(r.state, 0, 'TRP-C03', [Q('f5')]);
    expect(s.players[0].faceDown.map((f) => f.id)).toEqual(['TRP-C02', 'TRP-C03']);
  });

  it("only on your own turn before moving; a trap's hidden zone leaves with it", () => {
    const passRounds = walker();
    let s = setUp(['TRP-L02'], [[]]);
    expect(s.effects.some((e) => e.k === 'mines')).toBe(true);
    s = passRounds(s, DISCARD_SET_AFTER);
    const iid = s.players[0].faceDown[0]!.iid;
    expect(apply(s, 1, { t: 'DISCARD_SET', iid }).ok).toBe(false);
    const r = apply(s, 0, { t: 'DISCARD_SET', iid });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.effects.some((e) => e.k === 'mines')).toBe(false);
    // the mines' removal is private too
    expect(eventsFor(r.state, 1, r.events).some((e) => e.t === 'ZONE_EXPIRED')).toBe(false);
    // after the move the turn is over for card actions
    const moved = moves(s, WALK[2 * DISCARD_SET_AFTER]!);
    expect(apply(moved, 0, { t: 'DISCARD_SET', iid }).ok).toBe(false);
  });
});
