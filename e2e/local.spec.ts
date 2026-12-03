import { expect, test } from '@playwright/test';
import { VIEWPORTS } from './viewports';
import { move, setSettings } from './helpers';

const SHOTS = 'e2e/screenshots';

for (const vp of VIEWPORTS) {
  test.describe(vp.name, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      deviceScaleFactor: 1,
    });

    test('home and a local game in progress', async ({ page }) => {
      await page.goto('/');
      await setSettings(page, { autoFlipLocal: false, name: 'Ulo', animSpeed: 'off' });
      await page.reload();
      await expect(page.getByRole('heading', { name: /chaos gambit/i })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/${vp.name}-home.png` });

      await page
        .getByRole('radiogroup', { name: 'Mode', exact: true })
        .getByRole('radio', { name: /Normal/ })
        .click();
      await page.getByRole('button', { name: 'Start local game' }).click();
      const board = page.getByRole('grid');
      await expect(board).toBeVisible();

      // Board fits on screen and squares are >= 44 px on phones (§10.2).
      const box = (await board.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(-1);
      expect(box.y).toBeGreaterThanOrEqual(-1);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
      expect(box.width / 8).toBeGreaterThanOrEqual(44);

      // No page scroll (no rubber-band / overflow).
      const scroll = await page.evaluate(() => ({
        w: document.documentElement.scrollWidth,
        h: document.documentElement.scrollHeight,
      }));
      expect(scroll.w).toBeLessThanOrEqual(vp.width);
      expect(scroll.h).toBeLessThanOrEqual(vp.height);

      const decide = async () => {
        const keep = page.getByRole('button', { name: /^(Keep|Decline)$/ });
        if (await keep.count()) await keep.first().click();
      };
      for (const [a, b] of [
        ['e2', 'e4'],
        ['d7', 'd5'],
        ['e4', 'd5'],
        ['g8', 'f6'],
        ['f1', 'b5'],
      ] as const) {
        await decide();
        await move(page, board, a, b);
      }
      await decide();
      await expect(page.getByRole('gridcell', { name: 'd5, white pawn' })).toBeVisible();
      await expect(page.getByRole('gridcell', { name: 'f6, black knight' })).toBeVisible();
      await expect(page.getByRole('gridcell', { name: 'b5, white bishop' })).toBeVisible();
      // Bishop b5 gives check: the black king's panel shows it.
      await expect(page.getByText('check', { exact: true })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/${vp.name}-game.png` });
    });
  });
}

for (const vp of VIEWPORTS) {
  test.describe(`${vp.name} sandbox`, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      deviceScaleFactor: 1,
    });
    test('cards, zones and statuses render', async ({ page }) => {
      await page.goto('/');
      await setSettings(page, { autoFlipLocal: false, animSpeed: 'off' });
      await page.goto('/sandbox');
      for (const [name, side] of [
        ['Graveyard', 'White'],
        ['Buckler', 'White'],
        ['Hercules', 'White'],
        ['Snare', 'Black'],
      ] as const)
        await page.getByRole('button', { name: `Give ${name} to ${side}` }).click();
      await page
        .getByRole('button', { name: /Sandbox/ })
        .first()
        .click();
      const board = page.getByRole('grid');
      await page.getByRole('button', { name: /Graveyard, Rare Stage/ }).click();
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Choose targets' })).toBeVisible();
      // Click the cell through its locator: it waits until the layout (target bar) has settled.
      await page.getByRole('gridcell', { name: /^d4,/ }).click();
      await page.getByRole('button', { name: 'Confirm' }).click();
      await move(page, board, 'e2', 'e4');
      await expect(
        page
          .getByRole('button', { name: /active effects/ })
          .or(page.getByRole('button', { name: /^Graveyard/ }))
          .first(),
      ).toBeVisible();
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scroll).toBeLessThanOrEqual(vp.width);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-sandbox.png` });
    });
  });
}
