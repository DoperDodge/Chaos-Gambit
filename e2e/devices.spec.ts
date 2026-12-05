/**
 * Emulated device pass (§12, M8). Chromium with phone/tablet viewports, touch and mobile
 * emulation: the M8 screens on the §10.1 matrix, a phone backgrounded mid-game and coming back
 * (iOS leaves a dead socket that still looks open; a sleeping laptop closes it), rotation
 * mid-game, long-press and double-tap. Real iPad/iPhone Safari stays a manual checklist in
 * docs/PROGRESS.md. Screenshots: e2e/screenshots/m8/.
 */
import { expect, test, type Browser, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import { VIEWPORTS } from './viewports';
import { move, setSettings, squarePoint } from './helpers';

const SHOTS = 'e2e/screenshots/m8';
const QUIET = { animSpeed: 'off', sound: false, haptics: false, autoFlipLocal: false };

/** Pixels the page scrolls sideways (0 when it fits). */
const sideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function fits(board: Locator, w: number, h: number) {
  const b = (await board.boundingBox())!;
  expect(b.x).toBeGreaterThanOrEqual(-1);
  expect(b.y).toBeGreaterThanOrEqual(-1);
  expect(b.x + b.width).toBeLessThanOrEqual(w + 1);
  expect(b.y + b.height).toBeLessThanOrEqual(h + 1);
}

/** Keep (or decline) a card the wheel offers when the hand is full. */
async function decide(page: Page) {
  const keep = page.getByRole('button', { name: /^(Keep|Decline)$/ });
  if (await keep.count()) await keep.first().click();
}

async function startLocal(page: Page) {
  await page.goto('/');
  await setSettings(page, QUIET);
  await page.reload();
  await page
    .getByRole('radiogroup', { name: 'Mode', exact: true })
    .getByRole('radio', { name: /Normal/ })
    .click();
  await page.getByRole('button', { name: 'Start local game' }).click();
  const board = page.getByRole('grid');
  await expect(board).toBeVisible();
  return board;
}

for (const vp of VIEWPORTS) {
  test.describe(vp.name, () => {
    test.use({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      deviceScaleFactor: 1,
    });

    test('M8 screens fit: how to play, codex preview, credits, settings', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto('/');
      await setSettings(page, { ...QUIET, animSpeed: 'fast' });

      await page.goto('/how-to-play');
      const slide = page.locator('[aria-roledescription="slide"]');
      for (const n of [1, 4, 7]) {
        await page.getByRole('tab', { name: new RegExp(`^Step ${n}:`) }).click();
        await expect(slide).toHaveAttribute('aria-label', new RegExp(`^${n} of 7`));
        await page.waitForTimeout(350); // slide transition
        expect(await sideScroll(page)).toBeLessThanOrEqual(0);
        await page.screenshot({ path: `${SHOTS}/${vp.name}-howto-${n}.png`, fullPage: true });
      }
      // every control is a full-size touch target
      const controls = page.locator('[role="tab"], button.btn');
      for (const c of await controls.all()) {
        const box = (await c.boundingBox())!;
        expect(box.height, await c.innerText()).toBeGreaterThanOrEqual(44);
        expect(box.width, await c.innerText()).toBeGreaterThanOrEqual(44);
      }

      // the Codex: filters, the grid, and a card sheet with its preview button
      await page.goto('/codex');
      const snare = page.getByRole('button', { name: /^Snare,/ });
      await expect(snare).toBeVisible();
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-codex.png` });
      await snare.click();
      const previewBtn = page.getByRole('button', { name: 'Preview animation' });
      await expect(previewBtn).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: `${SHOTS}/${vp.name}-codex-sheet.png` });
      await previewBtn.click();
      await expect(page).toHaveURL(/\/codex\/TRP-C01$/);

      await expect(page.getByRole('button', { name: 'Play again' })).toBeEnabled({ timeout: 20_000 });
      await page.screenshot({ path: `${SHOTS}/${vp.name}-preview.png` });
      await fits(page.getByRole('grid'), vp.width, vp.height);
      // the preview's own controls are on screen, not below the fold
      await expect(page.getByRole('button', { name: 'Play again' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Codex' })).toBeInViewport({ ratio: 1 });
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);

      await page.goto('/credits');
      await expect(page.getByText(/^v\d+\.\d+\.\d+/)).toBeVisible();
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-credits.png`, fullPage: true });

      await page.goto('/settings');
      await expect(page.getByRole('radiogroup', { name: 'Animation speed' })).toBeVisible();
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-settings.png`, fullPage: true });
      // switches look 32 px tall, but a tap anywhere in the 44 px around one still lands on it
      const switches = await page.getByRole('switch').all();
      expect(switches.length).toBeGreaterThan(0);
      for (const sw of switches) {
        const misses = await sw.evaluate((el) => {
          el.scrollIntoView({ block: 'center' });
          const r = el.getBoundingClientRect();
          const mid = r.top + r.height / 2;
          return [mid - 21, mid + 21].filter((y) => {
            const hit = document.elementFromPoint(r.left + r.width / 2, y);
            return !hit || !(hit === el || el.contains(hit));
          });
        });
        expect(misses, (await sw.getAttribute('aria-label')) ?? 'switch').toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  });
}

async function device(browser: Browser, name: string, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  return { ctx, name };
}

test('a phone backgrounded mid-game comes back to the same game', async ({ browser }) => {
  test.setTimeout(150_000);
  const ipad = await device(browser, 'Ulo', { width: 1180, height: 820 });
  const phone = await device(browser, 'Guest', { width: 390, height: 844 });

  // The phone's socket runs through here. `away('dead')` is iOS freezing a background tab: the
  // server loses the connection, but the page's socket still looks open and nothing gets through.
  // `away('closed')` is a laptop going to sleep: the socket closes and reconnects fail until it
  // wakes. Coming back makes the tab visible again.
  const links: { page: WebSocketRoute; server: WebSocketRoute; dead: boolean }[] = [];
  let refuse = false;
  await phone.ctx.routeWebSocket(/\/ws$/, (ws) => {
    if (refuse) {
      void ws.close({ code: 1001, reason: 'offline' });
      return;
    }
    const server = ws.connectToServer();
    const link = { page: ws, server, dead: false };
    ws.onMessage((m) => {
      if (!link.dead) server.send(m);
    });
    server.onMessage((m) => {
      if (!link.dead) ws.send(m);
    });
    ws.onClose(() => {
      if (!link.dead) void server.close();
    });
    server.onClose(() => {
      if (!link.dead) void ws.close();
    });
    links.push(link);
  });

  const host = await ipad.ctx.newPage();
  const guest = await phone.ctx.newPage();
  const errors: string[] = [];
  for (const [p, name] of [
    [host, ipad.name],
    [guest, phone.name],
  ] as const) {
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto('/');
    await setSettings(p, { ...QUIET, name });
    await p.reload();
  }
  const setVisible = (visible: boolean) =>
    guest.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (v ? 'visible' : 'hidden'),
      });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => !v });
      document.dispatchEvent(new Event('visibilitychange'));
    }, visible);
  const away = async (how: 'dead' | 'closed') => {
    await setVisible(false);
    if (how === 'closed') refuse = true;
    for (const l of links.filter((x) => !x.dead)) {
      l.dead = true;
      await l.server.close();
      if (how === 'closed') await l.page.close({ code: 1001, reason: 'asleep' });
    }
  };
  const comeBack = async () => {
    refuse = false;
    await setVisible(true);
  };

  await expect(host.getByRole('button', { name: 'Create lobby' })).toBeEnabled();
  await host.getByRole('button', { name: 'Create lobby' }).click();
  const code = (await host.getByLabel(/^Lobby code /).textContent())!.trim();
  await guest.goto(`/?join=${code}`);
  await expect(guest.getByLabel(/^Lobby code /)).toHaveText(code);
  await host.getByRole('radiogroup', { name: 'Host colour' }).getByRole('radio', { name: 'White' }).click();
  await host.getByRole('button', { name: "I'm ready" }).click();
  await guest.getByRole('button', { name: "I'm ready" }).click();
  await host.getByRole('button', { name: 'Start game' }).click();
  const hb = host.getByRole('grid');
  const gb = guest.getByRole('grid');
  await expect(gb).toBeVisible();

  const play = async (p: Page, board: Locator, from: string, to: string, piece: string) => {
    await decide(p);
    await move(p, board, from, to, p === guest);
    const other = p === guest ? hb : gb;
    await expect(other.getByRole('gridcell', { name: `${to}, ${piece}` })).toBeVisible();
  };
  await play(host, hb, 'e2', 'e4', 'white pawn');
  await play(guest, gb, 'e7', 'e5', 'black pawn');
  await play(host, hb, 'g1', 'f3', 'white knight');
  await play(guest, gb, 'b8', 'c6', 'black knight');
  const hand = guest.locator('section[aria-label="Your cards"] button[aria-label*=", "]');
  const cards = await hand.count();
  expect(cards).toBeGreaterThan(0); // Black's second turn dealt a card

  for (const how of ['dead', 'closed'] as const) {
    await away(how);
    // the iPad hears the phone is gone, and plays on
    await expect(host.getByText(/Opponent disconnected/)).toBeVisible();
    await decide(host);
    if (how === 'dead') {
      await move(host, hb, 'f1', 'c4');
      await expect(hb.getByRole('gridcell', { name: 'c4, white bishop' })).toBeVisible();
      await host.screenshot({ path: `${SHOTS}/background-host-ipad.png` });
    } else {
      await move(host, hb, 'd2', 'd3');
      await expect(hb.getByRole('gridcell', { name: 'd3, white pawn' })).toBeVisible();
      await expect(guest.getByText('Connection lost')).toBeVisible(); // with its Reconnect button
      await guest.screenshot({ path: `${SHOTS}/background-guest-phone-asleep.png` });
    }
    await guest.waitForTimeout(1500);

    // back: the phone catches up within a few seconds, with its hand, and can move
    const t0 = Date.now();
    await comeBack();
    const want = how === 'dead' ? 'c4, white bishop' : 'd3, white pawn';
    await expect(gb.getByRole('gridcell', { name: want })).toBeVisible({ timeout: 8_000 });
    const took = Date.now() - t0;
    console.log(`${how} socket: back in the game after ${took} ms`);
    expect(took).toBeLessThan(6_000);
    await expect(host.getByText(/Opponent disconnected/)).toHaveCount(0);
    if (how === 'dead') {
      // same turn, same hand
      await expect(hand).toHaveCount(cards);
      await play(guest, gb, 'g8', 'f6', 'black knight');
    } else {
      // Black's fourth turn dealt another card while the phone was away
      await expect(hand).toHaveCount(cards + 1);
      await guest.screenshot({ path: `${SHOTS}/background-guest-phone-back.png` });
      await play(guest, gb, 'f8', 'e7', 'black bishop');
    }
  }
  expect(errors).toEqual([]);
  await ipad.ctx.close();
  await phone.ctx.close();
});

test('an online game with cards fits a 360x640 phone, emotes included', async ({ browser }) => {
  const mk = async (name: string, viewport: { width: number; height: number }) => {
    const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto('/');
    await setSettings(page, { ...QUIET, name });
    await page.reload();
    return { ctx, page };
  };
  const host = await mk('Ulo', { width: 1180, height: 820 });
  const guest = await mk('Guest', { width: 360, height: 640 });
  await expect(host.page.getByRole('button', { name: 'Create lobby' })).toBeEnabled();
  await host.page.getByRole('button', { name: 'Create lobby' }).click();
  const code = (await host.page.getByLabel(/^Lobby code /).textContent())!.trim();
  await guest.page.goto(`/?join=${code}`);
  await expect(guest.page.getByLabel(/^Lobby code /)).toHaveText(code);
  await host.page.getByRole('button', { name: "I'm ready" }).click();
  await guest.page.getByRole('button', { name: "I'm ready" }).click();
  await host.page.getByRole('button', { name: 'Start game' }).click();
  const gb = guest.page.getByRole('grid');
  await expect(gb).toBeVisible();
  await guest.page.waitForTimeout(300);

  // board, both bars, the hand and the emote button all on screen; squares stay >= 44 px
  await fits(gb, 360, 640);
  expect((await gb.boundingBox())!.width / 8).toBeGreaterThanOrEqual(44);
  const toggle = guest.page.getByRole('button', { name: 'Emotes' });
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await expect(guest.page.locator('section[aria-label="Your cards"]')).toBeInViewport({ ratio: 1 });
  await guest.page.screenshot({ path: `${SHOTS}/online-phone-360x640.png` });

  await toggle.click();
  const send = guest.page.getByRole('button', { name: 'Send 👍' });
  await expect(send).toBeInViewport({ ratio: 1 });
  await guest.page.screenshot({ path: `${SHOTS}/online-phone-360x640-emotes.png` });
  await send.click();
  await expect(send).toHaveCount(0);
  await expect(host.page.getByText('👍')).toBeVisible();
  await host.ctx.close();
  await guest.ctx.close();
});

test('rotating mid-game keeps the game and the board fits', async ({ browser }) => {
  for (const [name, portrait] of [
    ['phone', { width: 390, height: 844 }],
    ['ipad', { width: 820, height: 1180 }],
  ] as const) {
    const ctx = await browser.newContext({
      viewport: portrait,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    const page = await ctx.newPage();
    const board = await startLocal(page);
    for (const [a, b] of [
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['g1', 'f3'],
      ['b8', 'c6'],
    ] as const) {
      await decide(page);
      await move(page, board, a, b);
    }
    await decide(page);
    const cells = () =>
      board.getByRole('gridcell').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const before = await cells();
    const landscape = { width: portrait.height, height: portrait.width };
    for (const vp of [landscape, portrait]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(400);
      await fits(board, vp.width, vp.height);
      const over = await page.evaluate(() => ({
        w: document.documentElement.scrollWidth - window.innerWidth,
        h: document.documentElement.scrollHeight - window.innerHeight,
      }));
      expect(over.w).toBeLessThanOrEqual(0);
      expect(over.h).toBeLessThanOrEqual(0);
      expect(await cells()).toEqual(before);
      await page.screenshot({ path: `${SHOTS}/rotate-${name}-${vp.width}x${vp.height}.png` });
    }
    // still playable after turning it back
    await move(page, board, 'f1', 'c4');
    await expect(board.getByRole('gridcell', { name: 'c4, white bishop' })).toBeVisible();
    await ctx.close();
  }
});

test.describe('touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

  test('long-press selects nothing and opens no menu; double-tap never zooms or double-moves', async ({
    page,
  }) => {
    const board = await startLocal(page);
    const css = await page.evaluate(() => {
      const st = (el: Element | null) => (el ? getComputedStyle(el) : null);
      const body = st(document.body)!;
      const grid = st(document.querySelector('[role="grid"]'))!;
      const root = st(document.querySelector('[role="grid"]')!.closest('[data-mode]'))!;
      return {
        bodyTouch: body.touchAction,
        gridTouch: grid.touchAction,
        gridSelect: grid.userSelect,
        screenSelect: root.userSelect,
      };
    });
    // no double-tap zoom anywhere, the board handles every gesture, nothing selects on a hold
    expect(css).toEqual({
      bodyTouch: 'manipulation',
      gridTouch: 'none',
      gridSelect: 'none',
      screenSelect: 'none',
    });

    await page.evaluate(() => {
      const w = window as unknown as { menus: number };
      w.menus = 0;
      window.addEventListener('contextmenu', (e) => {
        if (!e.defaultPrevented) w.menus++;
      });
    });
    const cdp = await page.context().newCDPSession(page);
    const hold = async (x: number, y: number) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await page.waitForTimeout(900);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(200);
    };
    const e2 = board.getByRole('gridcell', { name: 'e2, white pawn' });
    const tap = async (sq: string) => {
      const pt = await squarePoint(board, sq);
      await page.touchscreen.tap(pt.x, pt.y);
    };
    // long-press a piece: it works as a tap (selects it), with no menu and no text selection
    const e2pt = await squarePoint(board, 'e2');
    await hold(e2pt.x, e2pt.y);
    await expect(e2).toHaveAttribute('aria-selected', 'true');
    await tap('e2');
    await expect(e2).toHaveAttribute('aria-selected', 'false');
    // long-press the title and turn line
    const title = (await page.locator('header').first().boundingBox())!;
    await hold(title.x + title.width / 2, title.y + title.height / 2);
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
    expect(await page.evaluate(() => (window as unknown as { menus: number }).menus)).toBe(0);

    // double-tap: the page chrome never zooms; a piece toggles (selected, then not), nothing moves
    for (let i = 0; i < 2; i++)
      await page.touchscreen.tap(title.x + title.width / 2, title.y + title.height / 2);
    await tap('e2');
    await tap('e2');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
    await expect(e2).toHaveAttribute('aria-selected', 'false');
    // a quick tap-tap-tap: select, move, then a stray tap on the moved pawn does nothing
    await tap('e2');
    await tap('e4');
    await tap('e4');
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
    await expect(board.getByRole('gridcell', { name: 'e4, white pawn' })).toBeVisible();
    await expect(board.getByRole('gridcell', { name: 'e2, empty' })).toBeVisible();
    await expect(board.getByRole('gridcell', { name: 'e5, empty' })).toBeVisible();
    await expect(page.locator('header')).toContainText(/Black/);
  });
});

test('the OS "reduce motion" setting turns effects into fades', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/');
  await setSettings(page, { ...QUIET, animSpeed: 'normal' });
  /** Plays a particle-heavy Legendary and reports the most particles on screen at once. */
  const run = async (reduce: boolean) => {
    await page.emulateMedia({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
    await page.goto('/sandbox');
    await page.waitForFunction(() => !!window.__cg);
    expect(await page.evaluate(() => window.__cg!.reset() ?? window.__cg!.play('CHS-L01'))).toBeNull();
    const peak = await page.evaluate(
      () =>
        new Promise<number>((done) => {
          let most = 0;
          const start = performance.now();
          const f = (now: number) => {
            most = Math.max(most, window.__cg!.fx().particles);
            if (now - start < 2600) requestAnimationFrame(f);
            else done(most);
          };
          requestAnimationFrame(f);
        }),
    );
    await page.waitForFunction(() => !window.__cg!.busy(), null, { timeout: 20_000 });
    return { peak, cards: await page.evaluate(() => window.__cg!.fx().cards) };
  };
  const moving = await run(false);
  const still = await run(true);
  expect(moving.peak).toBeGreaterThan(0); // control: the full animation throws particles
  expect(still.peak).toBe(0);
  expect(still.cards).toBeGreaterThan(0); // the played card is still shown, as a fade
  expect(errors).toEqual([]);
});
