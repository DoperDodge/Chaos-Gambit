import { describe, expect, it } from 'vitest';
import { botFuzz } from './helpers/botfuzz.js';

describe('bot fuzz (slow, §13 M4: 500 games)', () => {
  for (let part = 0; part < 5; part++) {
    it(`100 games, part ${part + 1}/5`, async () => {
      await new Promise((r) => setImmediate(r));
      const rep = botFuzz(100, 500 + part, { config: { wheelEvery: part % 2 ? 1 : 2 } });
      if (rep.violations.length) console.log(rep.violations.slice(0, 5).join('\n'));
      expect(rep.violations).toEqual([]);
      expect(rep.games).toBe(100);
    });
  }
});
