/**
 * App icons for the PWA manifest, iOS home screen and browser tab (M8):
 *   npm run gen:icons            -> client/public/icons/*.png
 *   npm run gen:icons -- <dir>   -> somewhere else (for review)
 * The art is the game's own pixel art (the knight from the card backs in front of a fan of three
 * cards: Rare, Legendary, Epic), drawn at an integer scale so it stays crisp; the background is a
 * smooth dark-purple gradient with a soft glow. Same input, same bytes.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { blit, image, spriteImage, upscale, type PixelImage } from '../client/src/cards/pixel/render.js';
import { png } from './png.js';

type RGB = readonly [number, number, number];
const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const mix = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

const OUTLINE = hex('#120d1c');
const BG_TOP = hex('#2b2142');
const BG_BOTTOM = hex('#100d19');
const GLOW = hex('#8b5cf6');

/** Rarity frames (§10.5 palette) with a dark inner fill and a light top edge. */
interface Frame {
  frame: RGB;
  light: RGB;
  inner: RGB;
  glow: RGB;
  stripe: RGB;
}
const RARE: Frame = {
  frame: hex('#3b82f6'),
  light: hex('#8cc9ff'),
  inner: hex('#132a5c'),
  glow: hex('#24509e'),
  stripe: hex('#2d64c4'),
};
const EPIC: Frame = {
  frame: hex('#a855f7'),
  light: hex('#d9b8ff'),
  inner: hex('#26183f'),
  glow: hex('#4a2c78'),
  stripe: hex('#6a3fa8'),
};
const LEGENDARY: Frame = {
  frame: hex('#f59e0b'),
  light: hex('#fff2a8'),
  inner: hex('#181331'),
  glow: hex('#3a2c6e'),
  stripe: hex('#4b3a8a'),
};

function set(img: PixelImage, x: number, y: number, c: RGB, a = 255): void {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  const i = (y * img.w + x) * 4;
  img.data[i] = c[0];
  img.data[i + 1] = c[1];
  img.data[i + 2] = c[2];
  img.data[i + 3] = a;
}

/**
 * A card: outline with clipped corners, rarity frame (light top edge) and the card-back panel:
 * diagonal stripes over a radial glow (lighter in the middle), like the in-game card back.
 */
function card(img: PixelImage, x0: number, y0: number, w: number, h: number, k: Frame): void {
  const cx = (w - 1) / 2;
  const cy = (h - 1) * 0.42;
  const r = Math.hypot(cx, cy) || 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      const corner = (x === 0 || x === w - 1) && (y === 0 || y === h - 1);
      if (corner) continue;
      const frame = x === 1 || y === 1 || x === w - 2 || y === h - 2;
      const glow = Math.max(0, 1 - Math.hypot(x - cx, y - cy) / r);
      const base = mix(k.inner, k.glow, glow * glow);
      const inner = (x + y) % 4 < 2 ? base : mix(base, k.stripe, 0.5);
      set(img, x0 + x, y0 + y, edge ? OUTLINE : frame ? (y === 1 ? k.light : k.frame) : inner);
    }
}

/** The 32x32 emblem: a card back with the knight, two more cards fanned out behind it. */
function emblem(): PixelImage {
  const img = image(32, 32);
  card(img, 0, 0, 20, 27, RARE);
  card(img, 12, 0, 20, 27, EPIC);
  card(img, 5, 2, 22, 30, LEGENDARY);
  blit(img, spriteImage('knight'), 7, 9);
  return img;
}

/**
 * Background at full resolution: vertical gradient + glow behind the emblem. `radius` > 0 cuts
 * rounded corners (anti-aliased) for "any"-purpose icons; 0 = full bleed (maskable, iOS).
 */
function background(size: number, radius: number): PixelImage {
  const img = image(size, size);
  const cx = size / 2;
  const cy = size * 0.46;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let c = mix(BG_TOP, BG_BOTTOM, y / (size - 1));
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / (size * 0.5);
      const glow = Math.max(0, 1 - d) ** 2 * 0.55;
      c = mix(c, GLOW, glow);
      let a = 1;
      if (radius > 0) {
        // distance outside the rounded rectangle, anti-aliased over one pixel
        const qx = Math.max(radius - (x + 0.5), x + 0.5 - (size - radius), 0);
        const qy = Math.max(radius - (y + 0.5), y + 0.5 - (size - radius), 0);
        const out = Math.hypot(qx, qy) - radius;
        a = Math.min(1, Math.max(0, 0.5 - out));
      }
      set(img, x, y, c, Math.round(a * 255));
    }
  return img;
}

/** Emblem at integer scale `k`, centred (optically nudged down a touch). */
function icon(size: number, k: number, radius: number): PixelImage {
  const img = background(size, radius);
  const art = upscale(emblem(), k);
  const ox = Math.round((size - art.w) / 2);
  const oy = Math.round((size - art.h) / 2 + size * 0.01);
  blit(img, art, ox, oy);
  return img;
}

/** Every icon file: name -> image. Scales keep the art crisp; maskable art stays in the 80 % circle. */
export function appIcons(): Record<string, PixelImage> {
  return {
    'favicon-32.png': emblem(),
    'icon-192.png': icon(192, 4, 42),
    'icon-512.png': icon(512, 12, 112),
    'maskable-192.png': icon(192, 3, 0),
    'maskable-512.png': icon(512, 9, 0),
    'apple-touch-icon.png': icon(180, 4, 0),
  };
}

const isMain = process.argv[1] && /gen-icons\.ts$/.test(process.argv[1]);
if (isMain) {
  const out = process.argv[2] ?? 'client/public/icons';
  mkdirSync(out, { recursive: true });
  for (const [name, img] of Object.entries(appIcons())) {
    writeFileSync(join(out, name), png(img));
    console.log(`${join(out, name)}  ${img.w}x${img.h}`);
  }
}
