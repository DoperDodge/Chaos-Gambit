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
        body="You can come back later from the same device while the game is still running."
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
