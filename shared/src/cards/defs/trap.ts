/** TRAP (34): face-down ambushes. */
import { addStatus } from '../../engine/ops/status.js';
import { defineCard } from '../catalog.js';
import { anim, T } from './helpers.js';

// ---- TRP-C01 Snare ----------------------------------------------------------------------------
defineCard({
  id: 'TRP-C01',
  icon: '🪤',
  placement: 'set',
  targets: [T.empty(undefined, { prompt: 'Choose an empty square to hide the snare.' })],
  trap: {
    trigger: 'land',
    anchor: 'square',
    fire(rc, info) {
      if (info.intruder) addStatus(rc.ctx, info.intruder, 'frozen', { n: 2, by: rc.me, src: rc.src });
    },
  },
  resolve() {},
  anim: anim('trap.common', '🪤'),
  tags: ['hidden'],
});
