/**
 * Client intents (§7.3) and the pure reducer `apply(state, actor, action) -> { state, events }`.
 * The input state is never mutated: apply works on a deep clone.
 */
import { setupStandard, blankState, cloneState, phaseOf } from './state.js';
import { EventLog, type Emitted } from './events.js';
import { loadFen } from './fen.js';
import { performMove } from './moves.js';
import { SYSTEM, type Ctx } from './registry.js';
import { extraAllows, findMove, legalMovesFor } from './rules.js';
import { buildPosition } from './movegen.js';
import { endGame, settle, startTurn } from './turn.js';
import { otherSide, type GameConfig, type GameState, type Pick, type PromoType, type Side } from './types.js';

export type Action =
  | { t: 'MOVE'; from: number; to: number; promo?: PromoType }
  | { t: 'END_TURN' }
  | { t: 'PLAY_CARD'; iid: number; picks: Pick[] }
  | { t: 'ACTIVATE_PRIMED'; iid: number; picks: Pick[] }
  | { t: 'WHEEL_CHOICE'; choice: 'take' | 'decline' | 'reroll' | 'swap'; swap?: number }
  | { t: 'REDRAW' }
  | { t: 'DISCARD_SET'; iid: number }
  | { t: 'PROMPT_RESPONSE'; picks: Pick[] | null }
  | { t: 'REALM_MOVE'; from: number; to: number }
  | { t: 'END_LAST_CHANCE' }
  | { t: 'RESIGN' }
  | { t: 'OFFER_DRAW' }
  | { t: 'ACCEPT_DRAW' }
  | { t: 'DECLINE_DRAW' }
  | { t: 'TIMEOUT'; side: Side }
  | { t: 'FORFEIT'; side: Side };

export type Actor = Side | 'system';

export type ApplyResult =
  | { ok: true; state: GameState; events: Emitted[] }
  | { ok: false; code: string; error: string };

export class RuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function fail(code: string, message: string): never {
  throw new RuleError(code, message);
}

/** Card-layer action handler (installed with the card system). */
export type CardActionHandler = (ctx: Ctx, actor: Side, action: Action) => void;
let cardActionHandler: CardActionHandler | null = null;
export function installCardActions(h: CardActionHandler): void {
  cardActionHandler = h;
}

function requireTurn(s: GameState, actor: Actor): Side {
  if (actor === 'system') fail('actor', 'system cannot do that');
  if (s.turn.side !== actor) fail('not_your_turn', 'It is not your turn.');
  return actor;
}

function doMove(ctx: Ctx, actor: Actor, from: number, to: number, promo?: PromoType): void {
  const s = ctx.s;
  const ph = phaseOf(s);
  if (ph !== 'main' && ph !== 'extra') fail('phase', `Can't move now (${ph}).`);
  const side = requireTurn(s, actor);
  const moves = legalMovesFor(s, side);
  const m = findMove(moves, from, to, promo);
  if (!m) fail('illegal', 'Illegal move.');
  if (ph === 'extra') {
    const pos = buildPosition(s, 0);
    const i = s.turn.extra.findIndex((e) => extraAllows(pos, e, m, side));
    s.turn.extra.splice(i, 1);
    performMove(ctx, m, { extra: true });
  } else {
    s.turn.moved = true;
    performMove(ctx, m);
  }
}

function dispatch(ctx: Ctx, actor: Actor, a: Action): void {
  const s = ctx.s;
  if (s.result) fail('over', 'The game is over.');
  switch (a.t) {
    case 'MOVE':
      doMove(ctx, actor, a.from, a.to, a.promo);
      break;
    case 'END_TURN': {
      requireTurn(s, actor);
      if (phaseOf(s) !== 'extra') fail('phase', 'Nothing to skip.');
      s.turn.extra = [];
      break;
    }
    case 'RESIGN': {
      if (actor === 'system') fail('actor', 'system cannot resign');
      endGame(ctx, { winner: otherSide(actor), reason: 'resign' });
      return;
    }
    case 'OFFER_DRAW': {
      if (actor === 'system') fail('actor', 'system cannot offer');
      if (s.drawOffer === actor) fail('dup', 'Draw already offered.');
      if (s.drawOffer === otherSide(actor)) {
        endGame(ctx, { winner: null, reason: 'agreement' });
        return;
      }
      s.drawOffer = actor;
      ctx.log.emit({ t: 'DRAW_OFFERED', side: actor });
      return;
    }
    case 'ACCEPT_DRAW': {
      if (actor === 'system' || s.drawOffer !== otherSide(actor))
        fail('no_offer', 'No draw offer to accept.');
      endGame(ctx, { winner: null, reason: 'agreement' });
      return;
    }
    case 'DECLINE_DRAW': {
      if (actor === 'system' || s.drawOffer !== otherSide(actor))
        fail('no_offer', 'No draw offer to decline.');
      s.drawOffer = null;
      ctx.log.emit({ t: 'DRAW_DECLINED', side: actor });
      return;
    }
    case 'TIMEOUT':
    case 'FORFEIT': {
      if (actor !== 'system') fail('actor', 'only the server can do that');
      endGame(ctx, { winner: otherSide(a.side), reason: a.t === 'TIMEOUT' ? 'timeout' : 'forfeit' });
      return;
    }
    default: {
      if (actor === 'system') fail('actor', 'system cannot do that');
      if (!cardActionHandler || !s.config.cards) fail('no_cards', 'Cards are not enabled in this game.');
      cardActionHandler(ctx, actor, a);
    }
  }
  settle(ctx);
}

export function apply(state: GameState, actor: Actor, action: Action): ApplyResult {
  const s = cloneState(state);
  const log = new EventLog();
  const ctx: Ctx = { s, log };
  try {
    dispatch(ctx, actor, action);
  } catch (e) {
    if (e instanceof RuleError) return { ok: false, code: e.code, error: e.message };
    throw e;
  }
  s.v++;
  return { ok: true, state: s, events: log.list };
}

/** Like apply but throws on rule errors (tests, bots, replay). */
export function applyOrThrow(
  state: GameState,
  actor: Actor,
  action: Action,
): { state: GameState; events: Emitted[] } {
  const r = apply(state, actor, action);
  if (!r.ok) throw new Error(`${r.code}: ${r.error} (${JSON.stringify(action)})`);
  return r;
}

export interface CreateOptions {
  fen?: string;
}

/** New game: standard position (or FEN), first turn started. */
export function createGame(config: GameConfig, seed: readonly number[], opts: CreateOptions = {}): GameState {
  let s: GameState;
  let first: Side = 0;
  if (opts.fen) {
    const loaded = loadFen(config, seed, opts.fen);
    s = loaded.state;
    first = loaded.side;
    s.turn.noProgress = loaded.halfmove;
    s.turn.ownTurn = [loaded.fullmove - 1, loaded.fullmove - 1];
  } else {
    s = blankState(config, seed);
    setupStandard(s);
  }
  const ctx: Ctx = { s, log: new EventLog() };
  startTurn(ctx, first);
  settle(ctx);
  return s;
}

export { SYSTEM };
