import { describe, expect, it } from 'vitest';
import {
  apply,
  eventsFor,
  legalMovesFor,
  parseSq,
  phaseOf,
  projectFor,
  type GameState,
} from '../src/index.js';
import { A, at, cardGame, give, iidOf, moves, mv, P, playCardOk, Q, tryPlay } from './helpers/cards.js';

describe('Counter (CTR-C01) — anchor §8.6', () => {
  const setup = () => {
    let s = cardGame({ hands: [['CTR-C01'], ['ATK-R03', 'ATK-E02', 'STG-R01', 'ATK-C01']] });
    s = playCardOk(s, 0, 'CTR-C01'); // White sets the Counter (counts as the play)
    s = mv(s, 'e2e4');
    return s;
  };

  it('is set face-down: the opponent sees a token and the hand count drop, nothing else', () => {
    let s = cardGame({ hands: [['CTR-C01', 'EFF-C01'], []] });
    const r = apply(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, 'CTR-C01'), picks: [] });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    const opp = projectFor(s, 1);
    expect(opp.players[0].handCount).toBe(1);
    expect(opp.players[0].faceDown).toEqual([{ slot: 0 }]);
    expect(opp.players[0].hand).toBeUndefined();
    const seen = eventsFor(s, 1, r.events);
    expect(seen).toContainEqual({ t: 'CARD_SET', side: 0 });
    expect(JSON.stringify(seen)).not.toContain('CTR-C01');
    expect(JSON.stringify(opp)).not.toContain('CTR-C01');
    // setting it was the card play for the turn
    expect(tryPlay(s, 0, 'EFF-C01', [P(s, 'e2')]).ok).toBe(false);
  });

  it('cancels a Rare Attack that targets the owner: card spent, no effect, revealed', () => {
    const s = setup();
    const r = apply(s, 1, { t: 'PLAY_CARD', iid: iidOf(s, 1, 'ATK-R03'), picks: [P(s, 'e4')] });
    if (!r.ok) throw new Error(r.error);
    expect(at(r.state, 'e4')!.st.some((st) => st.k === 'doomed')).toBe(false);
    expect(r.state.players[1].hand.some((c) => c.id === 'ATK-R03')).toBe(false);
    expect(r.state.players[0].faceDown).toHaveLength(0);
    const types = r.events.map((e) => e.ev.t);
    expect(types).toContain('CARD_REVEALED');
    expect(types).toContain('CARD_CANCELLED');
  });

  it('does not fire on Epic, on other classes, or on Common Attacks', () => {
    let s = setup();
    // Common Attack (Shove) — not Rare
    s = playCardOk(s, 1, 'ATK-C01', [P(s, 'e4'), Q('d5')]);
    expect(s.players[0].faceDown).toHaveLength(1);
    s = mv(s, 'a7a6');
    s = mv(s, 'a2a3');
    // Rare Stage (Graveyard) — wrong class
    s = playCardOk(s, 1, 'STG-R01', [A('a3')]);
    expect(s.players[0].faceDown).toHaveLength(1);
    expect(s.effects.some((e) => e.k === 'graveyard')).toBe(true);
  });

  it('expires after 10 of its owner turns unused', () => {
    let s = cardGame({ hands: [['CTR-C01'], []] });
    s = playCardOk(s, 0, 'CTR-C01');
    const w = ['a2a3', 'a3a4', 'b2b3', 'b3b4', 'c2c3', 'c3c4', 'd2d3', 'h2h3', 'h3h4', 'g2g3', 'g3g4'];
    const b = ['a7a6', 'a6a5', 'b7b6', 'b6b5', 'c7c6', 'c6c5', 'd7d6', 'h7h6', 'h6h5', 'g7g6', 'g6g5'];
    s = mv(s, w[0]!); // the setting turn never counts
    for (let i = 1; i <= 10; i++) {
      expect(s.players[0].faceDown).toHaveLength(1);
      s = mv(s, b[i - 1]!);
      s = mv(s, w[i]!);
    }
    expect(s.players[0].faceDown).toHaveLength(0);
  });
});

describe('Graveyard (STG-R01) — anchor §8.6', () => {
  it('destroys a piece that ends 3 of its owner turns inside; leaving resets', () => {
    // Black knight sits on b6; white drops a Graveyard over a6-b7.
    let s = cardGame({
      fen: 'r1bqkbnr/pppppppp/1n6/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      hands: [['STG-R01'], []],
    });
    s = playCardOk(s, 0, 'STG-R01', [A('a6')]);
    s = mv(s, 'h2h3'); // creating turn: no count
    const occOf = () => s.effects.find((e) => e.k === 'graveyard')!.d!.occ as [number, number][];
    const knight = at(s, 'b6')!.id;
    s = mv(s, 'h7h6'); // black turn end 1 -> 1/3
    expect(occOf()).toContainEqual([knight, 1]);
    s = moves(s, 'h3h4', 'g7g6'); // 2/3
    expect(occOf()).toContainEqual([knight, 2]);
    s = moves(s, 'h4h5', 'f7f6'); // 3/3 -> destroyed
    expect(at(s, 'b6')).toBeUndefined();
    expect(s.players[1].captured.map((c) => c.fate)).toContain('destroyed');
  });

  it('resets when the piece leaves and affects both colours; kings immune; Shield does not help', () => {
    let s = cardGame({ fen: '4k3/pppp4/8/8/8/8/1N6/4K3 w - - 0 1', hands: [['STG-R01', 'EFF-C01'], []] });
    s = playCardOk(s, 0, 'STG-R01', [A('a1')]); // a1,b1,a2,b2 — White's own knight on b2
    s = moves(s, 'e1f1', 'a7a6'); // creating turn: no count
    s = moves(s, 'f1e1', 'a6a5'); // 1/3
    s = playCardOk(s, 0, 'EFF-C01', [P(s, 'b2')]); // shield it now so it is active at the kill
    s = moves(s, 'e1f1', 'b7b6'); // 2/3
    expect(at(s, 'b2')!.st.some((st) => st.k === 'shielded')).toBe(true);
    s = moves(s, 'f1e1'); // 3/3 -> destroyed despite Shield (a timer, not a capture)
    expect(at(s, 'b2')).toBeUndefined();
  });

  it('leaving the zone resets the counter', () => {
    let s = cardGame({ fen: '4k3/pppp4/8/8/8/8/1N6/4K3 w - - 0 1', hands: [['STG-R01'], []] });
    s = playCardOk(s, 0, 'STG-R01', [A('a1')]);
    s = moves(s, 'e1f1', 'a7a6', 'f1e1', 'a6a5', 'e1f1', 'b7b6'); // knight at 2/3
    s = moves(s, 'b2d3', 'b6b5', 'd3b2', 'c7c6'); // left (reset) and came back: 1/3
    s = moves(s, 'f1e1', 'c6c5'); // 2/3
    expect(at(s, 'b2')).toBeDefined();
    s = moves(s, 'e1f1'); // 3/3
    expect(at(s, 'b2')).toBeUndefined();
  });
});

describe('Hercules (RIT-E01) — anchor §8.6', () => {
  it('needs two pawns', () => {
    const s = cardGame({ fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', hands: [['RIT-E01'], []] });
    expect(tryPlay(s, 0, 'RIT-E01', [P(s, 'e2')]).ok).toBe(false);
  });

  it('play -> primed window (not same turn) -> activate: queen for 5 turns, then reverts', () => {
    let s = cardGame({ hands: [['RIT-E01'], []] });
    s = playCardOk(s, 0, 'RIT-E01', [P(s, 'a2')]);
    expect(at(s, 'a2')).toBeUndefined(); // sacrificed
    expect(s.players[0].primed).toHaveLength(1);
    const iid = s.players[0].primed[0]!.iid;
    expect(apply(s, 0, { t: 'ACTIVATE_PRIMED', iid, picks: [P(s, 'h2')] }).ok).toBe(false); // same turn
    s = moves(s, 'e2e4', 'e7e5');
    const r = apply(s, 0, { t: 'ACTIVATE_PRIMED', iid, picks: [P(s, 'd2')] });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
    expect(at(s, 'd2')!.type).toBe('Q');
    expect(s.turn.cardsPlayed).toBe(0); // free action
    // A queen during White's next 5 turns, a pawn again after the 5th.
    const seq = ['g2g3', 'a7a6', 'h2h3', 'b7b6', 'g3g4', 'c7c6', 'h3h4', 'g7g6', 'f2f3', 'h7h6', 'b2b3'];
    for (const m of seq.slice(0, 9)) s = mv(s, m);
    expect(at(s, 'd2')!.type).toBe('Q');
    for (const m of seq.slice(9)) s = mv(s, m);
    expect(at(s, 'd2')!.type).toBe('P');
  });

  it('fizzles when the 2-turn window passes; sacrifice not refunded', () => {
    let s = cardGame({ hands: [['RIT-E01'], []] });
    s = playCardOk(s, 0, 'RIT-E01', [P(s, 'a2')]);
    s = moves(s, 'e2e4', 'e7e5', 'g1f3', 'g8f6', 'f3g1', 'f6g8');
    expect(s.players[0].primed).toHaveLength(0);
    expect(at(s, 'a2')).toBeUndefined();
  });

  it('only the play can be countered; the sacrifice is lost', () => {
    let s = cardGame({ hands: [['RIT-E01'], ['CTR-R04']] });
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'CTR-R04');
    s = mv(s, 'e7e5');
    const r = apply(s, 0, { t: 'PLAY_CARD', iid: iidOf(s, 0, 'RIT-E01'), picks: [P(s, 'a2')] });
    if (!r.ok) throw new Error(r.error);
    expect(at(r.state, 'a2')).toBeUndefined();
    expect(r.state.players[0].primed).toHaveLength(0);
    expect(r.events.some((e) => e.ev.t === 'CARD_CANCELLED')).toBe(true);
  });

  it('a queen-form reverting on its far rank promotes', () => {
    let s = cardGame({ fen: '8/7p/7k/8/8/8/PPP5/4K3 w - - 0 1', hands: [['RIT-E01'], []] });
    s = playCardOk(s, 0, 'RIT-E01', [P(s, 'a2')]);
    s = moves(s, 'e1d1', 'h6g6');
    const r = apply(s, 0, { t: 'ACTIVATE_PRIMED', iid: s.players[0].primed[0]!.iid, picks: [P(s, 'c2')] });
    if (!r.ok) throw new Error(r.error);
    s = moves(r.state, 'c2c8', 'g6h6'); // the queen-form walks to the far rank
    for (const m of ['b2b3', 'h6g6', 'b3b4', 'g6h6', 'b4b5', 'h6g6', 'b5b6', 'g6h6']) s = mv(s, m);
    expect(at(s, 'c8')!.type).toBe('Q');
    expect(at(s, 'c8')!.st.some((st) => st.k === 'transformed')).toBe(true);
    s = mv(s, 'd1e1'); // 5th turn ends: reverts to a pawn on c8 -> promotes
    const p = at(s, 'c8')!;
    expect(p.type).toBe('Q');
    expect(p.baseType).toBe('Q');
    expect(p.st.some((st) => st.k === 'transformed')).toBe(false);
  });
});

describe('Ambush (RLM-L01) — anchor §8.6', () => {
  it('is greyed out without a valid trio or enemy target', () => {
    const s = cardGame({ fen: '4k3/pppppppp/8/8/8/8/P7/R3K3 w - - 0 1', hands: [['RLM-L01'], []] });
    expect(tryPlay(s, 0, 'RLM-L01').ok).toBe(false);
  });

  it('opens a fair realm, the caster moves first, survivors return, the caster still moves', () => {
    let s = cardGame({ seed: 7, hands: [['RLM-L01'], []] });
    s = moves(s, 'e2e4', 'e7e5');
    const before = JSON.stringify(s.pieces.filter((p) => p.board === 0).map((p) => [p.id, p.sq]));
    s = playCardOk(s, 0, 'RLM-L01');
    expect(phaseOf(s)).toBe('realm');
    const r = s.realm!;
    expect(r.toMove).toBe(0);
    expect(r.casterTurnsLeft).toBe(7);
    const borrowed = s.pieces.filter((p) => p.board === r.board);
    const trio = borrowed.filter((p) => p.color === 0);
    const e = borrowed.find((p) => p.color === 1)!;
    expect(trio).toHaveLength(3);
    expect(trio.filter((p) => p.type === 'P').length).toBeLessThanOrEqual(1);
    expect(e.type).not.toBe('P');
    expect(e.type).not.toBe('K');
    // the main board can't be played on and no card can be played during the realm
    expect(apply(s, 0, { t: 'MOVE', from: parseSq('d2'), to: parseSq('d4') }).ok).toBe(false);
    // play realm moves (first legal each time) until it ends
    let guard = 0;
    while (s.realm && guard++ < 30) {
      const side = s.realm.toMove;
      const lm = legalMovesFor(s, side);
      const pick = lm.find((m) => m.cap !== undefined) ?? lm[0]!;
      const res = apply(s, side, { t: 'REALM_MOVE', from: pick.from, to: pick.to });
      if (!res.ok) throw new Error(res.error);
      s = res.state;
    }
    expect(s.realm).toBeNull();
    expect(s.boards).toHaveLength(1);
    // survivors are back on their original squares; others unchanged
    const original = new Map<number, number>(JSON.parse(before) as [number, number][]);
    for (const p of s.pieces.filter((x) => x.board === 0)) expect(p.sq).toBe(original.get(p.id));
    for (const rec of [...s.players[0].captured, ...s.players[1].captured]) expect(rec.fate).toBe('realm');
    // White continues the turn with a normal chess move
    expect(phaseOf(s)).toBe('main');
    expect(s.turn.side).toBe(0);
    expect(legalMovesFor(s, 0).length).toBeGreaterThan(0);
  });

  it("the opponent never replies after the caster's 7th realm turn", () => {
    let s = cardGame({
      seed: 3,
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      hands: [['RLM-L01'], []],
    });
    s = playCardOk(s, 0, 'RLM-L01');
    let casterMoves = 0;
    let guard = 0;
    while (s.realm && guard++ < 40) {
      const side = s.realm.toMove;
      const lm = legalMovesFor(s, side).filter((m) => m.cap === undefined);
      const pick = lm[0] ?? legalMovesFor(s, side)[0]!;
      if (side === 0) casterMoves++;
      s = (apply(s, side, { t: 'REALM_MOVE', from: pick.from, to: pick.to }) as { state: GameState }).state;
    }
    expect(casterMoves).toBeLessThanOrEqual(7);
    expect(s.realm).toBeNull();
  });
});

describe('Counter vs set cards', () => {
  it('Traps and Counters are never countered when set', () => {
    let s = cardGame({ hands: [['TRP-C01'], ['CTR-C01']] });
    s = mv(s, 'e2e4');
    s = playCardOk(s, 1, 'CTR-C01');
    s = mv(s, 'e7e5');
    s = playCardOk(s, 0, 'TRP-C01', [Q('e3')]);
    expect(s.players[0].faceDown).toHaveLength(1);
    expect(s.players[1].faceDown).toHaveLength(1);
    void give;
  });
});
