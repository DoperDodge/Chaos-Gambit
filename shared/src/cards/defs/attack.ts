/** ATTACK (37): direct action against enemy pieces. Kings are immune unless a card names them. */
import { getPiece, kingOf } from '../../engine/board.js';
import { registerEffectKind } from '../../engine/kinds.js';
import { attackersOf, buildPosition } from '../../engine/movegen.js';
import { capturePiece } from '../../engine/moves.js';
import { guardBlocks } from '../../engine/mythic.js';
import { createEffect, removeEffect, setEffectSquares } from '../../engine/ops/effects.js';
import {
  banish,
  destroyPiece,
  displace,
  emptyInFirstRanks,
  push,
  setController,
  standable,
  swapPieces,
} from '../../engine/ops/pieces.js';
import { addPlayerStatus, grantExtraMove } from '../../engine/ops/player.js';
import { addStatus, expireStatus, hasStatus, removeStatus } from '../../engine/ops/status.js';
import { rngInt } from '../../engine/rng.js';
import type { GameState, Piece, Side } from '../../engine/types.js';
import { otherSide } from '../../engine/types.js';
import { defineCard } from '../catalog.js';
import { LISTENERS } from '../system.js';
import { emptySquareOk } from '../targets.js';
import type { PieceFilter, ResolveCtx } from '../types.js';
import {
  adj,
  adjacent,
  anim,
  areaAt,
  backDir,
  boardPieces,
  cheb,
  enemyPieces,
  F,
  fwd,
  isPawn,
  isSlider,
  lineAt,
  pc,
  rankShift,
  relRank,
  sgn,
  sqAt,
  stepToward,
  T,
  W,
} from './helpers.js';

const status = (rc: ResolveCtx, p: Piece, k: Parameters<typeof addStatus>[2], n: number) =>
  void addStatus(rc.ctx, p, k, { n, by: rc.me, src: rc.src });
const kill = (rc: ResolveCtx, p: Piece) => void destroyPiece(rc.ctx, p, 'card', { src: rc.src });
const alive = (s: GameState, p: Piece) => s.pieces.includes(p) && p.sq >= 0 && p.board === 0;

/** "Attack one enemy piece" cards: one enemy target, one effect. */
function oneTarget(
  id: string,
  icon: string,
  run: (rc: ResolveCtx, p: Piece) => void,
  filter?: PieceFilter,
  prompt = 'Choose an enemy piece.',
  extra: { long?: string; anim?: ReturnType<typeof anim> } = {},
) {
  defineCard({
    id,
    icon,
    placement: 'instant',
    ...(extra.long ? { long: extra.long } : {}),
    targets: [T.enemy(filter, { prompt })],
    resolve: (rc, picks) => run(rc, pc(rc, picks, 0)),
    ...(extra.anim ? { anim: extra.anim } : {}),
    wild: true,
  });
}

// =============================================================================== COMMON (14)

// ATK-C01 Shove
defineCard({
  id: 'ATK-C01',
  icon: '🫸',
  placement: 'instant',
  targets: [
    T.enemy((c, p) => adj(c.s, p.sq).some((sq) => emptySquareOk(c, sq)), {
      prompt: 'Choose an enemy piece to shove.',
    }),
    T.empty((c, sq, picks) => adjacent(c.s, pc(c, picks, 0).sq, sq), {
      prompt: 'Choose where it lands.',
      role: 'destination',
    }),
  ],
  resolve(rc, picks) {
    displace(rc.ctx, pc(rc, picks, 0), sqAt(picks[1]), 'push', rc.src);
  },
  anim: anim('attack.common', '🫸'),
  wild: true,
});

oneTarget(
  'ATK-C02',
  '💫',
  (rc, p) => status(rc, p, 'frozen', 1),
  undefined,
  'Choose an enemy piece to stun.',
);
oneTarget(
  'ATK-C03',
  '🚫',
  (rc, p) => status(rc, p, 'disarmed', 2),
  undefined,
  'Choose an enemy piece to disarm.',
);
oneTarget(
  'ATK-C04',
  '⛓️',
  (rc, p) => status(rc, p, 'slowed', 3),
  F.slider,
  'Choose an enemy rook, bishop or queen.',
);
oneTarget(
  'ATK-C05',
  '🪓',
  kill,
  (_c, p) => isPawn(p) && !p.moved,
  'Choose an enemy pawn that has not moved.',
);

// ATK-C06 Rust
defineCard({
  id: 'ATK-C06',
  icon: '🦀',
  placement: 'instant',
  targets: [],
  canPlay: (c) => (c.s.players[c.enemy].noCastle ? 'They already cannot castle.' : true),
  resolve(rc) {
    rc.s.players[rc.enemy].noCastle = true;
    rc.ctx.log.emit({ t: 'NARRATION', text: 'can no longer castle', side: rc.enemy });
  },
  wild: true,
});

oneTarget(
  'ATK-C07',
  '😤',
  (rc, p) => status(rc, p, 'provoked', 1),
  undefined,
  'Choose the enemy piece that must capture if it can.',
  { long: 'On their next turn, if that piece has a capture available, they must make one with it.' },
);

// ATK-C08 Pawn Punt
const puntTo = (c: { s: GameState }, p: Piece) => {
  if (!isPawn(p) || relRank(c.s, p.sq, p.color) < 2) return -1;
  return rankShift(c.s, p.sq, -fwd(p.ctrl));
};
oneTarget(
  'ATK-C08',
  '🦶',
  (rc, p) => {
    const to = puntTo(rc, p);
    if (to >= 0 && standable(rc.ctx, 0)(to)) displace(rc.ctx, p, to, 'push', rc.src);
  },
  (c, p) => {
    const to = puntTo(c, p);
    return to >= 0 && emptySquareOk(c, to);
  },
  'Choose an enemy pawn to punt back.',
);

oneTarget(
  'ATK-C09',
  '🦯',
  (rc, p) => status(rc, p, 'hobbled', 3),
  undefined,
  'Choose an enemy piece to hobble.',
  {
    long: 'For 3 of its owner’s turns it cannot move toward its own back rank.',
  },
);

// ATK-C10 Static Jam
defineCard({
  id: 'ATK-C10',
  icon: '📵',
  placement: 'instant',
  targets: [],
  resolve: (rc) =>
    void addPlayerStatus(rc.ctx, rc.enemy, 'jammed', {
      n: 2,
      tick: 'po',
      by: rc.me,
      src: rc.src,
      v: 'effect',
    }),
  wild: true,
});

oneTarget(
  'ATK-C11',
  '🔖',
  (rc, p) => status(rc, p, 'marked', 6),
  undefined,
  'Choose an enemy piece to mark.',
);

// ATK-C12 Sweep
defineCard({
  id: 'ATK-C12',
  icon: '🧹',
  placement: 'instant',
  targets: [],
  canPlay: (c) =>
    c.s.players[c.enemy].faceDown.some((fd) => !fd.seenBy?.includes(c.me))
      ? true
      : 'They have no hidden face-down card.',
  resolve(rc) {
    const cands = rc.s.players[rc.enemy].faceDown.filter((fd) => !fd.seenBy?.includes(rc.me));
    if (!cands.length) return;
    const fd = cands[rngInt(rc.s.rng, cands.length)]!;
    fd.seenBy = [...(fd.seenBy ?? []), rc.me];
    // Public: the sweeper learns the card and its owner already knows it.
    rc.ctx.log.emit({ t: 'CARD_REVEALED', side: rc.enemy, iid: fd.iid, card: fd.id, reason: 'sweep' });
  },
  tags: ['random'],
  wild: true,
});

// ATK-C13 Lasso
/** Same rank/file/diagonal, at least one empty square between, all squares between empty. */
function lassoLine(s: GameState, from: number, to: number): boolean {
  const w = W(s);
  const df = (to % w) - (from % w);
  const dr = Math.floor(to / w) - Math.floor(from / w);
  if (!(df === 0 || dr === 0 || Math.abs(df) === Math.abs(dr))) return false;
  const n = Math.max(Math.abs(df), Math.abs(dr));
  if (n < 2) return false;
  const sf = sgn(df);
  const sr = sgn(dr);
  for (let i = 1; i < n; i++) if (s.boards[0]!.cells[from + i * (sr * w + sf)] !== 0) return false;
  return true;
}
defineCard({
  id: 'ATK-C13',
  icon: '🪢',
  placement: 'instant',
  targets: [
    T.own((c, p) => enemyPieces(c).some((q) => lassoLine(c.s, p.sq, q.sq)), {
      prompt: 'Choose one of your pieces to throw the lasso.',
    }),
    T.enemy((c, q, picks) => lassoLine(c.s, pc(c, picks, 0).sq, q.sq), {
      prompt: 'Choose an enemy piece on a clear line from it.',
    }),
  ],
  resolve(rc, picks) {
    const me = pc(rc, picks, 0);
    const q = pc(rc, picks, 1);
    const to = stepToward(rc.s, q.sq, me.sq);
    if (standable(rc.ctx, 0)(to)) displace(rc.ctx, q, to, 'push', rc.src);
  },
  wild: true,
});

oneTarget('ATK-C14', '📌', (rc, p) => status(rc, p, 'needled', 2), F.pawn, 'Choose an enemy pawn.');

// =============================================================================== RARE (12)

// ATK-R01 Assassinate
const defended = (s: GameState, p: Piece) =>
  attackersOf(buildPosition(s, 0), p.sq, otherSide(p.ctrl as Side)).some((a) => a.ctrl === p.ctrl);
oneTarget(
  'ATK-R01',
  '🗡️',
  kill,
  (c, p) => (p.type === 'N' || p.type === 'B') && !defended(c.s, p),
  'Choose an undefended enemy knight or bishop.',
);

// ATK-R02 Snipe
/** The enemy piece a slider can snipe along each line (through exactly one blocker). */
function snipeTargets(s: GameState, p: Piece): number[] {
  if (!isSlider(p)) return [];
  const w = W(s);
  const h = s.boards[0]!.h;
  const dirs: [number, number][] = [];
  if (p.type !== 'B') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  if (p.type !== 'R') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  const out: number[] = [];
  for (const [df, dr] of dirs) {
    let f = p.sq % w;
    let r = Math.floor(p.sq / w);
    let blockers = 0;
    for (;;) {
      f += df;
      r += dr;
      if (f < 0 || r < 0 || f >= w || r >= h) break;
      const id = s.boards[0]!.cells[r * w + f]!;
      if (!id) continue;
      if (blockers === 0) {
        blockers = 1;
        continue;
      }
      const q = getPiece(s, id);
      if (q && q.ctrl !== p.ctrl && q.ctrl !== 2 && q.type !== 'K') out.push(q.sq);
      break;
    }
  }
  return out;
}
defineCard({
  id: 'ATK-R02',
  icon: '🔭',
  placement: 'instant',
  consumesMove: true,
  long: 'The slider lands on the captured piece’s square; the piece it fired through is untouched. It replaces your chess move this turn.',
  targets: [
    T.own((c, p) => snipeTargets(c.s, p).some((sq) => enemyPieces(c).some((q) => q.sq === sq)), {
      prompt: 'Choose one of your rooks, bishops or queens.',
    }),
    T.enemy((c, q, picks) => snipeTargets(c.s, pc(c, picks, 0)).includes(q.sq), {
      prompt: 'Choose the enemy piece behind the blocker.',
    }),
  ],
  resolve(rc, picks) {
    const shooter = pc(rc, picks, 0);
    const victim = pc(rc, picks, 1);
    const to = victim.sq;
    capturePiece(rc.ctx, victim, shooter);
    // A capture hook (Safety Net...) may have filled the square; then the shooter stays put.
    if (alive(rc.s, shooter) && standable(rc.ctx, 0)(to)) displace(rc.ctx, shooter, to, 'push', rc.src);
  },
  wild: true,
});

// ATK-R03 Poison Touch
oneTarget(
  'ATK-R03',
  '🐍',
  (rc, p) => status(rc, p, 'doomed', 4),
  undefined,
  'Choose an enemy piece to poison.',
  {
    anim: anim('attack.rare', '🐍'),
  },
);

// ATK-R04 Banish
oneTarget(
  'ATK-R04',
  '🕳️',
  (rc, p) => void banish(rc.ctx, p, 3, rc.me, rc.src),
  (_c, p) => p.type === 'N' || p.type === 'B' || p.type === 'R',
  'Choose an enemy knight, bishop or rook.',
);

// ATK-R05 Charm
oneTarget(
  'ATK-R05',
  '💘',
  (rc, p) => void setController(rc.ctx, p, rc.me, 2, rc.me, rc.src),
  F.pawn,
  'Choose an enemy pawn to charm.',
);

// ATK-R06 Gale Force
defineCard({
  id: 'ATK-R06',
  icon: '🌬️',
  placement: 'instant',
  targets: [
    T.line('rank', (c, _axis, i) => enemyPieces(c).some((p) => Math.floor(p.sq / W(c.s)) === i), {
      prompt: 'Choose a rank with enemy pieces.',
    }),
  ],
  resolve(rc, picks) {
    const rank = lineAt(rc.s, picks[0]);
    for (const p of enemyPieces(rc, (q) => q.type !== 'K' && rank.includes(q.sq)).sort((a, b) => a.id - b.id))
      push(rc.ctx, p, 0, backDir(p.color), 1, rc.src);
  },
  wild: true,
});

// ATK-R07 Chain Lightning
oneTarget('ATK-R07', '⚡', (rc, p) => {
  const around = enemyPieces(rc, (q) => q.type !== 'K' && q !== p && adjacent(rc.s, q.sq, p.sq));
  status(rc, p, 'frozen', 2);
  for (const q of around) status(rc, q, 'frozen', 1);
});

// ATK-R08 Hunter's Mark
oneTarget(
  'ATK-R08',
  '🏹',
  (rc, p) => {
    status(rc, p, 'marked', 5);
    status(rc, p, 'hunted', 5);
  },
  undefined,
  'Choose an enemy piece to hunt.',
  {
    long: 'Capturing it while it is still Marked gives you an extra move at once (or at the start of your next turn).',
  },
);
LISTENERS.captured.push((ctx, capturer, victim) => {
  if (!capturer || capturer.ctrl === 2) return;
  const hunted = victim.st.find((st) => st.k === 'hunted' && st.by === capturer.ctrl);
  if (hunted && hasStatus(victim, 'marked')) grantExtraMove(ctx, capturer.ctrl, { src: 'ATK-R08' });
});

// ATK-R09 Scramble
defineCard({
  id: 'ATK-R09',
  icon: '🔀',
  placement: 'instant',
  targets: [
    T.line(
      'rank',
      (c, _axis, i) => enemyPieces(c).filter((p) => Math.floor(p.sq / W(c.s)) === i).length >= 2,
      { prompt: 'Choose a rank with at least two enemy pieces.' },
    ),
  ],
  resolve(rc, picks) {
    const s = rc.s;
    const rank = lineAt(s, picks[0]);
    // A ready Parry Terry parries the shuffle and keeps his square.
    const group = enemyPieces(rc, (q) => q.type !== 'K' && rank.includes(q.sq))
      .filter((q) => !guardBlocks(rc.ctx, q))
      .sort((a, b) => a.sq - b.sq);
    while (group.length > 4) group.splice(rngInt(s.rng, group.length), 1);
    const sqs = group.map((p) => p.sq);
    const order = [...sqs];
    for (let i = order.length - 1; i > 0; i--) {
      const j = rngInt(s.rng, i + 1);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const b = s.boards[0]!;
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
  tags: ['random'],
  wild: true,
});

// ATK-R10 Purge
defineCard({
  id: 'ATK-R10',
  icon: '🧽',
  placement: 'instant',
  long: 'Strips every status the enemy’s cards put on pieces in the area (good or bad), and removes the area’s squares from the enemy’s zones.',
  targets: [T.area(3, 3, undefined, { prompt: 'Choose a 3×3 area to purge.' })],
  resolve(rc, picks) {
    const s = rc.s;
    const sqs = areaAt(s, picks[0], 3, 3);
    for (const p of boardPieces(s, (q) => sqs.includes(q.sq)))
      for (const st of [...p.st]) {
        if (st.by !== rc.enemy || !alive(s, p) || st.k === 'decoy') continue;
        // Control and transformations revert; everything else (Doomed, Fuse...) just ends.
        if (st.k === 'controlled' || st.k === 'transformed') expireStatus(rc.ctx, p, st);
        else removeStatus(rc.ctx, p, (x) => x === st, 'purged');
      }
    for (const e of [...s.effects]) {
      if (e.owner !== rc.enemy || e.board !== 0 || !e.sqs?.some((q) => sqs.includes(q))) continue;
      const left = e.sqs.filter((q) => !sqs.includes(q));
      if (left.length) setEffectSquares(rc.ctx, e, left);
      else removeEffect(rc.ctx, e, 'purged');
    }
  },
  wild: true,
});

// ATK-R11 Concussion
defineCard({
  id: 'ATK-R11',
  icon: '💥',
  placement: 'instant',
  targets: [
    T.enemy((c, p) => enemyPieces(c).some((q) => q !== p && adjacent(c.s, p.sq, q.sq)), {
      prompt: 'Choose an enemy piece next to another one.',
    }),
    T.enemy((c, q, picks) => adjacent(c.s, pc(c, picks, 0).sq, q.sq), {
      prompt: 'And an adjacent enemy piece.',
    }),
  ],
  resolve(rc, picks) {
    status(rc, pc(rc, picks, 0), 'frozen', 1);
    status(rc, pc(rc, picks, 1), 'frozen', 1);
  },
  wild: true,
});

// ATK-R12 Pincer
function pincered(s: GameState, p: Piece, me: Side): boolean {
  const w = W(s);
  const h = s.boards[0]!.h;
  const f = p.sq % w;
  const r = Math.floor(p.sq / w);
  const mine = (ff: number, rr: number) => {
    if (ff < 0 || rr < 0 || ff >= w || rr >= h) return false;
    const id = s.boards[0]!.cells[rr * w + ff];
    return !!id && getPiece(s, id)?.ctrl === me;
  };
  for (const [df, dr] of [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ] as const)
    if (mine(f + df, r + dr) && mine(f - df, r - dr)) return true;
  return false;
}
oneTarget(
  'ATK-R12',
  '🗜️',
  kill,
  (c, p) => p.type !== 'Q' && pincered(c.s, p, c.me),
  'Choose an enemy piece caught between two of yours.',
);

// =============================================================================== EPIC (8)

// ATK-E01 Meteor Strike
registerEffectKind({
  k: 'meteor',
  name: 'Meteor Strike',
  icon: '☄️',
  onTurnStart(ctx, e, side) {
    if (side !== e.owner || e.born === ctx.s.turn.seq) return;
    const sqs = e.sqs ?? [];
    removeEffect(ctx, e, 'spent');
    ctx.log.emit({ t: 'FX', key: 'meteor', board: 0, sqs });
    for (const p of boardPieces(ctx.s, (q) => q.type !== 'K' && sqs.includes(q.sq)).sort(
      (a, b) => a.id - b.id,
    ))
      destroyPiece(ctx, p, 'hazard', { src: e.src ?? 'ATK-E01' });
  },
});
defineCard({
  id: 'ATK-E01',
  icon: '☄️',
  placement: 'persistent',
  long: 'Both players see where it will land. At the start of your next turn every non-king piece in the area is destroyed — yours too (Shield saves a piece).',
  targets: [T.area(3, 3, undefined, { prompt: 'Choose where the meteor lands (3×3).' })],
  resolve(rc, picks) {
    createEffect(rc.ctx, {
      k: 'meteor',
      owner: rc.me,
      src: rc.src,
      sqs: areaAt(rc.s, picks[0], 3, 3),
      n: -1,
      tick: 'none',
    });
  },
  anim: anim('attack.epic', '☄️', { bespoke: 'meteor' }),
  tags: ['zone', 'telegraphed'],
  wild: true,
});

// ATK-E02 Execution
oneTarget(
  'ATK-E02',
  '🪓',
  kill,
  (_c, p) => hasStatus(p, 'frozen') || hasStatus(p, 'marked'),
  'Choose a Frozen or Marked enemy piece.',
  { anim: anim('attack.epic', '🪓') },
);

// ATK-E03 Possession
oneTarget(
  'ATK-E03',
  '👁️',
  (rc, p) => void setController(rc.ctx, p, rc.me, 2, rc.me, rc.src),
  F.nonQueen,
  'Choose an enemy piece (not the queen) to possess.',
  { anim: anim('attack.epic', '👁️', { bespoke: 'possession' }) },
);

// ATK-E04 Return to Sender
function homeFor(rc: ResolveCtx, p: Piece): number | null {
  const ok = standable(rc.ctx, 0);
  if (p.origin >= 0 && ok(p.origin)) return p.origin;
  const opts = emptyInFirstRanks(rc.ctx, p.color, 2);
  if (!opts.length) return null;
  return [...opts].sort((a, b) => cheb(rc.s, a, p.origin) - cheb(rc.s, b, p.origin) || a - b)[0]!;
}
oneTarget(
  'ATK-E04',
  '📮',
  (rc, p) => {
    const to = homeFor(rc, p);
    if (to !== null && to !== p.sq) displace(rc.ctx, p, to, 'teleport', rc.src);
    status(rc, p, 'frozen', 2);
  },
  undefined,
  'Choose an enemy piece to send home.',
);

// ATK-E05 Scorched Vanguard
defineCard({
  id: 'ATK-E05',
  icon: '🔥',
  placement: 'instant',
  targets: [],
  canPlay: (c) => (enemyPieces(c, isPawn).length ? true : 'The enemy has no pawns.'),
  resolve(rc) {
    const pawns = enemyPieces(rc, (p) => isPawn(p) && !hasStatus(p, 'shielded'));
    const adv = (p: Piece) => relRank(rc.s, p.sq, p.color);
    for (let n = 0; n < 2 && pawns.length; n++) {
      const best = Math.max(...pawns.map(adv));
      const top = pawns.filter((p) => adv(p) === best);
      const p = top[rngInt(rc.s.rng, top.length)]!;
      pawns.splice(pawns.indexOf(p), 1);
      kill(rc, p);
    }
  },
  tags: ['random'],
  wild: true,
});

// ATK-E06 Thunderclap
defineCard({
  id: 'ATK-E06',
  icon: '🌩️',
  placement: 'instant',
  targets: [T.line('either', undefined, { prompt: 'Choose a rank or file.' })],
  resolve(rc, picks) {
    const line = lineAt(rc.s, picks[0]);
    for (const p of enemyPieces(rc, (q) => q.type !== 'K' && line.includes(q.sq)).sort(
      (a, b) => a.id - b.id,
    )) {
      if (isPawn(p)) kill(rc, p);
      else if (p.type !== 'Q') status(rc, p, 'frozen', 2);
    }
  },
  anim: anim('attack.epic', '🌩️'),
  wild: true,
});

// ATK-E07 Gravity Crush
const idle = (s: GameState, p: Piece) => {
  const turns = s.turn.ownTurn[p.color as Side];
  return p.lastMoved === undefined ? turns >= 3 : turns - p.lastMoved >= 3;
};
oneTarget(
  'ATK-E07',
  '🪨',
  kill,
  (c, p) => idle(c.s, p),
  'Choose an enemy piece that has not moved in their last 3 turns.',
  {
    long: 'Counts chess moves only: being pushed or teleported by a card is not moving.',
  },
);

// ATK-E08 Shockwave
defineCard({
  id: 'ATK-E08',
  icon: '💢',
  placement: 'instant',
  long: 'Each enemy piece next to yours is blasted 2 squares straight away from it; one that can’t travel the full 2 squares (edge or blocker) is destroyed instead.',
  targets: [
    T.own((c, p) => enemyPieces(c).some((q) => adjacent(c.s, p.sq, q.sq)), {
      prompt: 'Choose one of your pieces next to an enemy piece.',
    }),
  ],
  resolve(rc, picks) {
    const s = rc.s;
    const c = pc(rc, picks, 0);
    const w = W(s);
    const h = s.boards[0]!.h;
    const ok = standable(rc.ctx, 0);
    for (const q of enemyPieces(rc, (p) => p.type !== 'K' && adjacent(s, p.sq, c.sq)).sort(
      (a, b) => a.id - b.id,
    )) {
      if (!alive(s, q)) continue;
      const df = sgn((q.sq % w) - (c.sq % w));
      const dr = sgn(Math.floor(q.sq / w) - Math.floor(c.sq / w));
      const f2 = (q.sq % w) + 2 * df;
      const r2 = Math.floor(q.sq / w) + 2 * dr;
      const one = q.sq + dr * w + df;
      const two = r2 * w + f2;
      const fits = f2 >= 0 && r2 >= 0 && f2 < w && r2 < h && ok(one) && ok(two);
      if (fits) displace(rc.ctx, q, two, 'push', rc.src);
      else kill(rc, q);
    }
  },
  anim: anim('attack.epic', '💢'),
  wild: true,
});

// =============================================================================== LEGENDARY (3)

oneTarget(
  'ATK-L01',
  '✨',
  (rc, p) => {
    kill(rc, p);
    addPlayerStatus(rc.ctx, rc.enemy, 'silenced', { n: 2, tick: 'po', by: rc.me, src: rc.src });
  },
  undefined,
  'Choose any enemy piece to smite.',
  { anim: anim('attack.legendary', '✨', { bespoke: 'divineSmite' }) },
);

defineCard({
  id: 'ATK-L02',
  icon: '🛰️',
  placement: 'instant',
  long: 'Every non-king piece on the file is destroyed, yours included (Shield saves a piece).',
  targets: [T.line('file', undefined, { prompt: 'Choose a file to strike.' })],
  resolve(rc, picks) {
    const file = lineAt(rc.s, picks[0]);
    for (const p of boardPieces(rc.s, (q) => q.type !== 'K' && file.includes(q.sq)).sort(
      (a, b) => a.id - b.id,
    ))
      kill(rc, p);
  },
  anim: anim('attack.legendary', '🛰️', { bespoke: 'orbitalLance' }),
  wild: true,
});

defineCard({
  id: 'ATK-L03',
  icon: '👑',
  placement: 'instant',
  long: 'Their king trades places with the chosen piece; this may put them in check. They lose castling rights.',
  targets: [T.enemy(undefined, { prompt: 'Choose the enemy piece that takes the king’s place.' })],
  canPlay: (c) => (kingOf(c.s, c.enemy) ? true : 'The enemy king is not on the board.'),
  resolve(rc, picks) {
    const k = kingOf(rc.s, rc.enemy);
    if (!k) return;
    swapPieces(rc.ctx, k, pc(rc, picks, 0), rc.src);
    rc.s.players[rc.enemy].noCastle = true;
  },
  anim: anim('attack.legendary', '👑', { bespoke: 'coup' }),
  wild: true,
});
