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
import { receiveOnline, useSession } from '../app/game';
import { resetDisplay } from '../fx/director';
import { resetLastPlayed } from '../fx/lastPlayed';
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
        if (code && st.lobby?.code !== code) socket.send({ t: 'lobby.join', code });
        if (new URLSearchParams(window.location.search).has('join'))
          window.history.replaceState(null, '', '/');
      }, 150);
      return;
    }
    case 'lobby.state': {
      useOnline.setState({ lobby: m.lobby, notice: null });
      const r = useRouter.getState().route;
      if (m.lobby.status === 'waiting' && r.name !== 'lobby') go({ name: 'lobby', code: m.lobby.code });
      return;
    }
    case 'lobby.left':
      useOnline.setState({ lobby: null, meta: null, clock: null, reveal: null, opponentGone: null });
      useSession.setState({ kind: null, view: null, log: [] });
      if (useRouter.getState().route.name !== 'home') go({ name: 'home' });
      return;
    case 'lobby.list':
      useOnline.setState({ publicLobbies: m.lobbies });
      return;
    case 'game.start': {
      useOnline.setState({
        meta: m.meta,
        clock: m.clock ? { ...m.clock, receivedAt: Date.now() } : null,
        reveal: null,
      });
      resetDisplay(m.view);
      resetLastPlayed();
      useSession.setState({
        kind: 'online',
        view: m.view,
        names: m.meta.names,
        log:
          useSession.getState().kind === 'online' && useSession.getState().view?.v
            ? useSession.getState().log
            : [],
        error: null,
        local: null,
        remoteSend: (action) => {
          if (!isPlayerAction(action)) return;
          const v = useSession.getState().view?.v ?? 0;
          if (!socket.send({ t: 'game.action', expectedVersion: v, action }))
            useSession.setState({ error: 'Not connected — reconnecting…' });
        },
      });
      const r = useRouter.getState().route;
      if (r.name !== 'game' || r.code !== m.meta.code) go({ name: 'game', code: m.meta.code });
      return;
    }
    case 'game.update':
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
      if (m.code === 'not_found') {
        useOnline.setState({ notice: m.message, lobby: null });
        const r = useRouter.getState().route;
        if (r.name === 'lobby' || r.name === 'game') go({ name: 'home' }, true);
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
  socket.send({ t: 'lobby.create', settings });
}
export function joinLobby(code: string): void {
  connect();
  socket.send({ t: 'lobby.join', code });
}
export function leaveLobby(): void {
  socket.send({ t: 'lobby.leave' });
  useOnline.setState({ lobby: null, meta: null, clock: null, reveal: null, opponentGone: null });
  useSession.setState({ kind: null, view: null, log: [] });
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
