import {
  apply,
  applyOrThrow,
  parseSq,
  type Action,
  type Emitted,
  type GameState,
  type PromoType,
} from '../../src/index.js';

/** Play moves given as 'e2e4' / 'e7e8q' strings; returns the final state and all events. */
export function play(s: GameState, ...moves: string[]): { state: GameState; events: Emitted[] } {
  const events: Emitted[] = [];
  for (const mv of moves) {
    const action: Action = {
      t: 'MOVE',
      from: parseSq(mv.slice(0, 2)),
      to: parseSq(mv.slice(2, 4)),
      ...(mv[4] ? { promo: mv[4].toUpperCase() as PromoType } : {}),
    };
    const r = applyOrThrow(s, s.turn.side, action);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

export function tryMove(s: GameState, mv: string) {
  return apply(s, s.turn.side, { t: 'MOVE', from: parseSq(mv.slice(0, 2)), to: parseSq(mv.slice(2, 4)) });
}
