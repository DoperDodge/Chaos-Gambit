import { describe, expect, it } from 'vitest';
import {
  applyOrThrow,
  createGame,
  legalMovesFor,
  makeConfig,
  replay,
  rngFromSeed,
  rngInt,
  seedFromInt,
  stateHash,
  type GameState,
  type LoggedAction,
} from '../src/index.js';

function randomGame(seed: number): { final: GameState; log: LoggedAction[] } {
  const cfg = makeConfig('pure');
  const rng = rngFromSeed(seedFromInt(seed));
  let s = createGame(cfg, seedFromInt(seed));
  const log: LoggedAction[] = [];
  for (let i = 0; i < 400 && !s.result; i++) {
    const ms = legalMovesFor(s, s.turn.side);
    const m = ms[rngInt(rng, ms.length)]!;
    const action = { t: 'MOVE' as const, from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) };
    log.push({ actor: s.turn.side, action });
    s = applyOrThrow(s, s.turn.side, action).state;
  }
  return { final: s, log };
}

describe('replay determinism (§7.1)', () => {
  it('(config, seed, action log) replays to an identical state hash', () => {
    for (const seed of [1, 2, 3, 42, 1234]) {
      const { final, log } = randomGame(seed);
      const again = replay(makeConfig('pure'), seedFromInt(seed), log);
      expect(stateHash(again)).toBe(stateHash(final));
    }
  });

  it('the same seed produces the same game twice', () => {
    expect(stateHash(randomGame(77).final)).toBe(stateHash(randomGame(77).final));
    expect(stateHash(randomGame(77).final)).not.toBe(stateHash(randomGame(78).final));
  });
});
