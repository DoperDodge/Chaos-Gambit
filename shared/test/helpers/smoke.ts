/**
 * Generic per-card smoke test (§12 "every card gets a unit test generated from a skeleton").
 * `tools/gen-card-tests.ts` emits one `smokeCard(id)` call per implemented card; the hand-written
 * core-rule and edge-case tests live next to it in `shared/test/cards/<class>.test.ts`.
 *
 * For a few seeded mid-game positions (some with a full hand, some with a Counter set by the
 * opponent) every target sequence we can find is played through the real reducer. A play may be
 * refused with a RuleError but must never throw; afterwards the state must satisfy the invariant
 * checker, round-trip through JSON and project cleanly for both seats, and the game must keep
 * running (durations, triggers and expiries) for a few more bot turns.
 */
import { expect } from 'vitest';
import {
  addStatus,
  allCards,
  apply,
  EventLog,
  checkInvariants,
  createGame,
  enumerateSequences,
  legalMovesFor,
  makeConfig,
  mustCard,
  phaseOf,
  playBlockReason,
  playCtx,
  randomSequence,
  rngFromSeed,
  rngInt,
  seedFromInt,
  type Action,
  type GameState,
  type Pick,
} from '../../src/index.js';
import { botStep } from '../../../tools/sim/bots.js';
import { redactionViolations } from './botfuzz.js';

const FILLERS = ['EFF-C01', 'EFF-C03', 'STG-C01', 'EFF-C12'];

function check(s: GameState, what: string): void {
  const inv = checkInvariants(s);
  if (inv.length) throw new Error(`${what}: invariants: ${inv.join('; ')}`);
  const back = JSON.parse(JSON.stringify(s)) as GameState;
  expect(back, `${what}: JSON round-trip`).toEqual(s);
}

/** A seeded mid-game position with `side` to move and the card in hand. */
function position(id: string, seed: number, o: { plies: number; fullHand: boolean; counter: boolean }) {
  const rng = rngFromSeed(seedFromInt(seed * 7 + 3));
  let s = createGame(makeConfig('normal', { wheelEvery: 0, redrawEvery: 0 }), seedFromInt(seed));
  const counters = allCards().filter((d) => d.cls === 'counter' && d.placement === 'set');
  for (let i = 0; i < o.plies && !s.result; i++) {
    const side = s.turn.side;
    // The opponent of the eventual card player sets a Counter on its last turn.
    if (o.counter && i === o.plies - 1 && counters.length) {
      const def = counters[seed % counters.length]!;
      const iid = s.nextId++;
      s.players[side].hand.push({ iid, id: def.id, got: 0 });
      const picks = def.targets.length ? randomSequence(playCtx(s, side, def, iid), def.targets, rng) : [];
      const r = picks ? apply(s, side, { t: 'PLAY_CARD', iid, picks }) : null;
      if (r?.ok) s = r.state;
      else s.players[side].hand = s.players[side].hand.filter((c) => c.iid !== iid);
    }
    const ms = legalMovesFor(s, side);
    if (!ms.length) break;
    const m = ms[rngInt(rng, ms.length)]!;
    const r = apply(s, side, { t: 'MOVE', from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) });
    if (!r.ok) break;
    s = r.state;
    // settle any prompt the move opened (none expected without cards)
    while (phaseOf(s) === 'prompt' && s.prompt) {
      const pr = apply(s, s.prompt.side, { t: 'PROMPT_RESPONSE', picks: null });
      if (!pr.ok) break;
      s = pr.state;
    }
  }
  if (s.result || phaseOf(s) !== 'main') return null;
  const me = s.turn.side;
  const hand = s.players[me].hand;
  hand.length = 0;
  const iid = s.nextId++;
  hand.push({ iid, id, got: 0 });
  if (o.fullHand)
    for (const f of FILLERS)
      if (f !== id && hand.length < 3) hand.push({ iid: s.nextId++, id: f, got: 0 });
      else {
        // the opponent holds cards (Heist, Peek...) and one of my pieces carries a negative status
        const theirs = s.players[me === 0 ? 1 : 0].hand;
        for (const f of FILLERS.slice(0, 2))
          if (theirs.length < 3) theirs.push({ iid: s.nextId++, id: f, got: 0 });
        const mine = s.pieces.find((p) => p.ctrl === me && p.type !== 'K' && p.board === 0 && p.sq >= 0);
        if (mine) addStatus({ s, log: new EventLog() }, mine, 'slowed', { n: 2, by: me === 0 ? 1 : 0 });
      }
  return { s, me, iid };
}

function runOn(s: GameState, label: string, turns: number, seed: number): void {
  const rng = rngFromSeed(seedFromInt(seed));
  for (let i = 0; i < turns && !s.result; i++) {
    const step = botStep(s, rng, ['random', 'random'], 0);
    if (!step) throw new Error(`${label}: nobody can act after the card (phase ${phaseOf(s)})`);
    s = step.result.state;
    check(s, `${label} +${i + 1}`);
    const red = redactionViolations(s, step.result.events);
    if (red.length) throw new Error(`${label} +${i + 1}: ${red.join('; ')}`);
  }
}

export interface SmokeStats {
  attempts: number;
  played: number;
  blocked: number;
}

export function smokeCard(id: string, o: { positions?: number; perPosition?: number } = {}): SmokeStats {
  const def = mustCard(id);
  expect(def.text.length).toBeGreaterThan(0);
  expect(def.anim?.template).toBeTruthy();
  const stats: SmokeStats = { attempts: 0, played: 0, blocked: 0 };
  const positions = o.positions ?? 6;
  const per = o.perPosition ?? 6;
  for (let k = 0; k < positions; k++) {
    const seed = 1000 + k * 37 + id.length;
    const pos = position(id, seed, { plies: 6 + k * 5, fullHand: k % 2 === 1, counter: k % 3 === 2 });
    if (!pos) continue;
    const { s, me, iid } = pos;
    check(s, `${id} setup ${k}`);
    const blocked = playBlockReason(s, me, iid);
    const c = playCtx(s, me, def, iid);
    const seqs: Pick[][] = def.targets.length ? enumerateSequences(c, def.targets, 64) : [[]];
    const rng = rngFromSeed(seedFromInt(seed));
    const chosen: Pick[][] = [];
    // spread the deterministic sample over the enumeration, plus random fills of optional specs
    for (let i = 0; i < Math.min(per, seqs.length); i++)
      chosen.push(seqs[Math.floor((i * seqs.length) / Math.min(per, seqs.length))]!);
    if (def.targets.some((t) => t.optional)) {
      const r = randomSequence(c, def.targets, rng);
      if (r) chosen.push(r);
    }
    if (!chosen.length) chosen.push([]); // no valid targets: the reducer must refuse cleanly
    for (const picks of chosen) {
      stats.attempts++;
      const action: Action = { t: 'PLAY_CARD', iid, picks };
      const r = apply(s, me, action);
      if (!r.ok) {
        stats.blocked++;
        continue;
      }
      expect(blocked, `${id}: played although blocked (${blocked})`).toBeNull();
      stats.played++;
      const label = `${id} pos ${k} picks ${JSON.stringify(picks)}`;
      check(r.state, label);
      const red = redactionViolations(r.state, r.events);
      if (red.length) throw new Error(`${label}: ${red.join('; ')}`);
      runOn(r.state, label, 8, seed + stats.attempts);
    }
  }
  return stats;
}
