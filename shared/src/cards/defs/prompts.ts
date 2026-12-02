/** Prompt handlers shared by several cards (choices made outside your own card play). */
import { getPiece } from '../../engine/board.js';
import { displace } from '../../engine/ops/pieces.js';
import { registerPrompt } from '../play.js';
import { adjacent, displacementExposes, sqAt, T } from './helpers.js';

/** "may take a free 1-square step to an empty adjacent square" (Bounce Pad, Parry). */
registerPrompt({
  k: 'freeStep',
  card: (_s, d) => String(d.src),
  targets: (_s, _side, d) => [
    T.empty(
      (c, sq) => {
        const p = getPiece(c.s, d.pid as number);
        return !!p && p.sq >= 0 && adjacent(c.s, p.sq, sq) && !displacementExposes(c.s, p.id, sq);
      },
      { prompt: 'Take a free 1-square step to an empty adjacent square — or skip.' },
    ),
  ],
  resolve(ctx, _side, d, picks) {
    if (!picks?.length) return;
    const p = getPiece(ctx.s, d.pid as number);
    if (!p || p.sq < 0) return;
    displace(ctx, p, sqAt(picks[0]), 'step', String(d.src));
  },
});
