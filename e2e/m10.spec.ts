import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type WebSocketRoute,
} from '@playwright/test';
import { move, setSettings } from './helpers';

/**
 * M10a/b: getting back into a game. The back arrow (browser or phone) from a match lands on the
 * lobby, which offers the way back; Home lists every game you can return to; a dropped
 * connection offers "Reconnect to match" in the game menu. Local and bot games wait for you.
 */
const SHOTS = 'e2e/screenshots';
const PHONE = { width: 390, height: 844 };

interface Device {
  ctx: BrowserContext;
  page: Page;
  /** Cut this device's connection (both ends close, new connections fail) or restore it. */
  net(on: boolean): Promise<void>;
}

async function device(browser: Browser, name: string, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  // Every socket goes through this route, so the test can drop it like a dead network would.
  let blocked = false;
  const live: { page: WebSocketRoute; server: WebSocketRoute }[] = [];
  await ctx.routeWebSocket(/\/ws$/, (ws) => {
    if (blocked) {
      void ws.close({ code: 4001, reason: 'offline' });
      return;
    }
    live.push({ page: ws, server: ws.connectToServer() });
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await setSettings(page, { name, autoFlipLocal: false, animSpeed: 'fast', sound: false, haptics: false });
  await page.reload();
  const net = async (on: boolean) => {
    blocked = !on;
    if (on) return;
    for (const c of live.splice(0)) {
      await c.server.close({ code: 4001, reason: 'offline' }).catch(() => undefined);
      await c.page.close({ code: 4001, reason: 'offline' }).catch(() => undefined);
    }
  };
  return { ctx, page, net } satisfies Device;
}

/** Host creates a Pure lobby (host White), guest joins by link, both ready, host starts. */
async function startMatch(host: Page, guest: Page): Promise<string> {
  await expect(host.getByRole('button', { name: 'Create lobby' })).toBeEnabled();
  await host.getByRole('button', { name: 'Create lobby' }).click();
  const el = host.getByLabel(/^Lobby code /);
  await expect(el).toBeVisible();
  const code = (await el.textContent())!.trim();
  await guest.goto(`/?join=${code}`);
  await expect(guest.getByLabel(/^Lobby code /)).toHaveText(code);
  await host.getByRole('radio', { name: 'Pure' }).click();
  await host.getByRole('radiogroup', { name: 'Host colour' }).getByRole('radio', { name: 'White' }).click();
  await expect(guest.getByRole('radio', { name: 'Pure' })).toHaveAttribute('aria-checked', 'true');
  await host.getByRole('button', { name: "I'm ready" }).click();
  await guest.getByRole('button', { name: "I'm ready" }).click();
  await expect(host.getByRole('button', { name: 'Start game' })).toBeEnabled();
  await host.getByRole('button', { name: 'Start game' }).click();
  await expect(host.getByRole('grid')).toBeVisible();
  await expect(guest.getByRole('grid')).toBeVisible();
  return code;
}

test('the back arrow from a match: the lobby and Home bring you back, the match keeps running', async ({
  browser,
}) => {
  const host = await device(browser, 'Ulo', { width: 820, height: 1180 });
  const guest = await device(browser, 'Guest', PHONE);
  const code = await startMatch(host.page, guest.page);
  const hb = host.page.getByRole('grid');
  await move(host.page, hb, 'e2', 'e4');
  await expect(guest.page.getByRole('grid').getByRole('gridcell', { name: 'e4, white pawn' })).toBeVisible();

  // Back arrow: the lobby, with the way back to the match on top and no lobby controls.
  await guest.page.goBack();
  await expect(guest.page).toHaveURL(new RegExp(`/lobby/${code}$`));
  const lobbyCard = guest.page.getByTestId('continue-match');
  await expect(lobbyCard).toBeVisible();
  await expect(lobbyCard.getByText('vs Ulo')).toBeVisible();
  await expect(lobbyCard.getByText('Your move')).toBeVisible();
  await expect(guest.page.getByRole('button', { name: "I'm ready" })).toHaveCount(0);
  await guest.page.screenshot({ path: `${SHOTS}/m10-lobby-back-phone.png` });

  // The lobby's own back button goes Home without resigning; Home offers the match too.
  await guest.page.getByRole('button', { name: 'Back' }).click();
  await expect(guest.page).toHaveURL(/\/$/);
  const homeCard = guest.page.getByTestId('continue-match');
  await expect(homeCard).toBeVisible();
  await expect(homeCard.getByText('Match in progress')).toBeVisible();
  await guest.page.screenshot({ path: `${SHOTS}/m10-home-continue-phone.png` });
  await expect(host.page.getByText(/resigned/)).toHaveCount(0);

  await homeCard.getByRole('button', { name: 'Return to match' }).click();
  const gb = guest.page.getByRole('grid');
  await expect(gb.getByRole('gridcell', { name: 'e4, white pawn' })).toBeVisible();
  await move(guest.page, gb, 'e7', 'e5', true);
  await expect(hb.getByRole('gridcell', { name: 'e5, black pawn' })).toBeVisible();

  // The opponent moves while we look at Home: the card says it is our move again.
  // (history: Home, lobby, Home, game — one step back is Home)
  await guest.page.goBack();
  await expect(guest.page).toHaveURL(/\/$/);
  await expect(guest.page.getByTestId('continue-match').getByText('Their move')).toBeVisible();
  await move(host.page, hb, 'g1', 'f3');
  await expect(guest.page.getByTestId('continue-match').getByText('Your move')).toBeVisible();

  // Leave game (menu) keeps a running match too, and says so.
  await guest.page.getByRole('button', { name: 'Return to match' }).click();
  await expect(gb.getByRole('gridcell', { name: 'f3, white knight' })).toBeVisible();
  await guest.page.getByRole('button', { name: 'Game menu' }).click();
  await guest.page.getByRole('button', { name: 'Leave game' }).click();
  const leave = guest.page.getByRole('dialog', { name: 'Leave the game?' });
  await expect(leave.getByText(/The match keeps running/)).toBeVisible();
  await leave.getByRole('button', { name: 'Leave' }).click();
  await expect(guest.page.getByTestId('continue-match')).toBeVisible();
  await expect(host.page.getByText(/resigned/)).toHaveCount(0);

  // Starting another game asks first: the match would be resigned.
  await guest.page.getByRole('button', { name: 'Start local game' }).click();
  const ask = guest.page.getByRole('dialog', { name: 'Resign your online match?' });
  await expect(ask).toBeVisible();
  await guest.page.waitForTimeout(500); // the dialog has faded in
  await guest.page.screenshot({ path: `${SHOTS}/m10-one-game-phone.png` });
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(guest.page.getByTestId('continue-match')).toBeVisible();

  await host.ctx.close();
  await guest.ctx.close();
});

test('a dropped connection: the game menu reconnects to the match', async ({ browser }) => {
  const host = await device(browser, 'Ulo', { width: 1280, height: 720 });
  const guest = await device(browser, 'Guest', PHONE);
  await startMatch(host.page, guest.page);
  const hb = host.page.getByRole('grid');
  const gb = guest.page.getByRole('grid');
  await move(host.page, hb, 'd2', 'd4');
  await expect(gb.getByRole('gridcell', { name: 'd4, white pawn' })).toBeVisible();

  await guest.net(false);
  await expect(guest.page.getByText('Connection lost')).toBeVisible();
  await expect(host.page.getByText(/Opponent disconnected/)).toBeVisible();
  // while the network is gone the automatic retries fail; give them a few rounds
  await guest.page.waitForTimeout(3_000);

  await guest.page.getByRole('button', { name: 'Game menu' }).click();
  const menu = guest.page.getByRole('dialog', { name: 'Game menu' });
  await expect(menu.getByText(/Your seat is held for 2 minutes/)).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Reconnect to match' })).toBeInViewport();
  await guest.page.waitForTimeout(500); // the sheet has finished sliding up
  await guest.page.screenshot({ path: `${SHOTS}/m10-reconnect-menu-phone.png` });

  await guest.net(true);
  await menu.getByRole('button', { name: 'Reconnect to match' }).click();
  await expect(guest.page.getByText('Connection lost')).toHaveCount(0, { timeout: 4_000 });
  await expect(host.page.getByText(/Opponent disconnected/)).toHaveCount(0);
  await move(guest.page, gb, 'd7', 'd5', true);
  await expect(hb.getByRole('gridcell', { name: 'd5, black pawn' })).toBeVisible();

  // Offline again, this time back to Home: its card reconnects and returns to the board.
  await guest.page.goBack();
  await guest.page.goBack();
  await expect(guest.page).toHaveURL(/\/$/);
  await guest.net(false);
  const card = guest.page.getByTestId('continue-match');
  await expect(card.getByText(/Connection lost/)).toBeVisible();
  await guest.page.screenshot({ path: `${SHOTS}/m10-home-reconnect-phone.png` });
  await guest.net(true);
  await card.getByRole('button', { name: 'Reconnect to match' }).click();
  await expect(gb.getByRole('gridcell', { name: 'd5, black pawn' })).toBeVisible();
  await expect(guest.page.getByText('Connection lost')).toHaveCount(0, { timeout: 4_000 });
  await move(host.page, hb, 'c2', 'c4');
  await expect(gb.getByRole('gridcell', { name: 'c4, white pawn' })).toBeVisible();

  await host.ctx.close();
  await guest.ctx.close();
});

test.describe('games on this device', () => {
  test.use({ viewport: PHONE, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  test('the back arrow pauses a bot game; Home resumes it, even after a Codex preview', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('/');
    await setSettings(page, { name: 'Ulo', autoFlipLocal: false, animSpeed: 'off', sound: false });
    await page.reload();
    await page
      .getByRole('radiogroup', { name: 'Bot difficulty' })
      .getByRole('radio', { name: /Beginner/ })
      .click();
    await page.getByRole('radiogroup', { name: 'Your colour' }).getByRole('radio', { name: 'White' }).click();
    await page
      .getByRole('radiogroup', { name: 'Bot game mode' })
      .getByRole('radio', { name: 'Pure' })
      .click();
    await page.getByRole('button', { name: 'Play vs bot' }).click();
    const board = page.getByRole('grid');
    const all = () =>
      board
        .getByRole('gridcell', { name: /, (white|black) / })
        .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).join('|'));
    const black = () =>
      board
        .getByRole('gridcell', { name: /, black / })
        .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).join('|'));
    const blackBefore = await black();
    await move(page, board, 'e2', 'e4');
    // the bot answers, then it is our move
    await expect.poll(black, { timeout: 20_000 }).not.toBe(blackBefore);
    const position = await all();

    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    const card = page.getByTestId('continue-local');
    await expect(card).toBeInViewport(); // Home comes back at the top, where the card is
    await expect(card.getByText('vs Beginner bot')).toBeVisible();
    await expect(card.getByText('Your move')).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/m10-home-paused-bot-phone.png` });

    // A Codex preview borrows the board and gives the game back.
    await page.getByRole('button', { name: 'Codex' }).click();
    await page.getByRole('button', { name: /^Snare,/ }).click();
    await page.getByRole('button', { name: 'Preview animation' }).click();
    await expect(page).toHaveURL(/\/codex\/TRP-C01$/);
    await expect(page.getByRole('button', { name: 'Play again' })).toBeEnabled({ timeout: 20_000 });
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await page.getByTestId('continue-local').getByRole('button', { name: 'Resume' }).click();
    await expect(page).toHaveURL(/\/bot$/);
    expect(await all()).toBe(position);
    await move(page, board, 'd2', 'd4');
    await expect(board.getByRole('gridcell', { name: 'd4, white pawn' })).toBeVisible();

    // Ending it from Home removes it for good.
    await page.goBack();
    await page.getByTestId('continue-local').getByRole('button', { name: 'End game' }).click();
    await page
      .getByRole('dialog', { name: 'End this game?' })
      .getByRole('button', { name: 'End game' })
      .click();
    await expect(page.getByTestId('continue-local')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
