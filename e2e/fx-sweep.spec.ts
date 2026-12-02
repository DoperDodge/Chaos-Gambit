/**
 * M6 acceptance sweep: every one of the 250 cards plays in the sandbox (middlegame or start
 * position), shows its flying card and draws board effects, and no animation throws.
 * Runs at Fast speed and skips each animation once its board effect has started.
 */
import { expect, test } from '@playwright/test';
import { setSettings } from './helpers';

/** Positions tried in order until the card is playable. */
const POSITIONS: { fen?: string; rich?: boolean; moves?: string[] }[] = [
  { fen: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 1' },
  {},
  // pawns on d5/a6, a pincered e5 pawn; captured pieces, statuses, face-down cards on both sides
  { fen: 'r1bq1rk1/1p3ppp/P1np1n2/2pPpN2/2B1P3/2N5/1PP2PPP/R1BQ1RK1 w - - 0 1', rich: true },
  // history for Time Rewind, Take Back, Gravity Crush; an undefended bishop on c5
  { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'd2d3', 'g8f6'] },
  // queens traded off (Coronation Rite needs an empty throne)
  { fen: 'r1b1k2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1B1K2R w KQkq - 0 1' },
];
const CHUNKS = 4;

test.describe.configure({ mode: 'parallel' });

for (let chunk = 0; chunk < CHUNKS; chunk++) {
  test(`every card animates (part ${chunk + 1}/${CHUNKS})`, async ({ page }) => {
    test.setTimeout(400_000);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    await setSettings(page, { animSpeed: 'fast', sound: false, haptics: false, autoFlipLocal: false });
    await page.goto('/sandbox');
    await page.waitForFunction(() => !!window.__cg);
    const all = await page.evaluate(() => window.__cg!.cards());
    const ids = all.filter((_, i) => i % CHUNKS === chunk);
    const unplayable: string[] = [];
    const silent: string[] = [];
    for (const id of ids) {
      let played = false;
      for (const pos of POSITIONS) {
        const before = await page.evaluate(() => window.__cg!.fx());
        const err = await page.evaluate(([o, c]) => window.__cg!.reset(o) ?? window.__cg!.play(c), [
          pos,
          id,
        ] as const);
        if (err) continue;
        played = true;
        // Fast: the Legendary board effect starts at 0.4 x 2600 x 0.5 ms
        await page.waitForTimeout(650);
        const after = await page.evaluate(() => window.__cg!.fx());
        if (after.drawn <= before.drawn && after.cards <= before.cards) silent.push(id);
        await page.evaluate(() => window.__cg!.skip());
        break;
      }
      if (!played) unplayable.push(id);
      expect(errors, `${id} threw`).toEqual([]);
    }
    test.info().annotations.push({ type: 'unplayable here', description: unplayable.join(' ') || '-' });
    expect(silent, 'cards that showed nothing').toEqual([]);
    expect(unplayable, 'cards with no legal play in any test position').toEqual([]);
  });
}
