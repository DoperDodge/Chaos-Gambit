import { describe, expect, it } from 'vitest';
import { buildPosition, createGame, makeConfig, perft } from '../src/index.js';
import { PERFT } from './helpers/positions.js';

describe('perft to depth 4 (no cards active)', () => {
  for (const { name, fen, counts } of PERFT) {
    it(`${name}: ${counts.join(', ')}`, () => {
      const s = createGame(makeConfig('pure'), [1, 2, 3, 4], { fen });
      for (let d = 1; d <= 4; d++) {
        expect(perft(buildPosition(s, 0), s.turn.side, d), `${name} depth ${d}`).toBe(counts[d - 1]);
      }
    });
  }
});
