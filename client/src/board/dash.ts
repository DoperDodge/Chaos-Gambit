/**
 * No Limits dash builder (M10). Selecting a piece that dashes starts an empty trail; each tap
 * adds a step (straight onto an open square; a diagonal strike on the first or seventh step), a
 * far destination fills in a whole route, and Go sends one DASH action. The opponent never sees
 * any of this: only the finished dash, replayed in Overdrive.
 *
 * The legal list is the only source of truth: one entry per outcome (where it stops, whether it
 * strikes on the first step), each with a path that gets there. The squares those paths run
 * across are the open squares a step may use; the server checks the path the player sends and
 * runs a valid one to the same outcome if it is not.
 */
import { create } from 'zustand';
import { DASH_STREAK_MAX, type LegalMove, type Status } from '@cg/shared';

/** A dash is up to this many steps (shared `DASH_STEPS`). */
export const STEPS = 7;

/** One neon hue per step: the trail while building, the afterimages in the replay. */
export const SPECTRUM = ['#39ff88', '#22e3ff', '#3d7bff', '#b45cff', '#ff3fd2', '#ff5e5e', '#ffd84a'];

export interface DashTrail {
  /** The square of the dashing piece; null when no dash is being built. */
  from: number | null;
  /** Squares stepped on so far, in order. */
  trail: number[];
  /** Bumped when a dash is sent: the board drops its selection. */
  sent: number;
}

/**
 * No Limits' heat from its `overdrive` status: how many of its owner's turns in a row it has
 * dashed. The engine cools it to 0 at the end of an owner turn without a dash, so the stored
 * streak is always the live one.
 */
export function heatOf(st: Status): number {
  const v = st.v as { streak?: unknown } | null | undefined;
  return typeof v?.streak === 'number' ? v.streak : 0;
}

/** A status as the board reads it out: No Limits' heat is part of it. */
export function statusText(st: Status, name: string): string {
  if (st.k !== 'overdrive') return name;
  const h = heatOf(st);
  return h >= DASH_STREAK_MAX ? `${name} red hot` : h ? `${name} heat ${h} of ${DASH_STREAK_MAX}` : name;
}

export const useDash = create<DashTrail>(() => ({ from: null, trail: [], sent: 0 }));

export function setDash(from: number | null, trail: number[] = []): void {
  const s = useDash.getState();
  if (s.from === from && s.trail.length === trail.length && s.trail.every((q, i) => q === trail[i])) return;
  useDash.setState({ from, trail });
}

/** A dash went out: clear the builder (and, through `sent`, the board's selection). */
export function dashSent(): void {
  useDash.setState((s) => ({ from: null, trail: [], sent: s.sent + 1 }));
}

export const dashesFrom = (legal: readonly LegalMove[], from: number): LegalMove[] =>
  legal.filter((m) => m.from === from && !!m.path);

const fileOf = (w: number, sq: number) => sq % w;
const rankOf = (w: number, sq: number) => (sq / w) | 0;
export const isDiag = (w: number, a: number, b: number) =>
  Math.abs(fileOf(w, a) - fileOf(w, b)) === 1 && Math.abs(rankOf(w, a) - rankOf(w, b)) === 1;
const isStraight = (w: number, a: number, b: number) =>
  Math.abs(fileOf(w, a) - fileOf(w, b)) + Math.abs(rankOf(w, a) - rankOf(w, b)) === 1;

/** Does `m` strike first at `sq` (null: it does not strike on its first step)? */
const firstIs = (m: LegalMove, sq: number | null) => (sq === null ? !m.cap1 : !!m.cap1 && m.path![0] === sq);

export interface DashPlan {
  /** Squares a tap extends the trail with: straight steps... */
  steps: Set<number>;
  /** ...and strikes (diagonal, first or seventh step). */
  strikes: Set<number>;
  /** The legal outcome the trail reaches now (Go is possible), else null. */
  ready: LegalMove | null;
  /** Steps left. */
  left: number;
  /** The first step struck this square (null: it did not). */
  firstStrike: number | null;
}

/** What the trail can do next, from the legal outcomes of the piece on `from`. */
export function planDash(
  w: number,
  legal: readonly LegalMove[],
  from: number,
  trail: readonly number[],
): DashPlan {
  const ms = dashesFrom(legal, from);
  const n = trail.length;
  const end = n ? trail[n - 1]! : from;
  const strike0 = n > 0 && isDiag(w, from, trail[0]!);
  const firstStrike = strike0 && n > 1 ? trail[0]! : strike0 && n === 1 ? trail[0]! : null;
  const lastStrike = n > 0 && isDiag(w, n > 1 ? trail[n - 2]! : from, end);
  const steps = new Set<number>();
  const strikes = new Set<number>();
  const seen = new Set<number>([from, ...trail]);
  // The run is over after a seventh step, or after a strike that is not the first step.
  const over = n >= STEPS || (lastStrike && n > 1);
  if (!over) {
    // Open squares: those the legal paths of the same kind run across (quiet steps only).
    const open = new Set<number>();
    for (const m of ms) {
      if (!firstIs(m, strike0 ? trail[0]! : null)) continue;
      const p = m.path!;
      p.forEach((q, i) => {
        if ((i === 0 && m.cap1) || (i === p.length - 1 && m.cap)) return;
        open.add(q);
      });
    }
    // after a first-step strike the run goes on only if some outcome does
    const canRun = !strike0 || ms.some((m) => firstIs(m, trail[0]!));
    if (canRun) for (const q of open) if (!seen.has(q) && isStraight(w, end, q)) steps.add(q);
    if (n === 0)
      for (const m of ms) {
        if (m.cap1) strikes.add(m.path![0]!);
        else if (m.cap && m.path!.length === 1) strikes.add(m.to);
      }
    if (n === STEPS - 1)
      for (const m of ms)
        if (m.cap && firstIs(m, strike0 ? trail[0]! : null) && !seen.has(m.to) && isDiag(w, end, m.to))
          strikes.add(m.to);
  }
  let ready: LegalMove | null = null;
  if (n > 0) {
    const first = strike0 && n > 1 ? trail[0]! : null;
    ready = ms.find((m) => m.to === end && !!m.cap === lastStrike && firstIs(m, first)) ?? null;
  }
  return { steps, strikes, ready, left: STEPS - n, firstStrike };
}

/**
 * The route a tap on a far square fills in: the legal outcome ending there with the fewest
 * strikes (a quiet run, or the strike that lands there). Null when no dash ends there.
 */
export function routeTo(legal: readonly LegalMove[], from: number, to: number): number[] | null {
  const ms = dashesFrom(legal, from).filter((m) => m.to === to);
  if (!ms.length) return null;
  ms.sort((a, b) => Number(!!a.cap1) - Number(!!b.cap1) || a.path!.length - b.path!.length);
  return [...ms[0]!.path!];
}
