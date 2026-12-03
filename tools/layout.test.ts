/**
 * Game layout sizes (§10.2): phones keep >= 44 px squares, and a screen's footer (Codex preview
 * controls, the sandbox panel) gets room under the board instead of being pushed off screen.
 */
import { describe, expect, it } from 'vitest';
import { computeLayout } from '../client/src/app/layout.js';

describe('computeLayout', () => {
  it('phones keep 44 px squares at 360 px wide, with the card tray', () => {
    for (const [w, h] of [
      [360, 640],
      [390, 844],
      [430, 932],
    ] as const) {
      const l = computeLayout(w, h, true);
      expect(l.mode).toBe('phone');
      expect(l.board / 8, `${w}x${h}`).toBeGreaterThanOrEqual(44);
    }
  });

  it('a footer takes its height from the board on phones and tablets', () => {
    // 640 - top bar 52 - player bars 88 - tray 104 - gaps 16 - (footer 60 + gap 4)
    expect(computeLayout(360, 640, true, 60).board).toBe(316);
    // 1180 - 52 - 128 - tray 196 - 40 = 764, minus footer 60 + gap 10
    expect(computeLayout(820, 1180, true).board).toBe(764);
    expect(computeLayout(820, 1180, true, 60).board).toBe(694);
  });

  it('a very tall footer never shrinks the board below its floor', () => {
    expect(computeLayout(360, 640, true, 500).board).toBe(300);
    expect(computeLayout(820, 1180, true, 900).board).toBe(360);
  });

  it('side-rail layouts ignore the footer (the rail scrolls)', () => {
    for (const [w, h] of [
      [1280, 720],
      [1180, 820],
      [844, 390],
    ] as const)
      expect(computeLayout(w, h, true, 200)).toEqual(computeLayout(w, h, true));
  });
});
