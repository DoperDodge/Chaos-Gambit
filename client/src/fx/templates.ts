/**
 * Generic card animations (§11 "tier templates"): every card plays a class x rarity template
 * anchored on its real targets (picked pieces, squares, areas, lines). Rarity scales the budget:
 * Common 0.4-0.7 s accents, Rare adds a ring and the card glyph, Epic dims the board and shakes
 * (<= 6 px), Legendary adds a vignette and a camera push (plus its bespoke scene).
 */
import {
  areaSquares,
  CLASS_META,
  fileSquares,
  rankSquares,
  RARITY_META,
  type Board,
  type CardClass,
  type CardDef,
  type Pick,
  type PlayerView,
  type Rarity,
  type Side,
} from '@cg/shared';
import {
  after,
  aura,
  beam,
  burst,
  crackle,
  dim,
  edgeOf,
  embers,
  glyph,
  MIDDLE,
  push,
  ring,
  shake,
  sigil,
  SKY,
  trail,
  vignette,
  zone,
  type Where,
} from './vfx';
import { spriteForCard } from '../cards/pixel/iconMap';

export interface Anchor {
  side: Side;
  /** Every square the picks touch (areas, lines, squares, picked pieces). */
  sqs: number[];
  /** Squares of picked pieces, in pick order. */
  pieceSqs: number[];
  pieceIds: number[];
  /** Focal point: first target, else the board centre. */
  main: Where;
}

/** Turn a card's picks into board squares, using the view as it is on screen before the play. */
export function anchorOf(
  view: PlayerView,
  def: CardDef | undefined,
  picks: readonly Pick[],
  side: Side,
): Anchor {
  const b = view.boards[0] ?? { w: 8, h: 8 };
  const board: Board = { w: b.w, h: b.h, cells: new Array<number>(b.w * b.h).fill(0) };
  const sqs: number[] = [];
  const pieceSqs: number[] = [];
  const pieceIds: number[] = [];
  picks.forEach((p, i) => {
    const spec = def?.targets[i];
    switch (p.k) {
      case 'piece': {
        const pc = view.pieces.find((x) => x.id === p.id && x.board === 0);
        if (pc && pc.sq >= 0) {
          pieceSqs.push(pc.sq);
          pieceIds.push(pc.id);
          sqs.push(pc.sq);
        }
        break;
      }
      case 'sq':
        sqs.push(p.sq);
        break;
      case 'area':
        if (spec && spec.kind === 'area') sqs.push(...(areaSquares(board, p.sq, spec.w, spec.h) ?? [p.sq]));
        else sqs.push(p.sq);
        break;
      case 'line':
        sqs.push(...(p.axis === 'rank' ? rankSquares(board, p.i) : fileSquares(board, p.i)));
        break;
      case 'squares':
        sqs.push(...p.sqs);
        break;
      default:
        break;
    }
  });
  const uniq = [...new Set(sqs)];
  const main: Where = pieceSqs[0] ?? uniq[Math.floor(uniq.length / 2)] ?? MIDDLE();
  return { side, sqs: uniq, pieceSqs, pieceIds, main };
}

interface Scale {
  n: number;
  shake: number;
  dim: number;
}
const SCALE: Record<Rarity, Scale> = {
  common: { n: 1, shake: 0, dim: 0 },
  rare: { n: 1.5, shake: 0, dim: 0 },
  epic: { n: 2.2, shake: 4, dim: 0.28 },
  legendary: { n: 3, shake: 6, dim: 0.42 },
  mythic: { n: 3.4, shake: 7, dim: 0.5 },
};
const PRISM = ['#ff4fd8', '#ffd84a', '#63e3ea', '#8ee07a', '#b05cff'];

const CONFETTI = ['#f43f5e', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#fde047'];

/** Class themes: what a card of that class looks like, before rarity extras. */
const CLASS_FX: Record<CardClass, (a: Anchor, color: string, s: Scale) => void> = {
  stage(a, c, s) {
    if (a.sqs.length) zone(a.sqs, c, 1000);
    embers(a.sqs.length ? a.sqs : [], [c, '#bbf7d0'], Math.round(10 * s.n));
    if (s.n > 1) ring(a.main, c, 900, 1.2 + s.n * 0.35);
  },
  trap(a, c, s) {
    crackle(SKY(), a.main, c, 450);
    ring(a.main, c, 650, 1.1 * s.n);
  },
  attack(a, c, s) {
    const targets = a.pieceSqs.length ? a.pieceSqs : a.sqs.slice(0, 6);
    if (!targets.length) {
      ring(a.main, c, 700, 2 * s.n);
      burst(a.main, [c, '#fff7ed'], Math.round(20 * s.n), { spark: true, speed: 1.2 });
      return;
    }
    const lineLike = a.sqs.length > 4 && !a.pieceSqs.length;
    for (const t of targets.slice(0, 8)) {
      if (lineLike) beam(SKY(), t, c, 520, 0.16);
      else trail(edgeOf(a.side), t, c, 380);
      after(lineLike ? 120 : 330, () => {
        burst(t, [c, '#ffffff', '#fdba74'], Math.round(16 * s.n), { spark: true, speed: 1.1, gravity: 0.3 });
        ring(t, c, 600, 1.1);
      });
    }
  },
  effect(a, c, s) {
    const targets = a.pieceSqs.length ? a.pieceSqs : a.sqs.length ? a.sqs.slice(0, 8) : [];
    if (!targets.length) {
      ring(a.main, c, 900, 2.2);
      burst(a.main, [c, '#e0f2fe', '#ffffff'], Math.round(18 * s.n), { gravity: -0.35, speed: 0.5 });
      return;
    }
    for (const t of targets) {
      aura(t, c, 1000);
      burst(t, [c, '#ffffff'], Math.round(9 * s.n), { gravity: -0.45, speed: 0.35, spread: Math.PI });
    }
  },
  counter(a, c) {
    ring(a.main, c, 700, 1.8);
  },
  ritual(a, c, s) {
    sigil(a.main, c, 1300, 1.15);
    embers(a.sqs.length ? a.sqs : [], ['#e11d48', '#7f1d1d', '#fda4af'], Math.round(14 * s.n));
    if (!a.sqs.length)
      burst(a.main, ['#e11d48', '#7f1d1d'], Math.round(14 * s.n), { gravity: -0.3, speed: 0.4 });
  },
  realm(_a, c, s) {
    vignette(c, 1400);
    ring(MIDDLE(), c, 1000, 3.6);
    burst(MIDDLE(), [c, '#c4b5fd', '#ffffff'], Math.round(26 * s.n), { speed: 0.8, gravity: 0 });
  },
  chaos(a, _c, s) {
    burst(a.main, CONFETTI, Math.round(26 * s.n), { gravity: 1, speed: 1.2 });
    glyph(a.main, 'dice', 900, 0.6);
  },
};

/** Play the template for a card: class theme + rarity extras. */
export function playTemplate(def: CardDef, a: Anchor): void {
  const color = def.anim.palette ?? CLASS_META[def.cls].color;
  const s = SCALE[def.rarity];
  if (s.dim) dim(s.dim, def.rarity === 'legendary' || def.rarity === 'mythic' ? 2200 : 1400);
  if (def.rarity === 'legendary') {
    vignette(RARITY_META.legendary.color, 2400);
    push(1.045, 1100);
  }
  if (def.rarity === 'mythic') {
    // A prism sweep: rings in every colour, then a shower of prism sparks.
    vignette(RARITY_META.mythic.color, 2600);
    push(1.05, 1200);
    PRISM.forEach((c, i) => after(i * 90, () => ring(a.main, c, 900, 1.6 + i * 0.45, 0.1)));
    after(450, () => burst(a.main, PRISM, 44, { spark: true, speed: 1.3, gravity: 0.3 }));
  }
  CLASS_FX[def.cls](a, color, s);
  if (def.rarity !== 'common') glyph(a.main, def.anim.icon ?? spriteForCard(def.id, def.icon), 1000, 0.6);
  if (s.shake) after(320, () => shake(s.shake, 380));
}
