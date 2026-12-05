import { useEffect, useMemo, useState } from 'react';
import {
  CLASS_META,
  RARITY_META,
  allCards,
  cloneState,
  makeConfig,
  spinWheel,
  type GameState,
  type Side,
  EventLog,
} from '@cg/shared';
import { GameScreen } from './Game';
import { borrowSession, returnSession, setSandboxState, startSandbox, useSession } from '../app/game';
import { pushUpdate, resetDisplay } from '../fx/director';
import { go } from '../app/router';
import { projectFor, actorOf, eventsFor } from '@cg/shared';
import { rarityColor } from '../cards/Card';
import styles from './Sandbox.module.css';
import { spriteForCard } from '../cards/pixel/iconMap';
import { PixelIcon } from '../cards/pixel/PixelIcon';

/** Developer sandbox (§10.7): two seats on one device, inject any card, undo, replay animations. */
export function SandboxScreen() {
  const kind = useSession((s) => s.kind);
  const local = useSession((s) => s.local);
  const history = useSession((s) => s.history);
  const lastEvents = useSession((s) => s.lastEvents);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(true);
  const [wheel, setWheel] = useState(false);

  // A game in progress is set aside while the sandbox has the board, and comes back after.
  useEffect(() => {
    borrowSession();
    return () => returnSession();
  }, []);
  useEffect(() => {
    if (kind !== 'sandbox') startSandbox(makeConfig('normal', { wheelEvery: 0, redrawEvery: 0 }));
  }, [kind]);

  const cards = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return allCards().filter(
      (c) => !needle || c.name.toLowerCase().includes(needle) || c.id.toLowerCase().includes(needle),
    );
  }, [q]);

  if (kind !== 'sandbox' || !local) return null;

  const mutate = (fn: (s: GameState) => void) => {
    const s = cloneState(local);
    fn(s);
    s.v++;
    setSandboxState(s);
  };
  const give = (side: Side, id: string) =>
    mutate((s) => {
      s.players[side].hand.push({ iid: s.nextId++, id, got: s.turn.seq });
    });
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    useSession.setState({ history: history.slice(0, -1) });
    setSandboxState(prev, { keepHistory: true });
  };
  const replay = () => {
    const prev = history[history.length - 1];
    if (!prev || !lastEvents.length) return;
    const viewer = (actorOf(prev) ?? prev.turn.side) as Side;
    resetDisplay(projectFor(prev, viewer));
    pushUpdate(projectFor(local, (actorOf(local) ?? local.turn.side) as Side), lastEvents);
  };
  const spin = (side: Side) => {
    const s = cloneState(local);
    const log = new EventLog();
    spinWheel({ s, log }, side, { how: 'sandbox' });
    s.v++;
    useSession.setState((st) => ({
      history: [...st.history, local],
      lastEvents: eventsFor(s, side, log.list),
    }));
    const view = projectFor(s, (actorOf(s) ?? s.turn.side) as Side);
    useSession.setState({ local: s, view });
    pushUpdate(view, eventsFor(s, side, log.list));
  };
  const toggleWheel = () => {
    setWheel(!wheel);
    mutate((s) => {
      s.config.wheelEvery = wheel ? 0 : 2;
    });
  };

  const panel = (
    <div className={styles.panel}>
      <div className={styles.row}>
        <button className="btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          🧪 Sandbox {open ? '▾' : '▸'}
        </button>
        <button className="btn" onClick={undo} disabled={!history.length}>
          ↶ Undo
        </button>
        <button className="btn" onClick={replay} disabled={!lastEvents.length}>
          ▶ Replay
        </button>
      </div>
      {open && (
        <>
          <div className={styles.row}>
            <button className="btn" onClick={() => spin(0)}>
              Spin ♔
            </button>
            <button className="btn" onClick={() => spin(1)}>
              Spin ♚
            </button>
            <button className="btn" onClick={toggleWheel}>
              Wheel: {wheel ? 'on' : 'off'}
            </button>
            <button
              className="btn"
              onClick={() => {
                useSession.setState({ kind: null });
              }}
            >
              Reset
            </button>
          </div>
          <input
            type="text"
            placeholder={`Search ${allCards().length} implemented cards…`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search cards"
          />
          <ul className={`${styles.list} scroll-y`}>
            {cards.map((c) => (
              <li key={c.id} className={styles.item}>
                <PixelIcon icon={spriteForCard(c.id, c.icon)} size={26} className={styles.icon} />
                <span className={styles.name}>
                  <strong>{c.name}</strong>
                  <small>
                    <span style={{ color: rarityColor(c.rarity) }}>{RARITY_META[c.rarity].shape}</span>{' '}
                    {CLASS_META[c.cls].name} · {c.id}
                  </small>
                </span>
                <button className="btn" aria-label={`Give ${c.name} to White`} onClick={() => give(0, c.id)}>
                  ♔
                </button>
                <button className="btn" aria-label={`Give ${c.name} to Black`} onClick={() => give(1, c.id)}>
                  ♚
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );

  return <GameScreen title="Sandbox" onLeave={() => go({ name: 'home' })} footer={panel} />;
}
