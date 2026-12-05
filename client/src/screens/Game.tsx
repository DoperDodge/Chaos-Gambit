import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PROMPTS, cardDef, type PlayerView, type PromoType, type Side } from '@cg/shared';
import { Board } from '../board/Board';
import { useDisplay, skipAnimations } from '../fx/director';
import '../fx/cardBeats';
import { BannerLayer } from '../fx/Banner';
import { CardFxLayer } from '../fx/CardFx';
import { VfxCanvas } from '../fx/VfxCanvas';
import { useSession } from '../app/game';
import { ErrorBoundary } from '../app/ErrorBoundary';
import { useSettings } from '../app/settings';
import { computeLayout, useViewport } from '../app/layout';
import { PlayerPanel } from '../game/PlayerPanel';
import { MoveLog } from '../game/MoveLog';
import { GameMenu } from '../game/GameMenu';
import { GameOverOverlay } from '../game/GameOver';
import { HandArea, LastPlayed, OpponentCards } from '../cards/HandArea';
import { CardSheet, type SheetTarget } from '../cards/CardSheet';
import { EffectsPanel } from '../cards/EffectsPanel';
import { TargetBar } from '../cards/TargetBar';
import { DashBar } from '../board/DashBar';
import { useDash } from '../board/dash';
import { WheelChoice, WheelOverlay, clearSpin } from '../cards/Wheel';
import { boardDecor, effectChips } from '../cards/overlays';
import { Sheet } from '../ui/Sheet';
import {
  currentState,
  pickForSquare,
  pickSquares,
  targetableSquares,
  useTargeting,
} from '../cards/targeting';
import styles from './Game.module.css';
import { spriteForCard } from '../cards/pixel/iconMap';
import { PixelIcon } from '../cards/pixel/PixelIcon';

export interface GameScreenProps {
  onLeave: () => void;
  onRematch?: () => void;
  title: string;
  /** Status line under the title (e.g. "Opponent disconnected (87 s)"). */
  status?: ReactNode;
  /** Extra content on a player's panel (clock, emote bubble). */
  panelRight?: (side: Side) => ReactNode;
  /** Extra content under the board area (emote bar). */
  footer?: ReactNode;
  /** Extra line in the game-over card (rematch votes). */
  overNote?: ReactNode;
  /** What "Leave game" does, for its confirmation. */
  leaveBody?: string;
  /** Online and disconnected: offer "Reconnect to match" in the menu. */
  onReconnect?: () => void;
}

export function kingSquare(view: PlayerView, side: Side | null): number | null {
  if (side === null) return null;
  const k = view.pieces.find((p) => p.board === 0 && p.type === 'K' && p.color === side);
  return k ? k.sq : null;
}

/** One-line state of the current phase, with its action buttons. */
function PhaseBar({ view, names }: { view: PlayerView; names: [string, string] }) {
  const send = useSession((s) => s.send);
  const me = view.me;
  const t = view.turn;
  if (view.result) return null;
  if (view.realm) {
    const card = cardDef(view.realm.card);
    const mine = view.realm.toMove === me;
    return (
      <div className={`${styles.phase} ${styles.realm}`} role="status">
        <span>
          {card && <PixelIcon icon={spriteForCard(card.id, card.icon)} size="1.3em" />}{' '}
          <strong>{card?.name}</strong> · {mine ? 'your move' : `${names[view.realm.toMove]} to move`} ·{' '}
          {view.realm.casterTurnsLeft} turn
          {view.realm.casterTurnsLeft === 1 ? '' : 's'} left
        </span>
      </div>
    );
  }
  if (view.prompt && view.prompt.side !== me)
    return (
      <div className={styles.phase} role="status">
        Waiting for {names[view.prompt.side]} to choose…
      </div>
    );
  if (t.side !== me) {
    if (view.players[t.side].pendingWheel.length)
      return (
        <div className={styles.phase} role="status">
          {names[t.side]} is deciding on a new card…
        </div>
      );
    return null;
  }
  if (t.lastChance)
    return (
      <div className={`${styles.phase} ${styles.danger}`} role="alert">
        <span>
          <strong>Last Chance</strong> — {t.lastChance.kind === 'mate' ? 'checkmate' : 'stalemate'} unless a
          card saves you.
        </span>
        <button className="btn btn-danger" onClick={() => send({ t: 'END_LAST_CHANCE' })}>
          Give up
        </button>
      </div>
    );
  if (t.phase === 'extra')
    return (
      <div className={`${styles.phase} ${styles.extra}`} role="status">
        <span>
          <strong>Extra move</strong>
          {t.extra[0]?.noCapture ? ' (no capture)' : ''}
          {t.extra[0]?.noCheck ? ' (no check)' : ''}
        </span>
        <button className="btn" onClick={() => send({ t: 'END_TURN' })}>
          End turn
        </button>
      </div>
    );
  return null;
}

export function GameScreen({
  onLeave,
  onRematch,
  title,
  status,
  panelRight,
  footer,
  overNote,
  leaveBody,
  onReconnect,
}: GameScreenProps) {
  const vp = useViewport();
  const session = useSession();
  const display = useDisplay();
  const tg = useTargeting();
  const autoFlip = useSettings((s) => s.autoFlipLocal);
  const [flipped, setFlipped] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [overlayHidden, setOverlayHidden] = useState(false);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const [chipHl, setChipHl] = useState<Set<number> | null>(null);
  const [effectsOpen, setEffectsOpen] = useState(false);
  // The screen's footer (preview controls, sandbox panel) is measured so the board leaves it room.
  const [footerH, setFooterH] = useState(0);
  const footerObs = useRef<ResizeObserver | null>(null);
  const footerRef = useCallback((el: HTMLDivElement | null) => {
    footerObs.current?.disconnect();
    footerObs.current = null;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setFooterH(el.offsetHeight));
    ro.observe(el);
    footerObs.current = ro;
  }, []);

  const target = session.view;
  const shown = display.view ?? target;

  // A prompt addressed to me starts the target picker automatically.
  const promptId = target?.prompt && target.prompt.side === target.me ? target.prompt.id : null;
  useEffect(() => {
    if (!target || promptId === null || tg.active) return;
    const p = target.prompt!;
    const h = PROMPTS[p.k];
    if (!h) return;
    const s = currentState(target);
    tg.start('prompt', p.id, h.card(s, p.d), h.targets(s, target.me, p.d));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptId]);
  // Leaving the main phase (turn passed, realm opened...) cancels card targeting.
  const phaseKey = target ? `${target.turn.seq}:${target.turn.phase}:${target.v}` : '';
  useEffect(() => {
    const a = useTargeting.getState().active;
    if (!a || !target) return;
    if (a.kind === 'prompt' ? !target.prompt : target.turn.phase !== 'main' || target.turn.side !== target.me)
      useTargeting.getState().cancel();
  }, [phaseKey, target]);

  const cards = !!target?.config.cards;
  const layout = computeLayout(vp.w, vp.h, cards, footer ? footerH : 0);
  const me: Side = target?.me ?? 0;
  // Online and against the bot the board shows your side; pass and play may flip each turn.
  const ownSeat = session.kind === 'online' || session.kind === 'bot';
  const baseOrientation: Side = !ownSeat ? (autoFlip ? (shown?.me ?? 0) : 0) : me;
  const orientation: Side = (flipped ? (baseOrientation === 0 ? 1 : 0) : baseOrientation) as Side;
  const bottom = orientation;
  const top: Side = bottom === 0 ? 1 : 0;

  const boardIdx = shown?.realm ? shown.realm.board : 0;
  const a = tg.active;
  const interactive = !!target && !display.busy && !target.result && !a;
  const legal = useMemo(
    () => (interactive && target ? target.legal.filter((m) => m.board === boardIdx) : []),
    [interactive, target, boardIdx],
  );

  const onMove = useCallback(
    (from: number, to: number, promo?: PromoType) => {
      if (target?.realm) session.send({ t: 'REALM_MOVE', from, to });
      else session.send({ t: 'MOVE', from, to, ...(promo ? { promo } : {}) });
    },
    [session, target?.realm],
  );

  // No Limits (M10): a finished dash goes out as one action.
  const onDash = useCallback(
    (from: number, path: number[]) => session.send({ t: 'DASH', from, path }),
    [session],
  );
  const dashing = useDash((s) => s.from !== null);

  const targetable = useMemo(
    () => (a && target && boardIdx === 0 ? targetableSquares(target, a) : null),
    [a, target, boardIdx],
  );
  const picked = useMemo(() => {
    if (!a || !target) return undefined;
    const s = currentState(target);
    const out = new Set<number>(a.partial);
    a.picks.forEach((p, i) => pickSquares(s, a.specs[i], p).forEach((q) => q >= 0 && out.add(q)));
    return out;
  }, [a, target]);
  const preview = useMemo(() => {
    if (!a || !target || tg.hover === null) return undefined;
    const p = pickForSquare(target, a, tg.hover);
    if (!p) return undefined;
    return new Set(pickSquares(currentState(target), a.specs[a.picks.length], p));
  }, [a, target, tg.hover]);

  if (!shown || !target) return <div className={styles.loading}>Loading game…</div>;

  const bw = shown.boards[boardIdx]?.w ?? 8;
  const bh = shown.boards[boardIdx]?.h ?? 8;
  const pieces = shown.pieces.filter((p) => p.board === boardIdx);
  const decor = boardDecor(shown, boardIdx, chipHl);
  const checkSq = boardIdx === 0 ? kingSquare(shown, shown.turn.inCheck) : null;
  const lastMove = shown.turn.lastMove && shown.turn.lastMove.board === boardIdx ? shown.turn.lastMove : null;
  const names = session.names;
  const boardSize =
    boardIdx === 0
      ? layout.board
      : Math.min(layout.board, Math.round((layout.board / 8) * Math.max(bw, bh) * 1.0));
  const fogged = shown.fog && boardIdx === 0 ? fogSet(shown.fog, bw * bh) : null;

  const skip = () => {
    if (display.busy) {
      skipAnimations();
      clearSpin();
    }
  };

  const board = (
    <div className={styles.boardWrap} onPointerDownCapture={skip}>
      <Board
        w={bw}
        h={bh}
        pieces={pieces}
        orientation={orientation}
        legal={legal}
        lastMove={lastMove}
        checkSq={checkSq}
        onMove={onMove}
        {...(boardIdx === 0 ? { onDash } : {})}
        targetable={targetable}
        onTarget={(sq) => tg.tapSquare(sq)}
        onHover={a ? (sq) => tg.setHover(sq) : undefined}
        {...(picked ? { picked } : {})}
        {...(preview ? { preview } : {})}
        marks={decor.marks}
        badges={decor.badges}
        dying={display.dying}
        snap={display.snap}
        fogged={fogged}
        size={boardSize}
        className={shown.realm ? styles.realmBoard : undefined}
        label={
          shown.realm
            ? `Realm board, ${cardDef(shown.realm.card)?.name}`
            : `Chess board, ${names[0]} (white) vs ${names[1]} (black)`
        }
      >
        <ErrorBoundary fallback={null} name="VFX canvas">
          <VfxCanvas board={boardIdx} w={bw} h={bh} orientation={orientation} size={boardSize} />
        </ErrorBoundary>
      </Board>
    </div>
  );

  const compactPanels = layout.mode !== 'wide';
  const oppCards = cards ? <OpponentCards view={shown} onOpen={setSheet} /> : null;
  // Your own last played card sits on your bar, like the opponent's on theirs.
  const ownLast = (side: Side) => (cards ? <LastPlayed side={side} mine onOpen={setSheet} /> : null);
  const chipCount = cards ? effectChips(shown).length : 0;
  const effectsButton =
    cards && layout.mode === 'phone' ? (
      <button
        className={`btn btn-ghost ${styles.fxBtn}`}
        onClick={() => setEffectsOpen(true)}
        aria-label={`${chipCount} active effects`}
      >
        ✦ {chipCount}
      </button>
    ) : null;
  const topPanel = (
    <PlayerPanel
      view={shown}
      side={top}
      name={names[top]}
      compact={compactPanels}
      right={panelRight?.(top)}
      extra={top === shown.me ? ownLast(top) : oppCards}
    />
  );
  const bottomPanel = (
    <PlayerPanel
      view={shown}
      side={bottom}
      name={names[bottom]}
      compact={compactPanels}
      right={
        <>
          {effectsButton}
          {panelRight?.(bottom)}
        </>
      }
      extra={bottom !== shown.me ? oppCards : ownLast(bottom)}
    />
  );
  const handInteractive =
    !display.busy && !target.result && target.turn.side === target.me && target.turn.phase === 'main' && !a;
  const hand = cards ? (
    <HandArea
      view={shown}
      compact={layout.mode !== 'wide'}
      onOpen={setSheet}
      interactive={handInteractive}
      onRedraw={() => session.send({ t: 'REDRAW' })}
    />
  ) : null;
  const effects = cards ? (
    <EffectsPanel
      view={shown}
      names={names}
      compact={layout.mode !== 'wide'}
      onHighlight={(sqs) => setChipHl(sqs ? new Set(sqs) : null)}
    />
  ) : null;
  const phaseBar = <PhaseBar view={target} names={names} />;
  const dashBar =
    !a && dashing && boardIdx === 0 ? <DashBar view={target} legal={legal} onGo={onDash} /> : null;
  const targetBar = a ? <TargetBar view={target} /> : dashBar;
  const turnText = target.result
    ? 'Game over'
    : target.realm
      ? `${cardDef(target.realm.card)?.name ?? 'Realm'} — ${names[target.realm.toMove]} to move`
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

  const footerEl = footer ? (
    <div ref={footerRef} className={styles.footer}>
      {footer}
    </div>
  ) : null;

  let body: ReactNode;
  if (layout.mode === 'wide') {
    body = (
      <div className={styles.wide} style={{ gridTemplateColumns: `${layout.railL}px 1fr ${layout.railR}px` }}>
        <aside className={styles.rail}>
          {topPanel}
          <MoveLog entries={session.log} names={names} />
        </aside>
        <main className={styles.center}>{board}</main>
        <aside className={`${styles.rail} scroll-y`}>
          {bottomPanel}
          {phaseBar}
          {targetBar}
          {hand ?? <div className={styles.placeholder}>Pure chess: no cards in this game.</div>}
          {effects}
          {footerEl}
        </aside>
      </div>
    );
  } else if (layout.mode === 'landscape') {
    body = (
      <div className={styles.landscape}>
        <main className={styles.center}>{board}</main>
        <aside className={`${styles.side} scroll-y`}>
          <div className={styles.sideTop}>
            {menuButton}
            <div className={styles.titleBox}>
              <div className={styles.title}>{title}</div>
              <div className={styles.sub}>{status ?? turnText}</div>
            </div>
          </div>
          {topPanel}
          {phaseBar}
          {targetBar}
          {hand}
          {effects}
          {footerEl}
          {bottomPanel}
        </aside>
      </div>
    );
  } else if (layout.mode === 'tablet') {
    body = (
      <div className={styles.tablet}>
        {topPanel}
        <main className={styles.center}>{board}</main>
        {bottomPanel}
        {phaseBar}
        {targetBar ?? hand}
        {!targetBar && effects}
        {footerEl}
      </div>
    );
  } else {
    body = (
      <div className={styles.phone}>
        {topPanel}
        <main className={styles.center}>{board}</main>
        {bottomPanel}
        <div className={styles.tray}>{targetBar ?? hand}</div>
        {footerEl}
        <div className={styles.floatPhase}>{!targetBar && phaseBar}</div>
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
        canDraw={(session.kind === 'online' || session.kind === 'bot') && !target.result}
        canResign={!target.result}
        onResign={() => session.send({ t: 'RESIGN' })}
        onOfferDraw={() => session.send({ t: 'OFFER_DRAW' })}
        onFlip={() => setFlipped((f) => !f)}
        onShowLog={layout.mode === 'wide' ? undefined : () => setLogOpen(true)}
        onLeave={onLeave}
        {...(leaveBody ? { leaveBody } : {})}
        {...(onReconnect ? { onReconnect } : {})}
      />
      <CardSheet view={target} target={sheet} onClose={() => setSheet(null)} />
      <Sheet open={effectsOpen} onClose={() => setEffectsOpen(false)} title="Active effects">
        <EffectsPanel
          view={shown}
          names={names}
          onHighlight={(sqs) => {
            setChipHl(sqs ? new Set(sqs) : null);
            if (sqs) setEffectsOpen(false);
          }}
        />
      </Sheet>
      <ErrorBoundary fallback={null} name="card animations">
        <CardFxLayer />
      </ErrorBoundary>
      <ErrorBoundary fallback={null} name="wheel animation">
        <WheelOverlay />
      </ErrorBoundary>
      {!display.busy && <WheelChoice view={target} />}
      <ErrorBoundary fallback={null} name="banners">
        <BannerLayer />
      </ErrorBoundary>
      {logOpen && (
        <div className={styles.logSheet} onClick={() => setLogOpen(false)}>
          <div className={styles.logSheetBody} onClick={(e) => e.stopPropagation()}>
            <MoveLog entries={session.log} names={names} />
            <button className="btn" onClick={() => setLogOpen(false)}>
              Close
            </button>
          </div>
        </div>
      )}
      {target.result && !display.busy && !overlayHidden && (
        <GameOverOverlay
          view={target}
          names={names}
          {...(onRematch ? { onRematch } : {})}
          onLeave={onLeave}
          onHide={() => setOverlayHidden(true)}
          neutral={session.kind !== 'online' && session.kind !== 'bot'}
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

function fogSet(visible: number[], n: number): Set<number> {
  const vis = new Set(visible);
  const out = new Set<number>();
  for (let i = 0; i < n; i++) if (!vis.has(i)) out.add(i);
  return out;
}
