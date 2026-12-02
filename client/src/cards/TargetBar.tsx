import { PIECE_NAME, mustCard, type Pick, type PlayerView } from '@cg/shared';
import { PieceSvg } from '../board/PieceSvg';
import { useSettings } from '../app/settings';
import { currentSpec, currentState, isBoardSpec, optionsNow, useTargeting } from './targeting';
import { infoOf } from './info';
import { Card } from './Card';
import { spriteForCard } from './pixel/iconMap';
import { PixelIcon } from './pixel/PixelIcon';
import styles from './TargetBar.module.css';

const DEFAULT_PROMPT: Record<string, string> = {
  ownPiece: 'Choose one of your pieces.',
  enemyPiece: 'Choose an enemy piece.',
  anyPiece: 'Choose a piece.',
  emptySquare: 'Choose an empty square.',
  square: 'Choose a square.',
  area: 'Choose an area.',
  line: 'Choose a line.',
  squares: 'Choose squares.',
  pieceType: 'Choose a piece type.',
  heldCard: 'Choose one of your held cards.',
  capturedPiece: 'Choose a captured piece.',
  choice: 'Choose one.',
};

function OptionButton({ view, pick, onPick }: { view: PlayerView; pick: Pick; onPick: () => void }) {
  const pieceSet = useSettings((s) => s.pieceSet);
  const a = useTargeting.getState().active!;
  const spec = currentSpec(a);
  if (pick.k === 'type')
    return (
      <button className={`btn ${styles.opt}`} onClick={onPick} aria-label={PIECE_NAME[pick.t]}>
        <span className={styles.optPiece}>
          <PieceSvg type={pick.t} tone={view.me} set={pieceSet} />
        </span>
        {PIECE_NAME[pick.t]}
      </button>
    );
  if (pick.k === 'card') {
    const c = view.players[view.me].hand?.find((x) => x.iid === pick.iid);
    return c ? (
      <span className={styles.optCard}>
        <Card info={infoOf(c.id)} size="mini" onClick={onPick} />
      </span>
    ) : null;
  }
  if (pick.k === 'cap') {
    const rec = view.players[view.me].captured[pick.i];
    return rec ? (
      <button
        className={`btn ${styles.opt}`}
        onClick={onPick}
        aria-label={`Captured ${PIECE_NAME[rec.type]}`}
      >
        <span className={styles.optPiece}>
          <PieceSvg type={rec.type} tone={rec.color} set={pieceSet} />
        </span>
      </button>
    ) : null;
  }
  if (pick.k === 'choice' && spec?.kind === 'choice')
    return (
      <button className={`btn ${styles.opt}`} onClick={onPick}>
        {spec.options[pick.i]}
      </button>
    );
  return null;
}

/** Instruction line + non-board options + Done / Undo / Cancel / Confirm. */
export function TargetBar({ view }: { view: PlayerView }) {
  const t = useTargeting();
  const a = t.active;
  if (!a) return null;
  const def = mustCard(a.cardId);
  const spec = currentSpec(a);
  const label = a.done
    ? a.kind === 'prompt'
      ? 'Confirm your choice.'
      : `Confirm ${a.kind === 'primed' ? 'activating' : 'playing'} ${def.name}.`
    : (spec?.prompt ?? DEFAULT_PROMPT[spec?.kind ?? ''] ?? 'Choose.');
  const opts = spec && !isBoardSpec(spec) ? optionsNow(view, a) : [];
  const canStop =
    !a.done &&
    spec &&
    (spec.optional || (spec.kind === 'squares' && a.partial.length >= (spec.min ?? spec.n)));
  const s = currentState(view);
  void s;
  return (
    <div className={styles.bar} role="region" aria-label="Choose targets">
      <div className={styles.row}>
        <PixelIcon icon={spriteForCard(def.id, def.icon)} size={30} className={styles.icon} />
        <div className={styles.text}>
          <strong>{def.name}</strong>
          <span aria-live="polite">{label}</span>
          {spec?.kind === 'squares' && !a.done && (
            <span className={styles.count}>
              {a.partial.length}/{spec.n}
            </span>
          )}
        </div>
      </div>
      {spec?.kind === 'line' && spec.axis === 'either' && !a.done && (
        <div className={styles.row} role="radiogroup" aria-label="Line direction">
          {(['rank', 'file'] as const).map((ax) => (
            <button
              key={ax}
              className={`btn ${a.axis === ax ? 'btn-primary' : ''}`}
              role="radio"
              aria-checked={a.axis === ax}
              onClick={() => t.setAxis(ax)}
            >
              {ax === 'rank' ? 'Rank (row)' : 'File (column)'}
            </button>
          ))}
        </div>
      )}
      {opts.length > 0 && (
        <div className={styles.opts}>
          {opts.map((o, i) => (
            <OptionButton key={i} view={view} pick={o} onPick={() => t.choose(o)} />
          ))}
        </div>
      )}
      <div className={styles.actions}>
        <button className="btn btn-ghost" onClick={() => t.cancel()}>
          Cancel
        </button>
        {(a.picks.length > 0 || a.partial.length > 0) && (
          <button className="btn" onClick={() => t.undo()}>
            Undo
          </button>
        )}
        {canStop && (
          <button className="btn" onClick={() => t.stopOptional()}>
            Done
          </button>
        )}
        {a.done && (
          <button className="btn btn-primary" onClick={() => t.confirm()} autoFocus>
            Confirm
          </button>
        )}
      </div>
    </div>
  );
}
