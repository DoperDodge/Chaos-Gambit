import { useEffect, useState } from 'react';

export interface Viewport {
  w: number;
  h: number;
}

function read(): Viewport {
  const vv = window.visualViewport;
  // visualViewport tracks the iOS URL bar / keyboard; fall back to innerWidth/Height.
  const w = Math.round(vv?.width ?? window.innerWidth);
  const h = Math.round(vv?.height ?? window.innerHeight);
  return { w, h };
}

export function useViewport(): Viewport {
  const [vp, setVp] = useState(read);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setVp(read()));
    };
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    window.visualViewport?.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
      window.visualViewport?.removeEventListener('resize', on);
    };
  }, []);
  return vp;
}

export type LayoutMode = 'wide' | 'landscape' | 'tablet' | 'phone';

export interface GameLayout {
  mode: LayoutMode;
  board: number;
  railL: number;
  railR: number;
  side: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * §10.2 layouts. `cards` reserves room for the hand tray, `footer` (px) for a screen's own row
 * under it, which the phone and tablet layouts stack below the board (the wide and landscape
 * rails scroll instead). Sizes are in CSS px of the viewport.
 */
export function computeLayout(vw: number, vh: number, cards: boolean, footer = 0): GameLayout {
  const landscape = vw > vh;
  if (landscape && vh < 560) {
    // Phone landscape: board left, hand + menu right.
    const board = Math.floor(Math.min(vh - 16, vw * 0.58));
    return { mode: 'landscape', board, railL: 0, railR: 0, side: vw - board - 24 };
  }
  if (landscape && vw >= 900 && vw / vh >= 1.15) {
    const railL = Math.round(clamp(vw * 0.17, 200, 300));
    const railR = Math.round(clamp(vw * 0.22, 250, 390));
    const board = Math.floor(Math.min(vh - 52 - 32, vw - railL - railR - 64));
    return { mode: 'wide', board, railL, railR, side: 0 };
  }
  if (vw >= 600) {
    const tray = cards ? 196 : 0;
    const extra = footer > 0 ? footer + 10 : 0;
    const board = Math.floor(Math.min(vw - 32, vh - 52 - 64 - 64 - tray - 40 - extra));
    // a tall footer (the sandbox panel) scrolls rather than shrinking the board below 360 px
    return { mode: 'tablet', board: Math.max(board, Math.min(vw - 32, 360)), railL: 0, railR: 0, side: 0 };
  }
  // Phone portrait: full-width board (>= 44 px squares at 360 px): top bar 52, two 44 px
  // player bars, a 100 px card tray, small gaps.
  const tray = cards ? 104 : 0;
  const extra = footer > 0 ? footer + 4 : 0;
  const board = Math.floor(Math.min(vw, vh - 52 - 44 - 44 - tray - 16 - extra));
  return { mode: 'phone', board: Math.max(board, Math.min(vw, 300)), railL: 0, railR: 0, side: 0 };
}
