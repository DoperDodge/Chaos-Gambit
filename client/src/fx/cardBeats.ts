/**
 * Beats for card events (M4 baseline; M6 replaces these with richer VFX). Each beat patches the
 * display view from the authoritative target so state changes appear in event order.
 */
import {
  CLASS_META,
  RARITY_META,
  cardDef,
  sqName,
  type GameEvent,
  type PieceView,
  type PlayerView,
} from '@cg/shared';
import { useSession } from '../app/game';
import { playSpin } from '../cards/Wheel';
import { flash, registerBeat, showBanner, useDisplay } from './director';
import { sfx } from './sfx';

const TIER_MS: Record<string, number> = { common: 650, rare: 950, epic: 1500, legendary: 2600 };

type Draft = { view: PlayerView; dying: Set<number>; snap: Set<number> };
const target = (): PlayerView | null => useDisplay.getState().target;
const nameOf = (side: number) => useSession.getState().names[side] ?? (side === 0 ? 'White' : 'Black');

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

registerBeat('CARD_PLAYED', (ev) => {
  if (ev.t !== 'CARD_PLAYED') return null;
  const def = cardDef(ev.card);
  const ms = TIER_MS[ev.rarity] ?? 800;
  return {
    ms,
    start() {
      sfx('card');
      showBanner(
        `${def?.icon ?? ''} ${def?.name ?? ev.card}`,
        `${nameOf(ev.side)} · ${RARITY_META[ev.rarity].shape} ${RARITY_META[ev.rarity].name} ${CLASS_META[ev.cls].name}`,
        ev.rarity,
        ms,
      );
    },
  };
});
registerBeat('CARD_SET', (ev) => {
  if (ev.t !== 'CARD_SET') return null;
  return {
    ms: 450,
    start() {
      sfx('card');
      showBanner('Card set face-down', nameOf(ev.side), 'common', 450);
      if (ev.sq !== undefined) flash(0, [ev.sq], 'trapSet', 600);
    },
  };
});
registerBeat('CARD_CANCELLED', (ev) => {
  if (ev.t !== 'CARD_CANCELLED') return null;
  const by = cardDef(ev.by)?.name ?? ev.by;
  return {
    ms: 1000,
    start() {
      sfx('cancel');
      showBanner('Cancelled!', `${by} stops ${cardDef(ev.card)?.name ?? ev.card}`, 'cancel', 1000);
    },
  };
});
registerBeat('TRAP_SPRUNG', (ev) => {
  if (ev.t !== 'TRAP_SPRUNG') return null;
  return {
    ms: 800,
    start() {
      sfx('trap');
      showBanner(
        `${cardDef(ev.card)?.icon ?? '⚙'} ${cardDef(ev.card)?.name ?? 'Trap'}!`,
        `${nameOf(ev.side)}'s trap springs`,
        'trap',
        800,
      );
      if (ev.sq !== undefined) flash(0, [ev.sq], 'trap', 800);
    },
  };
});
registerBeat('CARD_FIZZLED', (ev) => {
  if (ev.t !== 'CARD_FIZZLED') return null;
  return { ms: 600, start: () => showBanner('Fizzled', cardDef(ev.card)?.name, 'common', 600) };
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

for (const t of ['ZONE_CREATED', 'ZONE_CHANGED', 'ZONE_EXPIRED'] as const) {
  registerBeat(t, (ev) => ({
    ms: ev.t === 'ZONE_CREATED' ? 260 : 120,
    start(d) {
      syncEffects(d);
      if (ev.t === 'ZONE_CREATED' && ev.sqs.length) flash(ev.board, ev.sqs, 'zone', 500);
    },
  }));
}
for (const t of ['STATUS_ADDED', 'STATUS_REMOVED'] as const) {
  registerBeat(t, (ev) => ({
    ms: 0,
    start(d) {
      if (ev.t === 'STATUS_ADDED' || ev.t === 'STATUS_REMOVED') syncPiece(d, ev.pid);
    },
  }));
}
registerBeat('PIECE_PUSHED', (ev) => {
  if (ev.t !== 'PIECE_PUSHED') return null;
  return { ms: 260, start: (d) => syncPiece(d, ev.pid) };
});
registerBeat('PIECE_TELEPORTED', (ev) => {
  if (ev.t !== 'PIECE_TELEPORTED') return null;
  return {
    ms: 300,
    start(d) {
      d.snap.add(ev.pid);
      flash(ev.board, [ev.from, ev.to], 'teleport', 500);
      syncPiece(d, ev.pid);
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
    },
  };
});
for (const t of ['PIECE_BANISHED', 'PIECE_RETURNED', 'PIECE_CONTROL'] as const) {
  registerBeat(t, (ev) => ({
    ms: 220,
    start(d) {
      if (ev.t === 'PIECE_BANISHED' || ev.t === 'PIECE_RETURNED' || ev.t === 'PIECE_CONTROL') {
        d.snap.add(ev.pid);
        syncPiece(d, ev.pid);
      }
    },
  }));
}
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
    },
  };
});
registerBeat('PRIMED', (ev) => {
  if (ev.t !== 'PRIMED') return null;
  return {
    ms: 500,
    start: () =>
      showBanner(`${cardDef(ev.card)?.name ?? ''} primed`, `${ev.n} turns to activate`, 'epic', 500),
  };
});
registerBeat('PRIMED_ACTIVATED', (ev) => {
  if (ev.t !== 'PRIMED_ACTIVATED') return null;
  return {
    ms: 700,
    start: () => showBanner(`${cardDef(ev.card)?.name ?? ''} activated!`, nameOf(ev.side), 'epic', 700),
  };
});
registerBeat('LAST_CHANCE', (ev) => {
  if (ev.t !== 'LAST_CHANCE') return null;
  return {
    ms: 1100,
    start: () =>
      showBanner('Last Chance!', `${nameOf(ev.side)} must play a card that saves them`, 'legendary', 1100),
  };
});
registerBeat('EXTRA_TURN', (ev) => {
  if (ev.t !== 'EXTRA_TURN') return null;
  return { ms: 700, start: () => showBanner('Extra turn', nameOf(ev.side), 'epic', 700) };
});
registerBeat('FX', (ev) => {
  if (ev.t !== 'FX') return null;
  return { ms: 0, start: () => ev.sqs && flash(ev.board, ev.sqs, ev.key, 600) };
});

export function describeSq(sq: number): string {
  return sqName(sq);
}
export type { GameEvent };
