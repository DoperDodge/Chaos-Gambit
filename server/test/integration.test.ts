import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { startServer, type RunningServer } from '../src/app.js';
import { TestClient } from './client.js';

let srv: RunningServer;
beforeAll(async () => {
  srv = await startServer({ port: 0, host: '127.0.0.1', clientDist: null, quiet: true });
});
afterAll(async () => {
  await srv.close();
});

async function lobbyPair(settings: Record<string, unknown> = { color: 'white', mode: 'pure' }) {
  const a = await TestClient.connect(srv.port, 'Alice');
  const b = await TestClient.connect(srv.port, 'Bob');
  a.send({ v: 1, t: 'lobby.create', settings });
  const st = await a.wait((m) => m.t === 'lobby.state');
  if (st.t !== 'lobby.state') throw new Error();
  const code = st.lobby.code;
  b.send({ v: 1, t: 'lobby.join', code });
  await a.wait((m) => m.t === 'lobby.state' && m.lobby.players.length === 2);
  a.send({ v: 1, t: 'lobby.ready', ready: true });
  b.send({ v: 1, t: 'lobby.ready', ready: true });
  await a.wait((m) => m.t === 'lobby.state' && m.lobby.players.every((p) => p.ready));
  const startA = a.wait('game.start');
  const startB = b.wait('game.start');
  a.send({ v: 1, t: 'lobby.start' });
  return { a, b, code, startA: await startA, startB: await startB };
}

describe('server integration (§12)', () => {
  it('health endpoint reports stats', async () => {
    const r = await fetch(`http://127.0.0.1:${srv.port}/health`);
    const j = (await r.json()) as Record<string, unknown>;
    expect(j.ok).toBe(true);
    expect(typeof j.sessions).toBe('number');
  });

  it('two clients play a scripted game to checkmate', async () => {
    const { a, b, startA, startB } = await lobbyPair();
    expect(startA.meta.seat).toBe(0);
    expect(startB.meta.seat).toBe(1);
    expect(startA.meta.names).toEqual(['Alice', 'Bob']);
    const over = Promise.all([a.wait('game.over'), b.wait('game.over')]);
    for (const [c, mv] of [
      [a, 'f2f3'],
      [b, 'e7e5'],
      [a, 'g2g4'],
      [b, 'd8h4'],
    ] as const) {
      const v0 = c.version;
      const upd = Promise.all([a, b].map((x) => x.wait((m) => m.t === 'game.update' && m.version > v0)));
      c.move(mv);
      await upd;
    }
    const [oa, ob] = await over;
    expect(oa.result).toEqual({ winner: 1, reason: 'checkmate' });
    expect(ob.result).toEqual({ winner: 1, reason: 'checkmate' });
    a.close();
    b.close();
  });

  it('rejects out-of-turn and stale actions', async () => {
    const { a, b } = await lobbyPair();
    b.move('e7e5'); // white to move
    const err = await b.wait('game.error');
    expect(err.code).toBe('not_your_turn');
    // stale version: resync instead of applying twice
    a.send({ v: 1, t: 'game.action', expectedVersion: 999, action: { t: 'MOVE', from: 12, to: 28 } });
    const stale = await a.wait('game.error');
    expect(stale.code).toBe('stale');
    a.close();
    b.close();
  });

  it('validates messages and requires hello first', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
    await new Promise((r) => ws.once('open', r));
    const got: string[] = [];
    ws.on('message', (d) => got.push(JSON.parse(d.toString()).code));
    ws.send(JSON.stringify({ v: 1, t: 'lobby.list' }));
    ws.send('not json');
    ws.send(JSON.stringify({ v: 1, t: 'hello', name: '<script>' }));
    ws.send(JSON.stringify({ v: 2, t: 'hello', name: 'x' }));
    await new Promise((r) => setTimeout(r, 150));
    expect(got).toEqual(['hello_first', 'bad_message', 'bad_message', 'bad_message']);
    ws.close();
  });

  it('closes the socket on an oversized payload (> 16 KB)', async () => {
    const c = await TestClient.connect(srv.port, 'Big');
    c.ws.send(JSON.stringify({ v: 1, t: 'ping', pad: 'x'.repeat(20_000) }));
    await new Promise((r) => setTimeout(r, 200));
    expect(c.closed?.code).toBe(1009);
  });

  it('rate-limits a flooding socket', async () => {
    const c = await TestClient.connect(srv.port, 'Flood');
    for (let i = 0; i < 60; i++) c.send({ v: 1, t: 'ping' });
    const e = await c.wait((m) => m.t === 'error' && m.code === 'rate_limited');
    expect(e.t).toBe('error');
    c.close();
  });

  it('reconnect with the session token resumes the seat', async () => {
    const { a, b, code } = await lobbyPair();
    const token = a.token;
    const gone = b.wait((m) => m.t === 'game.presence' && m.presence.opponentGoneMs !== null);
    a.close();
    expect((await gone).t).toBe('game.presence');
    const a2 = await TestClient.connect(srv.port, 'Alice', token);
    const back = await a2.wait('game.start');
    expect(back.meta.seat).toBe(0);
    expect(back.meta.code).toBe(code);
    const present = await b.wait((m) => m.t === 'game.presence' && m.presence.opponentGoneMs === null);
    expect(present.t).toBe('game.presence');
    // the resumed client can keep playing
    const upd = b.wait('game.update');
    a2.move('e2e4');
    expect((await upd).view.turn.side).toBe(1);
    a2.close();
    b.close();
  });

  it('rematch swaps colours', async () => {
    const { a, b } = await lobbyPair();
    a.send({ v: 1, t: 'game.resign' });
    await a.wait('game.over');
    const sa = a.wait('game.start');
    const sb = b.wait((m) => m.t === 'game.start' && m.meta.seat === 0);
    a.send({ v: 1, t: 'game.rematch' });
    b.send({ v: 1, t: 'game.rematch' });
    const rb = await sb;
    expect(rb.t === 'game.start' && rb.meta.seat).toBe(0);
    await sa;
    a.close();
    b.close();
  });

  it('lists public lobbies and rejects a third player', async () => {
    const host = await TestClient.connect(srv.port, 'Host');
    host.send({ v: 1, t: 'lobby.create', settings: { public: true, mode: 'chaos' } });
    const st = await host.wait('lobby.state');
    const viewer = await TestClient.connect(srv.port, 'Viewer');
    viewer.send({ v: 1, t: 'lobby.list' });
    const list = await viewer.wait('lobby.list');
    expect(list.lobbies.some((l) => l.code === st.lobby.code && l.mode === 'chaos')).toBe(true);
    viewer.send({ v: 1, t: 'lobby.join', code: st.lobby.code });
    await viewer.wait((m) => m.t === 'lobby.state');
    const third = await TestClient.connect(srv.port, 'Third');
    third.send({ v: 1, t: 'lobby.join', code: st.lobby.code });
    expect((await third.wait('error')).code).toBe('full');
    third.send({ v: 1, t: 'lobby.join', code: 'ZZZZZ' });
    expect((await third.wait((m) => m.t === 'error' && m.code === 'not_found')).t).toBe('error');
    host.close();
    viewer.close();
    third.close();
  });
});
