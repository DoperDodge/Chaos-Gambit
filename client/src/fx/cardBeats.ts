/**
 * Beats for card events (§11). Each beat patches the display view from the authoritative target
 * so state changes appear in event order, and fires the VFX for it: the flying card (CardFx),
 * the class x rarity template anchored on the card's targets, the bespoke scene for Legendaries
 * and signature Epics, and small accents for every piece/zone/status event the cards cause.
 */
import {
  BURNOUT_TURNS,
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
import { cardSprite } from '../cards/pixel/art';
import { noteOpponentDraw, playSpin, spinBeatMs } from '../cards/Wheel';
import { cardFx } from './CardFx';
import { flash, registerBeat, showBanner, useDisplay } from './director';
import { noteCardShown } from './lastPlayed';
import { SCENES } from './scenes';
import { sfx } from './sfx';
import { anchorOf, playTemplate, type Anchor } from './templates';
import * as vfx from './vfx';
import './overdrive';

/** Card beat lengths per rarity (§11 tier budgets; the board effect overlaps the next beats). */
const TIER_MS: Record<Rarity, number> = {
  common: 650,
  rare: 950,
  epic: 1500,
  legendary: 2600,
  mythic: 3200,
};
/** When the board effect starts, as a share of the card beat (the card lands first). */
const LEAD: Record<Rarity, number> = { common: 0.3, rare: 0.35, epic: 0.38, legendary: 0.4, mythic: 0.42 };
/** The opponent's played card is held up this long (fly-in included) so it can be read. */
const READ_MS: Record<Rarity, number> = {
  common: 1900,
  rare: 2000,
  epic: 2100,
  legendary: 2200,
  mythic: 2600,
};
/** Extra hold when an opponent's face-down card flips face up (trap sprung, Counter fired). */
const FLIP_READ_MS = 1300;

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
type Seat = PlayerView['players'][number];
function patchSeat(d: Draft, side: 0 | 1, fn: (p: Seat) => Seat): void {
  const players: PlayerView['players'] = [d.view.players[0], d.view.players[1]];
  players[side] = fn(players[side]);
  d.view = { ...d.view, players };
}
/** A card leaves `side`'s hand on screen when its beat starts (not when the server says so). */
function leaveHand(d: Draft, side: 0 | 1, iid: number | undefined): void {
  patchSeat(d, side, (p) => ({
    ...p,
    ...(p.hand ? { hand: p.hand.filter((c) => c.iid !== iid) } : {}),
    handCount: Math.max(0, p.handCount - 1),
  }));
}
/** Hands catch up with the server (a won card shows up once the wheel has finished). */
function syncHands(d: Draft): void {
  const t = target();
  if (!t) return;
  for (const side of [0, 1] as const)
    patchSeat(d, side, (p) => ({
      ...p,
      ...(t.players[side].hand ? { hand: t.players[side].hand } : {}),
      handCount: t.players[side].handCount,
      pendingWheel: t.players[side].pendingWheel,
    }));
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
  const tier = TIER_MS[ev.rarity] ?? 800;
  // The opponent's card comes up full size and holds long enough to read before it resolves
  // (I know my own card already, so mine just flies to the table).
  const theirs = ev.side !== target()?.me;
  const lead = theirs ? READ_MS[ev.rarity] : tier * LEAD[ev.rarity];
  // A Counter stops it: no board effect (the Cancelled stamp follows).
  const cancelled = rest.some((e) => e.t === 'CARD_CANCELLED' && e.side === ev.side && e.card === ev.card);
  const ms = theirs ? lead + tier * (1 - LEAD[ev.rarity]) : tier;
  return {
    ms,
    start(d) {
      sfx('card');
      noteCardShown(ev.side, ev.card);
      leaveHand(d, ev.side, ev.iid);
      showBanner(
        def?.name ?? ev.card,
        `${nameOf(ev.side)} · ${RARITY_META[ev.rarity].shape} ${RARITY_META[ev.rarity].name} ${CLASS_META[ev.cls].name}`,
        ev.rarity,
        ms,
        def ? cardSprite(def.id, def.icon) : undefined,
      );
      const a = def && here(0) ? anchorOf(d.view, def, ev.picks, ev.side) : null;
      const to = a && typeof a.main === 'number' ? vfx.screenOffsetOf(a.main) : null;
      cardFx({
        mode: theirs ? 'reveal' : 'play',
        card: ev.card,
        rarity: ev.rarity,
        mine: !theirs,
        ms: theirs ? lead + 420 : tier + 200,
        ...(theirs ? { read: lead, big: true } : {}),
        ...(to ? { to } : {}),
      });
      if (!def || !a || cancelled) return;
      vfx.after(lead, () => {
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
      leaveHand(d, ev.side, ev.iid);
      const mine = ev.side === d.view.me;
      const def = ev.card ? cardDef(ev.card) : undefined;
      showBanner(
        def ? `${def.name} set` : 'Card set face-down',
        nameOf(ev.side),
        'common',
        650,
        def ? cardSprite(def.id, def.icon) : undefined,
      );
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
  // The opponent's trap flips face up and holds so I can read what got me.
  const theirs = ev.side !== target()?.me;
  const read = theirs ? FLIP_READ_MS : 0;
  return {
    ms: 850 + read,
    start(d) {
      sfx('trap');
      noteCardShown(ev.side, ev.card);
      showBanner(
        `${def?.name ?? 'Trap'}!`,
        `${nameOf(ev.side)}'s trap springs`,
        'trap',
        850 + read,
        def ? cardSprite(def.id, def.icon) : 'beartrap',
      );
      cardFx({
        mode: 'flip',
        card: ev.card,
        rarity: def?.rarity ?? 'common',
        mine: !theirs,
        ms: 1000 + read,
        ...(theirs ? { read: 600 + read, big: true } : {}),
      });
      if (ev.sq !== undefined) flash(0, [ev.sq], 'trap', 800);
      if (!here(0)) return;
      const a = anchorAt(d, ev.side, ev.sq, ev.pid);
      const c = def?.anim.palette ?? CLASS_META.trap.color;
      vfx.after(read, () => {
        vfx.crackle(vfx.SKY(), a.main, c, 380);
        vfx.after(220, () => {
          vfx.ring(a.main, c, 600, 1.5);
          vfx.burst(a.main, [c, '#ffffff', '#fecaca'], 18, { spark: true, speed: 1 });
        });
        if (def?.anim.bespoke) SCENES[def.anim.bespoke](a, { def, rest });
      });
    },
  };
});

/** A face-down card turned face up (a Counter firing, Bait & Switch, a sweep). */
registerBeat('CARD_REVEALED', (ev) => {
  if (ev.t !== 'CARD_REVEALED') return null;
  const def = cardDef(ev.card);
  const theirs = ev.side !== target()?.me;
  const read = theirs ? FLIP_READ_MS : 0;
  return {
    ms: 700 + read,
    start() {
      sfx('card');
      noteCardShown(ev.side, ev.card);
      cardFx({
        mode: 'flip',
        card: ev.card,
        rarity: def?.rarity ?? 'common',
        mine: !theirs,
        ms: 900 + read,
        ...(theirs ? { read: 500 + read, big: true } : {}),
      });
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

registerBeat('WHEEL_SPUN', (ev, { next, rest }) => {
  if (ev.t !== 'WHEEL_SPUN') return null;
  // The opponent's spin is not animated on my screen: a card back tinted with the (public)
  // rarity pops into their hand instead.
  const t = target();
  if (ev.side !== t?.me) {
    const count = t?.players[ev.side].handCount ?? 0;
    return {
      ms: 280,
      start() {
        noteOpponentDraw(ev.rarity, count);
        sfx('card');
      },
    };
  }
  // Rerolls, Redraw's three draws, cards' special wheels and all but the last of several spins
  // in a row (Windfall) are quick spins.
  const quick =
    ev.wheel !== 'normal' ||
    !!ev.reroll ||
    (next?.t === 'CARD_GAINED' && next.how === 'redraw') ||
    rest.some((e) => e.t === 'WHEEL_SPUN' && e.side === ev.side);
  return {
    ms: spinBeatMs(quick),
    start() {
      playSpin({
        wedge: ev.wedge,
        rarity: ev.rarity,
        ...(ev.card ? { card: ev.card } : {}),
        wheel: ev.wheel,
        quick,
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

registerBeat('CARD_GAINED', (ev) => {
  if (ev.t !== 'CARD_GAINED') return null;
  return {
    ms: 0,
    start(d) {
      syncHands(d);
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
        vfx.glyph(ev.sq, 'bomb', 700, 0.6);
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
        cardDef(ev.card)?.name ?? 'Realm',
        `A realm opens — ${ev.turns} turns`,
        'legendary',
        1400,
        cardDef(ev.card) ? cardSprite(ev.card, cardDef(ev.card)!.icon) : 'portal',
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
      noteCardShown(ev.side, ev.card);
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
    vfx.glyph(sqs[0]!, 'shield', 600, 0.5);
  },
  resisted(sqs) {
    vfx.ring(sqs[0]!, '#e2e8f0', 450, 1, 0.12);
    vfx.glyph(sqs[0]!, 'hand', 600, 0.45);
  },
  scapegoat(sqs) {
    vfx.sigil(sqs[0]!, '#e11d48', 700, 0.8);
    vfx.embers(sqs, ['#e11d48', '#7f1d1d'], 10);
  },
  // Mythic passives (M9)
  parry(sqs) {
    const at = sqs[0]!;
    sfx('parry');
    vfx.flash([at], '#ffffff', 260, 0.75);
    vfx.crackle(vfx.SKY(), at, '#e2e8f0', 260);
    vfx.burst(at, ['#ffffff', '#ffd84a', '#e2e8f0'], 26, { spark: true, speed: 1.5 });
    vfx.ring(at, '#ffd84a', 520, 1.4, 0.12);
    vfx.glyph(at, 'parry', 700, 0.62);
    vfx.shake(4, 260);
  },
  warded(sqs) {
    vfx.ring(sqs[0]!, '#63e3ea', 560, 1.15, 0.2);
    vfx.glyph(sqs[0]!, 'ward', 650, 0.52);
  },
  bounce(sqs) {
    const at = sqs[0]!;
    vfx.ring(at, '#ff4fd8', 380, 1.05, 0.22);
    vfx.after(160, () => vfx.ring(at, '#63e3ea', 420, 1.5, 0.14));
    vfx.glyph(at, 'boomerang', 650, 0.52);
  },
  // No Limits burns out (M10): it shorts out in red, sparks and smoke, and goes haywire.
  burnout(sqs) {
    const at = sqs[0]!;
    sfx('burnout');
    vfx.flash([at], '#ff3b3b', 420, 0.7);
    vfx.crackle({ x: vfx.pointOf(at).x - 0.6, y: vfx.pointOf(at).y - 0.7 }, at, '#ff5e5e', 380);
    vfx.after(120, () =>
      vfx.crackle({ x: vfx.pointOf(at).x + 0.7, y: vfx.pointOf(at).y - 0.5 }, at, '#22e3ff', 320),
    );
    vfx.burst(at, ['#ff3b3b', '#ffd84a', '#ffffff'], 30, { spark: true, speed: 1.4 });
    vfx.after(260, () =>
      vfx.burst(at, ['#57534e', '#a8a29e', '#292524'], 16, { gravity: -0.6, speed: 0.35, life: 1.2 }),
    );
    vfx.ring(at, '#ff3b3b', 600, 1.5, 0.16);
    vfx.glyph(at, 'heat', 900, 0.62);
    vfx.shake(5, 320);
    showBanner(
      'Haywire!',
      `No Limits overheated: it works for the other side for ${BURNOUT_TURNS} turns`,
      'burnout',
      1900,
      '♨️',
    );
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
