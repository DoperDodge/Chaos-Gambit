export const GAME_NAME = 'CHAOS GAMBIT';
export const PROTOCOL_VERSION = 1;

export * from './engine/types.js';
export * from './engine/rng.js';
export * from './engine/board.js';
export * from './engine/terrain.js';
export * from './engine/movegen.js';
export * from './engine/events.js';
export * from './engine/state.js';
export * from './engine/fen.js';
export * from './engine/hash.js';
export * from './engine/registry.js';
export * from './engine/rules.js';
export * from './engine/moves.js';
export * from './engine/turn.js';
export * from './engine/actions.js';
export * from './engine/replay.js';
export * from './engine/project.js';
export * from './engine/invariants.js';
export * from './engine/view-state.js';
export * from './engine/clock.js';
// No Limits (M10): the client shows its heat and builds its Codex demo from these.
export { BURNOUT_TURNS, DASH_STREAK_MAX, NO_LIMITS_ID } from './engine/mythic.js';
export * from './cards/modes.js';
export * from './protocol/messages.js';
export * from './engine/kinds.js';
export * from './engine/ops/index.js';
export * from './cards/index.js';
// Bot difficulty data only; the search and decision code live in `@cg/shared/bot` (worker).
export * from './bot/levels.js';
