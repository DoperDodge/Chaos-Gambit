import { useEffect, useState, type ReactNode } from 'react';
import { EMOTES, MODES, type Side } from '@cg/shared';
import { GameScreen } from './Game';
import { Clock } from '../game/Clock';
import { leaveLobby, reconnectToMatch, requestRematch, sendEmote, useOnline } from '../net/online';
import { useSession } from '../app/game';
import { go } from '../app/router';
import styles from './OnlineGame.module.css';

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

export function OnlineGameScreen({ code }: { code: string }) {
  const kind = useSession((s) => s.kind);
  const view = useSession((s) => s.view);
  const meta = useOnline((s) => s.meta);
  const clock = useOnline((s) => s.clock);
  const gone = useOnline((s) => s.opponentGone);
  const status = useOnline((s) => s.status);
  const emote = useOnline((s) => s.emote);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const now = useNow(500);

  if (kind !== 'online' || !view || !meta || meta.code !== code) {
    return <div className={styles.wait}>{status === 'online' ? 'Joining game…' : 'Connecting…'}</div>;
  }

  const mode = MODES.find((m) => m.id === view.config.mode)?.name ?? 'Normal';
  const opp: Side = meta.seat === 0 ? 1 : 0;
  let statusLine: ReactNode;
  if (status !== 'online')
    statusLine = (
      <>
        Connection lost ·{' '}
        <button className={styles.reconnect} onClick={reconnectToMatch}>
          Reconnect
        </button>
      </>
    );
  else if (gone)
    statusLine = `Opponent disconnected — ${Math.max(0, Math.ceil((gone.until - now) / 1000))} s until forfeit`;

  const votes = meta.rematchVotes;
  const overNote =
    votes.length === 0
      ? undefined
      : votes.includes(meta.seat)
        ? 'Waiting for your opponent to accept the rematch…'
        : `${meta.names[opp]} wants a rematch!`;

  const showEmote = emote && now - emote.at < 2600 ? emote : null;

  return (
    <>
      <GameScreen
        title={`Online · ${mode} · ${code}`}
        status={statusLine}
        onLeave={() => {
          // A finished game: leave the lobby. A running one keeps going (Home offers the way back).
          if (view.result) leaveLobby();
          go({ name: 'home' });
        }}
        leaveBody={
          view.result
            ? 'You leave the lobby too.'
            : 'The match keeps running: come back from the home screen or the lobby. Your clock keeps going while you are away.'
        }
        {...(status !== 'online' ? { onReconnect: reconnectToMatch } : {})}
        onRematch={() => requestRematch()}
        overNote={overNote}
        panelRight={(side) => (
          <>
            {showEmote && showEmote.side === side && (
              <span className={styles.bubble} aria-live="polite">
                {EMOTES[showEmote.emote]}
              </span>
            )}
            {clock && clock.side === side && (
              <Clock msLeft={clock.msLeft} receivedAt={clock.receivedAt} kind={clock.kind} />
            )}
            {/* in my own bar, so it never costs the board a row on small phones */}
            {side === meta.seat && (
              <button
                className={`btn btn-ghost btn-icon ${styles.emoteBtn}`}
                aria-label="Emotes"
                aria-expanded={emoteOpen}
                onClick={() => setEmoteOpen((o) => !o)}
              >
                😊
              </button>
            )}
          </>
        )}
      />
      {emoteOpen && (
        <>
          <div className={styles.scrim} onClick={() => setEmoteOpen(false)} aria-hidden="true" />
          <div className={styles.emotes} role="group" aria-label="Send an emote">
            {EMOTES.map((e, i) => (
              <button
                key={e}
                className={`btn btn-ghost ${styles.emote}`}
                aria-label={`Send ${e}`}
                onClick={() => {
                  sendEmote(i);
                  setEmoteOpen(false);
                }}
              >
                {e}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
