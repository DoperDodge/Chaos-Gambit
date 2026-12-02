/** EFFECT (58): buffs, utility, card economy. */
import { grantExtraTurn } from '../../engine/ops/player.js';
import { addStatus } from '../../engine/ops/status.js';
import { defineCard } from '../catalog.js';
import './common.js';
import { anim, pc, T } from './helpers.js';

// ---- EFF-C01 Buckler --------------------------------------------------------------------------
defineCard({
  id: 'EFF-C01',
  icon: '🛡️',
  placement: 'instant',
  targets: [T.own(undefined, { prompt: 'Choose one of your pieces to shield.' })],
  resolve(rc, picks) {
    addStatus(rc.ctx, pc(rc, picks, 0), 'shielded', { n: 2, by: rc.me, src: rc.src });
  },
  anim: anim('effect.common', '🛡️'),
  wild: true,
});

// ---- EFF-C02 Quick Step -----------------------------------------------------------------------
defineCard({
  id: 'EFF-C02',
  icon: '👟',
  placement: 'instant',
  long: 'Move the chosen piece as your chess move; it may then move once more (non-capturing). Moving a different piece wastes it.',
  targets: [T.own(undefined, { prompt: 'Choose the piece that will move twice.' })],
  resolve(rc, picks) {
    addStatus(rc.ctx, pc(rc, picks, 0), 'quickStep', { n: 1, tick: 'turn', by: rc.me, src: rc.src });
  },
  anim: anim('effect.common', '👟'),
  wild: true,
});

// ---- EFF-E05 Time Stop ------------------------------------------------------------------------
defineCard({
  id: 'EFF-E05',
  icon: '⏸️',
  placement: 'instant',
  targets: [],
  resolve(rc) {
    grantExtraTurn(rc.ctx, rc.me);
  },
  anim: anim('effect.epic', '⏸️', { bespoke: 'timeStop' }),
  wild: true,
});
