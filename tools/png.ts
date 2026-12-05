/**
 * Minimal PNG encoder/reader for the pixel-art tools (contact sheets, app icons): RGBA, 8 bit,
 * no filtering. Node only.
 */
import { deflateSync, inflateSync } from 'node:zlib';
import type { PixelImage } from '../client/src/cards/pixel/render.js';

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
    Buffer.from(img.data.buffer, img.data.byteOffset + y * img.w * 4, img.w * 4).copy(
      raw,
      y * (img.w * 4 + 1) + 1,
    );
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Width, height and colour type from a PNG header (for tests). */
export function pngInfo(buf: Buffer): { w: number; h: number; colorType: number } | null {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buf.length < 33 || sig.some((b, i) => buf[i] !== b)) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), colorType: buf[25]! };
}

/**
 * RGBA pixels of a PNG written by `png()` (8-bit RGBA, filter 0 on every row). Compares images
 * independently of the zlib build, whose compressed bytes can differ between platforms.
 */
export function pngPixels(buf: Buffer): PixelImage | null {
  const info = pngInfo(buf);
  if (!info || info.colorType !== 6) return null;
  const idat: Buffer[] = [];
  for (let at = 8; at + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString('ascii', at + 4, at + 8);
    if (type === 'IDAT') idat.push(buf.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = info.w * 4 + 1;
  if (raw.length !== stride * info.h) return null;
  const data = new Uint8ClampedArray(info.w * info.h * 4);
  for (let y = 0; y < info.h; y++) {
    if (raw[y * stride] !== 0) return null;
    data.set(raw.subarray(y * stride + 1, (y + 1) * stride), y * info.w * 4);
  }
  return { w: info.w, h: info.h, data };
}
