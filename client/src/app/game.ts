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
import { stopLocalClock, syncLocalClock } from './localClock';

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
    applyLocal(actorOf(s) ?? s.turn.side, a);
  },
  clearError() {
    set({ error: null });
  },
}));

/**
 * Apply an action to a game that runs in this browser and publish the result. The clock's TIMEOUT
 * comes in here as a 'system' action.
 */
export function applyLocal(actor: Side | 'system', a: Action): boolean {
  const st = useSession.getState();
  const s = st.local;
  if (!s || st.kind === 'online' || st.kind === null) return false;
  const r = apply(s, actor, a);
  if (!r.ok) {
    useSession.setState({ error: r.error });
    return false;
  }
  const by: Side = actor === 'system' ? s.turn.side : actor;
  const events = eventsFor(r.state, by, r.events);
  const view = projectFor(r.state, actorOf(r.state) ?? by);
  useSession.setState({
    local: r.state,
    view,
    log: [...st.log, ...formatEvents(events, st.names, view, st.view)],
    error: null,
    ...(st.kind === 'sandbox' ? { history: [...st.history.slice(-60), s], lastEvents: events } : {}),
  });
  pushUpdate(view, events);
  if (st.kind === 'local') syncLocalClock(r.state, applyLocal);
  return true;
}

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
  syncLocalClock(state, applyLocal);
}

/** Sandbox: replace the engine state directly (inject cards, undo...). */
export function setSandboxState(state: GameState, opts: { keepHistory?: boolean } = {}): void {
  stopLocalClock();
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
  stopLocalClock();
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
