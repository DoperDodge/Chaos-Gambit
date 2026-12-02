import { playBlockReason, activateBlockReason, type PlayerView } from '@cg/shared';
import { Card, CardBack } from './Card';
import { infoOf } from './info';
import { currentState } from './targeting';
import type { SheetTarget } from './CardSheet';
import styles from './HandArea.module.css';

export interface HandAreaProps {
  view: PlayerView;
  compact?: boolean;
  onOpen: (t: SheetTarget) => void;
  onRedraw?: () => void;
  interactive: boolean;
}

/** The viewer's hand, face-down table and primed tray. */
export function HandArea({ view, compact, onOpen, onRedraw, interactive }: HandAreaProps) {
  const me = view.players[view.me];
  const s = currentState(view);
  const hand = me.hand ?? [];
  const canRedraw =
    interactive && me.redrawTokens > 0 && view.turn.side === view.me && view.turn.phase === 'main';
  const every = view.config.wheelEvery;
  const emptyText =
    every <= 0
      ? 'No cards in hand.'
      : `No cards yet — the wheel spins every ${every === 1 ? 'turn' : `${every} turns`}.`;
  if (compact) {
    // Phones: one horizontal strip with hand, set and primed cards.
    return (
      <section className={`${styles.wrap} ${styles.compact}`} aria-label="Your cards">
        <div className={styles.row}>
          {hand.map((c) => {
            const blocked = playBlockReason(s, view.me, c.iid);
            return (
              <Card
                key={c.iid}
                info={infoOf(c.id)}
                size="mini"
                dimmed={!interactive || !!blocked}
                {...(c.locked ? { badge: `🔒${c.locked}` } : c.keep ? { badge: '📌' } : {})}
                onClick={() => onOpen({ kind: 'hand', iid: c.iid, id: c.id })}
              />
            );
          })}
          {Array.from({ length: Math.max(0, me.slots - hand.length) }, (_, i) => (
            <span key={`slot${i}`} className={`${styles.slot} ${styles.mini}`} aria-hidden="true" />
          ))}
          {(me.faceDown.length > 0 || me.primed.length > 0) && (
            <span className={styles.sep} aria-hidden="true" />
          )}
          {me.faceDown.map((fd) =>
            fd.id ? (
              <Card
                key={`fd${fd.iid}`}
                info={infoOf(fd.id)}
                size="mini"
                badge="SET"
                onClick={() =>
                  onOpen({ kind: 'set', id: fd.id!, ...(fd.n !== undefined ? { n: fd.n } : {}) })
                }
              />
            ) : null,
          )}
          {me.primed.map((pr) => (
            <Card
              key={`pr${pr.iid}`}
              info={infoOf(pr.id)}
              size="mini"
              badge={`⏳${pr.n}`}
              selected={interactive && activateBlockReason(s, view.me, pr.iid) === null}
              onClick={() => onOpen({ kind: 'primed', iid: pr.iid, id: pr.id })}
            />
          ))}
          {canRedraw && (
            <button className={`btn ${styles.redraw}`} onClick={onRedraw}>
              ♻
            </button>
          )}
        </div>
      </section>
    );
  }
  return (
    <section className={styles.wrap} aria-label="Your cards">
      <div className={styles.row}>
        {hand.length === 0 && <span className={styles.empty}>{emptyText}</span>}
        {hand.map((c) => {
          const blocked = playBlockReason(s, view.me, c.iid);
          return (
            <Card
              key={c.iid}
              info={infoOf(c.id)}
              size="hand"
              dimmed={!interactive || !!blocked}
              {...(c.locked ? { badge: `🔒${c.locked}` } : c.keep ? { badge: '📌' } : {})}
              onClick={() => onOpen({ kind: 'hand', iid: c.iid, id: c.id })}
            />
          );
        })}
        {Array.from({ length: Math.max(0, me.slots - hand.length) }, (_, i) => (
          <span key={`slot${i}`} className={`${styles.slot} ${styles.hand}`} aria-hidden="true" />
        ))}
      </div>
      {(me.faceDown.length > 0 || me.primed.length > 0 || canRedraw) && (
        <div className={styles.row}>
          {me.faceDown.map((fd) =>
            fd.id ? (
              <Card
                key={`fd${fd.iid}`}
                info={infoOf(fd.id)}
                size="mini"
                badge="SET"
                onClick={() =>
                  onOpen({ kind: 'set', id: fd.id!, ...(fd.n !== undefined ? { n: fd.n } : {}) })
                }
              />
            ) : (
              <CardBack key={`fd${fd.slot}`} />
            ),
          )}
          {me.primed.map((pr) => {
            const ready = interactive && activateBlockReason(s, view.me, pr.iid) === null;
            return (
              <Card
                key={`pr${pr.iid}`}
                info={infoOf(pr.id)}
                size="mini"
                badge={`⏳${pr.n}`}
                selected={ready}
                onClick={() => onOpen({ kind: 'primed', iid: pr.iid, id: pr.id })}
              />
            );
          })}
          {canRedraw && (
            <button className={`btn ${styles.redraw}`} onClick={onRedraw}>
              ♻ Redraw
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Opponent: card backs for their hand, face-down tokens, primed cards (public). */
export function OpponentCards({ view, onOpen }: { view: PlayerView; onOpen: (t: SheetTarget) => void }) {
  const opp = view.players[view.me === 0 ? 1 : 0];
  return (
    <div
      className={styles.opp}
      aria-label={`Opponent: ${opp.handCount} cards in hand, ${opp.faceDown.length} face-down`}
    >
      {opp.hand
        ? opp.hand.map((c) => (
            <Card
              key={c.iid}
              info={infoOf(c.id)}
              size="mini"
              onClick={() => onOpen({ kind: 'view', id: c.id })}
            />
          ))
        : Array.from({ length: opp.handCount }, (_, i) => <CardBack key={i} label="Card in hand" />)}
      {opp.faceDown.map((fd) =>
        fd.id ? (
          <Card
            key={`f${fd.slot}`}
            info={infoOf(fd.id)}
            size="mini"
            badge="SET"
            onClick={() => onOpen({ kind: 'view', id: fd.id! })}
          />
        ) : (
          <span
            key={`f${fd.slot}`}
            className={styles.token}
            title="Face-down card"
            aria-label="Face-down card"
          >
            ⛉
          </span>
        ),
      )}
      {opp.primed.map((pr) => (
        <Card
          key={`p${pr.iid}`}
          info={infoOf(pr.id)}
          size="mini"
          badge={`⏳${pr.n}`}
          onClick={() => onOpen({ kind: 'view', id: pr.id })}
        />
      ))}
    </div>
  );
}
