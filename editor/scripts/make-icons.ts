// Draws the app icon from the pixel art in src/shared/logo.ts: build/icon.png
// (1024², electron-builder makes the Windows/Linux icons from it) and, on
// macOS, build/icon.icns. Run with `npm run icons`. Pixels scale up by whole
// numbers (nearest neighbour), so every size stays crisp. No image libraries.

import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { deflateSync } from 'zlib';
import { LOGO_GRID, logoPixels } from '../src/shared/logo';

const cells = logoPixels();
const rgba = (c: string | null): number[] => {
  if (!c) return [0, 0, 0, 0];
  const n = (i: number) => parseInt(c.slice(i, i + 2), 16);
  return [n(1), n(3), n(5), c.length > 7 ? n(7) : 255];
};

/** The grid at `size` px: whole-number upscaling, or a box filter below the grid size. */
function raster(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const f = LOGO_GRID / size; // cells per output pixel (≥1 when shrinking)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    const span = Math.max(1, f);
    for (let j = 0; j < span; j++) for (let k = 0; k < span; k++) {
      const [cr, cg, cb, ca] = rgba(cells[Math.floor(y * f) + j][Math.floor(x * f) + k]);
      r += cr * ca; g += cg * ca; b += cb * ca; a += ca; n++;
    }
    const o = (y * size + x) * 4;
    if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
    out[o + 3] = a / n;
  }
  return out;
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf: Buffer) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function png(size: number): Buffer {
  const px = raster(size);
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) Buffer.from(px.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const outDir = join(import.meta.dirname, '../..', 'build');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'icon.png'), png(1024));
if (process.platform === 'darwin') {
  const tmp = mkdtempSync(join(tmpdir(), 'akimbo-icon-'));
  const set = join(tmp, 'icon.iconset');
  mkdirSync(set);
  for (const s of [16, 32, 128, 256, 512]) {
    writeFileSync(join(set, `icon_${s}x${s}.png`), png(s));
    writeFileSync(join(set, `icon_${s}x${s}@2x.png`), png(s * 2));
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', join(outDir, 'icon.icns')]);
  rmSync(tmp, { recursive: true, force: true });
}
console.log('wrote build/icon.png' + (process.platform === 'darwin' ? ' and build/icon.icns' : ''));
