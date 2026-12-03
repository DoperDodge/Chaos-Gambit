/**
 * M6 acceptance sweep: every one of the 252 cards plays in the sandbox (middlegame or start
 * position), shows its flying card and draws board effects, and no animation throws.
 * Runs at Fast speed and skips each animation once its board effect has started.
 */
import { expect, test } from '@playwright/test';
import { setSettings } from './helpers';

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
    // positions tried in order until the card is playable (the Codex preview's list)
    const POSITIONS = await page.evaluate(() => window.__cg!.positions());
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
