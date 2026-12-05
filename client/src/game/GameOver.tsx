import { motion } from 'framer-motion';
import type { PlayerView } from '@cg/shared';
import { resultText } from '../app/log';
import styles from './GameOver.module.css';

export function GameOverOverlay(props: {
  view: PlayerView;
  names: [string, string];
  onRematch?: () => void;
  onLeave: () => void;
  onHide: () => void;
  /** Pass & play: nobody is "you", so name the winner instead of Victory/Defeat. */
  neutral?: boolean;
  note?: React.ReactNode;
}) {
  const r = props.view.result!;
  const won = props.neutral ? true : r.winner === props.view.me;
  const headline =
    r.winner === null ? 'Draw' : props.neutral ? `${props.names[r.winner]} wins` : won ? 'Victory' : 'Defeat';
  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="Game over">
      <motion.div
        className={`${styles.card} ${r.winner === null ? styles.draw : won ? styles.win : styles.loss}`}
        initial={{ scale: 0.85, opacity: 0, y: 20 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 24 }}
      >
        <div className={styles.headline}>{headline}</div>
        <div className={styles.reason}>{resultText(r, props.names)}</div>
        {props.note && <div className={styles.note}>{props.note}</div>}
        <div className={styles.actions}>
          {props.onRematch && (
            <button className="btn btn-primary" onClick={props.onRematch}>
              Rematch
            </button>
          )}
          <button className="btn" onClick={props.onHide}>
            View board
          </button>
          <button className="btn" onClick={props.onLeave}>
            Home
          </button>
        </div>
      </motion.div>
    </div>
  );
}
