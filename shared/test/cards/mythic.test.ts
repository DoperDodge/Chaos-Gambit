/** Mythic cards (M9, Plan.md A9): Parry Terry and Bounce Back. */
import { describe, expect, it } from 'vitest';
import { apply, eventsFor, parseSq, type GameState } from '../../src/index.js';
import { summonSquares } from '../../src/cards/defs/mythic.js';
import {
  P,
  Q,
  at,
  canMove,
  cardGame,
  give,
  giveStatus,
  moves,
  playCardOk,
  tryPlay,
} from '../helpers/cards.js';

const sqs = (...names: string[]) => names.map((n) => parseSq(n)).sort((a, b) => a - b);

/** White summons `id` on `where`, then makes `then` (a quiet move) so Black is to move. */
function summonThen(fen: string, id: string, where: string, then: string): GameState {
  const s = cardGame({ fen });
  give(s, 0, id);
  return moves(playCardOk(s, 0, id, [Q(where)]), then);
}

describe('EFF-M01 Parry Terry', () => {
  it('arrives on the centre of the third rank and moves up to 2 squares in any line', () => {
    const s = cardGame({ fen: '4k3/8/8/8/8/8/7P/4K3 w - - 0 1' });
    give(s, 0, 'EFF-M01');
    expect(summonSquares(s, 0)).toEqual(sqs('d3', 'e3'));
    expect(summonSquares(s, 1)).toEqual(sqs('d6', 'e6'));
    expect(tryPlay(s, 0, 'EFF-M01', [Q('c3')]).ok).toBe(false);
    const t = playCardOk(s, 0, 'EFF-M01', [Q('d3')]);
    expect(at(t, 'd3')).toMatchObject({ type: 'T', color: 0 });
    for (const m of ['d3d5', 'd3b5', 'd3f5', 'd3f3', 'd3b1', 'd3d1']) expect(canMove(t, m), m).toBe(true);
    for (const m of ['d3d6', 'd3a6', 'd3c5', 'd3h3']) expect(canMove(t, m), m).toBe(false);
  });

  it('with both centre squares taken he arrives on the nearest empty square of that rank', () => {
    const s = cardGame({ fen: '4k3/8/8/8/8/3PP3/8/4K3 w - - 0 1' });
    expect(summonSquares(s, 0)).toEqual(sqs('c3', 'f3'));
  });

  it('parries the first capture on a ready enemy turn: the capturer is destroyed instead', () => {
    const s = summonThen('3rk3/8/8/8/8/8/7P/4K3 w - - 0 1', 'EFF-M01', 'd3', 'h2h3');
    const r = apply(s, 1, { t: 'MOVE', from: parseSq('d8'), to: parseSq('d3') });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(at(r.state, 'd3')).toMatchObject({ type: 'T', color: 0 });
    expect(at(r.state, 'd8')).toBeUndefined();
    expect(r.state.pieces.some((p) => p.type === 'R')).toBe(false);
    const ev = eventsFor(r.state, 0, r.events);
    expect(ev).toContainEqual(expect.objectContaining({ t: 'FX', key: 'parry' }));
    expect(ev).toContainEqual(expect.objectContaining({ t: 'PIECE_DESTROYED', type: 'R', cause: 'parry' }));
    expect(r.state.turn.side).toBe(0);
  });

  it('is open again on the next enemy turn, and ready on the one after', () => {
    let s = summonThen('3rk3/8/8/8/8/8/7P/4K3 w - - 0 1', 'EFF-M01', 'd3', 'h2h3');
    s = moves(s, 'e8f8', 'h3h4');
    // Second enemy turn: no parry, the rook takes him.
    const t = moves(s, 'd8d3');
    expect(at(t, 'd3')).toMatchObject({ type: 'R', color: 1 });
    // Third enemy turn: ready again.
    const u = moves(s, 'f8g8', 'h4h5');
    const r = moves(u, 'd8d3');
    expect(at(r, 'd3')?.type).toBe('T');
  });

  it('one parry per turn: an Attack card spends it, then a capture goes through', () => {
    const s = summonThen('3rk3/8/8/8/8/8/7P/4K2R w - - 0 1', 'EFF-M01', 'd3', 'h1g1');
    give(s, 1, 'ATK-C02');
    const t = playCardOk(s, 1, 'ATK-C02', [P(s, 'd3')]);
    const terry = at(t, 'd3')!;
    expect(terry.st.some((x) => x.k === 'frozen')).toBe(false);
    const r = moves(t, 'd8d3');
    expect(at(r, 'd3')).toMatchObject({ type: 'R', color: 1 });
  });

  it('a king cannot take him while his parry is up; a Shielded attacker is only stopped', () => {
    const s = summonThen('8/8/8/8/4k3/8/7P/4K3 w - - 0 1', 'EFF-M01', 'd3', 'h2h3');
    expect(s.turn.inCheck).toBe(true);
    expect(canMove(s, 'e4d3')).toBe(false);
    const u = summonThen('3rk3/8/8/8/8/8/7P/4K3 w - - 0 1', 'EFF-M01', 'd3', 'h2h3');
    giveStatus(u, 'd8', 'shielded', 3, 1);
    const r = moves(u, 'd8d3');
    expect(at(r, 'd8')).toMatchObject({ type: 'R', color: 1 });
    expect(at(r, 'd3')?.type).toBe('T');
    expect(r.turn.side).toBe(0);
  });
});

describe('EFF-M02 Bounce Back', () => {
  const FEN = 'r3k3/8/8/2n5/8/8/7P/RNBQK3 w - - 0 1';

  it('steps 1 square forward, left or right only, and wards your two most valuable pieces', () => {
    const s = cardGame({ fen: FEN });
    give(s, 0, 'EFF-M02');
    const t = playCardOk(s, 0, 'EFF-M02', [Q('d3')]);
    expect(at(t, 'd3')).toMatchObject({ type: 'U', color: 0 });
    for (const m of ['d3d4', 'd3c3', 'd3e3']) expect(canMove(t, m), m).toBe(true);
    for (const m of ['d3d2', 'd3c4', 'd3e4', 'd3e2', 'd3d5']) expect(canMove(t, m), m).toBe(false);
    const warded = t.pieces.filter((p) => p.st.some((x) => x.k === 'warded')).map((p) => p.type);
    expect(warded.sort()).toEqual(['Q', 'R']);
  });

  it('Warded pieces and a bouncing Bounce Back ignore enemy captures and cards; his fall drops the wards', () => {
    let s = summonThen(FEN, 'EFF-M02', 'd3', 'h2h3');
    give(s, 1, 'ATK-C02');
    expect(canMove(s, 'a8a1')).toBe(false); // warded rook
    expect(canMove(s, 'c5d3')).toBe(false); // bouncing
    expect(tryPlay(s, 1, 'ATK-C02', [P(s, 'a1')]).ok).toBe(false);
    expect(tryPlay(s, 1, 'ATK-C02', [P(s, 'd3')]).ok).toBe(false);
    expect(tryPlay(s, 1, 'ATK-C02', [P(s, 'b1')]).ok).toBe(true);
    s = moves(s, 'e8f8', 'h3h4');
    // Second enemy turn: he can be hit; the ward still holds while he stands.
    expect(canMove(s, 'a8a1')).toBe(false);
    s = moves(s, 'c5d3');
    expect(at(s, 'd3')).toMatchObject({ type: 'N', color: 1 });
    expect(s.pieces.some((p) => p.st.some((x) => x.k === 'warded'))).toBe(false);
    s = moves(s, 'e1e2'); // out of the knight's check
    expect(canMove(s, 'a8a1')).toBe(true);
  });

  it('wards follow value: a new queen takes the rook’s ward; own cards still work on Warded pieces', () => {
    const s = cardGame({ fen: '4k3/6P1/8/8/8/8/8/R2QK3 w - - 0 1' });
    give(s, 0, 'EFF-M02');
    let t = playCardOk(s, 0, 'EFF-M02', [Q('e3')]);
    t = moves(t, 'g7g8q');
    const warded = t.pieces.filter((p) => p.st.some((x) => x.k === 'warded')).map((p) => p.type);
    expect(warded).toEqual(['Q', 'Q']);
    expect(at(t, 'a1')!.st.some((x) => x.k === 'warded')).toBe(false);
  });
});
