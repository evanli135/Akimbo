// Terrain: tilemaps and the blocks painted into them.
//
// A tilemap stores its grid as rows of characters (`cells`) plus a `palette`
// saying which Block class each character is. Those characters are storage
// only: the editor shows blocks, never letters. One-off cells (this treasure
// block drops three coins) live in the map's `special` field, keyed "x,y".

import { allKinds, classDefault, getKind, hasKind, isKindOf, libraryKinds, registeredKinds } from './kinds';
import type { FieldValue, Palette, Project, SceneNode, SpecialCells, Stage, Vec2 } from './types';

/** Characters a palette may use for cells ('.' and ' ' mean empty). */
export const BLOCK_CHARS = '#ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@$%&*+=?!';

const value = (n: SceneNode, key: string, d: FieldValue): FieldValue => n.values[key] ?? classDefault(n.kind, key) ?? d;

export const isTilemap = (n: SceneNode | undefined): n is SceneNode => !!n && isKindOf(n.kind, 'Tilemap');
export const isBlockKind = (kind: string): boolean => {
  try {
    return isKindOf(kind, 'Block') && !getKind(kind).abstract;
  } catch {
    return false;
  }
};

export const paletteOf = (map: SceneNode): Palette => ({ ...((value(map, 'palette', { '#': 'Ground' }) as Palette) ?? {}) });
export const specialOf = (map: SceneNode): SpecialCells => ({ ...((value(map, 'special', {}) as SpecialCells) ?? {}) });
export const rowsOf = (map: SceneNode): string[] => String(value(map, 'cells', '')).split('\n');
export const originOf = (map: SceneNode): Vec2 => {
  const p = value(map, 'position', { x: 0, y: 0 }) as Vec2;
  return { x: Math.floor(p.x), y: Math.floor(p.y) };
};

/** Scenery only: drawn, but nothing stands on it. */
export const isBackgroundArt = (map: SceneNode): boolean => value(map, 'layer', 'Solid') === 'Background' || value(map, 'collision', true) === false;

/** The block class painted at a cell of a map (cell coordinates), if any. */
export function blockAt(map: SceneNode, x: number, y: number): string | undefined {
  const c = rowsOf(map)[y]?.[x];
  if (!c || c === '.' || c === ' ') return undefined;
  const pal = paletteOf(map);
  return pal[c] ?? Object.values(pal)[0];
}

/** Blocks a map is painted with, in palette order, with how many cells use each. */
export function blocksUsed(map: SceneNode): { kind: string; count: number }[] {
  const pal = paletteOf(map);
  const counts = new Map<string, number>();
  for (const kind of Object.values(pal)) counts.set(kind, counts.get(kind) ?? 0);
  for (const row of rowsOf(map))
    for (const c of row) {
      if (c === '.' || c === ' ') continue;
      const kind = pal[c] ?? Object.values(pal)[0];
      if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
  return [...counts].map(([kind, count]) => ({ kind, count }));
}

/** Every paintable block: the project's (registered or its own) and the library's not yet registered. */
export function paintableBlocks(project: Project): { kind: string; label: string; registered: boolean }[] {
  const registered = registeredKinds(project);
  const out = new Map<string, { kind: string; label: string; registered: boolean }>();
  for (const k of allKinds()) if (!k.abstract && isKindOf(k.kind, 'Block')) out.set(k.kind, { kind: k.kind, label: k.label, registered: true });
  for (const k of libraryKinds()) if (!k.abstract && !out.has(k.kind) && isBlockKind(k.kind)) out.set(k.kind, { kind: k.kind, label: k.label, registered: registered.has(k.kind) && hasKind(k.kind) });
  return [...out.values()];
}

/** Tilemaps of a stage, solid ones first. */
export function tilemapsOf(stage: Stage): SceneNode[] {
  const maps = Object.values(stage.nodes).filter(isTilemap);
  return [...maps.filter((m) => !isBackgroundArt(m)), ...maps.filter(isBackgroundArt)];
}

/** The tilemap cell under a world point, preferring solid maps. */
export function cellAt(stage: Stage, w: Vec2): { map: SceneNode; x: number; y: number; kind: string } | null {
  for (const map of tilemapsOf(stage)) {
    const o = originOf(map);
    const x = Math.floor(w.x - o.x);
    const y = Math.floor(w.y - o.y);
    const kind = blockAt(map, x, y);
    if (kind) return { map, x, y, kind };
  }
  return null;
}

/**
 * Paint (or erase, with `kind` ''), at a cell that may lie outside the map: the
 * map grows in any direction, moving its origin when it grows up or left.
 * Returns the fields to write, or null when nothing changes.
 */
export function paintCell(map: SceneNode, x: number, y: number, kind: string): Record<string, FieldValue> | null {
  const palette = paletteOf(map);
  let special = specialOf(map);
  const out: Record<string, FieldValue> = {};
  let ch = '.';
  if (kind) {
    ch = Object.entries(palette).find(([, k]) => k === kind)?.[0] ?? '';
    if (!ch) {
      ch = [...BLOCK_CHARS].find((c) => !(c in palette)) ?? '';
      if (!ch) return null;
      palette[ch] = kind;
      out.palette = palette;
    }
  } else if (!blockAt(map, x, y)) return null;

  let rows = rowsOf(map);
  const dx = Math.max(0, -x);
  const dy = Math.max(0, -y);
  if (dx || dy) {
    rows = [...Array(dy).fill(''), ...rows].map((r) => (r || dx ? '.'.repeat(dx) + r : r));
    special = Object.fromEntries(Object.entries(special).map(([k, v]) => {
      const [sx, sy] = k.split(',').map(Number);
      return [`${sx + dx},${sy + dy}`, v];
    }));
    const p = value(map, 'position', { x: 0, y: 0 }) as Vec2;
    out.position = { x: p.x - dx, y: p.y - dy };
    out.special = special;
    x += dx;
    y += dy;
  }
  while (rows.length <= y) rows.push('');
  const row = rows[y].padEnd(x + 1, '.');
  if (row[x] === ch && !dx && !dy) return null;
  rows[y] = row.slice(0, x) + ch + row.slice(x + 1);
  // Erasing trims empty space off the right and bottom.
  out.cells = rows.map((r) => r.replace(/[. ]+$/, '')).join('\n').replace(/\n+$/, '');
  // A repainted or erased cell stops being special.
  if (`${x},${y}` in special) {
    const next = { ...special };
    delete next[`${x},${y}`];
    out.special = next;
  }
  return out;
}

/**
 * Paint every cell on the line between two world cells (a brush stroke between
 * two pointer samples), with `from` itself skipped when `skipFrom` is set. Returns
 * the map as painted and the fields to write, or null when nothing changes.
 */
export function paintLine(map: SceneNode, from: Vec2, to: Vec2, kind: string, skipFrom = false): { map: SceneNode; values: Record<string, FieldValue> } | null {
  const n = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  let values: Record<string, FieldValue> | null = null;
  for (let i = skipFrom ? 1 : 0; i <= n; i++) {
    const t = n ? i / n : 0;
    const o = originOf(map); // moves when the map grows up or left
    const v = paintCell(map, Math.round(from.x + (to.x - from.x) * t) - o.x, Math.round(from.y + (to.y - from.y) * t) - o.y, kind);
    if (!v) continue;
    // Each field paintCell returns is a whole new value, so later cells simply win.
    map = { ...map, values: { ...map.values, ...v } };
    values = { ...(values ?? {}), ...v };
  }
  return values && { map, values };
}

/**
 * Move one block from a world cell to another (the Move tool dragging a block),
 * carrying its one-off values with it. Returns null when there's no block at
 * `from` or `to` is already taken.
 */
export function moveBlock(map: SceneNode, from: Vec2, to: Vec2): { map: SceneNode; values: Record<string, FieldValue> } | null {
  if (from.x === to.x && from.y === to.y) return null;
  let o = originOf(map);
  const kind = blockAt(map, from.x - o.x, from.y - o.y);
  if (!kind || blockAt(map, to.x - o.x, to.y - o.y)) return null;
  const extra = specialOf(map)[`${from.x - o.x},${from.y - o.y}`];
  let values: Record<string, FieldValue> = {};
  const apply = (v: Record<string, FieldValue> | null) => {
    if (!v) return;
    map = { ...map, values: { ...map.values, ...v } };
    values = { ...values, ...v };
  };
  // Paint the new cell first: it may grow the map up or left, which moves the origin.
  apply(paintCell(map, to.x - o.x, to.y - o.y, kind));
  o = originOf(map);
  apply(paintCell(map, from.x - o.x, from.y - o.y, ''));
  if (extra) {
    o = originOf(map);
    apply({ special: { ...specialOf(map), [`${to.x - o.x},${to.y - o.y}`]: extra } });
  }
  return { map, values };
}

// ── Paint requests: "paint this block into this map" from anywhere (Inspector, Scene tree) ──

export const PAINT_EVENT = 'akimbo:paint';
export function requestPaint(mapId: string, kind?: string): void {
  window.dispatchEvent(new CustomEvent(PAINT_EVENT, { detail: { mapId, kind } }));
}

/**
 * Where a block class is painted, across every stage: each tilemap using it (or
 * a subclass, with `exact` off) and how many of its cells. Painted cells are the
 * block's instances.
 */
export function blockCells(project: Project, kind: string, exact = true): { stage: Stage; map: SceneNode; count: number }[] {
  const out: { stage: Stage; map: SceneNode; count: number }[] = [];
  for (const stage of project.stages)
    for (const map of Object.values(stage.nodes).filter(isTilemap)) {
      const count = blocksUsed(map)
        .filter((b) => (exact ? b.kind === kind : isKindOfSafe(b.kind, kind)))
        .reduce((n, b) => n + b.count, 0);
      if (count) out.push({ stage, map, count });
    }
  return out;
}

const isKindOfSafe = (k: string, base: string): boolean => {
  try {
    return isKindOf(k, base);
  } catch {
    return false;
  }
};
