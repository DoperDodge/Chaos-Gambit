import { Chess } from 'chess.js';
import {
  applyOrThrow,
  createGame,
  legalMovesFor,
  makeConfig,
  rngFromSeed,
  rngInt,
  seedFromInt,
  sqName,
  type GameState,
  type Move,
} from '../../src/index.js';

export const uci = (m: Move): string => sqName(m.from) + sqName(m.to) + (m.promo?.toLowerCase() ?? '');

/**
 * chess.js's public `moves()` builds SAN and before/after FENs for every move (~2.5 ms); the
 * oracle only needs from/to/promotion, so read the internal 0x88 move list (chess.js pinned).
 */
interface InternalMove {
  from: number;
  to: number;
  promotion?: string;
}
const alg0x88 = (i: number): string => 'abcdefgh'[i & 0xf]! + String(8 - (i >> 4));
export function oracleMoves(c: Chess): string[] {
  const internal = (c as unknown as { _moves(o?: { legal?: boolean }): InternalMove[] })._moves({
    legal: true,
  });
  return internal.map((m) => alg0x88(m.from) + alg0x88(m.to) + (m.promotion ?? ''));
}

export interface FuzzStats {
  games: number;
  plies: number;
  mismatches: string[];
  results: Record<string, number>;
}

/**
 * Play random games through the real reducer and compare every position's legal move set with
 * chess.js (dev-only oracle, §12). Game-ending conditions are compared too.
 */
export function differentialFuzz(games: number, seed: number, maxPlies = 300): FuzzStats {
  const rng = rngFromSeed(seedFromInt(seed));
  const stats: FuzzStats = { games: 0, plies: 0, mismatches: [], results: {} };
  const cfg = makeConfig('pure');
  for (let g = 0; g < games && stats.mismatches.length < 5; g++) {
    let s: GameState = createGame(cfg, seedFromInt(seed * 100003 + g));
    const oracle = new Chess();
    for (let ply = 0; ply < maxPlies; ply++) {
      const ours = s.result ? [] : legalMovesFor(s, s.turn.side);
      const oursSet = ours.map(uci).sort();
      const theirSet = oracleMoves(oracle).sort();
      if (!s.result || s.result.reason === 'checkmate' || s.result.reason === 'stalemate') {
        if (oursSet.join(' ') !== theirSet.join(' ')) {
          stats.mismatches.push(
            `game ${g} ply ${ply} fen ${oracle.fen()}\n  missing: ${theirSet.filter((x) => !oursSet.includes(x))}\n  extra: ${oursSet.filter((x) => !theirSet.includes(x))}`,
          );
          break;
        }
      }
      if (s.result) {
        const r = s.result.reason;
        stats.results[r] = (stats.results[r] ?? 0) + 1;
        const ok =
          (r === 'checkmate' && oracle.isCheckmate()) ||
          (r === 'stalemate' && oracle.isStalemate()) ||
          (r === 'insufficient' && oracle.isInsufficientMaterial()) ||
          (r === 'repetition' && oracle.isThreefoldRepetition()) ||
          (r === 'noProgress' && oracle.isDrawByFiftyMoves());
        if (!ok)
          stats.mismatches.push(`game ${g} ply ${ply}: we say ${r}, chess.js disagrees (${oracle.fen()})`);
        break;
      }
      if (oracle.isCheckmate() || oracle.isStalemate() || oracle.isInsufficientMaterial()) {
        stats.mismatches.push(`game ${g} ply ${ply}: chess.js says game over, we continue (${oracle.fen()})`);
        break;
      }
      const m = ours[rngInt(rng, ours.length)]!;
      s = applyOrThrow(s, s.turn.side, {
        t: 'MOVE',
        from: m.from,
        to: m.to,
        ...(m.promo ? { promo: m.promo } : {}),
      }).state;
      oracle.move({
        from: sqName(m.from),
        to: sqName(m.to),
        ...(m.promo ? { promotion: m.promo.toLowerCase() } : {}),
      });
      stats.plies++;
    }
    stats.games++;
  }
  return stats;
}
