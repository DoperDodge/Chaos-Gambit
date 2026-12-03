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

export function stopLocalClock(): void {
  if (armed) window.clearTimeout(armed.handle);
  armed = null;
  if (useLocalClock.getState().clock) useLocalClock.setState({ clock: null });
}

/**
 * Re-arm after every state change. The same decision keeps its running clock; a new one starts
 * fresh. `onExpire` applies the plan's expiry action (a TIMEOUT loses the game).
 */
export function syncLocalClock(
  s: GameState | null,
  onExpire: (actor: Side | 'system', action: Action) => void,
): void {
  const plan = s && s.config.timer > 0 ? clockPlan(s) : null;
  if (!plan || plan.ms === null) return stopLocalClock();
  if (armed?.key === plan.key) return;
  stopLocalClock();
  const { actor, action } = plan.expire;
  const handle = window.setTimeout(() => {
    armed = null;
    useLocalClock.setState({ clock: null });
    onExpire(actor, action);
  }, plan.ms);
  armed = { key: plan.key, handle };
  useLocalClock.setState({
    clock: { side: plan.side, kind: plan.kind, msLeft: plan.ms, receivedAt: Date.now() },
  });
}
