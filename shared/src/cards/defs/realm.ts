/** REALM (11): sub-boards and rule-worlds. */
import { emptyBoard, getPiece, rankOf, sqAt } from '../../engine/board.js';
import { attacks, buildPosition } from '../../engine/movegen.js';
import { rngShuffle } from '../../engine/rng.js';
import type { GameState, Piece, Side } from '../../engine/types.js';
import { defineCard } from '../catalog.js';
import { enterRealm, registerRealmKind } from '../realms.js';
import { anim, enemyPieces, ownPieces } from './helpers.js';

/** Ranks of a side counted from its own back rank (0..h-1). */
function ranksFor(side: Side, rel: number[], h: number): number[] {
  return rel.map((r) => (side === 0 ? r : h - 1 - r));
}

/** Can `attackers` capture `sq` on a fresh w x h board? (Used for fair realm setups.) */
function attackedOnFresh(
  s: GameState,
  w: number,
  h: number,
  placed: { p: Piece; sq: number }[],
  sq: number,
): boolean {
  const tmp: GameState = { ...s, boards: [s.boards[0]!, emptyBoard(w, h)], pieces: [], effects: [] };
  tmp.pieces = placed.map(({ p, sq: at }) => ({ ...p, board: 1, sq: at, st: [] }));
  for (const q of tmp.pieces) tmp.boards[1]!.cells[q.sq] = q.id;
  const pos = buildPosition(tmp, 1);
  return pos.pieces.some((pp) => attacks(pos, pp, sq));
}

// ---- RLM-L01 Ambush (anchor §8.6) -------------------------------------------------------------
registerRealmKind({
  k: 'ambush',
  name: 'Ambush',
  checkEnd(ctx, r) {
    const target = r.d.target as number;
    const p = getPiece(ctx.s, target);
    return !p || p.board !== r.board ? 'target slain' : null;
  },
});

function trioOk(c: { s: GameState; me: Side }): boolean {
  const mine = ownPieces(c);
  const nonPawn = mine.filter((p) => p.type !== 'P').length;
  const pawns = mine.length - nonPawn;
  return nonPawn >= 3 || (nonPawn >= 2 && pawns >= 1);
}

defineCard({
  id: 'RLM-L01',
  icon: '🗡️',
  placement: 'instant',
  long: 'A random enemy non-pawn piece (E) faces 3 random pieces of yours (at most 1 pawn) on a blank 8×8 board. You control your trio and move first; the opponent controls E. It ends when E falls, your trio falls, or after your 7th turn (no reply to it). Survivors return to their squares; the fallen are gone. Then you make your normal move — a lost piece can expose your king.',
  targets: [],
  canPlay(c) {
    if (enemyPieces(c, (p) => p.type !== 'P' && p.type !== 'K').length === 0)
      return 'The enemy has no non-pawn piece.';
    if (!trioOk(c)) return 'You need 3 pieces (at most 1 pawn).';
    return true;
  },
  resolve(rc) {
    const s = rc.ctx.s;
    const rng = s.rng;
    const W = 8;
    const H = 8;
    const e = rngShuffle(
      rng,
      enemyPieces(rc, (p) => p.type !== 'P' && p.type !== 'K'),
    )[0]!;
    const pool = rngShuffle(rng, ownPieces(rc));
    const trio: Piece[] = [];
    let pawns = 0;
    for (const p of pool) {
      if (trio.length === 3) break;
      if (p.type === 'P') {
        if (pawns >= 1) continue;
        pawns++;
      }
      trio.push(p);
    }
    const near = ranksFor(rc.me, [0, 1, 2], H);
    const far = ranksFor(rc.me, [5, 6, 7], H);
    const pawnRank = ranksFor(rc.me, [1], H)[0]!;
    let placed: { p: Piece; sq: number }[] = [];
    let eSq = -1;
    for (let attempt = 0; attempt < 25 && eSq < 0; attempt++) {
      const taken = new Set<number>();
      placed = trio.map((p) => {
        const ranks = p.type === 'P' ? [pawnRank] : near;
        const cands = [];
        for (let sq = 0; sq < W * H; sq++)
          if (ranks.includes(rankOf(W, sq)) && !taken.has(sq)) cands.push(sq);
        const sq = rngShuffle(rng, cands)[0]!;
        taken.add(sq);
        return { p, sq };
      });
      const farSqs = [];
      for (let sq = 0; sq < W * H; sq++) if (far.includes(rankOf(W, sq)) && !taken.has(sq)) farSqs.push(sq);
      const safe = farSqs.filter((sq) => !attackedOnFresh(s, W, H, placed, sq));
      if (safe.length) eSq = rngShuffle(rng, safe)[0]!;
      else if (attempt === 24) eSq = rngShuffle(rng, farSqs)[0]!;
    }
    enterRealm(rc.ctx, {
      card: rc.src,
      kind: 'ambush',
      caster: rc.me,
      w: W,
      h: H,
      turns: 7,
      borrow: [...placed.map(({ p, sq }) => ({ pid: p.id, sq })), { pid: e.id, sq: eSq }],
      d: { target: e.id, trio: trio.map((p) => p.id) },
    });
  },
  anim: anim('realm.legendary', '🗡️', { bespoke: 'ambush' }),
  tags: ['subboard', 'random'],
});

export { sqAt };
