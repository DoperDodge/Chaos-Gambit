import type { ReactNode } from 'react';
import {
  CLASS_META,
  DASH_STREAK_MAX,
  EFFECT_KINDS,
  PLAYER_STATUS_KINDS,
  STATUS_KINDS,
  cardDef,
  sqName,
  type CardClass,
  type PieceView,
  type PlayerView,
  type Status,
} from '@cg/shared';

const MYTHIC = new Set<string>(['parry', 'bounce', 'warded', 'overdrive']);

/**
 * Is a Mythic passive (Parry / Bounce) up for the enemy's current or next turn? Phases flip at
 * the end of each enemy turn; a parry spent this turn is down until the next ready turn.
 */
export function passiveReady(view: PlayerView, p: PieceView, st: Status): boolean {
  const v = st.v as { on?: boolean; used?: boolean } | null | undefined;
  if (!v?.on) return false;
  return !(view.turn.side !== p.ctrl && v.used);
}

/** Player statuses whose value counts remaining charges ("next 2 spins"). */
const CHARGES = new Set(['wheelRareBoost', 'wheelCommonReroll', 'wheelMinRare', 'foresight']);
import type { SquareMark } from '../board/Board';
import { heatOf } from '../board/dash';
import { spriteForCard } from './pixel/iconMap';
import { PixelIcon } from './pixel/PixelIcon';
import styles from './overlays.module.css';

/** Terrain-like effect kinds rendered with a dedicated square style. */
const KIND_STYLE: Record<string, string> = {
  wildfire: 'burning',
  wall: 'wall',
  greatWall: 'wall',
  labyrinth: 'wall',
  pothole: 'hole',
  sinkhole: 'hole',
  rubble: 'rubble',
  caveIn: 'rubble',
  flood: 'water',
};

const KIND_TINT: Record<string, string> = {
  mud: 'rgba(120, 78, 38, 0.55)',
  graveyard: 'rgba(76, 29, 149, 0.45)',
};

function effectTint(k: string, src?: string): string {
  if (KIND_TINT[k]) return KIND_TINT[k]!;
  const cls = src ? cardDef(src)?.cls : undefined;
  const c = cls ? CLASS_META[cls].color : '#8b5cf6';
  return `color-mix(in srgb, ${c} 32%, transparent)`;
}

export interface BoardDecor {
  marks: SquareMark[];
  badges: Map<number, ReactNode>;
}

export function boardDecor(view: PlayerView, board = 0, highlight: Set<number> | null = null): BoardDecor {
  const marks: SquareMark[] = [];
  for (const e of view.effects) {
    if (e.board !== board || !e.sqs) continue;
    const kind = EFFECT_KINDS[e.k];
    const style = KIND_STYLE[e.k];
    for (const sq of e.sqs) {
      const m: SquareMark = { sq, title: kind?.name ?? e.k };
      if (style) m.kind = style;
      else m.tint = effectTint(e.k, e.src);
      if (kind?.token) m.label = <PixelIcon icon={kind.icon} size="1.6em" />;
      marks.push(m);
    }
    if (e.k === 'graveyard') {
      for (const [pid, n] of (e.d?.occ as [number, number][] | undefined) ?? []) {
        const p = view.pieces.find((x) => x.id === pid);
        if (p && p.board === board) marks.push({ sq: p.sq, label: `${n}/3` });
      }
    }
  }
  // My hidden traps.
  for (const fd of view.players[view.me].faceDown) {
    if (fd.sq !== undefined && (fd.board ?? 0) === board)
      marks.push({
        sq: fd.sq,
        kind: 'trapMine',
        label: <PixelIcon icon="mousetrap" size="1.6em" />,
        title: 'Your trap',
      });
  }
  if (highlight) for (const sq of highlight) marks.push({ sq, kind: 'chipHighlight' });

  const badges = new Map<number, ReactNode>();
  for (const p of view.pieces) {
    if (p.board !== board || !p.st.length) continue;
    // Mythic passives first: they are what the piece is about.
    const shown = p.st
      .filter((st) => STATUS_KINDS[st.k] && st.k !== 'rallied')
      .sort((a, b) => Number(MYTHIC.has(b.k)) - Number(MYTHIC.has(a.k)))
      .slice(0, 3);
    if (!shown.length) continue;
    const label = (st: Status) => {
      const name = STATUS_KINDS[st.k]!.name;
      if (st.k === 'overdrive') {
        const h = heatOf(st);
        if (h >= DASH_STREAK_MAX) return `${name}: red hot, one more dash in a row burns it out`;
        return h ? `${name}: heat ${h}/${DASH_STREAK_MAX}` : `${name}: cool`;
      }
      if (st.k === 'warded') return name;
      if (!MYTHIC.has(st.k)) return name;
      return passiveReady(view, p, st) ? `${name} ready` : `${name} recharging`;
    };
    badges.set(
      p.id,
      <span className={styles.badges} aria-label={shown.map(label).join(', ')}>
        {shown.map((st) => (
          <span
            key={st.id}
            title={label(st)}
            className={[
              styles.badge,
              STATUS_KINDS[st.k]!.negative ? styles.neg : styles.pos,
              MYTHIC.has(st.k) ? styles.mythic : '',
              st.k === 'overdrive'
                ? heatOf(st) >= DASH_STREAK_MAX
                  ? styles.hot
                  : heatOf(st)
                    ? ''
                    : styles.off
                : MYTHIC.has(st.k) && st.k !== 'warded' && !passiveReady(view, p, st)
                  ? styles.off
                  : '',
            ].join(' ')}
          >
            <PixelIcon icon={STATUS_KINDS[st.k]!.icon} size="1.45em" />
            {st.k === 'overdrive' ? (
              heatOf(st) ? (
                <b>{heatOf(st)}</b>
              ) : null
            ) : st.n > 0 && st.tick !== 'turn' && st.tick !== 'none' ? (
              <b>{st.n}</b>
            ) : null}
          </span>
        ))}
      </span>,
    );
  }
  return { marks, badges };
}

export interface Chip {
  key: string;
  icon: string;
  name: string;
  owner: 0 | 1 | null;
  left: string;
  sqs: number[];
  detail?: string;
}

const unit = (tick: string, n: number) =>
  tick === 'round'
    ? `${n} round${n === 1 ? '' : 's'}`
    : tick === 'turn'
      ? 'this turn'
      : n < 0
        ? ''
        : `${n} turn${n === 1 ? '' : 's'}`;

/** Everything persistent that is visible to this viewer, as chips (§10.6). */
export function effectChips(view: PlayerView): Chip[] {
  const chips: Chip[] = [];
  if (view.realm) {
    const card = cardDef(view.realm.card);
    chips.push({
      key: 'realm',
      icon: card ? spriteForCard(card.id, card.icon) : 'portal',
      name: card?.name ?? 'Realm',
      owner: view.realm.caster,
      left: `${view.realm.casterTurnsLeft} turns`,
      sqs: [],
    });
  }
  for (const e of view.effects) {
    const kind = EFFECT_KINDS[e.k];
    chips.push({
      key: `e${e.id}`,
      icon: kind?.icon ?? 'sparkle',
      name: kind?.name ?? e.k,
      owner: e.owner,
      left: unit(e.tick, e.n),
      sqs: e.board === 0 ? (e.sqs ?? []) : [],
      ...(e.sqs?.length
        ? {
            detail:
              e.sqs
                .slice(0, 4)
                .map((q) => sqName(q))
                .join(' ') + (e.sqs.length > 4 ? '…' : ''),
          }
        : {}),
    });
  }
  for (const p of view.pieces) {
    if (p.board !== 0) continue;
    for (const st of p.st) {
      const k = STATUS_KINDS[st.k];
      if (!k || st.k === 'rallied') continue;
      const heat = st.k === 'overdrive' ? heatOf(st) : 0;
      chips.push({
        key: `s${st.id}`,
        icon: k.icon,
        name: `${k.name} · ${sqName(p.sq)}`,
        owner: st.by,
        // No Limits' heat (M10) instead of a duration: it never runs out
        left:
          st.k !== 'overdrive'
            ? unit(st.tick, st.n)
            : heat >= DASH_STREAK_MAX
              ? 'red hot'
              : heat
                ? `heat ${heat}/${DASH_STREAK_MAX}`
                : 'cool',
        sqs: [p.sq],
      });
    }
  }
  for (const seat of view.players) {
    for (const st of seat.st) {
      const pk = PLAYER_STATUS_KINDS[st.k];
      const extra =
        st.k === 'jammed' && typeof st.v === 'string'
          ? ` (${CLASS_META[st.v as CardClass]?.name ?? st.v})`
          : CHARGES.has(st.k) && typeof st.v === 'number' && st.v > 1
            ? ` ×${st.v}`
            : '';
      chips.push({
        key: `p${st.id}`,
        icon: pk?.icon ?? 'gem',
        name: `${pk?.name ?? st.k}${extra}`,
        owner: seat.side,
        left: unit(st.tick, st.n),
        sqs: [],
      });
    }
    for (const pr of seat.primed) {
      const d = cardDef(pr.id);
      chips.push({
        key: `pr${pr.iid}`,
        icon: d ? spriteForCard(d.id, d.icon) : 'hourglass',
        name: `${d?.name ?? pr.id} (primed)`,
        owner: seat.side,
        left: `${pr.n} turns`,
        sqs: [],
      });
    }
  }
  return chips;
}
