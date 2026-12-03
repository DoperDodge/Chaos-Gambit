import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CARD_CLASSES,
  EFFECT_KINDS,
  PLAYER_STATUS_KINDS,
  STATUS_KINDS,
  catalogInfo,
} from '../shared/src/index.js';
import {
  CARD_SPRITE,
  CLASS_SPRITE,
  FALLBACK_SPRITE,
  ICON_SPRITE,
  spriteForCard,
  spriteForIcon,
} from '../client/src/cards/pixel/iconMap.js';
import { PALETTE, RAMP } from '../client/src/cards/pixel/palette.js';
import { ART_H, ART_W, artImage, spriteImage } from '../client/src/cards/pixel/render.js';
import { SPRITES, SPRITE_SETS } from '../client/src/cards/pixel/sprites/index.js';

describe('pixel sprites', () => {
  it('every sprite is 16x16 and uses only palette keys', () => {
    for (const [key, rows] of Object.entries(SPRITES)) {
      expect(rows.length, key).toBe(16);
      for (const r of rows) {
        expect(r.length, `${key}: "${r}"`).toBe(16);
        for (const c of r) expect(c === '.' || c in PALETTE, `${key} uses "${c}"`).toBe(true);
      }
      expect(rows.join('').replace(/\./g, '').length, `${key} is empty`).toBeGreaterThan(12);
    }
  });

  it('every palette colour has a shading ramp', () => {
    for (const k of Object.keys(PALETTE)) expect(RAMP[k], k).toBeDefined();
  });

  it('sprite sets do not clash', () => {
    const seen = new Map<string, string>();
    for (const [set, sprites] of Object.entries(SPRITE_SETS))
      for (const key of Object.keys(sprites)) {
        expect(seen.get(key), `${key} in ${set} and ${seen.get(key)}`).toBeUndefined();
        seen.set(key, set);
      }
  });

  it('every mapped icon and override names a real sprite', () => {
    for (const [icon, key] of Object.entries(ICON_SPRITE))
      expect(SPRITES[key], `${icon} -> ${key}`).toBeDefined();
    const ids = new Set(catalogInfo().map((c) => c.id));
    for (const [id, key] of Object.entries(CARD_SPRITE)) {
      expect(ids.has(id), id).toBe(true);
      expect(SPRITES[key], key).toBeDefined();
    }
  });

  it('every card class has a pixel badge, all different', () => {
    const keys = CARD_CLASSES.map((c) => CLASS_SPRITE[c]);
    for (const k of keys) expect(SPRITES[k], k).toBeDefined();
    expect(new Set(keys).size).toBe(CARD_CLASSES.length);
  });

  it('all 252 cards have pixel art (no fallback)', () => {
    const cards = catalogInfo();
    expect(cards.length).toBe(252);
    for (const c of cards)
      expect(spriteForCard(c.id, c.icon), `${c.name} ${c.icon}`).not.toBe(FALLBACK_SPRITE);
  });

  it('status, effect and player-status icons have sprites', () => {
    const kinds: { name: string; icon: string }[] = [
      ...Object.values(STATUS_KINDS),
      ...Object.values(EFFECT_KINDS),
      ...Object.values(PLAYER_STATUS_KINDS),
    ].flatMap((k) => (k ? [k] : []));
    for (const k of kinds) expect(spriteForIcon(k.icon), `${k.name} ${k.icon}`).not.toBe(FALLBACK_SPRITE);
  });

  it('every sprite named in the VFX code exists', () => {
    for (const f of ['scenes.ts', 'templates.ts', 'cardBeats.ts']) {
      const src = readFileSync(new URL(`../client/src/fx/${f}`, import.meta.url), 'utf8');
      for (const m of src.matchAll(/glyph\([^,]+,\s*'([^']+)'/g))
        expect(SPRITES[m[1]!], `${f}: ${m[1]}`).toBeDefined();
    }
  });

  it('renders outlined sprites and stable, class-specific card art', () => {
    const s = spriteImage('skull');
    expect([s.w, s.h]).toEqual([18, 18]);
    const a1 = artImage('ATK-L01', 'starburst', 'attack', 'legendary');
    const a2 = artImage('ATK-L01', 'starburst', 'attack', 'legendary');
    expect([a1.w, a1.h]).toEqual([ART_W, ART_H]);
    expect(Buffer.from(a1.data).equals(Buffer.from(a2.data))).toBe(true);
    const a3 = artImage('ATK-L01', 'starburst', 'realm', 'legendary');
    expect(Buffer.from(a1.data).equals(Buffer.from(a3.data))).toBe(false);
  });
});
