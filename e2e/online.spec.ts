import { expect, test, type Browser, type Page } from '@playwright/test';
import { move, setSettings } from './helpers';

const SHOTS = 'e2e/screenshots';

async function device(browser: Browser, name: string, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto('/');
  await setSettings(page, { name, autoFlipLocal: false });
  await page.reload();
  return { ctx, page };
}

async function lobbyCode(page: Page): Promise<string> {
  const el = page.getByLabel(/^Lobby code /);
  await expect(el).toBeVisible();
  return (await el.textContent())!.trim();
}

test('two devices create, join and play online; reload resumes the seat', async ({ browser }) => {
  const host = await device(browser, 'Ulo', { width: 820, height: 1180 });
  const guest = await device(browser, 'Guest', { width: 390, height: 844 });

  await expect(host.page.getByRole('button', { name: 'Create lobby' })).toBeEnabled();
  await host.page.getByRole('button', { name: 'Create lobby' }).click();
  const code = await lobbyCode(host.page);
  expect(code).toMatch(/^[A-Z2-9]{5}$/);

  // Share link
  await guest.page.goto(`/?join=${code}`);
  await expect(guest.page.getByLabel(/^Lobby code /)).toHaveText(code);
  await expect(host.page.getByText('Guest')).toBeVisible();

  // Host settings: pure chess, host plays white.
  await host.page.getByRole('radio', { name: 'Pure' }).click();
  await host.page
    .getByRole('radiogroup', { name: 'Host colour' })
    .getByRole('radio', { name: 'White' })
    .click();
  await expect(guest.page.getByRole('radio', { name: 'Pure' })).toHaveAttribute('aria-checked', 'true');
  await host.page.screenshot({ path: `${SHOTS}/online-lobby-host-ipad.png` });

  await host.page.getByRole('button', { name: "I'm ready" }).click();
  await guest.page.getByRole('button', { name: "I'm ready" }).click();
  await expect(host.page.getByRole('button', { name: 'Start game' })).toBeEnabled();
  await host.page.getByRole('button', { name: 'Start game' }).click();

  const hb = host.page.getByRole('grid');
  const gb = guest.page.getByRole('grid');
  await expect(hb).toBeVisible();
  await expect(gb).toBeVisible();

  await move(host.page, hb, 'e2', 'e4');
  await expect(gb.getByRole('gridcell', { name: 'e4, white pawn' })).toBeVisible();
  await move(guest.page, gb, 'e7', 'e5', true);
  await expect(hb.getByRole('gridcell', { name: 'e5, black pawn' })).toBeVisible();
  await move(host.page, hb, 'g1', 'f3');
  await expect(gb.getByRole('gridcell', { name: 'f3, white knight' })).toBeVisible();

  // Guest's phone goes away (reload = backgrounded socket dropped) and comes back.
  await guest.page.reload();
  const gb2 = guest.page.getByRole('grid');
  await expect(gb2.getByRole('gridcell', { name: 'f3, white knight' })).toBeVisible();
  await move(guest.page, gb2, 'b8', 'c6', true);
  await expect(hb.getByRole('gridcell', { name: 'c6, black knight' })).toBeVisible();

  await host.page.screenshot({ path: `${SHOTS}/online-game-host-ipad.png` });
  await guest.page.screenshot({ path: `${SHOTS}/online-game-guest-phone.png` });

  // Resign from the guest's menu -> both see the result.
  await guest.page.getByRole('button', { name: 'Game menu' }).click();
  await guest.page.getByRole('button', { name: 'Resign' }).click();
  await guest.page
    .getByRole('dialog', { name: 'Resign this game?' })
    .getByRole('button', { name: 'Resign' })
    .click();
  await expect(host.page.getByText(/Guest resigned/)).toBeVisible();
  await expect(guest.page.getByText(/Guest resigned/)).toBeVisible();
  await host.page.screenshot({ path: `${SHOTS}/online-over-host-ipad.png` });

  await host.ctx.close();
  await guest.ctx.close();
});
