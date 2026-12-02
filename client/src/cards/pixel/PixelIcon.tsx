import { memo } from 'react';
import { spriteUrl } from './art';
import styles from './PixelIcon.module.css';

/** A pixel sprite inline with text (chips, banners, the log); takes an emoji icon or a sprite key. */
function PixelIconImpl({
  icon,
  size = 18,
  className,
  title,
}: {
  icon: string;
  size?: number | string;
  className?: string;
  title?: string;
}) {
  const s = typeof size === 'number' ? `${size}px` : size;
  return (
    <img
      className={`${styles.icon} ${className ?? ''}`}
      src={spriteUrl(icon)}
      alt=""
      aria-hidden={title ? undefined : true}
      title={title}
      draggable={false}
      style={{ width: s, height: s }}
    />
  );
}

export const PixelIcon = memo(PixelIconImpl);
