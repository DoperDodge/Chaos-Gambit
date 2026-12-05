/**
 * The decision clock for games that run in this browser (pass & play, vs bot). It follows the same
 * plan the server uses (`clockPlan`), so Blitz's 30 seconds per move work offline too.
 */
import { create } from 'zustand';
import { clockPlan, type Action, type ClockKind, type GameState, type Side } from '@cg/shared';

export interface LocalClock {
  side: Side;
  kind: ClockKind;
  msLeft: number;
  /** Date.now() when msLeft was measured (the Clock component counts down from it). */
  receivedAt: number;
}

export const useLocalClock = create<{ clock: LocalClock | null }>(() => ({ clock: null }));

let armed: { key: string; handle: number } | null = null;
/** The player is away from the board (back arrow, Home, Settings): the clock is held. */
let held = false;
/** Time left on the decision that was running when the clock was held. */
let saved: { key: string; ms: number } | null = null;

export function stopLocalClock(): void {
  if (armed) window.clearTimeout(armed.handle);
  armed = null;
  saved = null;
  if (useLocalClock.getState().clock) useLocalClock.setState({ clock: null });
}

/** Freeze the running decision clock (it resumes with the time it had left). */
export function holdLocalClock(): void {
  if (held) return;
  held = true;
  const c = useLocalClock.getState().clock;
  if (armed && c) saved = { key: armed.key, ms: Math.max(0, c.msLeft - (Date.now() - c.receivedAt)) };
  if (armed) window.clearTimeout(armed.handle);
  armed = null;
}

/** Back at the board: run the clock again for the current decision. */
export function releaseLocalClock(
  s: GameState | null,
  onExpire: (actor: Side | 'system', action: Action) => void,
): void {
  held = false;
  syncLocalClock(s, onExpire);
}

/** A new game never starts held. */
export function resetLocalClockHold(): void {
  held = false;
  saved = null;
}

/**
 * Re-arm after every state change. The same decision keeps its running clock; a new one starts
 * fresh. `onExpire` applies the plan's expiry action (a TIMEOUT loses the game).
 */
export function syncLocalClock(
  s: GameState | null,
  onExpire: (actor: Side | 'system', action: Action) => void,
): void {
  if (held) return;
  const plan = s && s.config.timer > 0 ? clockPlan(s) : null;
  if (!plan || plan.ms === null) return stopLocalClock();
  if (armed?.key === plan.key) return;
  const ms = saved && saved.key === plan.key ? saved.ms : plan.ms;
  stopLocalClock();
  const { actor, action } = plan.expire;
  const handle = window.setTimeout(() => {
    armed = null;
    useLocalClock.setState({ clock: null });
    onExpire(actor, action);
  }, ms);
  armed = { key: plan.key, handle };
  useLocalClock.setState({
    clock: { side: plan.side, kind: plan.kind, msLeft: ms, receivedAt: Date.now() },
  });
}
