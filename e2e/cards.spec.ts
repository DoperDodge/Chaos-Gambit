import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { setSettings, squarePoint } from './helpers';

const SHOTS = 'e2e/screenshots';

async function device(
  browser: Browser,
  name: string,
  viewport: { width: number; height: number },
  mobile: boolean,
) {
  const ctx = await browser.newContext({
    viewport,
    isMobile: mobile,
    hasTouch: mobile,
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await setSettings(page, { name, autoFlipLocal: false, animSpeed: 'off' });
  await page.reload();
  return { ctx, page };
}

/** Try to play any playable card through the generic target picker. Returns its name or null. */
async function playAnyCard(page: Page, board: Locator): Promise<string | null> {
  const cards = page.locator(
    'section[aria-label="Your cards"] button[aria-label*=", "]:not([aria-label*="unplayable"])',
  );
  const n = await cards.count();
  for (let i = 0; i < n; i++) {
    // The hand can change under us (a card played, stolen, a trap sprung): re-check each time.
    if (i >= (await cards.count())) break;
    const card = cards.nth(i);
    const label = (await card.getAttribute('aria-label', { timeout: 2000 })) ?? '';
    await card.click({ timeout: 2000 });
    const action = page.getByRole('button', { name: /^(Play|Set face-down)$/ });
    if (!(await action.count()) || !(await action.isEnabled())) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      continue;
    }
    await action.click();
    // Cards without targets are played at once: no picker opens.
    const picker = page.getByRole('region', { name: 'Choose targets' });
    const opened = await picker
      .waitFor({ state: 'visible', timeout: 1500 })
      .then(() => true)
      .catch(() => false);
    if (!opened) return label.split(',')[0]!;
    for (let step = 0; step < 12; step++) {
      if (!(await picker.count())) return label.split(',')[0]!; // auto-confirmed
      const confirm = page.getByRole('button', { name: 'Confirm' });
      if ((await confirm.count()) && (await confirm.isEnabled())) {
        await confirm.click();
        await page.waitForTimeout(300);
        return label.split(',')[0]!;
      }
      const opt = page
        .locator('[aria-label="Choose targets"] button.btn:not(.btn-ghost)')
        .filter({ hasNotText: /Undo|Done|Confirm|Cancel/ });
      if (await opt.count()) {
        await opt.first().click();
        continue;
      }
      const targets = board.locator('[class*="_targetable_"]');
      const tcount = await targets.count();
      if (tcount) {
        await targets.nth(Math.floor(tcount / 2)).click();
      } else {
        const pt = await squarePoint(board, 'd5');
        await page.mouse.click(pt.x, pt.y);
      }
      await page.waitForTimeout(120);
    }
    const cancel = page.getByRole('button', { name: 'Cancel' });
    if (await cancel.count()) await cancel.click();
  }
  return null;
}

async function moveAny(page: Page, board: Locator, flipped: boolean): Promise<boolean> {
  // click own pieces until one shows legal-move dots, then click a dot square
  const files = 'abcdefgh';
  const ranks = flipped ? '87654321' : '12345678';
  for (const r of ranks)
    for (const f of files) {
      const sq = `${f}${r}`;
      const cell = board.getByRole('gridcell', {
        name: new RegExp(`^${sq}, ${flipped ? 'black' : 'white'} `),
      });
      if (!(await cell.count())) continue;
      const pt = await squarePoint(board, sq, flipped);
      await page.mouse.click(pt.x, pt.y);
      const dot = board.locator('[class*="_dot_"], [class*="_ring_"]');
      if (await dot.count()) {
        await dot.first().click({ force: true });
        await page.waitForTimeout(250);
        return true;
      }
    }
  return false;
}

test('two browsers play an online game with cards (M4 acceptance)', async ({ browser }) => {
  test.setTimeout(240_000);
  const host = await device(browser, 'Ulo', { width: 1180, height: 820 }, true);
  const guest = await device(browser, 'Guest', { width: 390, height: 844 }, true);
  await expect(host.page.getByRole('button', { name: 'Create lobby' })).toBeEnabled();
  await host.page.getByRole('button', { name: 'Create lobby' }).click();
  const code = (await host.page.getByLabel(/^Lobby code /).textContent())!.trim();
  await guest.page.goto(`/?join=${code}`);
  await expect(guest.page.getByLabel(/^Lobby code /)).toHaveText(code);
  await host.page
    .getByRole('radiogroup', { name: 'Host colour' })
    .getByRole('radio', { name: 'White' })
    .click();
  await host.page.getByRole('button', { name: "I'm ready" }).click();
  await guest.page.getByRole('button', { name: "I'm ready" }).click();
  await host.page.getByRole('button', { name: 'Start game' }).click();
  const hb = host.page.getByRole('grid');
  const gb = guest.page.getByRole('grid');
  await expect(hb).toBeVisible();
  await expect(gb).toBeVisible();

  const played: string[] = [];
  for (let ply = 0; ply < 24; ply++) {
    const white = ply % 2 === 0;
    const { page } = white ? host : guest;
    const board = white ? hb : gb;
    await page.waitForTimeout(400);
    // random games can end early (threefold repetition, mate): the Game over dialog blocks the board
    if (await page.getByRole('dialog', { name: 'Game over' }).count()) break;
    // resolve a wheel decision if one is up
    const keep = page.getByRole('button', { name: /^(Keep|Decline)$/ });
    if (await keep.count()) await keep.first().click();
    if (ply >= 2) {
      const name = await playAnyCard(page, board);
      if (name) played.push(name);
      await page.waitForTimeout(300);
    }
    if (await page.getByRole('dialog', { name: 'Game over' }).count()) break;
    const end = page.getByRole('button', { name: 'End turn' });
    const moved = await moveAny(page, board, !white);
    if (!moved && (await end.count())) await end.click();
    if (await end.count()) await end.click();
  }
  await host.page.screenshot({ path: `${SHOTS}/cards-online-host-ipad.png` });
  await guest.page.screenshot({ path: `${SHOTS}/cards-online-guest-phone.png` });
  console.log('cards played:', played.join(', '));
  expect(played.length).toBeGreaterThan(0);
  await host.ctx.close();
  await guest.ctx.close();
});
