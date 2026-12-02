/** RITUAL (21): pay a price for power. Sacrifices are never refunded (§7.6). */
import { sacrifice, transform } from '../../engine/ops/pieces.js';
import { defineCard } from '../catalog.js';
import { spinWheel } from '../wheel.js';
import { anim, F, ownPawns, pc, T } from './helpers.js';

// ---- RIT-C02 Blood for Cards ------------------------------------------------------------------
defineCard({
  id: 'RIT-C02',
  icon: '🩸',
  placement: 'instant',
  targets: [T.own(F.pawn, { prompt: 'Sacrifice a pawn.', role: 'sacrifice' })],
  cost(rc, picks) {
    sacrifice(rc.ctx, pc(rc, picks, 0), rc.src);
  },
  resolve(rc) {
    spinWheel(rc.ctx, rc.me, { how: rc.src });
  },
  anim: anim('ritual.common', '🩸'),
  tags: ['sacrifice'],
});

// ---- RIT-E01 Hercules (anchor §8.6) -----------------------------------------------------------
defineCard({
  id: 'RIT-E01',
  icon: '💪',
  placement: 'primed',
  long: 'Play: sacrifice a pawn (needs at least 2). Then, during your next 2 turns, activate it for free: another pawn becomes a Queen for 5 of your turns and then reverts to a pawn on its current square (on its far rank it promotes to a Queen). If the window passes, it fizzles. Only playing it can be countered.',
  targets: [T.own(F.pawn, { prompt: 'Sacrifice a pawn to prime Hercules.', role: 'sacrifice' })],
  canPlay: (c) => (ownPawns(c).length >= 2 ? true : 'Needs at least 2 pawns.'),
  cost(rc, picks) {
    sacrifice(rc.ctx, pc(rc, picks, 0), rc.src);
  },
  resolve(rc) {
    const s = rc.ctx.s;
    s.players[rc.me].primed.push({ iid: rc.iid, id: rc.src, born: s.turn.seq, n: 2 });
    rc.ctx.log.emit({ t: 'PRIMED', side: rc.me, iid: rc.iid, card: rc.src, n: 2 });
  },
  primed: {
    window: 2,
    targets: [T.own(F.pawn, { prompt: 'Choose the pawn that becomes a Queen.' })],
    activate(rc, picks) {
      transform(rc.ctx, pc(rc, picks, 0), 'Q', 5, rc.me, rc.src);
    },
  },
  anim: anim('ritual.epic', '💪', { bespoke: 'hercules' }),
  tags: ['sacrifice', 'primed'],
});
