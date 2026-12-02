import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { RARITY_META, WEDGES, type PlayerView, type Rarity } from '@cg/shared';
import { useSession } from '../app/game';
import { haptic, reducedMotion, speedFactor } from '../app/settings';
import { sfx } from '../fx/sfx';
import { Card } from './Card';
import { infoOf } from './info';
import styles from './Wheel.module.css';

export interface SpinFx {
  id: number;
  mine: boolean;
  wedge: number;
  rarity: Rarity;
  card?: string;
  wheel: string;
  who: string;
}

export const useWheelFx = create<{ spin: SpinFx | null }>(() => ({ spin: null }));
let spinSeq = 1;

/** Called by the director for WHEEL_SPUN (the beat itself waits for the animation). */
export function playSpin(s: Omit<SpinFx, 'id'>): void {
  const f = speedFactor();
  // Animations off: no overlay (a full hand still gets the Swap/Decline dialog).
  if (f === 0) return;
  const id = spinSeq++;
  useWheelFx.setState({ spin: { ...s, id } });
  const total = s.wheel !== 'normal' ? 1300 : s.mine ? 3900 : 1900;
  window.setTimeout(
    () => {
      if (useWheelFx.getState().spin?.id === id) useWheelFx.setState({ spin: null });
    },
    Math.max(250, total * (f || 0.15)),
  );
}

export function clearSpin(): void {
  useWheelFx.setState({ spin: null });
}

const SEG = 360 / WEDGES.length;

function WheelSvg({ size }: { size: number }) {
  const r = size / 2;
  const paths = WEDGES.map((rar, i) => {
    const a0 = ((i * SEG - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * SEG - 90) * Math.PI) / 180;
    const x0 = r + r * Math.cos(a0);
    const y0 = r + r * Math.sin(a0);
    const x1 = r + r * Math.cos(a1);
    const y1 = r + r * Math.sin(a1);
    const mid = (((i + 0.5) * SEG - 90) * Math.PI) / 180;
    const tx = r + r * 0.74 * Math.cos(mid);
    const ty = r + r * 0.74 * Math.sin(mid);
    return (
      <g key={i}>
        <path
          d={`M${r},${r} L${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1} Z`}
          fill={RARITY_META[rar].color}
          opacity={i % 2 ? 0.88 : 1}
          stroke="#0c0a14"
          strokeWidth={1.5}
        />
        <text
          x={tx}
          y={ty}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={size * 0.06}
          fill="#0c0a14"
        >
          {RARITY_META[rar].shape}
        </text>
      </g>
    );
  });
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
      {paths}
      <circle cx={r} cy={r} r={r * 0.16} fill="#1b1530" stroke="#f5f3ff" strokeWidth={2} />
    </svg>
  );
}

/** The wedge under the pointer (12 o'clock) when the wheel is turned `angle` degrees clockwise. */
const wedgeAt = (angle: number) => Math.floor((((360 - (angle % 360)) % 360) / SEG) % WEDGES.length);

/**
 * Full-screen wheel animation layer (§11): a decelerating ~3.2 s spin driven frame by frame so
 * every wedge passing the pointer flicks the flapper and (for my own spin) ticks a haptic and a
 * click; a rarity burst on landing, then the card flips face up. Reduced motion: no spin, the
 * wheel fades in already on its result.
 */
export function WheelOverlay() {
  const spin = useWheelFx((s) => s.spin);
  const [phase, setPhase] = useState<'spin' | 'land' | 'reveal'>('spin');
  const wheelRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!spin) return;
    const f = speedFactor() || 0.15;
    const turns = spin.mine ? 6 : 3;
    const jitter = ((spin.id * 7) % 9) - 4;
    const target = turns * 360 + (360 - (spin.wedge * SEG + SEG / 2)) + jitter;
    const spinMs = reducedMotion() || spin.wheel !== 'normal' ? 0 : (spin.mine ? 3200 : 1400) * f;
    setPhase(spinMs ? 'spin' : 'land');
    let raf = 0;
    let lastWedge = -1;
    let lastBuzz = -1e9;
    const t0 = performance.now();
    const tick = (now: number) => {
      pointerRef.current?.animate?.([{ transform: 'rotate(-18deg)' }, { transform: 'rotate(0deg)' }], {
        duration: 110,
        easing: 'ease-out',
      });
      if (spin.mine && now - lastBuzz > 45) {
        lastBuzz = now;
        haptic(4);
        sfx('tick');
      }
    };
    const frame = (now: number) => {
      const k = Math.min(1, (now - t0) / spinMs);
      const angle = target * (1 - Math.pow(1 - k, 4));
      if (wheelRef.current) wheelRef.current.style.transform = `rotate(${angle}deg)`;
      const under = wedgeAt(angle);
      if (under !== lastWedge) {
        if (lastWedge !== -1) tick(now);
        lastWedge = under;
      }
      if (k < 1) raf = requestAnimationFrame(frame);
    };
    if (spinMs) raf = requestAnimationFrame(frame);
    else if (wheelRef.current) wheelRef.current.style.transform = `rotate(${target}deg)`;
    const t1 = window.setTimeout(() => {
      setPhase('land');
      if (spin.mine) {
        sfx('land');
        haptic([12, 40, 18]);
      }
    }, spinMs);
    const t2 = window.setTimeout(() => setPhase('reveal'), spinMs + 250 * f);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [spin]);
  if (!spin) return null;
  const size = spin.mine ? Math.min(300, window.innerWidth * 0.72) : 150;
  const rar = RARITY_META[spin.rarity];
  const special = spin.wheel !== 'normal';
  return (
    <div
      className={`${styles.overlay} ${spin.mine ? styles.mine : styles.theirs}`}
      aria-live="polite"
      role="status"
    >
      <div className={styles.title}>
        {spin.mine ? (special ? 'Card!' : 'The wheel spins…') : `${spin.who} spins the wheel…`}
      </div>
      {!special && (
        <div className={styles.wheelBox} style={{ width: size, height: size }}>
          <div ref={wheelRef} className={styles.wheel}>
            <WheelSvg size={size} />
          </div>
          <div ref={pointerRef} className={styles.pointer} aria-hidden="true" />
        </div>
      )}
      {(phase !== 'spin' || special) && (
        <div className={styles.result} style={{ ['--rar' as string]: rar.color }}>
          <span className={styles.burst} aria-hidden="true" />
          <span className={styles.rarity}>
            {rar.shape} {rar.name}
          </span>
          {spin.mine && spin.card && (phase === 'reveal' || special) && (
            <div className={styles.reveal}>
              <Card info={infoOf(spin.card)} size="hand" />
            </div>
          )}
        </div>
      )}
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
              🔮 Reroll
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
