import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { type PlayerView, type PromoType, type Side } from '@cg/shared';
import { Board } from '../board/Board';
import { useDisplay, skipAnimations } from '../fx/director';
import { useSession } from '../app/game';
import { useSettings } from '../app/settings';
import { computeLayout, useViewport } from '../app/layout';
import { PlayerPanel } from '../game/PlayerPanel';
import { MoveLog } from '../game/MoveLog';
import { GameMenu } from '../game/GameMenu';
import { GameOverOverlay } from '../game/GameOver';
import styles from './Game.module.css';

export interface GameScreenProps {
  /** Extra controls shown in the menu (e.g. rematch for online). */
  onLeave: () => void;
  onRematch?: () => void;
  onOfferDraw?: () => void;
  title: string;
  /** Status line under the title (e.g. "Opponent disconnected (87 s)"). */
  status?: ReactNode;
  /** Extra content on a player's panel (clock, emote bubble). */
  panelRight?: (side: Side) => ReactNode;
  /** Extra content under the board area (emote bar). */
  footer?: ReactNode;
  /** Extra line in the game-over card (rematch votes). */
  overNote?: ReactNode;
}

export function GameScreen({
  onLeave,
  onRematch,
  title,
  status,
  panelRight,
  footer,
  overNote,
}: GameScreenProps) {
  const vp = useViewport();
  const session = useSession();
  const display = useDisplay();
  const autoFlip = useSettings((s) => s.autoFlipLocal);
  const [flipped, setFlipped] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [overlayHidden, setOverlayHidden] = useState(false);

  const target = session.view;
  const shown = display.view ?? target;
  const cards = !!target?.config.cards;
  const layout = computeLayout(vp.w, vp.h, cards);

  const me: Side = target?.me ?? 0;
  const baseOrientation: Side = session.kind === 'local' ? (autoFlip ? (shown?.me ?? 0) : 0) : me;
  const orientation: Side = (flipped ? (baseOrientation === 0 ? 1 : 0) : baseOrientation) as Side;
  const bottom = orientation;
  const top: Side = bottom === 0 ? 1 : 0;

  // Input follows the authoritative view, but only once the animation queue is idle.
  const interactive = !!target && !display.busy && !target.result;
  const legal = useMemo(
    () => (interactive && target ? target.legal.filter((m) => m.board === 0) : []),
    [interactive, target],
  );

  const onMove = useCallback(
    (from: number, to: number, promo?: PromoType) => {
      session.send({ t: 'MOVE', from, to, ...(promo ? { promo } : {}) });
    },
    [session],
  );

  if (!shown || !target) return <div className={styles.loading}>Loading game…</div>;

  const pieces = shown.pieces.filter((p) => p.board === 0);
  const checkSq = kingSquare(shown, shown.turn.inCheck);
  const lastMove = shown.turn.lastMove && shown.turn.lastMove.board === 0 ? shown.turn.lastMove : null;
  const names = session.names;

  const board = (
    <div className={styles.boardWrap} onPointerDownCapture={() => display.busy && skipAnimations()}>
      <Board
        w={shown.boards[0]!.w}
        h={shown.boards[0]!.h}
        pieces={pieces}
        orientation={orientation}
        legal={legal}
        lastMove={lastMove}
        checkSq={checkSq}
        onMove={onMove}
        dying={display.dying}
        snap={display.snap}
        size={layout.board}
        label={`Chess board, ${names[0]} (white) vs ${names[1]} (black)`}
      />
    </div>
  );

  const topPanel = (
    <PlayerPanel
      view={shown}
      side={top}
      name={names[top]}
      compact={layout.mode !== 'wide'}
      right={panelRight?.(top)}
    />
  );
  const bottomPanel = (
    <PlayerPanel
      view={shown}
      side={bottom}
      name={names[bottom]}
      compact={layout.mode !== 'wide'}
      right={panelRight?.(bottom)}
    />
  );
  const turnText = target.result
    ? 'Game over'
    : `${names[target.turn.side]} to move${target.turn.inCheck !== null ? ' — check!' : ''}`;

  const menuButton = (
    <button className="btn btn-ghost btn-icon" aria-label="Game menu" onClick={() => setMenuOpen(true)}>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    </button>
  );

  const topBar = (
    <header className={styles.topbar}>
      {menuButton}
      <div className={styles.titleBox}>
        <div className={styles.title}>{title}</div>
        <div className={styles.sub} aria-live="polite">
          {status ?? turnText}
        </div>
      </div>
      <button
        className="btn btn-ghost btn-icon"
        aria-label="Flip board"
        onClick={() => setFlipped((f) => !f)}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M7 4v13m0 0-3-3m3 3 3-3M17 20V7m0 0-3 3m3-3 3 3"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </header>
  );

  let body: ReactNode;
  if (layout.mode === 'wide') {
    body = (
      <div className={styles.wide} style={{ gridTemplateColumns: `${layout.railL}px 1fr ${layout.railR}px` }}>
        <aside className={styles.rail}>
          {topPanel}
          <MoveLog entries={session.log} names={names} />
        </aside>
        <main className={styles.center}>{board}</main>
        <aside className={styles.rail}>
          {bottomPanel}
          <div className={styles.placeholder}>
            {cards ? 'Your cards appear here.' : 'Pure chess: no cards in this game.'}
          </div>
          {footer}
        </aside>
      </div>
    );
  } else if (layout.mode === 'landscape') {
    body = (
      <div className={styles.landscape}>
        <main className={styles.center}>{board}</main>
        <aside className={styles.side}>
          <div className={styles.sideTop}>
            {menuButton}
            <div className={styles.titleBox}>
              <div className={styles.title}>{title}</div>
              <div className={styles.sub}>{status ?? turnText}</div>
            </div>
          </div>
          {topPanel}
          <div className={styles.flex} />
          {footer}
          {bottomPanel}
        </aside>
      </div>
    );
  } else {
    body = (
      <div className={layout.mode === 'tablet' ? styles.tablet : styles.phone}>
        {topPanel}
        <main className={styles.center}>{board}</main>
        {bottomPanel}
        {cards && <div className={styles.tray}>Your cards appear here.</div>}
        {footer}
      </div>
    );
  }

  return (
    <div className={styles.root} data-mode={layout.mode}>
      {layout.mode !== 'landscape' && topBar}
      {body}
      <GameMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        canDraw={session.kind === 'online' && !target.result}
        canResign={!target.result}
        onResign={() => session.send({ t: 'RESIGN' })}
        onOfferDraw={() => session.send({ t: 'OFFER_DRAW' })}
        onFlip={() => setFlipped((f) => !f)}
        onShowLog={layout.mode === 'wide' ? undefined : () => setLogOpen(true)}
        onLeave={onLeave}
      />
      {logOpen && (
        <LogSheet onClose={() => setLogOpen(false)}>
          <MoveLog entries={session.log} names={names} />
        </LogSheet>
      )}
      {target.result && !display.busy && !overlayHidden && (
        <GameOverOverlay
          view={target}
          names={names}
          onRematch={onRematch}
          onLeave={onLeave}
          onHide={() => setOverlayHidden(true)}
          neutral={session.kind !== 'online'}
          note={overNote}
        />
      )}
      {target.drawOffer !== null &&
        target.drawOffer !== target.me &&
        !target.result &&
        session.kind === 'online' && (
          <div className={styles.toast} role="alert">
            <span>{names[target.drawOffer]} offers a draw</span>
            <button className="btn" onClick={() => session.send({ t: 'DECLINE_DRAW' })}>
              Decline
            </button>
            <button className="btn btn-primary" onClick={() => session.send({ t: 'ACCEPT_DRAW' })}>
              Accept
            </button>
          </div>
        )}
      {session.error && (
        <div className={styles.error} role="alert" onClick={() => session.clearError()}>
          {session.error}
        </div>
      )}
    </div>
  );
}

function LogSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <div className={styles.logSheet} onClick={onClose}>
      <div className={styles.logSheetBody} onClick={(e) => e.stopPropagation()}>
        {children}
        <button className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

export function kingSquare(view: PlayerView, side: Side | null): number | null {
  if (side === null) return null;
  const k = view.pieces.find((p) => p.board === 0 && p.type === 'K' && p.color === side);
  return k ? k.sq : null;
}
