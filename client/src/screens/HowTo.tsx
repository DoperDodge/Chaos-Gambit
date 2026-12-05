import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CARD_CLASSES, CLASS_META, RARITIES, RARITY_META, makeConfig, type PieceType } from '@cg/shared';
import { Card, CardBack, rarityColor } from '../cards/Card';
import { infoOf } from '../cards/info';
import { PixelIcon } from '../cards/pixel/PixelIcon';
import { CLASS_SPRITE } from '../cards/pixel/iconMap';
import { PieceSvg } from '../board/PieceSvg';
import { go } from '../app/router';
import { startLocalGame } from '../app/game';
import { reducedMotion, useSettings } from '../app/settings';
import { saveString } from '../app/storage';
import { BackButton } from './BackButton';
import { useOneGame } from './Continue';
import page from './Page.module.css';
import styles from './HowTo.module.css';

/** Set once the player has opened How to play; Home stops pointing new players at it. */
export const HOWTO_SEEN_KEY = 'cg.howto.seen';

type Mark = 'dot' | 'capture' | 'check' | 'trap' | 'shield';
interface MiniProps {
  w: number;
  h: number;
  pieces?: [string, PieceType, 0 | 1][];
  marks?: [string, Mark][];
  label: string;
}

/** A few squares of board in the player's board theme, for the illustrations. */
function MiniBoard({ w, h, pieces = [], marks = [], label }: MiniProps) {
  const theme = useSettings((s) => s.boardTheme);
  const set = useSettings((s) => s.pieceSet);
  const cells: ReactNode[] = [];
  for (let r = h - 1; r >= 0; r--)
    for (let f = 0; f < w; f++) {
      const sq = `${'abcdefgh'[f]}${r + 1}`;
      const piece = pieces.find((p) => p[0] === sq);
      const mark = marks.find((m) => m[0] === sq)?.[1];
      cells.push(
        <span key={sq} className={`${styles.sq} ${(f + r) % 2 ? styles.light : styles.dark}`}>
          {mark && <i className={`${styles.mark} ${styles[mark]}`} />}
          {piece && <PieceSvg type={piece[1]} tone={piece[2]} set={set} className={styles.piece} />}
          {mark === 'trap' && <PixelIcon icon="question" size="46%" className={styles.trapIcon} />}
          {mark === 'shield' && <PixelIcon icon="shield" size="38%" className={styles.shieldIcon} />}
        </span>,
      );
    }
  return (
    <div
      className={styles.mini}
      data-board-theme={theme}
      style={{ gridTemplateColumns: `repeat(${w}, 1fr)`, aspectRatio: `${w} / ${h}` }}
      role="img"
      aria-label={label}
    >
      {cells}
    </div>
  );
}

const Then = () => (
  <span className={styles.then} aria-hidden="true">
    →
  </span>
);

interface Step {
  title: string;
  body: ReactNode;
  art: ReactNode;
}

function steps(): Step[] {
  return [
    {
      title: 'It’s chess',
      body: (
        <>
          Real chess rules: <b>checkmate the king to win</b>. Every turn ends with exactly one chess move.
        </>
      ),
      art: (
        <MiniBoard
          w={4}
          h={3}
          pieces={[
            ['b1', 'N', 0],
            ['c3', 'P', 1],
          ]}
          marks={[
            ['a3', 'dot'],
            ['c3', 'capture'],
            ['d2', 'dot'],
          ]}
          label="A white knight on b1 can move to a3, d2 or capture on c3"
        />
      ),
    },
    {
      title: 'The wheel deals cards',
      body: (
        <>
          Every second turn of yours the wheel gives you a card. Rarer is stronger. Your opponent only sees
          which <b>rarity</b> you got, never the card.
        </>
      ),
      art: (
        <div className={styles.rarities}>
          {RARITIES.map((r) => (
            <figure key={r} className={styles.rarity}>
              <CardBack rarity={r} size="mini" />
              <figcaption>
                <span style={{ color: rarityColor(r) }}>{RARITY_META[r].shape}</span> {RARITY_META[r].name}
              </figcaption>
            </figure>
          ))}
        </div>
      ),
    },
    {
      title: 'Hold up to three',
      body: (
        <>
          Your hand has <b>three slots</b>. Hand full? <b>Swap</b> a card out or <b>decline</b> the new one.
          Every 20 turns you bank a <b>Redraw</b> for three fresh cards.
        </>
      ),
      art: (
        <div className={styles.hand}>
          {['EFF-C01', 'ATK-R04', 'CHS-E01'].map((id) => (
            <Card key={id} info={infoOf(id)} size="hand" />
          ))}
        </div>
      ),
    },
    {
      title: 'Card first, then your move',
      body: (
        <>
          On your turn, play <b>one card</b> if you like, <b>then</b> make your move. Tap a card to read it;
          Play lights up what it can target. A greyed-out card says why it can’t be played.
        </>
      ),
      art: (
        <div className={styles.flow}>
          <Card info={infoOf('EFF-C01')} size="mini" />
          <Then />
          <MiniBoard
            w={3}
            h={3}
            pieces={[
              ['b1', 'N', 0],
              ['c3', 'B', 1],
            ]}
            marks={[
              ['b1', 'shield'],
              ['a3', 'dot'],
              ['c3', 'capture'],
            ]}
            label="Buckler shields the knight, then the knight moves"
          />
        </div>
      ),
    },
    {
      title: 'Keep secrets',
      body: (
        <>
          <b>Traps</b> and <b>Counters</b> are set face-down. A Trap springs when an enemy piece trips it; a
          Counter cancels a matching enemy card all by itself. Hands are hidden too, so bluff.
        </>
      ),
      art: (
        <div className={styles.flow}>
          <span className={styles.tokens}>
            <CardBack size="mini" label="Face-down card" />
            <CardBack size="mini" label="Face-down card" />
          </span>
          <MiniBoard
            w={3}
            h={3}
            pieces={[['b3', 'R', 1]]}
            marks={[['b2', 'trap']]}
            label="A hidden trap square in front of an enemy rook"
          />
        </div>
      ),
    },
    {
      title: 'Kings and the Last Chance',
      body: (
        <>
          Cards never touch a king unless the card names the King. Checkmated, but holding a card that would
          save you? You get a <b>Last Chance</b> to play it.
        </>
      ),
      art: (
        <div className={styles.flow}>
          <MiniBoard
            w={3}
            h={3}
            pieces={[
              ['a1', 'K', 0],
              ['b2', 'Q', 1],
              ['c3', 'K', 1],
            ]}
            marks={[['a1', 'check']]}
            label="The white king is checkmated"
          />
          <Then />
          <Card info={infoOf('ATK-C01')} size="mini" />
        </div>
      ),
    },
    {
      title: 'Eight kinds of cards',
      body: <>250 cards in eight classes. Browse them all, with their animations, in the Codex.</>,
      art: (
        <ul className={styles.classes}>
          {CARD_CLASSES.map((c) => (
            <li key={c} style={{ ['--cls' as string]: CLASS_META[c].color }}>
              <span className={styles.badge}>
                <PixelIcon icon={CLASS_SPRITE[c]} size="100%" />
              </span>
              <span>
                <b>{CLASS_META[c].name}</b>
                <small>{CLASS_META[c].fantasy}</small>
              </span>
            </li>
          ))}
        </ul>
      ),
    },
  ];
}

/** 60-second how-to-play (§13 M8): seven short illustrated steps; swipe, arrow keys or buttons. */
export function HowToScreen() {
  const all = useRef(steps()).current;
  const [[i, dir], setStep] = useState<[number, number]>([0, 0]);
  const go2 = (n: number) => setStep(([cur]) => [Math.max(0, Math.min(all.length - 1, n)), n > cur ? 1 : -1]);
  const last = i === all.length - 1;
  const step = all[i]!;
  const still = reducedMotion();
  const swipe = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => saveString(HOWTO_SEEN_KEY, '1'), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setStep(([c]) => [Math.min(all.length - 1, c + 1), 1]);
      if (e.key === 'ArrowLeft') setStep(([c]) => [Math.max(0, c - 1), -1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [all.length]);

  const { guard, dialog } = useOneGame();
  const playLocal = guard(() => {
    startLocalGame(makeConfig('normal'), ['White', 'Black']);
    go({ name: 'local' });
  });

  return (
    <div className={`${page.root} ${styles.root}`}>
      <div className={page.head}>
        <BackButton />
        <h1>How to play</h1>
        <span className={styles.time}>60 s</span>
      </div>
      <section
        className={`panel ${styles.stage}`}
        aria-roledescription="carousel"
        aria-label="How to play"
        onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.5) go2(i + (dx < 0 ? 1 : -1));
        }}
        onPointerCancel={() => (swipe.current = null)}
      >
        <AnimatePresence mode="wait" initial={false} custom={dir}>
          <motion.div
            key={i}
            className={styles.step}
            custom={dir}
            initial={still ? { opacity: 0 } : { opacity: 0, x: 36 * dir }}
            animate={{ opacity: 1, x: 0 }}
            exit={still ? { opacity: 0 } : { opacity: 0, x: -36 * dir }}
            transition={{ duration: still ? 0.15 : 0.22, ease: 'easeOut' }}
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${all.length}: ${step.title}`}
          >
            <div className={styles.art}>{step.art}</div>
            <h2 className={styles.title}>
              <span className={styles.num}>{i + 1}</span>
              {step.title}
            </h2>
            <p className={styles.body}>{step.body}</p>
          </motion.div>
        </AnimatePresence>
      </section>
      <div className={styles.dots} role="tablist" aria-label="Steps">
        {all.map((s, n) => (
          <button
            key={s.title}
            role="tab"
            aria-selected={n === i}
            aria-label={`Step ${n + 1}: ${s.title}`}
            className={styles.dot}
            onClick={() => go2(n)}
          />
        ))}
      </div>
      <div className={styles.nav}>
        <button className="btn" onClick={() => go2(i - 1)} disabled={i === 0}>
          Back
        </button>
        {!last ? (
          <button className="btn btn-primary" onClick={() => go2(i + 1)}>
            Next
          </button>
        ) : (
          <button className="btn btn-primary" onClick={playLocal}>
            Play pass &amp; play
          </button>
        )}
      </div>
      {last && (
        <div className={styles.more}>
          <button className="btn" onClick={() => go({ name: 'home' })}>
            Play online
          </button>
          <button className="btn" onClick={() => go({ name: 'codex' })}>
            Open the Codex
          </button>
        </div>
      )}
      {dialog}
    </div>
  );
}
