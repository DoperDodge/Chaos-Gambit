import { memo, type CSSProperties } from 'react';
import { CLASS_META, RARITY_META, type CardClass, type CardInfo, type Rarity } from '@cg/shared';
import styles from './Card.module.css';

/** Deterministic hue from the card id (procedural art seed, §2 #20). */
function seedHue(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 360;
}

export function cardVars(info: { id: string; rarity: Rarity; cls: CardClass }): CSSProperties {
  const hue = seedHue(info.id);
  return {
    ['--rar' as string]: RARITY_META[info.rarity].color,
    ['--cls' as string]: CLASS_META[info.cls].color,
    ['--hue' as string]: String(hue),
  };
}

export type CardSize = 'full' | 'hand' | 'mini';

export interface CardProps {
  info: CardInfo;
  size?: CardSize;
  dimmed?: boolean;
  selected?: boolean;
  badge?: string;
  onClick?: () => void;
  className?: string;
  ariaLabel?: string;
}

function CardImpl({
  info,
  size = 'hand',
  dimmed,
  selected,
  badge,
  onClick,
  className,
  ariaLabel,
}: CardProps) {
  const cls = CLASS_META[info.cls];
  const rar = RARITY_META[info.rarity];
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      className={[
        styles.card,
        styles[size],
        styles[info.rarity],
        dimmed ? styles.dimmed : '',
        selected ? styles.selected : '',
        className ?? '',
      ].join(' ')}
      style={cardVars(info)}
      onClick={onClick}
      aria-label={ariaLabel ?? `${info.name}, ${rar.name} ${cls.name}${dimmed ? ', unplayable' : ''}`}
      {...(onClick ? { type: 'button' as const } : {})}
    >
      <span className={styles.frame} aria-hidden="true" />
      <span className={styles.top}>
        <span className={styles.glyph} title={cls.name}>
          {cls.glyph}
        </span>
        {size !== 'mini' && <span className={styles.name}>{info.name}</span>}
        <span className={styles.shape} title={rar.name}>
          {rar.shape}
        </span>
      </span>
      <span className={styles.art} aria-hidden="true">
        <span className={styles.icon}>{info.icon}</span>
      </span>
      {size === 'mini' && <span className={styles.miniName}>{info.name}</span>}
      {size === 'full' && (
        <span className={styles.body}>
          <span className={styles.text}>{info.text}</span>
          {info.long && <span className={styles.long}>{info.long}</span>}
        </span>
      )}
      {size === 'hand' && <span className={styles.short}>{info.text}</span>}
      {size !== 'mini' && (
        <span className={styles.foot}>
          {cls.name} · {rar.name}
          {info.free ? ' · Free' : ''}
          {info.placement === 'set' ? ' · Set' : ''}
          {info.placement === 'primed' ? ' · Primed' : ''}
        </span>
      )}
      {badge && <span className={styles.badge}>{badge}</span>}
      {info.rarity === 'legendary' && <span className={styles.foil} aria-hidden="true" />}
    </Tag>
  );
}

export const Card = memo(CardImpl);

/** Face-down card / opponent card back. A known rarity tints it (wheel result shown to the opponent). */
export function CardBack({
  rarity,
  size = 'mini',
  label,
}: {
  rarity?: Rarity;
  size?: CardSize;
  label?: string;
}) {
  return (
    <span
      className={`${styles.card} ${styles[size]} ${styles.back}`}
      style={rarity ? { ['--rar' as string]: RARITY_META[rarity].color } : undefined}
      aria-label={label ?? (rarity ? `${RARITY_META[rarity].name} card` : 'Hidden card')}
      role="img"
    >
      <span className={styles.backEmblem} aria-hidden="true">
        {rarity ? RARITY_META[rarity].shape : '♞'}
      </span>
    </span>
  );
}
