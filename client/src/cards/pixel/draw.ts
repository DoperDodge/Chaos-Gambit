/**
 * Tiny pixel-grid toolkit for the card sprites. A sprite is 16 rows of 16 characters, one
 * palette key per pixel, `.` = transparent. Everything here is pure and runs once at load.
 */
export type Rows = readonly string[];

export const SIZE = 16;
const EMPTY = '.';

/** Build a sprite from a per-pixel function; return null/'.' for transparent. */
export function grid(fn: (x: number, y: number) => string | null | undefined): Rows {
  const rows: string[] = [];
  for (let y = 0; y < SIZE; y++) {
    let row = '';
    for (let x = 0; x < SIZE; x++) row += fn(x, y) ?? EMPTY;
    rows.push(row);
  }
  return rows;
}

/** Read a pixel ('.' outside the grid). */
export function at(rows: Rows, x: number, y: number): string {
  if (x < 0 || y < 0 || y >= rows.length) return EMPTY;
  return rows[y]![x] ?? EMPTY;
}

/** Paint `top` over `base` (transparent pixels of `top` keep `base`). */
export function over(base: Rows, ...tops: Rows[]): Rows {
  let out = base;
  for (const top of tops) {
    const prev = out;
    out = grid((x, y) => {
      const t = at(top, x, y);
      return t !== EMPTY ? t : at(prev, x, y);
    });
  }
  return out;
}

/** Swap palette keys. */
export function recolor(rows: Rows, map: Readonly<Record<string, string>>): Rows {
  return rows.map((r) => [...r].map((c) => map[c] ?? c).join(''));
}

export function flipX(rows: Rows): Rows {
  return rows.map((r) => [...r].reverse().join(''));
}

/** Rotate a square sprite 90 degrees clockwise. */
export function rot90(rows: Rows): Rows {
  return grid((x, y) => {
    const c = at(rows, y, SIZE - 1 - x);
    return c === EMPTY ? null : c;
  });
}

export function shift(rows: Rows, dx: number, dy: number): Rows {
  return grid((x, y) => {
    const c = at(rows, x - dx, y - dy);
    return c === EMPTY ? null : c;
  });
}

/** Polar coordinates around a centre (pixel centres). */
export function polar(
  x: number,
  y: number,
  cx = 8,
  cy = 8,
): { r: number; a: number; dx: number; dy: number } {
  const dx = x + 0.5 - cx;
  const dy = y + 0.5 - cy;
  const a = Math.atan2(dy, dx) / (Math.PI * 2);
  return { r: Math.hypot(dx, dy), a: a < 0 ? a + 1 : a, dx, dy };
}

/** Is the pixel centre inside the polygon? */
export function inPoly(x: number, y: number, pts: readonly (readonly [number, number])[]): boolean {
  const px = x + 0.5;
  const py = y + 0.5;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Points of an n-pointed star. */
export function starPts(
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  points = 5,
  rot = -Math.PI / 2,
): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 === 0 ? outer : inner;
    const ang = rot + (i * Math.PI) / points;
    pts.push([cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad]);
  }
  return pts;
}

/** A filled star sprite layer. */
export function star(
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  fill: string,
  core?: string,
): Rows {
  const pts = starPts(cx, cy, outer, inner);
  const corePts = core ? starPts(cx, cy, outer * 0.5, inner * 0.5) : null;
  return grid((x, y) => {
    if (corePts && inPoly(x, y, corePts)) return core;
    return inPoly(x, y, pts) ? fill : null;
  });
}

/** Distance from the pixel centre to segment (x1,y1)-(x2,y2). */
export function segDist(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const px = x + 0.5;
  const py = y + 0.5;
  const vx = x2 - x1;
  const vy = y2 - y1;
  const len2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / len2));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

/** A straight stroke layer. */
export function line(x1: number, y1: number, x2: number, y2: number, width: number, ch: string): Rows {
  return grid((x, y) => (segDist(x, y, x1, y1, x2, y2) <= width / 2 ? ch : null));
}
