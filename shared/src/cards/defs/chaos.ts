/** CHAOS (32): dice, wheels and luck. All randomness goes through the seeded game RNG. */
import { getPiece, neighbours } from '../../engine/board.js';
import { EventLog } from '../../engine/events.js';
import { registerEffectKind } from '../../engine/kinds.js';
import { buildPosition, inCheck } from '../../engine/movegen.js';
import { createEffect, setEffectSquares } from '../../engine/ops/effects.js';
import {
  destroyPiece,
  displace,
  emptyInFirstRanks,
  setController,
  spawnPiece,
  standable,
  swapPieces,
  transform,
} from '../../engine/ops/pieces.js';
import {
  addPlayerStatus,
  getPlayerStatus,
  grantExtraMove,
  grantExtraTurn,
  removePlayerStatus,
} from '../../engine/ops/player.js';
import { addStatus } from '../../engine/ops/status.js';
import type { Ctx } from '../../engine/registry.js';
import { rngFloat, rngInt, rngPick, rngSample, rngShuffle } from '../../engine/rng.js';
import { cloneState } from '../../engine/state.js';
import { TF } from '../../engine/terrain.js';
import type { GameState, Piece, PieceType, Side } from '../../engine/types.js';
import { otherSide } from '../../engine/types.js';
import { allCards, defineCard, mustCard } from '../catalog.js';
import { openPrompt, playCtx, registerPrompt, RESOLVE_WRAPPERS, resolveAs, tryRun } from '../play.js';
import { findSequence, randomSequence } from '../targets.js';
import type { CardDef, ResolveCtx } from '../types.js';
import { addWheelCharges, discardCard, freeCard, handCapacity, spinWheel } from '../wheel.js';
import {
  adj,
  anim,
  boardPieces,
  cardAt,
  choiceAt,
  enemyPieces,
  fwd,
  isPawn,
  lineAt,
  ownPieces,
  pc,
  rankShift,
  relRank,
  T,
  typeAt,
  W,
} from './helpers.js';

const narrate = (rc: { ctx: Ctx; me: Side }, text: string) =>
  rc.ctx.log.emit({ t: 'NARRATION', text, side: rc.me });
const status = (rc: ResolveCtx, p: Piece, k: Parameters<typeof addStatus>[2], n: number, tick?: 'turn') =>
  void addStatus(rc.ctx, p, k, { n, by: rc.me, src: rc.src, ...(tick ? { tick } : {}) });
const kill = (ctx: Ctx, p: Piece, src: string) => void destroyPiece(ctx, p, 'card', { src });
const shielded = (p: Piece) => p.st.some((st) => st.k === 'shielded' || st.k === 'sanctum');
const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** Square `n` steps from `sq` in direction (df, dr), or -1 off the board. */
function stepFrom(s: GameState, sq: number, df: number, dr: number, n: number): number {
  const w = W(s);
  const h = s.boards[0]!.h;
  const f = (sq % w) + df * n;
  const r = Math.floor(sq / w) + dr * n;
  return f < 0 || r < 0 || f >= w || r >= h ? -1 : r * w + f;
}

/** Random legal 1-square nudge for `p` (any of 8 directions onto a standable empty square). */
function nudge(ctx: Ctx, p: Piece, src: string): boolean {
  const ok = standable(ctx, 0);
  const opts = adj(ctx.s, p.sq).filter((q) => ok(q));
  if (!opts.length) return false;
  displace(ctx, p, rngPick(ctx.s.rng, opts), 'push', src);
  return true;
}

const kingsSafe = (s: GameState) => !inCheck(buildPosition(s, 0), 0) && !inCheck(buildPosition(s, 0), 1);

// =============================================================================== COMMON (14)

// CHS-C01 Coin Flip
defineCard({
  id: 'CHS-C01',
  icon: '🪙',
  placement: 'instant',
  long: 'Heads: that piece may make an extra non-capturing move this turn (after your move). Tails: it is Frozen 1.',
  targets: [T.own(undefined, { prompt: 'Choose the piece you bet on.' })],
  resolve(rc, picks) {
    const p = pc(rc, picks, 0);
    if (rngInt(rc.s.rng, 2) === 0) {
      narrate(rc, 'Coin Flip: heads');
      grantExtraMove(rc.ctx, rc.me, { piece: p.id, noCapture: true, src: rc.src });
    } else {
      narrate(rc, 'Coin Flip: tails');
      status(rc, p, 'frozen', 1);
    }
  },
  tags: ['random'],
  wild: true,
});

// CHS-C02 Lucky Dice
const lastRank = (s: GameState, side: Side) => (side === 0 ? s.boards[0]!.h - 1 : 0);
defineCard({
  id: 'CHS-C02',
  icon: '🎲',
  placement: 'instant',
  long: 'Roll a d4; the pawn walks that many squares straight ahead, stopping at the first obstacle (and before the last rank: a card never promotes).',
  targets: [
    T.own(
      (c, p) => {
        if (!isPawn(p)) return false;
        const to = rankShift(c.s, p.sq, fwd(p.ctrl));
        return (
          to >= 0 &&
          c.s.boards[0]!.cells[to] === 0 &&
          Math.floor(to / W(c.s)) !== lastRank(c.s, p.ctrl as Side)
        );
      },
      { prompt: 'Choose a pawn to roll for.' },
    ),
  ],
  resolve(rc, picks) {
    const p = pc(rc, picks, 0);
    const roll = rngInt(rc.s.rng, 4) + 1;
    narrate(rc, `Lucky Dice: rolled ${roll}`);
    const ok = standable(rc.ctx, 0);
    let at = p.sq;
    for (let i = 0; i < roll; i++) {
      const to = rankShift(rc.s, at, fwd(p.ctrl));
      if (to < 0 || !ok(to) || Math.floor(to / W(rc.s)) === lastRank(rc.s, p.ctrl as Side)) break;
      at = to;
    }
    if (at !== p.sq) displace(rc.ctx, p, at, 'step', rc.src);
  },
  tags: ['random'],
  wild: true,
});

// CHS-C03 Roulette Shove
defineCard({
  id: 'CHS-C03',
  icon: '🎰',
  placement: 'instant',
  targets: [],
  canPlay: (c) => (enemyPieces(c).length ? true : 'No enemy piece to shove.'),
  resolve(rc) {
    const ok = standable(rc.ctx, 0);
    const movable = enemyPieces(rc, (p) => p.type !== 'K' && !shielded(p)).filter((p) =>
      adj(rc.s, p.sq).some(ok),
    );
    if (!movable.length) return;
    nudge(rc.ctx, rngPick(rc.s.rng, movable), rc.src);
  },
  tags: ['random'],
  wild: true,
});

// CHS-C04 Wild Card / CHS-E02 Wild Magic
function wildPool(rarities: string[], classes: string[], exclude: Set<string>): CardDef[] {
  return allCards().filter(
    (d) =>
      d.wild &&
      rarities.includes(d.rarity) &&
      classes.includes(d.cls) &&
      (d.placement === 'instant' || d.placement === 'persistent') &&
      !exclude.has(d.id) &&
      d.id !== 'CHS-C04' &&
      d.id !== 'CHS-E02',
  );
}
function playableFor(s: GameState, side: Side, def: CardDef): boolean {
  const c = playCtx(s, side, def, 0);
  if (def.canPlay && def.canPlay(c) !== true) return false;
  return !def.targets.length || !!findSequence(c, def.targets);
}
defineCard({
  id: 'CHS-C04',
  icon: '🃏',
  placement: 'instant',
  long: 'Becomes a random Common Stage, Attack or Effect card you could play right now; you choose its targets. (Up to 10 rerolls.)',
  targets: [],
  resolve(rc) {
    const tried = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const pool = wildPool(['common'], ['stage', 'attack', 'effect'], tried);
      if (!pool.length) return;
      const def = rngPick(rc.s.rng, pool);
      tried.add(def.id);
      if (!playableFor(rc.s, rc.me, def)) continue;
      narrate(rc, `Wild Card became ${def.name}`);
      if (!def.targets.length) resolveAs(rc.ctx, rc.me, def, () => [], 1, { withCost: true });
      else openPrompt(rc.ctx, rc.me, 'wildCard', { card: def.id }, false);
      return;
    }
  },
  tags: ['random'],
});
registerPrompt({
  k: 'wildCard',
  card: (_s, d) => String(d.card),
  targets: (_s, _side, d) => mustCard(String(d.card)).targets,
  resolve(ctx, side, d, picks) {
    const def = mustCard(String(d.card));
    if (picks && !resolveAs(ctx, side, def, () => picks, 1, { withCost: true }))
      ctx.log.emit({ t: 'CARD_FIZZLED', side, card: def.id, reason: 'no legal outcome' });
  },
});

// CHS-C05 Spin the Bottle
defineCard({
  id: 'CHS-C05',
  icon: '🍾',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    const theirs = enemyPieces(rc);
    if (theirs.length) status(rc, rngPick(rc.s.rng, theirs), 'frozen', 1);
    const mine = ownPieces(rc);
    if (mine.length) status(rc, rngPick(rc.s.rng, mine), 'hasted', 1, 'turn');
  },
  tags: ['random'],
  wild: true,
});

// CHS-C06 Scratch-Off
defineCard({
  id: 'CHS-C06',
  icon: '🎟️',
  placement: 'instant',
  targets: [],
  resolve: (rc) => void spinWheel(rc.ctx, rc.me, { kind: 'scratch', how: rc.src }),
  tags: ['random'],
  wild: true,
});

// CHS-C07 Gust of Wind
defineCard({
  id: 'CHS-C07',
  icon: '🌬️',
  placement: 'instant',
  targets: [
    T.line(
      'rank',
      (c, _a, i) => boardPieces(c.s, (p) => p.type !== 'K' && Math.floor(p.sq / W(c.s)) === i).length > 0,
      { prompt: 'Choose a rank.' },
    ),
  ],
  resolve(rc, picks) {
    const rank = lineAt(rc.s, picks[0]);
    const ok = standable(rc.ctx, 0);
    for (const p of boardPieces(rc.s, (q) => q.type !== 'K' && rank.includes(q.sq)).sort(
      (a, b) => a.sq - b.sq,
    )) {
      const dir = rngInt(rc.s.rng, 2) === 0 ? -1 : 1;
      const to = stepFrom(rc.s, p.sq, dir, 0, 1);
      if (to >= 0 && ok(to) && !shielded(p)) displace(rc.ctx, p, to, 'push', rc.src);
    }
  },
  tags: ['random'],
  wild: true,
});

// CHS-C08 Butterfly Effect
function advanceRandomPawn(ctx: Ctx, side: Side, src: string): void {
  const ok = standable(ctx, 0);
  const s = ctx.s;
  const cands = boardPieces(s, (p) => p.ctrl === side && isPawn(p)).filter((p) => {
    const to = rankShift(s, p.sq, fwd(p.ctrl));
    return to >= 0 && ok(to) && Math.floor(to / W(s)) !== lastRank(s, side);
  });
  if (!cands.length) return;
  const p = rngPick(s.rng, cands);
  displace(ctx, p, rankShift(s, p.sq, fwd(p.ctrl)), 'step', src);
}
defineCard({
  id: 'CHS-C08',
  icon: '🦋',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    advanceRandomPawn(rc.ctx, rc.me, rc.src);
    advanceRandomPawn(rc.ctx, rc.enemy, rc.src);
  },
  tags: ['random'],
  wild: true,
});

// CHS-C09 Shuffle Seats
defineCard({
  id: 'CHS-C09',
  icon: '💺',
  placement: 'instant',
  targets: [],
  canPlay: (c) => (enemyPieces(c, isPawn).length >= 2 ? true : 'The enemy needs two pawns.'),
  resolve(rc) {
    const [a, b] = rngSample(rc.s.rng, enemyPieces(rc, isPawn), 2);
    if (a && b) swapPieces(rc.ctx, a, b, rc.src);
  },
  tags: ['random'],
  wild: true,
});

// CHS-C10 Gambler
defineCard({
  id: 'CHS-C10',
  icon: '🎲',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    const roll = rngInt(rc.s.rng, 6) + 1;
    narrate(rc, `Gambler: rolled ${roll}`);
    if (roll % 2 === 0) grantExtraMove(rc.ctx, rc.me, { noCapture: true, src: rc.src });
    else addPlayerStatus(rc.ctx, rc.me, 'cantCard', { n: 1, tick: 'po', by: rc.me, src: rc.src });
  },
  tags: ['random'],
  wild: true,
});

// CHS-C11 Lucky Pawn
defineCard({
  id: 'CHS-C11',
  icon: '🍀',
  placement: 'instant',
  long: 'The pawn lands on your 2nd or 3rd rank (a knight anywhere in your first 3 ranks).',
  targets: [],
  canPlay: (c) => (emptyInFirstRanks(c, c.me, 3).length ? true : 'No room.'),
  resolve(rc) {
    const knight = rngFloat(rc.s.rng) < 0.2;
    const opts = emptyInFirstRanks(rc.ctx, rc.me, 3).filter((q) => knight || relRank(rc.s, q, rc.me) >= 1);
    if (!opts.length) return;
    spawnPiece(rc.ctx, knight ? 'N' : 'P', rc.me, rngPick(rc.s.rng, opts), { src: rc.src });
  },
  tags: ['random'],
  wild: true,
});

// CHS-C12 Mood Swing
defineCard({
  id: 'CHS-C12',
  icon: '🎭',
  placement: 'instant',
  targets: [],
  canPlay: (c) =>
    ownPieces(c, (p) => p.type === 'N' || p.type === 'B').length ? true : 'You have no knight or bishop.',
  resolve(rc) {
    const p = rngPick(
      rc.s.rng,
      ownPieces(rc, (q) => q.type === 'N' || q.type === 'B'),
    );
    transform(rc.ctx, p, p.type === 'N' ? 'B' : 'N', 2, rc.me, rc.src);
  },
  tags: ['random'],
  wild: true,
});

// CHS-C13 Four-Leaf Clover
defineCard({
  id: 'CHS-C13',
  icon: '☘️',
  placement: 'instant',
  targets: [],
  resolve: (rc) => addWheelCharges(rc.ctx, rc.me, 'wheelCommonReroll', 3, rc.src),
  wild: true,
});

// CHS-C14 Wobbly Board
/** d4, e4, d5, e5 on the 8x8 main board. */
const CENTER = [27, 28, 35, 36];
defineCard({
  id: 'CHS-C14',
  icon: '🫨',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    for (const p of boardPieces(rc.s, (q) => q.type !== 'K' && CENTER.includes(q.sq)))
      status(rc, p, 'frozen', 1);
  },
  wild: true,
});

// =============================================================================== RARE (10)

// CHS-R01 Mini Roulette
defineCard({
  id: 'CHS-R01',
  icon: '🎡',
  placement: 'instant',
  long: 'Six outcomes: Shield your pawns 2 turns · Freeze enemy rooks 1 turn · a free Rare card · destroy a random enemy pawn · push the enemy queen 1 square · nothing.',
  targets: [],
  resolve(rc) {
    const roll = rngInt(rc.s.rng, 6);
    const names = ['Shields up', 'Rooks frozen', 'Free Rare', 'Pawn down', 'Queen pushed', 'Nothing'];
    narrate(rc, `Mini Roulette: ${names[roll]}`);
    if (roll === 0) for (const p of ownPieces(rc, isPawn)) status(rc, p, 'shielded', 2);
    else if (roll === 1) for (const p of enemyPieces(rc, (q) => q.type === 'R')) status(rc, p, 'frozen', 1);
    else if (roll === 2) freeCard(rc.ctx, rc.me, 'rare', rc.src);
    else if (roll === 3) {
      const pawns = enemyPieces(rc, (q) => isPawn(q) && !shielded(q));
      if (pawns.length) kill(rc.ctx, rngPick(rc.s.rng, pawns), rc.src);
    } else if (roll === 4) {
      const q = enemyPieces(rc, (x) => x.type === 'Q');
      if (q.length) nudge(rc.ctx, rngPick(rc.s.rng, q), rc.src);
    }
  },
  tags: ['random'],
  wild: true,
});

// CHS-R02 Tornado
registerEffectKind({
  k: 'tornado',
  name: 'Tornado',
  icon: '🌪️',
  token: true,
  onRound(ctx, e) {
    if (e.born === ctx.s.turn.seq) return;
    const s = ctx.s;
    const from = e.sqs![0]!;
    const steps = neighbours(s.boards[0]!, from);
    const to = rngPick(s.rng, steps);
    setEffectSquares(ctx, e, [to]);
    ctx.log.emit({ t: 'HAZARD_MOVED', eid: e.id, k: e.k, from, to });
    const id = s.boards[0]!.cells[to];
    const p = id ? getPiece(s, id) : undefined;
    if (!p || p.type === 'K' || p.ctrl === 2) return;
    const ok = standable(ctx, 0);
    const throws = DIRS.map(([df, dr]) => stepFrom(s, to, df, dr, 2)).filter((q) => q >= 0 && ok(q));
    if (throws.length) displace(ctx, p, rngPick(s.rng, throws), 'push', e.src ?? 'CHS-R02');
  },
});
defineCard({
  id: 'CHS-R02',
  icon: '🌪️',
  placement: 'persistent',
  long: 'It appears on a random empty square and wanders one square at each round end for 3 rounds, flinging any non-king piece it lands on 2 squares in a random direction.',
  targets: [],
  resolve(rc) {
    const ok = standable(rc.ctx, 0);
    const empty: number[] = [];
    for (let q = 0; q < rc.s.boards[0]!.cells.length; q++) if (ok(q)) empty.push(q);
    if (empty.length)
      createEffect(rc.ctx, {
        k: 'tornado',
        owner: rc.me,
        src: rc.src,
        sqs: [rngPick(rc.s.rng, empty)],
        n: 3,
        tick: 'round',
      });
  },
  anim: anim('chaos.rare', '🌪️', { bespoke: 'tornado' }),
  tags: ['random', 'hazard'],
  wild: true,
});

// CHS-R03 Storm Roulette
defineCard({
  id: 'CHS-R03',
  icon: '⛈️',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    const all = [...Array(rc.s.boards[0]!.cells.length).keys()];
    const hits = rngSample(rc.s.rng, all, 3);
    rc.ctx.log.emit({ t: 'FX', key: 'lightning', board: 0, sqs: hits });
    for (const p of boardPieces(rc.s, (q) => q.type !== 'K' && hits.includes(q.sq)))
      status(rc, p, 'frozen', 2);
  },
  tags: ['random'],
  wild: true,
});

// CHS-R04 Russian Roulette
defineCard({
  id: 'CHS-R04',
  icon: '🔫',
  placement: 'instant',
  long: 'Any non-king piece can be hit, yours included (Shielded pieces are skipped). It never exposes your own king: the chamber spins again.',
  targets: [],
  resolve(rc) {
    const pool = boardPieces(rc.s, (p) => p.type !== 'K' && p.ctrl !== 2 && !shielded(p));
    if (pool.length) kill(rc.ctx, rngPick(rc.s.rng, pool), rc.src);
  },
  tags: ['random'],
  wild: true,
});

// CHS-R05 Double or Nothing
defineCard({
  id: 'CHS-R05',
  icon: '🪙',
  placement: 'instant',
  long: 'Heads: the next card you play within 4 turns resolves twice. Tails: it fizzles. The coin is shown to both players.',
  targets: [],
  resolve(rc) {
    const heads = rngInt(rc.s.rng, 2) === 0;
    narrate(rc, `Double or Nothing: ${heads ? 'heads' : 'tails'}`);
    addPlayerStatus(rc.ctx, rc.me, 'doubleOrNothing', {
      n: 4,
      tick: 'po',
      by: rc.me,
      src: rc.src,
      v: heads ? 'double' : 'fizzle',
    });
  },
  tags: ['random'],
});
RESOLVE_WRAPPERS.push((rc, _picks, run) => {
  const st = getPlayerStatus(rc.s, rc.me, 'doubleOrNothing');
  if (!st || rc.def.id === 'CHS-R05') {
    run();
    return;
  }
  removePlayerStatus(rc.ctx, rc.me, st);
  if (st.v === 'fizzle') {
    rc.ctx.log.emit({ t: 'CARD_FIZZLED', side: rc.me, card: rc.def.id, reason: 'Double or Nothing' });
    return;
  }
  run();
  // The second resolution may find its targets gone: then it simply does nothing.
  tryRun(rc.ctx, run);
});

// CHS-R06 Hex Wheel
defineCard({
  id: 'CHS-R06',
  icon: '🔯',
  placement: 'instant',
  targets: [],
  canPlay: (c) => (enemyPieces(c).length ? true : 'No enemy piece.'),
  resolve(rc) {
    const p = rngPick(rc.s.rng, enemyPieces(rc));
    const hexes: [Parameters<typeof addStatus>[2], number][] = [
      ['frozen', 2],
      ['disarmed', 3],
      ['slowed', 3],
      ['doomed', 5],
    ];
    const [k, n] = rngPick(rc.s.rng, hexes);
    status(rc, p, k, n);
  },
  tags: ['random'],
  wild: true,
});

// CHS-R07 Chess960 Shuffle
function shuffleBackRank(ctx: Ctx, side: Side, src: string): void {
  const s = ctx.s;
  const back = side === 0 ? 0 : s.boards[0]!.h - 1;
  const group = boardPieces(
    s,
    (p) => p.ctrl === side && p.type !== 'K' && Math.floor(p.sq / W(s)) === back,
  ).sort((a, b) => a.sq - b.sq);
  const sqs = group.map((p) => p.sq);
  const order = rngShuffle(s.rng, sqs);
  const b = s.boards[0]!;
  for (const q of sqs) b.cells[q] = 0;
  group.forEach((p, i) => {
    p.sq = order[i]!;
    b.cells[p.sq] = p.id;
    p.moved = true;
  });
  s.players[side].noCastle = true;
  s.ep = null;
  group.forEach((p, i) => {
    if (sqs[i] !== p.sq)
      ctx.log.emit({ t: 'PIECE_TELEPORTED', board: 0, pid: p.id, from: sqs[i]!, to: p.sq, src });
  });
}
defineCard({
  id: 'CHS-R07',
  icon: '♟️',
  placement: 'instant',
  targets: [],
  resolve: (rc) => shuffleBackRank(rc.ctx, rc.me, rc.src),
  tags: ['random'],
  wild: true,
});

// CHS-R08 Gambler's Ruin
defineCard({
  id: 'CHS-R08',
  icon: '💸',
  placement: 'instant',
  targets: [T.held((_c, card) => !card.keep, { prompt: 'Stake which card?' })],
  cost: (rc, picks) => void discardCard(rc.ctx, rc.me, cardAt(picks[0]), rc.src, { reveal: true }),
  resolve(rc) {
    const win = rngInt(rc.s.rng, 2) === 0;
    narrate(rc, `Gambler's Ruin: ${win ? 'jackpot' : 'bust'}`);
    if (win) freeCard(rc.ctx, rc.me, 'epic', rc.src);
  },
  tags: ['random'],
});

// CHS-R09 Poltergeist
registerEffectKind({
  k: 'poltergeist',
  name: 'Poltergeist',
  icon: '👻',
  onTurnEnd(ctx, e, side) {
    if (side === e.owner || e.born === ctx.s.turn.seq) return;
    const ok = standable(ctx, 0);
    const cands = boardPieces(ctx.s, (p) => p.ctrl === side && p.type !== 'K' && !shielded(p)).filter((p) =>
      adj(ctx.s, p.sq).some(ok),
    );
    if (cands.length) nudge(ctx, rngPick(ctx.s.rng, cands), e.src ?? 'CHS-R09');
  },
});
defineCard({
  id: 'CHS-R09',
  icon: '👻',
  placement: 'persistent',
  targets: [],
  resolve: (rc) =>
    void createEffect(rc.ctx, { k: 'poltergeist', owner: rc.me, src: rc.src, n: 3, tick: 'round' }),
  tags: ['random'],
  wild: true,
});

// CHS-R10 Sinkhole Storm
registerEffectKind({ k: 'sinkhole', name: 'Sinkhole', icon: '🕳️', flag: TF.HOLE });
registerEffectKind({
  k: 'sinkholeStorm',
  name: 'Sinkhole Storm',
  icon: '🌀',
  onRound(ctx, e) {
    if (e.born === ctx.s.turn.seq) return;
    const ok = standable(ctx, 0);
    const empty: number[] = [];
    for (let q = 0; q < ctx.s.boards[0]!.cells.length; q++) if (ok(q)) empty.push(q);
    if (!empty.length) return;
    const sq = rngPick(ctx.s.rng, empty);
    createEffect(ctx, {
      k: 'sinkhole',
      owner: e.owner,
      src: e.src ?? 'CHS-R10',
      sqs: [sq],
      n: 2,
      tick: 'round',
    });
  },
});
defineCard({
  id: 'CHS-R10',
  icon: '🕳️',
  placement: 'persistent',
  long: 'At each of the next 4 round boundaries a random empty square caves into a Hole for 2 rounds.',
  targets: [],
  resolve: (rc) =>
    void createEffect(rc.ctx, { k: 'sinkholeStorm', owner: rc.me, src: rc.src, n: 4, tick: 'round' }),
  tags: ['random'],
  wild: true,
});

// =============================================================================== EPIC (6)

// CHS-E01 Pandemonium
function swapRandomPair(ctx: Ctx, src: string): void {
  const s = ctx.s;
  const pool = boardPieces(s, (p) => p.type !== 'K' && p.ctrl !== 2);
  if (pool.length < 2) return;
  for (let tries = 0; tries < 25; tries++) {
    const [a, b] = rngSample(s.rng, pool, 2);
    const sim = cloneState(s);
    const sa = sim.pieces.find((x) => x.id === a!.id)!;
    const sb = sim.pieces.find((x) => x.id === b!.id)!;
    [sa.sq, sb.sq] = [sb.sq, sa.sq];
    sim.boards[0]!.cells[sa.sq] = sa.id;
    sim.boards[0]!.cells[sb.sq] = sb.id;
    if (!kingsSafe(sim)) continue;
    swapPieces(ctx, a!, b!, src);
    return;
  }
}
registerEffectKind({
  k: 'pandemonium',
  name: 'Pandemonium',
  icon: '🎪',
  onRound(ctx, e) {
    if (e.born !== ctx.s.turn.seq) swapRandomPair(ctx, e.src ?? 'CHS-E01');
  },
});
defineCard({
  id: 'CHS-E01',
  icon: '🎪',
  placement: 'persistent',
  targets: [],
  resolve: (rc) =>
    void createEffect(rc.ctx, { k: 'pandemonium', owner: rc.me, src: rc.src, n: 3, tick: 'round' }),
  anim: anim('chaos.epic', '🎪'),
  tags: ['random'],
  wild: true,
});

// CHS-E02 Wild Magic
defineCard({
  id: 'CHS-E02',
  icon: '🪄',
  placement: 'instant',
  long: 'Becomes a random Rare or Epic Stage, Attack, Effect or Ritual card with random valid targets (costs included); up to 10 rerolls if it can’t resolve.',
  targets: [],
  resolve(rc) {
    const tried = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const pool = wildPool(['rare', 'epic'], ['stage', 'attack', 'effect', 'ritual'], tried);
      if (!pool.length) return;
      const def = rngPick(rc.s.rng, pool);
      tried.add(def.id);
      if (!playableFor(rc.s, rc.me, def)) continue;
      const ctxFor = () => playCtx(rc.s, rc.me, def, 0);
      const ok = resolveAs(
        rc.ctx,
        rc.me,
        def,
        () =>
          def.targets.length
            ? (def.autoPick?.(ctxFor()) ?? randomSequence(ctxFor(), def.targets, rc.s.rng))
            : [],
        3,
        { withCost: true },
      );
      if (ok) {
        narrate(rc, `Wild Magic became ${def.name}`);
        return;
      }
    }
  },
  anim: anim('chaos.epic', '🪄'),
  tags: ['random'],
});

// CHS-E03 Dice of Destiny
defineCard({
  id: 'CHS-E03',
  icon: '🎲',
  placement: 'instant',
  long: '2–4: lose a random pawn · 5–8: Shield all your pieces for 1 turn · 9–10: Freeze the enemy on a random rank for 2 turns · 11–12: destroy a random enemy non-pawn piece.',
  targets: [],
  resolve(rc) {
    const roll = rngInt(rc.s.rng, 6) + rngInt(rc.s.rng, 6) + 2;
    narrate(rc, `Dice of Destiny: rolled ${roll}`);
    if (roll <= 4) {
      const pawns = ownPieces(rc, (p) => isPawn(p) && !shielded(p));
      if (pawns.length) kill(rc.ctx, rngPick(rc.s.rng, pawns), rc.src);
    } else if (roll <= 8) {
      for (const p of ownPieces(rc)) status(rc, p, 'shielded', 1);
    } else if (roll <= 10) {
      const rank = rngInt(rc.s.rng, rc.s.boards[0]!.h);
      for (const p of enemyPieces(rc, (q) => q.type !== 'K' && Math.floor(q.sq / W(rc.s)) === rank))
        status(rc, p, 'frozen', 2);
    } else {
      const targets = enemyPieces(rc, (q) => q.type !== 'K' && q.type !== 'P' && !shielded(q));
      if (targets.length) kill(rc.ctx, rngPick(rc.s.rng, targets), rc.src);
    }
  },
  anim: anim('chaos.epic', '🎲'),
  tags: ['random'],
  wild: true,
});

// CHS-E04 Allegiance Flip
function flipType(ctx: Ctx, t: PieceType, by: Side, src: string): void {
  for (const p of boardPieces(ctx.s, (q) => q.type === t && q.ctrl !== 2).sort((a, b) => a.id - b.id))
    setController(ctx, p, otherSide(p.ctrl as Side), 4, by, src);
}
defineCard({
  id: 'CHS-E04',
  icon: '🔄',
  placement: 'instant',
  long: 'Every piece of the chosen type, on both sides, changes sides for 4 turns and then reverts.',
  targets: [T.type(['N', 'B', 'R'], { prompt: 'Which piece type changes sides?' })],
  canPlay(c) {
    const ok = (['N', 'B', 'R'] as PieceType[]).some((t) => {
      const sim = cloneState(c.s);
      flipType({ s: sim, log: new EventLog(), sim: true }, t, c.me, 'CHS-E04');
      return !inCheck(buildPosition(sim, 0), c.me);
    });
    return ok ? true : 'Any flip would leave your king in check.';
  },
  resolve(rc, picks) {
    flipType(rc.ctx, typeAt(picks[0]), rc.me, rc.src);
  },
  anim: anim('chaos.epic', '🔄'),
  wild: true,
});

// CHS-E05 Deck of Many Things
defineCard({
  id: 'CHS-E05',
  icon: '🂠',
  placement: 'instant',
  long: 'Pick one of three face-down cards blind (each 60% Rare, 30% Epic, 10% Legendary); full-hand rules apply.',
  targets: [],
  resolve: (rc) => openPrompt(rc.ctx, rc.me, 'deck', { src: rc.src }, false),
  tags: ['random'],
});
registerPrompt({
  k: 'deck',
  card: () => 'CHS-E05',
  targets: () => [T.choice(['Left card', 'Middle card', 'Right card'], { prompt: 'Pick a card, any card.' })],
  resolve(ctx, side, _d, picks) {
    const which = picks?.[0] ? choiceAt(picks[0]) : 0;
    ctx.log.emit({ t: 'NARRATION', text: `picked card ${which + 1} of 3`, side });
    spinWheel(ctx, side, { kind: 'deck', how: 'CHS-E05' });
  },
});

// CHS-E06 Starfall
registerEffectKind({
  k: 'starfall',
  name: 'Starfall',
  icon: '🌠',
  onRound(ctx, e) {
    if (e.born === ctx.s.turn.seq) return;
    const s = ctx.s;
    const sq = rngInt(s.rng, s.boards[0]!.cells.length);
    ctx.log.emit({ t: 'FX', key: 'starfall', board: 0, sqs: [sq] });
    const id = s.boards[0]!.cells[sq];
    const p = id ? getPiece(s, id) : undefined;
    if (!p || p.type === 'K' || p.ctrl === 2) return;
    if (isPawn(p)) destroyPiece(ctx, p, 'hazard', { src: e.src ?? 'CHS-E06' });
    else addStatus(ctx, p, 'frozen', { n: 1, by: e.owner, src: e.src ?? 'CHS-E06' });
  },
});
defineCard({
  id: 'CHS-E06',
  icon: '🌠',
  placement: 'persistent',
  targets: [],
  resolve: (rc) =>
    void createEffect(rc.ctx, { k: 'starfall', owner: rc.me, src: rc.src, n: 3, tick: 'round' }),
  anim: anim('chaos.epic', '🌠'),
  tags: ['random'],
  wild: true,
});

// =============================================================================== LEGENDARY (2)

// CHS-L01 Big Bang
defineCard({
  id: 'CHS-L01',
  icon: '💥',
  placement: 'instant',
  long: 'Every non-king, non-pawn piece of both sides is shuffled among the squares they occupy (rerolled until neither king is in check, up to 25 times).',
  targets: [],
  canPlay: (c) =>
    boardPieces(c.s, (p) => p.type !== 'K' && p.type !== 'P').length >= 2
      ? true
      : 'Not enough pieces to shuffle.',
  resolve(rc) {
    const s = rc.s;
    const group = boardPieces(s, (p) => p.type !== 'K' && p.type !== 'P' && p.ctrl !== 2).sort(
      (a, b) => a.sq - b.sq,
    );
    const sqs = group.map((p) => p.sq);
    const b = s.boards[0]!;
    let order = sqs;
    for (let tries = 0; tries < 25; tries++) {
      order = rngShuffle(s.rng, sqs);
      const sim = cloneState(s);
      for (const q of sqs) sim.boards[0]!.cells[q] = 0;
      group.forEach((p, i) => {
        const sp = sim.pieces.find((x) => x.id === p.id)!;
        sp.sq = order[i]!;
        sim.boards[0]!.cells[sp.sq] = sp.id;
      });
      if (kingsSafe(sim)) break;
      if (tries === 24) return; // no safe arrangement: the bang fizzles
    }
    for (const q of sqs) b.cells[q] = 0;
    group.forEach((p, i) => {
      p.sq = order[i]!;
      b.cells[p.sq] = p.id;
      p.moved = true;
    });
    s.ep = null;
    group.forEach((p, i) => {
      if (sqs[i] !== p.sq)
        rc.ctx.log.emit({ t: 'PIECE_TELEPORTED', board: 0, pid: p.id, from: sqs[i]!, to: p.sq, src: rc.src });
    });
  },
  anim: anim('chaos.legendary', '💥', { bespoke: 'bigBang' }),
  tags: ['random'],
  wild: true,
});

// CHS-L02 Wheel of Gods
const SEGMENTS = [
  'Crown',
  'Smite',
  'Bounty',
  'Time',
  'Aegis',
  'Mutiny',
  'Plague',
  'Amnesia',
  'Reshuffle',
  'Tribute',
  'Calm',
  'Echo',
] as const;
function godsSpin(rc: ResolveCtx, depth: number): void {
  const seg = SEGMENTS[rngInt(rc.s.rng, SEGMENTS.length)]!;
  narrate(rc, `Wheel of Gods: ${seg}`);
  const rng = rc.s.rng;
  switch (seg) {
    case 'Crown': {
      const opts = emptyInFirstRanks(rc.ctx, rc.me, 3);
      if (opts.length) spawnPiece(rc.ctx, 'Q', rc.me, rngPick(rng, opts), { src: rc.src });
      break;
    }
    case 'Smite': {
      const t = enemyPieces(rc, (p) => p.type !== 'K' && !shielded(p));
      if (t.length) kill(rc.ctx, rngPick(rng, t), rc.src);
      break;
    }
    case 'Bounty':
      for (let g = 0; g < 8 && rc.s.players[rc.me].hand.length < handCapacity(rc.s, rc.me); g++)
        if (!spinWheel(rc.ctx, rc.me, { kind: 'epic', how: rc.src })) break;
      break;
    case 'Time':
      grantExtraTurn(rc.ctx, rc.me);
      break;
    case 'Aegis':
      for (const p of ownPieces(rc)) status(rc, p, 'shielded', 3);
      break;
    case 'Mutiny': {
      const t = enemyPieces(rc, (p) => p.type !== 'K' && p.type !== 'Q');
      if (t.length) setController(rc.ctx, rngPick(rng, t), rc.me, 3, rc.me, rc.src);
      break;
    }
    case 'Plague': {
      const pawns = ownPieces(rc, (p) => isPawn(p) && !shielded(p));
      for (const p of rngSample(rng, pawns, 2)) kill(rc.ctx, p, rc.src);
      break;
    }
    case 'Amnesia':
      for (const c of [...rc.s.players[rc.me].hand])
        if (!c.keep) discardCard(rc.ctx, rc.me, c.iid, rc.src, { reveal: true });
      break;
    case 'Reshuffle':
      shuffleBackRank(rc.ctx, rc.me, rc.src);
      break;
    case 'Tribute':
      freeCard(rc.ctx, rc.enemy, 'rare', rc.src);
      break;
    case 'Calm':
      break;
    case 'Echo':
      if (depth < 3) godsSpin(rc, depth + 1);
      break;
  }
}
defineCard({
  id: 'CHS-L02',
  icon: '🎡',
  placement: 'instant',
  long: 'Twelve segments — boons: Crown, Smite, Bounty, Time, Aegis, Mutiny; banes: Plague, Amnesia, Reshuffle, Tribute; wild: Calm, Echo (spin again, at most 3 times).',
  targets: [],
  resolve: (rc) => godsSpin(rc, 0),
  anim: anim('chaos.legendary', '🎡', { bespoke: 'wheelOfGods' }),
  tags: ['random'],
});
