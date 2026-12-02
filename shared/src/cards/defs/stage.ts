/** STAGE (35): terrain and zones. */
import { getPiece, neighbours } from '../../engine/board.js';
import { registerEffectKind } from '../../engine/kinds.js';
import { createEffect, setEffectSquares } from '../../engine/ops/effects.js';
import { destroyPiece } from '../../engine/ops/pieces.js';
import { addStatus } from '../../engine/ops/status.js';
import { TF } from '../../engine/terrain.js';
import type { JsonObject } from '../../engine/types.js';
import { defineCard } from '../catalog.js';
import { anim, areaAt, sqAt, T } from './helpers.js';

// ---- STG-C01 Mud Patch ---------------------------------------------------------------------
registerEffectKind({
  k: 'mud',
  name: 'Mud Patch',
  icon: '🟫',
  onLand(ctx, e, p) {
    addStatus(ctx, p, 'frozen', { n: 1, by: e.owner, src: e.src ?? 'STG-C01' });
  },
});
defineCard({
  id: 'STG-C01',
  icon: '🟫',
  placement: 'persistent',
  targets: [T.empty(undefined, { prompt: 'Choose an empty square for the mud.' })],
  resolve(rc, picks) {
    createEffect(rc.ctx, { k: 'mud', owner: rc.me, src: rc.src, sqs: [sqAt(picks[0])], n: 3, tick: 'own' });
  },
  anim: anim('stage.common', '🟫'),
  tags: ['zone'],
});

// ---- STG-R01 Graveyard (anchor §8.6) ---------------------------------------------------------
registerEffectKind({
  k: 'graveyard',
  name: 'Graveyard',
  icon: '🪦',
  onTurnEnd(ctx, e, side) {
    const s = ctx.s;
    if (e.born === s.turn.seq) return; // the creating turn never counts
    const occ = new Map<number, number>((e.d?.occ as [number, number][] | undefined) ?? []);
    for (const [pid] of [...occ]) if (!getPiece(s, pid)) occ.delete(pid);
    for (const p of s.pieces) {
      if (p.board !== 0 || p.sq < 0 || p.type === 'K' || p.ctrl !== side) continue;
      if (e.sqs!.includes(p.sq)) occ.set(p.id, (occ.get(p.id) ?? 0) + 1);
      else occ.delete(p.id);
    }
    // Banished pieces of this side are off the zone: reset them too.
    for (const p of s.pieces) if (p.ctrl === side && p.sq < 0) occ.delete(p.id);
    for (const [pid, n] of [...occ]) {
      if (n < 3) continue;
      const p = getPiece(s, pid);
      occ.delete(pid);
      if (p && p.sq >= 0 && e.sqs!.includes(p.sq))
        destroyPiece(ctx, p, 'occupancy', { src: e.src ?? 'STG-R01' });
    }
    e.d = { ...(e.d ?? {}), occ: [...occ].sort((a, b) => a[0] - b[0]) } as JsonObject;
  },
});
defineCard({
  id: 'STG-R01',
  icon: '🪦',
  placement: 'persistent',
  long: "Occupancy counts at the end of each of the piece owner's turns: 1/3, 2/3, then destroyed on the third. Leaving the zone resets the count. Shield does not prevent it (it is a timer, not a capture).",
  targets: [T.area(2, 2, undefined, { prompt: 'Choose a 2×2 area for the Graveyard.' })],
  resolve(rc, picks) {
    createEffect(rc.ctx, {
      k: 'graveyard',
      owner: rc.me,
      src: rc.src,
      sqs: areaAt(rc.s, picks[0], 2, 2),
      n: 6,
      tick: 'own',
      d: { occ: [] },
    });
  },
  anim: anim('stage.rare', '🪦'),
  tags: ['zone'],
});

// ---- STG-E02 Wildfire -------------------------------------------------------------------------
registerEffectKind({
  k: 'wildfire',
  name: 'Wildfire',
  icon: '🔥',
  flag: TF.BURN,
  onRound(ctx, e) {
    const s = ctx.s;
    if (e.born === s.turn.seq) return;
    const b = s.boards[0]!;
    const cur = new Set(e.sqs ?? []);
    const next = new Set(cur);
    for (const sq of cur) for (const n of neighbours(b, sq)) next.add(n);
    const added = [...next].filter((x) => !cur.has(x)).sort((a, c) => a - c);
    setEffectSquares(
      ctx,
      e,
      [...next].sort((a, c) => a - c),
    );
    for (const sq of added) {
      const id = b.cells[sq];
      const p = id ? getPiece(s, id) : undefined;
      if (p && p.type !== 'K') destroyPiece(ctx, p, 'hazard', { src: e.src ?? 'STG-E02' });
    }
  },
});
defineCard({
  id: 'STG-E02',
  icon: '🔥',
  placement: 'persistent',
  long: 'The fire first spreads at the end of the round after the opponent has had a turn to react. Shielded pieces survive the flames. Kings are immune but cannot enter burning squares.',
  targets: [T.empty(undefined, { prompt: 'Choose an empty square to ignite.' })],
  resolve(rc, picks) {
    createEffect(rc.ctx, {
      k: 'wildfire',
      owner: rc.me,
      src: rc.src,
      sqs: [sqAt(picks[0])],
      n: 4,
      tick: 'round',
    });
  },
  anim: anim('stage.epic', '🔥', { bespoke: 'wildfire' }),
  tags: ['zone', 'hazard'],
});
