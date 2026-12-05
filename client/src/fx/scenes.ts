/**
 * Bespoke scenes (§11 "always bespoke"): every Legendary and the signature Epics. Typed as
 * `Record<BespokeKey, Scene>` so a card naming a scene that doesn't exist fails to compile.
 * Scenes run on top of the class template; they may look ahead at the rest of the event batch
 * (walls about to rise, pieces about to spawn) to aim at the right squares.
 */
import type { BespokeKey, CardDef, GameEvent } from '@cg/shared';
import { SPECTRUM } from '../board/dash';
import { pieceSilhouette } from '../board/PieceSvg';
import type { Anchor } from './templates';
import {
  afterimage,
  after,
  allSquares,
  aura,
  beam,
  burst,
  crackle,
  dim,
  embers,
  flash,
  glyph,
  implode,
  MIDDLE,
  pieceFx,
  pointOf,
  push,
  ring,
  shake,
  sigil,
  SKY,
  streak,
  trail,
  vignette,
  zone,
  type Where,
} from './vfx';

export interface SceneCtx {
  def: CardDef | undefined;
  /** Events that follow in the same update (what the card is about to do). */
  rest: readonly GameEvent[];
}
export type Scene = (a: Anchor, c: SceneCtx) => void;

const GOLD = '#f59e0b';
const FIRE = ['#f97316', '#fbbf24', '#ef4444', '#fde68a'];
const ICE = ['#7dd3fc', '#e0f2fe', '#38bdf8'];
const SHADOW = ['#1e1b4b', '#4c1d95', '#0f172a'];
const NECRO = ['#22c55e', '#14532d', '#bbf7d0'];
const CONFETTI = ['#f43f5e', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7', '#fde047'];
const PRISM = ['#ff4fd8', '#ffd84a', '#63e3ea', '#8ee07a', '#b05cff'];

/** Squares of upcoming events of one type (look-ahead). */
function upcoming(rest: readonly GameEvent[], pick: (e: GameEvent) => number[] | null): number[] {
  const out: number[] = [];
  for (const e of rest) {
    const s = pick(e);
    if (s) out.push(...s);
  }
  return out;
}
const spawned = (rest: readonly GameEvent[]) =>
  upcoming(rest, (e) => (e.t === 'PIECE_SPAWNED' && e.board === 0 ? [e.sq] : null));
const zoneSqs = (rest: readonly GameEvent[], k: string) =>
  upcoming(rest, (e) => (e.t === 'ZONE_CREATED' && e.k === k ? e.sqs : null));
const moved = (rest: readonly GameEvent[]) =>
  rest.filter(
    (e): e is Extract<GameEvent, { t: 'PIECE_TELEPORTED' }> => e.t === 'PIECE_TELEPORTED' && e.board === 0,
  );

function rain(color: string | string[], n: number): void {
  const sqs = allSquares();
  for (let i = 0; i < n; i++) {
    const sq = sqs[(i * 37 + 11) % sqs.length]!;
    after(i * 70, () => trail(SKY(), sq, Array.isArray(color) ? color[i % color.length]! : color, 420, 0.1));
  }
}

export const SCENES: Record<BespokeKey, Scene> = {
  // ---- Legendaries ----------------------------------------------------------------------------
  worldSpin() {
    glyph(MIDDLE(), 'cycle', 1400, 1.4);
    ring(MIDDLE(), GOLD, 1400, 5);
    // the board turn itself plays on BOARD_ROTATED
  },
  reaper(a) {
    vignette('rgba(15,23,42,0.95)', 2200);
    burst(a.main, SHADOW, 40, { speed: 0.6, gravity: -0.2, life: 1.4, size: 0.12 });
    glyph(a.main, 'skull', 1800, 1.1);
    ring(a.main, '#94a3b8', 1200, 2.5);
  },
  labyrinth(_a, c) {
    const walls = zoneSqs(c.rest, 'labyrinth');
    walls.forEach((sq, i) =>
      after(i * 90, () => {
        flash([sq], '#78716c', 700, 0.85);
        burst(sq, ['#a8a29e', '#57534e'], 8, {
          speed: 0.45,
          gravity: 1.2,
          spread: Math.PI,
          dir: -Math.PI / 2,
        });
      }),
    );
    after(walls.length * 90, () => shake(4, 400));
  },
  divineRetribution(a) {
    flash(allSquares(), '#fffbeb', 500, 0.5);
    crackle(SKY(), a.main, '#fde68a', 700);
    after(250, () => {
      ring(a.main, GOLD, 900, 2.6);
      burst(a.main, ['#fde68a', '#ffffff'], 40, { spark: true, speed: 1.4 });
      shake(6, 450);
    });
    glyph(a.main, 'scales', 1600, 1);
  },
  noMansLand(_a, c) {
    const mines = zoneSqs(c.rest, 'mines');
    if (mines.length) {
      // only the owner receives the mines' squares: they pulse, then sink out of sight
      for (const sq of mines) {
        zone([sq], '#ef4444', 1400);
        after(500, () => ring(sq, '#ef4444', 700, -1));
      }
    } else {
      vignette('rgba(127,29,29,0.9)', 1800);
      glyph(MIDDLE(), 'skullbones', 1600, 1.3);
    }
  },
  divineSmite(a) {
    beam(SKY(), a.main, '#fde68a', 900, 0.45);
    after(300, () => {
      ring(a.main, '#fef3c7', 800, 2.4, 0.2);
      burst(a.main, ['#ffffff', '#fde68a', '#fbbf24'], 50, { speed: 1.5, spark: true });
      shake(6, 500);
    });
  },
  orbitalLance(a) {
    const file = a.sqs;
    if (!file.length) return;
    const top = file.reduce((m, q) => (q > m ? q : m), file[0]!);
    const bottom = file.reduce((m, q) => (q < m ? q : m), file[0]!);
    beam(SKY(), top, '#f43f5e', 400, 0.3);
    after(250, () => {
      beam(top, bottom, '#f43f5e', 900, 0.42);
      file.forEach((sq, i) =>
        after(i * 40, () => burst(sq, ['#fecdd3', '#f43f5e', '#ffffff'], 10, { spark: true, speed: 1 })),
      );
      shake(6, 600);
    });
  },
  coup(a) {
    for (const id of a.pieceIds) pieceFx(id, 'spin', 900);
    glyph(a.main, 'crown', 1500, 1);
    ring(a.main, GOLD, 900, 2);
  },
  timeRewind() {
    vignette('rgba(120,53,15,0.85)', 2200);
    sigil(MIDDLE(), '#fbbf24', 2200, 3.4);
    glyph(MIDDLE(), 'hourglass', 1800, 1.3);
  },
  warriorKing(a) {
    aura(a.main, GOLD, 2000, 1.2);
    sigil(a.main, '#fbbf24', 1800, 1.1);
    glyph(a.main, 'swords', 1600, 0.9);
  },
  mobilization(_a, c) {
    const sqs = spawned(c.rest);
    glyph(MIDDLE(), 'trumpet', 1200, 1.1);
    sqs.forEach((sq, i) => after(150 + i * 160, () => ring(sq, '#e5e7eb', 600, 1.2)));
  },
  stolenFate(a) {
    vignette('rgba(88,28,135,0.85)', 1600);
    trail({ x: -1, y: 4 }, { x: 9, y: 4 }, '#c084fc', 700, 0.3);
    glyph(a.main, 'crystal', 1400, 1.1);
  },
  resurrection(_a, c) {
    const sqs = spawned(c.rest);
    sigil(MIDDLE(), GOLD, 2000, 3);
    for (const sq of sqs) {
      embers([sq], ['#fde68a', '#ffffff'], 10);
      aura(sq, GOLD, 1500);
    }
  },
  faustian(a) {
    dim(0.5, 2000);
    sigil(a.main, '#dc2626', 1800, 1.6);
    burst(a.main, FIRE, 30, { gravity: -0.6, speed: 0.6 });
    glyph(a.main, 'devil', 1600, 1.1);
  },
  necromancy(a) {
    dim(0.45, 2000);
    sigil(a.main, '#22c55e', 1800, 1.5);
    burst(a.main, NECRO, 28, { gravity: -0.4, speed: 0.5, life: 1.2 });
    glyph(a.main, 'skull', 1500, 1);
  },
  ambush() {
    vignette('rgba(76,29,149,0.9)', 1600);
    push(0.94, 900);
    glyph(MIDDLE(), 'dagger', 1300, 1.2);
  },
  chronoBubble(a) {
    ring(a.main, '#a5f3fc', 1600, 3, 0.08);
    ring(a.main, '#67e8f9', 1600, 2.2, 0.05);
    glyph(a.main, 'hourglass', 1500, 1);
  },
  dragonsLair() {
    vignette('rgba(127,29,29,0.95)', 2200);
    burst(MIDDLE(), FIRE, 60, { speed: 1.3, gravity: -0.2, life: 1.1 });
    glyph(MIDDLE(), 'dragon', 1800, 1.6);
    after(400, () => shake(6, 500));
  },
  bigBang(_a, c) {
    flash(allSquares(), '#ffffff', 600, 0.7);
    ring(MIDDLE(), '#ffffff', 1200, 6, 0.25);
    burst(MIDDLE(), CONFETTI, 80, { speed: 1.8, gravity: 0.2, life: 1.2 });
    shake(6, 700);
    push(1.06, 900);
    for (const e of moved(c.rest)) after(300, () => trail(e.from, e.to, '#fde047', 450, 0.12));
  },
  wheelOfGods() {
    const centre = MIDDLE();
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      after(i * 60, () =>
        beam(
          centre,
          { x: centre.x + Math.cos(ang) * 5, y: centre.y + Math.sin(ang) * 5 },
          CONFETTI[i % 6]!,
          700,
          0.1,
        ),
      );
    }
    glyph(centre, 'roulette', 2000, 1.6);
    after(800, () => burst(centre, CONFETTI, 50, { speed: 1.4, gravity: 0.8 }));
  },

  // ---- Mythics (M9): prism colours, a beat longer than a Legendary ----------------------------
  parryTerry(a, c) {
    const at = spawned(c.rest)[0] ?? a.main;
    dim(0.5, 2000);
    vignette('rgba(255,79,216,0.85)', 2200);
    // He arrives in a flash of steel: two blades cross over his square, then the parry glints.
    beam({ x: -1, y: -1 }, at, '#e2e8f0', 420, 0.12);
    after(140, () => beam({ x: 9, y: -1 }, at, '#e2e8f0', 420, 0.12));
    after(420, () => {
      flash([at], '#ffffff', 300, 0.8);
      burst(at, ['#ffffff', '#ffd84a', '#e2e8f0'], 40, { spark: true, speed: 1.6 });
      PRISM.forEach((col, i) => after(i * 80, () => ring(at, col, 800, 1.4 + i * 0.4, 0.1)));
      glyph(at, 'fencer', 1500, 1.1);
      shake(5, 320);
    });
    after(1100, () => glyph(at, 'parry', 900, 0.7));
  },
  bounceBack(a, c) {
    const at = spawned(c.rest)[0] ?? a.main;
    dim(0.5, 2000);
    vignette('rgba(99,227,234,0.8)', 2200);
    // He drops in and bounces twice; the prism rings carry his ward outward.
    trail(SKY(), at, '#ff4fd8', 420, 0.2);
    after(400, () => {
      ring(at, '#ff4fd8', 600, 1.6, 0.18);
      burst(at, PRISM, 30, { speed: 1.2, gravity: 0.9 });
      shake(5, 260);
      glyph(at, 'bouncer', 1500, 1.1);
    });
    after(700, () => ring(at, '#63e3ea', 520, 1.2, 0.16));
    after(950, () => ring(at, '#ffd84a', 460, 0.9, 0.14));
    after(1150, () => {
      PRISM.forEach((col, i) => after(i * 90, () => ring(at, col, 1000, 2 + i * 0.6, 0.08)));
      glyph(at, 'ward', 900, 0.7);
    });
  },

  noLimits(a, c) {
    const at = spawned(c.rest)[0] ?? a.main;
    dim(0.55, 2200);
    vignette('rgba(57,255,136,0.7)', 2300);
    // It boots: a raster scan runs down the board, then seven spectrum afterimages converge on
    // its square from every side at once, and the implant lights up.
    for (let row = 0; row < 8; row++)
      after(row * 45, () =>
        streak({ x: -0.5, y: row + 0.5 }, { x: 8.5, y: row + 0.5 }, '#39ff88', 380, 0.03),
      );
    const shape = pieceSilhouette('L');
    const centre = pointOf(at);
    SPECTRUM.forEach((col, i) => {
      const ang = (i / SPECTRUM.length) * Math.PI * 2 - Math.PI / 2;
      const dx = Math.cos(ang) * 1.7;
      const dy = Math.sin(ang) * 1.7;
      after(380 + i * 60, () =>
        afterimage({ x: centre.x + dx, y: centre.y + dy }, shape, col, 640, {
          alpha: 0.75,
          drift: { x: -dx, y: -dy },
        }),
      );
    });
    after(900, () => {
      flash([at], '#d9fff0', 320, 0.85);
      burst(at, ['#39ff88', '#22e3ff', '#ffffff', '#ff3fd2'], 40, { spark: true, speed: 1.6 });
      ring(at, '#39ff88', 700, 1.8, 0.14);
      after(120, () => ring(at, '#22e3ff', 760, 2.6, 0.08));
      glyph(at, 'runner', 1100, 1.1);
      shake(4, 260);
    });
  },

  // ---- Signature Epics and other set pieces -------------------------------------------------
  meteor(a) {
    zone(a.sqs, '#f97316', 1600);
    trail({ x: 9, y: -2 }, a.main, '#fb923c', 800, 0.3);
    after(700, () => glyph(a.main, 'meteor', 1200, 1));
  },
  wildfire(a) {
    burst(a.main, FIRE, 40, { gravity: -0.8, speed: 0.6, life: 1.2 });
    glyph(a.main, 'fire', 1400, 1);
    ring(a.main, '#f97316', 900, 1.8);
  },
  fog() {
    for (let i = 0; i < 8; i++) {
      const at: Where = { x: 1 + (i % 4) * 2, y: 1 + Math.floor(i / 4) * 5 };
      after(i * 80, () =>
        burst(at, ['#cbd5e1', '#94a3b8', '#e2e8f0'], 10, { speed: 0.25, gravity: 0, life: 1.6, size: 0.22 }),
      );
    }
    vignette('rgba(148,163,184,0.9)', 2000);
  },
  singularity(a) {
    ring(a.main, '#a78bfa', 1400, -3);
    implode(a.main, [...SHADOW, '#a78bfa'], 40, 2.6, 1.1);
    glyph(a.main, 'blackhole', 1300, 1);
  },
  hercules(a) {
    aura(a.main, GOLD, 1600, 1.1);
    burst(a.main, ['#fde68a', '#ffffff'], 30, { gravity: -0.5, speed: 0.6 });
    glyph(a.main, 'arm', 1400, 1);
    after(300, () => shake(4, 350));
  },
  phoenix(_a, c) {
    const at: Where = spawned(c.rest)[0] ?? MIDDLE();
    burst(at, FIRE, 50, { gravity: -1, speed: 0.8, life: 1.3 });
    glyph(at, 'phoenix', 1600, 1.2);
    ring(at, '#f97316', 1000, 2);
  },
  possession(a) {
    for (const id of a.pieceIds) pieceFx(id, 'glow', 1200);
    aura(a.main, '#a855f7', 1500, 1.1);
    burst(a.main, ['#c084fc', '#581c87'], 24, { speed: 0.5, gravity: -0.2 });
    glyph(a.main, 'eye', 1400, 1);
  },
  oubliette(a) {
    ring(a.main, '#1e1b4b', 900, -1.6, 0.3);
    implode(a.main, [...SHADOW, '#6366f1'], 28, 1.6, 0.8);
    glyph(a.main, 'key', 1200, 0.9);
  },
  timeBomb(a) {
    glyph(a.main, 'timebomb', 1400, 1);
    ring(a.main, '#ef4444', 600, 1.2);
    after(500, () => ring(a.main, '#ef4444', 600, 1.2));
  },
  cavalryClash() {
    vignette('rgba(120,53,15,0.85)', 1500);
    glyph(MIDDLE(), 'knight', 1400, 1.3);
    burst(MIDDLE(), ['#d6d3d1', '#a8a29e'], 30, { speed: 1, gravity: 0.6 });
  },
  underworldDuel() {
    dim(0.5, 1800);
    glyph(MIDDLE(), 'skull', 1500, 1.3);
    embers(
      allSquares().filter((_, i) => i % 5 === 0),
      NECRO,
      30,
    );
  },
  flood(a) {
    zone(a.sqs, '#0ea5e9', 1600);
    for (const sq of a.sqs.slice(0, 16)) burst(sq, ICE, 3, { speed: 0.3, gravity: 0.4, spread: Math.PI });
  },
  timeStop() {
    vignette('rgba(14,116,144,0.85)', 1600);
    sigil(MIDDLE(), '#67e8f9', 1600, 2.6);
    glyph(MIDDLE(), 'pause', 1300, 1.2);
  },
  tornado() {
    glyph(MIDDLE(), 'tornado', 1300, 1.2);
    rain(['#cbd5e1', '#94a3b8'], 10);
  },
};
