/** COUNTER (22): set face-down, fire automatically when the enemy plays a matching card. */
import { defineCard } from '../catalog.js';
import { anim } from './helpers.js';

// ---- CTR-C01 Counter (anchor §8.6) ------------------------------------------------------------
defineCard({
  id: 'CTR-C01',
  icon: '✋',
  placement: 'set',
  long: 'Lives up to 10 of your turns. Ignores Epic/Legendary cards and cards of other classes.',
  targets: [],
  counter: { negates: { rarity: ['rare'], cls: ['attack'], mustTargetOwner: true } },
  resolve() {},
  anim: anim('counter.common', '✋'),
  tags: ['hidden'],
});

// ---- CTR-R04 Seal of Silence ------------------------------------------------------------------
defineCard({
  id: 'CTR-R04',
  icon: '🤫',
  placement: 'set',
  targets: [],
  counter: { negates: { rarity: ['epic'], cls: ['effect', 'ritual'] } },
  resolve() {},
  anim: anim('counter.rare', '🤫'),
  tags: ['hidden'],
});
