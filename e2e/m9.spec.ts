import { expect, test, type Page } from '@playwright/test';
import { move, setSettings } from './helpers';

/**
 * M9 part 1: Chaos holds four cards, Blitz two with a 30 s clock, a set card can be discarded
 * after five of your turns, your own last played card shows on your bar, the Mythics look like
 * nothing else. Card-specific setups go through the dev-only sandbox hooks (`window.__cg`).
 */
const SHOTS = 'e2e/screenshots';

const VIEWS = [
  { name: 'phone-390x844', width: 390, height: 844, mobile: true },
  { name: 'desktop-1280x720', width: 1280, height: 720, mobile: false },
] as const;

/** Empty slots plus cards in the hand row = the hand's capacity. */
async function handSlots(page: Page): Promise<number> {
  const row = page.getByRole('region', { name: 'Your cards' }).first().locator(':scope > div').first();
  return row.locator(':scope > span[aria-hidden="true"], :scope > button, :scope > div').count();
}

async function startLocal(page: Page, mode: 'Normal' | 'Chaos' | 'Blitz') {
  await page
    .getByRole('radiogroup', { name: 'Mode', exact: true })
    .getByRole('radio', { name: new RegExp(mode) })
    .click();
  await page.getByRole('button', { name: 'Start local game' }).click();
  await expect(page.getByRole('grid')).toBeVisible();
}

async function sandbox(page: Page) {
  await page.goto('/');
  await setSettings(page, { animSpeed: 'off', sound: false, haptics: false, autoFlipLocal: false });
  await page.goto('/sandbox');
  await page.waitForFunction(() => !!window.__cg);
  await page.getByRole('button', { name: /Sandbox/ }).click();
  expect(await page.evaluate(() => window.__cg!.reset({}))).toBeNull();
}

const idle = (page: Page) => page.waitForFunction(() => !window.__cg!.busy(), null, { polling: 50 });

for (const vp of VIEWS) {
  test.describe(vp.name, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      deviceScaleFactor: 1,
    });

    test('Chaos holds four cards; Blitz two, with a 30-second move clock', async ({ page }) => {
      await page.goto('/');
      await setSettings(page, { autoFlipLocal: false, animSpeed: 'off' });
      await page.reload();
      await startLocal(page, 'Chaos');
      await expect.poll(() => handSlots(page)).toBe(4);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-chaos-slots.png` });

      await page.goto('/');
      await startLocal(page, 'Blitz');
      await expect.poll(() => handSlots(page)).toBe(2);
      const timer = page.getByRole('timer').first();
      await expect(timer).toHaveAttribute('aria-label', /Move timer \d+ seconds/);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-blitz.png` });
    });

    test('your own last played card sits on your bar', async ({ page }) => {
      await sandbox(page);
      expect(await page.evaluate(() => window.__cg!.play('ATK-C01'))).toBeNull();
      await idle(page);
      await expect(page.getByRole('button', { name: /Last card you played: Shove/ })).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/${vp.name}-last-card.png` });
    });
  });
}

test.describe('M9 (desktop)', () => {
  test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

  test('a set card can be discarded after five of your turns', async ({ page }) => {
    await sandbox(page);
    expect(await page.evaluate(() => window.__cg!.play('TRP-C01'))).toBeNull();
    await idle(page);
    const board = page.getByRole('grid');
    const discard = page.getByRole('button', { name: /^Discard .* from the table$/ });
    // pawn moves (no repetition) until White's sixth turn since the Trap was set
    const moves: [string, string][] = [
      ['h2', 'h3'],
      ['h7', 'h6'],
      ['h3', 'h4'],
      ['h6', 'h5'],
      ['g2', 'g3'],
      ['g7', 'g6'],
      ['g3', 'g4'],
      ['e7', 'e6'],
      ['f2', 'f3'],
      ['f7', 'f6'],
      ['e2', 'e3'],
      ['d7', 'd6'],
    ];
    let whiteTurns = 0;
    for (const [i, [a, b]] of moves.entries()) {
      if (await discard.count()) break;
      await move(page, board, a, b);
      if (i % 2 === 1) whiteTurns++;
    }
    await expect(discard).toBeVisible();
    expect(whiteTurns).toBe(5);
    await page.screenshot({ path: `${SHOTS}/m9-discard-button.png` });
    await discard.click();
    await page.getByRole('button', { name: /^Tap again to discard/ }).click();
    await expect(discard).toHaveCount(0);
  });

  test('the Mythics: Parry Terry and Bounce Back arrive with their own look', async ({ page }) => {
    await sandbox(page);
    expect(await page.evaluate(() => window.__cg!.play('EFF-M01'))).toBeNull();
    await idle(page);
    await expect(page.getByRole('gridcell', { name: /^d3, white Parry Terry/i })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/m9-parry-terry.png` });
    expect(await page.evaluate(() => window.__cg!.reset({}))).toBeNull();
    expect(await page.evaluate(() => window.__cg!.play('EFF-M02'))).toBeNull();
    await idle(page);
    await expect(page.getByRole('gridcell', { name: /^d3, white Bounce Back/i })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/m9-bounce-back.png` });
    await page.goto('/codex/EFF-M01');
    await expect(page.getByText('Parry Terry').first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/m9-mythic-codex.png` });
  });
});
