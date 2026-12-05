/**
 * Contact sheets for reviewing the pixel art without a browser:
 *   npx tsx tools/pixel-sheet.ts [outDir]
 * writes sprites.png (every sprite, 4x) and cards.png (every card's art, 4x) and prints the
 * grid order so a cell can be matched to its key.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalogInfo } from '../shared/src/index.js';
import { spriteForCard } from '../client/src/cards/pixel/iconMap.js';
import {
  artImage,
  blit,
  image,
  spriteImage,
  upscale,
  type PixelImage,
} from '../client/src/cards/pixel/render.js';
import { SPRITES } from '../client/src/cards/pixel/sprites/index.js';
import { png } from './png.js';

function sheet(cells: PixelImage[], cols: number, gap: number, bg: [number, number, number]): PixelImage {
  const cw = Math.max(...cells.map((c) => c.w));
  const ch = Math.max(...cells.map((c) => c.h));
  const rows = Math.ceil(cells.length / cols);
  const out = image(cols * (cw + gap) + gap, rows * (ch + gap) + gap);
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i] = bg[0];
    out.data[i + 1] = bg[1];
    out.data[i + 2] = bg[2];
    out.data[i + 3] = 255;
  }
  cells.forEach((c, i) =>
    blit(out, c, gap + (i % cols) * (cw + gap), gap + Math.floor(i / cols) * (ch + gap)),
  );
  return out;
}

const outDir = process.argv[2] ?? 'reports/pixel';
mkdirSync(outDir, { recursive: true });
const keys = Object.keys(SPRITES);
const only = process.env.ONLY?.split(',');
const pick = only ? keys.filter((k) => only.includes(k)) : keys;
writeFileSync(
  join(outDir, 'sprites.png'),
  png(
    sheet(
      pick.map((k) => upscale(spriteImage(k), 4)),
      12,
      8,
      [92, 84, 120],
    ),
  ),
);
console.log('sprites (12 per row):');
for (let i = 0; i < pick.length; i += 12) console.log(`  row ${i / 12}: ${pick.slice(i, i + 12).join(' ')}`);
const cards = catalogInfo();
const arts = cards.map((c) => upscale(artImage(c.id, spriteForCard(c.id, c.icon), c.cls, c.rarity), 3));
writeFileSync(join(outDir, 'cards.png'), png(sheet(arts, 10, 6, [20, 18, 30])));
console.log(`cards: ${cards.length} (10 per row, catalog order)`);
