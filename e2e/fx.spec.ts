/**
 * M6 animation checks (§11, §13 M6): showcase frames of class templates and bespoke scenes for
 * review, tap-to-skip and Fast, and the frame-rate budget in the heaviest scenes with the CPU
 * throttled (a stand-in for a mid phone; real-device numbers go in docs/PROGRESS.md).
 * Drives the sandbox through the dev-only `window.__cg` hooks (client/src/app/devtools.ts).
 */
import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { setSettings } from './helpers';

const FEN = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 1';
const OUT = 'e2e/screenshots/fx';

async function open(page: Page, width: number, height: number, animSpeed = 'normal') {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await setSettings(page, { animSpeed, sound: false, haptics: false, autoFlipLocal: false });
  await page.goto('/sandbox');
  await page.waitForFunction(() => !!window.__cg);
  // collapse the sandbox panel so the board is unobstructed
  await page.getByRole('button', { name: /Sandbox/ }).click();
}

async function play(page: Page, id: string, pick = 0) {
  expect(await page.evaluate((fen) => window.__cg!.reset({ fen }), FEN)).toBeNull();
  await page.waitForTimeout(150);
  const err = await page.evaluate(([c, p]) => window.__cg!.play(c as string, p as number), [id, pick]);
  expect(err, id).toBeNull();
}

const idle = (page: Page, timeout = 15_000) =>
  page.waitForFunction(() => !window.__cg!.busy(), null, { timeout, polling: 50 });

/** [card, ms after the play at which to capture]. */
const SHOWCASE: [string, number[]][] = [
  ['ATK-C01', [260, 650]], // Shove: common attack template
  ['EFF-R01', [420, 900]], // Bulwark: rare effect template (three targets)
  ['CHS-C01', [300]], // Coin Flip: common chaos
  ['RIT-C01', [300, 700]], // Pawn Offering: common ritual
  ['TRP-C01', [350, 800]], // Snare: face-down placement into the square
  ['ATK-E01', [700, 1500]], // Meteor Strike (signature Epic)
  ['STG-E02', [800, 1500]], // Wildfire
  ['STG-E07', [800]], // Singularity
  ['ATK-L01', [1200, 1800]], // Divine Smite
  ['ATK-L02', [1250, 1700]], // Orbital Lance
  ['STG-L03', [1300, 2200]], // Labyrinth: walls rise
  ['CHS-L01', [1150, 1600]], // Big Bang
  ['CHS-L02', [1300, 1900]], // Wheel of Gods
  ['STG-L01', [2750, 3300]], // World Spin: board turns
  ['RLM-L03', [2750, 3200]], // Dragon's Lair: realm unfolds
];

test('showcase frames for review', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 1280, 800);
  for (const [id, times] of SHOWCASE) {
    await play(page, id);
    const t0 = Date.now();
    for (const t of times) {
      const wait = t - (Date.now() - t0);
      if (wait > 0) await page.waitForTimeout(wait);
      await page.screenshot({ path: `${OUT}/${id}-${t}.png` });
    }
    await idle(page);
  }
});

test('phone frames', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 390, 844);
  for (const [id, t] of [
    ['ATK-L01', 1250],
    ['CHS-L01', 1150],
    ['ATK-C01', 300],
  ] as const) {
    await play(page, id);
    await page.waitForTimeout(t);
    await page.screenshot({ path: `${OUT}/phone-${id}-${t}.png` });
    await idle(page);
  }
});

test('tap skips, Fast halves, Off is instant', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, 1280, 800, 'normal');
  // normal: a Legendary play keeps the director busy for its full beat
  let t0 = Date.now();
  await play(page, 'CHS-L01');
  await idle(page);
  const normal = Date.now() - t0;
  // skip: tapping the board ends the queue and clears the canvas at once
  await play(page, 'CHS-L01');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__cg!.busy())).toBe(true);
  const box = (await page.locator('[role=grid]').first().boundingBox())!;
  await page.mouse.click(box.x + 4, box.y + 4);
  await idle(page, 600);
  expect((await page.evaluate(() => window.__cg!.fx())).particles).toBe(0);

  await open(page, 1280, 800, 'fast');
  t0 = Date.now();
  await play(page, 'CHS-L01');
  await idle(page);
  const fast = Date.now() - t0;
  expect(fast).toBeLessThan(normal * 0.75);

  await open(page, 1280, 800, 'off');
  t0 = Date.now();
  await play(page, 'CHS-L01');
  await idle(page, 2_000);
  const off = Date.now() - t0;
  expect(off).toBeLessThan(fast);
  test.info().annotations.push({ type: 'durations', description: JSON.stringify({ normal, fast, off }) });
});

test('frame budget in the heaviest scenes', async ({ page }) => {
  test.setTimeout(180_000);
  const results: Record<string, unknown>[] = [];
  for (const [label, w, h, rate] of [
    ['desktop', 1280, 800, 1],
    ['phone-4x-cpu', 390, 844, 4],
  ] as const) {
    await open(page, w, h);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    for (const id of ['CHS-L01', 'CHS-L02', 'RLM-L03', 'ATK-E01', 'STG-L03', 'ATK-L02']) {
      await play(page, id);
      const r = await page.evaluate(
        () =>
          new Promise<{ fps: number; worst: number; p95: number; peak: number; quality: number }>((done) => {
            const dts: number[] = [];
            let last = performance.now();
            let peak = 0;
            const start = last;
            const f = (now: number) => {
              dts.push(now - last);
              last = now;
              peak = Math.max(peak, window.__cg!.fx().particles);
              if (now - start < 2600) requestAnimationFrame(f);
              else {
                const sorted = [...dts].sort((a, b) => a - b);
                done({
                  fps: Math.round((dts.length / (now - start)) * 1000),
                  worst: Math.round(sorted[sorted.length - 1]!),
                  p95: Math.round(sorted[Math.floor(sorted.length * 0.95)]!),
                  peak,
                  quality: window.__cg!.fx().quality,
                });
              }
            };
            requestAnimationFrame(f);
          }),
      );
      await idle(page);
      results.push({ label, id, ...r, degraded: (await page.evaluate(() => window.__cg!.fx())).degraded });
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.detach();
  }
  writeFileSync(`${OUT}/perf.json`, JSON.stringify(results, null, 2));
  for (const r of results) {
    const min = r.label === 'desktop' ? 55 : 45;
    expect(r.fps as number, `${r.label} ${r.id}`).toBeGreaterThanOrEqual(min);
    // on desktop the adaptive tier must never have kicked in (frames from the whole scene)
    if (r.label === 'desktop') expect(r.degraded, `${r.id} degraded quality`).toBeNull();
  }
});
