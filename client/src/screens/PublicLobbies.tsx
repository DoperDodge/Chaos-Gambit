import { MODES } from '@cg/shared';
import { joinLobby, refreshPublicLobbies, useOnline } from '../net/online';
import styles from './PublicLobbies.module.css';

export function PublicLobbies() {
  const lobbies = useOnline((s) => s.publicLobbies);
  const status = useOnline((s) => s.status);
  if (status !== 'online') return <p className={styles.muted}>Connecting to the server…</p>;
  return (
    <div className={styles.wrap}>
      <div className={styles.head}>
        <span>Public lobbies</span>
        <button className="btn btn-ghost" onClick={refreshPublicLobbies} aria-label="Refresh public lobbies">
          ↻
        </button>
      </div>
      {lobbies.length === 0 ? (
        <p className={styles.muted}>None open right now. Create one and tick “Public”.</p>
      ) : (
        <ul className={styles.list}>
          {lobbies.map((l) => (
            <li key={l.code}>
              <button className={styles.item} onClick={() => joinLobby(l.code)}>
                <strong>{l.host}</strong>
                <span>
                  {MODES.find((m) => m.id === l.mode)?.name} · {l.timer ? `${l.timer} s` : 'no timer'}
                </span>
                <span className={styles.code}>{l.code}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
