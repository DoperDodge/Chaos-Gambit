/**
 * §13 M5 acceptance per wave: a 500-game bot fuzz limited to that wave's card classes has zero
 * invariant (and redaction) violations. Waves whose cards are not implemented yet are skipped.
 */
import { describe, expect, it } from 'vitest';
import { allCards, type CardClass } from '../src/index.js';
import { botFuzz } from './helpers/botfuzz.js';

const WAVES: { name: string; classes: CardClass[] }[] = [
  { name: '5a Effect + Stage', classes: ['effect', 'stage'] },
  { name: '5b Trap + Counter', classes: ['trap', 'counter'] },
  { name: '5c Attack + Ritual', classes: ['attack', 'ritual'] },
  { name: '5d Realm + Chaos', classes: ['realm', 'chaos'] },
];

for (const w of WAVES) {
  const pool = allCards()
    .filter((c) => w.classes.includes(c.cls))
    .map((c) => c.id);
  const expected = {
    effect: 58,
    stage: 35,
    trap: 34,
    counter: 22,
    attack: 37,
    ritual: 21,
    realm: 11,
    chaos: 32,
  };
  const complete = pool.length === w.classes.reduce((n, c) => n + expected[c], 0);
  describe.skipIf(!complete)(`wave ${w.name}: 500-game bot fuzz limited to its classes`, () => {
    for (let part = 0; part < 5; part++) {
      it(`100 games, part ${part + 1}/5`, async () => {
        await new Promise((r) => setImmediate(r));
        const rep = botFuzz(100, 9000 + part * 17 + w.name.length, {
          config: { wheelEvery: 1, cardPool: pool },
        });
        if (rep.violations.length) console.log(rep.violations.slice(0, 5).join('\n'));
        expect(rep.violations).toEqual([]);
        expect(rep.games).toBe(100);
        const played = Object.keys(rep.cardsPlayed).filter((k) => pool.includes(k.replace('*', '')));
        expect(played.length).toBeGreaterThan(pool.length * 0.5);
      });
    }
  });
}
