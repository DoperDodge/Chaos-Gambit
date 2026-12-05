import { describe, expect, it } from 'vitest';
import { allCards } from '../src/index.js';
import { botFuzz } from './helpers/botfuzz.js';

describe('bot fuzz with cards (fast sample)', () => {
  it('60 card-aware games: no invariant or redaction violations, no stuck phases', () => {
    const rep = botFuzz(60, 11, { config: { wheelEvery: 1 } });
    if (rep.violations.length) console.log(rep.violations.slice(0, 5).join('\n'));
    expect(rep.violations).toEqual([]);
    expect(rep.games).toBe(60);
    // Broad coverage: most implemented cards get played (conditional ones like Execution may not;
    // every card also has its own unit test).
    const played = new Set(Object.keys(rep.cardsPlayed).map((k) => k.replace('*', '')));
    const all = allCards();
    const coverage = all.filter((c) => played.has(c.id)).length / all.length;
    expect(coverage).toBeGreaterThanOrEqual(0.75);
  });
});
