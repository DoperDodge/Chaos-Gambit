/** ATTACK (37): direct action against enemy pieces. */
import { destroyPiece, displace } from '../../engine/ops/pieces.js';
import { addStatus, hasStatus } from '../../engine/ops/status.js';
import { defineCard } from '../catalog.js';
import { emptySquareOk } from '../targets.js';
import { adj, adjacent, anim, pc, sqAt, T } from './helpers.js';

// ---- ATK-C01 Shove ----------------------------------------------------------------------------
defineCard({
  id: 'ATK-C01',
  icon: '🫸',
  placement: 'instant',
  targets: [
    T.enemy((c, p) => adj(c.s, p.sq).some((sq) => emptySquareOk(c, sq)), {
      prompt: 'Choose an enemy piece to shove.',
    }),
    T.empty((c, sq, picks) => adjacent(c.s, pc(c, picks, 0).sq, sq), {
      prompt: 'Choose where it lands.',
      role: 'destination',
    }),
  ],
  resolve(rc, picks) {
    displace(rc.ctx, pc(rc, picks, 0), sqAt(picks[1]), 'push', rc.src);
  },
  anim: anim('attack.common', '🫸'),
  wild: true,
});

// ---- ATK-R03 Poison Touch ---------------------------------------------------------------------
defineCard({
  id: 'ATK-R03',
  icon: '🐍',
  placement: 'instant',
  targets: [T.enemy(undefined, { prompt: 'Choose an enemy piece to poison.' })],
  resolve(rc, picks) {
    addStatus(rc.ctx, pc(rc, picks, 0), 'doomed', { n: 4, by: rc.me, src: rc.src });
  },
  anim: anim('attack.rare', '🐍'),
  wild: true,
});

// ---- ATK-E02 Execution ------------------------------------------------------------------------
defineCard({
  id: 'ATK-E02',
  icon: '🪓',
  placement: 'instant',
  targets: [
    T.enemy((_c, p) => hasStatus(p, 'frozen') || hasStatus(p, 'marked'), {
      prompt: 'Choose a Frozen or Marked enemy piece.',
    }),
  ],
  resolve(rc, picks) {
    destroyPiece(rc.ctx, pc(rc, picks, 0), 'card', { src: rc.src });
  },
  anim: anim('attack.epic', '🪓'),
  wild: true,
});
