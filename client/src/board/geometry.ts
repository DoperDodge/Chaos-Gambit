import type { Side } from '@cg/shared';

/** Display grid position of a square for a given orientation (side at the bottom). */
export function toDisplay(sq: number, w: number, h: number, orientation: Side): { col: number; row: number } {
  const file = sq % w;
  const rank = Math.floor(sq / w);
  return orientation === 0 ? { col: file, row: h - 1 - rank } : { col: w - 1 - file, row: rank };
}

export function fromDisplay(col: number, row: number, w: number, h: number, orientation: Side): number {
  const file = orientation === 0 ? col : w - 1 - col;
  const rank = orientation === 0 ? h - 1 - row : row;
  return rank * w + file;
}

const FILES = 'abcdefghijklmnop';
export function squareName(sq: number, w: number): string {
  return `${FILES[sq % w]}${Math.floor(sq / w) + 1}`;
}
