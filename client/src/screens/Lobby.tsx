import { useState } from 'react';
import { MODES, type LobbySettings } from '@cg/shared';
import { leaveLobby, setLobbySettings, setReady, startLobbyGame, useOnline } from '../net/online';
import { useSession } from '../app/game';
import { go } from '../app/router';
import { BackButton } from './BackButton';
import { MatchCard } from './Continue';
import page from './Page.module.css';
import styles from './Lobby.module.css';

function Seg<T extends string | number>(props: {
  label: string;
  value: T;
  options: [T, string][];
  disabled: boolean;
  onChange: (v: T) => void;
}) {
  return (
    <div className={page.seg} role="radiogroup" aria-label={props.label}>
      {props.options.map(([v, l]) => (
        <button
          key={String(v)}
          role="radio"
          aria-checked={props.value === v}
          disabled={props.disabled && props.value !== v}
          onClick={() => !props.disabled && props.onChange(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function LobbyScreen({ code }: { code: string }) {
  const lobby = useOnline((s) => s.lobby);
  const status = useOnline((s) => s.status);
  const error = useOnline((s) => s.error);
  const meta = useOnline((s) => s.meta);
  const hasView = useSession((s) => s.kind === 'online' && !!s.view);
  const [copied, setCopied] = useState(false);

  if (!lobby || lobby.code !== code) {
    return (
      <div className={page.root}>
        <div className={page.head}>
          <BackButton />
          <h1>Lobby {code}</h1>
        </div>
        <section className={`panel ${page.section}`}>
          <p className={styles.muted}>{status === 'online' ? 'Joining…' : 'Connecting…'}</p>
        </section>
      </div>
    );
  }

  const me = lobby.players.find((p) => p.id === lobby.you);
  const isHost = !!me?.host;
  const opponent = lobby.players.find((p) => p.id !== lobby.you);
  const canStart = isHost && lobby.players.length === 2 && lobby.players.every((p) => p.ready);
  const link = `${window.location.origin}/?join=${lobby.code}`;
  const set = (patch: Partial<LobbySettings>) => setLobbySettings(patch);
  const cards = lobby.settings.mode !== 'pure';
  const blitz = lobby.settings.mode === 'blitz';
  // The back arrow from a match lands here: its way back comes first, and the lobby's own
  // controls (ready, start, settings) wait until the lobby is open again.
  const waiting = lobby.status === 'waiting';
  const hasMatch = hasView && meta?.code === lobby.code;

  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'Chaos Gambit',
          text: `Join my Chaos Gambit game: ${lobby.code}`,
          url: link,
        });
        return;
      }
    } catch {
      /* cancelled */
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div className={page.root}>
      <div className={page.head}>
        <BackButton
          to={() => {
            // a running match is never resigned by the back button: Home offers the way back
            if (lobby.status !== 'playing') leaveLobby();
            go({ name: 'home' });
          }}
        />
        <h1>Lobby</h1>
      </div>

      {!waiting && hasMatch && <MatchCard />}
      {!waiting && !hasMatch && (
        <section className={`panel ${page.section}`}>
          <p className={styles.muted}>
            {lobby.status === 'playing' ? 'Your match is on.' : 'The match is over.'}
          </p>
          <button className="btn btn-primary" onClick={() => go({ name: 'game', code: lobby.code })}>
            {lobby.status === 'playing' ? 'Back to the match' : 'See the result'}
          </button>
        </section>
      )}

      {waiting && (
        <section className={`panel ${styles.codeCard}`}>
          <div className={styles.codeLabel}>Lobby code</div>
          <div className={styles.code} aria-label={`Lobby code ${lobby.code.split('').join(' ')}`}>
            {lobby.code}
          </div>
          <div className={styles.shareRow}>
            <button className="btn" onClick={share}>
              {copied ? 'Link copied!' : 'Share invite link'}
            </button>
          </div>
          <div className={styles.link}>{link}</div>
        </section>
      )}

      <section className={`panel ${page.section}`} aria-label="Players">
        <h2>Players</h2>
        {lobby.players.map((p) => (
          <div key={p.id} className={styles.player}>
            <span
              className={`${styles.conn} ${p.connected ? styles.on : styles.off}`}
              title={p.connected ? 'Connected' : 'Offline'}
            />
            <span className={styles.pname}>
              {p.name}
              {p.id === lobby.you && <em> (you)</em>}
            </span>
            {p.host && <span className="chip">host</span>}
            {waiting && (
              <span className={`chip ${p.ready ? styles.ready : ''}`}>{p.ready ? 'Ready' : 'Not ready'}</span>
            )}
          </div>
        ))}
        {!opponent && <div className={styles.waiting}>Waiting for an opponent… share the code or link.</div>}
      </section>

      {waiting && (
        <section className={`panel ${page.section}`} aria-label="Game settings">
          <h2>Settings {isHost ? '' : '(host decides)'}</h2>
          <div className={page.field}>
            <span>Mode</span>
            <Seg
              label="Mode"
              value={lobby.settings.mode}
              disabled={!isHost}
              options={MODES.map((m) => [m.id, m.name])}
              onChange={(mode) => set({ mode })}
            />
          </div>
          <div className={page.field}>
            <span>Host plays</span>
            <Seg
              label="Host colour"
              value={lobby.settings.color}
              disabled={!isHost}
              options={[
                ['random', 'Random'],
                ['white', 'White'],
                ['black', 'Black'],
              ]}
              onChange={(color) => set({ color })}
            />
          </div>
          <div className={page.field}>
            <span>
              Move timer
              <small>{blitz ? 'Blitz always gives 30 s per move.' : 'Paused while the wheel spins.'}</small>
            </span>
            <Seg<number>
              label="Move timer"
              value={lobby.settings.timer}
              disabled={!isHost || blitz}
              options={[
                [0, 'Off'],
                [30, '30 s'],
                [60, '60 s'],
                [120, '120 s'],
              ]}
              onChange={(timer) => set({ timer: timer as LobbySettings['timer'] })}
            />
          </div>
          {cards && (
            <div className={page.field}>
              <span>
                Casual: no Legendaries<small>The wheel never lands on Legendary.</small>
              </span>
              <button
                className={page.switch}
                role="switch"
                aria-checked={lobby.settings.disableLegendary}
                aria-label="Disable Legendary cards"
                disabled={!isHost}
                onClick={() => set({ disableLegendary: !lobby.settings.disableLegendary })}
              />
            </div>
          )}
          {cards && (
            <div className={page.field}>
              <span>
                Mythic cards<small>Parry Terry, Bounce Back and No Limits: about one pull in 15 games.</small>
              </span>
              <button
                className={page.switch}
                role="switch"
                aria-checked={!lobby.settings.disableMythic}
                aria-label="Mythic cards"
                disabled={!isHost}
                onClick={() => set({ disableMythic: !lobby.settings.disableMythic })}
              />
            </div>
          )}
          <div className={page.field}>
            <span>
              Public lobby<small>Listed on the home screen.</small>
            </span>
            <button
              className={page.switch}
              role="switch"
              aria-checked={lobby.settings.public}
              aria-label="Public lobby"
              disabled={!isHost}
              onClick={() => set({ public: !lobby.settings.public })}
            />
          </div>
        </section>
      )}

      {error && <div className={styles.error}>{error}</div>}

      {waiting && (
        <div className={styles.actions}>
          <button className={`btn ${me?.ready ? '' : 'btn-primary'}`} onClick={() => setReady(!me?.ready)}>
            {me?.ready ? 'Not ready' : "I'm ready"}
          </button>
          {isHost && (
            <button className="btn btn-primary" disabled={!canStart} onClick={startLobbyGame}>
              Start game
            </button>
          )}
        </div>
      )}
      {waiting && isHost && !canStart && lobby.players.length === 2 && (
        <p className={styles.muted}>The game can start when both players are ready.</p>
      )}
    </div>
  );
}
