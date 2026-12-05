import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, type ReactNode } from 'react';
import styles from './Sheet.module.css';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  /** 'sheet' slides up from the bottom (phones); 'dialog' is centred. */
  variant?: 'sheet' | 'dialog';
  labelledBy?: string;
}

/** Bottom sheet / dialog with backdrop, Escape to close and reduced-motion friendly springs. */
export function Sheet({ open, onClose, title, children, variant = 'sheet' }: SheetProps) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className={styles.backdrop}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, pointerEvents: 'auto' }}
          // an exiting sheet must never swallow taps meant for the board underneath
          exit={{ opacity: 0, pointerEvents: 'none' }}
          transition={{ duration: 0.15 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={`${styles.body} ${variant === 'dialog' ? styles.dialog : styles.sheet}`}
            initial={variant === 'dialog' ? { scale: 0.94, opacity: 0 } : { y: '100%' }}
            animate={variant === 'dialog' ? { scale: 1, opacity: 1 } : { y: 0 }}
            exit={
              variant === 'dialog'
                ? { scale: 0.94, opacity: 0, transition: { duration: 0.12 } }
                : { y: '100%', transition: { duration: 0.16, ease: 'easeIn' } }
            }
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
          >
            {variant === 'sheet' && <div className={styles.grip} aria-hidden="true" />}
            {title && <h2 className={styles.title}>{title}</h2>}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Confirm(props: {
  open: boolean;
  title: string;
  body?: string;
  confirm: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.title} variant="dialog">
      {props.body && <p className={styles.text}>{props.body}</p>}
      <div className={styles.actions}>
        <button className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button
          className={`btn ${props.danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={() => {
            props.onConfirm();
            props.onClose();
          }}
        >
          {props.confirm}
        </button>
      </div>
    </Sheet>
  );
}
