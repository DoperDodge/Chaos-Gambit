/**
 * Static evaluation for the bot, in centipawns from the side to move's point of view: tapered
 * material + piece-square tables (kept incrementally by SearchPos) plus pawn structure, rook
 * files, bishop pair, king shelter and piece mobility, computed here. Card modifiers are not
 * scored directly: the search sees them through the moves they allow or forbid.
 */
import type { SearchPos } from './searchpos.js';
import { PHASE_MAX } from './tables.js';

// Passed pawn bonus by rank from the pawn's own side (PeSTO's pawn tables already like advanced
// pawns, so these stay modest).
const PASSED_MG = [0, 0, 5, 10, 20, 35, 60, 0];
const PASSED_EG = [0, 5, 10, 20, 35, 60, 95, 0];
const KN_OFF = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
] as const;
const DIAG = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
const ORTH = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

// scratch (the evaluator is not re-entrant, which the search never needs)
const pawnCount = [new Int8Array(8), new Int8Array(8)];
/** Most advanced pawn rank per file from each side's own view (-1 = none). */
const pawnFront = [new Int8Array(8), new Int8Array(8)];
/** Least advanced pawn rank per file from each side's own view (8 = none). */
const pawnBack = [new Int8Array(8), new Int8Array(8)];

function slide(
  cells: SearchPos['pos']['cells'],
  f: number,
  r: number,
  dirs: readonly (readonly [number, number])[],
) {
  let n = 0;
  for (const [df, dr] of dirs) {
    let ff = f + df;
    let rr = r + dr;
    while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
      n++;
      if (cells[rr * 8 + ff]) break;
      ff += df;
      rr += dr;
    }
  }
  return n;
}

/** Positional terms are worth less than this; a score this far outside the window skips them. */
const LAZY_MARGIN = 280;

export function evaluate(sp: SearchPos, alpha = -100000, beta = 100000): number {
  const phase = Math.min(sp.phase, PHASE_MAX);
  let mg = sp.mg[0] - sp.mg[1];
  let eg = sp.eg[0] - sp.eg[1];
  if (sp.std) {
    const base = ((mg * phase + eg * (PHASE_MAX - phase)) / PHASE_MAX) | 0;
    const own = (sp.stm === 0 ? base : -base) + 12;
    if (own - LAZY_MARGIN >= beta || own + LAZY_MARGIN <= alpha) return own;
    const x = extras(sp);
    mg += x[0];
    eg += x[1];
  }
  let score = ((mg * phase + eg * (PHASE_MAX - phase)) / PHASE_MAX) | 0;
  // Without pawns a small material edge rarely wins: scale the score towards a draw.
  score = scaleDrawish(sp, score);
  return (sp.stm === 0 ? score : -score) + 12; // tempo
}

const xs: [number, number] = [0, 0];

/** Positional terms from White's point of view: [mg, eg]. */
function extras(sp: SearchPos): [number, number] {
  const pos = sp.pos;
  const cells = pos.cells;
  for (let c = 0; c < 2; c++) {
    pawnCount[c]!.fill(0);
    pawnFront[c]!.fill(-1);
    pawnBack[c]!.fill(8);
  }
  let mg = 0;
  let eg = 0;
  const bishops = [0, 0];
  const kingSq = [-1, -1];
  const queens = [0, 0];
  // pass 1: pawns, kings, counts
  for (const p of pos.pieces) {
    if (p.sq < 0 || p.ctrl === 2) continue;
    const c = p.ctrl;
    if (p.type === 'P') {
      const f = p.sq & 7;
      const rr = c === 0 ? p.sq >> 3 : 7 - (p.sq >> 3);
      pawnCount[c]![f]!++;
      if (rr > pawnFront[c]![f]!) pawnFront[c]![f] = rr;
      if (rr < pawnBack[c]![f]!) pawnBack[c]![f] = rr;
    } else if (p.type === 'K') kingSq[c] = p.sq;
    else if (p.type === 'B') bishops[c]!++;
    else if (p.type === 'Q') queens[c]!++;
  }
  for (let c = 0; c < 2; c++) {
    const sign = c === 0 ? 1 : -1;
    const o = 1 - c;
    const mine = pawnCount[c]!;
    const theirs = pawnCount[o]!;
    let pm = 0;
    let pe = 0;
    for (let f = 0; f < 8; f++) {
      const n = mine[f]!;
      if (!n) continue;
      if (n > 1) {
        pm -= 11 * (n - 1);
        pe -= 20 * (n - 1);
      }
      const left = f > 0 ? mine[f - 1]! : 0;
      const right = f < 7 ? mine[f + 1]! : 0;
      if (!left && !right) {
        pm -= 12 * n;
        pe -= 14 * n;
      }
      // passed: no enemy pawn ahead on this or an adjacent file (enemy ranks seen from our side)
      const rr = pawnFront[c]![f]!;
      let passed = true;
      for (let ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1) && passed; ff++) {
        if (!theirs[ff]) continue;
        // enemy pawn's rank in our view = 7 - its own-view rank; ahead means greater
        const enemyBackOurView = 7 - pawnBack[o]![ff]!;
        const enemyFrontOurView = 7 - pawnFront[o]![ff]!;
        if (Math.max(enemyBackOurView, enemyFrontOurView) > rr) passed = false;
      }
      if (passed) {
        pm += PASSED_MG[rr]!;
        pe += PASSED_EG[rr]!;
      }
    }
    if (bishops[c]! >= 2) {
      pm += 30;
      pe += 50;
    }
    // king shelter while the enemy still has a queen
    const ks = kingSq[c]!;
    if (ks >= 0 && queens[o]) {
      const kf = ks & 7;
      const kr = c === 0 ? ks >> 3 : 7 - (ks >> 3);
      if (kr <= 1) {
        for (let ff = Math.max(0, kf - 1); ff <= Math.min(7, kf + 1); ff++) {
          if (!mine[ff]) pm -= ff === kf ? 25 : 15;
          else if (pawnBack[c]![ff]! <= kr + 2) pm += 10;
        }
      }
    }
    mg += sign * pm;
    eg += sign * pe;
  }
  // pass 2: pieces (rook files, mobility)
  for (const p of pos.pieces) {
    if (p.sq < 0 || p.ctrl === 2) continue;
    const c = p.ctrl;
    const sign = c === 0 ? 1 : -1;
    const f = p.sq & 7;
    const r = p.sq >> 3;
    switch (p.type) {
      case 'N': {
        let n = 0;
        for (const [df, dr] of KN_OFF) {
          const ff = f + df;
          const rr = r + dr;
          if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
          const q = cells[rr * 8 + ff];
          if (!q || q.ctrl !== c) n++;
        }
        mg += sign * 4 * (n - 4);
        eg += sign * 4 * (n - 4);
        break;
      }
      case 'B': {
        const n = slide(cells, f, r, DIAG);
        mg += sign * 5 * (n - 6);
        eg += sign * 5 * (n - 6);
        break;
      }
      case 'R': {
        const n = slide(cells, f, r, ORTH);
        mg += sign * 2 * (n - 7);
        eg += sign * 4 * (n - 7);
        if (!pawnCount[c]![f]) {
          if (!pawnCount[1 - c]![f]) {
            mg += sign * 25;
            eg += sign * 10;
          } else {
            mg += sign * 12;
            eg += sign * 6;
          }
        }
        break;
      }
      case 'Q': {
        const n = slide(cells, f, r, DIAG) + slide(cells, f, r, ORTH);
        mg += sign * (n - 13);
        eg += sign * 2 * (n - 13);
        break;
      }
    }
  }
  xs[0] = mg;
  xs[1] = eg;
  return xs;
}

function scaleDrawish(sp: SearchPos, score: number): number {
  if (score === 0) return 0;
  const strong = score > 0 ? 0 : 1;
  let pawns = 0;
  let material = 0;
  let theirs = 0;
  for (const p of sp.pos.pieces) {
    if (p.sq < 0 || p.ctrl === 2 || p.type === 'K') continue;
    if (p.ctrl === strong) {
      if (p.type === 'P') pawns++;
      else material += p.type === 'Q' ? 9 : p.type === 'R' ? 5 : p.type === 'D' ? 0 : 3;
    } else if (p.type !== 'P') theirs += p.type === 'Q' ? 9 : p.type === 'R' ? 5 : 3;
  }
  if (pawns) return score;
  // a lone minor can't mate; a minor or exchange up without pawns is usually a draw
  if (material <= 3) return (score / 16) | 0;
  if (material - theirs <= 3) return (score / 4) | 0;
  return score;
}
