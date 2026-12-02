/**
 * Dev-only bots (§12): `random`, `greedy-capture`, `card-aware`. They act for whoever must act
 * (main move, extra move, wheel choice, prompt, realm move, Last Chance), always through the real
 * reducer, so every action they take is a legal one.
 */
import {
  PIECE_VALUE,
  PROMPTS,
  actorOf,
  activateBlockReason,
  apply,
  cardDef,
  getPiece,
  legalMovesFor,
  mustCard,
  phaseOf,
  playBlockReason,
  playCtx,
  randomSequence,
  rngFloat,
  rngInt,
  rngPick,
  type Action,
  type ApplyResult,
  type GameState,
  type Move,
  type RngState,
  type Side,
} from '../../shared/src/index.js';

export type BotStyle = 'random' | 'greedy' | 'cards';

export interface BotTurn {
  actor: Side;
  action: Action;
  result: Extract<ApplyResult, { ok: true }>;
  /** Card played by this action (for stats). */
  card?: string;
}

function moveAction(m: Move): Action {
  return { t: 'MOVE', from: m.from, to: m.to, ...(m.promo ? { promo: m.promo } : {}) };
}

function pickMove(s: GameState, moves: Move[], rng: RngState, style: BotStyle): Move {
  if (style !== 'random') {
    const caps = moves.filter((m) => m.cap !== undefined);
    if (caps.length && rngFloat(rng) < 0.85) {
      const val = (m: Move) => PIECE_VALUE[getPiece(s, m.cap!)?.type ?? 'P'];
      const best = Math.max(...caps.map(val));
      const top = caps.filter((m) => val(m) === best);
      return top[rngInt(rng, top.length)]!;
    }
  }
  return moves[rngInt(rng, moves.length)]!;
}

function tryApply(s: GameState, actor: Side, action: Action): Extract<ApplyResult, { ok: true }> | null {
  let r: ApplyResult;
  try {
    r = apply(s, actor, action);
  } catch (e) {
    const card =
      action.t === 'PLAY_CARD' || action.t === 'ACTIVATE_PRIMED'
        ? ` (${[...s.players[actor].hand, ...s.players[actor].primed].find((c) => c.iid === action.iid)?.id ?? '?'})`
        : '';
    throw new Error(`${(e as Error).message} while applying ${JSON.stringify(action)}${card} for ${actor}`);
  }
  return r.ok ? r : null;
}

/** Try to play some card / activation for `side` (random choice among playable ones). */
function tryCards(s: GameState, side: Side, rng: RngState): BotTurn | null {
  const options: { action: Action; card: string }[] = [];
  for (const c of s.players[side].hand) {
    if (playBlockReason(s, side, c.iid) !== null) continue;
    const def = mustCard(c.id);
    const picks = def.targets.length ? randomSequence(playCtx(s, side, def, c.iid), def.targets, rng) : [];
    if (picks) options.push({ action: { t: 'PLAY_CARD', iid: c.iid, picks }, card: c.id });
  }
  for (const pr of s.players[side].primed) {
    if (activateBlockReason(s, side, pr.iid) !== null) continue;
    const def = mustCard(pr.id);
    const specs = def.primed!.targets;
    const picks = specs.length ? randomSequence(playCtx(s, side, def, pr.iid), specs, rng) : [];
    if (picks) options.push({ action: { t: 'ACTIVATE_PRIMED', iid: pr.iid, picks }, card: `${pr.id}*` });
  }
  while (options.length) {
    const i = rngInt(rng, options.length);
    const o = options.splice(i, 1)[0]!;
    const r = tryApply(s, side, o.action);
    if (r) return { actor: side, action: o.action, result: r, card: o.card };
  }
  return null;
}

/** Decide and apply one action for whoever must act. Returns null if nobody can act. */
export function botStep(
  s: GameState,
  rng: RngState,
  styles: [BotStyle, BotStyle],
  cardRate = 0.4,
): BotTurn | null {
  const actor = actorOf(s);
  if (actor === null) return null;
  const style = styles[actor];
  const ph = phaseOf(s);
  const act = (action: Action, card?: string): BotTurn | null => {
    const r = tryApply(s, actor, action);
    return r ? { actor, action, result: r, ...(card ? { card } : {}) } : null;
  };

  if (ph === 'prompt') {
    const p = s.prompt!;
    const h = PROMPTS[p.k];
    if (h && rngFloat(rng) < 0.8) {
      const def = mustCard(h.card(s, p.d));
      const picks = randomSequence(playCtx(s, actor, def, 0), h.targets(s, actor, p.d), rng);
      if (picks) {
        const done = act({ t: 'PROMPT_RESPONSE', picks });
        if (done) return done;
      }
    }
    return act({ t: 'PROMPT_RESPONSE', picks: null });
  }

  if (ph === 'wheel') {
    const pl = s.players[actor];
    const pw = pl.pendingWheel[0]!;
    if (pw.canReroll && rngFloat(rng) < 0.3) return act({ t: 'WHEEL_CHOICE', choice: 'reroll' });
    const cap = pl.slots + pl.st.filter((x) => x.k === 'slotBonus').length;
    if (pl.hand.length < cap) return act({ t: 'WHEEL_CHOICE', choice: 'take' });
    const swappable = pl.hand.filter((c) => !c.keep);
    if (swappable.length && rngFloat(rng) < 0.6)
      return act({ t: 'WHEEL_CHOICE', choice: 'swap', swap: rngPick(rng, swappable).iid });
    return act({ t: 'WHEEL_CHOICE', choice: 'decline' });
  }

  if (ph === 'realm') {
    const moves = legalMovesFor(s, actor);
    if (!moves.length) return null;
    const m = pickMove(s, moves, rng, style === 'random' ? 'random' : 'greedy');
    return act({ t: 'REALM_MOVE', from: m.from, to: m.to });
  }

  if (ph === 'extra') {
    const moves = legalMovesFor(s, actor);
    if (!moves.length || rngFloat(rng) < 0.25) return act({ t: 'END_TURN' });
    return act(moveAction(pickMove(s, moves, rng, style)));
  }

  // main phase
  if (s.turn.lastChance) {
    const saved = tryCards(s, actor, rng);
    if (saved && !saved.result.state.turn.lastChance) return saved;
    return act({ t: 'END_LAST_CHANCE' });
  }
  if (style === 'cards' && s.config.cards) {
    if (s.players[actor].redrawTokens > 0 && rngFloat(rng) < 0.15) {
      const r = act({ t: 'REDRAW' });
      if (r) return r;
    }
    if (rngFloat(rng) < cardRate) {
      const r = tryCards(s, actor, rng);
      if (r) return r;
    }
  }
  const moves = legalMovesFor(s, actor);
  if (moves.length) return act(moveAction(pickMove(s, moves, rng, style)));
  return null;
}

export function cardName(id: string): string {
  return cardDef(id.replace('*', ''))?.name ?? id;
}
