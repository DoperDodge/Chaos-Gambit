import { describe, expect, it } from 'vitest';
import type { ServerMsg } from '@cg/shared';
import { Hub } from '../src/lobby.js';
import type { Conn } from '../src/session.js';
import { LIMITS } from '../src/limits.js';

/** Fake clock + timers so the 120 s forfeit, clocks and GC can be tested instantly. */
function fakeTime() {
  let now = 1_000_000;
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  return {
    now: () => now,
    setTimer(ms: number, fn: () => void) {
      const t = { at: now + ms, fn, dead: false };
      timers.push(t);
      return { cancel: () => (t.dead = true) };
    },
    advance(ms: number) {
      now += ms;
      for (const t of timers.filter((x) => !x.dead && x.at <= now).sort((a, b) => a.at - b.at)) {
        t.dead = true;
        t.fn();
      }
    },
  };
}

function fakeConn() {
  const msgs: ServerMsg[] = [];
  const conn: Conn & { msgs: ServerMsg[]; closed: boolean } = {
    msgs,
    closed: false,
    send: (m) => msgs.push(m),
    close() {
      this.closed = true;
    },
  };
  return conn;
}

function setup(settings: Record<string, unknown> = { color: 'white', mode: 'pure' }) {
  const ft = fakeTime();
  const hub = new Hub({ now: ft.now, setTimer: ft.setTimer, log: () => {} });
  const ca = fakeConn();
  const cb = fakeConn();
  const a = hub.hello(ca, 'A');
  const b = hub.hello(cb, 'B');
  hub.handle(a, { v: 1, t: 'lobby.create', settings });
  const code = a.lobby!;
  hub.handle(b, { v: 1, t: 'lobby.join', code });
  hub.handle(a, { v: 1, t: 'lobby.ready', ready: true });
  hub.handle(b, { v: 1, t: 'lobby.ready', ready: true });
  hub.handle(a, { v: 1, t: 'lobby.start' });
  const room = hub.lobbies.get(code)!.room!;
  return { ft, hub, a, b, ca, cb, code, room };
}

describe('hub with fake time', () => {
  it('forfeits after 120 s disconnected, not before', () => {
    const { ft, hub, a, ca, room } = setup();
    hub.disconnected(a, ca);
    ft.advance(LIMITS.disconnectForfeitMs - 1000);
    expect(room.state.result).toBeNull();
    ft.advance(1000);
    expect(room.state.result).toEqual({ winner: 1, reason: 'forfeit' });
  });

  it('reconnecting in time cancels the forfeit', () => {
    const { ft, hub, a, ca, room } = setup();
    hub.disconnected(a, ca);
    ft.advance(60_000);
    hub.hello(fakeConn(), 'A', a.token);
    ft.advance(200_000);
    expect(room.state.result).toBeNull();
  });

  it('per-move timer: timeout loses; the clock keeps running across the same turn', () => {
    const { ft, room } = setup({ color: 'white', mode: 'pure', timer: 30 });
    ft.advance(29_000);
    expect(room.state.result).toBeNull();
    ft.advance(1_000);
    expect(room.state.result).toEqual({ winner: 1, reason: 'timeout' });
  });

  it('a move resets the clock for the opponent', () => {
    const { ft, hub, a, room } = setup({ color: 'white', mode: 'pure', timer: 30 });
    ft.advance(20_000);
    hub.handle(a, {
      v: 1,
      t: 'game.action',
      expectedVersion: room.state.v,
      action: { t: 'MOVE', from: 12, to: 28 },
    });
    ft.advance(20_000);
    expect(room.state.result).toBeNull();
    ft.advance(10_000);
    expect(room.state.result).toEqual({ winner: 0, reason: 'timeout' });
  });

  it('Blitz: the lobby clock is fixed at 30 s per move (plus the wheel grace on spin turns)', () => {
    const { ft, room, hub, code } = setup({ color: 'white', mode: 'blitz', timer: 0 });
    expect(hub.lobbies.get(code)!.settings.timer).toBe(30);
    expect(room.state.config).toMatchObject({ timer: 30, slots: 2, wheelEvery: 1 });
    ft.advance(30_000 + LIMITS.wheelAnimGraceMs - 1);
    expect(room.state.result).toBeNull();
    ft.advance(1);
    expect(room.state.result).toEqual({ winner: 1, reason: 'timeout' });
  });

  it('timer off: nobody ever times out', () => {
    const { ft, room } = setup();
    ft.advance(10 * 60_000);
    expect(room.state.result).toBeNull();
  });

  it('lobbies are garbage-collected 15 min after emptying', () => {
    const ft = fakeTime();
    const hub = new Hub({ now: ft.now, setTimer: ft.setTimer, log: () => {} });
    const c = fakeConn();
    const s = hub.hello(c, 'Solo');
    hub.handle(s, { v: 1, t: 'lobby.create' });
    const code = s.lobby!;
    hub.disconnected(s, c);
    ft.advance(LIMITS.lobbyGcMs - 1);
    hub.gc();
    expect(hub.lobbies.has(code)).toBe(true);
    ft.advance(1);
    hub.gc();
    expect(hub.lobbies.has(code)).toBe(false);
  });

  it('only the host can change settings or start; settings change un-readies', () => {
    const ft = fakeTime();
    const hub = new Hub({ now: ft.now, setTimer: ft.setTimer, log: () => {} });
    const ca = fakeConn();
    const cb = fakeConn();
    const a = hub.hello(ca, 'A');
    const b = hub.hello(cb, 'B');
    hub.handle(a, { v: 1, t: 'lobby.create' });
    hub.handle(b, { v: 1, t: 'lobby.join', code: a.lobby! });
    hub.handle(b, { v: 1, t: 'lobby.settings', patch: { mode: 'chaos' } });
    expect(cb.msgs.at(-1)).toMatchObject({ t: 'error', code: 'not_host' });
    hub.handle(b, { v: 1, t: 'lobby.ready', ready: true });
    hub.handle(a, { v: 1, t: 'lobby.settings', patch: { mode: 'chaos' } });
    const lobby = hub.lobbies.get(a.lobby!)!;
    expect(lobby.settings.mode).toBe('chaos');
    expect(lobby.players.every((p) => !p.ready)).toBe(true);
    hub.handle(b, { v: 1, t: 'lobby.start' });
    expect(cb.msgs.at(-1)).toMatchObject({ t: 'error', code: 'not_host' });
  });

  it('leaving mid-game resigns', () => {
    const { hub, b, room } = setup();
    hub.handle(b, { v: 1, t: 'lobby.leave' });
    expect(room.state.result).toEqual({ winner: 0, reason: 'resign' });
  });

  it('never sends the seed or rng state to clients', () => {
    const { ca, cb } = setup();
    const all = JSON.stringify([...ca.msgs, ...cb.msgs]);
    expect(all).not.toContain('"rng"');
    expect(all).not.toContain('seed');
  });
});
