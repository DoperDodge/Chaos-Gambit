import { cardDef, GLOSSARY, type PlayerView } from '@cg/shared';
import { Sheet } from '../ui/Sheet';
import { Card } from './Card';
import { infoOf } from './info';
import { blockReasonFor, useTargeting } from './targeting';
import { go } from '../app/router';
import { useSession } from '../app/game';
import styles from './CardSheet.module.css';

export type SheetTarget =
  | { kind: 'hand'; iid: number; id: string }
  | { kind: 'primed'; iid: number; id: string }
  | { kind: 'set'; id: string; iid?: number; n?: number; discardIn?: number }
  | { kind: 'view'; id: string };

/** Full card text + the one action that applies (Play / Set / Activate) + why it's blocked. */
export function CardSheet({
  view,
  target,
  onClose,
}: {
  view: PlayerView | null;
  target: SheetTarget | null;
  onClose: () => void;
}) {
  const start = useTargeting((s) => s.start);
  const send = useSession((s) => s.send);
  if (!target) return <Sheet open={false} onClose={onClose} children={null} />;
  const info = infoOf(target.id);
  const def = cardDef(target.id);
  let action: { label: string; reason: string | null; run: () => void } | null = null;
  if (view && def && target.kind === 'hand') {
    const reason = blockReasonFor(view, target.iid);
    action = {
      label: def.placement === 'set' ? 'Set face-down' : 'Play',
      reason,
      run: () => {
        onClose();
        start('card', target.iid, def.id, def.targets);
      },
    };
  }
  if (view && def?.primed && target.kind === 'primed') {
    const reason = blockReasonFor(view, target.iid, true);
    action = {
      label: 'Activate (free)',
      reason,
      run: () => {
        onClose();
        start('primed', target.iid, def.id, def.primed!.targets);
      },
    };
  }
  if (view && target.kind === 'set' && target.iid !== undefined && target.discardIn !== undefined) {
    const iid = target.iid;
    const mine = view.turn.side === view.me && view.turn.phase === 'main' && !view.result;
    action = {
      label: 'Discard from the table',
      reason:
        target.discardIn > 0
          ? `You can discard it in ${target.discardIn} of your turn${target.discardIn === 1 ? '' : 's'}.`
          : mine
            ? null
            : 'Discard it on your turn, before you move.',
      run: () => {
        onClose();
        send({ t: 'DISCARD_SET', iid });
      },
    };
  }
  const terms = GLOSSARY.filter((g) =>
    new RegExp(`\\b${g.term.replace(/[()]/g, '')}`, 'i').test(`${info.text} ${info.long ?? ''}`),
  ).slice(0, 5);
  return (
    <Sheet open onClose={onClose} title={info.name}>
      <div className={styles.wrap}>
        <Card info={info} size="full" />
        <div className={styles.side}>
          {action && (
            <div className={styles.actions}>
              {action.reason && <p className={styles.reason}>{action.reason}</p>}
              <button className="btn btn-primary" disabled={!!action.reason} onClick={action.run}>
                {action.label}
              </button>
            </div>
          )}
          {target.kind === 'set' && (
            <p className={styles.note}>
              Face-down
              {typeof target.n === 'number' && target.n >= 0 ? ` · expires in ${target.n} of your turns` : ''}
              .
            </p>
          )}
          {!info.implemented && <p className={styles.note}>This card is not implemented yet.</p>}
          {!view && target.kind === 'view' && info.implemented && (
            <div className={styles.actions}>
              <button
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  go({ name: 'preview', id: info.id });
                }}
              >
                Preview animation
              </button>
            </div>
          )}
          {terms.length > 0 && (
            <dl className={styles.terms}>
              {terms.map((g) => (
                <div key={g.term}>
                  <dt>{g.term}</dt>
                  <dd>{g.rule}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </Sheet>
  );
}
