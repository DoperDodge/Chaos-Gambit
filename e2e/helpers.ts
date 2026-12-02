import type { Locator, Page } from '@playwright/test';

/** Centre of a square on the main board (orientation: white at the bottom unless flipped). */
export async function squarePoint(board: Locator, sq: string, flipped = false) {
  const box = (await board.boundingBox())!;
  const f = 'abcdefgh'.indexOf(sq[0]!);
  const r = Number(sq[1]) - 1;
  const c = box.width / 8;
  const col = flipped ? 7 - f : f;
  const row = flipped ? r : 7 - r;
  return { x: box.x + c * (col + 0.5), y: box.y + c * (row + 0.5) };
}

export async function clickSquare(page: Page, board: Locator, sq: string, flipped = false) {
  const pt = await squarePoint(board, sq, flipped);
  await page.mouse.click(pt.x, pt.y);
}

export async function move(page: Page, board: Locator, from: string, to: string, flipped = false) {
  await clickSquare(page, board, from, flipped);
  await clickSquare(page, board, to, flipped);
  // let the slide animation finish
  await page.waitForTimeout(350);
}

export async function setSettings(page: Page, patch: Record<string, unknown>) {
  await page.evaluate((p) => localStorage.setItem('cg.settings.v1', JSON.stringify(p)), patch);
}
