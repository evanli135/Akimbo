// Interface icons. By default an icon is drawn from the vector set
// (glyphs.tsx); `art` asks for the pixel-art sprite instead (the game's own
// look, used for portraits and in-game HUD). Names with no vector (bestiary,
// armory) always render as pixel art.
//
// Pixel art renders as crisp SVG.
// Sizes snap so every art pixel lands on a whole number of *device* pixels.
// On a 2x display a 16px sprite can render at 16, 24, 32, 40… CSS px and an
// 8px glyph at 12, 16, 20, 24… — always crisp, never blurred.

import { memo } from 'react';
import { GLYPHS, SPRITES, type GlyphId, type SpriteId } from './pixelart';
import { VECTOR } from './glyphs';
import { artVersion, projectSprite } from '../model/art';

/** A pixel sprite or glyph, or any name in the vector set (glyphs.tsx). */
export type IconId = GlyphId | SpriteId | (string & {});

type Run = { x: number; y: number; w: number; fill: string; opacity?: number };

const cache = new Map<string, Run[]>();

/** A pixel sprite by name: the project's own art first, then the built-in set. */
function spriteOf(name: string): { rows: string[]; palette: Record<string, string> } | undefined {
  return projectSprite(name) ?? (SPRITES as Record<string, { rows: string[]; palette: Record<string, string> }>)[name];
}

function runsFor(name: IconId): Run[] {
  const own = projectSprite(name);
  const key = own ? `${name}@v${artVersion()}` : name;
  const hit = cache.get(key);
  if (hit) return hit;
  const runs: Run[] = [];
  const sprite = spriteOf(name);
  const rows = sprite ? sprite.rows : (GLYPHS as Record<string, string[]>)[name];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      if (ch !== '.') {
        if (sprite) runs.push({ x, y, w: end - x, fill: sprite.palette[ch] });
        else runs.push({ x, y, w: end - x, fill: 'currentColor', opacity: ch === '+' ? 0.4 : undefined });
      }
      x = end;
    }
  });
  cache.set(key, runs);
  return runs;
}

/** Pixel size of a sprite (most are 16×16) or glyph (8×8). */
function dims(name: IconId): { w: number; h: number } {
  const rows = spriteOf(name)?.rows ?? (GLYPHS as Record<string, string[]>)[name];
  return { w: rows[0].length, h: rows.length };
}

export function isSprite(name: IconId): name is SpriteId {
  return name in SPRITES || !!projectSprite(name);
}

function hasPixels(name: IconId): boolean {
  return isSprite(name) || name in GLYPHS;
}

/**
 * Call sites size icons for the old 8px pixel glyphs (which only filled part
 * of their box), so the vector set maps those sizes onto a calmer scale.
 */
function vectorSize(size: number): number {
  return Math.round(Math.min(26, Math.max(11, size * 0.6 + 5)));
}

export const Icon = memo(function Icon({ name, size = 16, className, art, exact }: { name: IconId; size?: number; className?: string; art?: boolean; exact?: boolean }) {
  // No pixel art for this name (a newer library class): draw its vector even when `art` was asked for.
  const vec = !art || !hasPixels(name) ? (VECTOR[name] ?? (hasPixels(name) ? undefined : VECTOR.node2d)) : undefined;
  if (vec) {
    const px = exact ? size : vectorSize(size);
    return (
      <svg
        className={`icon vector ${className ?? ''}`}
        width={px}
        height={px}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        {vec}
      </svg>
    );
  }
  const { w, h } = dims(name);
  const grid = Math.max(w, h);
  const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
  const step = grid / dpr; // smallest crisp increment in CSS px
  // Wide sprites (a 48-px platform) can't snap at icon sizes; they fit the box instead.
  const px = grid > 16 ? size : Math.max(step * 2, Math.round(size / step) * step);
  return (
    <svg
      className={`icon ${isSprite(name) ? 'sprite' : 'glyph'} ${className ?? ''}`}
      width={px}
      height={px}
      viewBox={`${(w - grid) / 2} ${(h - grid) / 2} ${grid} ${grid}`}
      shapeRendering="crispEdges"
      aria-hidden
    >
      {runsFor(name).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} fillOpacity={r.opacity} />
      ))}
    </svg>
  );
});
