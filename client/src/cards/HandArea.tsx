import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { RARITY_META, type FaceDownView, type PlayerView, type Side } from '@cg/shared';
import { useSession } from '../app/game';
import { useLastPlayed } from '../fx/lastPlayed';
import { Card, CardBack } from './Card';
import { infoOf } from './info';
import { PixelIcon } from './pixel/PixelIcon';
import { blockReasonFor } from './targeting';
import type { SheetTarget } from './CardSheet';
import { useOppDraw } from './Wheel';
import styles from './HandArea.module.css';

/** A small pixel icon + number badge for a card (locked turns, primed window...). */
function Badge({ icon, n }: { icon: string; n?: number }) {
  return (
    <span className={styles.badge}>
      <PixelIcon icon={icon} size="1.15em" />
      {n !== undefined && n > 0 ? n : null}
    </span>
  );
}

function handBadge(c: { locked?: number; keep?: boolean }): { badge?: ReactNode } {
  if (c.locked) return { badge: <Badge icon="lock" n={c.locked} /> };
  if (c.keep) return { badge: <Badge icon="pin" /> };
  return {};
}

/** Two taps to take a set card off the table ("Discard", then "Sure?"): it can't be taken back. */
function DiscardButton({ iid, name, tab }: { iid: number; name: string; tab?: boolean }) {
  const send = useSession((s) => s.send);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      className={`${styles.discard} ${tab ? styles.discardTab : ''} ${armed ? styles.armed : ''}`}
      aria-label={armed ? `Tap again to discard ${name}` : `Discard ${name} from the table`}
      onClick={(e) => {
        e.stopPropagation();
        if (armed) send({ t: 'DISCARD_SET', iid });
        else setArmed(true);
      }}
    >
      {armed ? 'Sure?' : 'Discard'}
    </button>
  );
}

const setTarget = (fd: FaceDownView): SheetTarget => ({
  kind: 'set',
  id: fd.id!,
  ...(fd.iid !== undefined ? { iid: fd.iid } : {}),
  ...(fd.n !== undefined ? { n: fd.n } : {}),
  ...(fd.discardIn !== undefined ? { discardIn: fd.discardIn } : {}),
});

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
            const blocked = blockReasonFor(view, c.iid);
            return (
              <Card
                key={c.iid}
                info={infoOf(c.id)}
                size="mini"
                dimmed={!interactive || !!blocked}
                {...handBadge(c)}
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
              <div key={`fd${fd.iid}`} className={styles.setCol}>
                <Card info={infoOf(fd.id)} size="mini" badge="SET" onClick={() => onOpen(setTarget(fd))} />
                {interactive && fd.discardIn === 0 && fd.iid !== undefined && (
                  <DiscardButton iid={fd.iid} name={infoOf(fd.id).name} tab />
                )}
              </div>
            ) : null,
          )}
          {me.primed.map((pr) => (
            <Card
              key={`pr${pr.iid}`}
              info={infoOf(pr.id)}
              size="mini"
              badge={<Badge icon="hourglass" n={pr.n} />}
              selected={interactive && blockReasonFor(view, pr.iid, true) === null}
              onClick={() => onOpen({ kind: 'primed', iid: pr.iid, id: pr.id })}
            />
          ))}
          {canRedraw && (
            <button className={`btn ${styles.redraw}`} onClick={onRedraw} aria-label="Redraw">
              <PixelIcon icon="recycle" size="1.4em" />
            </button>
          )}
        </div>
      </section>
    );
  }
  const rowOf = { '--slots': Math.min(4, Math.max(3, me.slots)) } as CSSProperties;
  return (
    <section className={styles.wrap} style={rowOf} aria-label="Your cards">
      <div className={styles.row}>
        {hand.length === 0 && <span className={styles.empty}>{emptyText}</span>}
        {hand.map((c) => {
          const blocked = blockReasonFor(view, c.iid);
          return (
            <Card
              key={c.iid}
              info={infoOf(c.id)}
              size="hand"
              dimmed={!interactive || !!blocked}
              {...handBadge(c)}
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
              <div key={`fd${fd.iid}`} className={styles.setCol}>
                <Card info={infoOf(fd.id)} size="mini" badge="SET" onClick={() => onOpen(setTarget(fd))} />
                {interactive && fd.discardIn === 0 && fd.iid !== undefined && (
                  <DiscardButton iid={fd.iid} name={infoOf(fd.id).name} />
                )}
              </div>
            ) : (
              <CardBack key={`fd${fd.slot}`} />
            ),
          )}
          {me.primed.map((pr) => {
            const ready = interactive && blockReasonFor(view, pr.iid, true) === null;
            return (
              <Card
                key={`pr${pr.iid}`}
                info={infoOf(pr.id)}
                size="mini"
                badge={<Badge icon="hourglass" n={pr.n} />}
                selected={ready}
                onClick={() => onOpen({ kind: 'primed', iid: pr.iid, id: pr.id })}
              />
            );
          })}
          {canRedraw && (
            <button className={`btn ${styles.redraw}`} onClick={onRedraw}>
              <PixelIcon icon="recycle" size="1.3em" /> Redraw
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** The last card `side` played (or had flipped face up): tap to read it again. */
export function LastPlayed({
  side,
  mine,
  onOpen,
}: {
  side: Side;
  mine: boolean;
  onOpen: (t: SheetTarget) => void;
}) {
  const last = useLastPlayed((s) => s.cards[side]);
  const info = last ? infoOf(last) : null;
  if (!info) return null;
  return (
    <button
      type="button"
      className={styles.last}
      onClick={() => onOpen({ kind: 'view', id: info.id })}
      aria-label={`Last card ${mine ? 'you' : 'they'} played: ${info.name}. Tap to read it.`}
      title={`Last played: ${info.name}`}
    >
      <Card key={info.id} info={info} size="mini" className={styles.lastCard} />
      <span className={styles.lastTag}>{mine ? 'yours' : 'last'}</span>
    </button>
  );
}

/** Opponent: card backs for their hand, face-down tokens, primed cards (public). */
export function OpponentCards({ view, onOpen }: { view: PlayerView; onOpen: (t: SheetTarget) => void }) {
  const side: Side = view.me === 0 ? 1 : 0;
  const opp = view.players[side];
  const draw = useOppDraw();
  // Their newest card back carries the public rarity of the spin for a few seconds (§2 #13).
  const fresh = draw.rarity && draw.count === opp.handCount ? opp.handCount - 1 : -1;
  return (
    <div
      className={styles.opp}
      aria-label={`Opponent: ${opp.handCount} cards in hand, ${opp.faceDown.length} face-down`}
    >
      <LastPlayed side={side} mine={false} onOpen={onOpen} />
      {(opp.hand ? opp.hand.length : opp.handCount) > 0 && (
        <div className={styles.stack}>
          {opp.hand
            ? opp.hand.map((c) => (
                <Card
                  key={c.iid}
                  info={infoOf(c.id)}
                  size="mini"
                  onClick={() => onOpen({ kind: 'view', id: c.id })}
                />
              ))
            : Array.from({ length: opp.handCount }, (_, i) =>
                i === fresh ? (
                  <CardBack
                    key={`new${draw.seq}`}
                    rarity={draw.rarity!}
                    className={styles.fresh}
                    label={`New ${RARITY_META[draw.rarity!].name} card in hand`}
                  />
                ) : (
                  <CardBack key={i} label="Card in hand" />
                ),
              )}
        </div>
      )}
      {opp.faceDown.length > 0 && (
        <div className={styles.stack}>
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
                role="img"
                aria-label="Face-down card"
              >
                <PixelIcon icon="question" size={16} />
              </span>
            ),
          )}
        </div>
      )}
      {opp.primed.length > 0 && (
        <div className={styles.stack}>
          {opp.primed.map((pr) => (
            <Card
              key={`p${pr.iid}`}
              info={infoOf(pr.id)}
              size="mini"
              badge={<Badge icon="hourglass" n={pr.n} />}
              onClick={() => onOpen({ kind: 'view', id: pr.id })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
