import { expect, test, type Locator, type Page } from '@playwright/test';
import { move, setSettings } from './helpers';

/** Play vs bot (M9): Home panel, the bot answering as either colour, Blitz clock, draw offers. */
const SHOTS = 'e2e/screenshots';

const VIEWS = [
  { name: 'phone-390x844', width: 390, height: 844, mobile: true },
  { name: 'desktop-1280x720', width: 1280, height: 720, mobile: false },
] as const;

/** Labels of every square holding a piece of `color` (changes when that side moves). */
const pieces = (board: Locator, color: 'white' | 'black') =>
  board
    .getByRole('gridcell', { name: new RegExp(`, ${color} `) })
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).join('|'));

async function startBot(
  page: Page,
  o: { level: string; color: 'White' | 'Black' | 'Random'; mode: 'Normal' | 'Chaos' | 'Blitz' | 'Pure' },
) {
  await page
    .getByRole('radiogroup', { name: 'Bot difficulty' })
    .getByRole('radio', { name: new RegExp(o.level) })
    .click();
  await page.getByRole('radiogroup', { name: 'Your colour' }).getByRole('radio', { name: o.color }).click();
  await page.getByRole('radiogroup', { name: 'Bot game mode' }).getByRole('radio', { name: o.mode }).click();
  await page.getByRole('button', { name: 'Play vs bot' }).click();
  const board = page.getByRole('grid');
  await expect(board).toBeVisible();
  return board;
}

/** Wait until the bot (playing `color`) has moved: its pieces stand somewhere new. */
async function botMoved(board: Locator, color: 'white' | 'black', before: string) {
  await expect.poll(() => pieces(board, color), { timeout: 20_000 }).not.toBe(before);
}

for (const vp of VIEWS) {
  test.describe(vp.name, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      deviceScaleFactor: 1,
    });

    test('pick a level on Home and play the bot as White', async ({ page }) => {
      await page.goto('/');
      await setSettings(page, { autoFlipLocal: false, name: 'Ulo', animSpeed: 'off' });
      await page.reload();
      const levels = page.getByRole('radiogroup', { name: 'Bot difficulty' });
      await expect(levels.getByRole('radio')).toHaveCount(6);
      await expect(levels.getByRole('radio', { name: /Grandmaster/ })).toBeVisible();
      await levels.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/${vp.name}-bot-home.png` });

      const board = await startBot(page, { level: 'Club', color: 'White', mode: 'Pure' });
      await expect(page.getByText('vs Club bot · Pure')).toBeVisible();
      let black = await pieces(board, 'black');
      await move(page, board, 'e2', 'e4');
      await expect(page.getByRole('status', { name: 'The bot is thinking' })).toBeVisible();
      await botMoved(board, 'black', black);
      await expect(page.getByRole('status', { name: 'The bot is thinking' })).toHaveCount(0);
      black = await pieces(board, 'black');
      await move(page, board, 'd2', 'd4');
      await botMoved(board, 'black', black);
      await expect(page.getByRole('gridcell', { name: 'd4, white pawn' })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/${vp.name}-bot-game.png` });
    });
  });
}

test.describe('bot (desktop)', () => {
  test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

  test('as Black the bot opens, and the board is turned for you', async ({ page }) => {
    await page.goto('/');
    await setSettings(page, { name: 'Ulo', animSpeed: 'off' });
    await page.reload();
    const board = await startBot(page, { level: 'Casual', color: 'Black', mode: 'Normal' });
    await expect(page.getByText('vs Casual bot · Normal')).toBeVisible();
    // White moves first by itself (a card may come first; a pawn or knight move always follows)
    const start = 'a2|b2|c2|d2|e2|f2|g2|h2';
    await expect
      .poll(async () => {
        const w = await pieces(board, 'white');
        return start.split('|').every((sq) => w.includes(`${sq}, white pawn`)) &&
          w.includes('b1, white knight') &&
          w.includes('g1, white knight')
          ? 'unmoved'
          : 'moved';
      })
      .toBe('moved');
    // Black at the bottom: a8 is in the bottom-left corner
    const a8 = (await page.getByRole('gridcell', { name: /^a8/ }).boundingBox())!;
    const h1 = (await page.getByRole('gridcell', { name: /^h1/ }).boundingBox())!;
    expect(a8.y).toBeGreaterThan(h1.y);
    await page.screenshot({ path: `${SHOTS}/bot-as-black.png` });
  });

  test('Blitz against the bot runs a 30-second move clock', async ({ page }) => {
    await page.goto('/');
    await setSettings(page, { autoFlipLocal: false, name: 'Ulo', animSpeed: 'off' });
    await page.reload();
    const board = await startBot(page, { level: 'Beginner', color: 'White', mode: 'Blitz' });
    await expect(page.getByText('vs Beginner bot · Blitz')).toBeVisible();
    const timer = page.getByRole('timer').first();
    await expect(timer).toBeVisible();
    await expect(timer).toHaveAttribute('aria-label', /Move timer (2\d|30) seconds/);
    const keep = page.getByRole('button', { name: /^(Keep|Decline)$/ });
    if (await keep.count()) await keep.first().click();
    const black = await pieces(board, 'black');
    await move(page, board, 'e2', 'e4');
    await botMoved(board, 'black', black);
    await page.screenshot({ path: `${SHOTS}/bot-blitz.png` });
  });

  test('the bot declines a draw when it is not worse', async ({ page }) => {
    await page.goto('/');
    await setSettings(page, { autoFlipLocal: false, name: 'Ulo', animSpeed: 'off' });
    await page.reload();
    await startBot(page, { level: 'Expert', color: 'White', mode: 'Pure' });
    await page.getByRole('button', { name: /menu/i }).first().click();
    await page.getByRole('button', { name: 'Offer a draw' }).click();
    await expect(page.getByText('Draw declined')).toBeVisible();
    const log = page.getByRole('region', { name: 'Game log' });
    await expect(log.getByText('You offer a draw')).toBeVisible();
    await expect(log.getByText('Expert bot declined the draw')).toBeVisible();
  });
});
