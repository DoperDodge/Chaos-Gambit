import { describe, expect, it } from 'vitest';
import {
  CLOCK_LIMITS,
  apply,
  clockPlan,
  createGame,
  handCapacity,
  makeConfig,
  normalizeLobbySettings,
  rngFromSeed,
  seedFromInt,
  DEFAULT_LOBBY_SETTINGS,
  type GameState,
} from '../src/index.js';
import { botStep } from '../../tools/sim/bots.js';

const SEED = [1, 2, 3, 4];

describe('modes (M9)', () => {
  it('Blitz: a card every turn, two slots, 30 s per move that lobby options cannot change', () => {
    const c = makeConfig('blitz', { timer: 0 });
    expect(c).toMatchObject({ mode: 'blitz', wheelEvery: 1, slots: 2, timer: 30, cards: true });
    expect(makeConfig('blitz', { timer: 120 }).timer).toBe(30);
    expect(normalizeLobbySettings({ ...DEFAULT_LOBBY_SETTINGS, mode: 'blitz', timer: 0 }).timer).toBe(30);
    expect(normalizeLobbySettings({ ...DEFAULT_LOBBY_SETTINGS, mode: 'normal', timer: 60 }).timer).toBe(60);
  });

  it('Chaos holds four cards; Normal three', () => {
    expect(makeConfig('chaos').slots).toBe(4);
    expect(makeConfig('normal').slots).toBe(3);
    const s = createGame(makeConfig('chaos'), SEED);
    expect(s.players.map((p) => p.slots)).toEqual([4, 4]);
  });

  it('Blitz: the wheel deals on every own turn and the hand never passes two cards', () => {
    const rng = rngFromSeed(seedFromInt(5));
    let gained = 0;
    for (let g = 0; g < 6; g++) {
      let s: GameState = createGame(makeConfig('blitz'), seedFromInt(100 + g));
      for (let i = 0; i < 160 && !s.result; i++) {
        const step = botStep(s, rng, ['cards', 'cards'], 0.5);
        if (!step) break;
        s = step.result.state;
        gained += step.result.events.filter((e) => e.ev.t === 'WHEEL_SPUN').length;
        for (const side of [0, 1] as const)
          expect(s.players[side].hand.length).toBeLessThanOrEqual(handCapacity(s, side));
      }
    }
    expect(gained).toBeGreaterThan(30);
  });
});

describe('clock plan (shared by the server and local games)', () => {
  it('untimed games have no move clock; online still times prompts and Last Chance', () => {
    const s = createGame(makeConfig('normal'), SEED);
    expect(clockPlan(s)!.ms).toBeNull();
    expect(clockPlan(s, { antiStall: true })!.ms).toBeNull();
    const lc: GameState = { ...s, turn: { ...s.turn, lastChance: { kind: 'mate' } } };
    expect(clockPlan(lc)!.ms).toBeNull();
    expect(clockPlan(lc, { antiStall: true })!.ms).toBe(CLOCK_LIMITS.lastChanceMinMs);
  });

  it('Blitz: 30 s per move plus the wheel grace, TIMEOUT on expiry; a move hands the clock over', () => {
    const s = createGame(makeConfig('blitz'), SEED);
    const p = clockPlan(s)!;
    expect(p.kind).toBe('move');
    expect(p.side).toBe(0);
    expect(p.ms).toBe(30_000 + CLOCK_LIMITS.wheelAnimGraceMs);
    expect(p.expire).toEqual({ actor: 'system', action: { t: 'TIMEOUT', side: 0 } });
    const r = apply(s, 0, { t: 'MOVE', from: 12, to: 28 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const q = clockPlan(r.state)!;
    expect(q.side).toBe(1);
    expect(q.key).not.toBe(p.key);
    const out = apply(r.state, 'system', q.expire.action);
    expect(out.ok && out.state.result).toEqual({ winner: 0, reason: 'timeout' });
  });

  it('pure timed games get no wheel grace', () => {
    const s = createGame(makeConfig('pure', { timer: 60 }), SEED);
    expect(clockPlan(s)!.ms).toBe(60_000);
  });
});
