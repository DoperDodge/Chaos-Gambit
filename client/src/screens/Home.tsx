import { useState } from 'react';
import { MODES, makeConfig, type ModeId } from '@cg/shared';
import { go } from '../app/router';
import { useSettings } from '../app/settings';
import { startLocalGame } from '../app/game';
import { PieceSvg } from '../board/PieceSvg';
import { PixelIcon } from '../cards/pixel/PixelIcon';
import { loadString } from '../app/storage';
import { HOWTO_SEEN_KEY } from './HowTo';
import styles from './Home.module.css';

export interface HomeProps {
  onCreateLobby?: () => void;
  onJoinLobby?: (code: string) => void;
  online?: boolean;
  publicList?: React.ReactNode;
  notice?: string | null;
}

export function Home({ onCreateLobby, onJoinLobby, online = true, publicList, notice }: HomeProps) {
  const name = useSettings((s) => s.name);
  const setSetting = useSettings((s) => s.set);
  const [code, setCode] = useState('');
  const [localMode, setLocalMode] = useState<ModeId>('normal');
  const [newHere] = useState(() => loadString(HOWTO_SEEN_KEY) === null);

  const startLocal = () => {
    startLocalGame(makeConfig(localMode), ['White', 'Black']);
    go({ name: 'local' });
  };

  return (
    <div className={styles.root}>
      <header className={styles.hero}>
        <div className={styles.emblem} aria-hidden="true">
          <PieceSvg type="N" tone={0} className={styles.emblemPiece} />
          <span className={styles.spark} />
        </div>
        <h1 className={styles.logo}>
          <span>Chaos</span> <span>Gambit</span>
        </h1>
        <p className={styles.tag}>Chess, but each player carries up to three cards that bend the rules.</p>
      </header>

      {newHere && (
        <button className={`panel ${styles.newHere}`} onClick={() => go({ name: 'howto' })}>
          <PixelIcon icon="scroll" size={30} />
          <span>
            <strong>New here?</strong> Learn to play in 60 seconds.
          </span>
          <span className={styles.chev} aria-hidden="true">
            ›
          </span>
        </button>
      )}

      {notice && (
        <div className={styles.notice} role="status">
          {notice}
        </div>
      )}

      <section className={`panel ${styles.card}`} aria-labelledby="online-h">
        <h2 id="online-h" className={styles.h2}>
          Play online
        </h2>
        <label className={styles.label}>
          Display name
          <input
            type="text"
            value={name}
            maxLength={20}
            placeholder="Your name"
            onChange={(e) => setSetting('name', e.target.value)}
            autoComplete="nickname"
          />
        </label>
        <div className={styles.row}>
          <button className="btn btn-primary" disabled={!online} onClick={onCreateLobby}>
            Create lobby
          </button>
        </div>
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim().length >= 4) onJoinLobby?.(code.trim().toUpperCase());
          }}
        >
          <input
            type="text"
            value={code}
            maxLength={5}
            placeholder="Lobby code"
            aria-label="Lobby code"
            className={styles.code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
          />
          <button className="btn" type="submit" disabled={!online || code.length < 5}>
            Join
          </button>
        </form>
        {publicList}
      </section>

      <section className={`panel ${styles.card}`} aria-labelledby="local-h">
        <h2 id="local-h" className={styles.h2}>
          Pass &amp; play
        </h2>
        <p className={styles.muted}>Two players, one device.</p>
        <div className={styles.modes} role="radiogroup" aria-label="Mode">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={localMode === m.id}
              className={`${styles.mode} ${localMode === m.id ? styles.modeOn : ''}`}
              onClick={() => setLocalMode(m.id)}
            >
              <strong>{m.name}</strong>
              <span>{m.blurb}</span>
            </button>
          ))}
        </div>
        <button className="btn btn-primary" onClick={startLocal}>
          Start local game
        </button>
      </section>

      <nav className={styles.links} aria-label="More">
        <button className="btn" onClick={() => go({ name: 'howto' })}>
          How to play
        </button>
        <button className="btn" onClick={() => go({ name: 'codex' })}>
          Codex
        </button>
        <button className="btn" onClick={() => go({ name: 'settings' })}>
          Settings
        </button>
        <button className="btn" onClick={() => go({ name: 'credits' })}>
          Credits
        </button>
        <button className="btn btn-ghost" onClick={() => go({ name: 'sandbox' })}>
          Sandbox (dev)
        </button>
      </nav>
    </div>
  );
}
