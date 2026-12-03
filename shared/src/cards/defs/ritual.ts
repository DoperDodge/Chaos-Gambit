/** RITUAL (21): pay a price for power. Sacrifices are costs: paid before the Counter window and never refunded. */
import { PIECE_VALUE } from '../../engine/board.js';
import {
  destroyPiece,
  emptyInFirstRanks,
  isShielded,
  sacrifice,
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
  playerStatuses,
  removePlayerStatus,
} from '../../engine/ops/player.js';
import { addStatus } from '../../engine/ops/status.js';
import { rngInt, rngPick } from '../../engine/rng.js';
import type { Json, PieceRecord, PieceType, Rarity, Side } from '../../engine/types.js';
import { defineCard, mustCard } from '../catalog.js';
import { LISTENERS } from '../system.js';
import type { PieceFilter, ResolveCtx, TargetSpec } from '../types.js';
import { discardCard, handCapacity, spinWheel } from '../wheel.js';
import {
  adjacent,
  anim,
  cardAt,
  cheb,
  enemyPieces,
  F,
  isPawn,
  ownPawns,
  ownPieces,
  pc,
  relRank,
  sqAt,
  T,
  typeAt,
} from './helpers.js';

const RANK: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 };
const sacPawn = (prompt = 'Sacrifice a pawn.') => T.own(F.pawn, { prompt, role: 'sacrifice' });
const unmarked: PieceFilter = (_c, p) => !p.st.some((st) => st.k === 'marked');

/** "Sacrifice X: effect" — the first `sacrifices` picks are paid as the cost. */
function ritual(o: {
  id: string;
  icon: string;
  targets: TargetSpec[];
  sacrifices?: number;
  /** Rules text when it differs from Plan.md (M7 balance patches). */
  text?: string;
  long?: string;
  canPlay?: Parameters<typeof defineCard>[0]['canPlay'];
  resolve: (
    rc: ResolveCtx,
    picks: Parameters<NonNullable<Parameters<typeof defineCard>[0]['resolve']>>[1],
  ) => void;
  anim?: ReturnType<typeof anim>;
  tags?: string[];
}) {
  const n = o.sacrifices ?? 1;
  defineCard({
    id: o.id,
    icon: o.icon,
    placement: 'instant',
    ...(o.text ? { text: o.text } : {}),
    ...(o.long ? { long: o.long } : {}),
    targets: o.targets,
    ...(o.canPlay ? { canPlay: o.canPlay } : {}),
    cost(rc, picks) {
      for (let i = 0; i < n; i++) sacrifice(rc.ctx, pc(rc, picks, i), rc.src);
    },
    resolve: o.resolve,
    ...(o.anim ? { anim: o.anim } : {}),
    tags: ['sacrifice', ...(o.tags ?? [])],
    wild: true,
  });
}

/** Empty standable squares in `side`'s first `n` ranks. */
const firstRanks = (rc: ResolveCtx, side: Side, n: number) => emptyInFirstRanks(rc.ctx, side, n);

/** Bring a captured record back as a piece of `side` (removing the record). */
function revive(rc: ResolveCtx, owner: Side, rec: PieceRecord, as: Side, sq: number): void {
  const list = rc.s.players[owner].captured;
  const i = list.indexOf(rec);
  if (i >= 0) list.splice(i, 1);
  spawnPiece(rc.ctx, rec.type, as, sq, { src: rc.src });
}

// =============================================================================== COMMON (6)

// RIT-C01 Pawn Offering
ritual({
  id: 'RIT-C01',
  icon: '🕯️',
  targets: [sacPawn(), T.own(unmarked, { prompt: 'Shield which of your pieces?' })],
  resolve: (rc, picks) =>
    void addStatus(rc.ctx, pc(rc, picks, 1), 'shielded', { n: 3, by: rc.me, src: rc.src }),
});

// RIT-C02 Blood for Cards
ritual({
  id: 'RIT-C02',
  icon: '🩸',
  targets: [sacPawn()],
  resolve: (rc) => void spinWheel(rc.ctx, rc.me, { how: rc.src }),
  anim: anim('ritual.common', '🩸'),
});

// RIT-C03 Pact of Speed
defineCard({
  id: 'RIT-C03',
  icon: '⚡',
  placement: 'instant',
  targets: [T.held((_c, card) => !card.keep, { prompt: 'Discard which card?' })],
  cost: (rc, picks) => void discardCard(rc.ctx, rc.me, cardAt(picks[0]), rc.src, { reveal: true }),
  resolve: (rc) => grantExtraMove(rc.ctx, rc.me, { noCapture: true, src: rc.src }),
});

// RIT-C04 Kamikaze Pawn
const kamikazeOk = (
  c: { s: ResolveCtx['s']; me: Side; enemy: Side },
  mine: { sq: number },
  q: { sq: number; type: PieceType },
) => q.type === 'P' && adjacent(c.s, mine.sq, q.sq);
ritual({
  id: 'RIT-C04',
  icon: '💣',
  targets: [
    T.own((c, p) => isPawn(p) && enemyPieces(c).some((q) => kamikazeOk(c, p, q) && !isShielded(c, q)), {
      prompt: 'Choose your pawn (it is destroyed).',
      role: 'sacrifice',
    }),
    T.enemy((c, q, picks) => kamikazeOk(c, pc(c, picks, 0), q) && !isShielded(c, q), {
      prompt: 'Choose the adjacent enemy pawn.',
    }),
  ],
  resolve: (rc, picks) => void destroyPiece(rc.ctx, pc(rc, picks, 1), 'card', { src: rc.src }),
});

// RIT-C05 Tithe
ritual({
  id: 'RIT-C05',
  icon: '🪙',
  long: 'The enemy discards (revealed) their held card of the lowest rarity, random among ties; Keepsakes are safe.',
  targets: [sacPawn()],
  canPlay: (c) => (c.s.players[c.enemy].hand.length ? true : 'The enemy holds no cards.'),
  resolve(rc) {
    const hand = rc.s.players[rc.enemy].hand.filter((c) => !c.keep && c.id !== '?');
    if (!hand.length) return;
    const low = Math.min(...hand.map((c) => RANK[mustCard(c.id).rarity]));
    const pool = hand.filter((c) => RANK[mustCard(c.id).rarity] === low);
    discardCard(rc.ctx, rc.enemy, pool[rngInt(rc.s.rng, pool.length)]!.iid, rc.src, { reveal: true });
  },
  tags: ['random'],
});

// RIT-C06 Sacrificial Swap
ritual({
  id: 'RIT-C06',
  icon: '🔄',
  targets: [
    sacPawn(),
    T.own(undefined, { prompt: 'First piece to swap.' }),
    T.own(undefined, { prompt: 'Second piece to swap.' }),
  ],
  resolve: (rc, picks) => swapPieces(rc.ctx, pc(rc, picks, 1), pc(rc, picks, 2), rc.src),
});

// =============================================================================== RARE (6)

// RIT-R01 Reanimate
const lastMinor = (s: ResolveCtx['s'], side: Side) =>
  [...s.players[side].captured].reverse().find((r) => r.type === 'N' || r.type === 'B');
ritual({
  id: 'RIT-R01',
  icon: '🧟',
  targets: [
    sacPawn(),
    T.empty((c, sq) => relRank(c.s, sq, c.me) < 2, {
      prompt: 'Where does it return (your first 2 ranks)?',
      role: 'destination',
    }),
  ],
  canPlay: (c) => (lastMinor(c.s, c.me) ? true : 'You have no captured knight or bishop.'),
  resolve(rc, picks) {
    const rec = lastMinor(rc.s, rc.me);
    if (rec) revive(rc, rc.me, rec, rc.me, sqAt(picks[1]));
  },
});

// RIT-R02 Dark Pact
ritual({
  id: 'RIT-R02',
  icon: '🤝',
  targets: [
    T.own((_c, p) => !isPawn(p), { prompt: 'Sacrifice one of your non-pawn pieces.', role: 'sacrifice' }),
    T.enemy((c, q, picks) => PIECE_VALUE[q.type] <= PIECE_VALUE[pc(c, picks, 0).type] && !isShielded(c, q), {
      prompt: 'Destroy an enemy piece of equal or lower value.',
    }),
  ],
  resolve: (rc, picks) => void destroyPiece(rc.ctx, pc(rc, picks, 1), 'card', { src: rc.src }),
});

// RIT-R03 Pawn Bomb
const bombable = (c: { s: ResolveCtx['s']; me: Side; enemy: Side }, sq: number) =>
  enemyPieces(c).some((q) => isPawn(q) && adjacent(c.s, sq, q.sq));
defineCard({
  id: 'RIT-R03',
  icon: '💥',
  placement: 'instant',
  targets: [
    T.own((c, p) => isPawn(p) && relRank(c.s, p.sq, p.color) >= 4 && bombable(c, p.sq), {
      prompt: 'Sacrifice a pawn on rank 5 or beyond, next to enemy pawns.',
      role: 'sacrifice',
    }),
  ],
  cost(rc, picks) {
    const p = pc(rc, picks, 0);
    rc.memo.sq = p.sq;
    sacrifice(rc.ctx, p, rc.src);
  },
  resolve(rc) {
    const sq = rc.memo.sq as number;
    for (const q of enemyPieces(rc, (x) => isPawn(x) && adjacent(rc.s, sq, x.sq)).sort((a, b) => a.id - b.id))
      destroyPiece(rc.ctx, q, 'card', { src: rc.src });
  },
  tags: ['sacrifice'],
});

// RIT-R04 Conversion Ritual
ritual({
  id: 'RIT-R04',
  icon: '🔱',
  targets: [sacPawn(), T.enemy(F.pawn, { prompt: 'Choose the enemy pawn to convert.' })],
  resolve: (rc, picks) => void setController(rc.ctx, pc(rc, picks, 1), rc.me, null, rc.me, rc.src),
});

// RIT-R05 Rite of Passage
ritual({
  id: 'RIT-R05',
  icon: '🎓',
  targets: [
    sacPawn(),
    T.own((c, p) => isPawn(p) && relRank(c.s, p.sq, p.color) >= 3, {
      prompt: 'Promote which pawn (rank 4 or beyond)?',
    }),
    T.type(['N', 'B'], { prompt: 'Knight or bishop?' }),
  ],
  resolve: (rc, picks) => void transform(rc.ctx, pc(rc, picks, 1), typeAt(picks[2]), null, rc.me, rc.src),
});

// RIT-R06 Ritual of Haste
ritual({
  id: 'RIT-R06',
  icon: '🏇',
  targets: [sacPawn()],
  canPlay: (c) => (ownPieces(c, (p) => p.type === 'N').length ? true : 'You have no knights.'),
  resolve(rc) {
    for (const p of ownPieces(rc, (q) => q.type === 'N'))
      addStatus(rc.ctx, p, 'hasted', { n: 4, by: rc.me, src: rc.src });
  },
});

// =============================================================================== EPIC (6)

// RIT-E01 Hercules (anchor §8.6)
defineCard({
  id: 'RIT-E01',
  icon: '💪',
  placement: 'primed',
  long: 'Play: sacrifice a pawn (needs at least 2). Then, during your next 2 turns, activate it for free: another pawn becomes a Queen for 5 of your turns and then reverts to a pawn on its current square (on its far rank it promotes to a Queen). If the window passes, it fizzles. Only playing it can be countered.',
  targets: [T.own(F.pawn, { prompt: 'Sacrifice a pawn to prime Hercules.', role: 'sacrifice' })],
  canPlay: (c) => (ownPawns(c).length >= 2 ? true : 'Needs at least 2 pawns.'),
  cost(rc, picks) {
    sacrifice(rc.ctx, pc(rc, picks, 0), rc.src);
  },
  resolve(rc) {
    const s = rc.ctx.s;
    s.players[rc.me].primed.push({ iid: rc.iid, id: rc.src, born: s.turn.seq, n: 2 });
    rc.ctx.log.emit({ t: 'PRIMED', side: rc.me, iid: rc.iid, card: rc.src, n: 2 });
  },
  primed: {
    window: 2,
    targets: [T.own(F.pawn, { prompt: 'Choose the pawn that becomes a Queen.' })],
    activate(rc, picks) {
      transform(rc.ctx, pc(rc, picks, 0), 'Q', 5, rc.me, rc.src);
    },
  },
  anim: anim('ritual.epic', '💪', { bespoke: 'hercules' }),
  tags: ['sacrifice', 'primed'],
});

// RIT-E02 Phoenix Rite
const capturedQueen = (s: ResolveCtx['s'], side: Side) =>
  [...s.players[side].captured].reverse().find((r) => r.type === 'Q');
ritual({
  id: 'RIT-E02',
  icon: '🐦‍🔥',
  sacrifices: 2,
  long: 'The queen returns to her starting square, or the nearest empty square in your first 2 ranks.',
  targets: [
    T.own((_c, p) => p.type === 'N', { prompt: 'Sacrifice a knight.', role: 'sacrifice' }),
    T.own((_c, p) => p.type === 'B', { prompt: 'Sacrifice a bishop.', role: 'sacrifice' }),
  ],
  canPlay: (c) => (capturedQueen(c.s, c.me) ? true : 'You have no captured queen.'),
  resolve(rc) {
    const rec = capturedQueen(rc.s, rc.me);
    if (!rec) return;
    const ok = standable(rc.ctx, 0);
    let to: number | null = rec.origin >= 0 && ok(rec.origin) ? rec.origin : null;
    if (to === null) {
      const opts = firstRanks(rc, rc.me, 2);
      to = opts.length
        ? opts.sort((a, b) => cheb(rc.s, a, rec.origin) - cheb(rc.s, b, rec.origin) || a - b)[0]!
        : null;
    }
    if (to !== null) revive(rc, rc.me, rec, rc.me, to);
  },
  anim: anim('ritual.epic', '🐦‍🔥', { bespoke: 'phoenix' }),
});

// RIT-E03 Bloodlust
ritual({
  id: 'RIT-E03',
  icon: '🩸',
  targets: [sacPawn()],
  long: 'For 3 of your turns, each capture you make on your turn gives you an extra non-capturing move.',
  resolve: (rc) =>
    void addPlayerStatus(rc.ctx, rc.me, 'bloodlust', { n: 3, tick: 'po', by: rc.me, src: rc.src }),
});
LISTENERS.moved.push((ctx, mover, _m, info) => {
  if (!info.captured || mover.ctrl === 2 || mover.ctrl !== ctx.s.turn.side) return;
  if (getPlayerStatus(ctx.s, mover.ctrl, 'bloodlust'))
    grantExtraMove(ctx, mover.ctrl, { noCapture: true, src: 'RIT-E03' });
});

// RIT-E04 Altar of Fate
ritual({
  id: 'RIT-E04',
  icon: '⛩️',
  targets: [T.own(undefined, { prompt: 'Sacrifice any of your pieces.', role: 'sacrifice' })],
  resolve: (rc) => void spinWheel(rc.ctx, rc.me, { kind: 'altar', how: rc.src }),
});

// RIT-E05 Coronation Rite. M7 balance: the price adds a knight or bishop and the throne must be
// empty (the plan's two pawns won 80 % of the bot games it was played in, +31 % over the field;
// see docs/DECISIONS.md).
/** Any queen you own, wherever it is (a realm, banished for a while). */
const hasQueen = (s: ResolveCtx['s'], side: Side) => s.pieces.some((p) => p.color === side && p.type === 'Q');
ritual({
  id: 'RIT-E05',
  icon: '👑',
  sacrifices: 3,
  text: 'If you have no queen: sacrifice two pawns and a knight or bishop, and a third pawn of yours becomes a Queen permanently.',
  canPlay: (c) => (hasQueen(c.s, c.me) ? 'You still have a queen.' : true),
  targets: [
    sacPawn('Sacrifice a pawn.'),
    sacPawn('Sacrifice a second pawn.'),
    T.own(F.minor, { prompt: 'Sacrifice a knight or bishop.', role: 'sacrifice' }),
    T.own(F.pawn, { prompt: 'Crown which pawn?' }),
  ],
  resolve: (rc, picks) => void transform(rc.ctx, pc(rc, picks, 3), 'Q', null, rc.me, rc.src),
  anim: anim('ritual.epic', '👑'),
});

// RIT-E06 Scapegoat Rite
ritual({
  id: 'RIT-E06',
  icon: '🐐',
  targets: [sacPawn()],
  long: 'For 5 of your turns: the first enemy capture of one of your non-pawn pieces is cancelled and their move is spent.',
  resolve: (rc) =>
    void addPlayerStatus(rc.ctx, rc.me, 'scapegoat', { n: 5, tick: 'po', by: rc.me, src: rc.src }),
});
LISTENERS.intercept.push((ctx, capturer, victim) => {
  if (victim.ctrl === 2 || isPawn(victim) || capturer.ctrl === victim.ctrl) return undefined;
  const st = getPlayerStatus(ctx.s, victim.ctrl as Side, 'scapegoat');
  if (!st) return undefined;
  removePlayerStatus(ctx, victim.ctrl as Side, st);
  ctx.log.emit({ t: 'FX', key: 'scapegoat', board: 0, sqs: [victim.sq], pid: victim.id });
  return 'negate';
});

// =============================================================================== LEGENDARY (3)

// RIT-L01 Rite of Resurrection
const revivable = (s: ResolveCtx['s'], side: Side, except?: number) =>
  s.players[side].captured.filter((r) => r.type !== 'P' && r.type !== 'K' && r.id !== except);
ritual({
  id: 'RIT-L01',
  icon: '⚱️',
  targets: [T.own((_c, p) => p.type === 'Q', { prompt: 'Sacrifice your queen.', role: 'sacrifice' })],
  canPlay: (c) => (revivable(c.s, c.me).length ? true : 'You have no captured pieces to revive.'),
  long: 'Every other captured non-pawn piece of yours returns on random empty squares in your first 3 ranks (as many as fit).',
  resolve(rc, picks) {
    const queenId = picks[0]?.k === 'piece' ? picks[0].id : undefined;
    for (const rec of revivable(rc.s, rc.me, queenId)) {
      const opts = firstRanks(rc, rc.me, 3);
      if (!opts.length) break;
      revive(rc, rc.me, rec, rc.me, rngPick(rc.s.rng, opts));
    }
  },
  anim: anim('ritual.legendary', '⚱️', { bespoke: 'resurrection' }),
  tags: ['random'],
});

// RIT-L02 Faustian Bargain
ritual({
  id: 'RIT-L02',
  icon: '😈',
  targets: [T.own((_c, p) => p.type === 'R', { prompt: 'Sacrifice a rook.', role: 'sacrifice' })],
  long: 'Spins Epic/Legendary wheels until your hand is full; the enemy sees each rarity.',
  resolve(rc) {
    for (let guard = 0; guard < 8 && rc.s.players[rc.me].hand.length < handCapacity(rc.s, rc.me); guard++)
      if (!spinWheel(rc.ctx, rc.me, { kind: 'altar', how: rc.src })) break;
  },
  anim: anim('ritual.legendary', '😈', { bespoke: 'faustian' }),
});

// RIT-L03 Necromancy
ritual({
  id: 'RIT-L03',
  icon: '💀',
  targets: [
    T.own((_c, p) => p.type === 'N' || p.type === 'B', {
      prompt: 'Sacrifice a knight or bishop.',
      role: 'sacrifice',
    }),
  ],
  long: 'For 6 of your turns, every enemy non-king piece you capture rises as yours on a random empty square of your back rank at the start of your next turn.',
  resolve: (rc) =>
    void addPlayerStatus(rc.ctx, rc.me, 'necromancy', { n: 6, tick: 'po', by: rc.me, src: rc.src }),
  anim: anim('ritual.legendary', '💀', { bespoke: 'necromancy' }),
});
LISTENERS.captured.push((ctx, capturer, victim) => {
  if (!capturer || capturer.ctrl === 2 || victim.type === 'K' || victim.ctrl === 2) return;
  const side = capturer.ctrl as Side;
  if (victim.color === side || !getPlayerStatus(ctx.s, side, 'necromancy')) return;
  addPlayerStatus(ctx, side, 'pendingRevive', {
    n: 1,
    tick: 'none',
    by: side,
    v: { id: victim.id, type: victim.baseType, from: victim.color } as unknown as Json,
    stack: true,
    src: 'RIT-L03',
  });
});
LISTENERS.turnStart.push((ctx, side) => {
  for (const st of playerStatuses(ctx.s, side, 'pendingRevive')) {
    removePlayerStatus(ctx, side, st);
    const v = st.v as unknown as { id: number; type: PieceType; from: Side };
    const ok = standable(ctx, 0);
    const back: number[] = [];
    for (let f = 0; f < 8; f++) {
      const sq = side === 0 ? f : 56 + f;
      if (ok(sq)) back.push(sq);
    }
    if (!back.length) continue;
    const list = ctx.s.players[v.from].captured;
    const i = list.findIndex((r) => r.id === v.id);
    if (i >= 0) list.splice(i, 1);
    spawnPiece(ctx, v.type, side, rngPick(ctx.s.rng, back), { src: 'RIT-L03' });
  }
});
