import type { CardClass, Rarity } from '@cg/shared';
import { SIZE, type Rows } from './draw';
import { PALETTE, RAMP } from './palette';
import { SPRITES } from './sprites/index';
import { FALLBACK_SPRITE } from './iconMap';

/**
 * Pure pixel renderer: sprite rows -> outlined, shaded RGBA image; card art = class backdrop
 * (seeded by card id) + sprite + drop shadow. No DOM here so a node script can render the
 * contact sheet; `art.ts` turns these into cached data URLs in the browser.
 */
export interface PixelImage {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

type RGB = readonly [number, number, number];

function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const PAL: Record<string, RGB> = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, rgb(v)]));

export function image(w: number, h: number): PixelImage {
  return { w, h, data: new Uint8ClampedArray(w * h * 4) };
}

function put(img: PixelImage, x: number, y: number, c: RGB, a = 1): void {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  const i = (y * img.w + x) * 4;
  const d = img.data;
  if (a >= 1) {
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
    d[i + 3] = 255;
    return;
  }
  const keep = 1 - a;
  d[i] = d[i]! * keep + c[0] * a;
  d[i + 1] = d[i + 1]! * keep + c[1] * a;
  d[i + 2] = d[i + 2]! * keep + c[2] * a;
  d[i + 3] = Math.max(d[i + 3]!, a * 255);
}

const filled = (rows: Rows, x: number, y: number): boolean =>
  y >= 0 && y < SIZE && x >= 0 && x < SIZE && rows[y]![x] !== '.' && rows[y]![x] !== undefined;

/** Edge shading on the char grid: lighten the top edge of masses, darken the bottom/right edges. */
function shade(rows: Rows): string[] {
  const out = rows.map((r) => [...r]);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const c = rows[y]![x]!;
      if (c === '.' || !RAMP[c]) continue;
      const [dark, light] = RAMP[c];
      const thickV = filled(rows, x, y + 1) && filled(rows, x, y + 2);
      const thickUp = filled(rows, x, y - 1) && filled(rows, x, y - 2);
      const thickL = filled(rows, x - 1, y) && filled(rows, x - 2, y);
      if (!filled(rows, x, y - 1) && thickV) out[y]![x] = light;
      else if (!filled(rows, x, y + 1) && thickUp) out[y]![x] = dark;
      else if (!filled(rows, x + 1, y) && thickL && thickV) out[y]![x] = dark;
    }
  return out.map((r) => r.join(''));
}

const spriteCache = new Map<string, PixelImage>();

/** A sprite as an 18x18 RGBA image (1 px outline all round). */
export function spriteImage(key: string): PixelImage {
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const rows = SPRITES[key] ?? SPRITES[FALLBACK_SPRITE]!;
  const shaded = shade(rows);
  const img = image(SIZE + 2, SIZE + 2);
  const outline = PAL['0']!;
  for (let y = -1; y <= SIZE; y++)
    for (let x = -1; x <= SIZE; x++) {
      if (filled(rows, x, y)) {
        put(img, x + 1, y + 1, PAL[shaded[y]![x]!] ?? outline);
      } else if (
        filled(rows, x - 1, y) ||
        filled(rows, x + 1, y) ||
        filled(rows, x, y - 1) ||
        filled(rows, x, y + 1)
      ) {
        put(img, x + 1, y + 1, outline);
      }
    }
  spriteCache.set(key, img);
  return img;
}

/** Copy `src` onto `dst` at (ox, oy); `shadow` paints its silhouette in black at alpha instead. */
export function blit(dst: PixelImage, src: PixelImage, ox: number, oy: number, shadow = 0): void {
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++) {
      const i = (y * src.w + x) * 4;
      if (src.data[i + 3]! < 128) continue;
      if (shadow > 0) put(dst, ox + x, oy + y, [0, 0, 0], shadow);
      else put(dst, ox + x, oy + y, [src.data[i]!, src.data[i + 1]!, src.data[i + 2]!]);
    }
}

/** Small seeded PRNG (client only; art must be stable per card, not random per view). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
];

export const ART_W = 40;
export const ART_H = 24;

type Backdrop = (img: PixelImage, rnd: () => number) => void;

function fillV(img: PixelImage, top: RGB, bottom: RGB, bands = 6): void {
  for (let y = 0; y < img.h; y++) {
    const t = Math.floor((y / (img.h - 1)) * bands) / bands;
    const c = mix(top, bottom, t);
    for (let x = 0; x < img.w; x++) put(img, x, y, c);
  }
}

function glow(img: PixelImage, cx: number, cy: number, r: number, c: RGB, a: number): void {
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) {
      const d = Math.hypot((x + 0.5 - cx) / 1.25, y + 0.5 - cy) / r;
      if (d < 1) put(img, x, y, c, a * (d < 0.55 ? 1 : d < 0.8 ? 0.6 : 0.3));
    }
}

function sparkle(img: PixelImage, x: number, y: number, c: RGB): void {
  put(img, x, y, [255, 255, 255]);
  put(img, x - 1, y, c);
  put(img, x + 1, y, c);
  put(img, x, y - 1, c);
  put(img, x, y + 1, c);
}

const BACKDROPS: Record<CardClass, Backdrop> = {
  stage(img, rnd) {
    fillV(img, rgb('#0d2a26'), rgb('#1a4a3a'), 5);
    const hill = 10 + Math.floor(rnd() * 3);
    const ph = rnd() * 6;
    for (let x = 0; x < img.w; x++) {
      const top = hill + Math.round(Math.sin(x / 5 + ph) * 1.5);
      for (let y = top; y < 15; y++) put(img, x, y, rgb('#1d5a3c'));
    }
    for (let y = 15; y < img.h; y++) {
      const size = 2 + Math.floor((y - 15) / 3);
      for (let x = 0; x < img.w; x++) {
        const cx = Math.floor((x - 20) / (size + 1) + 100);
        const cy = Math.floor((y - 15) / 3);
        put(img, x, y, (cx + cy) % 2 === 0 ? rgb('#2e8a55') : rgb('#236b43'));
      }
    }
    put(img, 4 + Math.floor(rnd() * 30), 2 + Math.floor(rnd() * 4), rgb('#fff2a8'));
  },
  trap(img, rnd) {
    fillV(img, rgb('#24090f'), rgb('#3a1018'), 4);
    const off = Math.floor(rnd() * 6);
    for (let y = 0; y < 19; y++)
      for (let x = 0; x < img.w; x++) {
        const row = Math.floor(y / 4);
        const shiftX = row % 2 ? 3 : 0;
        if (y % 4 === 3 || (x + shiftX + off) % 7 === 0) put(img, x, y, rgb('#170509'));
        else if (rnd() < 0.04) put(img, x, y, rgb('#4a1520'));
      }
    for (let y = 19; y < img.h; y++)
      for (let x = 0; x < img.w; x++)
        put(img, x, y, Math.floor((x + y) / 3) % 2 === 0 ? rgb('#f2c230') : rgb('#1a1408'));
    for (let x = 0; x < img.w; x++) put(img, x, 18, rgb('#0c0306'));
  },
  attack(img, rnd) {
    fillV(img, rgb('#3a1408'), rgb('#200a05'), 4);
    const rays = 14;
    const ph = rnd();
    for (let y = 0; y < img.h; y++)
      for (let x = 0; x < img.w; x++) {
        const a = Math.atan2(y + 0.5 - 12, (x + 0.5 - 20) / 1.4) / (Math.PI * 2) + 0.5;
        if (Math.floor((a + ph) * rays) % 2 === 0) put(img, x, y, rgb('#5a200c'));
      }
    for (let i = 0; i < 6; i++) {
      const y = Math.floor(rnd() * img.h);
      const x0 = Math.floor(rnd() * 8);
      for (let x = x0; x < x0 + 5; x++) put(img, x, y, rgb('#ff9330'), 0.5);
      for (let x = img.w - x0 - 5; x < img.w - x0; x++) put(img, x, y, rgb('#ff9330'), 0.5);
    }
  },
  effect(img, rnd) {
    fillV(img, rgb('#0b1d3a'), rgb('#123a66'), 6);
    glow(img, 20, 12, 13, rgb('#2d6fe0'), 0.35);
    for (let i = 0; i < 10; i++) {
      const x = Math.floor(rnd() * img.w);
      const y = Math.floor(rnd() * img.h);
      put(img, x, y, rnd() < 0.5 ? rgb('#8cc9ff') : rgb('#63e3ea'), 0.8);
    }
  },
  counter(img, rnd) {
    fillV(img, rgb('#1c2230'), rgb('#2a3345'), 4);
    const off = Math.floor(rnd() * 4);
    for (let y = 0; y < img.h; y++)
      for (let x = 0; x < img.w; x++)
        if ((x + y + off) % 6 === 0 || (x - y + 60 + off) % 6 === 0) put(img, x, y, rgb('#36425a'));
    glow(img, 20, 12, 11, rgb('#94a3b8'), 0.18);
  },
  ritual(img, rnd) {
    fillV(img, rgb('#1d0510'), rgb('#2c0817'), 4);
    for (let y = 0; y < img.h; y++)
      for (let x = 0; x < img.w; x++) {
        const d = Math.hypot((x + 0.5 - 20) / 1.6, y + 0.5 - 12.5);
        if (Math.abs(d - 10.5) < 0.6) put(img, x, y, rgb('#8c1a3a'));
        else if (Math.abs(d - 8.6) < 0.45 && Math.floor(Math.atan2(y - 12.5, x - 20) * 4) % 2 === 0)
          put(img, x, y, rgb('#5a0f24'));
      }
    const candles = [3 + Math.floor(rnd() * 3), 34 - Math.floor(rnd() * 3)];
    for (const cx of candles) {
      for (let y = 17; y < 22; y++) put(img, cx, y, rgb('#e8dcc0'));
      put(img, cx, 16, rgb('#ffd84a'));
      put(img, cx, 15, rgb('#ff9330'));
    }
  },
  realm(img, rnd) {
    fillV(img, rgb('#120a2a'), rgb('#26124f'), 6);
    for (let i = 0; i < 16; i++) {
      const x = Math.floor(rnd() * img.w);
      const y = Math.floor(rnd() * 18);
      put(img, x, y, rgb('#c3b2ff'), 0.4 + rnd() * 0.6);
    }
    const px = 6 + Math.floor(rnd() * 28);
    for (let y = 0; y < img.h; y++)
      for (let x = 0; x < img.w; x++) {
        const d = Math.hypot(x + 0.5 - px, (y + 0.5 - 44) * 1.1);
        if (d < 24) put(img, x, y, d > 23 ? rgb('#8f78d6') : rgb('#3b2a7a'));
      }
  },
  chaos(img, rnd) {
    const ph = Math.floor(rnd() * 8);
    for (let y = 0; y < img.h; y++)
      for (let x = 0; x < img.w; x++) {
        const u = Math.floor((x + ph + y) / 8);
        const v = Math.floor((x + ph - y + 40) / 8);
        put(img, x, y, (u + v) % 2 === 0 ? rgb('#2a1e05') : rgb('#3d2a07'));
      }
    const conf = ['#ffd84a', '#ff5a5f', '#63e3ea', '#8ee07a', '#ff8ccf', '#b05cff'];
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(rnd() * img.w);
      const y = Math.floor(rnd() * img.h);
      const c = rgb(conf[Math.floor(rnd() * conf.length)]!);
      put(img, x, y, c);
      if (rnd() < 0.5) put(img, x + 1, y, c);
    }
  },
};

const RARITY_SPARKS: Record<Rarity, number> = { common: 0, rare: 2, epic: 3, legendary: 5, mythic: 8 };
const RARITY_COLOR: Record<Rarity, string> = {
  common: '#9aa3af',
  rare: '#3b82f6',
  epic: '#a855f7',
  legendary: '#f59e0b',
  mythic: '#ff4fd8',
};
/** Mythic sparkles cycle through the prism. */
const PRISM = ['#ff4fd8', '#ffd84a', '#63e3ea', '#8ee07a', '#b05cff'].map(rgb);

/** Mythic backdrop (any class): deep space, an aurora ribbon in prism colours and stars. */
function mythicBackdrop(img: PixelImage, rnd: () => number): void {
  fillV(img, rgb('#1d0b33'), rgb('#06050f'), 6);
  const ph = rnd() * 6;
  for (let x = 0; x < img.w; x++) {
    const yc = img.h * 0.42 + Math.sin((x / img.w) * Math.PI * 2 + ph) * img.h * 0.2;
    const c = PRISM[Math.floor((x / img.w) * PRISM.length) % PRISM.length]!;
    for (let y = 0; y < img.h; y++) {
      const d = Math.abs(y - yc);
      if (d < 4) put(img, x, y, c, d < 1 ? 0.55 : d < 2.5 ? 0.32 : 0.14);
    }
  }
  for (let i = 0; i < 22; i++) {
    const x = Math.floor(rnd() * img.w);
    const y = Math.floor(rnd() * img.h);
    put(img, x, y, rnd() < 0.3 ? rgb('#fff2a8') : rgb('#f7f3ff'), rnd() < 0.5 ? 1 : 0.6);
  }
}

/** Full card art: backdrop + sprite. Stable for a given card id. */
export function artImage(id: string, sprite: string, cls: CardClass, rarity: Rarity): PixelImage {
  const img = image(ART_W, ART_H);
  const rnd = prng(hashId(id));
  if (rarity === 'mythic') {
    mythicBackdrop(img, rnd);
    glow(img, 20, 12, 13, rgb('#ff4fd8'), 0.2);
  } else BACKDROPS[cls](img, rnd);
  if (rarity === 'legendary') glow(img, 20, 12, 12, rgb('#f59e0b'), 0.22);
  if (rarity === 'epic') glow(img, 20, 12, 12, rgb('#a855f7'), 0.2);
  const sp = spriteImage(sprite);
  const ox = Math.floor((ART_W - sp.w) / 2);
  const oy = Math.floor((ART_H - sp.h) / 2);
  blit(img, sp, ox + 1, oy + 1, 0.45);
  blit(img, sp, ox, oy);
  const n = RARITY_SPARKS[rarity];
  const rc = rgb(RARITY_COLOR[rarity]);
  for (let i = 0; i < n; i++) {
    const left = i % 2 === 0;
    const x = left ? 2 + Math.floor(rnd() * 7) : ART_W - 3 - Math.floor(rnd() * 7);
    const y = 2 + Math.floor(rnd() * (ART_H - 4));
    sparkle(img, x, y, rarity === 'mythic' ? PRISM[i % PRISM.length]! : rc);
  }
  return img;
}

/** Nearest-neighbour upscale (crisp pixels after the browser's own smoothing downscale). */
export function upscale(src: PixelImage, k: number): PixelImage {
  const out = image(src.w * k, src.h * k);
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      const si = (Math.floor(y / k) * src.w + Math.floor(x / k)) * 4;
      const di = (y * out.w + x) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  return out;
}
