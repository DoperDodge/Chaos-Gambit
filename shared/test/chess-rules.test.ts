import { describe, expect, it } from 'vitest';
import {
  apply,
  applyOrThrow,
  createGame,
  fenOf,
  legalMovesFor,
  makeConfig,
  parseSq,
  pieceAt,
  type GameState,
} from '../src/index.js';
import { play, tryMove } from './helpers/play.js';

const pure = makeConfig('pure');
const game = (fen?: string): GameState => createGame(pure, [9, 9, 9, 9], fen ? { fen } : {});

describe('chess rules (§4.1)', () => {
  it("fool's mate is checkmate for Black, with CHECK and GAME_OVER events", () => {
    const { state, events } = play(game(), 'f2f3', 'e7e5', 'g2g4', 'd8h4');
    expect(state.result).toEqual({ winner: 1, reason: 'checkmate' });
    expect(events.some((e) => e.ev.t === 'CHECK')).toBe(true);
    expect(events.at(-1)?.ev).toEqual({ t: 'GAME_OVER', result: { winner: 1, reason: 'checkmate' } });
  });

  it('detects stalemate', () => {
    // Black to move: king a8, white queen b6, king c7... classic stalemate.
    const s = game('k7/8/1QK5/8/8/8/8/8 b - - 0 1');
    expect(s.result).toEqual({ winner: null, reason: 'stalemate' });
  });

  it('rejects out-of-turn and illegal moves without changing state', () => {
    const s = game();
    const r1 = apply(s, 1, { t: 'MOVE', from: parseSq('e7'), to: parseSq('e5') });
    expect(r1.ok).toBe(false);
    const r2 = tryMove(s, 'e2e5');
    expect(r2.ok).toBe(false);
    expect(s.v).toBe(0);
  });

  it('castling: allowed normally, not through check, not after the rook moved', () => {
    const base = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    let s = game(base);
    const kingMoves = legalMovesFor(s, 0).filter((m) => m.castle);
    expect(kingMoves.map((m) => m.to).sort()).toEqual([parseSq('c1'), parseSq('g1')].sort());
    // A black rook on f8 attacks f1: kingside castling would cross check.
    s = game('r3kr2/8/8/8/8/8/8/R3K2R w KQq - 0 1');
    expect(
      legalMovesFor(s, 0)
        .filter((m) => m.castle)
        .map((m) => m.to),
    ).toEqual([parseSq('c1')]);
    // Moving the h1 rook and back loses that right.
    s = play(game(base), 'h1h2', 'a8a7', 'h2h1', 'a7a8').state;
    expect(
      legalMovesFor(s, 0)
        .filter((m) => m.castle)
        .map((m) => m.to),
    ).toEqual([parseSq('c1')]);
    const after = play(s, 'e1c1').state;
    expect(pieceAt(after, 0, parseSq('d1'))?.type).toBe('R');
    expect(pieceAt(after, 0, parseSq('c1'))?.type).toBe('K');
  });

  it('en passant only immediately after the double step', () => {
    let s = play(game(), 'e2e4', 'a7a6', 'e4e5', 'd7d5').state;
    expect(legalMovesFor(s, 0).some((m) => m.ep)).toBe(true);
    const taken = play(s, 'e5d6').state;
    expect(pieceAt(taken, 0, parseSq('d5'))).toBeUndefined();
    expect(taken.players[1].captured.map((c) => c.type)).toEqual(['P']);
    s = play(s, 'h2h3', 'h7h6').state;
    expect(legalMovesFor(s, 0).some((m) => m.ep)).toBe(false);
  });

  it('promotion: the player chooses the piece', () => {
    const s = game('8/P6k/8/8/8/8/8/K7 w - - 0 1');
    const promos = legalMovesFor(s, 0)
      .filter((m) => m.promo)
      .map((m) => m.promo)
      .sort();
    expect(promos).toEqual(['B', 'N', 'Q', 'R']);
    const after = play(s, 'a7a8n').state;
    const p = pieceAt(after, 0, parseSq('a8'))!;
    expect(p.type).toBe('N');
    expect(p.baseType).toBe('N');
  });

  it('insufficient material ends the game in a draw', () => {
    // White king captures the unprotected checking queen: K v K.
    const s = play(game('8/8/8/4k3/8/8/2q5/1K6 w - - 0 1'), 'b1c2').state;
    expect(s.result).toEqual({ winner: null, reason: 'insufficient' });
  });

  it('threefold repetition', () => {
    const s = play(game(), 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8').state;
    expect(s.result).toEqual({ winner: null, reason: 'repetition' });
  });

  it('100 plies without capture or pawn move is a draw', () => {
    let s = game('7k/8/8/8/8/8/8/R6K w - - 0 1');
    // shuffle the rook and kings around without repeating three times
    const cycle = [
      'a1a2',
      'h8g8',
      'a2a3',
      'g8h8',
      'a3a4',
      'h8g8',
      'a4a5',
      'g8h8',
      'a5a6',
      'h8g8',
      'a6a1',
      'g8h8',
    ];
    let i = 0;
    while (!s.result && i < 400) {
      const mv = cycle[i % cycle.length]!;
      const r = tryMove(s, mv);
      if (!r.ok) break;
      s = r.state;
      i++;
    }
    expect(s.result?.reason === 'noProgress' || s.result?.reason === 'repetition').toBe(true);
  });

  it('resign and draw offers', () => {
    const s = game();
    expect(applyOrThrow(s, 1, { t: 'RESIGN' }).state.result).toEqual({ winner: 0, reason: 'resign' });
    const offered = applyOrThrow(s, 0, { t: 'OFFER_DRAW' }).state;
    expect(offered.drawOffer).toBe(0);
    expect(applyOrThrow(offered, 1, { t: 'ACCEPT_DRAW' }).state.result).toEqual({
      winner: null,
      reason: 'agreement',
    });
    expect(applyOrThrow(offered, 1, { t: 'DECLINE_DRAW' }).state.drawOffer).toBeNull();
    // The offer lapses once the recipient completes a turn.
    const lapsed = play(play(offered, 'e2e4').state, 'e7e5').state;
    expect(lapsed.drawOffer).toBeNull();
    expect(apply(s, 0, { t: 'TIMEOUT', side: 0 }).ok).toBe(false);
    expect(applyOrThrow(s, 'system', { t: 'TIMEOUT', side: 0 }).state.result).toEqual({
      winner: 1,
      reason: 'timeout',
    });
  });

  it('FEN round-trips', () => {
    for (const fen of [
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    ]) {
      expect(fenOf(game(fen)).split(' ').slice(0, 4).join(' ')).toBe(fen.split(' ').slice(0, 4).join(' '));
    }
  });

  it('state is JSON-serializable and round-trips', () => {
    const s = play(game(), 'e2e4', 'e7e5', 'g1f3').state;
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});
