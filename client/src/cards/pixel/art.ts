import type { CardClass, Rarity } from '@cg/shared';
import { spriteForCard, spriteForIcon } from './iconMap';
import { artImage, spriteImage, upscale, type PixelImage } from './render';
import { SPRITES } from './sprites/index';

/**
 * Browser side of the pixel art: render once, cache as data URLs (card faces, icons) or small
 * canvases (VFX). Pixels are upscaled with nearest-neighbour before the browser's own smoothing
 * downscale, so small cards stay crisp and large ones stay blocky.
 */
const ART_SCALE = 8;
const ICON_SCALE = 6;

const urls = new Map<string, string>();
const canvases = new Map<string, HTMLCanvasElement>();

function toCanvas(img: PixelImage): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.w;
  c.height = img.h;
  try {
    const g = c.getContext('2d');
    if (g) g.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
  } catch {
    /* no canvas: the sprite stays blank rather than breaking the screen */
  }
  return c;
}

function toUrl(img: PixelImage): string {
  try {
    return toCanvas(img).toDataURL('image/png');
  } catch {
    return '';
  }
}

/** Sprite key for an emoji icon or a key that is already a sprite name. */
export function spriteKey(iconOrKey: string): string {
  return SPRITES[iconOrKey] ? iconOrKey : spriteForIcon(iconOrKey);
}

export function cardArtUrl(card: { id: string; icon: string; cls: CardClass; rarity: Rarity }): string {
  const key = `card:${card.id}`;
  let url = urls.get(key);
  if (url === undefined) {
    url = toUrl(
      upscale(artImage(card.id, spriteForCard(card.id, card.icon), card.cls, card.rarity), ART_SCALE),
    );
    urls.set(key, url);
  }
  return url;
}

export function spriteUrl(iconOrKey: string): string {
  const sprite = spriteKey(iconOrKey);
  const key = `sprite:${sprite}`;
  let url = urls.get(key);
  if (url === undefined) {
    url = toUrl(upscale(spriteImage(sprite), ICON_SCALE));
    urls.set(key, url);
  }
  return url;
}

/** 18x18 canvas for drawing a sprite on the VFX layer (scale with smoothing off). */
export function spriteCanvas(iconOrKey: string): HTMLCanvasElement {
  const sprite = spriteKey(iconOrKey);
  let c = canvases.get(sprite);
  if (!c) {
    c = toCanvas(spriteImage(sprite));
    canvases.set(sprite, c);
  }
  return c;
}

export function cardSprite(id: string, icon: string): string {
  return spriteForCard(id, icon);
}
