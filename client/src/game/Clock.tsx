import { useEffect, useState } from 'react';
import styles from './Clock.module.css';

/** Counts down locally from the server's msLeft (re-anchored on every update). */
export function Clock({ msLeft, receivedAt, kind }: { msLeft: number; receivedAt: number; kind: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, []);
  const left = Math.max(0, msLeft - (now - receivedAt));
  const s = Math.ceil(left / 1000);
  const label = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return (
    <span
      className={`${styles.clock} ${s <= 10 ? styles.low : ''}`}
      role="timer"
      aria-label={`${kind === 'move' ? 'Move' : kind} timer ${s} seconds`}
    >
      {kind !== 'move' && (
        <small>{kind === 'wheel' ? 'swap' : kind === 'lastChance' ? 'last chance' : kind}</small>
      )}
      {label}
    </span>
  );
}
