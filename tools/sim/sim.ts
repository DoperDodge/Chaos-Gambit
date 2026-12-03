/**
 * Bot simulator (§12, M7): plays bot games through the real reducer, checks the invariants after
 * every action and gathers the balance numbers for `reports/balance.md`.
 *
 * Each game is seeded from (seed, game index) alone, so a run gives the same totals however its
 * games are split across workers.
 */
import {
  checkInvariants,
  createGame,
  makeConfig,
  rngFromSeed,
  seedFromInt,
  type GameState,
  type Rarity,
  type Side,
} from '../../shared/src/index.js';
import { botStep, type BotStyle } from './bots.js';

export type Matchup = 'cards' | 'cards-vs-chess';

export interface SimOptions {
  games: number;
  seed: number;
  /** This worker's share of game indexes: [from, to). Default: all of them. */
  from?: number;
  to?: number;
  /** Stall guard: a game still running after this many actions counts as stalled. */
  maxActions?: number;
  /** Chance a card-aware bot tries to play a card before moving. */
  cardRate?: number;
  /** `cards`: card-aware vs card-aware. `cards-vs-chess`: card-aware vs the same bot without cards (colours alternate). */
  matchup?: Matchup;
  mode?: 'normal' | 'chaos' | 'blitz';
  /** Called every `progressEvery` finished games (for the CLI's progress line). */
  onProgress?: (done: number) => void;
  progressEvery?: number;
}

export interface CardStat {
  /** Times a player received it (wheel, swap, redraw, grants, steals...). */
  gained: number;
  /** Times it was played from hand (setting it face-down counts; primed activations do not). */
  played: number;
  fizzled: number;
  cancelled: number;
  /** Side-games in which it was played at least once, and the sum of those sides' scores. */
  n: number;
  score: number;
  /** Side-games in which it was received but never played, and their score sum. */
  heldN: number;
  heldScore: number;
}

export interface SimStats {
  games: number;
  actions: number;
  crashes: { game: number; error: string }[];
  violations: { game: number; action: number; what: string }[];
  /** Games where nobody could act. */
  stuck: number;
  /** Games still running at `maxActions`. */
  stalled: number;
  results: Record<string, number>;
  /** White wins, Black wins, draws (stalled games count as draws). */
  winners: [number, number, number];
  /** Per finished game. */
  plies: number[];
  turns: number[];
  /** Side-games scored (2 per game that did not crash) and their score sum (1 per game). */
  sideGames: number;
  scoreSum: number;
  lastChance: LastChanceStats;
  cardsPlayed: number;
  activations: number;
  redraws: number;
  /** Player turns (TURN_STARTED events) and those in which the player played a card. */
  playerTurns: number;
  turnsWithCard: number;
  cards: Record<string, CardStat>;
  /** Results by bot style (matters for `cards-vs-chess`). */
  styles: Record<string, StyleStat>;
  wheel: WheelStats;
}

export interface StyleStat {
  n: number;
  score: number;
  w: number;
  d: number;
  l: number;
}

export interface LastChanceStats {
  /** Times a player got a Last Chance, by kind. */
  mate: number;
  stalemate: number;
  /** Games with at least one. */
  games: number;
  /** Rescued (a card got them out), given up / lost (the game ended there). */
  rescued: number;
  lost: number;
  /** Actions taken while a Last Chance was open. */
  actions: number;
}

export interface WheelStats {
  /** Normal spins with no wheel modifier active (Lucky Charm, Clover, ...). */
  clean: number;
  observed: Record<Rarity, number>;
  /** Clean spins taken with pity active, and how many of them landed Epic+. */
  pitySpins: number;
  pityHits: number;
  /** Normal spins under a modifier, rerolls, and special (card) wheels. */
  modified: number;
  rerolls: number;
  special: number;
  /** Mythic cards dealt by any spin (M9: the target is about one per player per 15 games). */
  mythic: number;
}

export const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];
const zero = (): Record<Rarity, number> => ({ common: 0, rare: 0, epic: 0, legendary: 0, mythic: 0 });
/** Epic or better: resets the pity counter (Mythic included, M9). */
const epicPlus = (r: Rarity) => r === 'epic' || r === 'legendary' || r === 'mythic';
const WHEEL_MODS = new Set(['wheelRareBoost', 'wheelCommonReroll', 'wheelMinRare']);

export function emptyStats(): SimStats {
  return {
    games: 0,
    actions: 0,
    crashes: [],
    violations: [],
    stuck: 0,
    stalled: 0,
    results: {},
    winners: [0, 0, 0],
    plies: [],
    turns: [],
    sideGames: 0,
    scoreSum: 0,
    lastChance: { mate: 0, stalemate: 0, games: 0, rescued: 0, lost: 0, actions: 0 },
    cardsPlayed: 0,
    activations: 0,
    redraws: 0,
    playerTurns: 0,
    turnsWithCard: 0,
    cards: {},
    styles: {},
    wheel: {
      clean: 0,
      observed: zero(),
      pitySpins: 0,
      pityHits: 0,
      modified: 0,
      rerolls: 0,
      special: 0,
      mythic: 0,
    },
  };
}

function card(st: SimStats, id: string): CardStat {
  return (st.cards[id] ??= {
    gained: 0,
    played: 0,
    fizzled: 0,
    cancelled: 0,
    n: 0,
    score: 0,
    heldN: 0,
    heldScore: 0,
  });
}

/** Probability of each rarity on a normal spin (configured weights, doubled Epic+ under pity). */
export function spinOdds(s: Pick<GameState, 'config'>, pity: boolean): Record<Rarity, number> {
  const w = { ...s.config.wheelWeights, mythic: s.config.wheelWeights.mythic ?? 0 };
  if (pity) {
    w.epic *= 2;
    w.legendary *= 2;
  }
  if (s.config.disableLegendary) w.legendary = 0;
  if (s.config.disableMythic) w.mythic = 0;
  const tot = RARITIES.reduce((a, r) => a + w[r], 0);
  const out = zero();
  for (const r of RARITIES) out[r] = w[r] / tot;
  return out;
}

/** Expected rarity counts for the counted spins, given how many were taken under pity (exact). */
export function expectedCounts(w: WheelStats, s: Pick<GameState, 'config'>): Record<Rarity, number> {
  const base = spinOdds(s, false);
  const boosted = spinOdds(s, true);
  const out = zero();
  for (const r of RARITIES) out[r] = (w.clean - w.pitySpins) * base[r] + w.pitySpins * boosted[r];
  return out;
}

/**
 * Long-run rarity shares of the normal wheel with pity (a Markov chain on the spins-since-Epic
 * counter), and the share of spins taken under pity.
 */
export function stationaryOdds(s: Pick<GameState, 'config'>): { odds: Record<Rarity, number>; pity: number } {
  const base = spinOdds(s, false);
  const boosted = spinOdds(s, true);
  const p = base.epic + base.legendary + base.mythic;
  const q = boosted.epic + boosted.legendary + boosted.mythic;
  const k = s.config.pityAfter;
  // pi_i = pi_0 (1-p)^i for i < k; the pity state holds pi_0 (1-p)^k / q.
  let below = 0;
  for (let i = 0; i < k; i++) below += (1 - p) ** i;
  const pityMass = (1 - p) ** k / q;
  const pi0 = 1 / (below + pityMass);
  const pity = pityMass * pi0;
  const odds = zero();
  for (const r of RARITIES) odds[r] = (1 - pity) * base[r] + pity * boosted[r];
  return { odds, pity };
}

function stylesFor(m: Matchup, g: number): [BotStyle, BotStyle] {
  if (m === 'cards') return ['smart', 'smart'];
  return g % 2 === 0 ? ['smart', 'chess'] : ['chess', 'smart'];
}

/** Play one game and fold it into `st`. */
function playGame(st: SimStats, g: number, o: SimOptions): void {
  const seed = o.seed;
  const styles = stylesFor(o.matchup ?? 'cards', g);
  let s = createGame(makeConfig(o.mode ?? 'normal'), seedFromInt(seed * 7919 + g));
  const rng = rngFromSeed(seedFromInt(seed * 104729 + g + 1));
  const max = o.maxActions ?? 2000;
  const playedBy: [Set<string>, Set<string>] = [new Set(), new Set()];
  const gainedBy: [Set<string>, Set<string>] = [new Set(), new Set()];
  let inLC = false;
  let hadLC = false;
  let cardThisTurn = false;
  let i = 0;
  for (; i < max && !s.result; i++) {
    const before = s;
    if (before.turn.lastChance) st.lastChance.actions++;
    const step = botStep(s, rng, styles, o.cardRate ?? 0.4);
    if (!step) {
      st.stuck++;
      st.violations.push({ game: g, action: i, what: 'nobody can act' });
      break;
    }
    s = step.result.state;
    st.actions++;
    if (step.action.t === 'REDRAW') st.redraws++;
    if (step.card) {
      if (step.card.endsWith('*')) st.activations++;
      else {
        st.cardsPlayed++;
        card(st, step.card).played++;
        playedBy[step.actor].add(step.card);
        cardThisTurn = true;
      }
    }
    // Pity is tracked spin by spin from each player's counter before the action.
    const counter: [number, number] = [before.players[0].spinsSinceEpic, before.players[1].spinsSinceEpic];
    const modded = [0, 1].map((x) => before.players[x]!.st.some((ps) => WHEEL_MODS.has(ps.k)));
    for (const { ev } of step.result.events) {
      switch (ev.t) {
        case 'TURN_STARTED':
          st.playerTurns++;
          if (cardThisTurn) st.turnsWithCard++;
          cardThisTurn = false;
          break;
        case 'CARD_GAINED':
          if (ev.card) {
            card(st, ev.card).gained++;
            gainedBy[ev.side].add(ev.card);
          }
          break;
        case 'CARD_FIZZLED':
          card(st, ev.card).fizzled++;
          break;
        case 'CARD_CANCELLED':
          card(st, ev.card).cancelled++;
          break;
        case 'LAST_CHANCE':
          st.lastChance[ev.kind]++;
          inLC = true;
          hadLC = true;
          break;
        case 'LAST_CHANCE_CLEARED':
          st.lastChance.rescued++;
          inLC = false;
          break;
        case 'GAME_OVER':
          if (inLC) st.lastChance.lost++;
          inLC = false;
          break;
        case 'WHEEL_SPUN': {
          const w = st.wheel;
          if (ev.rarity === 'mythic') w.mythic++;
          if (ev.reroll) w.rerolls++;
          else if (ev.wheel !== 'normal') w.special++;
          else {
            const side = ev.side;
            const pity = counter[side] >= s.config.pityAfter;
            if (modded[side]) w.modified++;
            else {
              w.clean++;
              w.observed[ev.rarity]++;
              if (pity) {
                w.pitySpins++;
                if (epicPlus(ev.rarity)) w.pityHits++;
              }
            }
            counter[side] = epicPlus(ev.rarity) ? 0 : counter[side] + 1;
          }
          break;
        }
        default:
          break;
      }
    }
    const inv = checkInvariants(s);
    if (inv.length && st.violations.length < 50)
      st.violations.push({ game: g, action: i, what: `${JSON.stringify(step.action)}: ${inv.join('; ')}` });
  }
  if (cardThisTurn) st.turnsWithCard++;
  if (hadLC) st.lastChance.games++;
  if (!s.result && i >= max) st.stalled++;
  const res = s.result;
  st.results[res ? res.reason : 'stalled'] = (st.results[res ? res.reason : 'stalled'] ?? 0) + 1;
  const winner = res?.winner ?? null;
  st.winners[winner === null ? 2 : winner]++;
  st.plies.push(s.turn.ply);
  st.turns.push(s.turn.seq);
  for (const side of [0, 1] as Side[]) {
    const score = winner === null ? 0.5 : winner === side ? 1 : 0;
    st.sideGames++;
    st.scoreSum += score;
    const ss = (st.styles[styles[side]] ??= { n: 0, score: 0, w: 0, d: 0, l: 0 });
    ss.n++;
    ss.score += score;
    if (score === 1) ss.w++;
    else if (score === 0) ss.l++;
    else ss.d++;
    for (const id of playedBy[side]) {
      const c = card(st, id);
      c.n++;
      c.score += score;
    }
    for (const id of gainedBy[side]) {
      if (playedBy[side].has(id)) continue;
      const c = card(st, id);
      c.heldN++;
      c.heldScore += score;
    }
  }
  st.games++;
}

export function runSim(o: SimOptions): SimStats {
  const st = emptyStats();
  const from = o.from ?? 0;
  const to = o.to ?? o.games;
  const every = o.progressEvery ?? 50;
  for (let g = from; g < to; g++) {
    try {
      playGame(st, g, o);
    } catch (e) {
      const err = e as Error;
      st.crashes.push({ game: g, error: err.stack?.split('\n').slice(0, 4).join(' | ') ?? String(e) });
      st.games++;
    }
    if (o.onProgress && (g - from + 1) % every === 0) o.onProgress(g - from + 1);
  }
  return st;
}

/** Fold worker results together (in worker order, so the merged lists are in game order). */
export function mergeStats(parts: SimStats[]): SimStats {
  const st = emptyStats();
  for (const p of parts) {
    st.games += p.games;
    st.actions += p.actions;
    st.crashes.push(...p.crashes);
    st.violations.push(...p.violations);
    st.stuck += p.stuck;
    st.stalled += p.stalled;
    for (const [k, v] of Object.entries(p.results)) st.results[k] = (st.results[k] ?? 0) + v;
    for (let i = 0; i < 3; i++) st.winners[i] = st.winners[i]! + p.winners[i]!;
    st.plies.push(...p.plies);
    st.turns.push(...p.turns);
    st.sideGames += p.sideGames;
    st.scoreSum += p.scoreSum;
    const lc = st.lastChance;
    for (const k of Object.keys(lc) as (keyof LastChanceStats)[]) lc[k] += p.lastChance[k];
    st.cardsPlayed += p.cardsPlayed;
    st.activations += p.activations;
    st.redraws += p.redraws;
    st.playerTurns += p.playerTurns;
    st.turnsWithCard += p.turnsWithCard;
    for (const [id, c] of Object.entries(p.cards)) {
      const m = card(st, id);
      for (const k of Object.keys(m) as (keyof CardStat)[]) m[k] += c[k];
    }
    for (const [k, v] of Object.entries(p.styles)) {
      const m = (st.styles[k] ??= { n: 0, score: 0, w: 0, d: 0, l: 0 });
      for (const f of ['n', 'score', 'w', 'd', 'l'] as const) m[f] += v[f];
    }
    const w = st.wheel;
    const pw = p.wheel;
    w.clean += pw.clean;
    w.pitySpins += pw.pitySpins;
    w.pityHits += pw.pityHits;
    w.modified += pw.modified;
    w.rerolls += pw.rerolls;
    w.special += pw.special;
    w.mythic += pw.mythic;
    for (const r of RARITIES) w.observed[r] += pw.observed[r];
  }
  return st;
}
