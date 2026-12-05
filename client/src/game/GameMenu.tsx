import { useState } from 'react';
import { Confirm, Sheet } from '../ui/Sheet';
import { go } from '../app/router';
import styles from './GameMenu.module.css';

export interface GameMenuProps {
  open: boolean;
  onClose: () => void;
  canDraw: boolean;
  canResign: boolean;
  onResign: () => void;
  onOfferDraw: () => void;
  onFlip: () => void;
  onShowLog?: () => void;
  onLeave: () => void;
  /** What leaving does (shown in the confirmation). */
  leaveBody?: string;
  /** Online: the connection is down and this reconnects right away. */
  onReconnect?: () => void;
}

export function GameMenu(p: GameMenuProps) {
  const [confirm, setConfirm] = useState<null | 'resign' | 'leave'>(null);
  const item = (label: string, onClick: () => void, opts: { danger?: boolean; disabled?: boolean } = {}) => (
    <button
      className={`btn ${opts.danger ? 'btn-danger' : ''} ${styles.item}`}
      disabled={opts.disabled}
      onClick={() => {
        onClick();
      }}
    >
      {label}
    </button>
  );
  return (
    <>
      <Sheet open={p.open} onClose={p.onClose} title="Game menu">
        <div className={styles.list}>
          {p.onReconnect && (
            <div className={styles.lost} role="status">
              <p>Connection lost. Your seat is held for 2 minutes.</p>
              <button
                className={`btn btn-primary ${styles.item}`}
                onClick={() => {
                  p.onReconnect?.();
                  p.onClose();
                }}
              >
                Reconnect to match
              </button>
            </div>
          )}
          {item('Flip board', () => {
            p.onFlip();
            p.onClose();
          })}
          {p.onShowLog &&
            item('Game log', () => {
              p.onShowLog?.();
              p.onClose();
            })}
          {p.canDraw &&
            item('Offer a draw', () => {
              p.onOfferDraw();
              p.onClose();
            })}
          {item('Settings', () => go({ name: 'settings' }))}
          {item('Resign', () => setConfirm('resign'), { danger: true, disabled: !p.canResign })}
          {item('Leave game', () => setConfirm('leave'))}
        </div>
      </Sheet>
      <Confirm
        open={confirm === 'resign'}
        title="Resign this game?"
        body="Your opponent will be declared the winner."
        confirm="Resign"
        danger
        onConfirm={() => {
          p.onResign();
          p.onClose();
        }}
        onClose={() => setConfirm(null)}
      />
      <Confirm
        open={confirm === 'leave'}
        title="Leave the game?"
        body={p.leaveBody ?? 'You can come back to it from the home screen.'}
        confirm="Leave"
        onConfirm={() => {
          p.onClose();
          p.onLeave();
        }}
        onClose={() => setConfirm(null)}
      />
    </>
  );
}
