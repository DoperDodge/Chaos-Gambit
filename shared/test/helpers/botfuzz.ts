import {
  checkInvariants,
  createGame,
  eventsFor,
  makeConfig,
  projectFor,
  rngFromSeed,
  seedFromInt,
  type Emitted,
  type GameConfig,
  type GameState,
  type Side,
} from '../../src/index.js';
import { botStep, type BotStyle } from '../../../tools/sim/bots.js';

/** Structural redaction checks (§7.9 / §12) for both viewers after an action. */
export function redactionViolations(s: GameState, events: Emitted[]): string[] {
  const out: string[] = [];
  for (const v of [0, 1] as Side[]) {
    const o: Side = v === 0 ? 1 : 0;
    const view = projectFor(s, v);
    const json = JSON.stringify(view);
    if (json.includes('"rng"')) out.push('rng state in view');
    const seesHand = s.reveals.some((r) => r.to === v && r.what === 'hand');
    const seesFD = s.reveals.some((r) => r.to === v && r.what === 'faceDown');
    if (view.players[o].hand && !seesHand) out.push('opponent hand visible');
    s.players[o].faceDown.forEach((fd, i) => {
      const fv = view.players[o].faceDown[i]!;
      const allowed = seesFD || !!fd.seenBy?.includes(v);
      if (!allowed && (fv.id !== undefined || fv.iid !== undefined))
        out.push('opponent face-down identity visible');
      if (fv.sq !== undefined || fv.pieceId !== undefined) out.push('opponent trap position visible');
    });
    for (const e of view.effects) if (e.hidden && e.owner !== v) out.push(`hidden effect ${e.k} visible`);
    for (const w of view.players[o].pendingWheel) if (w.card) out.push('opponent pending wheel card visible');
    if (view.fog) {
      const vis = new Set(view.fog);
      for (const p of view.pieces)
        if (p.board === 0 && p.ctrl !== v && p.color !== v && !vis.has(p.sq)) out.push('fogged piece sent');
      const lm = view.players[o].lastMove;
      if (lm && !(vis.has(lm.from) && vis.has(lm.to))) out.push('fogged last move sent');
      for (const ev of eventsFor(s, v, events)) {
        const sqs =
          ev.t === 'PIECE_MOVED' || ev.t === 'PIECE_PUSHED' || ev.t === 'PIECE_TELEPORTED'
            ? [ev.from, ev.to]
            : ev.t === 'PIECE_CAPTURED' || ev.t === 'PIECE_DESTROYED' || ev.t === 'PIECE_SPAWNED'
              ? [ev.sq]
              : [];
        if ('board' in ev && ev.board === 0 && sqs.some((q) => !vis.has(q))) out.push(`fogged ${ev.t} sent`);
      }
    }
    for (const ev of eventsFor(s, v, events)) {
      if (
        (ev.t === 'CARD_SET' ||
          ev.t === 'WHEEL_SPUN' ||
          ev.t === 'CARD_GAINED' ||
          ev.t === 'WHEEL_PENDING' ||
          ev.t === 'CARD_EXPIRED') &&
        ev.side === o &&
        ev.card !== undefined
      )
        out.push(`${ev.t} card visible to opponent`);
      if (ev.t === 'CARD_DISCARDED' && ev.reason === 'unset' && ev.side === o && ev.card !== undefined)
        out.push('discarded set card visible to opponent');
      if (ev.t === 'CARD_SET' && ev.side === o && (ev.sq !== undefined || ev.pid !== undefined))
        out.push('trap square in event');
      if (ev.t === 'ZONE_CREATED' && ev.owner === o && s.effects.find((e) => e.id === ev.eid)?.hidden)
        out.push('hidden zone event');
    }
  }
  return out;
}

export interface FuzzReport {
  games: number;
  actions: number;
  violations: string[];
  results: Record<string, number>;
  cardsPlayed: Record<string, number>;
  stuck: number;
}

export function botFuzz(
  games: number,
  seed: number,
  o: {
    config?: Partial<GameConfig>;
    maxActions?: number;
    styles?: [BotStyle, BotStyle];
    redactEvery?: number;
  } = {},
): FuzzReport {
  const rep: FuzzReport = { games: 0, actions: 0, violations: [], results: {}, cardsPlayed: {}, stuck: 0 };
  const rng = rngFromSeed(seedFromInt(seed));
  for (let g = 0; g < games && rep.violations.length < 10; g++) {
    let s = createGame(makeConfig('normal', o.config ?? {}), seedFromInt(seed * 7919 + g));
    const max = o.maxActions ?? 400;
    for (let i = 0; i < max && !s.result; i++) {
      const step = botStep(s, rng, o.styles ?? ['cards', 'cards'], 0.5);
      if (!step) {
        rep.stuck++;
        rep.violations.push(`game ${g}: nobody can act (phase stuck)`);
        break;
      }
      s = step.result.state;
      rep.actions++;
      if (step.card) rep.cardsPlayed[step.card] = (rep.cardsPlayed[step.card] ?? 0) + 1;
      const inv = checkInvariants(s);
      if (inv.length)
        rep.violations.push(`game ${g} action ${i} (${JSON.stringify(step.action)}): ${inv.join('; ')}`);
      if (i % (o.redactEvery ?? 5) === 0 || step.card) {
        const red = redactionViolations(s, step.result.events);
        if (red.length)
          rep.violations.push(`game ${g} action ${i} (${step.card ?? step.action.t}): ${red.join('; ')}`);
      }
    }
    const key = s.result ? s.result.reason : 'unfinished';
    rep.results[key] = (rep.results[key] ?? 0) + 1;
    rep.games++;
  }
  return rep;
}
