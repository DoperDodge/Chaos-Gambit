/**
 * Online state: connection status, lobby, game meta/clock/presence. Routes server messages to
 * the game session (views + events) and the router.
 */
import { create } from 'zustand';
import {
  isPlayerAction,
  type ClockView,
  type GameMeta,
  type GameResult,
  type LobbySettings,
  type LobbyView,
  type PlayerView,
  type PublicLobby,
  type ServerMsg,
  type Side,
} from '@cg/shared';
import { go, useRouter } from '../app/router';
import { useSettings } from '../app/settings';
import { loadString, saveString } from '../app/storage';
import { dropOnlineSession, onlineSession, receiveOnline, startOnlineSession, useSession } from '../app/game';
import { Socket, type NetStatus, type OutMsg } from './socket';

const TOKEN_KEY = 'cg.token';

export interface OnlineStore {
  status: NetStatus;
  playerId: string | null;
  lobby: LobbyView | null;
  publicLobbies: PublicLobby[];
  meta: GameMeta | null;
  clock: (ClockView & { receivedAt: number }) | null;
  opponentGone: { until: number } | null;
  reveal: { result: GameResult; view: PlayerView } | null;
  notice: string | null;
  error: string | null;
  emote: { side: Side; emote: number; at: number } | null;
  latencyMs: number | null;
}

export const useOnline = create<OnlineStore>(() => ({
  status: 'idle',
  playerId: null,
  lobby: null,
  publicLobbies: [],
  meta: null,
  clock: null,
  opponentGone: null,
  reveal: null,
  notice: null,
  error: null,
  emote: null,
  latencyMs: null,
}));

function displayName(): string {
  const n = useSettings.getState().name.trim();
  return n.length ? n.slice(0, 20) : 'Player';
}

const socket = new Socket({
  onStatus: (status) => useOnline.setState({ status }),
  hello: () => {
    const token = loadString(TOKEN_KEY);
    return { name: displayName(), ...(token && /^[0-9a-f]{32}$/.test(token) ? { token } : {}) };
  },
  onMessage: (m) => handle(m),
});

export function connect(): void {
  socket.start();
}

/**
 * Set when this device asked to create or join a lobby (a button, a share link, a lobby/game URL):
 * the answer opens that lobby, or an error sends us home. Other lobby updates never move the
 * player (they may have stepped away to Home on purpose).
 */
let joining = false;

/** "Reconnect to match": a fresh connection right away; the server hands our seat back. */
export function reconnectToMatch(): void {
  socket.reconnect();
}

export function send(m: OutMsg): boolean {
  return socket.send(m);
}

/** A code from the route or a `?join=CODE` share link we still need to (re)join. */
function wantedCode(): string | null {
  const r = useRouter.getState().route;
  if (r.name === 'lobby' || r.name === 'game') return r.code;
  const q = new URLSearchParams(window.location.search).get('join');
  return q ? q.toUpperCase() : null;
}

function handle(m: ServerMsg): void {
  switch (m.t) {
    case 'welcome': {
      saveString(TOKEN_KEY, m.token);
      useOnline.setState({ playerId: m.playerId, error: null });
      // The server resyncs our lobby/game itself; if it doesn't know us any more (restart) or we
      // arrived through a share link, ask to join explicitly.
      const code = wantedCode();
      window.setTimeout(() => {
        const st = useOnline.getState();
        if (code && st.lobby?.code !== code) {
          joining = true;
          socket.send({ t: 'lobby.join', code });
        }
        if (new URLSearchParams(window.location.search).has('join'))
          window.history.replaceState(window.history.state, '', '/');
      }, 150);
      return;
    }
    case 'lobby.state': {
      useOnline.setState({ lobby: m.lobby, notice: null });
      const r = useRouter.getState().route;
      // Open the lobby when we asked for it, or when the game on screen is gone (the opponent
      // left after it ended and the lobby reopened). Someone who went Home stays there.
      const asked = joining;
      joining = false;
      const gameGone = r.name === 'game' && r.code === m.lobby.code;
      if (m.lobby.status === 'waiting' && r.name !== 'lobby' && (asked || gameGone))
        go({ name: 'lobby', code: m.lobby.code });
      return;
    }
    case 'lobby.left': {
      useOnline.setState({ lobby: null, meta: null, clock: null, reveal: null, opponentGone: null });
      dropOnlineSession();
      const r = useRouter.getState().route;
      if (r.name === 'lobby' || r.name === 'game') go({ name: 'home' });
      return;
    }
    case 'lobby.list':
      useOnline.setState({ publicLobbies: m.lobbies });
      return;
    case 'game.start': {
      // A resync of the match we already have (after a reconnect) doesn't pull a player who
      // stepped away (Home, the lobby screen) back to the board; a new game does.
      const cur = onlineSession();
      const resync = !!cur?.view && !cur.view.result && useOnline.getState().meta?.code === m.meta.code;
      joining = false;
      useOnline.setState({
        meta: m.meta,
        clock: m.clock ? { ...m.clock, receivedAt: Date.now() } : null,
        reveal: null,
      });
      startOnlineSession(
        {
          view: m.view,
          names: m.meta.names,
          log: cur?.view?.v ? cur.log : [],
          remoteSend: (action) => {
            if (!isPlayerAction(action)) return;
            const v = useSession.getState().view?.v ?? 0;
            if (!socket.send({ t: 'game.action', expectedVersion: v, action }))
              useSession.setState({ error: 'Not connected — reconnecting…' });
          },
        },
        { resync },
      );
      const r = useRouter.getState().route;
      if (resync && r.name !== 'game') return;
      if (r.name !== 'game' || r.code !== m.meta.code) go({ name: 'game', code: m.meta.code });
      return;
    }
    case 'game.update':
      // a match we already left (its last updates can cross our lobby.leave)
      if (useOnline.getState().meta?.code !== m.meta.code) return;
      useOnline.setState({ meta: m.meta, clock: m.clock ? { ...m.clock, receivedAt: Date.now() } : null });
      receiveOnline(m.view, m.events, m.meta.names);
      return;
    case 'game.presence':
      useOnline.setState({
        opponentGone:
          m.presence.opponentGoneMs === null ? null : { until: Date.now() + m.presence.opponentGoneMs },
      });
      return;
    case 'game.over':
      if (!useOnline.getState().meta) return;
      useOnline.setState({ reveal: { result: m.result, view: m.reveal }, clock: null, opponentGone: null });
      return;
    case 'game.emote':
      useOnline.setState({ emote: { side: m.side, emote: m.emote, at: Date.now() } });
      return;
    case 'game.error':
      if (m.code === 'stale') return; // the server already resynced us
      useSession.setState({ error: m.message });
      return;
    case 'error': {
      const asked = joining;
      joining = false;
      if (m.code === 'not_found' || (asked && (m.code === 'in_progress' || m.code === 'full'))) {
        useOnline.setState({ notice: m.message, ...(m.code === 'not_found' ? { lobby: null } : {}) });
        const r = useRouter.getState().route;
        const mine = useOnline.getState().lobby?.code;
        if ((r.name === 'lobby' || r.name === 'game') && r.code !== mine) go({ name: 'home' }, true);
        return;
      }
      useOnline.setState({ error: m.message });
      return;
    }
    case 'pong':
      if (m.ts) useOnline.setState({ latencyMs: Date.now() - m.ts });
      return;
  }
}

// ----- actions used by screens -----

export function createLobby(settings: Partial<LobbySettings> = {}): void {
  connect();
  joining = true;
  socket.send({ t: 'lobby.create', settings });
}
export function joinLobby(code: string): void {
  connect();
  joining = true;
  socket.send({ t: 'lobby.join', code });
}
/** Leave the lobby. A match still running is resigned (the server does it). */
export function leaveLobby(): void {
  socket.send({ t: 'lobby.leave' });
  useOnline.setState({ lobby: null, meta: null, clock: null, reveal: null, opponentGone: null });
  dropOnlineSession();
}
export function setLobbySettings(patch: Partial<LobbySettings>): void {
  socket.send({ t: 'lobby.settings', patch });
}
export function setReady(ready: boolean): void {
  socket.send({ t: 'lobby.ready', ready });
}
export function startLobbyGame(): void {
  socket.send({ t: 'lobby.start' });
}
export function requestRematch(): void {
  socket.send({ t: 'game.rematch' });
}
export function sendEmote(emote: number): void {
  socket.send({ t: 'game.emote', emote });
}
export function refreshPublicLobbies(): void {
  socket.send({ t: 'lobby.list' });
}
export function renameOnline(): void {
  if (socket.isOpen) socket.send({ t: 'rename', name: displayName() });
}
