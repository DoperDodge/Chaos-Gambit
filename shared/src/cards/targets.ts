/**
 * Generic targeting (§8.1 / §10.4): one implementation that enumerates and validates any
 * TargetSpec. The client's target picker and the server's validation both use it.
 */
import { areaSquares, fileOf, rankOf } from '../engine/board.js';
import { EFFECT_KINDS } from '../engine/kinds.js';
import { terrainFor } from '../engine/movegen.js';
import { cardImmune } from '../engine/mythic.js';
import { hasStatus } from '../engine/ops/status.js';
import { rngInt, type RngState } from '../engine/rng.js';
import { NO_LAND, STEP_BLOCK } from '../engine/terrain.js';
import type { GameState, Pick, Piece } from '../engine/types.js';
import type { PlayCtx, TargetSpec } from './types.js';

export function pickKey(p: Pick): string {
  switch (p.k) {
    case 'piece':
      return `p${p.id}`;
    case 'sq':
      return `s${p.sq}`;
    case 'area':
      return `a${p.sq}`;
    case 'line':
      return `l${p.axis[0]}${p.i}`;
    case 'squares':
      return `q${[...p.sqs].sort((a, b) => a - b).join(',')}`;
    case 'type':
      return `t${p.t}`;
    case 'card':
      return `c${p.iid}`;
    case 'cap':
      return `x${p.i}`;
    case 'choice':
      return `o${p.i}`;
  }
}

/** Shield / Cloak / Smoke Bomb: can't be targeted by enemy Attack cards (§8.4). */
export function attackProtected(s: GameState, p: Piece): boolean {
  if (hasStatus(p, 'shielded') || hasStatus(p, 'sanctum') || hasStatus(p, 'cloak')) return true;
  const w = s.boards[p.board]!.w;
  for (const q of s.pieces) {
    if (q === p || q.board !== p.board || q.sq < 0 || q.ctrl !== p.ctrl || !hasStatus(q, 'shieldAura'))
      continue;
    if (
      Math.max(Math.abs(fileOf(w, q.sq) - fileOf(w, p.sq)), Math.abs(rankOf(w, q.sq) - rankOf(w, p.sq))) === 1
    )
      return true;
  }
  for (const e of s.effects) {
    if (e.board === p.board && e.sqs?.includes(p.sq) && EFFECT_KINDS[e.k]?.blocksAttackTargeting) return true;
  }
  return false;
}

function pickedPieces(prev: readonly Pick[]): Set<number> {
  const out = new Set<number>();
  for (const p of prev) if (p.k === 'piece') out.add(p.id);
  return out;
}
function pickedSquares(prev: readonly Pick[]): Set<number> {
  const out = new Set<number>();
  for (const p of prev) {
    if (p.k === 'sq') out.add(p.sq);
    if (p.k === 'squares') for (const q of p.sqs) out.add(q);
  }
  return out;
}

export function emptySquareOk(c: PlayCtx, sq: number, allowTerrain = false): boolean {
  const b = c.s.boards[0]!;
  if (sq < 0 || sq >= b.cells.length || b.cells[sq] !== 0) return false;
  if (allowTerrain) return true;
  const t = terrainFor(c.s, 0).terrain;
  return !t || (t[sq]! & (NO_LAND | STEP_BLOCK)) === 0;
}

/** Candidate squares for one element of a `squares` spec. */
export function squareCandidates(
  c: PlayCtx,
  spec: Extract<TargetSpec, { kind: 'squares' }>,
  prev: readonly Pick[],
  partial: readonly number[] = [],
): number[] {
  if (spec.combos) {
    const set = new Set<number>();
    for (const combo of spec.combos(c, prev))
      if (partial.every((q) => combo.includes(q)))
        for (const q of combo) if (!partial.includes(q)) set.add(q);
    return [...set].sort((a, b) => a - b);
  }
  const out: number[] = [];
  const n = c.s.boards[0]!.cells.length;
  for (let sq = 0; sq < n; sq++) if (!spec.each || spec.each(c, sq, prev)) out.push(sq);
  return out;
}

/** All options for one step (not used for `squares`, see squareCandidates). */
export function stepOptions(c: PlayCtx, spec: TargetSpec, prev: readonly Pick[]): Pick[] {
  const s = c.s;
  const out: Pick[] = [];
  switch (spec.kind) {
    case 'ownPiece':
    case 'enemyPiece':
    case 'anyPiece': {
      const used = pickedPieces(prev);
      for (const p of s.pieces) {
        if (p.board !== 0 || p.sq < 0 || p.ctrl === 2 || used.has(p.id)) continue;
        if (p.type === 'K' && !spec.allowKing) continue;
        if (spec.kind === 'ownPiece' && p.ctrl !== c.me) continue;
        if (spec.kind === 'enemyPiece' && p.ctrl !== c.enemy) continue;
        if (c.def.cls === 'attack' && p.ctrl === c.enemy && attackProtected(s, p)) continue;
        // Warded pieces and a bouncing Bounce Back ignore enemy cards (a ready Terry can be
        // targeted: he parries the card).
        if (p.ctrl === c.enemy && cardImmune(s, p)) continue;
        if (spec.filter && !spec.filter(c, p, prev)) continue;
        out.push({ k: 'piece', id: p.id });
      }
      break;
    }
    case 'emptySquare':
    case 'square': {
      const used = pickedSquares(prev);
      const n = s.boards[0]!.cells.length;
      for (let sq = 0; sq < n; sq++) {
        if (used.has(sq)) continue;
        if (spec.kind === 'emptySquare' && !emptySquareOk(c, sq, spec.allowTerrain)) continue;
        if (spec.filter && !spec.filter(c, sq, prev)) continue;
        out.push({ k: 'sq', sq });
      }
      break;
    }
    case 'area': {
      const b = s.boards[0]!;
      for (let sq = 0; sq < b.cells.length; sq++) {
        const sqs = areaSquares(b, sq, spec.w, spec.h);
        if (!sqs) continue;
        if (spec.filter && !spec.filter(c, sqs, prev)) continue;
        out.push({ k: 'area', sq });
      }
      break;
    }
    case 'line': {
      const b = s.boards[0]!;
      const axes: ('rank' | 'file')[] = spec.axis === 'either' ? ['rank', 'file'] : [spec.axis];
      for (const axis of axes) {
        const count = axis === 'rank' ? b.h : b.w;
        for (let i = 0; i < count; i++)
          if (!spec.filter || spec.filter(c, axis, i, prev)) out.push({ k: 'line', axis, i });
      }
      break;
    }
    case 'pieceType':
      for (const t of spec.allowed) if (!spec.filter || spec.filter(c, t, prev)) out.push({ k: 'type', t });
      break;
    case 'heldCard':
      for (const card of s.players[c.me].hand) {
        if (card.iid === c.iid) continue;
        if (spec.filter && !spec.filter(c, card)) continue;
        out.push({ k: 'card', iid: card.iid });
      }
      break;
    case 'capturedPiece':
      s.players[c.me].captured.forEach((rec, i) => {
        if (!spec.filter || spec.filter(c, rec, i)) out.push({ k: 'cap', i });
      });
      break;
    case 'choice':
      spec.options.forEach((_, i) => out.push({ k: 'choice', i }));
      break;
    case 'squares':
      // a `squares` spec is answered with a single { k: 'squares' } pick; see squareCandidates
      break;
  }
  return out;
}

function validSquaresPick(
  c: PlayCtx,
  spec: Extract<TargetSpec, { kind: 'squares' }>,
  pick: Pick,
  prev: readonly Pick[],
): boolean {
  if (pick.k !== 'squares') return false;
  const sqs = pick.sqs;
  const min = spec.min ?? spec.n;
  if (sqs.length < min || sqs.length > spec.n) return false;
  if (new Set(sqs).size !== sqs.length) return false;
  if (spec.combos) {
    if (!spec.combos(c, prev).some((combo) => sqs.every((q) => combo.includes(q)))) return false;
    return !spec.filter || spec.filter(c, sqs, prev);
  }
  const cands = new Set(squareCandidates(c, spec, prev));
  if (!sqs.every((q) => cands.has(q))) return false;
  return !spec.filter || spec.filter(c, sqs, prev);
}

/** null when `picks` is a valid answer to `specs`, otherwise a reason. */
export function validatePicks(
  c: PlayCtx,
  specs: readonly TargetSpec[],
  picks: readonly Pick[],
): string | null {
  if (picks.length > specs.length) return 'Too many targets.';
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    if (i >= picks.length) {
      if (spec.optional) return null;
      return 'Choose all targets first.';
    }
    const pick = picks[i]!;
    const prev = picks.slice(0, i);
    if (spec.kind === 'squares') {
      if (!validSquaresPick(c, spec, pick, prev)) return 'Invalid squares.';
      continue;
    }
    const key = pickKey(pick);
    if (!stepOptions(c, spec, prev).some((o) => pickKey(o) === key)) return 'Invalid target.';
  }
  return null;
}

/** Candidate `squares` picks for search (combinations up to a budget). */
function squaresCombos(
  c: PlayCtx,
  spec: Extract<TargetSpec, { kind: 'squares' }>,
  prev: readonly Pick[],
  budget: number,
  rng?: RngState,
): Pick[] {
  if (spec.combos) {
    const all = spec.combos(c, prev).filter((sqs) => !spec.filter || spec.filter(c, sqs, prev));
    if (rng)
      for (let i = all.length - 1; i > 0; i--) {
        const j = rngInt(rng, i + 1);
        [all[i], all[j]] = [all[j]!, all[i]!];
      }
    return all.slice(0, budget).map((sqs) => ({ k: 'squares', sqs }));
  }
  let cands = squareCandidates(c, spec, prev);
  if (rng) {
    const a = cands.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = rngInt(rng, i + 1);
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    cands = a;
  }
  const want = spec.n;
  const min = spec.min ?? spec.n;
  const out: Pick[] = [];
  const cur: number[] = [];
  let visits = 0;
  const rec = (start: number) => {
    if (out.length >= budget || visits++ > budget * 20) return;
    if (cur.length >= min && (cur.length === want || start >= cands.length)) {
      const sqs = [...cur];
      if (!spec.filter || spec.filter(c, sqs, prev)) out.push({ k: 'squares', sqs });
      if (cur.length === want) return;
    }
    for (let i = start; i < cands.length && out.length < budget; i++) {
      cur.push(cands[i]!);
      rec(i + 1);
      cur.pop();
    }
  };
  rec(0);
  return out;
}

/** Options for a step during search (squares specs expand to combinations). */
function searchOptions(
  c: PlayCtx,
  spec: TargetSpec,
  prev: readonly Pick[],
  budget: number,
  rng?: RngState,
): Pick[] {
  if (spec.kind === 'squares') return squaresCombos(c, spec, prev, budget, rng);
  return stepOptions(c, spec, prev);
}

/** Does at least one complete (required-specs) sequence exist? Returns it (DFS, capped). */
export function findSequence(c: PlayCtx, specs: readonly TargetSpec[], budget = 400): Pick[] | null {
  let nodes = 0;
  const picks: Pick[] = [];
  const rec = (i: number): boolean => {
    if (i >= specs.length || specs[i]!.optional) return true;
    if (nodes++ > budget) return false;
    for (const o of searchOptions(c, specs[i]!, picks, 8)) {
      picks.push(o);
      if (rec(i + 1)) return true;
      picks.pop();
    }
    return false;
  };
  return rec(0) ? [...picks] : null;
}

/** Up to `cap` complete sequences (required specs only), for rescue search. */
export function enumerateSequences(c: PlayCtx, specs: readonly TargetSpec[], cap: number): Pick[][] {
  const out: Pick[][] = [];
  const picks: Pick[] = [];
  const rec = (i: number) => {
    if (out.length >= cap) return;
    if (i >= specs.length || specs[i]!.optional) {
      out.push([...picks]);
      return;
    }
    for (const o of searchOptions(c, specs[i]!, picks, 24)) {
      if (out.length >= cap) return;
      picks.push(o);
      rec(i + 1);
      picks.pop();
    }
  };
  rec(0);
  return out;
}

/** A random valid sequence (fills optional specs when possible). Used by autoPick and bots. */
export function randomSequence(
  c: PlayCtx,
  specs: readonly TargetSpec[],
  rng: RngState,
  tries = 12,
): Pick[] | null {
  for (let t = 0; t < tries; t++) {
    const picks: Pick[] = [];
    let ok = true;
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]!;
      const opts = searchOptions(c, spec, picks, 16, rng);
      if (!opts.length) {
        if (spec.optional) break;
        ok = false;
        break;
      }
      picks.push(opts[rngInt(rng, opts.length)]!);
    }
    if (ok && validatePicks(c, specs, picks) === null) return picks;
  }
  return null;
}
