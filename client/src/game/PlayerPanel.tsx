import { PIECE_VALUE, type PieceRecord, type PieceType, type PlayerView, type Side } from '@cg/shared';
import { PieceSvg } from '../board/PieceSvg';
import { useSettings } from '../app/settings';
import styles from './PlayerPanel.module.css';
import type { ReactNode } from 'react';

const ORDER: PieceType[] = ['Q', 'R', 'B', 'N', 'P'];

function material(captured: PieceRecord[]): number {
  return captured.reduce((s, c) => s + (c.type === 'K' ? 0 : PIECE_VALUE[c.type]), 0);
}

export interface PlayerPanelProps {
  view: PlayerView;
  side: Side;
  name: string;
  compact?: boolean;
  /** Extra content (hand count, face-down tokens, timer). */
  extra?: ReactNode;
  right?: ReactNode;
}

export function PlayerPanel({ view, side, name, compact, extra, right }: PlayerPanelProps) {
  const pieceSet = useSettings((s) => s.pieceSet);
  const opp: Side = side === 0 ? 1 : 0;
  // Pieces this player has taken = the opponent's losses.
  const taken = view.players[opp].captured;
  const diff = material(taken) - material(view.players[side].captured);
  const toMove = !view.result && (view.realm ? view.realm.toMove === side : view.turn.side === side);
  const inCheck = view.turn.inCheck === side;
  const sorted = [...taken].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  const captured = (
    <div
      className={styles.captured}
      aria-label={`Captured: ${sorted.map((c) => c.type).join(' ') || 'nothing'}`}
    >
      {sorted.map((c, i) => (
        <span key={`${c.id}-${i}`} className={styles.cap}>
          <PieceSvg type={c.type} tone={c.color} set={pieceSet} />
        </span>
      ))}
      {diff > 0 && <span className={styles.diff}>+{diff}</span>}
    </div>
  );
  const label = `${name}${toMove ? ', to move' : ''}${inCheck ? ', in check' : ''}`;
  if (compact)
    return (
      <div className={`${styles.panel} ${styles.compact} ${toMove ? styles.toMove : ''}`} aria-label={label}>
        <div className={styles.row}>
          <span className={`${styles.dot} ${side === 0 ? styles.white : styles.black}`} aria-hidden="true" />
          <span className={styles.name}>{name}</span>
          {inCheck && <span className={styles.check}>check</span>}
          {captured}
          <span className={styles.spacer} />
          {extra}
          {right}
        </div>
      </div>
    );
  return (
    <div className={`${styles.panel} ${toMove ? styles.toMove : ''}`} aria-label={label}>
      <div className={styles.row}>
        <span className={`${styles.dot} ${side === 0 ? styles.white : styles.black}`} aria-hidden="true" />
        <span className={styles.name}>{name}</span>
        {view.me === side && <span className={styles.you}>you</span>}
        {inCheck && <span className={styles.check}>check</span>}
        <span className={styles.spacer} />
        {right}
      </div>
      <div className={styles.row}>
        {captured}
        <span className={styles.spacer} />
        {extra}
      </div>
    </div>
  );
}
