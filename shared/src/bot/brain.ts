/**
 * The bot's decisions (M9): one Action per call for the side the bot plays, made on a state it is
 * allowed to see (`botView`: hidden cards stay hidden, a fresh RNG it can't predict). Chess
 * moves come from the alpha-beta search; cards, wheel choices, prompts and Last Chance are
 * decided by playing each option out with the real reducer and searching the result.
 */
import {
  PROMPTS,
  activateBlockReason,
  actorOf,
  apply,
  canDiscardSet,
  cardDef,
  enumerateSequences,
  handCapacity,
  legalMovesFor,
  otherSide,
  phaseOf,
  playBlockReason,
  playCtx,
  projectFor,
  promptCtx,
  rngFloat,
  rngFromSeed,
  rngInt,
  viewToState,
  moveAction,
  type Action,
  type CardDef,
  type GameState,
  type Move,
  type Pick,
  type Rarity,
  type RngState,
  type Side,
} from '../index.js';
import { HEAT_MAX, heatOf } from '../engine/mythic.js';
import { evaluate } from './eval.js';
import { botLevel, type BotLevel, type BotLevelId } from './levels.js';
import { MATE, Searcher, moveCode, type SearchLimits } from './search.js';
import { SearchPos } from './searchpos.js';

const MATE_BOUND = MATE - 1000;

export interface BotOptions {
  level: BotLevelId | BotLevel;
  /** Clock in ms (performance.now in the browser). Without it, budgets are node counts. */
  now?: () => number;
  /** Seed for the bot's own randomness (noise, sampling). */
  seed?: number;
  /** Hard cap on this decision's thinking time in ms (a Blitz clock). */
  maxMs?: number;
  /** Reuse a searcher (and its transposition table) between decisions. */
  searcher?: Searcher;
  /** Skip cards this time (retry after a card choice failed on the real game). */
  noCards?: boolean;
}

export interface BotDecision {
  action: Action;
  /** Debug summary (depth/score of the chosen move, the card value...). */
  note?: string;
}

/** Nodes per ms when a level's time budget has to become a node budget (no clock given). */
const NODES_PER_MS = 120;
/** Node cap for the fixed-depth levels (plain chess never comes near it, M10). */
const SCORE_ALL_NODES = 300_000;

/** The game as `side` may see it: opponent's hand and face-down cards hidden, unpredictable RNG. */
export function botView(s: GameState, side: Side, seed = 0): GameState {
  return prepareView(viewToState(projectFor(s, side)), seed);
}

/**
 * Make a state rebuilt from a player view (`viewToState`) fit for playing options out: an RNG of
 * the bot's own (the real seed is never known) and fresh ids above everything visible.
 */
export function prepareView(v: GameState, seed = 0): GameState {
  v.rng = rngFromSeed([seed >>> 0, v.turn.seq >>> 0, v.turn.ply >>> 0, 0x0b07]);
  let top = v.nextId;
  for (const pl of v.players) {
    for (const c of pl.hand) top = Math.max(top, c.iid + 1);
    for (const c of pl.faceDown) top = Math.max(top, c.iid + 1);
    for (const c of pl.primed) top = Math.max(top, c.iid + 1);
  }
  for (const e of v.effects) top = Math.max(top, e.id + 1);
  v.nextId = top + 1000;
  return v;
}

const RARITY_VALUE: Record<Rarity, number> = { common: 12, rare: 20, epic: 30, legendary: 45, mythic: 90 };

interface CardOption {
  action: Action;
  def: CardDef;
  quick?: number;
  value?: number;
}

/** Decide the bot's next action, or null when it has nothing to do. */
export function decide(s: GameState, side: Side, opts: BotOptions): BotDecision | null {
  return new Brain(s, side, opts).decide();
}

class Brain {
  private readonly level: BotLevel;
  private readonly rng: RngState;
  private readonly searcher: Searcher;
  private readonly now: (() => number) | undefined;
  private readonly start: number;
  private readonly cap: number;
  private readonly noCards: boolean;

  constructor(
    private readonly s: GameState,
    private readonly side: Side,
    opts: BotOptions,
  ) {
    this.level = typeof opts.level === 'string' ? botLevel(opts.level) : opts.level;
    this.rng = rngFromSeed([(opts.seed ?? 1) >>> 0, s.turn.seq >>> 0, s.turn.ply >>> 0, s.nextId >>> 0]);
    this.searcher = opts.searcher ?? new Searcher(16);
    this.now = opts.now;
    this.start = opts.now ? opts.now() : 0;
    this.cap = opts.maxMs ?? Infinity;
    this.noCards = !!opts.noCards;
  }

  decide(): BotDecision | null {
    const s = this.s;
    if (s.result) return null;
    if (s.drawOffer === otherSide(this.side))
      return { action: { t: this.acceptDraw() ? 'ACCEPT_DRAW' : 'DECLINE_DRAW' } };
    if (actorOf(s) !== this.side) return null;
    switch (phaseOf(s)) {
      case 'prompt':
        return this.prompt();
      case 'wheel':
        return this.wheel();
      case 'realm':
        return this.realm();
      case 'extra':
        return this.extra();
      case 'main':
        return s.turn.lastChance ? this.lastChance() : this.main();
      default:
        return null;
    }
  }

  // -------------------------------------------------------------------------------------------
  // time and evaluation helpers

  private elapsed(): number {
    return this.now ? this.now() - this.start : 0;
  }

  /** Out of time for optional work (card options) with `reserve` ms kept for the move. */
  private hurry(reserve: number): boolean {
    return !!this.now && this.elapsed() > Math.min(this.cap, 20_000) - reserve;
  }

  private noise(n: number): number {
    return n ? (rngFloat(this.rng) * 2 - 1) * n : 0;
  }

  /** Value of a state for the bot (centipawns), by a node-limited search from the side to move. */
  private valueOf(st: GameState, nodes: number): number {
    if (st.result)
      return st.result.winner === this.side ? MATE - 1 : st.result.winner === null ? 0 : -(MATE - 1);
    const ph = phaseOf(st);
    const stm = st.turn.side;
    const sp = SearchPos.fromState(st, 0, stm);
    let score: number;
    if (ph !== 'main' && ph !== 'extra') score = evaluate(sp);
    else score = this.searcher.search(sp, { nodes: Math.max(nodes, 50), depth: 64 }).score;
    return stm === this.side ? score : -score;
  }

  /** Quick static value (no search) for pre-sorting many options. */
  private quickValue(st: GameState): number {
    if (st.result)
      return st.result.winner === this.side ? MATE - 1 : st.result.winner === null ? 0 : -(MATE - 1);
    const sp = SearchPos.fromState(st, 0, st.turn.side);
    const e = evaluate(sp);
    return st.turn.side === this.side ? e : -e;
  }

  private tryApply(a: Action): GameState | null {
    try {
      const r = apply(this.s, this.side, a);
      return r.ok ? r.state : null;
    } catch {
      // the bot's view has blanks for hidden cards; an option that trips over one is skipped
      return null;
    }
  }

  // -------------------------------------------------------------------------------------------
  // draw offers

  private acceptDraw(): boolean {
    const v = this.valueOf(this.s, this.level.cards === 'random' ? 300 : 3000);
    if (this.level.noise >= 100) return v < -100 || rngFloat(this.rng) < 0.15;
    return v <= -150;
  }

  // -------------------------------------------------------------------------------------------
  // chess moves

  private moveBudget(): SearchLimits {
    const L = this.level;
    if (L.scoreAll) {
      // A move more than twice the noise below the best is never picked. The node cap and the
      // thinking time (the clock, or 12 s without one) keep a crowded board (several No Limits
      // dashing) from stalling the bot: it then plays from the last depth it finished.
      const b: SearchLimits = {
        depth: L.depth,
        scoreAll: true,
        scoreMargin: 2 * L.noise,
        nodes: SCORE_ALL_NODES,
      };
      if (!this.now || this.cap === Infinity) return b;
      return { ...b, timeMs: Math.max(150, this.cap - this.elapsed() - 400), now: this.now };
    }
    const left = Math.max(150, Math.min(L.timeMs, this.cap - this.elapsed() - 400));
    if (this.now) return { depth: L.depth, timeMs: left, now: this.now };
    return { depth: L.depth, nodes: left * NODES_PER_MS };
  }

  /** Choose among `moves` (the engine's legal list) on `board` with the level's search. */
  private chooseMove(moves: Move[], board: number): { move: Move; note: string } {
    const L = this.level;
    if (moves.length === 1) return { move: moves[0]!, note: 'only move' };
    if (L.blunder && rngFloat(this.rng) < L.blunder)
      return { move: moves[rngInt(this.rng, moves.length)]!, note: 'random' };
    const legal = new Set(moves.map(moveCode));
    const stm = board === 0 ? this.s.turn.side : this.s.realm!.toMove;
    const sp = SearchPos.fromState(this.s, board, stm);
    const r = this.searcher.search(sp, { ...this.moveBudget(), rootFilter: (m) => legal.has(moveCode(m)) });
    let pick = r.best;
    if (L.scoreAll && L.noise > 0 && r.root.length && !(r.score > MATE_BOUND && L.noise < 200)) {
      let best = -Infinity;
      for (const rm of r.root) {
        const v = rm.score + this.noise(L.noise);
        if (v > best) {
          best = v;
          pick = rm.move;
        }
      }
    }
    const code = pick ? moveCode(pick) : -1;
    const move = moves.find((m) => moveCode(m) === code) ?? moves[0]!;
    return { move, note: `depth ${r.depth}, score ${r.score}, ${r.nodes} nodes` };
  }

  /**
   * No Limits (M10): a dash at `HEAT_MAX` heat would burn it out (the opponent runs it for two
   * turns), so a red-hot one sits still, and cools, whenever anything else can move. A second
   * dash in a turn it already dashed adds no heat.
   */
  private cool(moves: Move[]): Move[] {
    const own = this.s.turn.ownTurn[this.side];
    const hot = this.s.pieces.filter((p) => {
      if (p.type !== 'L' || p.color !== this.side || p.ctrl !== this.side) return false;
      const h = heatOf(p);
      return h.heat >= HEAT_MAX && h.turn !== own;
    });
    if (!hot.length) return moves;
    const rest = moves.filter((m) => !hot.some((p) => p.id === m.pid));
    return rest.length ? rest : moves;
  }

  private main(): BotDecision | null {
    const s = this.s;
    const moves = this.cool(legalMovesFor(s, this.side));
    if (s.config.cards && !this.noCards) {
      const r = this.redraw() ?? this.discardOld() ?? this.cards();
      if (r) return r;
    }
    if (!moves.length) return null;
    const { move, note } = this.chooseMove(moves, 0);
    return { action: moveAction(move), note };
  }

  private extra(): BotDecision {
    const moves = this.cool(legalMovesFor(this.s, this.side));
    if (!moves.length) return { action: { t: 'END_TURN' } };
    const { move, note } = this.chooseMove(moves, 0);
    return { action: moveAction(move), note: `extra: ${note}` };
  }

  private realm(): BotDecision | null {
    const moves = legalMovesFor(this.s, this.side);
    if (!moves.length) return null;
    const { move, note } = this.chooseMove(moves, this.s.realm!.board);
    return { action: { t: 'REALM_MOVE', from: move.from, to: move.to }, note: `realm: ${note}` };
  }

  // -------------------------------------------------------------------------------------------
  // cards

  private cardValue(id: string): number {
    const def = cardDef(id);
    return def ? RARITY_VALUE[def.rarity] : 0;
  }

  /** Every playable card / primed activation with its target sequences (sampled). */
  private cardOptions(perCard: number): CardOption[] {
    const s = this.s;
    const side = this.side;
    const pl = s.players[side];
    const out: CardOption[] = [];
    const add = (
      def: CardDef,
      iid: number,
      specs: CardDef['targets'],
      kind: 'PLAY_CARD' | 'ACTIVATE_PRIMED',
    ) => {
      let seqs: Pick[][];
      try {
        seqs = specs.length ? enumerateSequences(playCtx(s, side, def, iid), specs, 96) : [[]];
      } catch {
        return;
      }
      // sample without replacement
      for (let n = 0; n < perCard && seqs.length; n++) {
        const picks = seqs.splice(rngInt(this.rng, seqs.length), 1)[0]!;
        out.push({ action: { t: kind, iid, picks }, def });
      }
    };
    for (const c of pl.hand) {
      if (playBlockReason(s, side, c.iid) !== null) continue;
      const def = cardDef(c.id);
      if (def) add(def, c.iid, def.targets, 'PLAY_CARD');
    }
    for (const pr of pl.primed) {
      if (activateBlockReason(s, side, pr.iid) !== null) continue;
      const def = cardDef(pr.id);
      if (def?.primed) add(def, pr.iid, def.primed.targets, 'ACTIVATE_PRIMED');
    }
    return out;
  }

  /** What holding on to a card is worth (playing it must beat this). */
  private keepCost(def: CardDef, activation: boolean): number {
    if (activation) return 0; // already paid for when it was primed
    if (def.rarity === 'mythic') return -60; // never sit on a Mythic
    const pl = this.s.players[this.side];
    const full = pl.hand.length >= handCapacity(this.s, this.side);
    return RARITY_VALUE[def.rarity] * (full ? 0.4 : 1);
  }

  /** Value a card brings later that the search can't see yet (a set Trap, a primed Ritual...). */
  private laterValue(def: CardDef, activation: boolean): number {
    if (activation) return 0;
    switch (def.placement) {
      case 'set':
        return def.cls === 'counter' ? 40 : 32;
      case 'primed':
        return 28;
      case 'persistent':
        return 10;
      default:
        return 0;
    }
  }

  private cards(): BotDecision | null {
    const L = this.level;
    if (L.cards === 'random') {
      if (rngFloat(this.rng) >= L.cardRate) return null;
      const opts = this.cardOptions(1);
      while (opts.length) {
        const o = opts.splice(rngInt(this.rng, opts.length), 1)[0]!;
        if (this.tryApply(o.action)) return { action: o.action, note: `card ${o.def.id} (random)` };
      }
      return null;
    }
    const nCards = this.s.players[this.side].hand.length + this.s.players[this.side].primed.length;
    if (!nCards) return null;
    const perCard = Math.max(6, Math.ceil((L.cardOptions * 3) / nCards));
    const options = this.cardOptions(perCard);
    if (!options.length) return null;
    // stage 1: play every option out and score it statically
    const states = new Map<CardOption, GameState>();
    for (const o of options) {
      if (this.hurry(L.timeMs + 500)) break;
      const st = this.tryApply(o.action);
      if (!st) continue;
      states.set(o, st);
      o.quick = this.quickValue(st);
    }
    const viable = options.filter((o) => states.has(o));
    if (!viable.length) return null;
    viable.sort((a, b) => b.quick! - a.quick!);
    // stage 2: search the most promising ones (and the same search without a card)
    const base = this.valueOf(this.s, L.cardNodes);
    let best: CardOption | null = null;
    let bestGain = 8;
    for (const o of viable.slice(0, L.cardOptions)) {
      if (this.hurry(L.timeMs + 300)) break;
      const activation = o.action.t === 'ACTIVATE_PRIMED';
      o.value = this.valueOf(states.get(o)!, L.cardNodes);
      const gain =
        o.value -
        base -
        this.keepCost(o.def, activation) +
        this.laterValue(o.def, activation) +
        this.noise(L.cardNoise);
      if (gain > bestGain) {
        bestGain = gain;
        best = o;
      }
    }
    if (!best) return null;
    return {
      action: best.action,
      note: `card ${best.def.id}: ${base} -> ${best.value} (gain ${bestGain | 0})`,
    };
  }

  /** Spend a Redraw token when the hand is worth less than a fresh one. */
  private redraw(): BotDecision | null {
    const s = this.s;
    const pl = s.players[this.side];
    if (pl.redrawTokens < 1 || this.level.cards === 'random') return null;
    const cap = handCapacity(s, this.side);
    const kept = pl.hand.filter((c) => c.keep).length;
    const current = pl.hand.reduce((v, c) => v + this.cardValue(c.id), 0);
    const fresh =
      (cap - kept) * 19 + pl.hand.filter((c) => c.keep).reduce((v, c) => v + this.cardValue(c.id), 0);
    if (fresh < current + 15) return null;
    return this.tryApply({ t: 'REDRAW' }) ? { action: { t: 'REDRAW' }, note: 'redraw' } : null;
  }

  /** Clear the oldest Trap/Counter when the table is full and another one waits in hand. */
  private discardOld(): BotDecision | null {
    const s = this.s;
    const pl = s.players[this.side];
    if (this.level.cards === 'random' || pl.faceDown.length < s.config.faceDownMax) return null;
    if (!pl.hand.some((c) => cardDef(c.id)?.placement === 'set')) return null;
    const old = pl.faceDown.find((fd) => canDiscardSet(s, this.side, fd));
    if (!old) return null;
    const a: Action = { t: 'DISCARD_SET', iid: old.iid };
    return this.tryApply(a) ? { action: a, note: 'discard old set card' } : null;
  }

  // -------------------------------------------------------------------------------------------
  // wheel, prompts, Last Chance

  private wheel(): BotDecision {
    const s = this.s;
    const pl = s.players[this.side];
    const pw = pl.pendingWheel[0]!;
    const v = this.cardValue(pw.card.id);
    if (pw.canReroll && v < 15 && this.level.cards !== 'random')
      return { action: { t: 'WHEEL_CHOICE', choice: 'reroll' }, note: 'reroll a Common' };
    if (pl.hand.length < handCapacity(s, this.side)) return { action: { t: 'WHEEL_CHOICE', choice: 'take' } };
    const swappable = pl.hand.filter((c) => !c.keep);
    let worst = swappable[0];
    for (const c of swappable) if (this.cardValue(c.id) < this.cardValue(worst!.id)) worst = c;
    if (
      worst &&
      (v > this.cardValue(worst.id) + 3 || (this.level.cards === 'random' && rngFloat(this.rng) < 0.5))
    )
      return { action: { t: 'WHEEL_CHOICE', choice: 'swap', swap: worst.iid }, note: `swap ${worst.id}` };
    return { action: { t: 'WHEEL_CHOICE', choice: 'decline' } };
  }

  private prompt(): BotDecision {
    const s = this.s;
    const p = s.prompt!;
    const decline: Action = { t: 'PROMPT_RESPONSE', picks: null };
    const h = PROMPTS[p.k];
    const ctx = h ? promptCtx(s, this.side) : null;
    if (!h || !ctx) return { action: decline };
    let seqs: Pick[][];
    try {
      seqs = enumerateSequences(ctx, h.targets(s, this.side, p.d), 48);
    } catch {
      seqs = [];
    }
    if (this.level.cards === 'random') {
      const picks = seqs.length ? seqs[rngInt(this.rng, seqs.length)]! : null;
      const a: Action = { t: 'PROMPT_RESPONSE', picks };
      return { action: picks && this.tryApply(a) ? a : decline };
    }
    let best: Action = decline;
    let bestV = -Infinity;
    const nodes = Math.max(100, this.level.cardNodes >> 1);
    for (const picks of [null, ...seqs.slice(0, 24)]) {
      const a: Action = { t: 'PROMPT_RESPONSE', picks };
      const st = this.tryApply(a);
      if (!st) continue;
      const v = this.valueOf(st, nodes) + this.noise(this.level.cardNoise);
      if (v > bestV) {
        bestV = v;
        best = a;
      }
    }
    return { action: best, note: `prompt ${p.k}` };
  }

  private lastChance(): BotDecision {
    const opp = otherSide(this.side);
    let best: CardOption | null = null;
    let bestV = -Infinity;
    for (const o of this.cardOptions(24)) {
      const st = this.tryApply(o.action);
      if (!st || st.turn.lastChance || st.result?.winner === opp) continue;
      const v = this.valueOf(st, Math.max(200, this.level.cardNodes >> 1));
      if (v > bestV) {
        bestV = v;
        best = o;
      }
    }
    if (best) return { action: best.action, note: `last chance: ${best.def.id}` };
    return { action: { t: 'END_LAST_CHANCE' } };
  }
}
