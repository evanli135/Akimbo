// Project art: sprite sheets the developer draws or imports in the Art Studio.
//
// A sheet has a still picture (`rows`) and named clips of frames, every frame the same
// size and drawn with the sheet's palette: one character per pixel, '.' transparent,
// the same format as the built-in art in components/pixelart.ts. The project owns it
// (saved with everything else), and it works everywhere built-in art does: as a class's
// sprite, a Sprite's texture, in clip pickers, and in the engine (`<sheet>@<clip>#<i>`).
//
// The rest of the editor reads it through `projectSprite` / `projectClips`, kept in step
// with the open project by `setProjectArt` (called from syncProject).

export interface ArtClip {
  fps: number;
  loop: boolean;
  frames: string[][];
}

export interface ArtSheet {
  /** Pixel size of every frame. 16×16 is one tile. */
  w: number;
  h: number;
  /** Palette key → CSS colour. '.' is always transparent. */
  palette: Record<string, string>;
  /** The still picture: what it looks like with no clip playing. */
  rows: string[];
  clips: Record<string, ArtClip>;
}

export type ProjectArt = Record<string, ArtSheet>;

/** Keys a palette hands out, in order. '.' is reserved for transparent. */
export const PALETTE_KEYS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const MAX_COLORS = PALETTE_KEYS.length;
export const MIN_SIZE = 4;
export const MAX_SIZE = 64;

let art: ProjectArt = {};
let version = 0;
const subs = new Set<() => void>();

/** Point the editor at the open project's art. Cheap when nothing changed. */
export function setProjectArt(next: ProjectArt | undefined): void {
  const a = next ?? {};
  if (a === art) return;
  art = a;
  version++;
  subs.forEach((f) => f());
}

export function projectArt(): ProjectArt {
  return art;
}

/** Bumps whenever the project's art changes (for caches and re-renders). */
export function artVersion(): number {
  return version;
}

export function onArtChange(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

export function projectSprite(name: string): { rows: string[]; palette: Record<string, string> } | undefined {
  const s = art[name];
  return s ? { rows: s.rows, palette: s.palette } : undefined;
}

export function projectClips(name: string): Record<string, ArtClip> | undefined {
  return art[name]?.clips;
}

export function blankRows(w: number, h: number): string[] {
  return Array.from({ length: h }, () => '.'.repeat(w));
}

/** A new sheet: an empty picture and an `idle` clip of one empty frame. */
export function newSheet(w = 16, h = 16): ArtSheet {
  return { w, h, palette: { a: '#1d1842', b: '#ffffff' }, rows: blankRows(w, h), clips: { idle: { fps: 4, loop: true, frames: [blankRows(w, h)] } } };
}

/** A sheet name the engine and pickers can use: lowercase words joined by `_`. */
export function cleanSheetName(raw: string): string {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** The next free palette key, or null when the palette is full. */
export function nextKey(palette: Record<string, string>): string | null {
  for (const k of PALETTE_KEYS) if (!(k in palette)) return k;
  return null;
}

/** Set one pixel of a frame (returns a new frame). */
export function setPixel(rows: string[], x: number, y: number, key: string): string[] {
  if (y < 0 || y >= rows.length || x < 0 || x >= rows[y].length || rows[y][x] === key) return rows;
  const out = rows.slice();
  out[y] = rows[y].slice(0, x) + key + rows[y].slice(x + 1);
  return out;
}

/** Flood fill from (x, y) with `key`, 4-connected. */
export function fill(rows: string[], x: number, y: number, key: string): string[] {
  const from = rows[y]?.[x];
  if (from === undefined || from === key) return rows;
  const grid = rows.map((r) => [...r]);
  const stack: [number, number][] = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    if (grid[cy]?.[cx] !== from) continue;
    grid[cy][cx] = key;
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return grid.map((r) => r.join(''));
}

export function flipX(rows: string[]): string[] {
  return rows.map((r) => [...r].reverse().join(''));
}

/** Move the whole frame by (dx, dy), filling with transparent. */
export function shift(rows: string[], dx: number, dy: number): string[] {
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => rows[y - dy]?.[x - dx] ?? '.').join(''));
}

/** Change a sheet's frame size, keeping every frame anchored bottom-centre (where it stands). */
export function resize(sheet: ArtSheet, w: number, h: number): ArtSheet {
  const fit = (rows: string[]) => {
    const ox = Math.floor((w - sheet.w) / 2);
    const oy = h - sheet.h;
    return Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => rows[y - oy]?.[x - ox] ?? '.').join(''));
  };
  const clips: Record<string, ArtClip> = {};
  for (const [n, c] of Object.entries(sheet.clips)) clips[n] = { ...c, frames: c.frames.map(fit) };
  return { ...sheet, w, h, rows: fit(sheet.rows), clips };
}

// ── Importing images ─────────────────────────────────────────────────────────

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/**
 * Cut an image into frames of `w`×`h` (left to right, then top to bottom) and turn
 * them into palette rows. Pixels under half-opaque are transparent. Colours the
 * sheet's palette already has are reused; past the palette's room, each new colour
 * maps to the nearest one it has.
 */
export function sliceImage(img: ImageData, w: number, h: number, palette: Record<string, string>): { frames: string[][]; palette: Record<string, string>; merged: number } {
  const pal = { ...palette };
  const byHex = new Map(Object.entries(pal).map(([k, c]) => [c.toLowerCase(), k]));
  const rgbOf = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  let merged = 0;
  const keyFor = (r: number, g: number, b: number): string => {
    const c = hex(r, g, b);
    const hit = byHex.get(c);
    if (hit) return hit;
    const k = nextKey(pal);
    if (k) {
      pal[k] = c;
      byHex.set(c, k);
      return k;
    }
    merged++;
    let best = 'a';
    let dist = Infinity;
    for (const [key, col] of Object.entries(pal)) {
      if (!col.startsWith('#') || col.length !== 7) continue;
      const [pr, pg, pb] = rgbOf(col);
      const d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2;
      if (d < dist) [dist, best] = [d, key];
    }
    byHex.set(c, best);
    return best;
  };
  const frames: string[][] = [];
  const cols = Math.max(1, Math.floor(img.width / w));
  const rowsN = Math.max(1, Math.floor(img.height / h));
  for (let fy = 0; fy < rowsN; fy++) {
    for (let fx = 0; fx < cols; fx++) {
      const frame: string[] = [];
      let any = false;
      for (let y = 0; y < h; y++) {
        let line = '';
        for (let x = 0; x < w; x++) {
          const px = fx * w + x;
          const py = fy * h + y;
          if (px >= img.width || py >= img.height) {
            line += '.';
            continue;
          }
          const i = (py * img.width + px) * 4;
          const d = img.data;
          if (d[i + 3] < 128) line += '.';
          else {
            line += keyFor(d[i], d[i + 1], d[i + 2]);
            any = true;
          }
        }
        frame.push(line);
      }
      if (any) frames.push(frame);
    }
  }
  return { frames, palette: pal, merged };
}
