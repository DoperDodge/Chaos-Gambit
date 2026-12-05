import { BURNOUT_TURNS, HEAT_MAX, type LegalMove, type PlayerView } from '@cg/shared';
import { PixelIcon } from '../cards/pixel/PixelIcon';
import { STEPS, dashSent, planDash, setDash, useDash } from './dash';
import styles from './DashBar.module.css';

/**
 * Heat of the piece on `sq` (No Limits' `overdrive` status: { heat, turn }), when it is the
 * viewer's own: dashes by the side that took it over add no heat.
 */
function heat(view: PlayerView, sq: number): { heat: number; turn: number } | null {
  const p = view.pieces.find((x) => x.board === 0 && x.sq === sq);
  if (!p || p.color !== view.me) return null;
  const v = p.st.find((x) => x.k === 'overdrive')?.v;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  return {
    heat: typeof v.heat === 'number' ? v.heat : 0,
    turn: typeof v.turn === 'number' ? v.turn : -1,
  };
}

/**
 * No Limits' dash in the making (M10): how far it has run, what a tap does next, Undo step and
 * Go. Shown while a dashing piece is selected; the board does the stepping.
 */
export function DashBar({
  view,
  legal,
  onGo,
}: {
  view: PlayerView;
  legal: readonly LegalMove[];
  onGo: (from: number, path: number[]) => void;
}) {
  const { from, trail } = useDash();
  if (from === null) return null;
  const w = view.boards[0]?.w ?? 8;
  const plan = planDash(w, legal, from, trail);
  const h = heat(view, from);
  const own = view.turn.ownTurn[view.me];
  // A dash adds heat once per turn: none if it already dashed this turn.
  const hot = !!h && h.heat >= HEAT_MAX && h.turn !== own;
  const warm = !!h && h.heat > 0 && h.turn !== own;
  const hint = !trail.length
    ? 'Tap squares to run it a step at a time, or tap where it should stop.'
    : plan.ready
      ? plan.steps.size || plan.strikes.size
        ? 'Keep running, or Go (tap the last square again).'
        : 'Go: tap it, or the last square again.'
      : 'It can’t stop here: keep running, or undo.';
  return (
    <div className={`${styles.bar} ${hot ? styles.hot : ''}`} role="group" aria-label="No Limits dash">
      <div className={styles.row}>
        <PixelIcon icon="🦾" size={30} className={styles.icon} />
        <div className={styles.text}>
          <strong>
            Overdrive{' '}
            <span className={styles.count} aria-label={`${trail.length} of ${STEPS} steps`}>
              {trail.length}/{STEPS}
            </span>
          </strong>
          <span>{hint}</span>
          {(hot || warm) && (
            <span className={hot ? styles.warn : styles.note}>
              {hot
                ? `Red hot: one more dash burns it out, and your opponent runs it for ${BURNOUT_TURNS} turns. A turn without a dash cools it.`
                : `Heat ${h!.heat}/${HEAT_MAX}: this dash makes it ${h!.heat + 1}/${HEAT_MAX}. A turn without a dash cools it by\u00a01.`}
            </span>
          )}
        </div>
      </div>
      <div className={styles.actions}>
        <button className="btn btn-ghost" onClick={() => setDash(null)} aria-label="Cancel the dash">
          Cancel
        </button>
        <button
          className="btn btn-ghost"
          disabled={!trail.length}
          onClick={() => setDash(from, trail.slice(0, -1))}
        >
          Undo step
        </button>
        <button
          className={`btn btn-primary ${styles.go}`}
          disabled={!plan.ready}
          onClick={() => {
            onGo(from, [...trail]);
            dashSent();
          }}
        >
          Go
        </button>
      </div>
    </div>
  );
}
