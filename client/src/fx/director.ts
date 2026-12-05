/**
 * AnimationDirector (§11): server/engine updates arrive as (view, events). The director keeps a
 * `display` view (what is on screen) and plays events as a queue of beats. Each beat has a
 * duration, may block input, and commits patches to `display` when it starts. When the queue
 * empties, display := authoritative view (self-heal against any presentation bug). A tap skips.
 */
import { create } from 'zustand';
import type { GameEvent, PieceView, PlayerView } from '@cg/shared';
import { speedFactor } from '../app/settings';
import { clearCardFx } from './CardFx';
import { sfx } from './sfx';
import * as vfx from './vfx';
import { clearFx } from './vfx';

export interface Flash {
  id: number;
  board: number;
  sqs: number[];
  kind: string;
  until: number;
}

export interface Banner {
  id: number;
  title: string;
  sub?: string;
  tone: string;
  /** Pixel sprite shown before the title (an emoji icon or a sprite key). */
  icon?: string;
}

interface DisplayStore {
  view: PlayerView | null;
  /** Latest authoritative view (input is driven by this once the queue is empty). */
  target: PlayerView | null;
  dying: Set<number>;
  snap: Set<number>;
  flashes: Flash[];
  banner: Banner | null;
  busy: boolean;
}

export const useDisplay = create<DisplayStore>(() => ({
  view: null,
  target: null,
  dying: new Set(),
  snap: new Set(),
  flashes: [],
  banner: null,
  busy: false,
}));

export interface Beat {
  ms: number;
  start(d: Draft): void;
  end?(d: Draft): void;
}

export interface Draft {
  view: PlayerView;
  dying: Set<number>;
  snap: Set<number>;
}

/** Per-event-type beat builders. The card layer adds more in M4/M6 via `registerBeat`. */
export type BeatBuilder = (
  ev: GameEvent,
  ctx: { next: GameEvent | undefined; rest: readonly GameEvent[] },
) => Beat | Beat[] | null;
const builders = new Map<string, BeatBuilder>();
export function registerBeat(type: GameEvent['t'], b: BeatBuilder): void {
  builders.set(type, b);
}
/** The builder registered for an event type (to wrap it, as No Limits' Overdrive does). */
export function beatBuilder(type: GameEvent['t']): BeatBuilder | undefined {
  return builders.get(type);
}

let flashSeq = 1;
export function flash(board: number, sqs: number[], kind: string, ms = 700): void {
  const f: Flash = { id: flashSeq++, board, sqs, kind, until: performance.now() + ms };
  useDisplay.setState((s) => ({ flashes: [...s.flashes.filter((x) => x.until > performance.now()), f] }));
  window.setTimeout(() => {
    useDisplay.setState((s) => ({ flashes: s.flashes.filter((x) => x.id !== f.id) }));
  }, ms);
}

export function showBanner(
  title: string,
  sub: string | undefined,
  tone: string,
  ms = 1600,
  icon?: string,
): void {
  const b: Banner = { id: flashSeq++, title, ...(sub ? { sub } : {}), tone, ...(icon ? { icon } : {}) };
  useDisplay.setState({ banner: b });
  window.setTimeout(
    () => {
      if (useDisplay.getState().banner?.id === b.id) useDisplay.setState({ banner: null });
    },
    ms * Math.max(0.4, speedFactor() || 0.4),
  );
}

export function patchPiece(d: Draft, pid: number, patch: Partial<PieceView>): void {
  d.view = { ...d.view, pieces: d.view.pieces.map((p) => (p.id === pid ? { ...p, ...patch } : p)) };
}
export function removePiece(d: Draft, pid: number): void {
  d.view = { ...d.view, pieces: d.view.pieces.filter((p) => p.id !== pid) };
  d.dying.delete(pid);
}

const MOVE_MS = 230;

// ----- default beats for chess events -----
registerBeat('PIECE_MOVED', (ev) => {
  if (ev.t !== 'PIECE_MOVED') return null;
  return {
    ms: MOVE_MS,
    start(d) {
      if (!d.view.pieces.some((p) => p.id === ev.pid)) return;
      patchPiece(d, ev.pid, { sq: ev.to, board: ev.board, moved: true });
      if (ev.capture) sfx('capture');
      else if (ev.castle) sfx('castle');
      else sfx('move');
    },
  };
});
registerBeat('PIECE_CAPTURED', (ev) => {
  if (ev.t !== 'PIECE_CAPTURED') return null;
  // Zero-length: merged into the capturing move's beat; the piece fades while the capturer
  // slides in and is removed when that beat ends.
  return {
    ms: 0,
    start(d) {
      d.dying.add(ev.pid);
    },
    end(d) {
      removePiece(d, ev.pid);
    },
  };
});
registerBeat('PIECE_TRANSFORMED', (ev) => {
  if (ev.t !== 'PIECE_TRANSFORMED') return null;
  return {
    ms: 260,
    start(d) {
      patchPiece(d, ev.pid, { type: ev.to });
      flash(ev.board, [ev.sq], ev.promo ? 'promo' : 'morph', 600);
      if (ev.board === 0) {
        vfx.burst(ev.sq, ['#fde68a', '#ffffff', '#c4b5fd'], 14, { speed: 0.5, gravity: -0.3 });
        vfx.pieceFx(ev.pid, 'pop', 450);
      }
      sfx('promote');
    },
  };
});
const DESTROY_FX: Record<string, string[]> = {
  sacrifice: ['#e11d48', '#7f1d1d', '#fda4af'],
  hazard: ['#f97316', '#fbbf24', '#ef4444'],
  trap: ['#ef4444', '#fecaca', '#ffffff'],
  timer: ['#a855f7', '#f0abfc', '#ffffff'],
};
registerBeat('PIECE_DESTROYED', (ev) => {
  if (ev.t !== 'PIECE_DESTROYED') return null;
  return {
    ms: 320,
    start(d) {
      d.dying.add(ev.pid);
      flash(ev.board, [ev.sq], 'destroy', 600);
      if (ev.board === 0) {
        vfx.burst(ev.sq, DESTROY_FX[ev.cause] ?? ['#e2e8f0', '#94a3b8', '#ffffff'], 22, {
          spark: true,
          speed: 1,
        });
        vfx.ring(ev.sq, '#f8fafc', 500, 1);
      }
      sfx('destroy');
    },
    end(d) {
      removePiece(d, ev.pid);
    },
  };
});
registerBeat('CHECK', (ev) => {
  if (ev.t !== 'CHECK') return null;
  return {
    ms: 0,
    start(d) {
      sfx('check');
      const k = d.view.pieces.find((p) => p.type === 'K' && p.color === ev.side && p.board === 0);
      if (k) vfx.ring(k.sq, '#ef4444', 600, 1.3);
    },
  };
});
registerBeat('GAME_OVER', (ev) => {
  if (ev.t !== 'GAME_OVER') return null;
  return {
    ms: 200,
    start() {
      sfx(ev.result.winner === null ? 'draw' : 'gameover');
    },
  };
});

// ---------------------------------------------------------------------------------------------

/**
 * Presentation must never break the game: a beat or builder that throws is logged and skipped,
 * and the queue carries on (it ends with display := authoritative view anyway).
 */
function safely(what: string, fn: () => void): void {
  attempt(what, fn);
}

function attempt<T>(what: string, fn: () => T): T | null {
  try {
    return fn();
  } catch (err) {
    console.error(`[fx] ${what} failed`, err);
    return null;
  }
}

let queue: Beat[] = [];
let timer: number | null = null;
let running = false;

function commit(d: Draft): void {
  useDisplay.setState({ view: d.view, dying: new Set(d.dying), snap: new Set(d.snap) });
}

function draft(): Draft | null {
  const s = useDisplay.getState();
  if (!s.view) return null;
  return { view: s.view, dying: new Set(s.dying), snap: new Set() };
}

function finish(): void {
  running = false;
  timer = null;
  const s = useDisplay.getState();
  useDisplay.setState({ view: s.target, busy: false, dying: new Set(), snap: new Set() });
}

function step(): void {
  const beat = queue.shift();
  if (!beat) return finish();
  const d = draft();
  if (!d) return finish();
  safely('beat', () => beat.start(d));
  commit(d);
  const ms = beat.ms * speedFactor();
  timer = window.setTimeout(() => {
    if (beat.end) {
      const d2 = draft();
      if (d2) {
        safely('beat end', () => beat.end!(d2));
        commit(d2);
      }
    }
    step();
  }, ms);
}

function buildBeats(events: GameEvent[]): Beat[] {
  const out: Beat[] = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    const b = attempt(ev.t, () =>
      builders.get(ev.t)?.(ev, { next: events[i + 1], rest: events.slice(i + 1) }),
    );
    if (!b) continue;
    if (Array.isArray(b)) out.push(...b);
    else out.push(b);
  }
  // Merge zero-length beats into the following beat so captures/castles animate together.
  const merged: Beat[] = [];
  let carry: Beat[] = [];
  for (const b of out) {
    if (b.ms === 0) {
      carry.push(b);
      continue;
    }
    if (carry.length) {
      const pre = carry;
      carry = [];
      merged.push({
        ms: b.ms,
        start(d) {
          for (const c of pre) c.start(d);
          b.start(d);
        },
        end(d) {
          for (const c of pre) c.end?.(d);
          b.end?.(d);
        },
      });
    } else merged.push(b);
  }
  for (const c of carry) merged.push(c);
  return merged;
}

/** Feed a new authoritative view plus the events that led to it. */
export function pushUpdate(view: PlayerView, events: GameEvent[], opts: { instant?: boolean } = {}): void {
  const s = useDisplay.getState();
  useDisplay.setState({ target: view });
  if (!s.view || opts.instant || events.length === 0) {
    if (!running) useDisplay.setState({ view, busy: false });
    return;
  }
  queue.push(...buildBeats(events));
  if (!running) {
    running = true;
    useDisplay.setState({ busy: true });
    step();
  }
}

/** Tap-to-skip: jump straight to the authoritative view (and drop any VFX in flight). */
export function skipAnimations(): void {
  clearFx();
  clearCardFx();
  if (!running) return;
  if (timer !== null) window.clearTimeout(timer);
  queue = [];
  finish();
}

export function resetDisplay(view: PlayerView | null): void {
  clearFx();
  clearCardFx();
  if (timer !== null) window.clearTimeout(timer);
  queue = [];
  running = false;
  useDisplay.setState({
    view,
    target: view,
    busy: false,
    dying: new Set(),
    snap: new Set(),
    flashes: [],
    banner: null,
  });
}
