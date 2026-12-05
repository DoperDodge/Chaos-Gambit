/**
 * Alpha-beta search for the bot (M9): iterative deepening with aspiration windows, principal
 * variation search, a transposition table, quiescence on captures and promotions, check
 * extensions, null-move pruning, late-move reductions, reverse futility and futility pruning,
 * killer and history move ordering. Time comes from an injected clock (`now`), so the code stays
 * free of wall-clock reads; node limits make searches reproducible in tests.
 */
import type { Move, PieceType } from '../engine/types.js';
import { evaluate } from './eval.js';
import type { SearchPos } from './searchpos.js';
import { MG_VALUE, TYPE_INDEX } from './tables.js';

export const MATE = 30000;
export const INF = 32000;
const MATE_BOUND = MATE - 1000;

export interface SearchLimits {
  /** Deepest iteration (default 64). */
  depth?: number;
  /** Stop after about this many nodes. */
  nodes?: number;
  /** Stop after about this many ms (needs `now`). */
  timeMs?: number;
  now?: () => number;
  /** Score every root move exactly (weaker levels pick among them); slower. */
  scoreAll?: boolean;
  /**
   * With `scoreAll`: a root move scoring more than this below the best can't be picked (the
   * level's noise can't lift it that far), so it only needs a bound, which is far cheaper.
   */
  scoreMargin?: number;
  /** Only these root moves (card constraints, extra-move rules). */
  rootFilter?: (m: Move) => boolean;
}

export interface RootScore {
  move: Move;
  score: number;
}

export interface SearchResult {
  best: Move | null;
  score: number;
  depth: number;
  nodes: number;
  pv: Move[];
  /**
   * Root moves with their scores from the last finished iteration (exact with `scoreAll`, apart
   * from upper bounds for moves `scoreMargin` or more below the best; otherwise bounds except the
   * best).
   */
  root: RootScore[];
}

const promoIdx = (p: PieceType | undefined): number =>
  p === 'Q' ? 4 : p === 'R' ? 3 : p === 'B' ? 2 : p === 'N' ? 1 : 0;
/** Compact move code for the TT, killers and history (a dash's first-step strike square too, M10). */
export const moveCode = (m: Move): number =>
  m.from |
  (m.to << 6) |
  (promoIdx(m.promo) << 12) |
  (m.parry ? 1 << 15 : 0) |
  (m.cap1 !== undefined ? (m.path![0]! + 1) << 16 : 0);

/**
 * Does the search treat `m` as a capture? A No Limits dash that strikes on its first step and then
 * runs on (M10) does not: each first-step victim brings dozens of those, one per square the run can
 * end on, and they all take the same piece as the one-step strike, which is always generated too
 * and stands for the capture. So they are ordered, reduced and pruned like quiet moves, and
 * quiescence skips them. A double strike (`cap1` and `cap`) is a capture.
 */
const takes = (m: Move): boolean => m.cap !== undefined;

/**
 * Quiescence plies that may still strike from afar with No Limits (its seventh step or a double
 * strike, M10). Deeper, only its one-step strikes count: it can reach most of the board, so every
 * exchange would otherwise grow into a long chain of cross-board strikes.
 */
const Q_FAR_STRIKES = 2;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

/** Transposition table in typed arrays (one entry per slot, depth-preferred with aging). */
export class TransTable {
  readonly mask: number;
  private readonly lo: Int32Array;
  private readonly hi: Int32Array;
  private readonly mv: Int32Array;
  private readonly sc: Int16Array;
  private readonly dp: Int8Array;
  private readonly fl: Int8Array;
  private readonly age: Uint8Array;
  generation = 0;

  constructor(bits = 18) {
    const n = 1 << bits;
    this.mask = n - 1;
    this.lo = new Int32Array(n);
    this.hi = new Int32Array(n);
    this.mv = new Int32Array(n);
    this.sc = new Int16Array(n);
    this.dp = new Int8Array(n);
    this.fl = new Int8Array(n);
    this.age = new Uint8Array(n);
  }

  clear(): void {
    this.fl.fill(0);
  }

  probe(lo: number, hi: number): number {
    const i = lo & this.mask;
    return this.fl[i] !== 0 && this.lo[i] === lo && this.hi[i] === hi ? i : -1;
  }

  move(i: number): number {
    return this.mv[i]!;
  }
  depth(i: number): number {
    return this.dp[i]!;
  }
  flag(i: number): number {
    return this.fl[i]!;
  }
  score(i: number, ply: number): number {
    const s = this.sc[i]!;
    return s > MATE_BOUND ? s - ply : s < -MATE_BOUND ? s + ply : s;
  }

  store(lo: number, hi: number, depth: number, flag: number, score: number, move: number, ply: number): void {
    const i = lo & this.mask;
    const same = this.lo[i] === lo && this.hi[i] === hi;
    if (this.fl[i] !== 0 && !same && this.age[i] === this.generation && this.dp[i]! > depth) return;
    this.lo[i] = lo;
    this.hi[i] = hi;
    if (move || !same) this.mv[i] = move;
    this.sc[i] = score > MATE_BOUND ? score + ply : score < -MATE_BOUND ? score - ply : score;
    this.dp[i] = depth;
    this.fl[i] = flag;
    this.age[i] = this.generation;
  }
}

class Abort extends Error {}

const valueOf = (t: PieceType): number => MG_VALUE[TYPE_INDEX[t]]! || (t === 'K' ? 2000 : 100);

export class Searcher {
  readonly tt: TransTable;
  private readonly history = new Int32Array(2 * 64 * 64);
  private readonly killers = new Int32Array(2 * 130);
  private nodes = 0;
  private limits: SearchLimits = {};
  private deadline = Infinity;
  private stopped = false;
  private sp!: SearchPos;
  private rootMoves: RootScore[] = [];
  private readonly pvTable: (Move | null)[][] = Array.from({ length: 130 }, () => []);

  constructor(ttBits = 18) {
    this.tt = new TransTable(ttBits);
  }

  search(sp: SearchPos, limits: SearchLimits = {}): SearchResult {
    this.sp = sp;
    this.limits = limits;
    this.nodes = 0;
    this.stopped = false;
    this.deadline = limits.timeMs !== undefined && limits.now ? limits.now() + limits.timeMs : Infinity;
    this.tt.generation = (this.tt.generation + 1) & 0xff;
    this.killers.fill(0);
    for (let i = 0; i < this.history.length; i++) this.history[i] = this.history[i]! >> 3;

    // legal root moves
    const legal: Move[] = [];
    for (const m of sp.pseudo()) {
      if (limits.rootFilter && !limits.rootFilter(m)) continue;
      if (sp.make(m)) {
        sp.unmake();
        legal.push(m);
      }
    }
    this.rootMoves = legal.map((move) => ({ move, score: -INF }));
    const result: SearchResult = {
      best: legal[0] ?? null,
      score: 0,
      depth: 0,
      nodes: 0,
      pv: [],
      root: this.rootMoves,
    };
    if (!legal.length) {
      result.score = sp.inCheck() ? -MATE : 0;
      return result;
    }
    const maxDepth = limits.depth ?? 64;
    let prev = 0;
    for (let depth = 1; depth <= maxDepth; depth++) {
      let score: number;
      // an iteration cut short leaves a mix of depths: keep the last finished one's scores
      const done = depth > 1 && limits.scoreAll ? this.rootMoves.map((rm) => rm.score) : null;
      try {
        if (limits.scoreAll) score = this.scoreAllRoot(depth, limits.scoreMargin ?? INF);
        else if (depth >= 5 && Math.abs(prev) < MATE_BOUND) {
          let delta = 25;
          let alpha = prev - delta;
          let beta = prev + delta;
          for (;;) {
            score = this.root(depth, alpha, beta);
            if (score <= alpha) {
              alpha = Math.max(-INF, alpha - delta);
              delta *= 2;
            } else if (score >= beta) {
              beta = Math.min(INF, beta + delta);
              delta *= 2;
            } else break;
            if (delta > 800) {
              alpha = -INF;
              beta = INF;
            }
          }
        } else score = this.root(depth, -INF, INF);
      } catch (e) {
        if (!(e instanceof Abort)) throw e;
        if (done) this.rootMoves.forEach((rm, i) => (rm.score = done[i]!));
        break;
      }
      prev = score;
      this.rootMoves.sort((a, b) => b.score - a.score);
      result.best = this.rootMoves[0]!.move;
      result.score = score;
      result.depth = depth;
      result.pv = this.pvTable[0]!.filter((m): m is Move => m !== null);
      if (Math.abs(score) > MATE_BOUND && depth > 2 && MATE - Math.abs(score) < depth) break;
      if (this.softStop()) break;
    }
    result.nodes = this.nodes;
    result.root = this.rootMoves;
    return result;
  }

  /** Don't start an iteration that can't finish. */
  private softStop(): boolean {
    const l = this.limits;
    if (l.nodes !== undefined && this.nodes * 2 > l.nodes) return true;
    if (l.now && this.deadline !== Infinity && l.now() > this.deadline - (l.timeMs ?? 0) * 0.5) return true;
    return false;
  }

  private checkStop(): void {
    const l = this.limits;
    if (l.nodes !== undefined && this.nodes >= l.nodes) this.stopped = true;
    else if ((this.nodes & 1023) === 0 && l.now && l.now() > this.deadline) this.stopped = true;
    if (this.stopped) throw new Abort();
  }

  private root(depth: number, alpha: number, beta: number): number {
    const sp = this.sp;
    const ttMove = this.ttMoveAt();
    // best previous move first, then the rest by the last iteration's scores
    this.rootMoves.sort((a, b) => {
      const ta = moveCode(a.move) === ttMove ? 1 : 0;
      const tb = moveCode(b.move) === ttMove ? 1 : 0;
      return tb - ta || b.score - a.score;
    });
    let best = -INF;
    const inCheck = sp.inCheck();
    for (let i = 0; i < this.rootMoves.length; i++) {
      const rm = this.rootMoves[i]!;
      sp.make(rm.move);
      let score: number;
      const ext = inCheck ? 1 : 0;
      if (i === 0) score = -this.negamax(depth - 1 + ext, -beta, -alpha, 1, true);
      else {
        score = -this.negamax(depth - 1 + ext, -alpha - 1, -alpha, 1, true);
        if (score > alpha && score < beta) score = -this.negamax(depth - 1 + ext, -beta, -alpha, 1, true);
      }
      sp.unmake();
      rm.score = i === 0 || score > alpha ? score : -INF + 1000 - i; // keep order for non-best moves
      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          this.updatePv(0, rm.move);
          if (score >= beta) break;
        }
      }
    }
    this.tt.store(
      sp.lo,
      sp.hi,
      depth,
      best >= beta ? TT_LOWER : TT_EXACT,
      best,
      moveCode(this.rootMoves.reduce((a, b) => (b.score > a.score ? b : a)).move),
      0,
    );
    return best;
  }

  /**
   * A score for every root move (full window), best moves of the last iteration first. A move that
   * can't come within `margin` of the best so far is only proven to be below that (a null window).
   */
  private scoreAllRoot(depth: number, margin: number): number {
    const sp = this.sp;
    let best = -INF;
    for (const rm of this.rootMoves) {
      sp.make(rm.move);
      const ext = sp.inCheck() ? 1 : 0;
      const floor = best - margin;
      if (floor > -MATE_BOUND) {
        rm.score = -this.negamax(depth - 1 + ext, -floor - 1, -floor, 1, true);
        if (rm.score > floor) rm.score = -this.negamax(depth - 1 + ext, -INF, INF, 1, true);
      } else rm.score = -this.negamax(depth - 1 + ext, -INF, INF, 1, true);
      sp.unmake();
      if (rm.score > best) {
        best = rm.score;
        this.updatePv(0, rm.move);
      }
    }
    return best;
  }

  private ttMoveAt(): number {
    const i = this.tt.probe(this.sp.lo, this.sp.hi);
    return i >= 0 ? this.tt.move(i) : 0;
  }

  private updatePv(ply: number, m: Move): void {
    const row = this.pvTable[ply]!;
    const next = this.pvTable[ply + 1] ?? [];
    row.length = 0;
    row.push(m, ...next);
    if (ply + 1 < this.pvTable.length) this.pvTable[ply + 1]!.length = 0;
  }

  private negamax(depth: number, alpha: number, beta: number, ply: number, allowNull: boolean): number {
    const sp = this.sp;
    this.pvTable[ply]!.length = 0;
    if (depth <= 0) return this.qsearch(alpha, beta, ply, 0);
    this.nodes++;
    this.checkStop();
    if (sp.halfmove >= 100 || sp.repeated()) return 0;
    if (ply >= 120) return evaluate(sp);
    // mate distance pruning
    alpha = Math.max(alpha, -MATE + ply);
    beta = Math.min(beta, MATE - ply - 1);
    if (alpha >= beta) return alpha;

    const pvNode = beta - alpha > 1;
    const ti = this.tt.probe(sp.lo, sp.hi);
    let ttMove = 0;
    if (ti >= 0) {
      ttMove = this.tt.move(ti);
      if (!pvNode && this.tt.depth(ti) >= depth) {
        const s = this.tt.score(ti, ply);
        const f = this.tt.flag(ti);
        if (f === TT_EXACT || (f === TT_LOWER && s >= beta) || (f === TT_UPPER && s <= alpha)) return s;
      }
    }
    const inCheck = sp.inCheck();
    const stat = inCheck ? -INF : evaluate(sp);

    if (!pvNode && !inCheck) {
      // reverse futility: far above beta at shallow depth
      if (depth <= 6 && stat - 85 * depth >= beta && Math.abs(beta) < MATE_BOUND) return stat;
      // null move
      if (allowNull && depth >= 3 && stat >= beta && sp.hasPieces(sp.stm)) {
        const r = 3 + (depth >= 7 ? 1 : 0);
        sp.makeNull();
        const s = -this.negamax(depth - 1 - r, -beta, -beta + 1, ply + 1, false);
        sp.unmakeNull();
        if (s >= beta) return Math.abs(s) > MATE_BOUND ? beta : s;
      }
    }

    const moves = sp.pseudo();
    const scores = this.orderScores(moves, ttMove, ply);
    let best = -INF;
    let bestCode = 0;
    let legal = 0;
    const alpha0 = alpha;
    const futile = !pvNode && !inCheck && depth <= 2 && stat + 120 * depth <= alpha;
    let quietsTried = 0;
    for (let n = 0; n < moves.length; n++) {
      // selection sort step
      let bi = n;
      for (let j = n + 1; j < moves.length; j++) if (scores[j]! > scores[bi]!) bi = j;
      if (bi !== n) {
        const tm = moves[n]!;
        moves[n] = moves[bi]!;
        moves[bi] = tm;
        const ts = scores[n]!;
        scores[n] = scores[bi]!;
        scores[bi] = ts;
      }
      const m = moves[n]!;
      const quiet = !takes(m) && !m.promo;
      if (futile && quiet && legal > 0) continue;
      // late move pruning at shallow depth
      if (!pvNode && !inCheck && quiet && depth <= 3 && quietsTried > 3 + depth * depth * 2 && legal > 0)
        continue;
      if (!sp.make(m)) continue;
      legal++;
      if (quiet) quietsTried++;
      const givesCheck = sp.inCheck();
      const ext = givesCheck ? 1 : 0;
      let score: number;
      if (legal === 1) score = -this.negamax(depth - 1 + ext, -beta, -alpha, ply + 1, true);
      else {
        let r = 0;
        if (depth >= 3 && quiet && !inCheck && !givesCheck && legal > 3) {
          r = (1 + (Math.log(depth) * Math.log(legal)) / 2.2) | 0;
          if (pvNode) r--;
          if (scores[n]! >= 80000) r--; // killers
          r = Math.max(0, Math.min(r, depth - 2));
        }
        score = -this.negamax(depth - 1 - r + ext, -alpha - 1, -alpha, ply + 1, true);
        if (r > 0 && score > alpha) score = -this.negamax(depth - 1 + ext, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && score < beta)
          score = -this.negamax(depth - 1 + ext, -beta, -alpha, ply + 1, true);
      }
      sp.unmake();
      if (score > best) {
        best = score;
        bestCode = moveCode(m);
        if (score > alpha) {
          alpha = score;
          this.updatePv(ply, m);
          if (score >= beta) {
            if (quiet) {
              const k = ply * 2;
              if (this.killers[k] !== bestCode) {
                this.killers[k + 1] = this.killers[k]!;
                this.killers[k] = bestCode;
              }
              const hi = (sp.stm * 64 + m.from) * 64 + m.to;
              this.history[hi] = Math.min(this.history[hi]! + depth * depth, 1 << 20);
            }
            break;
          }
        }
      }
    }
    if (!legal) return inCheck ? -MATE + ply : 0;
    this.tt.store(
      sp.lo,
      sp.hi,
      depth,
      best >= beta ? TT_LOWER : best > alpha0 ? TT_EXACT : TT_UPPER,
      best,
      bestCode,
      ply,
    );
    return best;
  }

  private orderScores(moves: Move[], ttMove: number, ply: number): Int32Array {
    const sp = this.sp;
    const cells = sp.pos.cells;
    const scores = new Int32Array(moves.length);
    const k0 = this.killers[ply * 2]!;
    const k1 = this.killers[ply * 2 + 1]!;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i]!;
      const code = moveCode(m);
      if (code === ttMove) scores[i] = 1 << 24;
      else if (m.parry)
        scores[i] = -100000; // a parried capture just loses the capturer
      else if (takes(m) || m.promo) {
        const victim = m.cap !== undefined ? cells[m.capSq ?? m.to] : null;
        const first = m.cap1 !== undefined ? cells[m.path![0]!] : null;
        const attacker = cells[m.from];
        scores[i] =
          100000 +
          (victim ? valueOf(victim.type) * 10 : 0) +
          (first ? valueOf(first.type) * 10 : 0) -
          (attacker ? valueOf(attacker.type) : 0) +
          (m.promo ? valueOf(m.promo) : 0);
      } else if (code === k0) scores[i] = 90000;
      else if (code === k1) scores[i] = 80000;
      else scores[i] = this.history[(sp.stm * 64 + m.from) * 64 + m.to]! >> 4;
    }
    return scores;
  }

  private qsearch(alpha: number, beta: number, ply: number, qply: number): number {
    const sp = this.sp;
    this.nodes++;
    this.checkStop();
    if (ply >= 120) return evaluate(sp);
    const inCheck = qply < 3 && sp.inCheck();
    let best: number;
    if (inCheck) best = -INF;
    else {
      best = evaluate(sp, alpha, beta);
      if (best >= beta) return best;
      if (best > alpha) alpha = best;
    }
    const moves = sp.pseudo(inCheck ? 'all' : qply < Q_FAR_STRIKES ? 'strikes' : 'near');
    const cells = sp.pos.cells;
    const cand: Move[] = [];
    const sc: number[] = [];
    for (const m of moves) {
      if (!inCheck && ((!takes(m) && !m.promo) || m.parry)) continue;
      let s = 0;
      if (takes(m) && !m.parry) {
        const victim = m.cap !== undefined ? cells[m.capSq ?? m.to] : null;
        const first = m.cap1 !== undefined ? cells[m.path![0]!] : null;
        const v = (victim ? valueOf(victim.type) : 0) + (first ? valueOf(first.type) : 0);
        // delta pruning: even winning the piece can't reach alpha
        if (!inCheck && !m.promo && best + v + 200 < alpha) continue;
        s = v * 10 - (cells[m.from] ? valueOf(cells[m.from]!.type) : 0);
      }
      if (m.promo) s += valueOf(m.promo);
      cand.push(m);
      sc.push(s);
    }
    let legal = 0;
    for (let n = 0; n < cand.length; n++) {
      let bi = n;
      for (let j = n + 1; j < cand.length; j++) if (sc[j]! > sc[bi]!) bi = j;
      if (bi !== n) {
        const tm = cand[n]!;
        cand[n] = cand[bi]!;
        cand[bi] = tm;
        const ts = sc[n]!;
        sc[n] = sc[bi]!;
        sc[bi] = ts;
      }
      const m = cand[n]!;
      if (!sp.make(m)) continue;
      legal++;
      const score = -this.qsearch(-beta, -alpha, ply + 1, qply + 1);
      sp.unmake();
      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) return score;
        }
      }
    }
    if (inCheck && !legal) return -MATE + ply;
    return best;
  }
}
