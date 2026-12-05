import { useCallback, useEffect, useState } from 'react';
import { apply, cardDef, eventsFor, projectFor, type GameState } from '@cg/shared';
import { GameScreen } from './Game';
import { borrowSession, returnSession, useSession } from '../app/game';
import { formatEvents } from '../app/log';
import { buildPreview, type PreviewOutcome, type PreviewScript } from '../app/preview';
import { go } from '../app/router';
import { pushUpdate, resetDisplay, useDisplay } from '../fx/director';
import { resetLastPlayed } from '../fx/lastPlayed';
import { Card } from '../cards/Card';
import { infoOf } from '../cards/info';
import { BackButton } from './BackButton';
import page from './Page.module.css';
import styles from './CodexPreview.module.css';

const NOTE: Record<PreviewOutcome, string | null> = {
  played: null,
  set: 'Set face-down. It waits there for its moment.',
  sprung: 'Set face-down, then an enemy piece walks into it.',
  cancelled: 'Set face-down, then it cancels the enemy’s card.',
  dashed: 'It arrives, then dashes: a strike on the first step, a run, a strike on the seventh.',
};

/** Resolves when the animation director has played everything queued. */
function idle(): Promise<void> {
  return new Promise((done) => {
    if (!useDisplay.getState().busy) return done();
    const unsub = useDisplay.subscribe((st) => {
      if (st.busy) return;
      unsub();
      done();
    });
  });
}
const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * Codex animation preview (§10.7): the card played on a demo board, seen by its owner, with the
 * follow-up that shows a face-down card doing its job. The board stays playable afterwards.
 */
export function CodexPreviewScreen({ id }: { id: string }) {
  const known = !!cardDef(id);
  const [script] = useState<PreviewScript | null>(() => (known ? buildPreview(id) : null));
  const [running, setRunning] = useState(false);
  // run counter: a newer run (Play again, leaving the screen) stops the older one
  const [token] = useState(() => ({ n: 0 }));

  const run = useCallback(
    async (sc: PreviewScript) => {
      const mine = ++token.n;
      let s: GameState = sc.start;
      let view = projectFor(s, sc.side);
      resetLastPlayed();
      resetDisplay(view);
      useSession.setState({
        kind: 'sandbox',
        local: s,
        view,
        history: [],
        lastEvents: [],
        log: [],
        names: ['White', 'Black'],
        error: null,
        remoteSend: null,
      });
      setRunning(true);
      await wait(700);
      for (let i = 0; i < sc.steps.length; i++) {
        await idle();
        if (i > 0) await wait(450);
        // stop if the viewer left, restarted, or moved a piece themselves
        if (token.n !== mine || useSession.getState().local !== s) break;
        const step = sc.steps[i]!;
        const r = apply(s, step.actor, step.action);
        if (!r.ok) break;
        const before = view;
        s = r.state;
        view = projectFor(s, sc.side);
        const events = eventsFor(s, sc.side, r.events);
        useSession.setState((st) => ({
          local: s,
          view,
          log: [...st.log, ...formatEvents(events, st.names, view, before)],
        }));
        pushUpdate(view, events);
      }
      await idle();
      if (token.n === mine) setRunning(false);
    },
    [token],
  );

  useEffect(() => {
    // a game in progress is set aside while the preview borrows the board, then comes back
    borrowSession();
    if (script) void run(script);
    return () => {
      token.n++;
      returnSession();
    };
  }, [script, run, token]);

  if (!script) {
    return (
      <div className={page.root}>
        <div className={page.head}>
          <BackButton to={() => go({ name: 'codex' })} />
          <h1>Preview</h1>
        </div>
        <section className={`panel ${page.section} ${page.prose}`}>
          <p>{known ? 'This card has no preview yet.' : `There is no card “${id}”.`}</p>
        </section>
      </div>
    );
  }

  const info = infoOf(id);
  const note = NOTE[script.outcome];
  return (
    <GameScreen
      title={info.name}
      onLeave={() => go({ name: 'codex' })}
      footer={
        <div className={styles.bar}>
          <Card info={info} size="mini" />
          <div className={styles.text}>
            <strong>{info.name}</strong>
            <small>{note ?? info.text}</small>
          </div>
          <div className={styles.actions}>
            <button className="btn btn-primary" disabled={running} onClick={() => void run(script)}>
              Play again
            </button>
            <button className="btn" onClick={() => go({ name: 'codex' })}>
              Codex
            </button>
          </div>
        </div>
      }
    />
  );
}
