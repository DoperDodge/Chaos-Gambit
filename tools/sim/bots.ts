/**
 * Dev-only bots (§12): `random`, `greedy-capture`, `card-aware`. They act for whoever must act
 * (main move, extra move, wheel choice, prompt, realm move, Last Chance), always through the real
 * reducer, so every action they take is a legal one.
 *
 * Styles: `random` / `greedy` move only; `cards` = card-aware with greedy moves (the fuzz tests);
 * `smart` = card-aware with a 1-ply chess sense (mate in one, safe captures, does not hang the
 * piece it moves, avoids stalemating) and `chess` = the same moves without playing cards. The
 * balance simulator uses `smart`: greedy bots trade everything down to bare kings and draw.
 */
import {
  PIECE_VALUE,
  PROMPTS,
  actorOf,
  activateBlockReason,
  apply,
  attackersOf,
  buildPosition,
  canDiscardSet,
  cardDef,
  getPiece,
  hasLegal,
  inCheck,
  isAttacked,
  legalMovesFor,
  makeMove,
  mustCard,
  phaseOf,
  playBlockReason,
  playCtx,
  randomSequence,
  rngFloat,
  rngInt,
  rngPick,
  unmakeMove,
  type Action,
  type ApplyResult,
  type GameState,
  type Move,
  type PPiece,
  type Position,
  type RngState,
  type Side,
} from '../../shared/src/index.js';

export type BotStyle = 'random' | 'greedy' | 'cards' | 'smart' | 'chess';

/** Styles that play cards in their main phase. */
const CARD_STYLES: readonly BotStyle[] = ['cards', 'smart'];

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

const val = (p: PPiece) => (p.type === 'K' ? 0 : PIECE_VALUE[p.type]);

/** What `side` stands to lose on `sq` (1-ply: undefended = all of it, defended = the trade). */
function threat(pos: Position, p: PPiece, side: Side): number {
  if (p.type === 'K' || !isAttacked(pos, p.sq, side)) return 0;
  const opp: Side = side === 0 ? 1 : 0;
  const cheapest = Math.min(...attackersOf(pos, p.sq, side).map((a) => (a.type === 'K' ? 100 : val(a))));
  return isAttacked(pos, p.sq, opp) ? Math.max(0, val(p) - cheapest) : val(p);
}

/** 1-ply move choice on the chess geometry (cards' movement rules included, permissions not). */
function smartMove(s: GameState, side: Side, moves: Move[], rng: RngState, board: number): Move {
  const pos = buildPosition(s, board);
  const opp: Side = side === 0 ? 1 : 0;
  let material = 0;
  for (const p of pos.pieces) if (p.sq >= 0) material += (p.color === side ? 1 : -1) * val(p);
  let best = moves[0]!;
  let bestScore = -Infinity;
  for (const m of moves) {
    const mover = pos.cells[m.from];
    if (!mover || mover.ctrl !== side) continue;
    let score = 0;
    const victim = m.cap !== undefined ? pos.cells[m.capSq ?? m.to] : null;
    if (victim) score += victim.color === side ? -val(victim) : val(victim);
    if (m.promo) score += PIECE_VALUE[m.promo] - 1;
    const before = threat(pos, mover, side);
    const u = makeMove(pos, m);
    if (!hasLegal(pos, opp)) {
      // Mate on the board (the engine may still grant a Last Chance) or stalemate.
      score += inCheck(pos, opp) ? 1000 : material > 2 ? -40 : 2;
    } else {
      if (inCheck(pos, opp)) score += 0.35;
      score += before - threat(pos, mover, side);
      if (mover.type === 'P') score += 0.04;
    }
    unmakeMove(pos, m, u);
    score += rngFloat(rng) * 0.3;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

function pickMove(s: GameState, moves: Move[], rng: RngState, style: BotStyle, side?: Side, board = 0): Move {
  if ((style === 'smart' || style === 'chess') && side !== undefined)
    return smartMove(s, side, moves, rng, board);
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
    const m = pickMove(s, moves, rng, style === 'random' ? 'random' : style, actor, s.realm!.board);
    return act({ t: 'REALM_MOVE', from: m.from, to: m.to });
  }

  if (ph === 'extra') {
    const moves = legalMovesFor(s, actor);
    if (!moves.length || rngFloat(rng) < 0.25) return act({ t: 'END_TURN' });
    return act(moveAction(pickMove(s, moves, rng, style, actor)));
  }

  // main phase
  if (s.turn.lastChance) {
    const saved = tryCards(s, actor, rng);
    if (saved && !saved.result.state.turn.lastChance) return saved;
    return act({ t: 'END_LAST_CHANCE' });
  }
  if (CARD_STYLES.includes(style) && s.config.cards) {
    if (s.players[actor].redrawTokens > 0 && rngFloat(rng) < 0.15) {
      const r = act({ t: 'REDRAW' });
      if (r) return r;
    }
    // Clear an old Trap/Counter off the table now and then (more often when the table is full and
    // another set card waits in hand).
    const pl = s.players[actor];
    const old = pl.faceDown.find((fd) => canDiscardSet(s, actor, fd));
    if (old) {
      const full =
        pl.faceDown.length >= s.config.faceDownMax &&
        pl.hand.some((c) => mustCard(c.id).placement === 'set');
      if (rngFloat(rng) < (full ? 0.5 : 0.04)) {
        const r = act({ t: 'DISCARD_SET', iid: old.iid });
        if (r) return r;
      }
    }
    if (rngFloat(rng) < cardRate) {
      const r = tryCards(s, actor, rng);
      if (r) return r;
    }
  }
  const moves = legalMovesFor(s, actor);
  if (moves.length) return act(moveAction(pickMove(s, moves, rng, style, actor)));
  return null;
}

export function cardName(id: string): string {
  return cardDef(id.replace('*', ''))?.name ?? id;
}
