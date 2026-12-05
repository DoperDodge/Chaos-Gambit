/**
 * Generic target picker (§10.4): one state machine for every card, driven by its TargetSpec[].
 * Never per-card UI. Options come from the shared engine run on `viewToState(view)`.
 */
import { create } from 'zustand';
import {
  activateBlockReason,
  areaSquares,
  fileSquares,
  mustCard,
  pickKey,
  playBlockReason,
  playCtx,
  rankSquares,
  squareCandidates,
  stepOptions,
  validatePicks,
  viewToState,
  type GameState,
  type Pick,
  type PlayerView,
  type TargetSpec,
} from '@cg/shared';
import { useSession } from '../app/game';
import { haptic } from '../app/settings';

export type TargetKind = 'card' | 'primed' | 'prompt';

export interface ActiveTargeting {
  kind: TargetKind;
  iid: number;
  cardId: string;
  specs: TargetSpec[];
  picks: Pick[];
  /** Squares chosen so far for a `squares` spec. */
  partial: number[];
  /** Axis for a line spec with axis 'either'. */
  axis: 'rank' | 'file';
  /** Every required spec answered (and optional ones answered or skipped). */
  done: boolean;
}

interface Store {
  active: ActiveTargeting | null;
  hover: number | null;
  start(kind: TargetKind, iid: number, cardId: string, specs: TargetSpec[]): void;
  cancel(): void;
  setHover(sq: number | null): void;
  setAxis(axis: 'rank' | 'file'): void;
  tapSquare(sq: number): void;
  choose(pick: Pick): void;
  stopOptional(): void;
  undo(): void;
  confirm(): void;
}

let cache: { v: number; me: number; s: GameState } | null = null;
export function currentState(view: PlayerView): GameState {
  if (!cache || cache.v !== view.v || cache.me !== view.me)
    cache = { v: view.v, me: view.me, s: viewToState(view) };
  return cache.s;
}

/**
 * Why a hand (or primed) card can't be played: the server's verdict when the view carries one
 * (computed on the full state), otherwise a local check on the reconstructed state.
 */
export function blockReasonFor(view: PlayerView, iid: number, primed = false): string | null {
  const b = view.players[view.me].blocked;
  if (b) return b[iid] ?? null;
  const s = currentState(view);
  return primed ? activateBlockReason(s, view.me, iid) : playBlockReason(s, view.me, iid);
}

function ctxFor(view: PlayerView, a: ActiveTargeting) {
  return playCtx(
    currentState(view),
    view.me,
    mustCard(a.cardId),
    a.kind === 'card' || a.kind === 'primed' ? a.iid : 0,
  );
}

const BOARD_KINDS = new Set([
  'ownPiece',
  'enemyPiece',
  'anyPiece',
  'emptySquare',
  'square',
  'area',
  'line',
  'squares',
]);
export const isBoardSpec = (spec: TargetSpec) => BOARD_KINDS.has(spec.kind);

export function currentSpec(a: ActiveTargeting): TargetSpec | null {
  return a.done ? null : (a.specs[a.picks.length] ?? null);
}

/** Options for the current step (non-`squares` specs). */
export function optionsNow(view: PlayerView, a: ActiveTargeting): Pick[] {
  const spec = currentSpec(a);
  if (!spec || spec.kind === 'squares') return [];
  return stepOptions(ctxFor(view, a), spec, a.picks);
}

function pieceSq(s: GameState, id: number): number {
  return s.pieces.find((p) => p.id === id)?.sq ?? -1;
}

/** Squares a pick covers on the main board (for highlighting). */
export function pickSquares(s: GameState, spec: TargetSpec | undefined, pick: Pick): number[] {
  const b = s.boards[0]!;
  switch (pick.k) {
    case 'piece':
      return [pieceSq(s, pick.id)];
    case 'sq':
      return [pick.sq];
    case 'area':
      return spec && spec.kind === 'area' ? (areaSquares(b, pick.sq, spec.w, spec.h) ?? []) : [pick.sq];
    case 'line':
      return pick.axis === 'rank' ? rankSquares(b, pick.i) : fileSquares(b, pick.i);
    case 'squares':
      return pick.sqs;
    default:
      return [];
  }
}

/** Board squares that can be tapped for the current step. */
export function targetableSquares(view: PlayerView, a: ActiveTargeting): Set<number> {
  const spec = currentSpec(a);
  const out = new Set<number>();
  if (!spec) return out;
  const s = currentState(view);
  if (spec.kind === 'squares') {
    for (const sq of squareCandidates(ctxFor(view, a), spec, a.picks, a.partial)) out.add(sq);
    return out;
  }
  if (spec.kind === 'line') {
    for (let sq = 0; sq < s.boards[0]!.cells.length; sq++) out.add(sq);
    return out;
  }
  for (const o of optionsNow(view, a)) for (const sq of pickSquares(s, spec, o)) if (sq >= 0) out.add(sq);
  return out;
}

/** The pick a tap on `sq` would make for the current step (null = not valid). */
export function pickForSquare(view: PlayerView, a: ActiveTargeting, sq: number): Pick | null {
  const spec = currentSpec(a);
  if (!spec) return null;
  const s = currentState(view);
  const b = s.boards[0]!;
  switch (spec.kind) {
    case 'ownPiece':
    case 'enemyPiece':
    case 'anyPiece': {
      const id = b.cells[sq];
      const o = optionsNow(view, a).find((p) => p.k === 'piece' && p.id === id);
      return o ?? null;
    }
    case 'emptySquare':
    case 'square':
      return optionsNow(view, a).find((p) => p.k === 'sq' && p.sq === sq) ?? null;
    case 'area': {
      const opts = optionsNow(view, a).filter((p) => p.k === 'area');
      // prefer the valid area whose centre is nearest the tapped square
      const f = sq % b.w;
      const r = Math.floor(sq / b.w);
      let best: Pick | null = null;
      let bestD = Infinity;
      for (const o of opts) {
        if (o.k !== 'area') continue;
        const sqs = areaSquares(b, o.sq, spec.w, spec.h) ?? [];
        if (!sqs.includes(sq)) continue;
        const cf = (o.sq % b.w) + (spec.w - 1) / 2;
        const cr = Math.floor(o.sq / b.w) + (spec.h - 1) / 2;
        const d = (cf - f) ** 2 + (cr - r) ** 2;
        if (d < bestD) {
          bestD = d;
          best = o;
        }
      }
      return best;
    }
    case 'line': {
      const axis = spec.axis === 'either' ? a.axis : spec.axis;
      const i = axis === 'rank' ? Math.floor(sq / b.w) : sq % b.w;
      const want = pickKey({ k: 'line', axis, i });
      return optionsNow({ ...view }, { ...a }).find((p) => pickKey(p) === want) ?? null;
    }
    default:
      return null;
  }
}

function send(a: ActiveTargeting): void {
  const sess = useSession.getState();
  if (a.kind === 'card') sess.send({ t: 'PLAY_CARD', iid: a.iid, picks: a.picks });
  else if (a.kind === 'primed') sess.send({ t: 'ACTIVATE_PRIMED', iid: a.iid, picks: a.picks });
  else sess.send({ t: 'PROMPT_RESPONSE', picks: a.picks });
}

/** After a pick: finish when all specs are answered; auto-skip single-option required steps. */
function advance(view: PlayerView, a: ActiveTargeting): ActiveTargeting {
  let cur = { ...a, partial: [] as number[] };
  for (let guard = 0; guard < 12; guard++) {
    if (cur.picks.length >= cur.specs.length) return { ...cur, done: true };
    const spec = cur.specs[cur.picks.length]!;
    if (spec.optional || spec.kind === 'squares' || spec.kind === 'line') return cur;
    const opts = stepOptions(ctxFor(view, cur), spec, cur.picks);
    if (opts.length !== 1) return cur;
    cur = { ...cur, picks: [...cur.picks, opts[0]!] };
  }
  return cur;
}

export const useTargeting = create<Store>((set, get) => ({
  active: null,
  hover: null,
  start(kind, iid, cardId, specs) {
    const view = useSession.getState().view;
    if (!view) return;
    const a = advance(view, { kind, iid, cardId, specs, picks: [], partial: [], axis: 'rank', done: false });
    set({ active: a, hover: null });
    if (a.done && a.specs.length === 0) get().confirm();
  },
  cancel() {
    set({ active: null, hover: null });
  },
  setHover(sq) {
    if (get().hover !== sq) set({ hover: sq });
  },
  setAxis(axis) {
    const a = get().active;
    if (a) set({ active: { ...a, axis } });
  },
  tapSquare(sq) {
    const a = get().active;
    const view = useSession.getState().view;
    if (!a || !view || a.done) return;
    const spec = currentSpec(a);
    if (!spec) return;
    if (spec.kind === 'squares') {
      const cands = new Set(squareCandidates(ctxFor(view, a), spec, a.picks, a.partial));
      if (!cands.has(sq) && !a.partial.includes(sq)) return;
      const partial = a.partial.includes(sq) ? a.partial.filter((x) => x !== sq) : [...a.partial, sq];
      haptic(5);
      if (partial.length >= spec.n) {
        const pick: Pick = { k: 'squares', sqs: partial };
        const ok =
          validatePicks(ctxFor(view, a), a.specs.slice(0, a.picks.length + 1), [...a.picks, pick]) === null;
        if (ok) {
          set({ active: advance(view, { ...a, picks: [...a.picks, pick] }) });
          return;
        }
      }
      set({ active: { ...a, partial } });
      return;
    }
    const pick = pickForSquare(view, a, sq);
    if (!pick) return;
    haptic(8);
    set({ active: advance(view, { ...a, picks: [...a.picks, pick] }) });
  },
  choose(pick) {
    const a = get().active;
    const view = useSession.getState().view;
    if (!a || !view || a.done) return;
    const opts = optionsNow(view, a);
    if (!opts.some((o) => pickKey(o) === pickKey(pick))) return;
    set({ active: advance(view, { ...a, picks: [...a.picks, pick] }) });
  },
  stopOptional() {
    const a = get().active;
    if (!a) return;
    const spec = currentSpec(a);
    if (spec?.kind === 'squares' && a.partial.length >= (spec.min ?? spec.n)) {
      set({
        active: { ...a, picks: [...a.picks, { k: 'squares', sqs: a.partial }], partial: [], done: true },
      });
      return;
    }
    if (spec?.optional) set({ active: { ...a, done: true } });
  },
  undo() {
    const a = get().active;
    if (!a) return;
    if (a.partial.length) set({ active: { ...a, partial: a.partial.slice(0, -1) } });
    else if (a.picks.length) set({ active: { ...a, picks: a.picks.slice(0, -1), done: false } });
    else set({ active: null });
  },
  confirm() {
    const a = get().active;
    if (!a || !a.done) return;
    haptic(15);
    send(a);
    set({ active: null, hover: null });
  },
}));
