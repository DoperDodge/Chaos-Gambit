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

/** Dev-only sandbox hooks installed by client/src/app/devtools.ts under `vite dev`. */
export interface DevHooks {
  reset(o?: { fen?: string; seed?: number; rich?: boolean; moves?: string[] }): string | null;
  /** With `as`, the play is shown to that side (the other side sees the opponent's reveal). */
  play(id: string, pick?: number, as?: 0 | 1): string | null;
  /** Spin a wheel for `side` (default: the side to move), seen by the side to move. */
  spin(side?: 0 | 1, kind?: string): string | null;
  busy(): boolean;
  skip(): void;
  cards(): string[];
  positions(): { fen?: string; rich?: boolean; moves?: string[] }[];
  fx(): { quality: number; particles: number; degraded: number[] | null; drawn: number; cards: number };
}
declare global {
  interface Window {
    __cg?: DevHooks;
  }
}
