/**
 * M10 No Limits: the dash is built with taps (a numbered trail, the Overdrive bar, Go), arrives as
 * one move and is replayed in Overdrive (the board drains and the piece blinks through its path
 * with afterimages); each turn it dashes heats it up, each turn without a dash cools it, and a
 * dash at 3 heat burns it out: the opponent runs it for 2 turns. Frames for review go to
 * e2e/screenshots/nolimits/. Drives the sandbox through the dev-only `window.__cg` hooks.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { clickSquare, setSettings } from './helpers';

const OUT = 'e2e/screenshots/nolimits';
/** The Codex demo position: a black knight on e4, diagonal to where No Limits arrives (d3). */
const KNIGHTS = 'r2q1rk1/ppp2ppp/2nb1n2/4p3/4n3/2N2N2/PPPP1PPP/R1BQ1RK1 w - - 0 1';

async function open(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await setSettings(page, { animSpeed: 'normal', sound: false, haptics: false, autoFlipLocal: false });
  await page.goto('/sandbox');
  await page.waitForFunction(() => !!window.__cg);
  // collapse the sandbox panel so the board is unobstructed
  await page.getByRole('button', { name: /Sandbox/ }).click();
}

const idle = (page: Page, timeout = 15_000) =>
  page.waitForFunction(() => !window.__cg!.busy(), null, { timeout, polling: 50 });

const cell = (page: Page, label: string | RegExp) => page.getByRole('gridcell', { name: label });

/** The board's Overdrive state: 'on' while a dash is replayed, null otherwise. */
const overdrive = (board: Locator) => board.getAttribute('data-overdrive');

async function summon(page: Page, fen: string) {
  expect(await page.evaluate((f) => window.__cg!.reset({ fen: f }), fen)).toBeNull();
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.__cg!.play('EFF-M03'))).toBeNull();
}

test('a dash built with taps: strike, run, strike, then the Overdrive replay', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 1280, 800);
  const board = page.getByRole('grid');
  await summon(page, KNIGHTS);
  // the summon scene: the board scans, afterimages converge on d3
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/summon-700.png` });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/summon-1400.png` });
  await idle(page);
  await expect(cell(page, /^d3, white No Limits/)).toBeVisible();

  // Select it: the bar opens at 0/7 and the first steps light up (e4 is a strike).
  await clickSquare(page, board, 'd3');
  const bar = page.getByRole('group', { name: 'No Limits dash' });
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('0/7');
  await expect(cell(page, /^e4, black knight.*next dash step/)).toBeVisible();
  await expect(cell(page, /^d4, empty, next dash step/)).toBeVisible();
  await page.screenshot({ path: `${OUT}/builder-0.png` });

  // Strike e4, five quiet steps, strike f6 on the seventh.
  for (const sq of ['e4', 'f4', 'g4', 'h4', 'h5', 'g5']) await clickSquare(page, board, sq);
  await expect(bar).toContainText('6/7');
  await expect(cell(page, /^g5, empty, dash step 6/)).toBeVisible();
  await expect(cell(page, /^f6, black knight.*next dash step/)).toBeVisible();
  await page.screenshot({ path: `${OUT}/builder-6.png` });
  await clickSquare(page, board, 'f6');
  await expect(bar).toContainText('7/7');
  await page.screenshot({ path: `${OUT}/builder-7.png` });
  // Undo step takes the strike back off; tapping f6 again puts it back.
  await bar.getByRole('button', { name: /Undo/ }).click();
  await expect(bar).toContainText('6/7');
  await clickSquare(page, board, 'f6');
  await expect(bar).toContainText('7/7');

  // Go: one move, replayed in Overdrive.
  await bar.getByRole('button', { name: /^Go/ }).click();
  await expect(bar).toBeHidden();
  await expect.poll(() => overdrive(board), { timeout: 2_000 }).toBe('on');
  const t0 = Date.now();
  for (const t of [250, 520, 800, 1100, 1450]) {
    const wait = t - (Date.now() - t0);
    if (wait > 0) await page.waitForTimeout(wait);
    await page.screenshot({ path: `${OUT}/replay-${t}.png` });
  }
  await idle(page);
  expect(await overdrive(board)).toBeNull();
  await page.screenshot({ path: `${OUT}/replay-after.png` });
  await expect(cell(page, /^f6, white No Limits/)).toBeVisible();
  await expect(cell(page, /^e4, empty/)).toBeVisible();
  await expect(cell(page, /^d3, empty/)).toBeVisible();
});

test('a far tap fills in a route; reduced motion shows the dash without travel', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 1280, 800);
  const board = page.getByRole('grid');
  await summon(page, '4k3/p7/8/8/8/8/7P/4K3 w - - 0 1');
  await idle(page);
  await clickSquare(page, board, 'd3');
  // h6: seven steps away. One tap fills a route there; a second tap (or Go) sends it.
  await clickSquare(page, board, 'h6');
  const bar = page.getByRole('group', { name: 'No Limits dash' });
  await expect(bar).toContainText('7/7');
  await page.screenshot({ path: `${OUT}/route-h6.png` });
  await clickSquare(page, board, 'h6');
  await expect(bar).toBeHidden();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/reduced-motion.png` });
  await idle(page);
  await expect(cell(page, /^h6, white No Limits/)).toBeVisible();
});

test('heat: a turn off cools it by 1; a dash at 3 burns it out for 2 turns', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 1280, 800);
  const board = page.getByRole('grid');
  await summon(page, '7k/p7/8/8/8/8/7P/K7 w - - 0 1');
  await idle(page);
  const bar = page.getByRole('group', { name: 'No Limits dash' });
  const dashTo = async (from: string, to: string) => {
    await clickSquare(page, board, from);
    await clickSquare(page, board, to);
    await clickSquare(page, board, to);
    await expect(bar).toBeHidden();
    await idle(page);
  };
  const move = async (from: string, to: string) => {
    await clickSquare(page, board, from);
    await clickSquare(page, board, to);
    await idle(page);
  };
  await dashTo('d3', 'd4');
  await move('h8', 'g8');
  await dashTo('d4', 'd5');
  await move('g8', 'h8');
  await dashTo('d5', 'd4');
  await move('h8', 'g8');
  await expect(cell(page, /^d4, white No Limits, overdrive red hot/)).toBeVisible();
  // A turn without a dash takes 1 heat off (it doesn't reset).
  await move('a1', 'b1');
  await move('g8', 'h8');
  await expect(cell(page, /^d4, white No Limits, overdrive heat 2 of 3/)).toBeVisible();
  await clickSquare(page, board, 'd4');
  await expect(bar).toContainText('Heat 2/3: this dash makes it 3/3');
  await page.screenshot({ path: `${OUT}/cooled.png` });
  await clickSquare(page, board, 'd5');
  await clickSquare(page, board, 'd5');
  await expect(bar).toBeHidden();
  await idle(page);
  await move('h8', 'g8');
  // Back at 3: the badge is red hot and the bar warns before the dash that burns it out.
  await expect(cell(page, /^d5, white No Limits, overdrive red hot/)).toBeVisible();
  await clickSquare(page, board, 'd5');
  await expect(bar).toContainText('Red hot');
  await expect(bar).toContainText('for 2 turns');
  await page.screenshot({ path: `${OUT}/red-hot.png` });
  await clickSquare(page, board, 'e5');
  await clickSquare(page, board, 'e5');
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${OUT}/burnout.png` });
  await idle(page);
  await expect(cell(page, /^e5, white No Limits \(controlled\)/)).toBeVisible();
  // once the banner and the smoke are gone: the glitching piece, now Black's for 2 turns
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${OUT}/haywire.png` });
  // Black runs it now: its dash steps light up for Black.
  await clickSquare(page, board, 'e5');
  await expect(bar).toBeVisible();
  await clickSquare(page, board, 'e6');
  await clickSquare(page, board, 'e6');
  await idle(page);
  // White's turn in between: it is still Black's to run.
  await expect(cell(page, /^e6, white No Limits \(controlled\)/)).toBeVisible();
  await move('b1', 'a1');
  await clickSquare(page, board, 'e6');
  await expect(bar).toBeVisible();
  await clickSquare(page, board, 'f6');
  await clickSquare(page, board, 'f6');
  await idle(page);
  // Its two turns of haywire are over: White has it back, cooled down.
  await expect(cell(page, /^f6, white No Limits, overdrive$/)).toBeVisible();
  await page.screenshot({ path: `${OUT}/home-again.png` });
});

test('Codex preview: No Limits arrives, then strikes twice in one dash', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await setSettings(page, { animSpeed: 'normal', sound: false, haptics: false });
  await page.goto('/codex/EFF-M03');
  const board = page.getByRole('grid');
  await expect(cell(page, /^d3, white No Limits/)).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => overdrive(board), { timeout: 15_000 }).toBe('on');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/codex-replay.png` });
  await expect(cell(page, /^f6, white No Limits/)).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: `${OUT}/codex-after.png` });
});

test('phone: the dash bar fits', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, 390, 844);
  const board = page.getByRole('grid');
  await summon(page, KNIGHTS);
  await idle(page);
  await clickSquare(page, board, 'd3');
  for (const sq of ['e4', 'f4', 'g4']) await clickSquare(page, board, sq);
  const bar = page.getByRole('group', { name: 'No Limits dash' });
  await expect(bar).toContainText('3/7');
  for (const b of await bar.getByRole('button').all()) {
    const box = (await b.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const box = (await bar.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: `${OUT}/phone-builder.png` });
});
