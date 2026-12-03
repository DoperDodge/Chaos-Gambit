/**
 * M8 polish: the 60-second How to play, Codex animation previews, the PWA manifest and icons, and
 * resilience (a broken canvas must not stop a game). Screenshots go to e2e/screenshots/m8/.
 */
import { expect, test } from '@playwright/test';
import { move, setSettings } from './helpers';

const SHOTS = 'e2e/screenshots/m8';
const PHONE = { width: 390, height: 844 };

test.describe('how to play', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test('new players are pointed at it; it steps through and starts a game', async ({ page }) => {
    await page.goto('/');
    await setSettings(page, { animSpeed: 'off', sound: false, haptics: false });
    await page.reload();
    const callout = page.getByRole('button', { name: /New here\?/ });
    await expect(callout).toBeVisible();
    await callout.click();
    await expect(page).toHaveURL(/\/how-to-play$/);

    const slide = page.locator('[aria-roledescription="slide"]');
    await expect(slide).toHaveAttribute('aria-label', /^1 of 7/);
    await page.screenshot({ path: `${SHOTS}/howto-1.png` });
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(slide).toHaveAttribute('aria-label', /^2 of 7/);
    await page.keyboard.press('ArrowRight');
    await expect(slide).toHaveAttribute('aria-label', /^3 of 7/);
    await page.keyboard.press('ArrowLeft');
    await expect(slide).toHaveAttribute('aria-label', /^2 of 7/);
    // swipe left = next
    const box = (await page.locator('[aria-roledescription="carousel"]').boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.8, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, y, { steps: 6 });
    await page.mouse.up();
    await expect(slide).toHaveAttribute('aria-label', /^3 of 7/);
    await page.getByRole('tab', { name: /Step 7/ }).click();
    await expect(slide).toHaveAttribute('aria-label', /^7 of 7/);
    await page.screenshot({ path: `${SHOTS}/howto-7.png` });

    // the last step starts a pass-and-play game
    await page.getByRole('button', { name: 'Play pass & play' }).click();
    await expect(page.getByRole('grid')).toBeVisible();

    // seen once: Home stops showing the callout
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Create lobby' })).toBeVisible();
    await expect(page.getByRole('button', { name: /New here\?/ })).toHaveCount(0);
  });
});

test.describe('codex preview', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test('a card sheet previews its animation; a trap springs, Play again replays', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/');
    await setSettings(page, { animSpeed: 'fast', sound: false, haptics: false });
    await page.goto('/codex');
    await page.getByRole('button', { name: /^Snare,/ }).click();
    await page.getByRole('button', { name: 'Preview animation' }).click();
    await expect(page).toHaveURL(/\/codex\/TRP-C01$/);
    await expect(page.getByRole('grid')).toBeVisible();
    await page.waitForFunction(() => !!window.__cg);

    // set, a quiet move, then the enemy walks in: the log says the trap sprang
    const again = page.getByRole('button', { name: 'Play again' });
    await expect(again).toBeEnabled({ timeout: 20_000 });
    await expect(page.getByText(/Snare/).first()).toBeVisible();
    const frozen = await page.locator('[role="gridcell"][aria-label*="frozen" i]').count();
    expect(frozen).toBeGreaterThan(0);
    await page.screenshot({ path: `${SHOTS}/preview-snare.png` });

    const before = await page.evaluate(() => window.__cg!.fx().cards);
    await again.click();
    await expect(again).toBeDisabled();
    await expect(again).toBeEnabled({ timeout: 20_000 });
    expect(await page.evaluate(() => window.__cg!.fx().cards)).toBeGreaterThan(before);

    // a Legendary plays its scene; an unknown id says so
    await page.goto('/codex/ATK-L01');
    await expect(page.getByRole('button', { name: 'Play again' })).toBeEnabled({ timeout: 20_000 });
    await page.goto('/codex/NOPE-1');
    await expect(page.getByText('There is no card “NOPE-1”.')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test('PWA manifest and icons are served', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  const res = await request.get(href!);
  expect(res.ok()).toBe(true);
  const manifest = (await res.json()) as { display: string; icons: { src: string; sizes: string }[] };
  expect(manifest.display).toBe('standalone');
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  const fav = await page.locator('link[rel="icon"]').getAttribute('href');
  for (const src of [...manifest.icons.map((i) => i.src), apple!, fav!]) {
    const r = await request.get(src);
    expect(r.ok(), src).toBe(true);
    expect(r.headers()['content-type'], src).toContain('image/png');
  }
  expect(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute('content')).toBe('yes');
});

test('a broken canvas never stops the game', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // every 2D canvas call blows up: VFX, card art, the wheel
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = function () {
      throw new Error('canvas unavailable (test)');
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await setSettings(page, { animSpeed: 'fast', sound: false, haptics: false, autoFlipLocal: false });
  await page.goto('/sandbox');
  await page.waitForFunction(() => !!window.__cg);
  const board = page.getByRole('grid');
  await expect(board).toBeVisible();
  // a card with heavy VFX, then ordinary moves
  expect(await page.evaluate(() => window.__cg!.reset() ?? window.__cg!.play('CHS-L01'))).toBeNull();
  await page.waitForFunction(() => !window.__cg!.busy(), null, { timeout: 15_000 });
  expect(await page.evaluate(() => window.__cg!.reset())).toBeNull();
  await move(page, board, 'e2', 'e4');
  await expect(page.getByRole('gridcell', { name: 'e4, white pawn' })).toBeVisible();
  await expect(page.getByText('Something went sideways.')).toHaveCount(0);
  expect(errors).toEqual([]);
});
