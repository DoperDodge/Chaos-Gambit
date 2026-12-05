/** Mythic cards (M9, M10, Plan.md A9): Parry Terry, Bounce Back and No Limits. */
import { describe, expect, it } from 'vitest';
import {
  apply,
  applyOrThrow,
  eventsFor,
  legalMovesFor,
  parseSq,
  pieceAt,
  sqName,
  type GameState,
  type Move,
} from '../../src/index.js';
import { heatOf } from '../../src/engine/mythic.js';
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

describe('EFF-M03 No Limits', () => {
  /** The legal dashes of the piece on `sq` for the side to move. */
  const dashes = (s: GameState, sq: string): Move[] =>
    legalMovesFor(s, s.turn.side).filter((m) => m.from === parseSq(sq));
  const ends = (ms: Move[]) => [...new Set(ms.map((m) => sqName(m.to)))].sort();
  /** Run a dash given as squares: `dash(s, 'd4', 'd5', 'e5')`. */
  const dashTry = (s: GameState, from: string, ...path: string[]) =>
    apply(s, s.turn.side, { t: 'DASH', from: parseSq(from), path: path.map((q) => parseSq(q)) });
  const dash = (s: GameState, from: string, ...path: string[]) => {
    const r = dashTry(s, from, ...path);
    if (!r.ok) throw new Error(`${r.code}: ${r.error} (${from} ${path.join(' ')})`);
    return r;
  };
  const near = (a: string, b: string) => {
    const [x, y] = [parseSq(a), parseSq(b)];
    return Math.abs((x % 8) - (y % 8)) + Math.abs(((x / 8) | 0) - ((y / 8) | 0));
  };

  it('arrives on the centre of the third rank; a dash runs up to 7 steps forward, back, left or right', () => {
    const s = cardGame({ fen: '4k3/8/8/8/8/8/7P/4K3 w - - 0 1' });
    give(s, 0, 'EFF-M03');
    const t = playCardOk(s, 0, 'EFF-M03', [Q('d3')]);
    expect(at(t, 'd3')).toMatchObject({ type: 'L', color: 0 });
    expect(at(t, 'd3')!.st.some((x) => x.k === 'overdrive')).toBe(true);
    const ms = dashes(t, 'd3');
    expect(ms.every((m) => m.path && m.path.length <= 7 && m.cap === undefined)).toBe(true);
    // Every empty square up to 7 orthogonal steps away, and nothing further.
    const want: string[] = [];
    for (let q = 0; q < 64; q++) {
      const n = sqName(q);
      if (!pieceAt(t, 0, q) && near('d3', n) <= 7 && n !== 'd3') want.push(n);
    }
    expect(ends(ms)).toEqual(want.sort());
    expect(ends(ms)).toContain('h6');
    expect(ends(ms)).not.toContain('h7');
    // A plain move is never how it gets there.
    expect(apply(t, 0, { t: 'MOVE', from: parseSq('d3'), to: parseSq('d4') }).ok).toBe(false);
    const r = dash(t, 'd3', 'e3', 'e4', 'f4');
    expect(at(r.state, 'f4')?.type).toBe('L');
    expect(r.state.turn.side).toBe(1);
  });

  it('never steps diagonally onto an empty square, through a piece or back over its trail', () => {
    const s = cardGame({ fen: 'k7/8/8/3p4/2P1P3/3L4/3P4/K7 w - - 0 1' });
    const ms = dashes(s, 'd3');
    expect(dashTry(s, 'd3', 'e4').ok).toBe(false); // own pawn
    expect(dashTry(s, 'd3', 'd4', 'd5').ok).toBe(false); // a pawn straight ahead is not a stop
    // It runs around pieces: d4 is a dead end, d6 is seven steps the long way round.
    expect(ends(ms)).toContain('d4');
    expect(ends(ms)).toContain('f5');
    expect(ends(ms)).toContain('d6');
    expect(ms.find((m) => m.to === parseSq('d6'))!.path).toHaveLength(7);
    // A path that is no way there (a diagonal step onto an empty square, back over its own trail)
    // still names a legal stop: the dash runs there by a valid path.
    const moved = (r: ReturnType<typeof dash>) =>
      r.events.map((e) => e.ev).find((e) => e.t === 'PIECE_MOVED');
    expect(moved(dash(s, 'd3', 'c2'))).toMatchObject({
      to: parseSq('c2'),
      path: [parseSq('c3'), parseSq('c2')],
    });
    expect(moved(dash(s, 'd3', 'e3', 'd3', 'c3'))).toMatchObject({
      to: parseSq('c3'),
      path: [parseSq('c3')],
    });
    // Every step of every quiet dash is one square straight, onto an empty square, never repeated.
    for (const m of ms.filter((x) => x.cap === undefined && x.cap1 === undefined)) {
      const steps = [m.from, ...m.path!];
      expect(new Set(steps).size).toBe(steps.length);
      for (let i = 1; i < steps.length; i++) {
        expect(near(sqName(steps[i - 1]!), sqName(steps[i]!))).toBe(1);
        expect(pieceAt(s, 0, steps[i]!)).toBeUndefined();
      }
    }
  });

  it('captures only diagonally, and only with its first step or its seventh', () => {
    // Knights on e5 (a diagonal neighbour), d5 (straight ahead), f5 (two steps off) and d6.
    const s = cardGame({ fen: 'k7/8/3n4/3nnn2/3L4/8/8/K7 w - - 0 1' });
    const ms = dashes(s, 'd4');
    const caps = (sq: string) => ms.filter((m) => m.cap === at(s, sq)!.id || m.cap1 === at(s, sq)!.id);
    // Every strike is a diagonal step, on the first step or the seventh; every diagonal step strikes.
    for (const m of ms) {
      const steps = [m.from, ...m.path!];
      for (let i = 1; i < steps.length; i++) {
        const [a, b] = [steps[i - 1]!, steps[i]!];
        const diag = Math.abs((a % 8) - (b % 8)) === 1 && Math.abs((a >> 3) - (b >> 3)) === 1;
        const strike = (i === 1 && m.cap1 !== undefined) || (i === steps.length - 1 && m.cap !== undefined);
        expect(diag, JSON.stringify(m)).toBe(strike);
        if (strike) expect([1, 7]).toContain(i);
      }
    }
    // e5: struck on the first step (ending there, or running on).
    expect(caps('e5').some((m) => m.path!.length === 1 && m.to === parseSq('e5'))).toBe(true);
    expect(caps('e5').some((m) => m.cap1 !== undefined && m.path!.length > 1)).toBe(true);
    // d5 is straight ahead: never on the first step (the second strike of a double can take it).
    expect(caps('d5').filter((m) => m.path!.length === 1)).toEqual([]);
    expect(caps('d5').every((m) => m.cap1 === at(s, 'e5')!.id)).toBe(true);
    // f5 is two steps off (and on the other colour after six straight steps): never.
    expect(caps('f5').filter((m) => m.cap1 === undefined)).toEqual([]);
    expect(dashTry(s, 'd4', 'c4', 'c5', 'd6').ok).toBe(true); // a legal outcome: run the long way
    const seventh = caps('d6');
    expect(seventh.length).toBeGreaterThan(0);
    expect(seventh.every((m) => m.cap !== undefined && m.path!.length === 7)).toBe(true);
    const r = dash(s, 'd4', 'c4', 'b4', 'b5', 'b6', 'b7', 'c7', 'd6');
    expect(at(r.state, 'd6')?.type).toBe('L');
    expect(r.state.pieces.filter((p) => p.type === 'N')).toHaveLength(3);
    const moved = r.events.map((e) => e.ev).find((e) => e.t === 'PIECE_MOVED');
    expect(moved).toMatchObject({ path: ['c4', 'b4', 'b5', 'b6', 'b7', 'c7', 'd6'].map((q) => parseSq(q)) });
    // A short path to the same outcome runs a full seven-step path instead.
    const short = dash(s, 'd4', 'c4', 'c5', 'd6');
    const m2 = short.events.map((e) => e.ev).find((e) => e.t === 'PIECE_MOVED');
    expect(m2 && m2.t === 'PIECE_MOVED' ? m2.path?.length : 0).toBe(7);
  });

  it('strikes on the first step, runs five, strikes again on the seventh', () => {
    const s = cardGame({ fen: 'k7/8/8/4n2r/3L4/8/8/K7 w - - 0 1' });
    const r = dash(s, 'd4', 'e5', 'e6', 'e7', 'f7', 'g7', 'g6', 'h5');
    expect(at(r.state, 'h5')?.type).toBe('L');
    expect(r.state.pieces.filter((p) => p.color === 1).map((p) => p.type)).toEqual(['K']);
    expect(r.state.players[1].captured.map((c) => c.type).sort()).toEqual(['N', 'R']);
    // Both strikes are in the opponent's replay, with the whole path.
    const ev = eventsFor(r.state, 1, r.events);
    expect(ev.filter((e) => e.t === 'PIECE_CAPTURED')).toHaveLength(2);
    expect(ev.find((e) => e.t === 'PIECE_MOVED')).toMatchObject({ capture: true, path: expect.any(Array) });
    // Strike, then stop anywhere within the remaining steps.
    const t = dash(s, 'd4', 'e5', 'f5');
    expect(at(t.state, 'f5')?.type).toBe('L');
    expect(dashTry(s, 'd4', 'e5', 'f5', 'g5', 'h5').ok).toBe(false); // h5 is a rook: no strike on step 4
  });

  it('checks only from a diagonal neighbour; kings are never struck', () => {
    const s = cardGame({ fen: '8/8/8/4k3/3L4/8/8/K7 b - - 0 1' });
    expect(s.turn.inCheck).toBe(true);
    expect(canMove(s, 'e5d5')).toBe(true); // straight beside it: safe
    const quiet = cardGame({ fen: '8/8/3k4/8/3L4/8/8/K7 b - - 0 1' });
    expect(quiet.turn.inCheck).toBe(false);
    expect(canMove(quiet, 'd6c5')).toBe(false); // a diagonal neighbour of it
    expect(canMove(quiet, 'd6e5')).toBe(false);
    expect(canMove(quiet, 'd6d5')).toBe(true);
    // Seven steps away from a king never counts as a capture of it.
    const far = cardGame({ fen: '7k/8/8/8/8/8/1L6/K7 w - - 0 1' });
    expect(dashes(far, 'b2').some((m) => m.cap !== undefined)).toBe(false);
  });

  it('a Slowed No Limits steps once; a parrying Terry is struck only by a one-step dash', () => {
    const s = cardGame({ fen: 'k7/8/8/4n3/3L4/8/8/K7 w - - 0 1' });
    giveStatus(s, 'd4', 'slowed', 2, 1);
    expect(ends(dashes(s, 'd4'))).toEqual(['c4', 'd3', 'd5', 'e4', 'e5']);
    expect(dashes(s, 'd4').every((m) => m.path!.length === 1)).toBe(true);
    // Black summons Terry, White's No Limits sits diagonally next to him on his ready turn.
    const t = cardGame({ fen: 'k7/8/8/8/8/2L5/8/K7 b - - 0 1' });
    give(t, 1, 'EFF-M01');
    const u = moves(playCardOk(t, 1, 'EFF-M01', [Q('d6')]), 'a8b8');
    const v = dash(u, 'c3', 'c4', 'c5').state;
    expect(at(v, 'c5')?.type).toBe('L');
    const w = moves(v, 'b8a8');
    // Terry's parry is down this turn, so the strike works; now the ready-turn check:
    expect(dashes(w, 'c5').some((m) => m.cap === at(w, 'd6')!.id && m.path!.length === 1)).toBe(true);
  });

  it('burns out on a dash at 3 heat: the opponent controls it for their next 2 turns', () => {
    let s = cardGame({ fen: '7k/8/8/8/3L4/8/8/K7 w - - 0 1' });
    const L = () => s.pieces.find((p) => p.type === 'L')!;
    s = dash(s, 'd4', 'd5').state;
    expect(heatOf(L()).heat).toBe(1);
    s = moves(s, 'h8g8');
    s = dash(s, 'd5', 'd4').state;
    expect(heatOf(L()).heat).toBe(2);
    s = moves(s, 'g8h8');
    s = dash(s, 'd4', 'd5').state;
    expect(heatOf(L()).heat).toBe(3);
    expect(L().ctrl).toBe(0);
    s = moves(s, 'h8g8');
    const r = dash(s, 'd5', 'd4');
    s = r.state;
    expect(L()).toMatchObject({ ctrl: 1, color: 0 });
    expect(heatOf(L()).heat).toBe(0);
    expect(r.events.map((e) => e.ev)).toContainEqual(expect.objectContaining({ t: 'FX', key: 'burnout' }));
    expect(r.events.map((e) => e.ev)).toContainEqual(
      expect.objectContaining({ t: 'PIECE_CONTROL', ctrl: 1 }),
    );
    // Black runs it on both of its next turns (no heat for them); in between it isn't White's.
    s = dash(s, 'd4', 'c4', 'b4').state;
    expect(L()).toMatchObject({ ctrl: 1, sq: parseSq('b4') });
    expect(heatOf(L()).heat).toBe(0);
    expect(dashes(s, 'b4')).toHaveLength(0);
    s = moves(s, 'a1b1');
    expect(dashes(s, 'b4').length).toBeGreaterThan(0);
    s = dash(s, 'b4', 'b5').state;
    // Black's two turns are over: it comes home, cool.
    expect(L()).toMatchObject({ ctrl: 0, sq: parseSq('b5') });
    expect(heatOf(L()).heat).toBe(0);
    s = dash(s, 'b5', 'b6').state;
    expect(heatOf(L()).heat).toBe(1);
  });

  it('a turn without a dash cools it by 1: 3, 2, 1, 0', () => {
    let s = cardGame({ fen: '7k/8/8/8/3L4/8/8/K7 w - - 0 1' });
    const L = () => s.pieces.find((p) => p.type === 'L')!;
    s = dash(s, 'd4', 'd5').state;
    s = moves(s, 'h8g8');
    s = dash(s, 'd5', 'd4').state;
    s = moves(s, 'g8h8');
    s = dash(s, 'd4', 'd5').state;
    expect(heatOf(L()).heat).toBe(3);
    // White walks its king instead (no position repeats); each such turn takes 1 heat off.
    const cooled: number[] = [];
    for (const [k, b] of [
      ['h8g8', 'a1b1'],
      ['g8h8', 'b1c1'],
      ['h8g8', 'c1d1'],
      ['g8h8', 'd1e1'],
    ] as const) {
      s = moves(s, k, b);
      cooled.push(heatOf(L()).heat);
    }
    expect(cooled).toEqual([2, 1, 0, 0]);
    expect(L().ctrl).toBe(0);
    s = moves(s, 'h8g8');
    s = dash(s, 'd5', 'd4').state;
    expect(heatOf(L()).heat).toBe(1);
    // replay check: the state is JSON-safe
    expect(applyOrThrow(s, 1, { t: 'MOVE', from: parseSq('g8'), to: parseSq('h8') }).state.v).toBeGreaterThan(
      0,
    );
  });

  it('one turn of rest buys one more dash: 3, rest to 2, dash to 3, the next dash burns it out', () => {
    let s = cardGame({ fen: '7k/8/8/8/3L4/8/8/K7 w - - 0 1' });
    const L = () => s.pieces.find((p) => p.type === 'L')!;
    s = dash(s, 'd4', 'd5').state;
    s = moves(s, 'h8g8');
    s = dash(s, 'd5', 'd4').state;
    s = moves(s, 'g8h8');
    s = dash(s, 'd4', 'd5').state;
    s = moves(s, 'h8g8', 'a1b1');
    expect(heatOf(L()).heat).toBe(2);
    s = moves(s, 'g8h8');
    s = dash(s, 'd5', 'd4').state;
    expect(heatOf(L()).heat).toBe(3);
    expect(L().ctrl).toBe(0);
    s = moves(s, 'h8g8');
    s = dash(s, 'd4', 'd5').state;
    expect(L()).toMatchObject({ ctrl: 1, color: 0 });
    expect(heatOf(L()).heat).toBe(0);
  });
});
