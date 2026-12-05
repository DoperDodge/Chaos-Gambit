/**
 * Modifier-aware move generation (§4.2).
 *
 * A `Position` is a transient, mutable view of one board built from `GameState` (pieces as
 * objects in a cell array, terrain flags, global rules, per-piece movement profiles). Search
 * (legality filtering, perft, mate rescue) uses make/unmake on it; the engine applies the
 * chosen move to the real state separately.
 *
 * Two kinds of modifiers:
 *  - geometry (type, transforms, moveAs/addMove, Ghost, Slowed, terrain, zone movement caps,
 *    Great Divide, Cage, pawn direction) — used for BOTH move generation and attack detection;
 *  - permissions (Frozen, Disarmed, Slime, Ceasefire, Eclipse, Iron Curtain, target protections)
 *    — only restrict what the side to move may do. Kings are immune to card effects, so
 *    permissions never stop a piece from giving check, and kings can never be captured.
 */
import { PIECE_VALUE } from './board.js';
import { EFFECT_TERRAIN, NO_LAND, SLIDER_BLOCK, STEP_BLOCK, TF, emptyRules, type Rules } from './terrain.js';
import { mythicUp } from './mythic.js';
import type { Controller, GameState, Move, Piece, PieceType, PromoType, Side } from './types.js';

export interface Prof {
  frozen: boolean;
  disarmed: boolean;
  ghost: boolean;
  slowed: boolean;
  /** Replacement movement types (Hop Skip, Pirouette). */
  as: PieceType[] | null;
  /** Additional movement types (Mimicry, Warrior King). */
  add: PieceType[] | null;
  hobbled: boolean;
  needled: boolean;
  brawler: boolean;
  sidewinder: boolean;
  doubleTime: boolean;
  kingStride: boolean;
  shielded: boolean;
  ironclad: boolean;
  rallied: boolean;
  /** Marked pieces can't be Shielded (Standard Bearer's aura skips them). */
  marked: boolean;
  /** Can't be captured at all: Warded, or a Bounce Back bouncing this turn (M9). */
  immune: boolean;
  /** A Parry Terry whose parry is up this turn: a capture turns on the capturer (M9). */
  parry: boolean;
}

export interface PPiece {
  id: number;
  type: PieceType;
  color: Side;
  ctrl: Controller;
  sq: number;
  moved: boolean;
  noPromote: boolean;
  prof: Prof | null;
}

export interface Position {
  board: number;
  w: number;
  h: number;
  cells: (PPiece | null)[];
  pieces: PPiece[];
  kings: [PPiece | null, PPiece | null];
  terrain: Uint16Array | null;
  rules: Rules | null;
  ep: { sq: number; pid: number } | null;
  noCastle: [boolean, boolean];
  /** Realm sub-board: no castling, en passant or promotion. */
  realm: boolean;
}

const PROMOS: readonly PromoType[] = ['Q', 'R', 'B', 'N'];
const N_OFF: readonly (readonly [number, number])[] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
const K_OFF: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
/** Bounce Back: one square forward (White up the board), left or right. */
const U_OFF: readonly [readonly (readonly [number, number])[], readonly (readonly [number, number])[]] = [
  [
    [0, 1],
    [1, 0],
    [-1, 0],
  ],
  [
    [0, -1],
    [1, 0],
    [-1, 0],
  ],
];
const R_DIRS = K_OFF.filter(([f, r]) => f === 0 || r === 0);
const B_DIRS = K_OFF.filter(([f, r]) => f !== 0 && r !== 0);
const Q_DIRS = K_OFF;

/** No Limits (M10): a dash is up to this many steps. */
export const DASH_STEPS = 7;
/**
 * Which No Limits dashes `genPseudo` lists (M10): all of them, only the ones that end in a strike
 * (one-step, seventh-step and double strikes), or only one-step strikes. The bot's capture search
 * asks for the strikes alone, so it doesn't build dozens of quiet runs just to drop them.
 */
export type DashGen = 'all' | 'strikes' | 'near';

// ---------------------------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------------------------

function emptyProf(): Prof {
  return {
    frozen: false,
    disarmed: false,
    ghost: false,
    slowed: false,
    as: null,
    add: null,
    hobbled: false,
    needled: false,
    brawler: false,
    sidewinder: false,
    doubleTime: false,
    kingStride: false,
    shielded: false,
    ironclad: false,
    rallied: false,
    marked: false,
    immune: false,
    parry: false,
  };
}

export function profOf(p: Piece): Prof | null {
  if (p.st.length === 0) return null;
  let prof: Prof | null = null;
  const get = (): Prof => (prof ??= emptyProf());
  for (const s of p.st) {
    switch (s.k) {
      case 'frozen':
        get().frozen = true;
        break;
      case 'disarmed':
        get().disarmed = true;
        break;
      case 'ghost':
        get().ghost = true;
        break;
      case 'slowed':
        get().slowed = true;
        break;
      case 'moveAs':
        get().as = [s.v as PieceType];
        break;
      case 'addMove': {
        const pr = get();
        (pr.add ??= []).push(s.v as PieceType);
        break;
      }
      case 'warriorKing': {
        const pr = get();
        (pr.add ??= []).push('Q');
        break;
      }
      case 'hobbled':
        get().hobbled = true;
        break;
      case 'needled':
        get().needled = true;
        break;
      case 'brawler':
        get().brawler = true;
        break;
      case 'sidewinder':
        get().sidewinder = true;
        break;
      case 'doubleTime':
        get().doubleTime = true;
        break;
      case 'kingStride':
        get().kingStride = true;
        break;
      case 'shielded':
      case 'sanctum':
        get().shielded = true;
        break;
      case 'ironclad':
        get().ironclad = true;
        break;
      case 'rallied':
        get().rallied = true;
        break;
      case 'marked':
        get().marked = true;
        break;
      default:
        break;
    }
  }
  return prof;
}

/** Square flags + global rules from the active effects on one board (cheap, no pieces). */
export function terrainFor(
  state: GameState,
  board = 0,
): { terrain: Uint16Array | null; rules: Rules | null } {
  const b = state.boards[board];
  if (!b) return { terrain: null, rules: null };
  const n = b.w * b.h;
  let terrain: Uint16Array | null = null;
  let rules: Rules | null = null;
  for (const e of state.effects) {
    if (e.board !== board) continue;
    const def = EFFECT_TERRAIN[e.k];
    if (!def) continue;
    const flag = (def.flag ?? 0) | (def.flagFor ? def.flagFor(e) : 0);
    if (flag && e.sqs) {
      terrain ??= new Uint16Array(n);
      for (const s of e.sqs) if (s >= 0 && s < n) terrain[s] = terrain[s]! | flag;
    }
    if (def.rule) {
      rules ??= emptyRules();
      def.rule(e, rules, n);
    }
  }
  return { terrain, rules };
}

/** Mythic passives that depend on whose turn it is (M9). */
function mythicProf(state: GameState, p: Piece, pp: PPiece): void {
  for (const st of p.st) {
    if (st.k === 'warded') (pp.prof ??= emptyProf()).immune = true;
    else if (st.k === 'bounce' && mythicUp(state, p, 'bounce')) (pp.prof ??= emptyProf()).immune = true;
    else if (st.k === 'parry' && mythicUp(state, p, 'parry')) (pp.prof ??= emptyProf()).parry = true;
  }
}

export function buildPosition(state: GameState, board = 0): Position {
  const b = state.boards[board];
  if (!b) throw new Error(`no board ${board}`);
  const n = b.w * b.h;
  const cells: (PPiece | null)[] = new Array<PPiece | null>(n).fill(null);
  const pieces: PPiece[] = [];
  const kings: [PPiece | null, PPiece | null] = [null, null];
  const auraBearers: PPiece[] = [];
  for (const p of state.pieces) {
    if (p.board !== board || p.sq < 0) continue;
    const pp: PPiece = {
      id: p.id,
      type: p.type,
      color: p.color,
      ctrl: p.ctrl,
      sq: p.sq,
      moved: p.moved,
      noPromote: !!p.noPromote,
      // Realm sub-boards use standard movement: statuses are suspended there (§7.7).
      prof: board === 0 ? profOf(p) : null,
    };
    if (board === 0 && p.st.length) mythicProf(state, p, pp);
    cells[p.sq] = pp;
    pieces.push(pp);
    if (p.type === 'K') kings[p.color] = pp;
    if (p.st.length && p.st.some((s) => s.k === 'shieldAura')) auraBearers.push(pp);
  }

  const { terrain, rules } = terrainFor(state, board);

  // Shield auras (Standard Bearer): friendly pieces adjacent to the bearer are Shielded.
  for (const pp of auraBearers) {
    const f = pp.sq % b.w;
    const r = (pp.sq / b.w) | 0;
    for (const [df, dr] of K_OFF) {
      const ff = f + df;
      const rr = r + dr;
      if (ff < 0 || rr < 0 || ff >= b.w || rr >= b.h) continue;
      const q = cells[rr * b.w + ff];
      if (q && q.ctrl === pp.ctrl && q.type !== 'K' && !q.prof?.marked)
        (q.prof ??= emptyProf()).shielded = true;
    }
  }

  const ep = state.ep && state.ep.board === board ? { sq: state.ep.sq, pid: state.ep.pid } : null;
  return {
    board,
    w: b.w,
    h: b.h,
    cells,
    pieces,
    kings,
    terrain,
    rules,
    ep,
    noCastle: [state.players[0].noCastle, state.players[1].noCastle],
    realm: board !== 0,
  };
}

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

export function pawnDir(pos: Position, p: PPiece): 1 | -1 {
  const base: 1 | -1 = p.ctrl === 1 ? -1 : 1;
  return pos.rules?.reverseGravity ? (base === 1 ? -1 : 1) : base;
}

const crossesDivide = (pos: Position, f1: number, f2: number): boolean =>
  !!pos.rules?.divide && pos.w === 8 && f1 <= 3 !== f2 <= 3;

const cageOf = (pos: Position, sq: number): number => (pos.rules?.cage ? pos.rules.cage[sq]! : 0);

/** Movement capped at one square because the piece starts on Quagmire / flood. */
const startCapped = (pos: Position, sq: number): boolean =>
  !!pos.terrain && (pos.terrain[sq]! & (TF.QUAG | TF.FLOOD)) !== 0;

const canLand = (pos: Position, sq: number): boolean => !pos.terrain || (pos.terrain[sq]! & NO_LAND) === 0;

function inFirstTwo(pos: Position, sq: number, side: Side): boolean {
  const r = (sq / pos.w) | 0;
  return side === 0 ? r <= 1 : r >= pos.h - 2;
}

function adjacentFriendlyPawn(pos: Position, t: PPiece): boolean {
  const f = t.sq % pos.w;
  const r = (t.sq / pos.w) | 0;
  for (const [df, dr] of K_OFF) {
    const ff = f + df;
    const rr = r + dr;
    if (ff < 0 || rr < 0 || ff >= pos.w || rr >= pos.h) continue;
    const q = pos.cells[rr * pos.w + ff];
    if (q && q !== t && q.type === 'P' && q.ctrl === t.ctrl) return true;
  }
  return false;
}

/** Permission check: may `p` (moving from `from`) capture `t` on `to`? */
export function captureAllowed(pos: Position, p: PPiece, t: PPiece, from: number, to: number): boolean {
  if (t.type === 'K') return false;
  if (t.ctrl === p.ctrl) return false;
  if (p.prof?.disarmed) return false;
  const terr = pos.terrain;
  if (terr && (terr[from]! & TF.SLIME) !== 0) return false;
  const ru = pos.rules;
  if (ru) {
    if (ru.ceasefire) return false;
    // Eclipse: no capture on a light square (a1 is dark).
    if (ru.eclipse && ((to % pos.w) + ((to / pos.w) | 0)) % 2 === 1) return false;
    for (const o of [0, 1] as const) {
      if (
        ru.ironCurtain[o] &&
        p.ctrl !== o &&
        p.type !== 'N' &&
        inFirstTwo(pos, to, o) &&
        !inFirstTwo(pos, from, o)
      )
        return false;
    }
    if (
      t.type === 'P' &&
      p.type === 'P' &&
      t.ctrl !== 2 &&
      ru.phalanx[t.ctrl] &&
      adjacentFriendlyPawn(pos, t)
    )
      return false;
  }
  const tp = t.prof;
  if (tp) {
    if (tp.immune) return false;
    // A parrying Terry would turn on the capturer, and a king can never be destroyed.
    if (tp.parry && p.type === 'K') return false;
    if (tp.shielded) return false;
    if (tp.ironclad && PIECE_VALUE[p.type] < PIECE_VALUE[t.type]) return false;
  }
  if (terr && p.type === 'P') {
    if (t.ctrl === 0 && (terr[to]! & TF.SANCT0) !== 0) return false;
    if (t.ctrl === 1 && (terr[to]! & TF.SANCT1) !== 0) return false;
  }
  return true;
}

function movementTypes(p: PPiece): PieceType[] {
  const base = p.prof?.as ?? [p.type];
  const add = p.prof?.add;
  if (!add || add.length === 0) return base;
  const out = base.slice();
  for (const t of add) if (!out.includes(t)) out.push(t);
  return out;
}

function hobbledBlocks(pos: Position, p: PPiece, from: number, to: number): boolean {
  if (!p.prof?.hobbled) return false;
  const rf = (from / pos.w) | 0;
  const rt = (to / pos.w) | 0;
  // Toward its own back rank: White = lower ranks, Black = higher ranks.
  return p.color === 0 ? rt < rf : rt > rf;
}

// ---------------------------------------------------------------------------------------------
// Pseudo-legal generation
// ---------------------------------------------------------------------------------------------

function markParry(m: Move, p: PPiece, cap: PPiece): void {
  if (cap.prof?.parry) m.parry = p.prof?.immune || p.prof?.shielded ? 2 : 1;
}

function push(out: Move[], pos: Position, p: PPiece, from: number, to: number, cap: PPiece | null): void {
  if (hobbledBlocks(pos, p, from, to)) return;
  const m: Move = { board: pos.board, from, to, pid: p.id };
  if (cap) {
    m.cap = cap.id;
    if (cap.sq !== to) m.capSq = cap.sq;
    markParry(m, p, cap);
  }
  out.push(m);
}

function genSlider(
  pos: Position,
  p: PPiece,
  dirs: readonly (readonly [number, number])[],
  maxD: number,
  out: Move[],
): void {
  const { w, h, cells, terrain } = pos;
  const from = p.sq;
  const pf = from % w;
  const pr = (from / w) | 0;
  const cage = pos.rules?.cage ?? null;
  const startCage = cage ? cage[from]! : 0;
  const ghost = !!p.prof?.ghost;
  for (const [df, dr] of dirs) {
    let f = pf;
    let r = pr;
    for (let k = 1; k <= maxD; k++) {
      const pf2 = f;
      f += df;
      r += dr;
      if (f < 0 || r < 0 || f >= w || r >= h) break;
      if (crossesDivide(pos, pf2, f)) break;
      const s = r * w + f;
      if (terrain && (terrain[s]! & SLIDER_BLOCK) !== 0) break;
      if (cage && cage[s] !== startCage) break;
      const t = cells[s];
      if (t) {
        if (t.ctrl !== p.ctrl && canLand(pos, s) && captureAllowed(pos, p, t, from, s))
          push(out, pos, p, from, s, t);
        if (!ghost) break;
        continue;
      }
      if (!terrain || (terrain[s]! & TF.HOLE) === 0) push(out, pos, p, from, s, null);
    }
  }
}

function genLeaper(
  pos: Position,
  p: PPiece,
  offs: readonly (readonly [number, number])[],
  out: Move[],
  knight: boolean,
): void {
  const { w, h, cells } = pos;
  const from = p.sq;
  const pf = from % w;
  const pr = (from / w) | 0;
  const startCage = cageOf(pos, from);
  for (const [df, dr] of offs) {
    const f = pf + df;
    const r = pr + dr;
    if (f < 0 || r < 0 || f >= w || r >= h) continue;
    if (!knight && crossesDivide(pos, pf, f)) continue;
    const s = r * w + f;
    if (!canLand(pos, s)) continue;
    if (cageOf(pos, s) !== startCage) continue;
    const t = cells[s];
    if (t) {
      if (t.ctrl !== p.ctrl && captureAllowed(pos, p, t, from, s)) push(out, pos, p, from, s, t);
    } else push(out, pos, p, from, s, null);
  }
}

// ---------------------------------------------------------------------------------------------
// No Limits dashes (M10)
// ---------------------------------------------------------------------------------------------

/**
 * Where one dash step from `from` by (df, dr) goes: the square, or -1 when it leaves the board,
 * crosses the Great Divide, leaves the Cage or steps toward the back rank while Hobbled.
 */
function dashTarget(pos: Position, p: PPiece, from: number, df: number, dr: number, cage: number): number {
  const w = pos.w;
  const f0 = from % w;
  const f = f0 + df;
  const r = ((from / w) | 0) + dr;
  if (f < 0 || r < 0 || f >= w || r >= pos.h) return -1;
  if (crossesDivide(pos, f0, f)) return -1;
  const s = r * w + f;
  if (cageOf(pos, s) !== cage || hobbledBlocks(pos, p, from, s)) return -1;
  return s;
}

/** A quiet dash step: onto an empty square it may enter (walls and fire stop it). */
function dashOpen(pos: Position, s: number, seen: Uint8Array): boolean {
  if (s < 0 || seen[s] || pos.cells[s]) return false;
  return !pos.terrain || (pos.terrain[s]! & STEP_BLOCK) === 0;
}

/** A strike: one square diagonally onto an enemy piece it may capture there. */
function dashStrike(pos: Position, p: PPiece, from: number, s: number): PPiece | null {
  if (s < 0 || !canLand(pos, s)) return null;
  const t = pos.cells[s];
  if (!t || t.ctrl === p.ctrl || !captureAllowed(pos, p, t, from, s)) return null;
  return t;
}

/**
 * Every square a dash from `start` can stop on within `max` quiet steps (never back over its own
 * trail or `blocked`), with the shortest path there. Breadth first, so paths are as short as can be.
 */
function dashReach(
  pos: Position,
  p: PPiece,
  start: number,
  max: number,
  blocked: number,
  cage: number,
): { sq: number; path: number[] }[] {
  const n = pos.w * pos.h;
  const seen = new Uint8Array(n);
  const prev = new Int16Array(n).fill(-1);
  seen[start] = 1;
  if (blocked >= 0) seen[blocked] = 1;
  const out: { sq: number; path: number[] }[] = [];
  let ring = [start];
  for (let d = 1; d <= max && ring.length; d++) {
    const next: number[] = [];
    for (const at of ring) {
      for (const [df, dr] of R_DIRS) {
        const s = dashTarget(pos, p, at, df, dr, cage);
        if (!dashOpen(pos, s, seen)) continue;
        seen[s] = 1;
        prev[s] = at;
        next.push(s);
        if (canLand(pos, s)) {
          const path: number[] = [];
          for (let q = s; q !== start; q = prev[q]!) path.push(q);
          path.reverse();
          out.push({ sq: s, path });
        }
      }
    }
    ring = next;
  }
  return out;
}

/**
 * Exactly `steps` quiet steps from `start` (a self-avoiding path), then a strike from the last
 * square: the seventh-step capture. Depth first; each victim is reported once per path end.
 * A branch is cut once it can no longer end diagonally next to an enemy piece not yet struck
 * (by distance and the board's colouring), which only ever drops repeats of a victim already
 * reported, so the result is the same as the full walk.
 */
function dashLongStrikes(
  pos: Position,
  p: PPiece,
  start: number,
  steps: number,
  seen: Uint8Array,
  cage: number,
  visit: (path: number[], victim: PPiece, sq: number) => void,
): void {
  const w = pos.w;
  // Every piece it might strike (a parrying Terry is never the end of a dash, DECISIONS M10).
  const open: number[] = [];
  for (let s = 0; s < pos.cells.length; s++) {
    const t = pos.cells[s];
    if (t && t.ctrl !== p.ctrl && !t.prof?.parry) open.push(s);
  }
  const struck = new Uint8Array(pos.cells.length);
  let left = open.length;
  /** Can `rem` more quiet steps from `at` and a diagonal strike still reach one not yet struck? */
  const inReach = (at: number, rem: number): boolean => {
    const af = at % w;
    const ar = (at / w) | 0;
    for (const t of open) {
      if (struck[t]) continue;
      const d = Math.abs((t % w) - af) + Math.abs(((t / w) | 0) - ar);
      if (d <= rem + 2 && ((d - rem) & 1) === 0) return true;
    }
    return false;
  };
  const path: number[] = [];
  const walk = (at: number): void => {
    if (path.length === steps) {
      for (const [df, dr] of B_DIRS) {
        const s = dashTarget(pos, p, at, df, dr, cage);
        if (s < 0 || seen[s]) continue;
        const v = dashStrike(pos, p, at, s);
        if (!v || v.prof?.parry) continue;
        visit(path, v, s);
        if (!struck[s]) {
          struck[s] = 1;
          left--;
        }
      }
      return;
    }
    if (!left || !inReach(at, steps - path.length)) return;
    for (const [df, dr] of R_DIRS) {
      const s = dashTarget(pos, p, at, df, dr, cage);
      if (!dashOpen(pos, s, seen)) continue;
      seen[s] = 1;
      path.push(s);
      walk(s);
      path.pop();
      seen[s] = 0;
    }
  };
  walk(start);
}

/**
 * Does `path` run the dash `m` (a legal outcome: where it stops, what it strikes)? The same steps
 * the generator takes: quiet steps forward, back, left or right onto open squares, never over its
 * own trail; strikes diagonally on the first step (`m.cap1`) and on the last (`m.cap`: the
 * seventh, or a dash that is a single strike). The DASH action runs the player's own path when
 * this holds.
 */
export function dashPathOk(pos: Position, m: Move, path: readonly number[]): boolean {
  const p = pos.cells[m.from];
  const n = pos.w * pos.h;
  if (!p || path.length === 0 || path.length > DASH_STEPS || path[path.length - 1] !== m.to) return false;
  if (m.cap1 !== undefined && path.length < 2) return false;
  if (m.cap !== undefined && path.length > 1 && path.length !== DASH_STEPS) return false;
  const cage = cageOf(pos, m.from);
  const w = pos.w;
  const seen = new Uint8Array(n);
  seen[m.from] = 1;
  let at = m.from;
  for (let i = 0; i < path.length; i++) {
    const s = path[i]!;
    if (!Number.isInteger(s) || s < 0 || s >= n || seen[s]) return false;
    const df = (s % w) - (at % w);
    const dr = ((s / w) | 0) - ((at / w) | 0);
    const strike = i === 0 && m.cap1 !== undefined ? m.cap1 : i === path.length - 1 ? m.cap : undefined;
    if (strike !== undefined) {
      if (Math.abs(df) !== 1 || Math.abs(dr) !== 1 || dashTarget(pos, p, at, df, dr, cage) !== s)
        return false;
      if (dashStrike(pos, p, at, s)?.id !== strike) return false;
    } else {
      if (Math.abs(df) + Math.abs(dr) !== 1 || dashTarget(pos, p, at, df, dr, cage) !== s) return false;
      if (!dashOpen(pos, s, seen)) return false;
    }
    seen[s] = 1;
    at = s;
  }
  return m.cap !== undefined || canLand(pos, m.to);
}

/**
 * No Limits (M10). One move is a dash of up to `max` steps, each one square forward, back, left
 * or right onto an empty square, never back over its own trail. It captures only diagonally, and
 * only on its first step and on its seventh. Moves are the distinct outcomes (where it stops and
 * what it took), each with one path that gets there; the player may run any other path to the
 * same outcome. In a realm (`plain`) it is a one-square stepper with ordinary moves.
 */
function genDash(pos: Position, p: PPiece, out: Move[], max: number, plain: boolean, only: DashGen): void {
  const from = p.sq;
  const cage = cageOf(pos, from);
  const n = pos.w * pos.h;
  const seen = new Set<string>();
  const add = (to: number, path: number[], cap1: PPiece | null, cap: PPiece | null): void => {
    const key = `${to}:${cap1?.id ?? ''}:${cap?.id ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    const m: Move = { board: pos.board, from, to, pid: p.id };
    if (!plain) m.path = path;
    if (cap1) m.cap1 = cap1.id;
    if (cap) {
      m.cap = cap.id;
      markParry(m, p, cap);
    }
    out.push(m);
  };

  // Quiet dashes: anywhere within `max` steps.
  if (only === 'all') for (const r of dashReach(pos, p, from, max, -1, cage)) add(r.sq, r.path, null, null);

  // A first-step strike: the dash may end there, or run on (not after a parry).
  const firsts: { v: PPiece; sq: number }[] = [];
  for (const [df, dr] of B_DIRS) {
    const s = dashTarget(pos, p, from, df, dr, cage);
    const v = dashStrike(pos, p, from, s);
    if (!v) continue;
    add(s, [s], null, v);
    if (!v.prof?.parry && max > 1) firsts.push({ v, sq: s });
  }
  if (plain || max < DASH_STEPS || only === 'near') return;
  if (only === 'all')
    for (const f of firsts) {
      // the victim is gone: the square is free to run on from
      pos.cells[f.sq] = null;
      for (const r of dashReach(pos, p, f.sq, max - 1, from, cage)) add(r.sq, [f.sq, ...r.path], f.v, null);
      pos.cells[f.sq] = f.v;
    }

  // A seventh-step strike: six quiet steps, then the capture.
  const trail = new Uint8Array(n);
  trail[from] = 1;
  dashLongStrikes(pos, p, from, DASH_STEPS - 1, trail, cage, (path, v, s) => add(s, [...path, s], null, v));
  // Both: strike, five quiet steps, strike.
  for (const f of firsts) {
    pos.cells[f.sq] = null;
    trail[f.sq] = 1;
    dashLongStrikes(pos, p, f.sq, DASH_STEPS - 2, trail, cage, (path, v, s) =>
      add(s, [f.sq, ...path, s], f.v, v),
    );
    trail[f.sq] = 0;
    pos.cells[f.sq] = f.v;
  }
}

function pushPawn(
  out: Move[],
  pos: Position,
  p: PPiece,
  from: number,
  to: number,
  cap: PPiece | null,
  promote: boolean,
  extra?: Partial<Move>,
): void {
  if (hobbledBlocks(pos, p, from, to)) return;
  if (promote) {
    for (const promo of PROMOS) {
      const m: Move = { board: pos.board, from, to, pid: p.id, promo };
      if (cap) {
        m.cap = cap.id;
        if (cap.sq !== to) m.capSq = cap.sq;
        markParry(m, p, cap);
      }
      out.push(m);
    }
    return;
  }
  const m: Move = { board: pos.board, from, to, pid: p.id, ...extra };
  if (cap) {
    m.cap = cap.id;
    if (cap.sq !== to) m.capSq = cap.sq;
    markParry(m, p, cap);
  }
  out.push(m);
}

function genPawn(pos: Position, p: PPiece, out: Move[]): void {
  const { w, h, cells, terrain } = pos;
  const from = p.sq;
  const f = from % w;
  const r = (from / w) | 0;
  const dir = pawnDir(pos, p);
  const prof = p.prof;
  const rev = !!pos.rules?.reverseGravity;
  const lastRank = dir === 1 ? h - 1 : 0;
  const canPromo = !pos.realm && !p.noPromote && !rev;
  const startCage = cageOf(pos, from);
  const capped = startCapped(pos, from);

  // Forward (non-capturing).
  if (!prof?.needled) {
    let maxSteps = 1;
    let standardDouble = false;
    if (!capped) {
      if (!rev && r === (dir === 1 ? 1 : h - 2)) {
        maxSteps = 2;
        standardDouble = true;
      }
      const rallyFlag = p.ctrl === 0 ? TF.RALLY0 : p.ctrl === 1 ? TF.RALLY1 : 0;
      if (terrain && rallyFlag && (terrain[from]! & rallyFlag) !== 0 && !prof?.rallied)
        maxSteps = Math.max(maxSteps, 2);
      if (prof?.doubleTime && !p.moved) maxSteps = Math.max(maxSteps, 3);
    }
    for (let k = 1; k <= maxSteps; k++) {
      const rr = r + dir * k;
      if (rr < 0 || rr >= h) break;
      const s = rr * w + f;
      if (cells[s]) break;
      if (terrain && (terrain[s]! & (STEP_BLOCK | TF.HOLE)) !== 0) break;
      if (cageOf(pos, s) !== startCage) break;
      const promote = canPromo && rr === lastRank;
      const isDouble = k === 2 && standardDouble && !pos.realm;
      pushPawn(out, pos, p, from, s, null, promote, isDouble ? { double: true } : undefined);
    }
  }

  // Diagonal captures (+ en passant).
  const rr = r + dir;
  if (rr >= 0 && rr < h) {
    for (const df of [-1, 1]) {
      const ff = f + df;
      if (ff < 0 || ff >= w) continue;
      if (crossesDivide(pos, f, ff)) continue;
      const s = rr * w + ff;
      if (cageOf(pos, s) !== startCage) continue;
      if (!canLand(pos, s)) continue;
      const t = cells[s];
      if (t) {
        if (t.ctrl !== p.ctrl && captureAllowed(pos, p, t, from, s))
          pushPawn(out, pos, p, from, s, t, canPromo && rr === lastRank);
      } else if (pos.ep && pos.ep.sq === s && !pos.realm) {
        const victimSq = r * w + ff;
        const v = cells[victimSq];
        if (v && v.id === pos.ep.pid && v.ctrl !== p.ctrl && captureAllowed(pos, p, v, from, s))
          pushPawn(out, pos, p, from, s, v, false, { ep: true });
      }
    }
    // Brawler: may capture straight forward this turn.
    if (prof?.brawler) {
      const s = rr * w + f;
      const t = cells[s];
      if (
        t &&
        t.ctrl !== p.ctrl &&
        canLand(pos, s) &&
        cageOf(pos, s) === startCage &&
        captureAllowed(pos, p, t, from, s)
      )
        pushPawn(out, pos, p, from, s, t, canPromo && rr === lastRank);
    }
  }

  // Sidewinder: may step one square sideways this turn (non-capturing).
  if (prof?.sidewinder) {
    for (const df of [-1, 1]) {
      const ff = f + df;
      if (ff < 0 || ff >= w || crossesDivide(pos, f, ff)) continue;
      const s = r * w + ff;
      if (!cells[s] && canLand(pos, s) && cageOf(pos, s) === startCage)
        pushPawn(out, pos, p, from, s, null, false);
    }
  }
}

function genKing(pos: Position, p: PPiece, out: Move[], side: Side): void {
  genLeaper(pos, p, K_OFF, out, false);
  const { w, cells } = pos;
  const from = p.sq;
  const f = from % w;
  const r = (from / w) | 0;

  // King's Stride: up to two squares in a straight line, never through check.
  if (p.prof?.kingStride && !startCapped(pos, from)) {
    for (const [df, dr] of K_OFF) {
      const f1 = f + df;
      const r1 = r + dr;
      const f2 = f + 2 * df;
      const r2 = r + 2 * dr;
      if (f2 < 0 || r2 < 0 || f2 >= w || r2 >= pos.h) continue;
      if (crossesDivide(pos, f, f1) || crossesDivide(pos, f1, f2)) continue;
      const mid = r1 * w + f1;
      const s = r2 * w + f2;
      if (cells[mid] || (pos.terrain && (pos.terrain[mid]! & STEP_BLOCK) !== 0)) continue;
      if (!canLand(pos, s) || cageOf(pos, s) !== cageOf(pos, from) || cageOf(pos, mid) !== cageOf(pos, from))
        continue;
      if (squareAttackedWithout(pos, mid, side, p)) continue;
      const t = cells[s];
      if (t) {
        if (t.ctrl !== p.ctrl && captureAllowed(pos, p, t, from, s)) push(out, pos, p, from, s, t);
      } else push(out, pos, p, from, s, null);
    }
  }

  // Castling (standard geometry only: king on the e-file, rooks on a/h).
  if (p.type !== 'K' || p.moved || pos.realm || pos.noCastle[side] || p.prof?.frozen) return;
  const backRank = side === 0 ? 0 : pos.h - 1;
  if (r !== backRank || f !== 4 || pos.w !== 8) return;
  if (startCapped(pos, from)) return;
  if (squareAttackedWithout(pos, from, side, null)) return;
  for (const [rookFile, kingTo, rookTo, between] of [
    [7, 6, 5, [5, 6]],
    [0, 2, 3, [1, 2, 3]],
  ] as const) {
    const rsq = backRank * w + rookFile;
    const rook = cells[rsq];
    if (!rook || rook.type !== 'R' || rook.moved || rook.ctrl !== side || rook.color !== side) continue;
    if (rook.prof?.frozen) continue;
    let ok = true;
    for (const bf of between) {
      const s = backRank * w + bf;
      if (cells[s] || (pos.terrain && pos.terrain[s] !== 0) || cageOf(pos, s) !== cageOf(pos, from))
        ok = false;
    }
    if (!ok) continue;
    if (crossesDivide(pos, f, kingTo) || crossesDivide(pos, rookFile, rookTo)) continue;
    const step = kingTo > f ? 1 : -1;
    for (let kf = f + step; ; kf += step) {
      if (squareAttackedWithout(pos, backRank * w + kf, side, p)) ok = false;
      if (kf === kingTo) break;
    }
    if (!ok) continue;
    out.push({
      board: pos.board,
      from,
      to: backRank * w + kingTo,
      pid: p.id,
      castle: { rid: rook.id, rfrom: rsq, rto: backRank * w + rookTo },
    });
  }
}

function genPieceMoves(pos: Position, p: PPiece, out: Move[], side: Side, dashes: DashGen = 'all'): void {
  const prof = p.prof;
  if (prof?.frozen) return;
  const types = movementTypes(p);
  const start = out.length;
  const capped = startCapped(pos, p.sq);
  for (const t of types) {
    switch (t) {
      case 'P':
        genPawn(pos, p, out);
        break;
      case 'N':
        genLeaper(pos, p, N_OFF, out, true);
        break;
      case 'B':
        genSlider(pos, p, B_DIRS, prof?.slowed || capped ? 1 : 99, out);
        break;
      case 'R':
        genSlider(pos, p, R_DIRS, prof?.slowed || capped ? 1 : 99, out);
        break;
      case 'Q':
        genSlider(pos, p, Q_DIRS, prof?.slowed || capped ? 1 : 99, out);
        break;
      case 'K':
        if (p.type === 'K') genKing(pos, p, out, side);
        else genLeaper(pos, p, K_OFF, out, false);
        break;
      case 'D':
        genSlider(pos, p, Q_DIRS, capped ? 1 : 99, out);
        genLeaper(pos, p, N_OFF, out, true);
        break;
      case 'T':
        genSlider(pos, p, Q_DIRS, prof?.slowed || capped ? 1 : 2, out);
        break;
      case 'U':
        genLeaper(pos, p, U_OFF[p.ctrl === 1 ? 1 : 0], out, false);
        break;
      case 'L':
        genDash(pos, p, out, pos.realm || prof?.slowed || capped ? 1 : DASH_STEPS, pos.realm, dashes);
        break;
    }
  }
  if (types.length > 1) dedupe(out, start);
}

function dedupe(out: Move[], start: number): void {
  const seen = new Set<string>();
  let j = start;
  for (let i = start; i < out.length; i++) {
    const m = out[i]!;
    const key = `${m.to}:${m.promo ?? ''}:${m.castle ? 'c' : ''}:${m.path ? `d${m.cap1 ?? ''}:${m.cap ?? ''}` : ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out[j++] = m;
  }
  out.length = j;
}

export function genPseudo(pos: Position, side: Controller, dashes: DashGen = 'all'): Move[] {
  const out: Move[] = [];
  for (const p of pos.pieces) {
    if (p.sq < 0 || p.ctrl !== side) continue;
    genPieceMoves(pos, p, out, side === 2 ? 0 : side, dashes);
  }
  return out;
}

export function genPseudoFor(pos: Position, p: PPiece): Move[] {
  const out: Move[] = [];
  if (p.sq >= 0) genPieceMoves(pos, p, out, p.ctrl === 2 ? 0 : (p.ctrl as Side));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Attack detection (geometry only)
// ---------------------------------------------------------------------------------------------

function sliderHits(
  pos: Position,
  p: PPiece,
  df: number,
  dr: number,
  maxD: number,
  diag: boolean,
  orth: boolean,
): boolean {
  const adf = Math.abs(df);
  const adr = Math.abs(dr);
  const isOrth = df === 0 || dr === 0;
  const isDiag = adf === adr;
  if (!((orth && isOrth) || (diag && isDiag))) return false;
  const dist = Math.max(adf, adr);
  if (dist === 0 || dist > maxD) return false;
  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  const { w, cells, terrain } = pos;
  const cage = pos.rules?.cage ?? null;
  const startCage = cage ? cage[p.sq]! : 0;
  const ghost = !!p.prof?.ghost;
  let f = p.sq % w;
  let r = (p.sq / w) | 0;
  for (let k = 1; k < dist; k++) {
    const f2 = f + sf;
    if (crossesDivide(pos, f, f2)) return false;
    f = f2;
    r += sr;
    const s = r * w + f;
    if (terrain && (terrain[s]! & SLIDER_BLOCK) !== 0) return false;
    if (cage && cage[s] !== startCage) return false;
    if (cells[s] && !ghost) return false;
  }
  if (crossesDivide(pos, f, f + sf)) return false;
  return true;
}

/** Plain-chess ray walk: are all squares strictly between `from` and the target empty? */
function clearRay(pos: Position, from: number, sf: number, sr: number, dist: number): boolean {
  const step = sr * pos.w + sf;
  let s = from;
  for (let k = 1; k < dist; k++) {
    s += step;
    if (pos.cells[s]) return false;
  }
  return true;
}

function attacksAs(
  pos: Position,
  p: PPiece,
  t: PieceType,
  pf: number,
  tf: number,
  df: number,
  dr: number,
  capped: boolean,
): boolean {
  const adf = df < 0 ? -df : df;
  const adr = dr < 0 ? -dr : dr;
  switch (t) {
    case 'P':
      return dr === pawnDir(pos, p) && adf === 1 && !crossesDivide(pos, pf, tf);
    case 'N':
      return (adf === 1 && adr === 2) || (adf === 2 && adr === 1);
    case 'K':
      return (adf | adr) === 1 && !crossesDivide(pos, pf, tf);
    case 'B':
      return sliderHits(pos, p, df, dr, p.prof?.slowed || capped ? 1 : 99, true, false);
    case 'R':
      return sliderHits(pos, p, df, dr, p.prof?.slowed || capped ? 1 : 99, false, true);
    case 'Q':
      return sliderHits(pos, p, df, dr, p.prof?.slowed || capped ? 1 : 99, true, true);
    case 'D':
      return (
        (adf === 1 && adr === 2) ||
        (adf === 2 && adr === 1) ||
        sliderHits(pos, p, df, dr, capped ? 1 : 99, true, true)
      );
    case 'T':
      return sliderHits(pos, p, df, dr, p.prof?.slowed || capped ? 1 : 2, true, true);
    case 'U':
      return (
        ((df === 0 && dr === (p.ctrl === 1 ? -1 : 1)) || (dr === 0 && adf === 1)) &&
        !crossesDivide(pos, pf, tf)
      );
    case 'L':
      // No Limits threatens what its first step could strike: the four diagonal neighbours.
      return adf === 1 && adr === 1 && !crossesDivide(pos, pf, tf);
  }
}

/** Does `p` attack `target` (geometry only; permissions ignored)? */
export function attacks(pos: Position, p: PPiece, target: number): boolean {
  if (p.sq < 0 || p.sq === target) return false;
  const w = pos.w;
  const pf = p.sq % w;
  const tf = target % w;
  const df = tf - pf;
  const dr = ((target / w) | 0) - ((p.sq / w) | 0);

  // Fast path: no modifiers anywhere on the board and none on this piece.
  if (!p.prof && !pos.terrain && !pos.rules) {
    const adf = df < 0 ? -df : df;
    const adr = dr < 0 ? -dr : dr;
    switch (p.type) {
      case 'P':
        return adf === 1 && dr === (p.ctrl === 1 ? -1 : 1);
      case 'N':
        return (adf === 1 && adr === 2) || (adf === 2 && adr === 1);
      case 'K':
        return (adf | adr) === 1;
      case 'B':
        return adf === adr && clearRay(pos, p.sq, Math.sign(df), Math.sign(dr), adf);
      case 'R':
        return (df === 0 || dr === 0) && clearRay(pos, p.sq, Math.sign(df), Math.sign(dr), adf + adr);
      case 'Q':
        if (adf === adr) return clearRay(pos, p.sq, Math.sign(df), Math.sign(dr), adf);
        if (df === 0 || dr === 0) return clearRay(pos, p.sq, Math.sign(df), Math.sign(dr), adf + adr);
        return false;
      case 'D':
      case 'T':
      case 'U':
      case 'L':
        return attacksAs(pos, p, p.type, pf, tf, df, dr, false);
    }
  }

  if (pos.rules?.cage && cageOf(pos, target) !== cageOf(pos, p.sq)) return false;
  const capped = startCapped(pos, p.sq);
  const as = p.prof?.as;
  if (as) {
    for (const t of as) if (attacksAs(pos, p, t, pf, tf, df, dr, capped)) return true;
  } else if (attacksAs(pos, p, p.type, pf, tf, df, dr, capped)) return true;
  const add = p.prof?.add;
  if (add) for (const t of add) if (attacksAs(pos, p, t, pf, tf, df, dr, capped)) return true;
  return false;
}

/** Is `sq` attacked by any piece not controlled by `defender`? */
export function isAttacked(pos: Position, sq: number, defender: Side): boolean {
  const ps = pos.pieces;
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i]!;
    if (p.sq < 0 || p.ctrl === defender) continue;
    if (attacks(pos, p, sq)) return true;
  }
  return false;
}

/** Attack test with `lift` temporarily removed from the board (king path checks). */
function squareAttackedWithout(pos: Position, sq: number, defender: Side, lift: PPiece | null): boolean {
  if (!lift) return isAttacked(pos, sq, defender);
  const at = lift.sq;
  pos.cells[at] = null;
  lift.sq = -1;
  const res = isAttacked(pos, sq, defender);
  lift.sq = at;
  pos.cells[at] = lift;
  return res;
}

export function inCheck(pos: Position, side: Side): boolean {
  const k = pos.kings[side];
  if (!k || k.sq < 0) return false;
  return isAttacked(pos, k.sq, side);
}

/** All pieces (not controlled by `defender`) attacking `sq`. */
export function attackersOf(pos: Position, sq: number, defender: Side): PPiece[] {
  return pos.pieces.filter((p) => p.sq >= 0 && p.ctrl !== defender && attacks(pos, p, sq));
}

// ---------------------------------------------------------------------------------------------
// Make / unmake
// ---------------------------------------------------------------------------------------------

export interface Undo {
  cap: PPiece | null;
  /** A dash's first-step victim (M10). */
  cap1?: PPiece | null;
  ep: Position['ep'];
  moved: boolean;
  type: PieceType;
  rook: PPiece | null;
  rookMoved: boolean;
  /** Parried capture: the capturer that was lifted off (parry 1), or the mover left in place. */
  parried?: PPiece;
}

/** A parried capture (M9): the capturer is destroyed (1) or stays put (2); the victim stays. */
function makeParried(pos: Position, m: Move): PPiece {
  const p = pos.cells[m.from]!;
  if (m.parry === 1) {
    pos.cells[m.from] = null;
    p.sq = -1;
  }
  return p;
}

function unmakeParried(pos: Position, m: Move, p: PPiece): void {
  if (m.parry === 1) {
    pos.cells[m.from] = p;
    p.sq = m.from;
  }
}

export function makeMove(pos: Position, m: Move): Undo {
  const p = pos.cells[m.from]!;
  const u: Undo = { cap: null, ep: pos.ep, moved: p.moved, type: p.type, rook: null, rookMoved: false };
  if (m.parry) {
    u.parried = makeParried(pos, m);
    pos.ep = null;
    return u;
  }
  if (m.cap1 !== undefined) u.cap1 = liftCap1(pos, m);
  if (m.cap !== undefined) {
    const cs = m.capSq ?? m.to;
    const c = pos.cells[cs]!;
    u.cap = c;
    pos.cells[cs] = null;
    c.sq = -1;
  }
  pos.cells[m.from] = null;
  pos.cells[m.to] = p;
  p.sq = m.to;
  p.moved = true;
  if (m.promo) p.type = m.promo;
  if (m.castle) {
    const rook = pos.cells[m.castle.rfrom]!;
    u.rook = rook;
    u.rookMoved = rook.moved;
    pos.cells[m.castle.rfrom] = null;
    pos.cells[m.castle.rto] = rook;
    rook.sq = m.castle.rto;
    rook.moved = true;
  }
  pos.ep = m.double ? { sq: (m.from + m.to) / 2, pid: p.id } : null;
  return u;
}

export function unmakeMove(pos: Position, m: Move, u: Undo): void {
  if (u.parried) {
    unmakeParried(pos, m, u.parried);
    pos.ep = u.ep;
    return;
  }
  const p = pos.cells[m.to]!;
  pos.cells[m.to] = null;
  pos.cells[m.from] = p;
  p.sq = m.from;
  p.moved = u.moved;
  p.type = u.type;
  if (u.cap) {
    const cs = m.capSq ?? m.to;
    pos.cells[cs] = u.cap;
    u.cap.sq = cs;
  }
  if (u.cap1) dropCap1(pos, m, u.cap1);
  if (m.castle && u.rook) {
    pos.cells[m.castle.rto] = null;
    pos.cells[m.castle.rfrom] = u.rook;
    u.rook.sq = m.castle.rfrom;
    u.rook.moved = u.rookMoved;
  }
  pos.ep = u.ep;
}

/** Take a dash's first-step victim off (its square is the first of the path). */
function liftCap1(pos: Position, m: Move): PPiece {
  const s = m.path![0]!;
  const c = pos.cells[s]!;
  pos.cells[s] = null;
  c.sq = -1;
  return c;
}

function dropCap1(pos: Position, m: Move, c: PPiece): void {
  const s = m.path![0]!;
  pos.cells[s] = c;
  c.sq = s;
}

/** Board-only make for legality tests (no flags/ep/type updates). */
function makeLite(pos: Position, m: Move): PPiece | null {
  const p = pos.cells[m.from]!;
  let cap: PPiece | null = null;
  if (m.cap1 !== undefined) liftCap1(pos, m);
  if (m.cap !== undefined) {
    const cs = m.capSq ?? m.to;
    cap = pos.cells[cs]!;
    pos.cells[cs] = null;
    cap.sq = -1;
  }
  pos.cells[m.from] = null;
  pos.cells[m.to] = p;
  p.sq = m.to;
  if (m.castle) {
    const rook = pos.cells[m.castle.rfrom]!;
    pos.cells[m.castle.rfrom] = null;
    pos.cells[m.castle.rto] = rook;
    rook.sq = m.castle.rto;
  }
  return cap;
}

function unmakeLite(pos: Position, m: Move, cap: PPiece | null): void {
  const p = pos.cells[m.to]!;
  pos.cells[m.to] = null;
  pos.cells[m.from] = p;
  p.sq = m.from;
  if (m.castle) {
    const rook = pos.cells[m.castle.rto]!;
    pos.cells[m.castle.rto] = null;
    pos.cells[m.castle.rfrom] = rook;
    rook.sq = m.castle.rfrom;
  }
  if (cap) {
    const cs = m.capSq ?? m.to;
    pos.cells[cs] = cap;
    cap.sq = cs;
  }
}

/** Would `side`'s king be attacked after `m`? */
export function leavesInCheck(pos: Position, m: Move, side: Side): boolean {
  if (m.parry) {
    const p = makeParried(pos, m);
    const res = inCheck(pos, side);
    unmakeParried(pos, m, p);
    return res;
  }
  const c1 = m.cap1 !== undefined ? pos.cells[m.path![0]!]! : null;
  const cap = makeLite(pos, m);
  const res = inCheck(pos, side);
  unmakeLite(pos, m, cap);
  if (c1) dropCap1(pos, m, c1);
  return res;
}

export function genLegal(pos: Position, side: Side): Move[] {
  const pseudo = genPseudo(pos, side);
  const out: Move[] = [];
  for (const m of pseudo) if (!leavesInCheck(pos, m, side)) out.push(m);
  return out;
}

/** Fast "has at least one legal move" (short-circuits). */
export function hasLegal(pos: Position, side: Side): boolean {
  for (const p of pos.pieces) {
    if (p.sq < 0 || p.ctrl !== side) continue;
    const ms = genPseudoFor(pos, p);
    for (const m of ms) if (!leavesInCheck(pos, m, side)) return true;
  }
  return false;
}

/** Does making `m` give check to the opponent of `side`? */
export function givesCheck(pos: Position, m: Move, side: Side): boolean {
  const u = makeMove(pos, m);
  const res = inCheck(pos, side === 0 ? 1 : 0);
  unmakeMove(pos, m, u);
  return res;
}

export function perft(pos: Position, side: Side, depth: number): number {
  const moves = genLegal(pos, side);
  if (depth <= 1) return depth === 1 ? moves.length : 1;
  let n = 0;
  const next: Side = side === 0 ? 1 : 0;
  for (const m of moves) {
    const u = makeMove(pos, m);
    n += perft(pos, next, depth - 1);
    unmakeMove(pos, m, u);
  }
  return n;
}
