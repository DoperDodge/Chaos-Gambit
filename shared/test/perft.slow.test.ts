import { describe, expect, it } from 'vitest';
import { buildPosition, createGame, makeConfig, perft } from '../src/index.js';

describe('perft depth 5 (slow)', () => {
  for (const [name, fen, n] of [
    ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4865609],
    ['pos3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 674624],
  ] as const) {
    it(`${name} depth 5 = ${n}`, () => {
      const s = createGame(makeConfig('pure'), [1, 2, 3, 4], { fen });
      expect(perft(buildPosition(s, 0), s.turn.side, 5)).toBe(n);
    });
  }
});
