import { describe, expect, it } from 'vitest';
import { cardDef, makeConfig } from '../../shared/src/index.js';
import { BALANCE_NOTES } from './notes.js';
import { renderReport, type ReportInput } from './report.js';
import { mergeStats, runSim, stationaryOdds } from './sim.js';

const input = (main: ReportInput['main']): ReportInput => ({
  args: { games: main.games, seed: 9, maxActions: 2000, cardRate: 0.4, mode: 'normal', cross: 0 },
  command: 'npm run sim -- --games 4 --seed 9',
  main,
  vs: null,
});

describe('bot simulator (M7)', () => {
  it('plays games through the reducer with no crash, invariant violation or stuck game', () => {
    const st = runSim({ games: 6, seed: 3 });
    expect(st.games).toBe(6);
    expect(st.crashes).toEqual([]);
    expect(st.violations).toEqual([]);
    expect(st.stuck).toBe(0);
    expect(st.sideGames).toBe(12);
    expect(st.scoreSum).toBe(6);
    expect(st.cardsPlayed).toBeGreaterThan(0);
    expect(st.wheel.clean).toBeGreaterThan(0);
  });

  it('gives the same totals and report however the games are split across workers', () => {
    const whole = runSim({ games: 4, seed: 9 });
    const split = mergeStats([
      runSim({ games: 4, seed: 9, from: 0, to: 1 }),
      runSim({ games: 4, seed: 9, from: 1, to: 4 }),
    ]);
    expect(split).toEqual(whole);
    const report = renderReport(input(split));
    expect(report).toBe(renderReport(input(mergeStats([whole]))));
    expect(report).toContain('## Acceptance (M7)');
    expect(report).toContain('## Wheel odds');
  });

  it('the long-run wheel target is the stationary distribution of the pity chain', () => {
    const t = stationaryOdds({ config: makeConfig('normal') });
    // M9: Mythic takes a sliver (0.26 of ~100) and resets pity like an Epic.
    expect(t.odds.common).toBeCloseTo(0.4801, 3);
    expect(t.odds.rare).toBeCloseTo(0.2881, 3);
    expect(t.odds.epic).toBeCloseTo(0.172, 3);
    expect(t.odds.legendary).toBeCloseTo(0.0573, 3);
    expect(t.odds.mythic).toBeCloseTo(0.0025, 3);
    expect(t.pity).toBeCloseTo(0.224, 3);
  });

  it('every balance note names a real card', () => {
    for (const id of Object.keys(BALANCE_NOTES)) expect(cardDef(id), id).toBeDefined();
  });
});
