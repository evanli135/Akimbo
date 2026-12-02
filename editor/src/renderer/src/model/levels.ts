// Sample level geometry. A tile grid is rows of characters: '#' solid, '.' empty.
// Tilemap cells are positioned from the tilemap's top-left (its `position`).

export type Grid = string[][];

export function blank(w: number, h: number): Grid {
  return Array.from({ length: h }, () => Array.from({ length: w }, () => '.'));
}

export function fill(g: Grid, x0: number, y0: number, x1: number, y1: number, c = '#'): void {
  for (let y = Math.max(0, y0); y < Math.min(g.length, y1); y++) for (let x = Math.max(0, x0); x < Math.min(g[0].length, x1); x++) g[y][x] = c;
}

export const encode = (g: Grid): string => g.map((r) => r.join('')).join('\n');

/** Meadow: 140×24. Rolling ground with a hill, two pits and floating platforms. */
export function meadowGround(): string {
  const g = blank(140, 24);
  const surface = (x: number): number | null => {
    if (x >= 62 && x < 66) return null; // pit
    if (x >= 96 && x < 100) return null; // pit
    if (x >= 44 && x < 52) return 18; // hill
    if (x >= 66 && x < 80) return 19;
    if (x >= 110 && x < 118) return 17;
    return 20;
  };
  for (let x = 0; x < 140; x++) {
    const s = surface(x);
    if (s !== null) fill(g, x, s, x + 1, 24);
  }
  // floating platforms (row, x0, x1)
  for (const [row, x0, x1] of [
    [16, 10, 16],
    [13, 27, 34],
    [11, 54, 60],
    [9, 68, 73],
    [14, 84, 91],
    [13, 101, 106],
  ])
    fill(g, x0, row, x1, row + 1);
  // a low wall for patrols to bounce off
  fill(g, 26, 18, 27, 20);
  return encode(g);
}

/** Distant decorative towers, drawn dimmed behind the ground. */
export function meadowBackdrop(): string {
  const g = blank(140, 24);
  for (let x = 4; x < 140; x += 11) {
    const h = 3 + ((x * 7) % 5);
    fill(g, x, 20 - h, x + 3, 20);
  }
  return encode(g);
}

/** Caverns: 90×40. Ceiling, walls, a descending path of ledges, and a floor. */
export function cavernRock(): string {
  const g = blank(90, 40);
  fill(g, 0, 0, 90, 2); // ceiling
  fill(g, 0, 0, 1, 40); // left wall
  fill(g, 89, 0, 90, 40); // right wall
  fill(g, 0, 36, 90, 40); // floor
  for (const [row, x0, x1] of [
    [6, 1, 12],
    [10, 15, 24],
    [14, 6, 14],
    [18, 18, 30],
    [21, 26, 38],
    [25, 40, 50],
    [28, 54, 62],
    [31, 64, 74],
    [33, 76, 84],
  ])
    fill(g, x0, row, x1, row + 2);
  // stalactites
  for (let x = 8; x < 88; x += 9) fill(g, x, 2, x + 1, 3 + ((x * 3) % 3));
  return encode(g);
}
