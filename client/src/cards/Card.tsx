import { memo, type CSSProperties, type ReactNode } from 'react';
import { CLASS_META, RARITY_META, type CardClass, type CardInfo, type Rarity } from '@cg/shared';
import { cardArtUrl } from './pixel/art';
import { PixelIcon } from './pixel/PixelIcon';
import { CLASS_SPRITE } from './pixel/iconMap';
import styles from './Card.module.css';

/** A rarity's colour as a CSS variable, so the colourblind palette (tokens.css) applies. */
export const rarityColor = (r: Rarity): string => `var(--r-${r})`;

export function cardVars(info: { rarity: Rarity; cls: CardClass }): CSSProperties {
  return {
    ['--rar' as string]: rarityColor(info.rarity),
    ['--cls' as string]: CLASS_META[info.cls].color,
  };
}

export type CardSize = 'full' | 'hand' | 'mini';

export interface CardProps {
  info: CardInfo;
  size?: CardSize;
  dimmed?: boolean;
  selected?: boolean;
  badge?: ReactNode;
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
          <PixelIcon icon={CLASS_SPRITE[info.cls]} size="100%" />
        </span>
        {size !== 'mini' && <span className={styles.name}>{info.name}</span>}
        <span className={styles.shape} title={rar.name}>
          {rar.shape}
        </span>
      </span>
      <span className={styles.art} aria-hidden="true">
        <img className={styles.artImg} src={cardArtUrl(info)} alt="" draggable={false} />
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
      {info.rarity === 'mythic' && <span className={`${styles.foil} ${styles.holo}`} aria-hidden="true" />}
    </Tag>
  );
}

export const Card = memo(CardImpl);

/** Face-down card / opponent card back. A known rarity tints it (wheel result shown to the opponent). */
export function CardBack({
  rarity,
  size = 'mini',
  label,
  className,
}: {
  rarity?: Rarity;
  size?: CardSize;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={`${styles.card} ${styles[size]} ${styles.back} ${rarity === 'mythic' ? styles.mythicBack : ''} ${className ?? ''}`}
      style={rarity ? { ['--rar' as string]: rarityColor(rarity) } : undefined}
      aria-label={label ?? (rarity ? `${RARITY_META[rarity].name} card` : 'Hidden card')}
      role="img"
    >
      {rarity ? (
        <span className={styles.backEmblem} aria-hidden="true">
          {RARITY_META[rarity].shape}
        </span>
      ) : (
        <PixelIcon icon="knight" className={styles.backKnight} />
      )}
    </span>
  );
}
