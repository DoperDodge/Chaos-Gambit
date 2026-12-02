/**
 * TRAP (34): face-down ambushes. Square traps spring when an enemy non-king piece ends a chess
 * move on them (never on card displacement); attached traps fire when their piece is captured.
 */
import { getPiece, neighbours } from '../../engine/board.js';
import { buildPosition, inCheck } from '../../engine/movegen.js';
import { cloneState } from '../../engine/state.js';
import { registerEffectKind } from '../../engine/kinds.js';
import { createEffect, removeEffect, setEffectSquares } from '../../engine/ops/effects.js';
import {
  banish,
  destroyPiece,
  displace,
  emptyInFirstRanks,
  push,
  setController,
  spawnPiece,
  standable,
  swapPieces,
} from '../../engine/ops/pieces.js';
import { addPlayerStatus, addReveal, grantExtraMove } from '../../engine/ops/player.js';
import { addStatus } from '../../engine/ops/status.js';
import { rngInt, rngPick, rngSample } from '../../engine/rng.js';
import type { GameState, Piece, PieceType, Side } from '../../engine/types.js';
import { defineCard } from '../catalog.js';
import { openPrompt, registerPrompt } from '../play.js';
import type { ResolveCtx, TargetSpec, TrapInfo } from '../types.js';
import { discardCard } from '../wheel.js';
import {
  anim,
  backDir,
  boardPieces,
  cheb,
  displacementExposes,
  F,
  fwd,
  rankShift,
  relRank,
  sgn,
  T,
  W,
} from './helpers.js';

const alive = (rc: ResolveCtx, p: Piece | undefined): p is Piece =>
  !!p && rc.ctx.s.pieces.includes(p) && p.sq >= 0 && p.board === 0;

/** A trap set on an empty square that springs on an enemy landing. */
function squareTrap(o: {
  id: string;
  icon: string;
  long?: string;
  extra?: TargetSpec[];
  matches?: (p: Piece, rc: ResolveCtx, info: TrapInfo) => boolean;
  fire: (rc: ResolveCtx, intruder: Piece, info: TrapInfo) => void;
  anim?: ReturnType<typeof anim>;
}) {
  defineCard({
    id: o.id,
    icon: o.icon,
    placement: 'set',
    ...(o.long ? { long: o.long } : {}),
    targets: [T.empty(undefined, { prompt: 'Choose an empty square to hide it.' }), ...(o.extra ?? [])],
    trap: {
      trigger: 'land',
      anchor: 'square',
      ...(o.matches ? { matches: (rc, info) => !!info.intruder && o.matches!(info.intruder, rc, info) } : {}),
      fire(rc, info) {
        if (alive(rc, info.intruder)) o.fire(rc, info.intruder, info);
      },
    },
    resolve() {},
    ...(o.anim ? { anim: o.anim } : {}),
    tags: ['hidden', 'trap'],
  });
}

/** A trap attached to one of your pieces that fires when it is captured. */
function attachedTrap(o: {
  id: string;
  icon: string;
  pawnOnly?: boolean;
  long?: string;
  fire: (rc: ResolveCtx, info: TrapInfo) => void;
}) {
  defineCard({
    id: o.id,
    icon: o.icon,
    placement: 'set',
    ...(o.long ? { long: o.long } : {}),
    targets: [
      T.own(o.pawnOnly ? F.pawn : undefined, {
        prompt: o.pawnOnly ? 'Attach it to one of your pawns.' : 'Attach it to one of your pieces.',
      }),
    ],
    trap: { trigger: 'attachedCaptured', anchor: 'piece', fire: (rc, info) => o.fire(rc, info) },
    resolve() {},
    tags: ['hidden', 'trap'],
  });
}

const freeze = (rc: ResolveCtx, p: Piece, n: number) =>
  void addStatus(rc.ctx, p, 'frozen', { n, by: rc.me, src: rc.src });
const mark = (rc: ResolveCtx, p: Piece) =>
  void addStatus(rc.ctx, p, 'marked', { n: 6, by: rc.me, src: rc.src });
const kill = (rc: ResolveCtx, p: Piece) => void destroyPiece(rc.ctx, p, 'trap', { src: rc.src });
const piecesNear = (rc: ResolveCtx, sq: number, d: number, pred: (p: Piece) => boolean) =>
  boardPieces(rc.s, (p) => p.type !== 'K' && p.ctrl !== 2 && cheb(rc.s, p.sq, sq) <= d && pred(p));

// =============================================================================== COMMON (14)

// TRP-C01 Snare
squareTrap({ id: 'TRP-C01', icon: '🪤', fire: (rc, p) => freeze(rc, p, 2) });

// TRP-C02 Pitfall
squareTrap({ id: 'TRP-C02', icon: '🕳️', matches: (p) => p.type === 'P', fire: (rc, p) => kill(rc, p) });

// TRP-C03 Spring Trap
squareTrap({
  id: 'TRP-C03',
  icon: '🪃',
  long: 'The intruder bounces back to where it came from (a capture it made still stands).',
  fire(rc, p, info) {
    if (info.from !== undefined && standable(rc.ctx, 0)(info.from))
      displace(rc.ctx, p, info.from, 'push', rc.src);
  },
});

// TRP-C04 False Floor
squareTrap({
  id: 'TRP-C04',
  icon: '⏬',
  fire: (rc, p) => void push(rc.ctx, p, 0, backDir(p.color), 2, rc.src),
});

// TRP-C05 Booby Trap
attachedTrap({
  id: 'TRP-C05',
  icon: '🧷',
  pawnOnly: true,
  fire(rc, info) {
    if (alive(rc, info.intruder)) freeze(rc, info.intruder, 2);
  },
});

// TRP-C06 Sticky Bomb
attachedTrap({
  id: 'TRP-C06',
  icon: '🧨',
  fire(rc, info) {
    if (info.sq === undefined) return;
    for (const q of piecesNear(rc, info.sq, 1, (p) => p.ctrl === rc.enemy && p.sq !== info.sq))
      freeze(rc, q, 1);
  },
});

// TRP-C07 Alarm Bell
squareTrap({
  id: 'TRP-C07',
  icon: '🔔',
  fire: (rc) => addReveal(rc.ctx, rc.me, 'hand', 1, 'own'),
});

// TRP-C08 Horse Trap
squareTrap({ id: 'TRP-C08', icon: '🐴', matches: (p) => p.type === 'N', fire: (rc, p) => freeze(rc, p, 3) });

// TRP-C09 Switcheroo
/** Would swapping `intruder` and the owner's pawn leave the owner's king in check? */
function switchOk(c: { s: GameState; me: Side }, intruder: Piece, pawn: Piece): boolean {
  const sim = cloneState(c.s);
  const a = sim.pieces.find((x) => x.id === intruder.id)!;
  const b = sim.pieces.find((x) => x.id === pawn.id)!;
  const cells = sim.boards[0]!.cells;
  [a.sq, b.sq] = [b.sq, a.sq];
  cells[a.sq] = a.id;
  cells[b.sq] = b.id;
  return !inCheck(buildPosition(sim, 0), c.me);
}
squareTrap({
  id: 'TRP-C09',
  icon: '🔀',
  long: 'You choose which of your pawns trades places with the intruder (a swap that would expose your own king is not offered).',
  fire(rc, p) {
    const ok = boardPieces(rc.s, (q) => q.ctrl === rc.me && q.type === 'P').some((q) => switchOk(rc, p, q));
    if (ok) openPrompt(rc.ctx, rc.me, 'switcheroo', { pid: p.id, src: rc.src }, false);
  },
});
registerPrompt({
  k: 'switcheroo',
  card: () => 'TRP-C09',
  targets: (_s, _side, d) => [
    T.own(
      (c, q) => {
        const intruder = getPiece(c.s, d.pid as number);
        return q.type === 'P' && !!intruder && intruder.sq >= 0 && switchOk(c, intruder, q);
      },
      { prompt: 'Choose one of your pawns to swap with the intruder.' },
    ),
  ],
  resolve(ctx, _side, d, picks) {
    const intruder = getPiece(ctx.s, d.pid as number);
    const pick = picks?.[0];
    if (!intruder || intruder.sq < 0 || !pick || pick.k !== 'piece') return;
    const pawn = getPiece(ctx.s, pick.id);
    if (pawn && pawn.sq >= 0) swapPieces(ctx, intruder, pawn, 'TRP-C09');
  },
});

// TRP-C10 Static Shock
squareTrap({
  id: 'TRP-C10',
  icon: '⚡',
  fire: (rc, p) => void addStatus(rc.ctx, p, 'disarmed', { n: 1, by: rc.me, src: rc.src }),
});

// TRP-C11 Whistle
const stepAhead = (c: { s: ResolveCtx['s'] }, p: Piece): number => {
  const to = rankShift(c.s, p.sq, fwd(p.ctrl));
  if (to < 0 || c.s.boards[0]!.cells[to] !== 0) return -1;
  const last = p.ctrl === 0 ? c.s.boards[0]!.h - 1 : 0;
  return Math.floor(to / W(c.s)) === last ? -1 : to;
};
defineCard({
  id: 'TRP-C11',
  icon: '📯',
  placement: 'set',
  long: 'After an enemy captures one of your pieces you may step one of your pawns forward for free (no promotion; not exposing your king).',
  targets: [],
  trap: {
    trigger: 'ownerCaptured',
    anchor: 'none',
    matches: (_rc, info) => info.intruder?.type !== 'K',
    fire(rc) {
      const any = boardPieces(rc.s, (p) => p.ctrl === rc.me && p.type === 'P').some((p) => {
        const to = stepAhead(rc, p);
        return to >= 0 && standable(rc.ctx, 0)(to) && !displacementExposes(rc.s, p.id, to);
      });
      if (any) openPrompt(rc.ctx, rc.me, 'whistle', { src: rc.src });
    },
  },
  resolve() {},
  tags: ['hidden', 'trap'],
});
registerPrompt({
  k: 'whistle',
  card: () => 'TRP-C11',
  targets: () => [
    T.own(
      (c, p) => {
        if (p.type !== 'P') return false;
        const to = stepAhead(c, p);
        return to >= 0 && !displacementExposes(c.s, p.id, to);
      },
      { prompt: 'Whistle: step one of your pawns forward (or skip).' },
    ),
  ],
  resolve(ctx, _side, _d, picks) {
    const pick = picks?.[0];
    if (!pick || pick.k !== 'piece') return;
    const p = getPiece(ctx.s, pick.id);
    if (!p || p.sq < 0) return;
    const to = stepAhead(ctx, p);
    if (to >= 0 && standable(ctx, 0)(to)) displace(ctx, p, to, 'step', 'TRP-C11');
  },
});

// TRP-C12 Gag Trap
squareTrap({
  id: 'TRP-C12',
  icon: '🤐',
  fire: (rc, p) =>
    void addPlayerStatus(rc.ctx, p.ctrl as Side, 'silenced', { n: 1, tick: 'po', by: rc.me, src: rc.src }),
});

// TRP-C13 Butterfingers
squareTrap({
  id: 'TRP-C13',
  icon: '🧈',
  long: 'Locks the card the intruder’s owner has held longest (Keepsakes are immune).',
  fire(rc, p) {
    const side = p.ctrl as Side;
    const hand = rc.s.players[side].hand.filter((c) => !c.keep);
    if (!hand.length) return;
    const oldest = [...hand].sort((a, b) => a.got - b.got || a.iid - b.iid)[0]!;
    oldest.locked = 3;
    oldest.lockBorn = rc.s.turn.seq;
    rc.ctx.log.emit({ t: 'CARD_LOCKED', side, iid: oldest.iid, turns: 3 });
  },
});

// TRP-C14 Trip Rope
squareTrap({
  id: 'TRP-C14',
  icon: '🪢',
  fire(rc, p) {
    freeze(rc, p, 1);
    mark(rc, p);
  },
});

// =============================================================================== RARE (12)

// TRP-R01 Shrapnel Mine
squareTrap({
  id: 'TRP-R01',
  icon: '💣',
  fire(rc, p) {
    const sq = p.sq;
    for (const q of piecesNear(rc, sq, 1, (x) => x.ctrl === p.ctrl && x.type === 'P' && x !== p)) kill(rc, q);
    if (alive(rc, p)) freeze(rc, p, 2);
  },
});

// TRP-R02 Poison Dart
attachedTrap({
  id: 'TRP-R02',
  icon: '🎯',
  fire(rc, info) {
    if (alive(rc, info.intruder))
      addStatus(rc.ctx, info.intruder, 'doomed', { n: 3, by: rc.me, src: rc.src });
  },
});

// TRP-R03 Lost Compass
squareTrap({
  id: 'TRP-R03',
  icon: '🧭',
  fire(rc, p) {
    const opts = emptyInFirstRanks(rc.ctx, p.color, 2);
    if (opts.length) displace(rc.ctx, p, rngPick(rc.s.rng, opts), 'teleport', rc.src);
  },
});

// TRP-R04 Hunter's Pit
squareTrap({
  id: 'TRP-R04',
  icon: '🏹',
  long: 'Your choice of Knight or Bishop stays secret until the pit springs.',
  extra: [T.type(['N', 'B'], { prompt: 'What does the pit hunt?' })],
  matches: (p, _rc, info) => p.type === (info.set.choice as PieceType | undefined),
  fire: (rc, p) => kill(rc, p),
});

// TRP-R05 Rook Cage
squareTrap({
  id: 'TRP-R05',
  icon: '⛓️',
  matches: (p) => p.type === 'R',
  fire(rc, p) {
    freeze(rc, p, 4);
    mark(rc, p);
  },
});

// TRP-R06 Pickpocket Trap
squareTrap({
  id: 'TRP-R06',
  icon: '🫳',
  fire(rc, p) {
    const side = p.ctrl as Side;
    const hand = rc.s.players[side].hand.filter((c) => !c.keep);
    if (hand.length) discardCard(rc.ctx, side, hand[rngInt(rc.s.rng, hand.length)]!.iid, rc.src);
  },
});

// TRP-R07 Bear Trap
squareTrap({
  id: 'TRP-R07',
  icon: '🐻',
  long: 'The extra move is banked for the start of your next turn.',
  fire(rc, p) {
    freeze(rc, p, 2);
    grantExtraMove(rc.ctx, rc.me, { src: rc.src });
  },
});

// TRP-R08 Cave-In
squareTrap({
  id: 'TRP-R08',
  icon: '🪨',
  fire(rc, p, info) {
    const around = neighbours(rc.s.boards[0]!, info.sq ?? p.sq);
    createEffect(rc.ctx, { k: 'rubble', owner: rc.me, src: rc.src, sqs: around, n: 3, tick: 'own' });
    freeze(rc, p, 1);
  },
});

// TRP-R09 Shockburst
attachedTrap({
  id: 'TRP-R09',
  icon: '🌩️',
  fire(rc, info) {
    if (info.sq === undefined) return;
    const c = info.sq;
    const w = W(rc.s);
    const around = piecesNear(rc, c, 1, (p) => p.sq !== c);
    // farthest-out first is irrelevant at distance 1; order by id for determinism
    for (const p of around.sort((a, b) => a.id - b.id)) {
      if (!alive(rc, p)) continue;
      const df = sgn((p.sq % w) - (c % w));
      const dr = sgn(Math.floor(p.sq / w) - Math.floor(c / w));
      push(rc.ctx, p, df, dr, 1, rc.src);
    }
  },
});

// TRP-R10 Parting Gift
attachedTrap({
  id: 'TRP-R10',
  icon: '🎁',
  fire(rc) {
    const ok = standable(rc.ctx, 0);
    const opts: number[] = [];
    for (let sq = 0; sq < rc.s.boards[0]!.cells.length; sq++)
      if (relRank(rc.s, sq, rc.me) === 1 && ok(sq)) opts.push(sq);
    if (opts.length) spawnPiece(rc.ctx, 'P', rc.me, rngPick(rc.s.rng, opts), { src: rc.src });
  },
});

// TRP-R11 Compulsion
squareTrap({
  id: 'TRP-R11',
  icon: '🧲',
  fire: (rc, p) =>
    void addPlayerStatus(rc.ctx, p.ctrl as Side, 'forcedMover', {
      n: 1,
      tick: 'po',
      by: rc.me,
      v: p.id,
      src: rc.src,
    }),
});

// TRP-R12 Scarecrow
squareTrap({
  id: 'TRP-R12',
  icon: '🎃',
  fire(rc, p) {
    const side = p.ctrl as Side;
    const group = [p, ...piecesNear(rc, p.sq, 1, (q) => q.ctrl === side && q !== p)];
    // Pieces nearest their own back rank move first so the others can follow.
    const back = (q: Piece) => relRank(rc.s, q.sq, q.color);
    for (const q of group.sort((a, b) => back(a) - back(b) || a.id - b.id))
      if (alive(rc, q)) push(rc.ctx, q, 0, backDir(q.color), 1, rc.src);
  },
});

// =============================================================================== EPIC (6)

// TRP-E01 Landmine
squareTrap({ id: 'TRP-E01', icon: '💥', fire: (rc, p) => kill(rc, p) });

// TRP-E02 Turncoat
squareTrap({
  id: 'TRP-E02',
  icon: '🎭',
  matches: (p) => p.type !== 'Q',
  fire: (rc, p) => void setController(rc.ctx, p, rc.me, 4, rc.me, rc.src),
});

// TRP-E03 Domino Blast
squareTrap({
  id: 'TRP-E03',
  icon: '🎆',
  fire(rc, p, info) {
    const at = info.sq ?? p.sq;
    const side = p.ctrl as Side;
    for (const q of piecesNear(rc, at, 2, (x) => x.ctrl === side).sort((a, b) => a.id - b.id)) {
      if (!alive(rc, q)) continue;
      if (q.type === 'P' || q.type === 'N') kill(rc, q);
      else freeze(rc, q, 2);
    }
  },
});

// TRP-E04 Trojan Pawn
attachedTrap({
  id: 'TRP-E04',
  icon: '🐎',
  pawnOnly: true,
  fire(rc, info) {
    if (alive(rc, info.intruder)) kill(rc, info.intruder);
  },
});

// TRP-E05 Time Bomb
squareTrap({
  id: 'TRP-E05',
  icon: '⏲️',
  anim: anim('trap.epic', '⏲️', { bespoke: 'timeBomb' }),
  fire: (rc, p) => void addStatus(rc.ctx, p, 'fuse', { n: 3, by: rc.me, src: rc.src }),
});

// TRP-E06 Oubliette
squareTrap({
  id: 'TRP-E06',
  icon: '🗝️',
  anim: anim('trap.epic', '🗝️', { bespoke: 'oubliette' }),
  fire: (rc, p) => void banish(rc.ctx, p, 4, rc.me, rc.src, 'firstTwoRanks'),
});

// =============================================================================== LEGENDARY (2)

// TRP-L01 Divine Retribution
defineCard({
  id: 'TRP-L01',
  icon: '⚖️',
  placement: 'set',
  long: 'Fires on the first enemy (non-king) capture of one of your non-pawn pieces: the capture is undone and the capturer destroyed (a Shielded capturer survives, but the capture is still undone).',
  targets: [],
  trap: {
    trigger: 'beforeCapture',
    anchor: 'none',
    matches: (_rc, info) =>
      !!info.intruder && info.intruder.type !== 'K' && !!info.victim && info.victim.type !== 'P',
    fire(rc, info) {
      if (!info.intruder) return 'negate';
      return destroyPiece(rc.ctx, info.intruder, 'trap', { src: rc.src }) ? 'reverse' : 'negate';
    },
  },
  resolve() {},
  anim: anim('trap.legendary', '⚖️', { bespoke: 'divineRetribution' }),
  tags: ['hidden', 'trap'],
});

// TRP-L02 No Man's Land
registerEffectKind({
  k: 'mines',
  name: "No Man's Land",
  icon: '💣',
  onLand(ctx, e, p) {
    if (p.ctrl === e.owner || p.ctrl === 2 || p.type === 'K' || ctx.visibleOnly) return;
    const sq = p.sq;
    ctx.log.emit({ t: 'ZONE_TRIGGERED', eid: e.id, k: e.k, sq });
    destroyPiece(ctx, p, 'trap', { src: e.src ?? 'TRP-L02' });
    const left = (e.sqs ?? []).filter((q) => q !== sq);
    if (left.length) setEffectSquares(ctx, e, left);
    else {
      removeEffect(ctx, e, 'spent');
      const pl = ctx.s.players[e.owner];
      pl.faceDown = pl.faceDown.filter((fd) => fd.id !== 'TRP-L02');
    }
  },
});
defineCard({
  id: 'TRP-L02',
  icon: '☠️',
  placement: 'set',
  long: 'Five hidden mines in the enemy half for 12 of your turns; only you see them. Each destroys the first enemy non-king piece to land on it (Shield saves the piece but spends the mine).',
  targets: [],
  trap: {
    trigger: 'none',
    anchor: 'none',
    expiry: 12,
    fire() {},
    onSet(rc) {
      const ok = standable(rc.ctx, 0);
      const enemyHalf: number[] = [];
      for (let sq = 0; sq < rc.s.boards[0]!.cells.length; sq++)
        if (relRank(rc.s, sq, rc.me) >= 4 && ok(sq)) enemyHalf.push(sq);
      const sqs = rngSample(rc.s.rng, enemyHalf, 5).sort((a, b) => a - b);
      createEffect(rc.ctx, { k: 'mines', owner: rc.me, src: rc.src, sqs, n: 12, tick: 'own', hidden: true });
    },
  },
  resolve() {},
  anim: anim('trap.legendary', '☠️', { bespoke: 'noMansLand' }),
  tags: ['hidden', 'trap', 'random'],
});
