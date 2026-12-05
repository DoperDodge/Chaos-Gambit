import { describe, expect, it } from 'vitest';
import { differentialFuzz } from './fuzz.js';

/**
 * §12 differential fuzz: 10 000 random games, split into 4 files (run in parallel by Vitest)
 * x 20 chunks of 125 games, so no single test blocks a worker long enough to starve Vitest's RPC.
 */
export function fuzzPart(part: number): void {
  describe(`differential fuzz vs chess.js, part ${part + 1}/4 (2 500 games)`, () => {
    for (let chunk = 0; chunk < 20; chunk++) {
      const seed = 5000 + part * 100 + chunk;
      const first = part * 2500 + chunk * 125 + 1;
      it(`games ${first}-${first + 124} (seed ${seed})`, async () => {
        await new Promise((r) => setImmediate(r)); // let the worker answer RPC between chunks
        const st = differentialFuzz(125, seed);
        expect(st.mismatches).toEqual([]);
        expect(st.games).toBe(125);
      });
    }
  });
}
