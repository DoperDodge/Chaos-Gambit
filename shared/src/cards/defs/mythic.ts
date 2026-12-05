/**
 * Mythic cards (M9, M10, Plan.md A9). Each summons a unique piece whose passive lives in the
 * engine (`engine/mythic.ts`): Parry Terry ('T') parries, Bounce Back ('U') wards and bounces,
 * No Limits ('L') dashes (movegen `genDash`) and burns out.
 */
import { chebyshev, rankOf } from '../../engine/board.js';
import { spawnPiece, standable } from '../../engine/ops/pieces.js';
import type { GameState, PieceType, Side } from '../../engine/types.js';
import type { BespokeKey } from '../anim.js';
import { defineCard } from '../catalog.js';
import { anim, sqAt, T } from './helpers.js';

/**
 * Where a Mythic arrives: the empty centre squares of `side`'s third rank (d3/e3, d6/e6), else
 * the nearest empty squares to them (same rank first).
 */
export function summonSquares(s: GameState, side: Side): number[] {
  const b = s.boards[0]!;
  const rank = side === 0 ? 2 : b.h - 3;
  const centre = [rank * b.w + (b.w / 2 - 1), rank * b.w + b.w / 2];
  const ok = standable({ s }, 0);
  let best = Infinity;
  const out: number[] = [];
  for (let sq = 0; sq < b.cells.length; sq++) {
    if (!ok(sq)) continue;
    const d =
      Math.min(chebyshev(b.w, centre[0]!, sq), chebyshev(b.w, centre[1]!, sq)) * 16 +
      Math.abs(rankOf(b.w, sq) - rank);
    if (d < best) {
      best = d;
      out.length = 0;
    }
    if (d === best) out.push(sq);
  }
  return out;
}

const summon = (
  id: string,
  type: PieceType,
  icon: string,
  bespoke: BespokeKey,
  prompt: string,
  long: string,
  flavor: string,
) =>
  defineCard({
    id,
    icon,
    placement: 'instant',
    long,
    flavor,
    targets: [T.empty((c, sq) => summonSquares(c.s, c.me).includes(sq), { prompt })],
    resolve(rc, picks) {
      // A second resolution (Double or Nothing) finds the square taken: the nearest one instead.
      const want = sqAt(picks[0]);
      const sq = standable(rc)(want) ? want : summonSquares(rc.s, rc.me)[0];
      if (sq !== undefined) spawnPiece(rc.ctx, type, rc.me, sq, { src: rc.src });
    },
    anim: anim('effect.mythic', icon, { bespoke }),
  });

// EFF-M01 Parry Terry
summon(
  'EFF-M01',
  'T',
  '🤺',
  'parryTerry',
  'Choose where Parry Terry arrives.',
  'Parry Terry arrives on the centre of your third rank and moves up to 2 squares in any line. On every other enemy turn (the first one first) his parry is up: the first enemy attack on him that turn is turned back. A piece that captures him is destroyed instead (a Shielded or Warded one is only stopped, and a king can’t take him then); an enemy Attack card or Stage effect does nothing to him.',
  'He has never once started a fight. He has finished all of them.',
);

// EFF-M02 Bounce Back
summon(
  'EFF-M02',
  'U',
  '🪃',
  'bounceBack',
  'Choose where Bounce Back arrives.',
  'Bounce Back arrives on the centre of your third rank. He steps 1 square forward, left or right. While he stands, your two most valuable pieces (not him, not your king) are Warded: enemy pieces can’t capture them and enemy cards can’t touch them. On every other enemy turn (the first one first) he bounces: nothing of the enemy’s can capture or affect him.',
  'Whatever you throw at him comes back. Usually at your head.',
);

// EFF-M03 No Limits (M10)
summon(
  'EFF-M03',
  'L',
  '🦾',
  'noLimits',
  'Choose where No Limits arrives.',
  'No Limits arrives on the centre of your third rank. Its move is a dash: up to 7 steps, each 1 square forward, back, left or right onto an empty square, never back over its own trail. It captures only diagonally, and only with its first step or its seventh (a dash may do both). Your opponent never watches it run: they see the whole dash at once, replayed in Overdrive. Heat: each turn you dash with it adds 1 heat, and each turn of yours without a dash takes 1 off, so it cools 3, 2, 1, 0. At 3 it is red hot; one more dash and it goes haywire: your opponent controls it for their next 2 turns.',
  'Seven steps before your next heartbeat. The body keeps the receipt.',
);
