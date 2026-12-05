import { describe, expect, it } from 'vitest';
import { differentialFuzz } from './helpers/fuzz.js';

describe('differential fuzz vs chess.js (fast sample)', () => {
  it('200 random games: every position has the same legal moves and endings agree', () => {
    const st = differentialFuzz(200, 1);
    expect(st.mismatches).toEqual([]);
    expect(st.games).toBe(200);
    expect(st.plies).toBeGreaterThan(20_000);
  });
});
