/**
 * COUNTER (22): set face-down, fire automatically when the enemy plays a matching card (§8.5).
 * Ladder: Common counters answer Rare cards, Rare answer Epic, Epic answer Legendary, the
 * Legendary counter answers anything.
 */
import { getPiece } from '../../engine/board.js';
import { addStatus } from '../../engine/ops/status.js';
import type { CardClass, Rarity } from '../../engine/types.js';
import { defineCard, mustCard } from '../catalog.js';
import { openPrompt, playCtx, registerPrompt, resolveAs } from '../play.js';
import { findSequence, randomSequence } from '../targets.js';
import type { CounterDef } from '../types.js';
import { discardCard, freeCard } from '../wheel.js';
import { standable } from '../../engine/ops/pieces.js';
import { adj, anim, displacementExposes } from './helpers.js';

function counterCard(
  id: string,
  icon: string,
  counter: CounterDef,
  long?: string,
  fx?: ReturnType<typeof anim>,
) {
  defineCard({
    id,
    icon,
    placement: 'set',
    ...(long ? { long } : {}),
    targets: [],
    counter,
    resolve() {},
    ...(fx ? { anim: fx } : {}),
    tags: ['hidden', 'counter'],
  });
}
const cancels = (
  rarity: Rarity[] | 'any',
  cls?: CardClass[],
  mustTargetOwner?: boolean,
): CounterDef['negates'] => ({
  rarity,
  ...(cls ? { cls } : {}),
  ...(mustTargetOwner ? { mustTargetOwner } : {}),
});

// =============================================================================== COMMON (12)

counterCard(
  'CTR-C01',
  '✋',
  { negates: cancels(['rare'], ['attack'], true) },
  'Lives up to 10 of your turns. Ignores Epic/Legendary cards and cards of other classes.',
);
counterCard('CTR-C02', '🚫', { negates: cancels(['rare'], ['stage']) });
counterCard('CTR-C03', '🤫', { negates: cancels(['rare'], ['effect']) });
counterCard('CTR-C04', '⛔', { negates: cancels(['rare'], ['ritual']) });
counterCard('CTR-C05', '🔏', { negates: cancels(['rare'], ['realm']) });
counterCard('CTR-C06', '🛡️', { negates: cancels(['rare'], ['chaos']) });
counterCard(
  'CTR-C07',
  '✂️',
  { trapRarity: ['rare'] },
  'Fires when an enemy Rare trap springs on one of your pieces: the trap is revealed and destroyed with no effect.',
);
counterCard(
  'CTR-C08',
  '🎣',
  { baitSwitch: ['rare'] },
  'Protects your Rare cards: the first enemy Counter that fires against one is cancelled instead (both are revealed) and your card resolves.',
);
counterCard(
  'CTR-C09',
  '🤺',
  {
    negates: cancels(['rare'], ['attack'], true),
    onFire(rc, played) {
      const p = played.targetPiece !== undefined ? getPiece(rc.s, played.targetPiece) : undefined;
      if (!p || p.sq < 0 || p.board !== 0) return;
      const ok = standable(rc.ctx, 0);
      if (adj(rc.s, p.sq).some((q) => ok(q) && !displacementExposes(rc.s, p.id, q)))
        openPrompt(rc.ctx, rc.me, 'freeStep', { pid: p.id, src: rc.src });
    },
  },
  'After cancelling, the targeted piece may take a free 1-square step (your choice, or skip).',
);
counterCard('CTR-C10', '🥊', {
  negates: cancels(['rare'], ['attack'], true),
  onFire(rc, played) {
    const p = played.targetPiece !== undefined ? getPiece(rc.s, played.targetPiece) : undefined;
    if (p && p.sq >= 0) addStatus(rc.ctx, p, 'shielded', { n: 2, by: rc.me, src: rc.src });
  },
});
counterCard(
  'CTR-C11',
  '🃏',
  { never: true, expiry: 5, onExpire: (rc) => void freeCard(rc.ctx, rc.me, 'common', rc.src) },
  'Never fires. When it expires after 5 of your turns you get a free Common card.',
);
counterCard('CTR-C12', '♻️', {
  negates: cancels(['rare'], ['attack', 'stage']),
  onFire: (rc) => void freeCard(rc.ctx, rc.me, 'common', rc.src),
});

// =============================================================================== RARE (6)

counterCard('CTR-R01', '🛑', { negates: cancels(['epic'], ['attack'], true) });
counterCard(
  'CTR-R02',
  '🪞',
  {
    negates: cancels(['epic'], ['attack']),
    onFire(rc, played) {
      const def = played.def;
      const s = rc.s;
      const ctxFor = () => playCtx(s, rc.me, def, 0);
      const ok = !def.canPlay || def.canPlay(ctxFor()) === true;
      if (!ok) return;
      resolveAs(
        rc.ctx,
        rc.me,
        def,
        () =>
          def.targets.length
            ? (def.autoPick?.(ctxFor()) ?? randomSequence(ctxFor(), def.targets, s.rng))
            : [],
        12,
      );
    },
  },
  'The reflected attack picks random valid targets among the enemy pieces (it never exposes your own king; if no target works it is simply cancelled).',
);
counterCard('CTR-R03', '🌫️', { negates: cancels(['epic'], ['stage']) });
counterCard('CTR-R04', '🤫', { negates: cancels(['epic'], ['effect', 'ritual']) });
counterCard(
  'CTR-R05',
  '🔨',
  { trapRarity: ['epic'] },
  'Fires when an enemy Epic trap springs on one of your pieces: the trap is revealed and destroyed with no effect.',
);
counterCard('CTR-R06', '🌀', { negates: cancels(['epic'], ['realm', 'chaos']) });

// =============================================================================== EPIC (3)

counterCard('CTR-E01', '😇', {
  negates: cancels(['legendary'], ['attack', 'effect']),
  trapRarity: ['legendary'],
});
counterCard('CTR-E02', '⚓', { negates: cancels(['legendary'], ['stage', 'realm', 'chaos']) });
counterCard(
  'CTR-E03',
  '🩸',
  {
    negates: cancels(['legendary']),
    onFire(rc) {
      for (const c of [...rc.s.players[rc.me].hand])
        if (!c.keep) discardCard(rc.ctx, rc.me, c.iid, rc.src, { reveal: true });
    },
  },
  'After cancelling, you discard every held card except Keepsakes.',
);

// =============================================================================== LEGENDARY (1)

counterCard(
  'CTR-L01',
  '🔮',
  {
    negates: cancels('any'),
    onFire(rc, played) {
      const def = played.def;
      // Realm and primed cards can't be played "on the enemy's turn" sensibly: just cancelled.
      if (def.cls === 'realm' || (def.placement !== 'instant' && def.placement !== 'persistent')) return;
      const c = playCtx(rc.s, rc.me, def, 0);
      if (def.canPlay && def.canPlay(c) !== true) return;
      if (!def.targets.length) {
        resolveAs(rc.ctx, rc.me, def, () => [], 1);
        return;
      }
      if (findSequence(c, def.targets)) openPrompt(rc.ctx, rc.me, 'stolenFate', { card: def.id }, true);
    },
  },
  'You choose the stolen card’s targets as if you had played it (no costs). If it has no legal targets for you, or would expose your own king, it is simply cancelled.',
  anim('counter.legendary', '🔮', { bespoke: 'stolenFate' }),
);
registerPrompt({
  k: 'stolenFate',
  card: (_s, d) => String(d.card),
  targets: (_s, _side, d) => mustCard(String(d.card)).targets,
  resolve(ctx, side, d, picks) {
    if (!picks) return;
    const def = mustCard(String(d.card));
    if (!resolveAs(ctx, side, def, () => picks, 1))
      ctx.log.emit({ t: 'CARD_FIZZLED', side, card: def.id, reason: 'would expose your king' });
  },
});
