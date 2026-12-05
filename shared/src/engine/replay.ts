import { applyOrThrow, createGame, type Action, type Actor, type CreateOptions } from './actions.js';
import { stateHash } from './hash.js';
import type { GameConfig, GameState } from './types.js';

export interface LoggedAction {
  actor: Actor;
  action: Action;
}

/** A game is (config, seed, action log): replaying must reproduce it bit-for-bit (§7.1). */
export function replay(
  config: GameConfig,
  seed: readonly number[],
  log: readonly LoggedAction[],
  opts: CreateOptions = {},
): GameState {
  let s = createGame(config, seed, opts);
  for (const { actor, action } of log) s = applyOrThrow(s, actor, action).state;
  return s;
}

export function replayHash(
  config: GameConfig,
  seed: readonly number[],
  log: readonly LoggedAction[],
  opts: CreateOptions = {},
): string {
  return stateHash(replay(config, seed, log, opts));
}
