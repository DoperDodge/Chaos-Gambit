/**
 * PWA manifest and app icons (M8): the manifest points at real icons of the stated sizes, the
 * committed PNGs match `npm run gen:icons`, and index.html links everything iOS needs.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { appIcons } from './gen-icons.js';
import { pngInfo, pngPixels } from './png.js';

const PUBLIC = join(__dirname, '../client/public');
const read = (p: string) => readFileSync(join(PUBLIC, p.replace(/^\//, '')));

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

describe('PWA manifest and icons', () => {
  const manifest = JSON.parse(read('manifest.webmanifest').toString('utf8')) as {
    name: string;
    short_name: string;
    start_url: string;
    display: string;
    background_color: string;
    theme_color: string;
    icons: ManifestIcon[];
  };

  it('describes an installable standalone app', () => {
    expect(manifest.name).toBe('Chaos Gambit');
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    for (const size of ['192x192', '512x512'])
      for (const purpose of ['any', 'maskable'])
        expect(manifest.icons.some((i) => i.sizes === size && i.purpose === purpose)).toBe(true);
  });

  it('every icon exists with the size the manifest states', () => {
    for (const icon of manifest.icons) {
      expect(icon.type).toBe('image/png');
      const info = pngInfo(read(icon.src));
      expect(info, icon.src).not.toBeNull();
      expect(`${info!.w}x${info!.h}`, icon.src).toBe(icon.sizes);
    }
  });

  it('committed icons match the generator', () => {
    for (const [name, img] of Object.entries(appIcons())) {
      const file = pngPixels(read(`icons/${name}`));
      expect(file, `${name}: run npm run gen:icons`).not.toBeNull();
      expect({ w: file!.w, h: file!.h }).toEqual({ w: img.w, h: img.h });
      expect(Buffer.from(file!.data).equals(Buffer.from(img.data)), `${name}: run npm run gen:icons`).toBe(
        true,
      );
    }
  });

  it('maskable art stays inside the 80 % safe circle', () => {
    for (const name of ['maskable-192.png', 'maskable-512.png']) {
      // the emblem is drawn with the pixel-art outline colour; none of it may leave the circle
      const img = appIcons()[name]!;
      const r = img.w * 0.4;
      let outside = 0;
      for (let y = 0; y < img.h; y++)
        for (let x = 0; x < img.w; x++) {
          const i = (y * img.w + x) * 4;
          const isOutline = img.data[i] === 0x12 && img.data[i + 1] === 0x0d && img.data[i + 2] === 0x1c;
          if (isOutline && Math.hypot(x + 0.5 - img.w / 2, y + 0.5 - img.h / 2) > r) outside++;
        }
      expect(outside, name).toBe(0);
    }
  });

  it('index.html links the manifest, favicon and apple-touch-icon', () => {
    const html = readFileSync(join(__dirname, '../client/index.html'), 'utf8');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toMatch(/<meta name="apple-mobile-web-app-capable" content="yes" \/>/);
    const apple = /<link rel="apple-touch-icon" href="([^"]+)"/.exec(html)?.[1];
    const fav = /<link rel="icon" type="image\/png" sizes="32x32" href="([^"]+)"/.exec(html)?.[1];
    expect(apple && existsSync(join(PUBLIC, apple))).toBe(true);
    expect(fav && existsSync(join(PUBLIC, fav))).toBe(true);
    expect(pngInfo(read(apple!))).toMatchObject({ w: 180, h: 180 });
    expect(pngInfo(read(fav!))).toMatchObject({ w: 32, h: 32 });
  });
});
