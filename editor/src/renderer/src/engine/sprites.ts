// Rasterize Akimbo's pixel art (components/pixelart.ts) into RGBA for the engine.
// Static sprites register as `<name>`; animation frames as `<sheet>@<clip>#<i>`,
// with one clip record per `<sheet>@<clip>` (see ENGINE.md, "Animation").

import { ANIMATIONS, SPRITES, type Clip } from '../components/pixelart';
import type { ProjectArt } from '../model/art';

type RGBA = [number, number, number, number];

export function parseColor(c: string): RGBA {
  if (c.startsWith('#')) {
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b, a = '1'] = m[1].split(',').map((s) => s.trim());
    return [Number(r), Number(g), Number(b), Math.round(Number(a) * 255)];
  }
  return [255, 0, 255, 255];
}

export interface RasterSprite {
  name: string;
  w: number;
  h: number;
  rgba: Uint8Array;
}

export interface RasterClip {
  name: string;
  fps: number;
  frames: number;
  loop: boolean;
}

export function rasterize(name: string, rows: string[], palette: Record<string, string>): RasterSprite {
  const h = rows.length;
  const w = rows[0].length;
  const rgba = new Uint8Array(w * h * 4);
  const cache: Record<string, RGBA> = {};
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      rgba.set((cache[ch] ??= parseColor(palette[ch] ?? '#ff00ff')), (y * w + x) * 4);
    }),
  );
  return { name, w, h, rgba };
}

const paletteOf = (sheet: string) => (SPRITES as Record<string, { palette: Record<string, string> }>)[sheet]?.palette ?? {};

export function rasterizeAll(): { sprites: RasterSprite[]; clips: RasterClip[] } {
  const sprites = Object.entries(SPRITES).map(([name, s]) => rasterize(name, s.rows, s.palette as Record<string, string>));
  const clips: RasterClip[] = [];
  for (const [sheet, set] of Object.entries(ANIMATIONS as Record<string, Record<string, Clip>>)) {
    for (const [clip, c] of Object.entries(set)) {
      const name = `${sheet}@${clip}`;
      c.frames.forEach((rows, i) => sprites.push(rasterize(`${name}#${i}`, rows, paletteOf(sheet))));
      clips.push({ name, fps: c.fps, frames: c.frames.length, loop: c.loop });
    }
  }
  return { sprites, clips };
}

/** The project's own sheets (model/art.ts), in the same shape as the built-in art. */
export function rasterizeProject(art: ProjectArt): { sprites: RasterSprite[]; clips: RasterClip[] } {
  const sprites: RasterSprite[] = [];
  const clips: RasterClip[] = [];
  for (const [sheet, s] of Object.entries(art)) {
    sprites.push(rasterize(sheet, s.rows, s.palette));
    for (const [clip, c] of Object.entries(s.clips)) {
      if (!c.frames.length) continue;
      const name = `${sheet}@${clip}`;
      c.frames.forEach((rows, i) => sprites.push(rasterize(`${name}#${i}`, rows, s.palette)));
      clips.push({ name, fps: c.fps, frames: c.frames.length, loop: c.loop });
    }
  }
  return { sprites, clips };
}
