/**
 * Invariant checker (§12), run after every action in fuzz tests. Returns a list of violations.
 */
import type { GameState } from './types.js';

export function checkInvariants(s: GameState): string[] {
  const out: string[] = [];
  const ids = new Set<number>();
  for (const p of s.pieces) {
    if (ids.has(p.id)) out.push(`duplicate piece id ${p.id}`);
    ids.add(p.id);
    if (p.id >= s.nextId) out.push(`piece id ${p.id} >= nextId`);
    if (p.ctrl !== 0 && p.ctrl !== 1 && p.ctrl !== 2)
      out.push(`piece ${p.id} bad controller ${String(p.ctrl)}`);
    const b = s.boards[p.board];
    if (!b) {
      out.push(`piece ${p.id} on missing board ${p.board}`);
      continue;
    }
    if (p.sq >= 0) {
      if (p.sq >= b.cells.length) out.push(`piece ${p.id} off board`);
      else if (b.cells[p.sq] !== p.id) out.push(`piece ${p.id} at ${p.sq} but cell holds ${b.cells[p.sq]}`);
    } else if (!p.st.some((st) => st.k === 'banished')) out.push(`piece ${p.id} off-board without Banished`);
    for (const st of p.st) {
      if (!Number.isFinite(st.n)) out.push(`piece ${p.id} status ${st.k} n=${st.n}`);
      if (st.n < 0 && st.n !== -1) out.push(`piece ${p.id} status ${st.k} negative n=${st.n}`);
    }
  }
  s.boards.forEach((b, bi) => {
    b.cells.forEach((id, sq) => {
      if (!id) return;
      const p = s.pieces.find((x) => x.id === id);
      if (!p) out.push(`board ${bi} cell ${sq} references missing piece ${id}`);
      else if (p.board !== bi || p.sq !== sq)
        out.push(`board ${bi} cell ${sq} holds ${id} which thinks it is at ${p.board}:${p.sq}`);
    });
  });
  if (!s.realm) {
    if (s.boards.length !== 1) out.push(`${s.boards.length} boards without a realm`);
    for (const side of [0, 1] as const) {
      const kings = s.pieces.filter((p) => p.type === 'K' && p.color === side && p.board === 0 && p.sq >= 0);
      if (kings.length !== 1) out.push(`side ${side} has ${kings.length} kings on the main board`);
    }
  } else {
    for (const [pid, sq] of s.realm.returnMap) {
      const p = s.pieces.find((x) => x.id === pid);
      if (p && p.board === s.realm.board && s.boards[0]!.cells[sq] !== 0)
        out.push(`realm return square ${sq} for ${pid} is occupied`);
    }
  }
  for (const e of s.effects) {
    if (!Number.isFinite(e.n) || (e.n < 0 && e.n !== -1)) out.push(`effect ${e.k} bad n=${e.n}`);
    for (const sq of e.sqs ?? [])
      if (sq < 0 || sq >= (s.boards[e.board]?.cells.length ?? 0))
        out.push(`effect ${e.k} square ${sq} out of bounds`);
    if (e.pid !== undefined && !ids.has(e.pid)) out.push(`effect ${e.k} references dead piece ${e.pid}`);
  }
  for (const pl of s.players) {
    for (const fd of pl.faceDown)
      if (fd.pieceId !== undefined && !ids.has(fd.pieceId))
        out.push(`face-down ${fd.id} attached to dead piece`);
    if (pl.faceDown.length > s.config.faceDownMax)
      out.push(`side ${pl.side} has ${pl.faceDown.length} face-down cards`);
    for (const st of pl.st) if (!Number.isFinite(st.n)) out.push(`player status ${st.k} n=${st.n}`);
  }
  if (s.ep && !ids.has(s.ep.pid)) out.push('en passant references a missing pawn');
  try {
    const round = JSON.parse(JSON.stringify(s)) as GameState;
    if (JSON.stringify(round) !== JSON.stringify(s)) out.push('state does not JSON round-trip');
  } catch (e) {
    out.push(`state not serializable: ${String(e)}`);
  }
  return out;
}
