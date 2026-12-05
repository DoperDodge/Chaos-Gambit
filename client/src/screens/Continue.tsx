/**
 * The way back into a game you stepped away from (the back arrow, Leave game, a dropped
 * connection): Home lists whatever is still running, the lobby screen shows its own match.
 */
import { useState, type ReactNode } from 'react';
import { MODES, botLevel, otherSide } from '@cg/shared';
import { endSession, useSession } from '../app/game';
import { resultText } from '../app/log';
import { go } from '../app/router';
import { PieceSvg } from '../board/PieceSvg';
import { Clock } from '../game/Clock';
import { leaveLobby, reconnectToMatch, useOnline } from '../net/online';
import { Confirm } from '../ui/Sheet';
import styles from './Continue.module.css';

const modeName = (id: string): string => MODES.find((m) => m.id === id)?.name ?? 'Normal';

function Card(props: {
  label: string;
  title: string;
  sub: string;
  turn?: { text: string; mine: boolean } | undefined;
  extra?: ReactNode;
  actions: ReactNode;
  testId: string;
}) {
  return (
    <section className={`panel ${styles.card}`} aria-label={props.label} data-testid={props.testId}>
      <span className={styles.icon} aria-hidden="true">
        <PieceSvg type="K" tone={0} className={styles.piece} />
      </span>
      <div className={styles.text}>
        <span className={styles.label}>{props.label}</span>
        <strong className={styles.title}>{props.title}</strong>
        <span className={styles.sub}>{props.sub}</span>
      </div>
      {props.turn && (
        <span className={`${styles.turn} ${props.turn.mine ? styles.mine : ''}`}>{props.turn.text}</span>
      )}
      {props.extra && <div className={styles.extra}>{props.extra}</div>}
      <div className={styles.actions}>{props.actions}</div>
    </section>
  );
}

/** Your online match: return to it (or reconnect), or look at the result and leave. */
export function MatchCard() {
  const kind = useSession((s) => s.kind);
  const view = useSession((s) => s.view);
  const meta = useOnline((s) => s.meta);
  const lobby = useOnline((s) => s.lobby);
  const status = useOnline((s) => s.status);
  const clock = useOnline((s) => s.clock);
  if (kind !== 'online' || !view || !meta) return null;
  // the lobby reopened for a new opponent: that match is gone
  if (lobby && (lobby.code !== meta.code || lobby.status === 'waiting')) return null;

  const opp = otherSide(meta.seat);
  const offline = status !== 'online';
  const toGame = () => go({ name: 'game', code: meta.code });

  if (view.result) {
    return (
      <Card
        testId="continue-over"
        label="Match over"
        title={resultText(view.result, meta.names)}
        sub={`vs ${meta.names[opp]} · ${modeName(view.config.mode)} · ${meta.code}`}
        actions={
          <>
            <button className="btn btn-primary" onClick={toGame}>
              See the result
            </button>
            <button className="btn btn-ghost" onClick={() => leaveLobby()}>
              Leave lobby
            </button>
          </>
        }
      />
    );
  }

  const mine = view.turn.side === meta.seat;
  return (
    <Card
      testId="continue-match"
      label="Match in progress"
      title={`vs ${meta.names[opp]}`}
      sub={`${modeName(view.config.mode)} · ${meta.code} · move ${view.turn.round}`}
      turn={{ text: mine ? 'Your move' : 'Their move', mine }}
      extra={
        offline ? (
          <p className={styles.lost}>Connection lost. Your seat is held for 2 minutes.</p>
        ) : clock && clock.side === meta.seat ? (
          <p className={styles.note}>
            Your clock is running{' '}
            <Clock msLeft={clock.msLeft} receivedAt={clock.receivedAt} kind={clock.kind} />
          </p>
        ) : undefined
      }
      actions={
        <button
          className="btn btn-primary"
          onClick={() => {
            if (offline) reconnectToMatch();
            toGame();
          }}
        >
          {offline ? 'Reconnect to match' : 'Return to match'}
        </button>
      }
    />
  );
}

/** A lobby you are still in, waiting for its game. */
function LobbyCard() {
  const lobby = useOnline((s) => s.lobby);
  if (!lobby || lobby.status !== 'waiting') return null;
  const other = lobby.players.find((p) => p.id !== lobby.you);
  return (
    <Card
      testId="continue-lobby"
      label="Your lobby"
      title={`Lobby ${lobby.code}`}
      sub={`${other ? `${other.name} is here` : 'Waiting for an opponent'} · ${modeName(lobby.settings.mode)}`}
      actions={
        <>
          <button className="btn btn-primary" onClick={() => go({ name: 'lobby', code: lobby.code })}>
            Back to lobby
          </button>
          <button className="btn btn-ghost" onClick={() => leaveLobby()}>
            Leave
          </button>
        </>
      }
    />
  );
}

/** A bot or pass & play game on this device, paused while you are away from it. */
function LocalCard() {
  const kind = useSession((s) => s.kind);
  const view = useSession((s) => s.view);
  const bot = useSession((s) => s.bot);
  const names = useSession((s) => s.names);
  const [ending, setEnding] = useState(false);
  if ((kind !== 'bot' && kind !== 'local') || !view || view.result) return null;

  const vsBot = kind === 'bot' && bot;
  const side = view.turn.side;
  const turn = vsBot
    ? { text: side === bot.side ? "Bot's move" : 'Your move', mine: side !== bot.side }
    : { text: `${names[side]} to move`, mine: true };
  return (
    <>
      <Card
        testId="continue-local"
        label="Game paused"
        title={vsBot ? `vs ${botLevel(bot.level).name} bot` : 'Pass & play'}
        sub={`${modeName(view.config.mode)} · move ${view.turn.round}`}
        turn={turn}
        actions={
          <>
            <button className="btn btn-primary" onClick={() => go({ name: vsBot ? 'bot' : 'local' })}>
              Resume
            </button>
            <button className="btn btn-ghost" onClick={() => setEnding(true)}>
              End game
            </button>
          </>
        }
      />
      <Confirm
        open={ending}
        title="End this game?"
        body="It is gone for good: there is no result and no way back to it."
        confirm="End game"
        danger
        onConfirm={() => endSession()}
        onClose={() => setEnding(false)}
      />
    </>
  );
}

/**
 * One game at a time: starting anything new while you are still in a lobby first takes you out
 * of it, after asking (a running match is resigned). `guard(start)` wraps the start action;
 * render `dialog` once.
 */
export function useOneGame(): { guard: (start: () => void) => () => void; dialog: ReactNode } {
  const lobby = useOnline((s) => s.lobby);
  const matchOn = useOnline((s) => !!s.meta) && lobby?.status === 'playing';
  const [pending, setPending] = useState<null | (() => void)>(null);
  const guard = (start: () => void) => () => {
    if (useOnline.getState().lobby) setPending(() => start);
    else start();
  };
  const dialog = (
    <Confirm
      open={!!pending}
      title={matchOn ? 'Resign your online match?' : `Leave lobby ${lobby?.code ?? ''}?`}
      body={
        matchOn
          ? 'You play one game at a time: this resigns the match you are in.'
          : 'You play one game at a time: this takes you out of your lobby.'
      }
      confirm={matchOn ? 'Resign and go' : 'Leave and go'}
      danger={matchOn}
      onConfirm={() => {
        const start = pending;
        leaveLobby();
        start?.();
      }}
      onClose={() => setPending(null)}
    />
  );
  return { guard, dialog };
}

/** Home: every game you can go back to. */
export function Continue() {
  return (
    <>
      <MatchCard />
      <LobbyCard />
      <LocalCard />
    </>
  );
}
