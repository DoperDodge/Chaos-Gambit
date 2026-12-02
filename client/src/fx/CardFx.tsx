/**
 * Flying cards (§11 cardSlide / cardFlip / face-down placement / Counter stamp): a fixed layer
 * above the board. Played cards fly to the table, set cards shrink into a face-down token, a
 * sprung trap flips face up, a Counter stamps "Cancelled" on its victim. Reduced motion: fades.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { create } from 'zustand';
import type { Rarity } from '@cg/shared';
import { reducedMotion, speedFactor } from '../app/settings';
import { Card, CardBack } from '../cards/Card';
import { boardCenterOffset } from './vfx';
import { infoOf } from '../cards/info';
import styles from './CardFx.module.css';

export type CardFxMode = 'play' | 'set' | 'stamp' | 'flip' | 'swipe';

interface Item {
  id: number;
  mode: CardFxMode;
  /** Card id when the viewer may see it; otherwise a card back is shown. */
  card?: string;
  rarity: Rarity;
  /** Played by the viewer (comes from the bottom) or the opponent (from the top). */
  mine: boolean;
  ms: number;
  /** Where the card ends up (px offset from the viewport centre): its target or trap square. */
  to?: { x: number; y: number };
  /** Where it lands before that (px offset from the viewport centre): the board's centre. */
  at?: { x: number; y: number };
}

export const useCardFx = create<{ items: Item[] }>(() => ({ items: [] }));
let seq = 1;
/** Flying cards shown since load (diagnostics / the e2e card sweep). */
export const cardFxShown = (): number => seq - 1;

export function cardFx(it: Omit<Item, 'id' | 'at'>): void {
  const f = speedFactor();
  if (f === 0) return;
  const at = boardCenterOffset();
  const item: Item = { ...it, ...(at ? { at } : {}), id: seq++, ms: it.ms * f };
  useCardFx.setState((s) => ({ items: [...s.items.slice(-2), item] }));
  window.setTimeout(() => {
    useCardFx.setState((s) => ({ items: s.items.filter((x) => x.id !== item.id) }));
  }, item.ms);
}

export function clearCardFx(): void {
  useCardFx.setState({ items: [] });
}

function motionFor(it: Item, still: boolean) {
  const sec = it.ms / 1000;
  if (still)
    return {
      initial: { opacity: 0 },
      animate: { opacity: [0, 1, 1, 0] },
      transition: { duration: sec, times: [0, 0.2, 0.75, 1] },
    };
  const vh = window.innerHeight;
  const at = it.at ?? { x: 0, y: 0 };
  const from = (it.mine ? 0.38 : -0.38) * vh;
  const tilt = it.mine ? -8 : 8;
  switch (it.mode) {
    case 'play': {
      // Common: slides to the table. Rare: flips over on the way. Epic/Legendary: slams down.
      // Then the card shrinks into its target while the board effect takes over.
      const slam = it.rarity === 'epic' || it.rarity === 'legendary' ? 1.16 : 1;
      const end = it.to ?? { x: at.x, y: at.y - 0.02 * vh };
      return {
        initial: { opacity: 0, x: at.x, y: from, scale: 0.55, rotate: tilt },
        animate: {
          opacity: [0, 1, 1, 0],
          x: [at.x, at.x, at.x, end.x],
          y: [from, at.y, at.y, end.y],
          scale: [0.55, slam, 1, it.to ? 0.12 : 0.7],
          rotate: [tilt, 0, 0, 0],
          rotateY: it.rarity === 'rare' ? [180, 0, 0, 0] : [0, 0, 0, 0],
        },
        transition: { duration: sec, times: [0, 0.3, 0.62, 1], ease: 'easeOut' },
      };
    }
    case 'set': {
      const end = it.to ?? { x: at.x, y: (it.mine ? 0.3 : -0.3) * vh };
      return {
        initial: { opacity: 0, x: at.x, y: from, scale: 0.6 },
        animate: {
          opacity: [0, 1, 1, 0],
          x: [at.x, at.x, at.x, end.x],
          y: [from, at.y, at.y, end.y],
          scale: [0.6, 1, 0.9, 0.14],
          rotateY: [0, 0, 180, 180],
        },
        transition: { duration: sec, times: [0, 0.3, 0.6, 1], ease: 'easeInOut' },
      };
    }
    case 'flip':
      return {
        initial: { opacity: 0, x: at.x, y: at.y, rotateY: 180, scale: 0.7 },
        animate: { opacity: [0, 1, 1, 0], rotateY: [180, 180, 0, 0], scale: [0.7, 1, 1.08, 0.9] },
        transition: { duration: sec, times: [0, 0.25, 0.55, 1] },
      };
    case 'stamp':
      return {
        initial: { opacity: 0, x: at.x, y: at.y, scale: 0.8 },
        animate: { opacity: [0, 1, 1, 0], scale: [0.8, 1, 1, 0.92], rotate: [0, 0, -2, 2] },
        transition: { duration: sec, times: [0, 0.2, 0.8, 1] },
      };
    case 'swipe': {
      const w = window.innerWidth * 0.6;
      return {
        initial: { opacity: 0, x: it.mine ? -w : w, y: at.y, rotate: -12 },
        animate: {
          opacity: [0, 1, 1, 0],
          x: [it.mine ? -w : w, 0, 0, it.mine ? w : -w],
          rotate: [-12, 0, 0, 12],
        },
        transition: { duration: sec, times: [0, 0.35, 0.65, 1] },
      };
    }
  }
}

export function CardFxLayer() {
  const items = useCardFx((s) => s.items);
  const still = reducedMotion();
  return (
    <div className={styles.layer} aria-hidden="true">
      <AnimatePresence>
        {items.map((it) => {
          const m = motionFor(it, still);
          return (
            <motion.div key={it.id} className={styles.card} {...m} style={{ transformPerspective: 900 }}>
              {it.card ? <Card info={infoOf(it.card)} size="hand" /> : <CardBack size="hand" />}
              {it.mode === 'stamp' && (
                <motion.span
                  className={styles.stamp}
                  initial={still ? { opacity: 0 } : { opacity: 0, scale: 2.4, rotate: -24 }}
                  animate={still ? { opacity: 1 } : { opacity: 1, scale: 1, rotate: -14 }}
                  transition={{ delay: (it.ms / 1000) * 0.25, duration: (it.ms / 1000) * 0.2 }}
                >
                  Cancelled
                </motion.span>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
