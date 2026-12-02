/** EFFECT (58): buffs, utility, card economy. */
import { getPiece, kingOf } from '../../engine/board.js';
import { registerEffectKind } from '../../engine/kinds.js';
import { buildPosition, inCheck } from '../../engine/movegen.js';
import { createEffect } from '../../engine/ops/effects.js';
import {
  displace,
  forgetPiece,
  spawnPiece,
  standable,
  swapPieces,
  transform,
} from '../../engine/ops/pieces.js';
import {
  addPlayerStatus,
  addReveal,
  getPlayerStatus,
  grantExtraMove,
  grantExtraTurn,
  removePlayerStatus,
} from '../../engine/ops/player.js';
import { addStatus, cleanse, NEGATIVE_STATUSES, removeStatus } from '../../engine/ops/status.js';
import type { Ctx } from '../../engine/registry.js';
import { EventLog } from '../../engine/events.js';
import { rngInt, rngPick } from '../../engine/rng.js';
import { cloneState, deepClone } from '../../engine/state.js';
import type { GameState, Piece, PieceType, Side } from '../../engine/types.js';
import { defineCard } from '../catalog.js';
import { LISTENERS } from '../system.js';
import { emptySquareOk } from '../targets.js';
import type { PlayCtx } from '../types.js';
import { addWheelCharges, deliver, discardCard, newInstance, spinWheel, type WheelKind } from '../wheel.js';
import { mustCard } from '../catalog.js';
import './common.js';
import {
  adj,
  adjacent,
  anim,
  cardAt,
  cheb,
  fwd,
  isPawn,
  ownPieces,
  pc,
  piecesOn,
  rankShift,
  relRank,
  sqAt,
  T,
  typeAt,
} from './helpers.js';

/** Would swapping my king with `p` leave my king attacked? */
function kingSwapSafe(c: PlayCtx, p: Piece): boolean {
  const k = kingOf(c.s, c.me);
  if (!k) return false;
  const sim = cloneState(c.s);
  const sk = sim.pieces.find((x) => x.id === k.id)!;
  const sp = sim.pieces.find((x) => x.id === p.id)!;
  const b = sim.boards[0]!;
  [sk.sq, sp.sq] = [sp.sq, sk.sq];
  b.cells[sk.sq] = sk.id;
  b.cells[sp.sq] = sp.id;
  return !inCheck(buildPosition(sim, 0), c.me);
}

/** A piece standing next to a standable empty square. */
const canStep = (c: PlayCtx, p: Piece) => adj(c.s, p.sq).some((q) => emptySquareOk(c, q));

const statusCard = (
  id: string,
  icon: string,
  k: Parameters<typeof addStatus>[2],
  n: number,
  filter?: (c: PlayCtx, p: Piece) => boolean,
  tick: 'po' | 'turn' = 'po',
  prompt?: string,
) =>
  defineCard({
    id,
    icon,
    placement: 'instant',
    targets: [T.own(filter ? (c, p) => filter(c, p) : undefined, { ...(prompt ? { prompt } : {}) })],
    resolve(rc, picks) {
      addStatus(rc.ctx, pc(rc, picks, 0), k, { n, tick, by: rc.me, src: rc.src });
    },
    anim: anim(`effect.${n >= 3 ? 'rare' : 'common'}`, icon),
    wild: true,
  });

// =============================================================================== COMMON (28)

const unmarked = (_c: PlayCtx, p: Piece) => !p.st.some((st) => st.k === 'marked');
statusCard('EFF-C01', '🛡️', 'shielded', 2, unmarked, 'po', 'Choose one of your pieces to shield.');
statusCard('EFF-C02', '👟', 'quickStep', 1, undefined, 'turn', 'Choose the piece that will move twice.');

defineCard({
  id: 'EFF-C03',
  icon: '🥠',
  placement: 'instant',
  targets: [],
  resolve: (rc) => void spinWheel(rc.ctx, rc.me, { kind: 'cr', how: rc.src }),
  wild: true,
});

defineCard({
  id: 'EFF-C04',
  icon: '👀',
  placement: 'instant',
  targets: [],
  resolve: (rc) => addReveal(rc.ctx, rc.me, 'hand', 1, 'turn'),
  wild: true,
});

defineCard({
  id: 'EFF-C05',
  icon: '↔️',
  placement: 'instant',
  free: true,
  targets: [
    T.own((c, p) => canStep(c, p), { prompt: 'Choose one of your pieces.' }),
    T.empty((c, sq, picks) => adjacent(c.s, pc(c, picks, 0).sq, sq), {
      prompt: 'Choose an adjacent empty square.',
      role: 'destination',
    }),
  ],
  resolve: (rc, picks) => displace(rc.ctx, pc(rc, picks, 0), sqAt(picks[1]), 'step', rc.src),
  wild: true,
});

statusCard(
  'EFF-C06',
  '⏩',
  'doubleTime',
  1,
  (_c, p) => isPawn(p) && !p.moved,
  'turn',
  'Choose an unmoved pawn.',
);

defineCard({
  id: 'EFF-C07',
  icon: '⏪',
  placement: 'instant',
  free: true,
  targets: [
    T.own(
      (c, p) => {
        if (!isPawn(p) || relRank(c.s, p.sq, p.color) < 2) return false;
        const back = rankShift(c.s, p.sq, -fwd(p.ctrl));
        return back >= 0 && emptySquareOk(c, back);
      },
      { prompt: 'Choose a pawn to step back.' },
    ),
  ],
  resolve(rc, picks) {
    const p = pc(rc, picks, 0);
    displace(rc.ctx, p, rankShift(rc.s, p.sq, -fwd(p.ctrl)), 'step', rc.src);
  },
  wild: true,
});

statusCard('EFF-C08', '🐸', 'ghost', 1, undefined, 'turn', 'Choose the piece that may move through others.');

defineCard({
  id: 'EFF-C09',
  icon: '🐇',
  placement: 'instant',
  targets: [T.own((_c, p) => p.type === 'B', { prompt: 'Choose one of your bishops.' })],
  resolve: (rc, picks) =>
    void addStatus(rc.ctx, pc(rc, picks, 0), 'moveAs', {
      n: 1,
      tick: 'turn',
      by: rc.me,
      v: 'N',
      src: rc.src,
    }),
  wild: true,
});

defineCard({
  id: 'EFF-C10',
  icon: '🩰',
  placement: 'instant',
  targets: [T.own((_c, p) => p.type === 'R', { prompt: 'Choose one of your rooks.' })],
  resolve: (rc, picks) =>
    void addStatus(rc.ctx, pc(rc, picks, 0), 'moveAs', {
      n: 1,
      tick: 'turn',
      by: rc.me,
      v: 'B',
      src: rc.src,
    }),
  wild: true,
});

defineCard({
  id: 'EFF-C11',
  icon: '👣',
  placement: 'instant',
  targets: [],
  canPlay: (c) => (kingOf(c.s, c.me) ? true : 'No king on the board.'),
  resolve(rc) {
    const k = kingOf(rc.s, rc.me);
    if (k)
      addStatus(rc.ctx, k, 'kingStride', { n: 1, tick: 'turn', by: rc.me, src: rc.src, allowKing: true });
  },
  wild: true,
});

defineCard({
  id: 'EFF-C12',
  icon: '🃏',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    rc.s.turn.bonusCards++;
  },
  wild: true,
});

defineCard({
  id: 'EFF-C13',
  icon: '🍀',
  placement: 'instant',
  targets: [],
  resolve: (rc) => addWheelCharges(rc.ctx, rc.me, 'wheelRareBoost', 2, rc.src),
  wild: true,
});

defineCard({
  id: 'EFF-C14',
  icon: '🔮',
  placement: 'instant',
  targets: [],
  resolve: (rc) => addWheelCharges(rc.ctx, rc.me, 'foresight', 1, rc.src),
  wild: true,
});

defineCard({
  id: 'EFF-C15',
  icon: '🧼',
  placement: 'instant',
  targets: [
    T.own((_c, p) => p.st.some((st) => NEGATIVE_STATUSES.has(st.k)), {
      prompt: 'Choose a piece with a negative status.',
    }),
  ],
  resolve: (rc, picks) => void cleanse(rc.ctx, pc(rc, picks, 0)),
  wild: true,
});

defineCard({
  id: 'EFF-C16',
  icon: '📯',
  placement: 'instant',
  targets: [
    T.captured((_c, rec) => rec.type === 'P', { prompt: 'Choose a captured pawn.' }),
    T.empty((c, sq) => relRank(c.s, sq, c.me) === 1, {
      prompt: 'Choose an empty square on your 2nd rank.',
      role: 'destination',
    }),
  ],
  resolve(rc, picks) {
    const i = picks[0]!.k === 'cap' ? picks[0]!.i : -1;
    const rec = rc.s.players[rc.me].captured[i];
    if (!rec) return;
    rc.s.players[rc.me].captured.splice(i, 1);
    spawnPiece(rc.ctx, 'P', rc.me, sqAt(picks[1]), { src: rc.src });
  },
  wild: true,
});

defineCard({
  id: 'EFF-C17',
  icon: '🤼',
  placement: 'instant',
  free: true,
  targets: [
    T.own((c, p) => ownPieces(c).some((q) => q !== p && Math.floor(q.sq / 8) === Math.floor(p.sq / 8)), {
      prompt: 'Choose a piece.',
    }),
    T.own((c, p, picks) => Math.floor(p.sq / 8) === Math.floor(pc(c, picks, 0).sq / 8), {
      prompt: 'Choose a piece on the same rank.',
    }),
  ],
  resolve: (rc, picks) => swapPieces(rc.ctx, pc(rc, picks, 0), pc(rc, picks, 1), rc.src),
  wild: true,
});

registerEffectKind({
  k: 'phalanx',
  name: 'Phalanx',
  icon: '🛡️',
  rule(e, rules) {
    rules.phalanx[e.owner] = true;
  },
});
defineCard({
  id: 'EFF-C18',
  icon: '🧱',
  placement: 'persistent',
  targets: [],
  resolve: (rc) => void createEffect(rc.ctx, { k: 'phalanx', owner: rc.me, src: rc.src, n: 2, tick: 'own' }),
  wild: true,
});

statusCard('EFF-C19', '🥊', 'brawler', 1, (_c, p) => isPawn(p), 'turn', 'Choose a pawn.');
statusCard('EFF-C20', '🐍', 'sidewinder', 1, (_c, p) => isPawn(p), 'turn', 'Choose a pawn.');

defineCard({
  id: 'EFF-C21',
  icon: '🔁',
  placement: 'instant',
  targets: [T.held((_c, card) => !card.keep, { prompt: 'Choose a held card to trade in.' })],
  cost(rc, picks) {
    const card = discardCard(rc.ctx, rc.me, cardAt(picks[0]), rc.src, { reveal: true });
    if (card) rc.memo.traded = card.id;
  },
  resolve(rc) {
    const id = rc.memo.traded as string | undefined;
    if (!id) return;
    const rarity = mustCard(id).rarity;
    spinWheel(rc.ctx, rc.me, { kind: rarity as WheelKind, how: rc.src, exclude: new Set([id]) });
  },
  wild: false,
});

defineCard({
  id: 'EFF-C22',
  icon: '↩️',
  placement: 'instant',
  free: true,
  targets: [],
  canPlay(c) {
    const lm = c.s.players[c.me].lastMove;
    if (!lm) return 'You have not moved yet.';
    if (lm.capture) return 'Your last move was a capture.';
    const p = getPiece(c.s, lm.pid);
    if (!p || p.board !== 0 || p.sq !== lm.to) return 'That piece is no longer where it moved.';
    if (p.type === 'K') return 'Kings cannot be taken back.';
    return emptySquareOk(c, lm.from) ? true : 'Its previous square is not empty.';
  },
  resolve(rc) {
    const lm = rc.s.players[rc.me].lastMove!;
    const p = getPiece(rc.s, lm.pid)!;
    displace(rc.ctx, p, lm.from, 'step', rc.src);
    rc.s.players[rc.me].lastMove = null;
  },
  wild: true,
});

defineCard({
  id: 'EFF-C23',
  icon: '💰',
  placement: 'instant',
  targets: [],
  resolve: (rc) =>
    void addPlayerStatus(rc.ctx, rc.me, 'looter', { n: 4, tick: 'own', by: rc.me, src: rc.src }),
  wild: true,
});

defineCard({
  id: 'EFF-C24',
  icon: '🎒',
  placement: 'instant',
  targets: [],
  resolve: (rc) =>
    void addPlayerStatus(rc.ctx, rc.me, 'slotBonus', { n: 6, tick: 'own', by: rc.me, src: rc.src, v: 1 }),
  wild: true,
});

defineCard({
  id: 'EFF-C25',
  icon: '🏷️',
  placement: 'instant',
  targets: [T.held((_c, card) => !card.keep, { prompt: 'Discard a held card.' })],
  cost: (rc, picks) => void discardCard(rc.ctx, rc.me, cardAt(picks[0]), rc.src, { reveal: true }),
  resolve: (rc) => addWheelCharges(rc.ctx, rc.me, 'wheelMinRare', 1, rc.src),
});

statusCard(
  'EFF-C26',
  '🫥',
  'cloak',
  2,
  (_c, p) => !p.st.some((st) => st.k === 'marked'),
  'po',
  'Choose a piece to cloak.',
);
statusCard('EFF-C27', '💪', 'resolve', 3, undefined, 'po', 'Choose a piece to steel.');

/** Escort: the pawn and its partner both step forward; whichever is in front moves first. */
function escortMoves(c: { s: GameState }, pawn: Piece, mate: Piece): [Piece, number][] | null {
  const pf = rankShift(c.s, pawn.sq, fwd(pawn.ctrl));
  const mf = rankShift(c.s, mate.sq, fwd(mate.ctrl));
  if (pf < 0 || mf < 0) return null;
  const last = pawn.ctrl === 0 ? c.s.boards[0]!.h - 1 : 0;
  if (Math.floor(pf / 8) === last) return null;
  const free = (sq: number, other: Piece) => sq === other.sq || c.s.boards[0]!.cells[sq] === 0;
  if (!free(pf, mate) || !free(mf, pawn)) return null;
  return pf === mate.sq
    ? [
        [mate, mf],
        [pawn, pf],
      ]
    : [
        [pawn, pf],
        [mate, mf],
      ];
}
defineCard({
  id: 'EFF-C28',
  icon: '🚶',
  placement: 'instant',
  free: true,
  targets: [
    T.own(
      (c, p) =>
        isPawn(p) && ownPieces(c).some((q) => q !== p && adjacent(c.s, p.sq, q.sq) && !!escortMoves(c, p, q)),
      {
        prompt: 'Choose a pawn.',
      },
    ),
    T.own((c, q, picks) => adjacent(c.s, pc(c, picks, 0).sq, q.sq) && !!escortMoves(c, pc(c, picks, 0), q), {
      prompt: 'Choose an adjacent piece to escort it.',
    }),
  ],
  resolve(rc, picks) {
    const plan = escortMoves(rc, pc(rc, picks, 0), pc(rc, picks, 1));
    const ok = standable(rc.ctx, 0);
    if (!plan) return;
    for (const [p, to] of plan) if (ok(to) || p.sq === to) displace(rc.ctx, p, to, 'step', rc.src);
  },
  wild: true,
});

// =============================================================================== RARE (18)

defineCard({
  id: 'EFF-R01',
  icon: '🛡️',
  placement: 'instant',
  targets: [
    T.own(unmarked, { prompt: 'Choose up to 3 of your pieces to shield.' }),
    T.own(unmarked, { optional: true, prompt: 'Another piece (or Done).' }),
    T.own(unmarked, { optional: true, prompt: 'A third piece (or Done).' }),
  ],
  resolve(rc, picks) {
    picks.forEach((_, i) =>
      addStatus(rc.ctx, pc(rc, picks, i), 'shielded', { n: 2, by: rc.me, src: rc.src }),
    );
  },
  wild: true,
});

statusCard('EFF-R02', '💨', 'hasted', 3, undefined, 'po', 'Choose a piece to haste.');

defineCard({
  id: 'EFF-R03',
  icon: '🎖️',
  placement: 'instant',
  targets: [
    T.own((c, p) => isPawn(p) && relRank(c.s, p.sq, p.color) >= 4, {
      prompt: 'Choose a pawn on rank 5 or beyond.',
    }),
    T.type(['N', 'B'], { prompt: 'Knight or bishop?' }),
  ],
  resolve: (rc, picks) => void transform(rc.ctx, pc(rc, picks, 0), typeAt(picks[1]), null, rc.me, rc.src),
  wild: true,
});

statusCard('EFF-R04', '👻', 'ghost', 3, undefined, 'po', 'Choose a piece to phase.');

defineCard({
  id: 'EFF-R05',
  icon: '🔗',
  placement: 'instant',
  targets: [
    T.own(undefined, { prompt: 'Choose two of your pieces to link.' }),
    T.own(undefined, { prompt: 'And the second.' }),
  ],
  resolve(rc, picks) {
    const a = pc(rc, picks, 0);
    const b = pc(rc, picks, 1);
    addStatus(rc.ctx, a, 'soulbound', { n: 5, tick: 'own', by: rc.me, src: rc.src, v: b.id });
    addStatus(rc.ctx, b, 'soulbound', { n: 5, tick: 'own', by: rc.me, src: rc.src, v: a.id });
  },
  wild: true,
});
LISTENERS.captured.push((ctx, _cap, victim) => {
  const st = victim.st.find((x) => x.k === 'soulbound');
  if (!st || victim.ctrl === 2) return;
  const partner = getPiece(ctx.s, st.v as number);
  if (partner) removeStatus(ctx, partner, (x) => x.k === 'soulbound', 'link broken');
  grantExtraMove(ctx, victim.ctrl, { src: 'EFF-R05' });
});

defineCard({
  id: 'EFF-R06',
  icon: '🦹',
  placement: 'instant',
  long: 'Keepsake cards cannot be stolen; if every card they hold is a Keepsake, the heist comes up empty.',
  targets: [],
  canPlay: (c) => (c.s.players[c.enemy].hand.length > 0 ? true : 'The enemy holds no cards.'),
  resolve(rc) {
    const theirs = rc.s.players[rc.enemy].hand.filter((x) => !x.keep);
    if (!theirs.length) return;
    const card = theirs[rngInt(rc.s.rng, theirs.length)]!;
    rc.s.players[rc.enemy].hand = rc.s.players[rc.enemy].hand.filter((x) => x !== card);
    rc.ctx.log.emit({ t: 'CARD_STOLEN', from: rc.enemy, to: rc.me, iid: card.iid, card: card.id });
    deliver(rc.ctx, rc.me, newInstance(rc.ctx, card.id), mustCard(card.id).rarity, 0, 'grant', rc.src);
  },
  tags: ['random'],
  wild: true,
});

defineCard({
  id: 'EFF-R07',
  icon: '🌬️',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    spinWheel(rc.ctx, rc.me, { how: rc.src });
    spinWheel(rc.ctx, rc.me, { how: rc.src });
  },
  wild: true,
});

defineCard({
  id: 'EFF-R08',
  icon: '🪞',
  placement: 'instant',
  targets: [
    T.empty((c, sq) => relRank(c.s, sq, c.me) < 4 && relRank(c.s, sq, c.me) > 0, {
      prompt: 'Choose an empty square in your half.',
    }),
  ],
  resolve(rc, picks) {
    const p = spawnPiece(rc.ctx, 'P', rc.me, sqAt(picks[0]), { src: rc.src, noPromote: true });
    addStatus(rc.ctx, p, 'decoy', { n: 5, tick: 'own', by: rc.me, src: rc.src, force: true });
  },
  wild: true,
});

defineCard({
  id: 'EFF-R09',
  icon: '🚪',
  placement: 'instant',
  free: true,
  targets: [
    T.own(
      (c, p) => {
        const k = kingOf(c.s, c.me);
        return !!k && cheb(c.s, k.sq, p.sq) <= 2 && kingSwapSafe(c, p);
      },
      { prompt: 'Choose a piece within 2 squares of your king to swap with.' },
    ),
  ],
  resolve(rc, picks) {
    const k = kingOf(rc.s, rc.me)!;
    swapPieces(rc.ctx, k, pc(rc, picks, 0), rc.src);
  },
  wild: true,
});

defineCard({
  id: 'EFF-R10',
  icon: '📜',
  placement: 'instant',
  targets: [
    T.empty((c, sq) => relRank(c.s, sq, c.me) === 1, { prompt: 'Choose an empty square on your 2nd rank.' }),
    T.empty((c, sq) => relRank(c.s, sq, c.me) === 1, {
      optional: true,
      prompt: 'A second square (or Done).',
    }),
  ],
  resolve(rc, picks) {
    for (const pk of picks) spawnPiece(rc.ctx, 'P', rc.me, sqAt(pk), { src: rc.src, frozen: 1 });
  },
  wild: true,
});

defineCard({
  id: 'EFF-R11',
  icon: '🐴',
  placement: 'instant',
  targets: [T.own((_c, p) => isPawn(p), { prompt: 'Choose a pawn to become a knight.' })],
  resolve: (rc, picks) => void transform(rc.ctx, pc(rc, picks, 0), 'N', 3, rc.me, rc.src),
  wild: true,
});

statusCard('EFF-R12', '👁️', 'sentinel', 4, undefined, 'po', 'Choose the piece the sentinel guards.');
LISTENERS.moved.push((ctx, mover) => {
  if (mover.type === 'K' || mover.ctrl === 2) return;
  for (const q of ctx.s.pieces) {
    if (q.board !== 0 || q.sq < 0 || q.ctrl === mover.ctrl || q.ctrl === 2) continue;
    if (!q.st.some((st) => st.k === 'sentinel')) continue;
    if (adjacent(ctx.s, q.sq, mover.sq)) {
      addStatus(ctx, mover, 'frozen', { n: 1, by: q.ctrl, src: 'EFF-R12' });
      return;
    }
  }
});

defineCard({
  id: 'EFF-R13',
  icon: '⏭️',
  placement: 'instant',
  targets: [],
  resolve: (rc) => grantExtraMove(rc.ctx, rc.me, { noCapture: true, noCheck: true, src: rc.src }),
  wild: true,
});

defineCard({
  id: 'EFF-R14',
  icon: '📌',
  placement: 'instant',
  targets: [T.held((_c, card) => !card.keep, { prompt: 'Choose a card to keep safe.' })],
  resolve(rc, picks) {
    const card = rc.s.players[rc.me].hand.find((x) => x.iid === cardAt(picks[0]));
    if (card) {
      card.keep = true;
      delete card.locked;
    }
  },
});

defineCard({
  id: 'EFF-R15',
  icon: '✨',
  placement: 'instant',
  free: true,
  targets: [
    T.own((c, p) => [...Array(64).keys()].some((q) => cheb(c.s, p.sq, q) <= 3 && emptySquareOk(c, q)), {
      prompt: 'Choose a piece to blink.',
    }),
    T.empty((c, sq, picks) => cheb(c.s, pc(c, picks, 0).sq, sq) <= 3, {
      prompt: 'Choose an empty square within 3.',
      role: 'destination',
    }),
  ],
  resolve: (rc, picks) => displace(rc.ctx, pc(rc, picks, 0), sqAt(picks[1]), 'teleport', rc.src),
  wild: true,
});

function stormers(c: { s: GameState; me: Side }): [Piece, number][] {
  const out: [Piece, number][] = [];
  for (const p of ownPieces(c, isPawn)) {
    const to = rankShift(c.s, p.sq, fwd(p.ctrl));
    if (to < 0 || c.s.boards[0]!.cells[to] !== 0) continue;
    const last = p.ctrl === 0 ? c.s.boards[0]!.h - 1 : 0;
    if (Math.floor(to / 8) === last) continue;
    out.push([p, to]);
  }
  return out;
}
defineCard({
  id: 'EFF-R16',
  icon: '🌩️',
  placement: 'instant',
  free: true,
  long: 'Pawns one step from promotion stay put (a card step never promotes).',
  targets: [],
  canPlay: (c) => (stormers(c).length ? true : 'No pawn can advance.'),
  resolve(rc) {
    const ok = standable(rc.ctx, 0);
    for (const [p, to] of stormers(rc)) if (ok(to)) displace(rc.ctx, p, to, 'step', rc.src);
  },
  wild: true,
});

defineCard({
  id: 'EFF-R17',
  icon: '🕸️',
  placement: 'instant',
  targets: [],
  resolve: (rc) =>
    void addPlayerStatus(rc.ctx, rc.me, 'safetyNet', { n: 6, tick: 'own', by: rc.me, src: rc.src }),
  wild: true,
});
LISTENERS.captured.push((ctx, _cap, victim) => {
  if (victim.ctrl === 2 || victim.type === 'K') return;
  const side = victim.color;
  const st = getPlayerStatus(ctx.s, side, 'safetyNet');
  if (!st) return;
  const ok = standable(ctx, 0);
  const back = [...Array(8).keys()]
    .map((f) => (side === 0 ? f : 56 + f))
    .filter((q) => ok(q) && q !== victim.sq);
  if (!back.length) return;
  removePlayerStatus(ctx, side, st);
  const recs = ctx.s.players[side].captured;
  const i = recs.findIndex((r) => r.id === victim.id);
  if (i >= 0) recs.splice(i, 1);
  spawnPiece(ctx, victim.baseType, side, rngPick(ctx.s.rng, back), { src: 'EFF-R17' });
});

defineCard({
  id: 'EFF-R18',
  icon: '🎭',
  placement: 'instant',
  targets: [
    T.own(
      (c, p) =>
        p.type !== 'K' && piecesOn(c.s, adj(c.s, p.sq)).some((q) => q.ctrl === c.enemy && q.type !== 'K'),
      {
        prompt: 'Choose your piece next to an enemy piece.',
      },
    ),
    T.enemy((c, q, picks) => q.type !== 'K' && adjacent(c.s, pc(c, picks, 0).sq, q.sq), {
      prompt: 'Whose movement does it copy?',
    }),
  ],
  resolve(rc, picks) {
    addStatus(rc.ctx, pc(rc, picks, 0), 'addMove', {
      n: 2,
      by: rc.me,
      src: rc.src,
      v: pc(rc, picks, 1).type,
    });
  },
  wild: true,
});

// =============================================================================== EPIC (9)

statusCard('EFF-E01', '⚙️', 'ironclad', 4, undefined, 'po', 'Choose a piece to make ironclad.');

const massStatus = (
  id: string,
  icon: string,
  k: Parameters<typeof addStatus>[2],
  n: number,
  pred: (p: Piece) => boolean,
  none: string,
  text?: string,
) =>
  defineCard({
    id,
    icon,
    ...(text ? { text } : {}),
    placement: 'instant',
    targets: [],
    canPlay: (c) => (ownPieces(c, pred).length ? true : none),
    resolve(rc) {
      for (const p of ownPieces(rc, pred)) addStatus(rc.ctx, p, k, { n, by: rc.me, src: rc.src });
    },
    anim: anim('effect.epic', icon),
    wild: true,
  });

massStatus('EFF-E02', '🧱', 'shielded', 3, isPawn, 'You have no pawns.');
massStatus('EFF-E03', '🐎', 'hasted', 2, (p) => p.type === 'N', 'You have no knights.');
// M7 balance: Ghost 1, not 2 (a mass X-ray for three moves won 69 % of the bot games it was
// played in, +20 % over the field; see docs/DECISIONS.md).
massStatus(
  'EFF-E04',
  '👻',
  'ghost',
  1,
  (p) => p.type !== 'K',
  'You have no pieces.',
  'All your pieces are Ghost for 1 turn.',
);

defineCard({
  id: 'EFF-E05',
  icon: '⏸️',
  placement: 'instant',
  targets: [],
  resolve: (rc) => grantExtraTurn(rc.ctx, rc.me),
  anim: anim('effect.epic', '⏸️', { bespoke: 'timeStop' }),
  wild: true,
});

const pawn6 = (c: PlayCtx, p: Piece) => isPawn(p) && relRank(c.s, p.sq, p.color) >= 5;
defineCard({
  id: 'EFF-E06',
  icon: '🎖️',
  placement: 'instant',
  targets: [
    T.own(pawn6, { prompt: 'Choose a pawn on rank 6 or beyond.' }),
    T.type(['N', 'B'], { prompt: 'Knight or bishop?' }),
    T.own(pawn6, { optional: true, prompt: 'A second pawn (or Done).' }),
    T.type(['N', 'B'], { prompt: 'Knight or bishop?' }),
  ],
  resolve(rc, picks) {
    transform(rc.ctx, pc(rc, picks, 0), typeAt(picks[1]), null, rc.me, rc.src);
    if (picks[2] && picks[3]) transform(rc.ctx, pc(rc, picks, 2), typeAt(picks[3]), null, rc.me, rc.src);
  },
  wild: true,
});

defineCard({
  id: 'EFF-E07',
  icon: '👁️',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    addReveal(rc.ctx, rc.me, 'hand', 3, 'own');
    addReveal(rc.ctx, rc.me, 'faceDown', 3, 'own');
  },
  wild: true,
});

defineCard({
  id: 'EFF-E08',
  icon: '👑',
  placement: 'instant',
  free: true,
  targets: [
    T.own((c, p) => p.type !== 'P' && kingSwapSafe(c, p), {
      prompt: 'Choose a piece to trade places with your king.',
    }),
  ],
  canPlay: (c) => (kingOf(c.s, c.me) ? true : 'No king on the board.'),
  resolve: (rc, picks) => swapPieces(rc.ctx, kingOf(rc.s, rc.me)!, pc(rc, picks, 0), rc.src),
  wild: true,
});

statusCard('EFF-E09', '🚩', 'shieldAura', 4, undefined, 'po', 'Choose the standard bearer.');

// =============================================================================== LEGENDARY (3)

function rewindTarget(s: GameState, me: Side) {
  const snap = [...s.history.snaps].reverse().find((x) => x.side === me && x.seq < s.turn.seq);
  if (!snap || snap.seq !== s.turn.seq - 2) return null;
  if (s.realmSeq >= snap.seq) return null;
  return snap;
}
export function applyRewind(ctx: Ctx, me: Side): boolean {
  const s = ctx.s;
  const snap = rewindTarget(s, me);
  if (!snap) return false;
  const before = new Set(s.pieces.map((p) => p.id));
  s.pieces = deepClone(snap.pieces);
  s.boards = deepClone(snap.boards);
  s.effects = deepClone(snap.effects);
  s.players[0].captured = deepClone(snap.captured[0]);
  s.players[1].captured = deepClone(snap.captured[1]);
  s.players[0].noCastle = snap.noCastle[0];
  s.players[1].noCastle = snap.noCastle[1];
  s.ep = snap.ep ? { ...snap.ep } : null;
  s.turn.lastMove = null;
  for (const pl of s.players) pl.lastMove = null;
  s.history.reps = [];
  const now = new Set(s.pieces.map((p) => p.id));
  for (const id of before) if (!now.has(id)) forgetPiece(ctx, id);
  ctx.log.emit({ t: 'NARRATION', text: 'Time rewinds a full round', side: me });
  return true;
}
defineCard({
  id: 'EFF-L01',
  icon: '⏳',
  placement: 'instant',
  long: 'Board, zones and statuses go back to the start of your previous turn. Hands, set cards and played cards stay as they are. Not across a Realm.',
  targets: [],
  canPlay(c) {
    if (!rewindTarget(c.s, c.me)) return 'There is no full round to rewind (or a Realm is in the way).';
    const sim = cloneState(c.s);
    applyRewind({ s: sim, log: new EventLog(), sim: true }, c.me);
    return inCheck(buildPosition(sim, 0), c.me) ? 'Your king was in check back then.' : true;
  },
  resolve: (rc) => void applyRewind(rc.ctx, rc.me),
  anim: anim('effect.legendary', '⏳', { bespoke: 'timeRewind' }),
});

defineCard({
  id: 'EFF-L02',
  icon: '⚔️',
  placement: 'instant',
  targets: [],
  canPlay: (c) => (kingOf(c.s, c.me) ? true : 'No king on the board.'),
  resolve(rc) {
    const k = kingOf(rc.s, rc.me)!;
    addStatus(rc.ctx, k, 'warriorKing', { n: 3, tick: 'own', by: rc.me, src: rc.src, allowKing: true });
  },
  anim: anim('effect.legendary', '⚔️', { bespoke: 'warriorKing' }),
  wild: true,
});

const first3 = (c: PlayCtx, sq: number) => relRank(c.s, sq, c.me) < 3;
const noSecondRook = (_c: PlayCtx, t: PieceType, picks: readonly { k: string; t?: PieceType }[]) =>
  t !== 'R' || !picks.some((p) => p.k === 'type' && p.t === 'R');
defineCard({
  id: 'EFF-L03',
  icon: '🎺',
  placement: 'instant',
  targets: [
    T.type(['N', 'B', 'R'], { prompt: 'First piece: knight, bishop or rook?' }),
    T.empty(first3, { prompt: 'Where does it arrive (your first 3 ranks)?', role: 'destination' }),
    T.type(['N', 'B', 'R'], { optional: true, filter: noSecondRook, prompt: 'Second piece (or Done).' }),
    T.empty(first3, { prompt: 'Where does it arrive?', role: 'destination' }),
    T.type(['N', 'B', 'R'], { optional: true, filter: noSecondRook, prompt: 'Third piece (or Done).' }),
    T.empty(first3, { prompt: 'Where does it arrive?', role: 'destination' }),
  ],
  resolve(rc, picks) {
    for (let i = 0; i + 1 < picks.length; i += 2)
      spawnPiece(rc.ctx, typeAt(picks[i]), rc.me, sqAt(picks[i + 1]), { src: rc.src, frozen: 1 });
  },
  anim: anim('effect.legendary', '🎺', { bespoke: 'mobilization' }),
  wild: true,
});

// Looter: the next capture within 4 turns gives a free Common card.
LISTENERS.captured.push((ctx, capturer) => {
  if (!capturer || capturer.ctrl === 2) return;
  const st = getPlayerStatus(ctx.s, capturer.ctrl, 'looter');
  if (!st) return;
  removePlayerStatus(ctx, capturer.ctrl, st);
  spinWheel(ctx, capturer.ctrl, { kind: 'common', how: 'EFF-C23' });
});
