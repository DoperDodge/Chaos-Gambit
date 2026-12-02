/** STAGE (35): terrain and zones. Each zone is an effect kind (state stores only the key). */
import { getPiece, neighbours, rankSquares } from '../../engine/board.js';
import { registerEffectKind } from '../../engine/kinds.js';
import { buildPosition, inCheck } from '../../engine/movegen.js';
import { createEffect, removeEffect, setEffectSquares } from '../../engine/ops/effects.js';
import {
  DISPLACE_LISTENERS,
  destroyPiece,
  displace,
  isShielded,
  push,
  standable,
} from '../../engine/ops/pieces.js';
import { EventLog } from '../../engine/events.js';
import { grantExtraMove } from '../../engine/ops/player.js';
import { addStatus, removeStatus } from '../../engine/ops/status.js';
import type { Ctx } from '../../engine/registry.js';
import { rngInt, rngSample } from '../../engine/rng.js';
import { cloneState } from '../../engine/state.js';
import { TF } from '../../engine/terrain.js';
import type { Effect, GameState, JsonObject, Piece } from '../../engine/types.js';
import { defineCard } from '../catalog.js';
import { openPrompt } from '../play.js';
import { LISTENERS } from '../system.js';
import { emptySquareOk } from '../targets.js';
import { freeCard, spinWheel } from '../wheel.js';
import {
  adj,
  anim,
  areaAt,
  backDir,
  boardPieces,
  cheb,
  displacementExposes,
  inOwnHalf,
  isStraightRun,
  lineAt,
  sgn,
  sqAt,
  squaresAt,
  stepToward,
  straightRuns,
  T,
  W,
} from './helpers.js';
import './prompts.js';

const alive = (s: GameState, p: Piece) => s.pieces.includes(p) && p.sq >= 0;
const fresh = (ctx: Ctx, e: Effect) => e.born === ctx.s.turn.seq;
const pieceOn = (s: GameState, sq: number) => {
  const id = s.boards[0]!.cells[sq];
  return id ? getPiece(s, id) : undefined;
};

/** Simple persistent zone card: target spec -> effect squares. */
function zoneCard(o: {
  id: string;
  icon: string;
  kind: string;
  n: number;
  tick: 'own' | 'round';
  target: 'empty' | 'emptyOwnHalf' | { area: [number, number] };
  long?: string;
  d?: JsonObject;
  anim?: ReturnType<typeof anim>;
}) {
  const targets =
    o.target === 'empty'
      ? [T.empty()]
      : o.target === 'emptyOwnHalf'
        ? [T.empty((c, sq) => inOwnHalf(c.s, sq, c.me), { prompt: 'Choose an empty square in your half.' })]
        : [T.area(o.target.area[0], o.target.area[1])];
  defineCard({
    id: o.id,
    icon: o.icon,
    placement: 'persistent',
    ...(o.long ? { long: o.long } : {}),
    targets,
    resolve(rc, picks) {
      const sqs =
        typeof o.target === 'object'
          ? areaAt(rc.s, picks[0], o.target.area[0], o.target.area[1])
          : [sqAt(picks[0])];
      createEffect(rc.ctx, {
        k: o.kind,
        owner: rc.me,
        src: rc.src,
        sqs,
        n: o.n,
        tick: o.tick,
        ...(o.d ? { d: o.d } : {}),
      });
    },
    ...(o.anim ? { anim: o.anim } : {}),
    tags: ['zone'],
    wild: true,
  });
}

// =============================================================================== COMMON (12)

// STG-C01 Mud Patch
registerEffectKind({
  k: 'mud',
  name: 'Mud Patch',
  icon: '🟫',
  onLand(ctx, e, p) {
    addStatus(ctx, p, 'frozen', { n: 1, by: e.owner, src: e.src ?? 'STG-C01' });
  },
});
zoneCard({ id: 'STG-C01', icon: '🟫', kind: 'mud', n: 3, tick: 'own', target: 'empty' });

// STG-C02 Bounce Pad
registerEffectKind({
  k: 'bouncePad',
  name: 'Bounce Pad',
  icon: '🦘',
  onLand(ctx, e, p) {
    if (p.ctrl === 2 || p.type === 'K' || ctx.visibleOnly) return;
    const ok = standable(ctx, 0);
    if (!adj(ctx.s, p.sq).some((q) => ok(q) && !displacementExposes(ctx.s, p.id, q))) return;
    openPrompt(ctx, p.ctrl, 'freeStep', { pid: p.id, src: e.src ?? 'STG-C02' });
  },
});
zoneCard({
  id: 'STG-C02',
  icon: '🦘',
  kind: 'bouncePad',
  n: 4,
  tick: 'own',
  target: 'empty',
  long: "Whoever lands there chooses the step (or skips it). Kings don't bounce; a step may not expose your own king; steps don't trigger traps.",
});

// STG-C03 Ice Patch
registerEffectKind({
  k: 'icePatch',
  name: 'Ice Patch',
  icon: '🧊',
  onLand(ctx, _e, p, m) {
    const w = W(ctx.s);
    const df = sgn((m.to % w) - (m.from % w));
    const dr = sgn(Math.floor(m.to / w) - Math.floor(m.from / w));
    if (!df && !dr) return;
    push(ctx, p, df, dr, 1, 'STG-C03');
  },
});
zoneCard({ id: 'STG-C03', icon: '🧊', kind: 'icePatch', n: 3, tick: 'own', target: 'empty' });

// STG-C04 Rubble
registerEffectKind({ k: 'rubble', name: 'Rubble', icon: '🪨', flag: TF.RUBBLE });
zoneCard({ id: 'STG-C04', icon: '🪨', kind: 'rubble', n: 3, tick: 'own', target: 'empty' });

// STG-C05 Smoke Bomb
registerEffectKind({ k: 'smoke', name: 'Smoke Bomb', icon: '💨', blocksAttackTargeting: true });
zoneCard({ id: 'STG-C05', icon: '💨', kind: 'smoke', n: 2, tick: 'own', target: { area: [2, 2] } });

// STG-C06 Sanctuary Tile
registerEffectKind({
  k: 'sanctuary',
  name: 'Sanctuary Tile',
  icon: '🕊️',
  flagFor: (e) => (e.owner === 0 ? TF.SANCT0 : TF.SANCT1),
});
zoneCard({ id: 'STG-C06', icon: '🕊️', kind: 'sanctuary', n: 4, tick: 'own', target: 'emptyOwnHalf' });

// STG-C07 Treasure Tile
registerEffectKind({
  k: 'treasure',
  name: 'Treasure Tile',
  icon: '💎',
  onLand(ctx, e, p) {
    removeEffect(ctx, e, 'spent');
    spinWheel(ctx, p.color, { kind: 'cr', how: e.src ?? 'STG-C07' });
  },
});
zoneCard({ id: 'STG-C07', icon: '💎', kind: 'treasure', n: 6, tick: 'own', target: 'empty' });

// STG-C08 Pothole
registerEffectKind({ k: 'pothole', name: 'Pothole', icon: '🕳️', flag: TF.HOLE });
zoneCard({ id: 'STG-C08', icon: '🕳️', kind: 'pothole', n: 3, tick: 'own', target: 'empty' });

// STG-C09 Slime Tile
registerEffectKind({ k: 'slime', name: 'Slime Tile', icon: '🟩', flag: TF.SLIME });
zoneCard({ id: 'STG-C09', icon: '🟩', kind: 'slime', n: 3, tick: 'own', target: 'empty' });

// STG-C10 Campfire
registerEffectKind({
  k: 'campfire',
  name: 'Campfire',
  icon: '🏕️',
  onLand(ctx, e, p) {
    if (p.ctrl !== 2) addStatus(ctx, p, 'shielded', { n: 2, by: p.ctrl, src: e.src ?? 'STG-C10' });
  },
});
zoneCard({ id: 'STG-C10', icon: '🏕️', kind: 'campfire', n: 3, tick: 'own', target: 'empty' });

// STG-C11 Spike Strip
registerEffectKind({
  k: 'spikes',
  name: 'Spike Strip',
  icon: '📍',
  onLand(ctx, e, p) {
    if (p.type === 'P') destroyPiece(ctx, p, 'card', { src: e.src ?? 'STG-C11' });
  },
});
zoneCard({ id: 'STG-C11', icon: '📍', kind: 'spikes', n: 4, tick: 'own', target: 'empty' });

// STG-C12 Retreat Tile
registerEffectKind({
  k: 'retreat',
  name: 'Retreat Tile',
  icon: '↩️',
  onLand(ctx, e, p) {
    push(ctx, p, 0, backDir(p.color), 1, e.src ?? 'STG-C12');
  },
});
zoneCard({ id: 'STG-C12', icon: '↩️', kind: 'retreat', n: 3, tick: 'own', target: 'empty' });

// =============================================================================== RARE (12)

// STG-R01 Graveyard (anchor §8.6)
registerEffectKind({
  k: 'graveyard',
  name: 'Graveyard',
  icon: '🪦',
  onTurnEnd(ctx, e, side) {
    const s = ctx.s;
    if (fresh(ctx, e)) return;
    const occ = new Map<number, number>((e.d?.occ as [number, number][] | undefined) ?? []);
    for (const [pid] of [...occ]) if (!getPiece(s, pid)) occ.delete(pid);
    for (const p of s.pieces) {
      if (p.board !== 0 || p.sq < 0 || p.type === 'K' || p.ctrl !== side) continue;
      if (e.sqs!.includes(p.sq)) occ.set(p.id, (occ.get(p.id) ?? 0) + 1);
      else occ.delete(p.id);
    }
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
zoneCard({
  id: 'STG-R01',
  icon: '🪦',
  kind: 'graveyard',
  n: 6,
  tick: 'own',
  target: { area: [2, 2] },
  d: { occ: [] },
  long: "Occupancy counts at the end of each of the piece owner's turns: 1/3, 2/3, then destroyed on the third. Leaving the zone resets the count. Shield does not prevent it (it is a timer, not a capture).",
});

// STG-R02 Twin Portals
registerEffectKind({
  k: 'portals',
  name: 'Twin Portals',
  icon: '🌀',
  onLand(ctx, e, p) {
    const s = ctx.s;
    if (p.type === 'K' || e.d?.used === s.turn.seq) return;
    const other = e.sqs!.find((q) => q !== p.sq);
    if (other === undefined || !standable(ctx, 0)(other)) return;
    e.d = { ...(e.d ?? {}), used: s.turn.seq };
    displace(ctx, p, other, 'teleport', e.src ?? 'STG-R02');
  },
});
defineCard({
  id: 'STG-R02',
  icon: '🌀',
  placement: 'persistent',
  long: 'Kings are not teleported. A move whose portal jump would expose your own king is not allowed.',
  targets: [
    T.squares(2, (c, sq) => emptySquareOk(c, sq), { prompt: 'Choose 2 empty squares for the portals.' }),
  ],
  resolve(rc, picks) {
    createEffect(rc.ctx, {
      k: 'portals',
      owner: rc.me,
      src: rc.src,
      sqs: squaresAt(picks[0]),
      n: 5,
      tick: 'own',
      d: {},
    });
  },
  tags: ['zone'],
  wild: true,
});

// STG-R03 Quagmire
registerEffectKind({ k: 'quagmire', name: 'Quagmire', icon: '🌫️', flag: TF.QUAG });
zoneCard({ id: 'STG-R03', icon: '🌫️', kind: 'quagmire', n: 4, tick: 'own', target: { area: [3, 3] } });

// STG-R04 Permafrost
registerEffectKind({
  k: 'permafrost',
  name: 'Permafrost',
  icon: '❄️',
  onTurnEnd(ctx, e, side) {
    if (fresh(ctx, e)) return;
    for (const p of boardPieces(ctx.s, (q) => q.ctrl === side && e.sqs!.includes(q.sq)))
      addStatus(ctx, p, 'frozen', { n: 1, by: e.owner, src: e.src ?? 'STG-R04' });
  },
});
zoneCard({ id: 'STG-R04', icon: '❄️', kind: 'permafrost', n: 4, tick: 'own', target: { area: [2, 2] } });

// STG-R05 Rally Ground
registerEffectKind({
  k: 'rally',
  name: 'Rally Ground',
  icon: '🚩',
  flagFor: (e) => (e.owner === 0 ? TF.RALLY0 : TF.RALLY1),
});
zoneCard({
  id: 'STG-R05',
  icon: '🚩',
  kind: 'rally',
  n: 4,
  tick: 'own',
  target: { area: [3, 3] },
  long: 'Each of your pawns that starts inside may make one two-square advance from there (no en passant).',
});
LISTENERS.moved.push((ctx, p, m) => {
  if (p.type !== 'P' || Math.abs(Math.floor(m.to / W(ctx.s)) - Math.floor(m.from / W(ctx.s))) !== 2) return;
  const rally = ctx.s.effects.some((e) => e.k === 'rally' && e.owner === p.ctrl && e.sqs?.includes(m.from));
  if (rally) addStatus(ctx, p, 'rallied', { n: -1, tick: 'none', by: p.color, force: true });
});

// STG-R06 Magnetic Square
registerEffectKind({
  k: 'magnet',
  name: 'Magnetic Square',
  icon: '🧲',
  onTurnEnd(ctx, e, side) {
    const s = ctx.s;
    if (side !== e.owner || fresh(ctx, e)) return;
    const center = e.sqs![0]!;
    const enemies = boardPieces(
      s,
      (p) => p.ctrl !== e.owner && p.ctrl !== 2 && p.type !== 'P' && p.type !== 'K',
    );
    if (!enemies.length) return;
    const best = Math.min(...enemies.map((p) => cheb(s, p.sq, center)));
    const near = enemies.filter((p) => cheb(s, p.sq, center) === best);
    const p = near[rngInt(s.rng, near.length)]!;
    const step = stepToward(s, p.sq, center);
    if (step !== p.sq && standable(ctx, 0)(step)) displace(ctx, p, step, 'push', e.src ?? 'STG-R06');
  },
});
zoneCard({ id: 'STG-R06', icon: '🧲', kind: 'magnet', n: 3, tick: 'round', target: 'empty' });

// STG-R07 Conveyor Belt
registerEffectKind({
  k: 'conveyor',
  name: 'Conveyor Belt',
  icon: '➡️',
  onRound(ctx, e) {
    if (fresh(ctx, e)) return;
    const s = ctx.s;
    const sqs = [...e.sqs!].sort((a, b) => b - a); // h-file first so chains move
    const ok = standable(ctx, 0);
    for (const sq of sqs) {
      const p = pieceOn(s, sq);
      if (!p || p.type === 'K') continue;
      const next = sq + 1;
      if (next % W(s) === 0) continue;
      if (ok(next)) displace(ctx, p, next, 'push', e.src ?? 'STG-R07');
    }
  },
});
defineCard({
  id: 'STG-R07',
  icon: '➡️',
  placement: 'persistent',
  targets: [T.line('rank', undefined, { prompt: 'Choose a rank for the conveyor.' })],
  resolve(rc, picks) {
    createEffect(rc.ctx, {
      k: 'conveyor',
      owner: rc.me,
      src: rc.src,
      sqs: lineAt(rc.s, picks[0]),
      n: 4,
      tick: 'round',
    });
  },
  tags: ['zone'],
  wild: true,
});

// STG-R08 Cage Match
registerEffectKind({
  k: 'cage',
  name: 'Cage Match',
  icon: '🥊',
  rule(e, rules, n) {
    rules.cage ??= new Int32Array(n);
    for (const sq of e.sqs ?? []) rules.cage[sq] = e.id;
  },
});
zoneCard({ id: 'STG-R08', icon: '🥊', kind: 'cage', n: 3, tick: 'own', target: { area: [3, 3] } });

// STG-R09 Great Wall
registerEffectKind({ k: 'greatWall', name: 'Great Wall', icon: '🧱', flag: TF.WALL });
defineCard({
  id: 'STG-R09',
  icon: '🧱',
  placement: 'persistent',
  targets: [
    T.squares(4, (c, sq) => emptySquareOk(c, sq), {
      filter: (c, sqs) => isStraightRun(c.s, sqs),
      combos: (c) => straightRuns(c.s, 4, (sq) => emptySquareOk(c, sq)),
      prompt: 'Choose 4 empty squares in a straight line (rank or file).',
    }),
  ],
  resolve(rc, picks) {
    createEffect(rc.ctx, {
      k: 'greatWall',
      owner: rc.me,
      src: rc.src,
      sqs: squaresAt(picks[0]),
      n: 3,
      tick: 'own',
    });
  },
  tags: ['zone'],
  wild: true,
});

// STG-R10 Mutual Destruction
registerEffectKind({
  k: 'mutual',
  name: 'Mutual Destruction',
  icon: '☠️',
  onCapture(ctx, e, capturer) {
    if (capturer && alive(ctx.s, capturer)) destroyPiece(ctx, capturer, 'card', { src: e.src ?? 'STG-R10' });
  },
});
zoneCard({ id: 'STG-R10', icon: '☠️', kind: 'mutual', n: 4, tick: 'own', target: { area: [2, 2] } });

// STG-R11 Sanctum
registerEffectKind({
  k: 'sanctum',
  name: 'Sanctum',
  icon: '⛪',
  onLand(ctx, e, p) {
    if (p.ctrl === e.owner)
      addStatus(ctx, p, 'sanctum', { n: -1, tick: 'none', by: e.owner, src: e.src ?? 'STG-R11', v: e.id });
  },
  onExpire(ctx, e) {
    for (const p of ctx.s.pieces)
      removeStatus(ctx, p, (st) => st.k === 'sanctum' && st.v === e.id, 'expired');
  },
});
function sanctumCheck(ctx: Ctx, p: Piece): void {
  const st = p.st.find((x) => x.k === 'sanctum');
  if (!st) return;
  const zone = ctx.s.effects.find((e) => e.id === st.v);
  if (!zone || p.sq < 0 || !zone.sqs?.includes(p.sq)) removeStatus(ctx, p, (x) => x === st, 'left');
}
LISTENERS.moved.push((ctx, p) => sanctumCheck(ctx, p));
DISPLACE_LISTENERS.push((ctx, p) => sanctumCheck(ctx, p));
defineCard({
  id: 'STG-R11',
  icon: '⛪',
  placement: 'persistent',
  targets: [
    T.area(2, 2, (c, sqs) => sqs.some((q) => pieceOn(c.s, q)?.ctrl === c.me), {
      prompt: 'Choose a 2×2 area containing one of your pieces.',
    }),
  ],
  resolve(rc, picks) {
    createEffect(rc.ctx, {
      k: 'sanctum',
      owner: rc.me,
      src: rc.src,
      sqs: areaAt(rc.s, picks[0], 2, 2),
      n: 4,
      tick: 'own',
    });
  },
  tags: ['zone'],
  wild: true,
});

// STG-R12 Harvest Field
registerEffectKind({
  k: 'harvest',
  name: 'Harvest Field',
  icon: '🌾',
  onCapture(ctx, e, capturer) {
    if (capturer && capturer.ctrl !== 2) freeCard(ctx, capturer.ctrl, 'common', e.src ?? 'STG-R12');
  },
});
zoneCard({ id: 'STG-R12', icon: '🌾', kind: 'harvest', n: 5, tick: 'own', target: { area: [2, 2] } });

// =============================================================================== EPIC (8)

// STG-E01 Great Flood
registerEffectKind({ k: 'flood', name: 'Great Flood', icon: '🌊', flag: TF.FLOOD });
defineCard({
  id: 'STG-E01',
  icon: '🌊',
  placement: 'persistent',
  targets: [],
  resolve(rc) {
    const b = rc.s.boards[0]!;
    createEffect(rc.ctx, {
      k: 'flood',
      owner: rc.me,
      src: rc.src,
      sqs: [...rankSquares(b, 3), ...rankSquares(b, 4)],
      n: 4,
      tick: 'round',
    });
  },
  anim: anim('stage.epic', '🌊', { bespoke: 'flood' }),
  tags: ['zone'],
  wild: true,
});

// STG-E02 Wildfire
registerEffectKind({
  k: 'wildfire',
  name: 'Wildfire',
  icon: '🔥',
  flag: TF.BURN,
  onRound(ctx, e) {
    const s = ctx.s;
    if (fresh(ctx, e)) return;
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
      const p = pieceOn(s, sq);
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
  wild: true,
});

// STG-E03 Iron Curtain
registerEffectKind({
  k: 'ironCurtain',
  name: 'Iron Curtain',
  icon: '🛡️',
  rule(e, rules) {
    rules.ironCurtain[e.owner] = true;
  },
});
defineCard({
  id: 'STG-E03',
  icon: '🧱',
  placement: 'persistent',
  targets: [],
  resolve(rc) {
    createEffect(rc.ctx, { k: 'ironCurtain', owner: rc.me, src: rc.src, n: 4, tick: 'own' });
  },
  wild: true,
});

// STG-E04 Fog of War
registerEffectKind({ k: 'fogOfWar', name: 'Fog of War', icon: '🌁' });
defineCard({
  id: 'STG-E04',
  icon: '🌁',
  placement: 'persistent',
  long: 'Your opponent only sees squares within 2 of their own pieces; pieces outside are not sent to their device. Legal moves are unaffected.',
  targets: [],
  resolve(rc) {
    createEffect(rc.ctx, { k: 'fogOfWar', owner: rc.me, src: rc.src, n: 3, tick: 'round' });
  },
  anim: anim('stage.epic', '🌁', { bespoke: 'fog' }),
  wild: true,
});

// STG-E05 Reverse Gravity
registerEffectKind({
  k: 'reverseGravity',
  name: 'Reverse Gravity',
  icon: '🙃',
  rule(_e, rules) {
    rules.reverseGravity = true;
  },
  onExpire(ctx) {
    if (ctx.s.effects.some((x) => x.k === 'reverseGravity')) return;
    for (const p of ctx.s.pieces)
      removeStatus(ctx, p, (st) => st.k === 'frozen' && st.v === 'reverseGravity', 'gravity');
  },
});
LISTENERS.moved.push((ctx, p, m) => {
  if (p.type !== 'P' || p.ctrl === 2 || !ctx.s.effects.some((e) => e.k === 'reverseGravity')) return;
  const back = p.ctrl === 0 ? 0 : ctx.s.boards[0]!.h - 1;
  if (Math.floor(m.to / W(ctx.s)) === back)
    addStatus(ctx, p, 'frozen', { n: -1, tick: 'none', by: p.ctrl, v: 'reverseGravity', src: 'STG-E05' });
});
defineCard({
  id: 'STG-E05',
  icon: '🙃',
  placement: 'persistent',
  targets: [],
  canPlay(c) {
    const sim = cloneState(c.s);
    sim.effects.push({
      id: -1,
      k: 'reverseGravity',
      owner: c.me,
      board: 0,
      n: 3,
      tick: 'round',
      born: sim.turn.seq,
    });
    return inCheck(buildPosition(sim, 0), c.me) ? 'Your own pawns would give check to your king.' : true;
  },
  resolve(rc) {
    createEffect(rc.ctx, { k: 'reverseGravity', owner: rc.me, src: rc.src, n: 3, tick: 'round' });
  },
  wild: true,
});

// STG-E06 Eclipse
registerEffectKind({
  k: 'eclipse',
  name: 'Eclipse',
  icon: '🌑',
  rule(_e, rules) {
    rules.eclipse = true;
  },
});
defineCard({
  id: 'STG-E06',
  icon: '🌑',
  placement: 'persistent',
  targets: [],
  resolve(rc) {
    createEffect(rc.ctx, { k: 'eclipse', owner: rc.me, src: rc.src, n: 3, tick: 'round' });
  },
  wild: true,
});

// STG-E07 Singularity
registerEffectKind({
  k: 'singularity',
  name: 'Singularity',
  icon: '⚫',
  token: true,
  onRound(ctx, e) {
    if (fresh(ctx, e)) return;
    const s = ctx.s;
    const center = e.sqs![0]!;
    const near = boardPieces(s, (p) => p.type !== 'K' && p.sq !== center && cheb(s, p.sq, center) <= 2).sort(
      (a, b) => cheb(s, a.sq, center) - cheb(s, b.sq, center) || a.id - b.id,
    );
    const ok = standable(ctx, 0);
    for (const p of near) {
      if (!alive(s, p)) continue;
      const step = stepToward(s, p.sq, center);
      if (step === center) {
        if (!pieceOn(s, center)) destroyPiece(ctx, p, 'hazard', { src: e.src ?? 'STG-E07' });
      } else if (ok(step)) displace(ctx, p, step, 'push', e.src ?? 'STG-E07');
    }
  },
});
zoneCard({
  id: 'STG-E07',
  icon: '⚫',
  kind: 'singularity',
  n: 3,
  tick: 'round',
  target: 'empty',
  anim: anim('stage.epic', '⚫', { bespoke: 'singularity' }),
});

// STG-E08 Bloodsport Arena
registerEffectKind({
  k: 'arena',
  name: 'Bloodsport Arena',
  icon: '🏟️',
  onCapture(ctx, e, capturer) {
    if (capturer && capturer.ctrl !== 2)
      grantExtraMove(ctx, capturer.ctrl, { noCapture: true, src: e.src ?? 'STG-E08' });
  },
});
zoneCard({ id: 'STG-E08', icon: '🏟️', kind: 'arena', n: 4, tick: 'round', target: { area: [4, 4] } });

// =============================================================================== LEGENDARY (3)

// STG-L01 World Spin
const rot = (sq: number) => (7 - (sq % 8)) * 8 + Math.floor(sq / 8);
export function rotateBoard(ctx: Ctx): void {
  const s = ctx.s;
  const b = s.boards[0]!;
  b.cells.fill(0);
  for (const p of s.pieces) {
    if (p.board !== 0 || p.sq < 0) continue;
    p.sq = rot(p.sq);
    p.moved = true;
    b.cells[p.sq] = p.id;
  }
  for (const e of s.effects) if (e.board === 0 && e.sqs) e.sqs = e.sqs.map(rot);
  for (const pl of s.players) {
    for (const fd of pl.faceDown) if (fd.sq !== undefined) fd.sq = rot(fd.sq);
    pl.noCastle = true;
    pl.lastMove = null;
  }
  s.ep = null;
  s.turn.lastMove = null;
  ctx.log.emit({ t: 'BOARD_ROTATED', board: 0 });
}
defineCard({
  id: 'STG-L01',
  icon: '🔄',
  placement: 'instant',
  long: 'Pawns keep moving up/down the board as before, so some may end up stranded on an edge rank. Castling is lost for both players.',
  targets: [],
  canPlay(c) {
    if (c.s.boards[0]!.w !== 8 || c.s.boards[0]!.h !== 8) return 'Only on an 8×8 board.';
    const sim = cloneState(c.s);
    rotateBoard({ s: sim, log: new EventLog(), sim: true });
    return inCheck(buildPosition(sim, 0), c.me) ? 'It would leave your king in check.' : true;
  },
  resolve(rc) {
    rotateBoard(rc.ctx);
  },
  anim: anim('stage.legendary', '🔄', { bespoke: 'worldSpin' }),
  wild: true,
});

// STG-L02 Grim Reaper
registerEffectKind({
  k: 'reaper',
  name: 'Grim Reaper',
  icon: '💀',
  token: true,
  onRound(ctx, e) {
    if (fresh(ctx, e)) return;
    const s = ctx.s;
    let at = e.sqs![0]!;
    const prey = boardPieces(s, (p) => p.type !== 'K' && !isShielded(ctx, p));
    if (!prey.length) return;
    const best = Math.min(...prey.map((p) => cheb(s, p.sq, at)));
    const near = prey.filter((p) => cheb(s, p.sq, at) === best);
    const target = near[rngInt(s.rng, near.length)]!;
    const from = at;
    for (let i = 0; i < 3 && at !== target.sq; i++) at = stepToward(s, at, target.sq);
    setEffectSquares(ctx, e, [at]);
    ctx.log.emit({ t: 'HAZARD_MOVED', eid: e.id, k: e.k, from, to: at });
    if (at === target.sq) destroyPiece(ctx, target, 'hazard', { src: e.src ?? 'STG-L02' });
  },
});
defineCard({
  id: 'STG-L02',
  icon: '💀',
  placement: 'persistent',
  long: 'The Reaper hunts the nearest non-king piece of either colour (Shielded pieces are skipped), moving up to 3 squares at each round end. It cannot be captured or blocked.',
  targets: [T.empty(undefined, { prompt: 'Choose where the Reaper appears.' })],
  resolve(rc, picks) {
    createEffect(rc.ctx, {
      k: 'reaper',
      owner: rc.me,
      src: rc.src,
      sqs: [sqAt(picks[0])],
      n: 3,
      tick: 'round',
    });
  },
  anim: anim('stage.legendary', '💀', { bespoke: 'reaper' }),
  tags: ['hazard'],
  wild: true,
});

// STG-L03 Labyrinth
registerEffectKind({ k: 'labyrinth', name: 'Labyrinth', icon: '🏛️', flag: TF.WALL });
defineCard({
  id: 'STG-L03',
  icon: '🏛️',
  placement: 'persistent',
  targets: [],
  resolve(rc) {
    const s = rc.s;
    const kings = s.pieces.filter((p) => p.type === 'K' && p.board === 0 && p.sq >= 0).map((p) => p.sq);
    const ok = standable(rc.ctx, 0);
    const cands: number[] = [];
    for (let sq = 0; sq < 64; sq++) if (ok(sq) && kings.every((k) => cheb(s, k, sq) > 1)) cands.push(sq);
    const sqs = rngSample(s.rng, cands, 12).sort((a, b) => a - b);
    createEffect(rc.ctx, { k: 'labyrinth', owner: rc.me, src: rc.src, sqs, n: 5, tick: 'round' });
  },
  anim: anim('stage.legendary', '🏛️', { bespoke: 'labyrinth' }),
  tags: ['random'],
  wild: true,
});
