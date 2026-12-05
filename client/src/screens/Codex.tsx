import { useMemo, useState } from 'react';
import {
  CARD_CLASSES,
  CLASS_META,
  RARITIES,
  RARITY_META,
  catalogInfo,
  type CardClass,
  type Rarity,
} from '@cg/shared';
import { Card, rarityColor } from '../cards/Card';
import { CardSheet, type SheetTarget } from '../cards/CardSheet';
import { PixelIcon } from '../cards/pixel/PixelIcon';
import { CLASS_SPRITE } from '../cards/pixel/iconMap';
import { BackButton } from './BackButton';
import page from './Page.module.css';
import styles from './Codex.module.css';

/** Codex (§10.7): browse all 253 cards by class and rarity, read the full text. */
export function CodexScreen() {
  const all = useMemo(() => catalogInfo(), []);
  const [cls, setCls] = useState<CardClass | 'all'>('all');
  const [rar, setRar] = useState<Rarity | 'all'>('all');
  const [q, setQ] = useState('');
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const shown = all.filter(
    (c) =>
      (cls === 'all' || c.cls === cls) &&
      (rar === 'all' || c.rarity === rar) &&
      (!q.trim() || `${c.name} ${c.text}`.toLowerCase().includes(q.trim().toLowerCase())),
  );
  const implemented = all.filter((c) => c.implemented).length;
  return (
    <div className={`${page.root} ${styles.root}`}>
      <div className={page.head}>
        <BackButton />
        <h1>Codex</h1>
        <span className={styles.count}>
          {shown.length} of {all.length} cards{implemented < all.length ? ` · ${implemented} playable` : ''}
        </span>
      </div>
      <div className={styles.filters}>
        <input
          type="text"
          placeholder="Search names and rules…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search cards"
        />
        <div className={page.seg} role="radiogroup" aria-label="Class">
          <button role="radio" aria-checked={cls === 'all'} onClick={() => setCls('all')}>
            All
          </button>
          {CARD_CLASSES.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={cls === c}
              onClick={() => setCls(c)}
              title={CLASS_META[c].fantasy}
            >
              <PixelIcon icon={CLASS_SPRITE[c]} size={18} className={styles.filterIcon} />
              {CLASS_META[c].name}
            </button>
          ))}
        </div>
        <div className={page.seg} role="radiogroup" aria-label="Rarity">
          <button role="radio" aria-checked={rar === 'all'} onClick={() => setRar('all')}>
            All
          </button>
          {RARITIES.map((r) => (
            <button key={r} role="radio" aria-checked={rar === r} onClick={() => setRar(r)}>
              <span style={{ color: rarityColor(r) }}>{RARITY_META[r].shape}</span> {RARITY_META[r].name}
            </button>
          ))}
        </div>
      </div>
      <div className={styles.grid}>
        {shown.map((c) => (
          <Card
            key={c.id}
            info={c}
            size="hand"
            dimmed={!c.implemented}
            onClick={() => setSheet({ kind: 'view', id: c.id })}
          />
        ))}
      </div>
      <CardSheet view={null} target={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}
