/**
 * The wheel (§2 #3-6, §11), drawn as an old diner ticket wheel: a metal ring hung from the
 * ceiling with a card clipped to each of its 20 clips (10 Common / 6 Rare / 3 Epic / 1 Legendary,
 * so the picture still equals the odds, §2 #5). It spins, slows down card by card (a tick and a
 * haptic as each one passes the front), clacks to a stop with the cards swinging on their clips,
 * and the card at the front is the one you draw: it unclips and comes up to you.
 *
 * Only the spinner sees this. The opponent's spin plays no animation; a card back tinted with the
 * public rarity (§2 #13) just pops into their hand (`useOppDraw`).
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { create } from 'zustand';
import { RARITY_META, SPECIAL_WEIGHTS, WEDGES, allCards, type PlayerView, type Rarity } from '@cg/shared';
import { useSession } from '../app/game';
import { haptic, reducedMotion, speedFactor } from '../app/settings';
import { skipAnimations } from '../fx/director';
import { sfx } from '../fx/sfx';
import { Card, CardBack, rarityColor } from './Card';
import { infoOf } from './info';
import { cardArtUrl } from './pixel/art';
import { PixelIcon } from './pixel/PixelIcon';
import styles from './Wheel.module.css';

export interface SpinFx {
  id: number;
  /** Wedge the server landed on (normal wheel); special wheels report 0. */
  wedge: number;
  rarity: Rarity;
  card?: string;
  wheel: string;
  /** A short spin: a Foresight / Clover reroll, a Redraw, or a card's special wheel. */
  quick: boolean;
}

/** Overlay timing at Normal speed (ms): the spin, then the drawn card comes forward. */
const TIMING = {
  full: { spin: 2500, total: 4000 },
  quick: { spin: 1050, total: 2100 },
} as const;

/** How long the director waits for a spin of mine (ms at Normal speed). */
export function spinBeatMs(quick: boolean): number {
  return TIMING[quick ? 'quick' : 'full'].total;
}

export const useWheelFx = create<{ spin: SpinFx | null }>(() => ({ spin: null }));
let spinSeq = 1;

/** Called by the director for my own WHEEL_SPUN (the beat waits for the overlay). */
export function playSpin(s: Omit<SpinFx, 'id'>): void {
  const f = speedFactor();
  // Animations off: no overlay (a full hand still gets the Swap/Decline dialog).
  if (f === 0) return;
  const id = spinSeq++;
  useWheelFx.setState({ spin: { ...s, id } });
  window.setTimeout(
    () => {
      if (useWheelFx.getState().spin?.id === id) useWheelFx.setState({ spin: null });
    },
    Math.max(250, spinBeatMs(s.quick) * f),
  );
}

export function clearSpin(): void {
  useWheelFx.setState({ spin: null });
}

/**
 * The opponent's latest wheel result: only the rarity is public (§2 #13). `count` is their hand
 * size once the card is in, so the right card back gets tinted when the display catches up.
 */
export const useOppDraw = create<{ seq: number; rarity: Rarity | null; count: number }>(() => ({
  seq: 0,
  rarity: null,
  count: 0,
}));

export function noteOpponentDraw(rarity: Rarity, count: number): void {
  const seq = useOppDraw.getState().seq + 1;
  useOppDraw.setState({ seq, rarity, count });
  window.setTimeout(() => {
    if (useOppDraw.getState().seq === seq) useOppDraw.setState({ rarity: null });
  }, 6000);
}

// ------------------------------------------------------------------------------- geometry

const N = WEDGES.length;
const SEG = 360 / N;
/** Ring radius (px, before the stage is scaled to fit the screen). */
const R = 236;
/** Camera tilt: we look down on the ring a little. */
const TILT = -13;
const STAGE_W = 430;
const STAGE_H = 250;
/** Height of the ring plane (the clips) inside the stage. */
const RING_Y = 112;
const TICKET_W = 64;
const TICKET_H = (TICKET_W * 7) / 5;
const CLIP_H = 8;

const mod = (a: number, m: number) => ((a % m) + m) % m;

/** Ticket rarities around the ring: the normal wheel is WEDGES; special wheels follow their odds. */
export function slotRarities(kind: string): Rarity[] {
  const w = kind === 'normal' ? undefined : SPECIAL_WEIGHTS[kind as keyof typeof SPECIAL_WEIGHTS];
  if (!w) return [...WEDGES];
  // Largest remainder: whole ticket counts that sum to N...
  const ents = (Object.entries(w) as [Rarity, number][]).filter(([, v]) => v > 0);
  const tot = ents.reduce((a, [, v]) => a + v, 0);
  const counts = ents.map(([r, v]) => ({ r, exact: (v / tot) * N, n: Math.floor((v / tot) * N) }));
  let left = N - counts.reduce((a, c) => a + c.n, 0);
  for (const c of [...counts].sort((a, b) => b.exact - b.n - (a.exact - a.n))) {
    if (left-- <= 0) break;
    c.n++;
  }
  // ...spread evenly around the ring (each slot goes to the rarity furthest behind its share).
  const out: Rarity[] = [];
  const placed = new Map<Rarity, number>();
  for (let i = 0; i < N; i++) {
    let best = counts[0]!;
    let bestD = -Infinity;
    for (const c of counts) {
      const d = (c.n * (i + 1)) / N - (placed.get(c.r) ?? 0);
      if (d > bestD) {
        bestD = d;
        best = c;
      }
    }
    out.push(best.r);
    placed.set(best.r, (placed.get(best.r) ?? 0) + 1);
  }
  return out;
}

let pool: Record<Rarity, string[]> | null = null;
function cardsOf(r: Rarity): string[] {
  if (!pool) {
    pool = { common: [], rare: [], epic: [], legendary: [], mythic: [] };
    for (const c of allCards()) pool[c.rarity].push(c.id);
  }
  return pool[r];
}

function shuffled<T>(a: readonly T[]): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Decoys per rarity picked once per session (enough for the 10/6/3/1 wheel without repeats). */
const WARM: Record<Rarity, number> = { common: 14, rare: 9, epic: 5, legendary: 3, mythic: 0 };
let decoys: Record<Rarity, string[]> | null = null;

/**
 * Pick this session's decoy cards and draw their pixel art while the browser is idle: a fresh
 * card's art costs a few ms, and 19 of them at once would stall the first frame of a spin.
 */
export function warmWheel(): void {
  if (decoys || typeof window === 'undefined') return;
  const picked: Record<Rarity, string[]> = { common: [], rare: [], epic: [], legendary: [], mythic: [] };
  for (const r of Object.keys(WARM) as Rarity[]) picked[r] = shuffled(cardsOf(r)).slice(0, WARM[r]);
  decoys = picked;
  const queue = Object.values(picked).flat();
  const later = (fn: () => void) =>
    'requestIdleCallback' in window
      ? window.requestIdleCallback(fn, { timeout: 3000 })
      : globalThis.setTimeout(fn, 40);
  const step = () => {
    const id = queue.shift();
    if (!id) return;
    const img = new Image();
    img.src = cardArtUrl(infoOf(id));
    img.decode?.().catch(() => undefined);
    later(step);
  };
  later(step);
}

interface Plan {
  ids: string[];
  rarities: Rarity[];
  /** The slot that stops at the front: the drawn card. */
  front: number;
  /** Ring angles (deg): where it starts (where the last spin stopped) and where it stops. */
  from: number;
  to: number;
}

/** The ring keeps its angle between spins, like the real thing. */
let restAngle = 0;
const plans = new Map<number, Plan>();

/** One plan per spin id (render may run twice in dev; the plan must not change). */
function planFor(spin: SpinFx): Plan {
  const have = plans.get(spin.id);
  if (have) return have;
  const rarities = slotRarities(spin.wheel);
  let front = spin.wheel === 'normal' ? mod(spin.wedge, N) : -1;
  if (front < 0 || rarities[front] !== spin.rarity) {
    // Special wheels report no wedge: any ticket of the landed rarity will do (cosmetic).
    const opts = rarities.flatMap((r, i) => (r === spin.rarity ? [i] : []));
    front = opts.length ? opts[Math.floor(Math.random() * opts.length)]! : 0;
    rarities[front] = spin.rarity;
  }
  // Decoys: cards of each ticket's rarity (purely visual; the real card is at `front`), from the
  // session's pre-drawn set first, shuffled so the wheel looks different every spin.
  warmWheel();
  const used = new Set<string>(spin.card ? [spin.card] : []);
  const offer: Partial<Record<Rarity, string[]>> = {};
  const ids = rarities.map((r, i) => {
    if (i === front && spin.card) return spin.card;
    const list = (offer[r] ??= [...shuffled(decoys?.[r] ?? []), ...shuffled(cardsOf(r))]);
    while (list.length) {
      const id = list.shift()!;
      if (!used.has(id)) {
        used.add(id);
        return id;
      }
    }
    return cardsOf(r)[0]!;
  });
  const from = -mod(-restAngle, 360);
  const base = from - (spin.quick ? 1 : 3) * 360;
  // Slot i faces the front when the ring is turned to -i * SEG (mod 360).
  const to = base - mod(base + front * SEG, 360);
  restAngle = to;
  const plan = { ids, rarities, front, from, to };
  plans.set(spin.id, plan);
  for (const k of plans.keys()) if (k < spin.id - 4) plans.delete(k);
  return plan;
}

/**
 * Scale the stage to the screen: the ring may run off the sides a little on a phone (its far
 * sides fade out anyway); it grows on tablets and desktops.
 */
function fitScale(): number {
  if (typeof window === 'undefined') return 1;
  return Math.max(0.6, Math.min(1.5, (window.innerWidth - 8) / 400, (window.innerHeight * 0.5) / STAGE_H));
}

// ------------------------------------------------------------------------------- overlay

export function WheelOverlay() {
  const spin = useWheelFx((s) => s.spin);
  const cards = useSession((s) => !!s.view?.config.cards);
  useEffect(() => {
    if (cards) warmWheel();
  }, [cards]);
  if (!spin) return null;
  return <TicketWheel key={spin.id} spin={spin} />;
}

type Phase = 'spin' | 'land' | 'reveal';

function TicketWheel({ spin }: { spin: SpinFx }) {
  const plan = planFor(spin);
  const [phase, setPhase] = useState<Phase>('spin');
  const ringRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<HTMLDivElement>(null);
  const scale = useMemo(fitScale, []);

  useEffect(() => {
    const f = speedFactor() || 0.15;
    const t = TIMING[spin.quick ? 'quick' : 'full'];
    const still = reducedMotion();
    const spinMs = still ? 0 : t.spin * f;
    const settleMs = still ? 0 : 300 * f;
    // Ratchet: run a few degrees past the ticket, then clack back onto it.
    const over = still ? 0 : -4;
    const { from, to } = plan;
    const ring = ringRef.current;
    let leanShown = NaN;
    const put = (a: number, lean: number) => {
      if (!ring) return;
      ring.style.transform = `translateZ(${-R}px) rotateY(${a}deg)`;
      // Whole degrees only: --lean restyles every ticket, so it changes a few dozen times per
      // spin instead of every frame.
      const l = Math.round(lean);
      if (l !== leanShown) {
        leanShown = l;
        ring.style.setProperty('--lean', `${l}deg`);
      }
    };
    let raf = 0;
    let lastIdx = Math.round(-from / SEG);
    let lastBuzz = -1e9;
    const t0 = performance.now();
    const tick = (now: number) => {
      pointerRef.current?.animate?.([{ transform: 'rotate(-24deg)' }, { transform: 'rotate(0deg)' }], {
        duration: 130,
        easing: 'ease-out',
      });
      if (now - lastBuzz > 45) {
        lastBuzz = now;
        haptic(4);
        sfx('tick');
      }
    };
    const frame = (now: number) => {
      const el = now - t0;
      let a = to;
      let lean = 0;
      if (el < spinMs) {
        const k = el / spinMs;
        const span = to + over - from;
        a = from + span * (1 - Math.pow(1 - k, 4));
        // The cards trail behind while the ring is fast (deg per ms -> a few degrees of lean).
        const vel = (span * 4 * Math.pow(1 - k, 3)) / spinMs;
        lean = Math.max(-18, Math.min(18, -vel * 11));
      } else if (el < spinMs + settleMs) {
        const k = (el - spinMs) / settleMs;
        a = to + over * (1 - k) * (1 - k);
      }
      put(a, lean);
      const idx = Math.round(-a / SEG);
      if (idx !== lastIdx) {
        lastIdx = idx;
        tick(now);
      }
      if (el < spinMs + settleMs) raf = requestAnimationFrame(frame);
    };
    if (spinMs) {
      put(from, 0);
      raf = requestAnimationFrame(frame);
    } else put(to, 0);
    const t1 = window.setTimeout(() => {
      setPhase('land');
      // A Mythic (about one pull in 15 games) gets its own chime and a longer buzz.
      sfx(spin.rarity === 'mythic' ? 'mythic' : 'land');
      haptic(spin.rarity === 'mythic' ? [20, 40, 20, 40, 60] : [12, 40, 18]);
    }, spinMs);
    const t2 = window.setTimeout(() => setPhase('reveal'), spinMs + settleMs + 420 * f);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [spin, plan]);

  const rar = RARITY_META[spin.rarity];
  const landed = phase !== 'spin';
  const mythic = spin.rarity === 'mythic';
  const skip = () => {
    skipAnimations();
    clearSpin();
  };
  return (
    <div
      className={`${styles.overlay} ${landed ? styles.landed : ''} ${landed && mythic ? styles.mythic : ''} ${reducedMotion() ? styles.still : ''}`}
      data-phase={phase}
      style={{ ['--rar' as string]: rarityColor(spin.rarity) } as CSSProperties}
      role="status"
      aria-live="polite"
      aria-label={
        landed && spin.card ? `You drew ${infoOf(spin.card).name}, ${rar.name}` : 'The wheel is spinning'
      }
      onPointerDown={skip}
    >
      <div className={styles.title}>
        {landed
          ? mythic
            ? `${rar.shape} MYTHIC ${rar.shape}`
            : 'Order up!'
          : spin.wheel === 'normal'
            ? 'The wheel spins…'
            : 'Bonus spin…'}
      </div>
      <div className={styles.stage} style={{ width: STAGE_W * scale, height: STAGE_H * scale }}>
        <div
          className={styles.scaler}
          style={
            {
              width: STAGE_W,
              height: STAGE_H,
              transform: `scale(${scale})`,
              ['--ring-y' as string]: `${RING_Y}px`,
              ['--tw' as string]: `${TICKET_W}px`,
              ['--th' as string]: `${TICKET_H}px`,
              ['--clip' as string]: `${CLIP_H}px`,
              ['--r' as string]: `${R}px`,
            } as CSSProperties
          }
        >
          <span className={styles.spot} aria-hidden="true" />
          <div className={styles.view} aria-hidden="true">
            <div className={styles.rig} style={{ transform: `rotateX(${TILT}deg)` }}>
              <span className={styles.post} />
              <div ref={ringRef} className={`${styles.ring} ${landed ? styles.settle : ''}`}>
                <span className={styles.rim} />
                {plan.ids.map((id, i) => (
                  <div
                    key={i}
                    className={[
                      styles.slot,
                      landed && i === plan.front ? styles.front : '',
                      phase === 'reveal' && i === plan.front ? styles.taken : '',
                    ].join(' ')}
                    style={{ transform: `rotateY(${i * SEG}deg) translateZ(${R}px)` }}
                  >
                    <span className={styles.clip} />
                    <div className={styles.ticket}>
                      <div className={styles.face}>
                        <Card info={infoOf(id)} size="mini" />
                      </div>
                      <div className={`${styles.face} ${styles.backFace}`}>
                        <CardBack size="mini" rarity={plan.rarities[i]} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div ref={pointerRef} className={styles.pointer} aria-hidden="true" />
          {landed && <span className={styles.burst} aria-hidden="true" />}
          {landed && mythic && <span className={styles.prismBurst} aria-hidden="true" />}
          {phase === 'reveal' && spin.card && (
            <div className={styles.pop}>
              <Card info={infoOf(spin.card)} size="hand" />
            </div>
          )}
        </div>
      </div>
      <div className={styles.caption}>
        {phase === 'reveal' && spin.card && <b className={styles.cardName}>{infoOf(spin.card).name}</b>}
        <span className={styles.rarity}>{landed ? `${rar.shape} ${rar.name}` : ''}</span>
      </div>
    </div>
  );
}

/** Swap / Decline (full hand) or Keep / Reroll (Foresight) for my first pending wheel result. */
export function WheelChoice({ view }: { view: PlayerView }) {
  const send = useSession((s) => s.send);
  const spinning = useWheelFx((s) => s.spin);
  const me = view.players[view.me];
  const pw = me.pendingWheel[0];
  const [swap, setSwap] = useState<number | null>(null);
  if (!pw?.card || spinning) return null;
  const hand = me.hand ?? [];
  const room = hand.length < me.slots + me.st.filter((x) => x.k === 'slotBonus').length;
  return (
    <div className={styles.choiceBackdrop} role="dialog" aria-modal="true" aria-label="New card">
      <div className={styles.choice}>
        <h2>{room ? 'New card' : 'Your hand is full'}</h2>
        <Card info={infoOf(pw.card.id)} size="hand" />
        {!room && <p>Tap a held card to swap it out, or decline the new one.</p>}
        {!room && (
          <div className={styles.handRow}>
            {hand.map((c) => (
              <Card
                key={c.iid}
                info={infoOf(c.id)}
                size="mini"
                selected={swap === c.iid}
                dimmed={!!c.keep}
                onClick={() => !c.keep && setSwap(swap === c.iid ? null : c.iid)}
              />
            ))}
          </div>
        )}
        <div className={styles.actions}>
          {pw.canReroll && (
            <button className="btn" onClick={() => send({ t: 'WHEEL_CHOICE', choice: 'reroll' })}>
              <PixelIcon icon="crystal" size="1.25em" /> Reroll
            </button>
          )}
          <button className="btn" onClick={() => send({ t: 'WHEEL_CHOICE', choice: 'decline' })}>
            Decline
          </button>
          {room ? (
            <button className="btn btn-primary" onClick={() => send({ t: 'WHEEL_CHOICE', choice: 'take' })}>
              Keep
            </button>
          ) : (
            <button
              className="btn btn-primary"
              disabled={swap === null}
              onClick={() => swap !== null && send({ t: 'WHEEL_CHOICE', choice: 'swap', swap })}
            >
              Swap
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
