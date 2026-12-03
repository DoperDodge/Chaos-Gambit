/**
 * Bot fuzz and strength ordering (M9, slow suite). Every decision comes from the bot's own view
 * and must be accepted by the real game; stronger levels must beat weaker ones in plain chess.
 */
import { describe, expect, it } from 'vitest';
import type { GameConfig, ModeId } from '../src/index.js';
import { SearchPos, evaluate, type BotLevelId } from '../src/bot/index.js';
import { playBotGame } from './helpers/botgames.js';

const MYTHIC_HEAVY: Partial<GameConfig> = {
  wheelEvery: 1,
  wheelWeights: { common: 50, rare: 30, epic: 15, legendary: 5, mythic: 200 },
};

describe('bot fuzz (M9)', () => {
  const runs: { mode: ModeId; levels: [BotLevelId, BotLevelId]; config?: Partial<GameConfig> }[] = [];
  const pairs: [BotLevelId, BotLevelId][] = [
    ['beginner', 'casual'],
    ['casual', 'club'],
    ['club', 'expert'],
    ['expert', 'beginner'],
  ];
  for (const mode of ['normal', 'chaos', 'blitz'] as const)
    for (const levels of pairs) runs.push({ mode, levels, config: { wheelEvery: 1 } });
  for (const levels of pairs) runs.push({ mode: 'normal', levels, config: MYTHIC_HEAVY });

  const tally = { tried: 0, rejects: 0 };
  // one test per batch, yielding between games so Vitest's worker stays responsive
  for (let b = 0; b < runs.length; b += 4) {
    const batch = runs.slice(b, b + 4);
    it(`${batch[0]!.mode}${batch[0]!.config === MYTHIC_HEAVY ? ' (Mythic-heavy)' : ''}: every bot decision is accepted, nobody gets stuck`, async () => {
      const problems: string[] = [];
      for (const [j, r] of batch.entries()) {
        const rep = playBotGame({ ...r, seed: 500 + b + j, maxDecisions: 160 });
        tally.tried += rep.cardsTried;
        tally.rejects += rep.cardRejects;
        for (const p of [...rep.rejected, ...rep.stuck]) problems.push(`${r.levels.join('/')}: ${p}`);
        await new Promise((res) => setTimeout(res, 0));
      }
      expect(problems).toEqual([]);
    });
  }

  it('cards get played, and a choice rarely trips over hidden information', () => {
    expect(tally.tried).toBeGreaterThan(100);
    expect(tally.rejects / tally.tried).toBeLessThan(0.03);
  });
});

describe('bot strength ordering (M9)', () => {
  /** Score for `a` over `games` plain-chess games against `b`, colours alternating. */
  async function match(a: BotLevelId, b: BotLevelId, games: number): Promise<number> {
    let score = 0;
    for (let g = 0; g < games; g++) {
      await new Promise((res) => setTimeout(res, 0));
      const aSide = g % 2 === 0 ? 0 : 1;
      const levels: [BotLevelId, BotLevelId] = aSide === 0 ? [a, b] : [b, a];
      const rep = playBotGame({ mode: 'pure', levels, seed: 900 + g, maxDecisions: 160 });
      const s = rep.state;
      expect(rep.rejected).toEqual([]);
      if (s.result) {
        score += s.result.winner === null ? 0.5 : s.result.winner === aSide ? 1 : 0;
        continue;
      }
      // unfinished after 160 plies: adjudicate on the evaluation (White's view)
      const e = evaluate(SearchPos.fromState(s)) * (s.turn.side === 0 ? 1 : -1);
      const forA = aSide === 0 ? e : -e;
      score += forA > 150 ? 1 : forA < -150 ? 0 : 0.5;
    }
    return score;
  }

  it('Club beats Beginner', async () => {
    expect(await match('club', 'beginner', 8)).toBeGreaterThanOrEqual(7);
  });

  it('Expert beats Casual', async () => {
    expect(await match('expert', 'casual', 8)).toBeGreaterThanOrEqual(7);
  });
});
