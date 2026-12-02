import { useEffect, useRef } from 'react';
import type { LogEntry } from '../app/log';
import styles from './MoveLog.module.css';

export function MoveLog({ entries, names }: { entries: LogEntry[]; names: [string, string] }) {
  const ref = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);
  return (
    <section className={styles.wrap} aria-label="Game log">
      <h3 className={styles.head}>Log</h3>
      <ol ref={ref} className={`${styles.list} scroll-y`} aria-live="polite">
        {entries.length === 0 && <li className={styles.empty}>No moves yet.</li>}
        {entries.map((e) => (
          <li key={e.id} className={`${styles.item} ${styles[e.kind] ?? ''}`}>
            {e.side !== null && (
              <span
                className={`${styles.who} ${e.side === 0 ? styles.w : styles.b}`}
                title={names[e.side]}
                aria-label={names[e.side]}
              />
            )}
            <span>{e.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
