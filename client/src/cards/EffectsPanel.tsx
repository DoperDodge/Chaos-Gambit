import { useState } from 'react';
import type { PlayerView } from '@cg/shared';
import { effectChips } from './overlays';
import { PixelIcon } from './pixel/PixelIcon';
import styles from './EffectsPanel.module.css';

/** Effects panel (§10.6): chips with owner colour and remaining duration; tap to highlight. */
export function EffectsPanel({
  view,
  names,
  compact,
  onHighlight,
}: {
  view: PlayerView;
  names: [string, string];
  compact?: boolean;
  onHighlight: (sqs: number[] | null) => void;
}) {
  const chips = effectChips(view);
  const [active, setActive] = useState<string | null>(null);
  if (!chips.length) return compact ? null : <div className={styles.empty}>No active effects.</div>;
  return (
    <ul className={`${styles.wrap} ${compact ? styles.compact : ''}`} aria-label="Active effects">
      {chips.map((c) => (
        <li key={c.key} className={styles.li}>
          <button
            className={`${styles.chip} ${active === c.key ? styles.on : ''}`}
            onClick={() => {
              const on = active === c.key ? null : c.key;
              setActive(on);
              onHighlight(on && c.sqs.length ? c.sqs : null);
            }}
            title={c.detail ?? c.name}
            aria-label={`${c.name}${c.owner !== null ? `, ${names[c.owner]}` : ''}${c.left ? `, ${c.left} left` : ''}`}
          >
            <span className={`${styles.owner} ${c.owner === 0 ? styles.w : c.owner === 1 ? styles.b : ''}`} />
            <PixelIcon icon={c.icon} size="1.35em" />
            <span className={styles.name}>{c.name}</span>
            {c.left && <span className={styles.left}>{c.left}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
