/** Status-driven behaviours shared by many cards (Hasted, Quick Step...). */
import { grantExtraMove } from '../../engine/ops/player.js';
import { hasStatus, removeStatus } from '../../engine/ops/status.js';
import type { Side } from '../../engine/types.js';
import { LISTENERS } from '../system.js';

// Hasted: after moving, one more non-capturing move with the same piece (once per turn).
// Quick Step: the chosen piece moves twice this turn; the second can't capture.
LISTENERS.moved.push((ctx, mover, _m, info) => {
  if (info.extra || mover.ctrl === 2) return;
  const t = ctx.s.turn;
  if (mover.ctrl !== t.side) return;
  const side = mover.ctrl as Side;
  if (hasStatus(mover, 'quickStep')) {
    removeStatus(ctx, mover, (st) => st.k === 'quickStep', 'used', true);
    grantExtraMove(ctx, side, { piece: mover.id, noCapture: true, src: 'EFF-C02' });
    return;
  }
  if (hasStatus(mover, 'hasted') && !t.hastedUsed.includes(mover.id)) {
    t.hastedUsed.push(mover.id);
    grantExtraMove(ctx, side, { piece: mover.id, noCapture: true, src: 'hasted' });
  }
});

// Doomed (§8.4): "destroyed at the end of its owner's Nth turn unless it captures first".
// Only a doom that existed before this move: a Poison Dart doom earned by the capture itself stays.
LISTENERS.moved.push((ctx, mover, _m, info) => {
  if (info.captured && hasStatus(mover, 'doomed'))
    removeStatus(ctx, mover, (st) => st.k === 'doomed' && st.born !== ctx.s.turn.seq, 'captured');
});
