import { useState } from 'react';
import { BOT_LEVELS, MODES, botLevel, makeConfig, type BotLevelId, type ModeId } from '@cg/shared';
import { go } from '../app/router';
import { useSettings } from '../app/settings';
import { startLocalGame } from '../app/game';
import { startBotGame, type BotColor } from '../bot/driver';
import { PieceSvg } from '../board/PieceSvg';
import { PixelIcon } from '../cards/pixel/PixelIcon';
import { loadJson, loadString, saveJson } from '../app/storage';
import { useOnline } from '../net/online';
import { Continue, useOneGame } from './Continue';
import { HOWTO_SEEN_KEY } from './HowTo';
import page from './Page.module.css';
import styles from './Home.module.css';

/** Remembered choices for games on this device. */
const OFFLINE_KEY = 'cg.offline';
interface OfflinePrefs {
  level: BotLevelId;
  color: BotColor;
  botMode: ModeId;
  localMode: ModeId;
  mythic: boolean;
}
const OFFLINE_DEFAULTS: OfflinePrefs = {
  level: 'club',
  color: 'white',
  botMode: 'normal',
  localMode: 'normal',
  mythic: true,
};

function Seg<T extends string>(props: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  return (
    <div className={page.seg} role="radiogroup" aria-label={props.label}>
      {props.options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={props.value === v} onClick={() => props.onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function MythicSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className={page.field}>
      <span>
        Mythic cards<small>Parry Terry, Bounce Back and No Limits: about one pull in 15 games.</small>
      </span>
      <button
        className={page.switch}
        role="switch"
        aria-checked={on}
        aria-label="Mythic cards"
        onClick={() => onChange(!on)}
      />
    </div>
  );
}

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
  const [prefs, setPrefs] = useState<OfflinePrefs>(() => {
    const p = loadJson<OfflinePrefs>(OFFLINE_KEY, OFFLINE_DEFAULTS);
    // stored values from another version fall back to the defaults
    const mode = (m: ModeId) => (MODES.some((x) => x.id === m) ? m : 'normal');
    return { ...p, level: botLevel(p.level).id, botMode: mode(p.botMode), localMode: mode(p.localMode) };
  });
  const set = (patch: Partial<OfflinePrefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch };
      saveJson(OFFLINE_KEY, next);
      return next;
    });
  const [newHere] = useState(() => loadString(HOWTO_SEEN_KEY) === null);
  const level = botLevel(prefs.level);
  const localMode = prefs.localMode;
  const lobby = useOnline((s) => s.lobby);
  const { guard, dialog } = useOneGame();

  const config = (mode: ModeId) => makeConfig(mode, prefs.mythic ? {} : { disableMythic: true });
  const startLocal = guard(() => {
    startLocalGame(config(localMode), ['White', 'Black']);
    go({ name: 'local' });
  });
  const startBot = guard(() => {
    startBotGame(config(prefs.botMode), prefs.level, prefs.color);
    go({ name: 'bot' });
  });
  const create = guard(() => onCreateLobby?.());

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

      <Continue />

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
          <button className="btn btn-primary" disabled={!online} onClick={create}>
            Create lobby
          </button>
        </div>
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            const c = code.trim().toUpperCase();
            if (c.length < 4) return;
            if (lobby?.code === c) go({ name: lobby.status === 'waiting' ? 'lobby' : 'game', code: c });
            else guard(() => onJoinLobby?.(c))();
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

      <section className={`panel ${styles.card}`} aria-labelledby="bot-h">
        <h2 id="bot-h" className={styles.h2}>
          Play vs bot
        </h2>
        <div className={styles.levels} role="radiogroup" aria-label="Bot difficulty">
          {BOT_LEVELS.map((l) => (
            <button
              key={l.id}
              role="radio"
              aria-checked={prefs.level === l.id}
              className={`${styles.level} ${prefs.level === l.id ? styles.modeOn : ''}`}
              onClick={() => set({ level: l.id })}
            >
              <strong>{l.name}</strong>
              <span>≈ {l.elo}</span>
            </button>
          ))}
        </div>
        <p className={styles.muted}>{level.blurb}</p>
        <div className={page.field}>
          <span>You play</span>
          <Seg<BotColor>
            label="Your colour"
            value={prefs.color}
            options={[
              ['white', 'White'],
              ['random', 'Random'],
              ['black', 'Black'],
            ]}
            onChange={(color) => set({ color })}
          />
        </div>
        <div className={page.field}>
          <span>Mode</span>
          <Seg<ModeId>
            label="Bot game mode"
            value={prefs.botMode}
            options={MODES.map((m) => [m.id, m.name] as const)}
            onChange={(botMode) => set({ botMode })}
          />
        </div>
        {prefs.botMode !== 'pure' && (
          <MythicSwitch on={prefs.mythic} onChange={(mythic) => set({ mythic })} />
        )}
        <button className="btn btn-primary" onClick={startBot}>
          Play vs bot
        </button>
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
              onClick={() => set({ localMode: m.id })}
            >
              <strong>{m.name}</strong>
              <span>{m.blurb}</span>
            </button>
          ))}
        </div>
        {localMode !== 'pure' && <MythicSwitch on={prefs.mythic} onChange={(mythic) => set({ mythic })} />}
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

      {dialog}
    </div>
  );
}
