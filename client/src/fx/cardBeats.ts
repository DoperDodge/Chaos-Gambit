/**
 * Beats for card events (§11). Each beat patches the display view from the authoritative target
 * so state changes appear in event order, and fires the VFX for it: the flying card (CardFx),
 * the class x rarity template anchored on the card's targets, the bespoke scene for Legendaries
 * and signature Epics, and small accents for every piece/zone/status event the cards cause.
 */
import {
  CLASS_META,
  EFFECT_KINDS,
  RARITY_META,
  STATUS_KINDS,
  cardDef,
  sqName,
  type GameEvent,
  type PieceView,
  type PlayerView,
  type Rarity,
} from '@cg/shared';
import { useSession } from '../app/game';
import { playSpin } from '../cards/Wheel';
import { cardFx } from './CardFx';
import { flash, registerBeat, showBanner, useDisplay } from './director';
import { SCENES } from './scenes';
import { sfx } from './sfx';
import { anchorOf, playTemplate, type Anchor } from './templates';
import * as vfx from './vfx';

/** Card beat lengths per rarity (§11 tier budgets; the board effect overlaps the next beats). */
const TIER_MS: Record<Rarity, number> = { common: 650, rare: 950, epic: 1500, legendary: 2600 };
/** When the board effect starts, as a share of the card beat (the card lands first). */
const LEAD: Record<Rarity, number> = { common: 0.3, rare: 0.35, epic: 0.38, legendary: 0.4 };

const DUST = ['#e7e5e4', '#a8a29e', '#d6d3d1'];
const ARCANE = ['#c4b5fd', '#a78bfa', '#ffffff'];

type Draft = { view: PlayerView; dying: Set<number>; snap: Set<number> };
const target = (): PlayerView | null => useDisplay.getState().target;
const nameOf = (side: number) => useSession.getState().names[side] ?? (side === 0 ? 'White' : 'Black');
/** Is `board` the one on screen (effects for other boards are not drawn)? */
const here = (board: number) => vfx.fxBoard() === board;

function syncPiece(d: Draft, pid: number): void {
  const t = target();
  const fromT = t?.pieces.find((p) => p.id === pid);
  const has = d.view.pieces.some((p) => p.id === pid);
  let pieces: PieceView[];
  if (fromT)
    pieces = has
      ? d.view.pieces.map((p) => (p.id === pid ? { ...fromT } : p))
      : [...d.view.pieces, { ...fromT }];
  else pieces = d.view.pieces.filter((p) => p.id !== pid);
  d.view = { ...d.view, pieces };
}
function syncEffects(d: Draft): void {
  const t = target();
  if (t) d.view = { ...d.view, effects: t.effects };
}
function syncAll(d: Draft): void {
  const t = target();
  if (t) d.view = { ...t };
}
function pieceSq(d: Draft, pid: number | undefined): number | undefined {
  if (pid === undefined) return undefined;
  const p = d.view.pieces.find((x) => x.id === pid && x.board === 0);
  return p && p.sq >= 0 ? p.sq : undefined;
}
/** An anchor on one square (traps, counters and primed cards fire without picks). */
function anchorAt(d: Draft, side: 0 | 1, sq: number | undefined, pid?: number): Anchor {
  const at = sq ?? pieceSq(d, pid);
  return {
    side,
    sqs: at === undefined ? [] : [at],
    pieceSqs: pid !== undefined && at !== undefined ? [at] : [],
    pieceIds: pid !== undefined ? [pid] : [],
    main: at ?? vfx.MIDDLE(),
  };
}

// ----------------------------------------------------------------------------------- cards

registerBeat('CARD_PLAYED', (ev, { rest }) => {
  if (ev.t !== 'CARD_PLAYED') return null;
  const def = cardDef(ev.card);
  const ms = TIER_MS[ev.rarity] ?? 800;
  return {
    ms,
    start(d) {
      sfx('card');
      showBanner(
        `${def?.icon ?? ''} ${def?.name ?? ev.card}`,
        `${nameOf(ev.side)} · ${RARITY_META[ev.rarity].shape} ${RARITY_META[ev.rarity].name} ${CLASS_META[ev.cls].name}`,
        ev.rarity,
        ms,
      );
      const a = def && here(0) ? anchorOf(d.view, def, ev.picks, ev.side) : null;
      const to = a && typeof a.main === 'number' ? vfx.screenOffsetOf(a.main) : null;
      cardFx({
        mode: 'play',
        card: ev.card,
        rarity: ev.rarity,
        mine: ev.side === d.view.me,
        ms: ms + 200,
        ...(to ? { to } : {}),
      });
      if (!def || !a) return;
      vfx.after(ms * LEAD[ev.rarity], () => {
        playTemplate(def, a);
        if (def.anim.bespoke) SCENES[def.anim.bespoke](a, { def, rest });
      });
    },
  };
});

registerBeat('CARD_SET', (ev) => {
  if (ev.t !== 'CARD_SET') return null;
  return {
    ms: 650,
    start(d) {
      sfx('card');
      const mine = ev.side === d.view.me;
      const def = ev.card ? cardDef(ev.card) : undefined;
      showBanner(def ? `${def.icon} ${def.name} set` : 'Card set face-down', nameOf(ev.side), 'common', 650);
      const sq = ev.sq ?? pieceSq(d, ev.pid);
      const to = sq !== undefined && here(0) ? vfx.screenOffsetOf(sq) : null;
      cardFx({
        mode: 'set',
        ...(ev.card ? { card: ev.card } : {}),
        rarity: def?.rarity ?? 'common',
        mine,
        ms: 950,
        ...(to ? { to } : {}),
      });
      if (sq !== undefined) {
        flash(0, [sq], 'trapSet', 600);
        // The token settles onto its square.
        vfx.after(700, () => vfx.ring(sq, CLASS_META.trap.color, 450, -1));
      }
    },
  };
});

registerBeat('CARD_CANCELLED', (ev, { rest }) => {
  if (ev.t !== 'CARD_CANCELLED') return null;
  const by = cardDef(ev.by);
  return {
    ms: 1100,
    start(d) {
      sfx('cancel');
      showBanner(
        'Cancelled!',
        `${by?.name ?? ev.by} stops ${cardDef(ev.card)?.name ?? ev.card}`,
        'cancel',
        1100,
      );
      const victim = cardDef(ev.card);
      cardFx({
        mode: 'stamp',
        card: ev.card,
        rarity: victim?.rarity ?? 'common',
        mine: ev.side === d.view.me,
        ms: 1200,
      });
      if (!here(0)) return;
      const c = by?.anim.palette ?? CLASS_META.counter.color;
      vfx.ring(vfx.MIDDLE(), c, 700, 3.2, 0.2);
      vfx.after(180, () => vfx.flash(vfx.allSquares(), c, 350, 0.18));
      if (by?.anim.bespoke) SCENES[by.anim.bespoke](anchorAt(d, ev.bySide, undefined), { def: by, rest });
    },
  };
});

registerBeat('TRAP_SPRUNG', (ev, { rest }) => {
  if (ev.t !== 'TRAP_SPRUNG') return null;
  const def = cardDef(ev.card);
  return {
    ms: 850,
    start(d) {
      sfx('trap');
      showBanner(
        `${def?.icon ?? '⚙'} ${def?.name ?? 'Trap'}!`,
        `${nameOf(ev.side)}'s trap springs`,
        'trap',
        850,
      );
      cardFx({
        mode: 'flip',
        card: ev.card,
        rarity: def?.rarity ?? 'common',
        mine: ev.side === d.view.me,
        ms: 1000,
      });
      if (ev.sq !== undefined) flash(0, [ev.sq], 'trap', 800);
      if (!here(0)) return;
      const a = anchorAt(d, ev.side, ev.sq, ev.pid);
      const c = def?.anim.palette ?? CLASS_META.trap.color;
      vfx.crackle(vfx.SKY(), a.main, c, 380);
      vfx.after(220, () => {
        vfx.ring(a.main, c, 600, 1.5);
        vfx.burst(a.main, [c, '#ffffff', '#fecaca'], 18, { spark: true, speed: 1 });
      });
      if (def?.anim.bespoke) SCENES[def.anim.bespoke](a, { def, rest });
    },
  };
});

registerBeat('CARD_FIZZLED', (ev) => {
  if (ev.t !== 'CARD_FIZZLED') return null;
  return {
    ms: 600,
    start() {
      showBanner('Fizzled', cardDef(ev.card)?.name, 'common', 600);
      if (here(0)) vfx.burst(vfx.MIDDLE(), ['#94a3b8', '#64748b'], 14, { speed: 0.35, gravity: 0.6 });
    },
  };
});

registerBeat('WHEEL_SPUN', (ev) => {
  if (ev.t !== 'WHEEL_SPUN') return null;
  const mine = ev.side === target()?.me;
  return {
    ms: ev.wheel !== 'normal' ? 1300 : mine ? 3900 : 1900,
    start() {
      playSpin({
        mine,
        wedge: ev.wedge,
        rarity: ev.rarity,
        ...(ev.card ? { card: ev.card } : {}),
        wheel: ev.wheel,
        who: nameOf(ev.side),
      });
    },
  };
});

registerBeat('CARD_STOLEN', (ev) => {
  if (ev.t !== 'CARD_STOLEN') return null;
  return {
    ms: 700,
    start(d) {
      const card = ev.card ? cardDef(ev.card) : undefined;
      cardFx({
        mode: 'swipe',
        ...(ev.card ? { card: ev.card } : {}),
        rarity: card?.rarity ?? 'common',
        mine: ev.to === d.view.me,
        ms: 900,
      });
    },
  };
});

// ----------------------------------------------------------------------------------- zones

for (const t of ['ZONE_CREATED', 'ZONE_CHANGED', 'ZONE_EXPIRED'] as const) {
  registerBeat(t, (ev) => ({
    ms: ev.t === 'ZONE_CREATED' ? 260 : 120,
    start(d) {
      syncEffects(d);
      if (ev.t !== 'ZONE_CREATED' || !ev.sqs.length) return;
      flash(ev.board, ev.sqs, 'zone', 500);
      if (!here(ev.board)) return;
      const c =
        (ev.src && cardDef(ev.src)?.anim.palette) ||
        (ev.src ? CLASS_META[cardDef(ev.src)?.cls ?? 'stage'].color : '#8b5cf6');
      vfx.zone(ev.sqs, c, 800);
      const kind = EFFECT_KINDS[ev.k];
      if (kind?.token && ev.sqs.length <= 4) for (const sq of ev.sqs) vfx.glyph(sq, kind.icon, 700, 0.45);
    },
  }));
}

registerBeat('ZONE_TRIGGERED', (ev) => {
  if (ev.t !== 'ZONE_TRIGGERED') return null;
  return {
    ms: ev.k === 'mines' ? 500 : 200,
    start() {
      if (ev.sq === undefined || !here(0)) return;
      if (ev.k === 'mines') {
        sfx('trap');
        vfx.flash([ev.sq], '#ef4444', 450, 0.8);
        vfx.burst(ev.sq, ['#f97316', '#fbbf24', '#ef4444', '#44403c'], 32, { spark: true, speed: 1.3 });
        vfx.ring(ev.sq, '#f97316', 600, 2);
        vfx.glyph(ev.sq, '💣', 700, 0.6);
        vfx.shake(4, 300);
      } else vfx.ring(ev.sq, '#fbbf24', 450, 1);
    },
  };
});

registerBeat('HAZARD_MOVED', (ev) => {
  if (ev.t !== 'HAZARD_MOVED') return null;
  return {
    ms: 300,
    start(d) {
      syncEffects(d);
      if (!here(0)) return;
      const kind = EFFECT_KINDS[ev.k];
      vfx.trail(ev.from, ev.to, '#cbd5e1', 320, 0.18);
      vfx.after(260, () => {
        vfx.burst(ev.to, ['#cbd5e1', '#94a3b8', '#e2e8f0'], 12, { speed: 0.6, gravity: 0 });
        if (kind) vfx.glyph(ev.to, kind.icon, 500, 0.5);
      });
    },
  };
});

registerBeat('BOARD_ROTATED', (ev) => {
  if (ev.t !== 'BOARD_ROTATED') return null;
  return {
    ms: 1200,
    start(d) {
      // The engine turns every piece 90° clockwise; the board element starts a quarter-turn back
      // and spins into place, and the pieces tumble as it lands.
      syncAll(d);
      for (const p of d.view.pieces) if (p.board === ev.board) d.snap.add(p.id);
      if (!here(ev.board)) return;
      vfx.spinBoard(-90, 1100);
      d.view.pieces.forEach((p, i) => {
        if (p.board === ev.board && p.sq >= 0)
          vfx.after(500 + (i % 8) * 40, () => vfx.pieceFx(p.id, 'spin', 600));
      });
    },
  };
});

// ----------------------------------------------------------------------------------- statuses

const STATUS_COLOR: Record<string, string> = {
  frozen: '#7dd3fc',
  shielded: '#fde68a',
  hasted: '#a3e635',
  ghost: '#e2e8f0',
  marked: '#ef4444',
  doomed: '#7f1d1d',
  fuse: '#f97316',
  poisoned: '#22c55e',
  slowed: '#94a3b8',
};

registerBeat('STATUS_ADDED', (ev) => {
  if (ev.t !== 'STATUS_ADDED') return null;
  return {
    ms: 0,
    start(d) {
      syncPiece(d, ev.pid);
      const sq = pieceSq(d, ev.pid);
      const kind = STATUS_KINDS[ev.k];
      if (sq === undefined || !kind || !here(0)) return;
      const c = STATUS_COLOR[ev.k] ?? (kind.negative ? '#f87171' : '#86efac');
      vfx.aura(sq, c, 700, 0.7);
      vfx.glyph(sq, kind.icon, 800, 0.45);
      if (ev.k === 'frozen')
        vfx.burst(sq, ['#e0f2fe', '#7dd3fc', '#ffffff'], 10, { speed: 0.4, gravity: 0.2 });
    },
  };
});
registerBeat('STATUS_REMOVED', (ev) => {
  if (ev.t !== 'STATUS_REMOVED') return null;
  return {
    ms: 0,
    start(d) {
      syncPiece(d, ev.pid);
      const sq = pieceSq(d, ev.pid);
      if (sq !== undefined && here(0) && ev.reason !== 'expired' && ev.reason !== 'captured')
        vfx.ring(sq, '#e2e8f0', 400, 0.9, 0.08);
    },
  };
});

// ----------------------------------------------------------------------------------- pieces

registerBeat('PIECE_PUSHED', (ev) => {
  if (ev.t !== 'PIECE_PUSHED') return null;
  return {
    ms: 260,
    start(d) {
      syncPiece(d, ev.pid);
      if (!here(ev.board)) return;
      vfx.burst(ev.from, DUST, 8, { speed: 0.5, gravity: 0.6 });
      vfx.trail(ev.from, ev.to, '#e2e8f0', 260, 0.08);
    },
  };
});
registerBeat('PIECE_TELEPORTED', (ev) => {
  if (ev.t !== 'PIECE_TELEPORTED') return null;
  return {
    ms: 300,
    start(d) {
      d.snap.add(ev.pid);
      flash(ev.board, [ev.from, ev.to], 'teleport', 500);
      syncPiece(d, ev.pid);
      if (!here(ev.board)) return;
      vfx.ring(ev.from, '#a78bfa', 380, -1.1);
      vfx.implode(ev.from, ARCANE, 10, 1, 0.4);
      vfx.after(140, () => {
        vfx.ring(ev.to, '#c4b5fd', 480, 1.2);
        vfx.pieceFx(ev.pid, 'pop', 420);
      });
    },
  };
});
registerBeat('PIECE_SWAPPED', (ev) => {
  if (ev.t !== 'PIECE_SWAPPED') return null;
  return {
    ms: 280,
    start(d) {
      syncPiece(d, ev.a);
      syncPiece(d, ev.b);
      if (!here(ev.board)) return;
      vfx.trail(ev.bTo, ev.aTo, '#38bdf8', 300, 0.1);
      vfx.trail(ev.aTo, ev.bTo, '#f472b6', 300, 0.1);
    },
  };
});
registerBeat('PIECE_SPAWNED', (ev) => {
  if (ev.t !== 'PIECE_SPAWNED') return null;
  return {
    ms: 260,
    start(d) {
      d.snap.add(ev.pid);
      syncPiece(d, ev.pid);
      flash(ev.board, [ev.sq], 'spawn', 500);
      if (!here(ev.board)) return;
      vfx.pieceFx(ev.pid, 'drop', 480);
      vfx.after(260, () =>
        vfx.burst(ev.sq, DUST, 10, { speed: 0.55, gravity: 0.9, spread: Math.PI, dir: -Math.PI / 2 }),
      );
    },
  };
});
registerBeat('PIECE_BANISHED', (ev) => {
  if (ev.t !== 'PIECE_BANISHED') return null;
  return {
    ms: 320,
    start(d) {
      d.snap.add(ev.pid);
      syncPiece(d, ev.pid);
      if (!here(ev.board)) return;
      vfx.ring(ev.sq, '#6366f1', 420, -1.2, 0.2);
      vfx.implode(ev.sq, ['#1e1b4b', '#6366f1', '#a5b4fc'], 16, 1.2, 0.5);
    },
  };
});
registerBeat('PIECE_RETURNED', (ev) => {
  if (ev.t !== 'PIECE_RETURNED') return null;
  return {
    ms: 300,
    start(d) {
      d.snap.add(ev.pid);
      syncPiece(d, ev.pid);
      if (!here(ev.board)) return;
      vfx.ring(ev.sq, '#a5b4fc', 480, 1.3);
      vfx.pieceFx(ev.pid, 'pop', 420);
    },
  };
});
registerBeat('PIECE_CONTROL', (ev) => {
  if (ev.t !== 'PIECE_CONTROL') return null;
  return {
    ms: 300,
    start(d) {
      d.snap.add(ev.pid);
      syncPiece(d, ev.pid);
      const sq = pieceSq(d, ev.pid);
      if (sq === undefined || !here(ev.board)) return;
      vfx.aura(sq, '#c084fc', 700, 0.8);
      vfx.pieceFx(ev.pid, 'glow', 700);
    },
  };
});

// ----------------------------------------------------------------------------------- realms

registerBeat('REALM_ENTERED', (ev) => {
  if (ev.t !== 'REALM_ENTERED') return null;
  return {
    ms: 1400,
    start(d) {
      syncAll(d);
      showBanner(
        `${cardDef(ev.card)?.icon ?? '◈'} ${cardDef(ev.card)?.name ?? 'Realm'}`,
        `A realm opens — ${ev.turns} turns`,
        'legendary',
        1400,
      );
      // The sub-board unfolds out of the table on the next frame (once it is rendered).
      requestAnimationFrame(() => {
        vfx.foldBoard('in', 750);
        const c = cardDef(ev.card)?.anim.palette ?? CLASS_META.realm.color;
        vfx.vignette(c, 1300);
        vfx.after(450, () => vfx.ring(vfx.MIDDLE(), c, 700, 3));
      });
    },
  };
});
registerBeat('REALM_ENDED', (ev) => {
  if (ev.t !== 'REALM_ENDED') return null;
  return {
    ms: 900,
    start(d) {
      syncAll(d);
      showBanner(
        'The realm closes',
        ev.reason === 'target slain' ? 'The target fell' : undefined,
        'rare',
        900,
      );
      // Fly back to the main board: it flips back up and the survivors pop into place.
      requestAnimationFrame(() => {
        vfx.foldBoard('out', 650);
        for (const p of d.view.pieces) if (p.board === 0 && p.sq >= 0) vfx.pieceFx(p.id, 'pop', 420);
      });
    },
  };
});

// ----------------------------------------------------------------------------------- rituals etc.

registerBeat('PRIMED', (ev) => {
  if (ev.t !== 'PRIMED') return null;
  return {
    ms: 600,
    start() {
      showBanner(`${cardDef(ev.card)?.name ?? ''} primed`, `${ev.n} turns to activate`, 'epic', 600);
      if (here(0)) vfx.sigil(vfx.MIDDLE(), CLASS_META.ritual.color, 900, 1.4);
    },
  };
});
registerBeat('PRIMED_ACTIVATED', (ev, { rest }) => {
  if (ev.t !== 'PRIMED_ACTIVATED') return null;
  const def = cardDef(ev.card);
  return {
    ms: 900,
    start(d) {
      showBanner(`${def?.name ?? ''} activated!`, nameOf(ev.side), 'epic', 900);
      if (!here(0)) return;
      const a = anchorAt(d, ev.side, undefined);
      if (def?.anim.bespoke) SCENES[def.anim.bespoke](a, { def, rest });
      else vfx.sigil(a.main, CLASS_META.ritual.color, 1000, 1.6);
    },
  };
});
registerBeat('LAST_CHANCE', (ev) => {
  if (ev.t !== 'LAST_CHANCE') return null;
  return {
    ms: 1100,
    start() {
      showBanner('Last Chance!', `${nameOf(ev.side)} must play a card that saves them`, 'legendary', 1100);
      if (here(0)) vfx.vignette('rgba(220,38,38,0.9)', 1400);
    },
  };
});
registerBeat('EXTRA_TURN', (ev) => {
  if (ev.t !== 'EXTRA_TURN') return null;
  return {
    ms: 700,
    start() {
      showBanner('Extra turn', nameOf(ev.side), 'epic', 700);
      if (here(0)) vfx.ring(vfx.MIDDLE(), '#a3e635', 700, 3.4, 0.1);
    },
  };
});

// ----------------------------------------------------------------------------------- engine FX

const FX: Record<string, (sqs: number[]) => void> = {
  explosion(sqs) {
    const c = sqs[0]!;
    vfx.flash(sqs, '#f97316', 450, 0.55);
    vfx.burst(c, ['#f97316', '#fbbf24', '#ef4444', '#44403c'], 36, { spark: true, speed: 1.4 });
    vfx.ring(c, '#fdba74', 650, 2.2);
    vfx.shake(5, 350);
  },
  meteor(sqs) {
    const c = sqs[Math.floor(sqs.length / 2)] ?? sqs[0]!;
    vfx.flash(sqs, '#fb923c', 600, 0.7);
    vfx.burst(c, ['#f97316', '#fde68a', '#7c2d12'], 44, { spark: true, speed: 1.5 });
    vfx.ring(c, '#fb923c', 800, 2.6, 0.22);
    vfx.shake(6, 450);
  },
  lightning(sqs) {
    sqs.forEach((sq, i) =>
      vfx.after(i * 90, () => {
        vfx.crackle(vfx.SKY(), sq, '#fde047', 320);
        vfx.flash([sq], '#fef9c3', 300, 0.8);
      }),
    );
  },
  starfall(sqs) {
    for (const sq of sqs) {
      vfx.trail(vfx.SKY(), sq, '#fde68a', 380, 0.12);
      vfx.after(330, () => vfx.burst(sq, ['#fde68a', '#ffffff', '#a5b4fc'], 16, { spark: true, speed: 1 }));
    }
  },
  shieldBlock(sqs) {
    vfx.ring(sqs[0]!, '#fde68a', 500, 1.1, 0.2);
    vfx.glyph(sqs[0]!, '🛡️', 600, 0.5);
  },
  resisted(sqs) {
    vfx.ring(sqs[0]!, '#e2e8f0', 450, 1, 0.12);
    vfx.glyph(sqs[0]!, '✋', 600, 0.45);
  },
  scapegoat(sqs) {
    vfx.sigil(sqs[0]!, '#e11d48', 700, 0.8);
    vfx.embers(sqs, ['#e11d48', '#7f1d1d'], 10);
  },
};

registerBeat('FX', (ev) => {
  if (ev.t !== 'FX') return null;
  return {
    ms: ev.key === 'meteor' || ev.key === 'explosion' ? 260 : 0,
    start() {
      if (!ev.sqs?.length) return;
      flash(ev.board, ev.sqs, ev.key, 600);
      if (here(ev.board)) FX[ev.key]?.(ev.sqs);
    },
  };
});

export function describeSq(sq: number): string {
  return sqName(sq);
}
export type { GameEvent };
