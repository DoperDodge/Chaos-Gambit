/**
 * Contact sheets for reviewing the pixel art without a browser:
 *   npx tsx tools/pixel-sheet.ts [outDir]
 * writes sprites.png (every sprite, 4x) and cards.png (every card's art, 4x) and prints the
 * grid order so a cell can be matched to its key.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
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

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf: Buffer): number {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function png(img: PixelImage): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0);
  ihdr.writeUInt32BE(img.h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((img.w * 4 + 1) * img.h);
  for (let y = 0; y < img.h; y++) {
    raw[y * (img.w * 4 + 1)] = 0;
    Buffer.from(img.data.buffer, y * img.w * 4, img.w * 4).copy(raw, y * (img.w * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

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
