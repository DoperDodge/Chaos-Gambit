import { AnimatePresence, motion } from 'framer-motion';
import { PixelIcon } from '../cards/pixel/PixelIcon';
import { useDisplay } from './director';
import styles from './Banner.module.css';

/** Centre-screen announcement for card plays, traps, cancels and realm changes. */
export function BannerLayer() {
  const banner = useDisplay((s) => s.banner);
  return (
    <div className={styles.layer} aria-live="assertive">
      <AnimatePresence>
        {banner && (
          <motion.div
            key={banner.id}
            className={`${styles.banner} ${styles[banner.tone] ?? ''}`}
            initial={{ scale: 0.7, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 1.05, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 26 }}
          >
            <div className={styles.title}>
              {banner.icon && <PixelIcon icon={banner.icon} size="1.3em" className={styles.icon} />}
              {banner.title}
            </div>
            {banner.sub && <div className={styles.sub}>{banner.sub}</div>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
