import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  PIECE_NAME,
  STATUS_KINDS,
  type LegalMove,
  type PieceView,
  type PromoType,
  type Side,
} from '@cg/shared';
import { useSettings, haptic } from '../app/settings';
import {
  SPECTRUM,
  dashSent,
  dashesFrom,
  isDiag,
  planDash,
  routeTo,
  setDash,
  statusText,
  useDash,
} from './dash';
import { PieceSvg } from './PieceSvg';
import { fromDisplay, squareName, toDisplay } from './geometry';
import styles from './Board.module.css';

export interface SquareMark {
  sq: number;
  /** CSS colour / gradient for a tint layer. */
  tint?: string;
  /** Small label (e.g. occupancy pips "2/3", a token sprite). */
  label?: ReactNode;
  /** Extra class names from Board.module.css (e.g. 'wall', 'hole'). */
  kind?: string;
  title?: string;
}

export interface BoardProps {
  w: number;
  h: number;
  pieces: PieceView[];
  orientation: Side;
  /** Legal moves for the local user; empty = board not movable. */
  legal: LegalMove[];
  lastMove?: { from: number; to: number } | null;
  checkSq?: number | null;
  onMove?: (from: number, to: number, promo?: PromoType) => void;
  /** No Limits (M10): send a finished dash. Without it dashes can't be built on this board. */
  onDash?: (from: number, path: number[]) => void;
  /** Target-picker mode: squares that can be clicked, and the click handler. */
  targetable?: Set<number> | null;
  onTarget?: (sq: number) => void;
  /** Squares to emphasise as current picks / preview. */
  picked?: Set<number>;
  preview?: Set<number>;
  onHover?: (sq: number | null) => void;
  marks?: SquareMark[];
  dying?: ReadonlySet<number>;
  /** Pieces that should jump without a slide (drag-drop, teleports). */
  snap?: ReadonlySet<number>;
  /** Badges drawn on pieces (status icons), by piece id. */
  badges?: Map<number, ReactNode>;
  label?: string;
  size: number;
  /** Squares hidden by Fog of War (rendered dark). */
  fogged?: ReadonlySet<number> | null;
  className?: string;
  children?: ReactNode;
}

interface DragState {
  pid: number;
  from: number;
  startX: number;
  startY: number;
  active: boolean;
}

function BoardImpl(props: BoardProps) {
  const {
    w,
    h,
    pieces,
    orientation,
    legal,
    lastMove,
    checkSq,
    onMove,
    onDash,
    targetable,
    onTarget,
    picked,
    preview,
    onHover,
    marks,
    dying,
    snap,
    badges,
    label,
    size,
    fogged,
  } = props;
  const theme = useSettings((s) => s.boardTheme);
  const pieceSet = useSettings((s) => s.pieceSet);
  const coords = useSettings((s) => s.coordinates);
  const showLegal = useSettings((s) => s.showLegal);

  const rootRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number>(() => (orientation === 0 ? 12 : 52));
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const drag = useRef<DragState | null>(null);
  const dragEl = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [justDropped, setJustDropped] = useState<number | null>(null);

  const bySq = useMemo(() => {
    const m = new Map<number, PieceView>();
    for (const p of pieces) if (p.sq >= 0) m.set(p.sq, p);
    return m;
  }, [pieces]);

  const movesFrom = useMemo(() => {
    const m = new Map<number, LegalMove[]>();
    for (const lm of legal) {
      const arr = m.get(lm.from);
      if (arr) arr.push(lm);
      else m.set(lm.from, [lm]);
    }
    return m;
  }, [legal]);

  const targets = useMemo(
    () => (selected !== null ? (movesFrom.get(selected) ?? []) : []),
    [selected, movesFrom],
  );
  const targetSet = useMemo(() => new Map(targets.map((t) => [t.to, t])), [targets]);

  // Drop the selection when the legal move set changes (turn passed, etc.).
  useEffect(() => {
    setSelected((sel) => (sel !== null && movesFrom.has(sel) ? sel : null));
    setPromo(null);
  }, [movesFrom]);

  // ----- No Limits dash builder (M10): a selected dasher starts a trail -----
  const dash = useDash();
  const dashFrom = onDash && selected !== null && dashesFrom(legal, selected).length ? selected : null;
  useEffect(() => {
    if (dashFrom === null) {
      if (useDash.getState().from !== null) setDash(null);
    } else if (useDash.getState().from !== dashFrom) setDash(dashFrom);
  }, [dashFrom]);
  useEffect(() => () => setDash(null), []);
  // a dash sent from the dash bar drops the selection too
  const sent = dash.sent;
  const sentSeen = useRef(sent);
  useEffect(() => {
    if (sentSeen.current === sent) return;
    sentSeen.current = sent;
    setSelected(null);
  }, [sent]);
  const trail = dashFrom !== null && dash.from === dashFrom ? dash.trail : null;
  const plan = useMemo(
    () => (dashFrom !== null && trail ? planDash(w, legal, dashFrom, trail) : null),
    [dashFrom, trail, legal, w],
  );
  const trailAt = useMemo(() => {
    const m = new Map<number, number>();
    trail?.forEach((q, i) => m.set(q, i));
    return m;
  }, [trail]);

  /** A tap while a dash is being built. True when it was used. */
  const dashTap = useCallback(
    (sq: number): boolean => {
      if (dashFrom === null || !trail || !plan) return false;
      if (sq === dashFrom) {
        if (trail.length) setDash(dashFrom, []);
        else setSelected(null);
        return true;
      }
      const idx = trail.indexOf(sq);
      if (idx >= 0) {
        if (idx === trail.length - 1 && plan.ready) {
          haptic(12);
          onDash?.(dashFrom, [...trail]);
          dashSent();
        } else setDash(dashFrom, trail.slice(0, idx + 1));
        return true;
      }
      if (plan.steps.has(sq) || plan.strikes.has(sq)) {
        haptic(5);
        setDash(dashFrom, [...trail, sq]);
        return true;
      }
      const route = routeTo(legal, dashFrom, sq);
      if (
        route &&
        !(trail.length === 0 && (movesFrom.get(dashFrom) ?? []).some((m) => m.to === sq && !m.path))
      ) {
        haptic(5);
        setDash(dashFrom, route);
        return true;
      }
      return false;
    },
    [dashFrom, trail, plan, legal, movesFrom, onDash],
  );

  const sqFromPoint = useCallback(
    (clientX: number, clientY: number): number | null => {
      const el = rootRef.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const col = Math.floor(((clientX - r.left) / r.width) * w);
      const row = Math.floor(((clientY - r.top) / r.height) * h);
      if (col < 0 || row < 0 || col >= w || row >= h) return null;
      return fromDisplay(col, row, w, h, orientation);
    },
    [w, h, orientation],
  );

  const tryMove = useCallback(
    (from: number, to: number) => {
      // a dash is never made by a plain tap or drop (see the dash builder)
      const lm = (movesFrom.get(from) ?? []).find((m) => m.to === to && !m.path);
      if (!lm) return false;
      if (lm.promo) {
        setPromo({ from, to });
        return true;
      }
      haptic(10);
      onMove?.(from, to);
      setSelected(null);
      return true;
    },
    [movesFrom, onMove],
  );

  const activate = useCallback(
    (sq: number) => {
      if (targetable) {
        if (targetable.has(sq)) onTarget?.(sq);
        return;
      }
      if (promo) return;
      if (dashTap(sq)) return;
      if (selected !== null) {
        if (sq === selected) {
          setSelected(null);
          return;
        }
        if (tryMove(selected, sq)) return;
      }
      if (movesFrom.has(sq)) {
        setSelected(sq);
        haptic(5);
      } else setSelected(null);
    },
    [targetable, onTarget, promo, selected, tryMove, movesFrom, dashTap],
  );

  // ----- pointer input: tap-tap primary, drag optional (threshold) -----
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const sq = sqFromPoint(e.clientX, e.clientY);
    if (sq === null) return;
    setCursor(sq);
    const p = bySq.get(sq);
    // a dasher is never dragged: its run is built a step at a time
    const dasher = !!onDash && dashesFrom(legal, sq).length > 0;
    if (!targetable && !promo && p && movesFrom.has(sq) && !dasher && dashFrom === null) {
      drag.current = { pid: p.id, from: sq, startX: e.clientX, startY: e.clientY, active: false };
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } else drag.current = null;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (onHover && e.pointerType === 'mouse') onHover(sqFromPoint(e.clientX, e.clientY));
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.active && Math.hypot(dx, dy) > Math.max(6, size / w / 6)) {
      d.active = true;
      setSelected(d.from);
      setDraggingId(d.pid);
    }
    if (d.active && dragEl.current && rootRef.current) {
      const r = rootRef.current.getBoundingClientRect();
      const cell = r.width / w;
      const x = e.clientX - r.left - cell / 2;
      const y = e.clientY - r.top - cell / 2;
      dragEl.current.style.transform = `translate(${x}px, ${y}px) scale(1.12)`;
      setDragOver(sqFromPoint(e.clientX, e.clientY));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const sq = sqFromPoint(e.clientX, e.clientY);
    if (d?.active) {
      setDraggingId(null);
      setDragOver(null);
      if (sq !== null && sq !== d.from && tryMove(d.from, sq)) {
        setJustDropped(d.pid);
        return;
      }
      return; // dropped back / illegal: piece slides home, selection kept
    }
    if (sq !== null) activate(sq);
  };

  const onPointerCancel = () => {
    drag.current = null;
    setDraggingId(null);
    setDragOver(null);
  };

  useEffect(() => {
    if (justDropped === null) return;
    const t = window.setTimeout(() => setJustDropped(null), 60);
    return () => window.clearTimeout(t);
  }, [justDropped, pieces]);

  // ----- keyboard -----
  const onKeyDown = (e: React.KeyboardEvent) => {
    const { col, row } = toDisplay(cursor, w, h, orientation);
    let nc = col;
    let nr = row;
    switch (e.key) {
      case 'ArrowLeft':
        nc = Math.max(0, col - 1);
        break;
      case 'ArrowRight':
        nc = Math.min(w - 1, col + 1);
        break;
      case 'ArrowUp':
        nr = Math.max(0, row - 1);
        break;
      case 'ArrowDown':
        nr = Math.min(h - 1, row + 1);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        activate(cursor);
        return;
      case 'Escape':
        setSelected(null);
        setPromo(null);
        return;
      default:
        return;
    }
    e.preventDefault();
    const next = fromDisplay(nc, nr, w, h, orientation);
    setCursor(next);
    onHover?.(next);
  };

  const cell = size / w;
  const idBase = useId().replace(/:/g, '');
  const markBySq = useMemo(() => {
    const m = new Map<number, SquareMark[]>();
    for (const mk of marks ?? []) {
      const a = m.get(mk.sq);
      if (a) a.push(mk);
      else m.set(mk.sq, [mk]);
    }
    return m;
  }, [marks]);

  const squares: ReactNode[] = [];
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      const sq = fromDisplay(col, row, w, h, orientation);
      const file = sq % w;
      const rank = Math.floor(sq / w);
      const light = (file + rank) % 2 === 1;
      const p = bySq.get(sq);
      const t = targetSet.get(sq);
      const isLast = !!lastMove && (lastMove.from === sq || lastMove.to === sq);
      const fog = !!fogged?.has(sq);
      const name = squareName(sq, w);
      // statuses are read out too (§10.8: essential info available as text)
      const sts = p
        ? p.st.map((x) => statusText(x, STATUS_KINDS[x.k]?.name.toLowerCase() ?? x.k)).join(', ')
        : '';
      const aria = p
        ? `${name}, ${p.color === 0 ? 'white' : 'black'} ${PIECE_NAME[p.type]}${p.ctrl !== p.color ? ' (controlled)' : ''}${sts ? `, ${sts}` : ''}`
        : fog
          ? `${name}, hidden`
          : `${name}, empty`;
      const sqMarks = markBySq.get(sq);
      const step = trailAt.get(sq);
      const stepStrike =
        step !== undefined && dashFrom !== null && isDiag(w, step ? trail![step - 1]! : dashFrom, sq);
      squares.push(
        <div
          key={sq}
          id={`${idBase}-${sq}`}
          role="gridcell"
          aria-label={
            step !== undefined
              ? `${aria}, dash step ${step + 1}`
              : plan?.steps.has(sq) || plan?.strikes.has(sq)
                ? `${aria}, next dash step`
                : aria
          }
          aria-selected={selected === sq}
          className={[
            styles.sq,
            light ? styles.light : styles.dark,
            fog ? styles.fog : '',
            targetable?.has(sq) && targetable.size < w * h ? styles.targetable : '',
            targetable && !targetable.has(sq) ? styles.dim : '',
          ].join(' ')}
          style={{ gridColumn: col + 1, gridRow: row + 1 }}
        >
          {sqMarks?.map((mk, i) =>
            mk.tint || mk.kind ? (
              <div
                key={i}
                className={`${styles.mark} ${mk.kind ? (styles[mk.kind] ?? '') : ''}`}
                style={mk.tint ? { background: mk.tint } : undefined}
                title={mk.title}
              />
            ) : null,
          )}
          {isLast && <div className={styles.last} />}
          {selected === sq && <div className={styles.selected} />}
          {checkSq === sq && <div className={styles.check} />}
          {preview?.has(sq) && <div className={styles.preview} />}
          {picked?.has(sq) && <div className={styles.picked} />}
          {dragOver === sq && t && <div className={styles.dragOver} />}
          {showLegal &&
            t &&
            !(trail && trail.length) &&
            (t.cap ? <div className={styles.ring} /> : <div className={styles.dot} />)}
          {step !== undefined && (
            <div
              className={styles.dashStep}
              style={{ ['--dash' as string]: stepStrike ? '#ff3fd2' : SPECTRUM[step % SPECTRUM.length] }}
            >
              <span className={styles.dashNum}>{step + 1}</span>
            </div>
          )}
          {plan?.steps.has(sq) && <div className={styles.dashNext} />}
          {plan?.strikes.has(sq) && <div className={styles.dashStrike} />}
          {sqMarks?.map((mk, i) =>
            mk.label ? (
              <span key={`l${i}`} className={styles.markLabel}>
                {mk.label}
              </span>
            ) : null,
          )}
          {coords && col === 0 && (
            <span
              className={`${styles.coord} ${styles.rankCoord} ${light ? styles.coordOnLight : styles.coordOnDark}`}
            >
              {rank + 1}
            </span>
          )}
          {coords && row === h - 1 && (
            <span
              className={`${styles.coord} ${styles.fileCoord} ${light ? styles.coordOnLight : styles.coordOnDark}`}
            >
              {'abcdefghijklmnop'[file]}
            </span>
          )}
        </div>,
      );
    }
  }

  return (
    <div
      ref={rootRef}
      className={`${styles.board} ${props.className ?? ''}`}
      data-board-theme={theme}
      role="grid"
      aria-label={label ?? 'Chess board'}
      aria-activedescendant={`${idBase}-${cursor}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={() => onHover?.(null)}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        width: size,
        height: (size / w) * h,
        ['--cell' as string]: `${cell}px`,
        gridTemplateColumns: `repeat(${w}, 1fr)`,
        gridTemplateRows: `repeat(${h}, 1fr)`,
      }}
    >
      {squares}
      <div className={styles.veil} aria-hidden="true" />
      <div className={styles.pieces} aria-hidden="true">
        {pieces.map((p) => {
          if (p.sq < 0) return null;
          const { col, row } = toDisplay(p.sq, w, h, orientation);
          const isDrag = draggingId === p.id;
          const tone = p.type === 'D' ? 2 : p.color;
          const noSlide = isDrag || justDropped === p.id || !!snap?.has(p.id);
          return (
            <div
              key={p.id}
              data-pid={p.id}
              ref={isDrag ? dragEl : undefined}
              className={[
                styles.piece,
                noSlide ? styles.noSlide : '',
                isDrag ? styles.dragging : '',
                dying?.has(p.id) ? styles.dying : '',
                p.ctrl !== p.color && p.ctrl !== 2 ? styles.controlled : '',
                p.type === 'T' || p.type === 'U' || p.type === 'L' ? styles.mythic : '',
                p.type === 'L' && p.ctrl !== p.color && p.ctrl !== 2 ? styles.haywire : '',
                p.st.some((x) => x.k === 'warded') ? styles.warded : '',
                trail?.length && p.sq === dashFrom ? styles.dashFrom : '',
              ].join(' ')}
              style={isDrag ? undefined : { transform: `translate(${col * 100}%, ${row * 100}%)` }}
            >
              <PieceSvg type={p.type} tone={tone as 0 | 1 | 2} set={pieceSet} className={styles.svg} />
              {badges?.get(p.id)}
            </div>
          );
        })}
        {trail && trail.length > 0 && dashFrom !== null && bySq.get(dashFrom) && (
          <div
            className={`${styles.piece} ${styles.dashGhost}`}
            style={(() => {
              const { col, row } = toDisplay(trail[trail.length - 1]!, w, h, orientation);
              return { transform: `translate(${col * 100}%, ${row * 100}%)` };
            })()}
          >
            <PieceSvg
              type={bySq.get(dashFrom)!.type}
              tone={bySq.get(dashFrom)!.color as 0 | 1}
              set={pieceSet}
              className={styles.svg}
            />
          </div>
        )}
      </div>
      {props.children}
      {promo && (
        <PromotionPicker
          color={bySq.get(promo.from)?.ctrl === 1 ? 1 : 0}
          col={toDisplay(promo.to, w, h, orientation).col}
          fromTop={toDisplay(promo.to, w, h, orientation).row === 0}
          w={w}
          onPick={(t) => {
            onMove?.(promo.from, promo.to, t);
            setPromo(null);
            setSelected(null);
          }}
          onCancel={() => setPromo(null)}
        />
      )}
    </div>
  );
}

function PromotionPicker(props: {
  color: Side;
  col: number;
  fromTop: boolean;
  w: number;
  onPick: (t: PromoType) => void;
  onCancel: () => void;
}) {
  const pieceSet = useSettings((s) => s.pieceSet);
  const opts: PromoType[] = ['Q', 'N', 'R', 'B'];
  return (
    <div
      className={styles.promoBackdrop}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
    >
      <div
        className={styles.promo}
        role="dialog"
        aria-label="Choose a promotion piece"
        style={{
          left: `${(props.col / props.w) * 100}%`,
          width: `${100 / props.w}%`,
          ...(props.fromTop ? { top: 0 } : { bottom: 0 }),
          flexDirection: props.fromTop ? 'column' : 'column-reverse',
        }}
      >
        {opts.map((t) => (
          <button
            key={t}
            className={styles.promoBtn}
            onClick={() => props.onPick(t)}
            aria-label={`Promote to ${PIECE_NAME[t]}`}
          >
            <PieceSvg type={t} tone={props.color} set={pieceSet} />
          </button>
        ))}
        <button className={styles.promoCancel} onClick={props.onCancel} aria-label="Cancel promotion">
          ✕
        </button>
      </div>
    </div>
  );
}

export const Board = memo(BoardImpl);
