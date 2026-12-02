/**
 * The active game session. A session is either local (hotseat / sandbox: the engine runs in the
 * browser) or online (the server runs it and sends redacted views). Screens only talk to this
 * store: `view` + `send(action)`.
 */
import { create } from 'zustand';
import {
  actorOf,
  apply,
  createGame,
  eventsFor,
  projectFor,
  type Action,
  type GameConfig,
  type GameEvent,
  type GameState,
  type PlayerView,
  type Side,
} from '@cg/shared';
import { pushUpdate, resetDisplay } from '../fx/director';
import { resetLastPlayed } from '../fx/lastPlayed';
import { formatEvents, type LogEntry } from './log';

export type SessionKind = 'local' | 'online' | 'sandbox';

export interface SessionStore {
  kind: SessionKind | null;
  /** Sandbox: previous states for undo, and the last batch of events for replay. */
  history: GameState[];
  lastEvents: GameEvent[];
  view: PlayerView | null;
  names: [string, string];
  log: LogEntry[];
  error: string | null;
  /** Local/sandbox only: the full engine state. */
  local: GameState | null;
  /** Online: sender installed by the network layer. */
  remoteSend: ((a: Action) => void) | null;
  send(a: Action): void;
  clearError(): void;
}

export const useSession = create<SessionStore>((set, get) => ({
  kind: null,
  history: [],
  lastEvents: [],
  view: null,
  names: ['White', 'Black'],
  log: [],
  error: null,
  local: null,
  remoteSend: null,
  send(a) {
    const st = get();
    if (st.kind === 'online') {
      st.remoteSend?.(a);
      return;
    }
    const s = st.local;
    if (!s) return;
    const actor = actorOf(s) ?? s.turn.side;
    const r = apply(s, actor, a);
    if (!r.ok) {
      set({ error: r.error });
      return;
    }
    const events = eventsFor(r.state, actor, r.events);
    const viewer = actorOf(r.state) ?? actor;
    const view = projectFor(r.state, viewer);
    set({
      local: r.state,
      view,
      log: [...get().log, ...formatEvents(events, get().names, view, st.view)],
      error: null,
      ...(st.kind === 'sandbox' ? { history: [...get().history.slice(-60), s], lastEvents: events } : {}),
    });
    pushUpdate(view, events);
  },
  clearError() {
    set({ error: null });
  },
}));

export function randomSeed(): number[] {
  const a = new Uint32Array(4);
  crypto.getRandomValues(a);
  return [...a];
}

/** Start a hotseat game in this browser. */
export function startLocalGame(
  config: GameConfig,
  names: [string, string] = ['White', 'Black'],
  seed = randomSeed(),
): void {
  const state = createGame(config, seed);
  const viewer = (actorOf(state) ?? 0) as Side;
  const view = projectFor(state, viewer);
  resetDisplay(view);
  resetLastPlayed();
  useSession.setState({ kind: 'local', local: state, view, names, log: [], error: null, remoteSend: null });
}

/** Sandbox: replace the engine state directly (inject cards, undo...). */
export function setSandboxState(state: GameState, opts: { keepHistory?: boolean } = {}): void {
  const viewer = (actorOf(state) ?? state.turn.side) as Side;
  const view = projectFor(state, viewer);
  resetDisplay(view);
  useSession.setState((st) => ({
    kind: 'sandbox',
    local: state,
    view,
    error: null,
    remoteSend: null,
    ...(opts.keepHistory ? {} : { history: [...st.history.slice(-60), ...(st.local ? [st.local] : [])] }),
  }));
}

export function startSandbox(config: GameConfig, seed = randomSeed()): void {
  const state = createGame(config, seed);
  resetLastPlayed();
  useSession.setState({ kind: 'sandbox', history: [], lastEvents: [], log: [], names: ['White', 'Black'] });
  setSandboxState(state, { keepHistory: true });
}

export function endSession(): void {
  resetDisplay(null);
  resetLastPlayed();
  useSession.setState({ kind: null, local: null, view: null, log: [], error: null, remoteSend: null });
}

/** Online: apply a server update. */
export function receiveOnline(view: PlayerView, events: GameEvent[], names?: [string, string]): void {
  const st = useSession.getState();
  const nm = names ?? st.names;
  useSession.setState({
    kind: 'online',
    view,
    names: nm,
    log: [...st.log, ...formatEvents(events, nm, view, st.view)],
    error: null,
  });
  pushUpdate(view, events);
}
