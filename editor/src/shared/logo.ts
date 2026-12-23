// The Akimbo mark, as pixel art: a grassy board resting on a wide cloud, seen
// from a slanted bird's-eye view, on a sky tile. One source for the top-bar
// mark (renderer) and the app icon (scripts/make-icons.ts, `npm run icons`).
//
// 32×32 cells. The tile spans cells 3–28 (the macOS icon grid, 26/32 ≈
// 824/1024); the cloud deliberately breaks out past its sides. Shapes are
// hand-placed; a fixed seed adds texture (grass and dirt speckle).

export const LOGO_GRID = 32;

// Cloud silhouette, drawn by hand. The board covers its middle.
const CLOUD = [
  '................................', // 0
  '................................',
  '................................',
  '................................',
  '................................',
  '................................', // 5
  '................................',
  '................................',
  '................................',
  '....XX..........................',
  '...XXXX...................XX....', // 10
  '..XXXXXX.................XXXX...',
  '..XXXXXXX...............XXXXXX..',
  '.XXXXXXXXX.............XXXXXXX..',
  '.XXXXXXXXXXX..........XXXXXXXXX.',
  '.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX.', // 15
  '.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX.',
  '.XXXXXXXXXXXXXXXXXXXXXXXXXXXXXX.',
  '..XXXXXXXXXXXXXXXXXXXXXXXXXXXXX.',
  '..XXXXXXXXXXXXXXXXXXXXXXXXXXXX..',
  '...XXXXXXXXXXXXXXXXXXXXXXXXXXX..', // 20
  '...XXXXXXXXXXXXXXXXXXXXXXXXXX...',
  '....XXXXXXXXXXXXXXXXXXXXXXXXX...',
  '.....XXXXX.XXXXXXXXXXX.XXXXX....',
  '......XXX...XXXXXXXXX...XXX.....',
  '.............XXXXXXX............', // 25
];
// Puffs in front of the board's front corner: it sinks into the cushion.
const FRONT = [
  [20, 13, 18],
  [21, 11, 20],
] as const; // [row, from, to]

const C = {
  sky: ['#9ad6ff', '#76beff', '#5aa0f2', '#4384e0'],
  rimTop: '#4a92ee', rim: '#2350ad', shadow: '#0b1d4d66', star: '#e6f6ff',
  cloud: '#ffffff', cloudMid: '#eaf1ff', cloudShade: '#c3d5f5', cloudEdge: '#7d9ddb',
  grass: '#5fca49', grassLight: '#7edd5a', grassDark: '#4cb23e', grassEdge: '#b3f585',
  lipL: '#2f8a35', lipR: '#226a2a', grassRim: '#8fe866',
  dirtLTop: '#c98450', dirtRTop: '#93562f', dirtL: '#b06b3d', dirtLDark: '#93552e', dirtR: '#7a4424', dirtRDark: '#5f3219', pebble: '#c99062',
  outline: '#1f2a17', yellow: '#ffe14d', white: '#ffffff', pink: '#ff92b8',
};

/** Colour per cell ('#rrggbb' or '#rrggbbaa'), or null for transparent. Row-major. */
export function logoPixels(): (string | null)[][] {
  const N = LOGO_GRID;
  const px: (string | null)[][] = Array.from({ length: N }, () => Array<string | null>(N).fill(null));
  const set = (x: number, y: number, c: string) => { if (x >= 0 && y >= 0 && x < N && y < N) px[y][x] = c; };

  let seed = 0x4a1b0;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // ── Sky tile: stepped corners, flat bands with a dithered seam, a rim ──
  const x0 = 3, x1 = 28, R = 4;
  const inTile = (x: number, y: number) => {
    if (x < x0 || x > x1 || y < x0 || y > x1) return false;
    const cx = Math.min(Math.max(x + 0.5, x0 + R), x1 + 1 - R);
    const cy = Math.min(Math.max(y + 0.5, x0 + R), x1 + 1 - R);
    return Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= R + 0.2;
  };
  const bandAt = (y: number) => Math.min(C.sky.length - 1, Math.floor(((y - x0) / 13) * C.sky.length)); // spread over the open sky
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!inTile(x, y)) continue;
    let band = bandAt(y);
    // Checker the row above each seam, the classic two-tone dither.
    if (band < C.sky.length - 1 && bandAt(y + 1) > band && (x + y) % 2 === 0) band++;
    px[y][x] = C.sky[band];
    const edge = !inTile(x - 1, y) || !inTile(x + 1, y) || !inTile(x, y - 1) || !inTile(x, y + 1);
    if (edge) px[y][x] = y < 10 ? C.rimTop : C.rim;
  }
  for (let x = x0 + 2; x <= x1 - 2; x++) set(x, x1 + 1, C.shadow);
  for (const [x, y] of [[7, 6], [24, 5], [9, 9], [27 - 6, 8]]) set(x, y, C.star);
  // A far-off wisp.
  for (const [x, y] of [[22, 4], [23, 4], [24, 4], [21, 5], [22, 5], [23, 5], [24, 5], [25, 5]]) set(x, y + 1, '#d9eeff');

  // ── Cloud ──
  const inCloud = (x: number, y: number) => CLOUD[y]?.[x] === 'X';
  const depthAbove = (x: number, y: number) => { let d = 0; while (inCloud(x, y + d + 1)) d++; return d; }; // cells of cloud below this one
  for (let y = 0; y < CLOUD.length; y++) for (let x = 0; x < N; x++) {
    if (!inCloud(x, y)) continue;
    const below = depthAbove(x, y);
    let c = below === 0 ? C.cloudEdge : below === 1 ? C.cloudShade : below <= 3 ? C.cloudMid : C.cloud;
    if (!inCloud(x, y - 1) && below > 0) c = C.cloud;
    if ((!inCloud(x - 1, y) || !inCloud(x + 1, y)) && below > 0) c = below <= 3 ? C.cloudShade : C.cloudMid;
    if (c === C.cloudMid && rnd() < 0.1) c = C.cloud;
    px[y][x] = c;
  }
  // Seams between lobes: short shade arcs.
  for (const [x, y] of [[7, 19], [8, 20], [9, 20], [22, 19], [23, 20], [24, 20], [4, 16], [5, 17], [27, 16], [26, 17]]) set(x, y, C.cloudShade);

  // ── Board: a thin 2:1 isometric slab, 20 cells wide, 3 deep ──
  const TOP_Y = 7, CX = 16, DEPTH = 3;
  const span = (y: number): [number, number] | null => {
    const r = y - TOP_Y;
    if (r < 0 || r > 9) return null;
    const w = (r <= 4 ? r + 1 : 10 - r) * 2; // half-width
    return [CX - w, CX + w - 1];
  };
  const onTop = (x: number, y: number) => { const s = span(y); return !!s && x >= s[0] && x <= s[1]; };
  const bottomOf = (x: number) => { let b = -1; for (let y = TOP_Y; y < TOP_Y + 10; y++) if (onTop(x, y)) b = y; return b; };
  const onSide = (x: number, y: number) => { const b = bottomOf(x); return b >= 0 && y > b && y <= b + DEPTH; };
  const onBoard = (x: number, y: number) => onTop(x, y) || onSide(x, y);

  const drips: Record<number, number> = { 7: 1, 8: 1, 12: 1, 17: 1, 21: 1, 22: 1 };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!onSide(x, y)) continue;
    const row = y - bottomOf(x); // 1..DEPTH
    const left = x < CX;
    if (row === 1 && drips[x]) px[y][x] = left ? C.lipL : C.lipR; // grass hanging over the edge
    else if (row === 1) px[y][x] = left ? C.dirtLTop : C.dirtRTop;
    else if (row === DEPTH) px[y][x] = left ? C.dirtLDark : C.dirtRDark;
    else px[y][x] = left ? (rnd() < 0.2 ? C.dirtLDark : C.dirtL) : (rnd() < 0.2 ? C.dirtRDark : C.dirtR);
  }
  for (const x of [10, 15, 19, 24]) set(x, bottomOf(x) + 2, C.pebble);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!onTop(x, y)) continue;
    const r = rnd();
    let c = r < 0.2 ? C.grassLight : r < 0.26 ? C.grassDark : C.grass;
    const backEdge = !onTop(x, y - 1) || ((!onTop(x - 1, y) || !onTop(x + 1, y)) && y <= TOP_Y + 3);
    if (backEdge) c = C.grassEdge;
    else if (!onTop(x, y + 1)) c = C.grassRim; // the front rim catches light too
    px[y][x] = c;
  }
  // Flowers.
  set(12, 11, C.yellow); set(19, 13, C.yellow); set(16, 10, C.white); set(14, 14, C.pink); set(22, 11, C.white);

  // Outline around the board, then tufts over its back edge.
  const outline: [number, number][] = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (onBoard(x, y)) continue;
    if (onBoard(x - 1, y) || onBoard(x + 1, y) || onBoard(x, y - 1) || onBoard(x, y + 1)) outline.push([x, y]);
  }
  for (const [x, y] of outline) {
    set(x, y, C.outline);
    // The board presses into the cushion: shade the cloud just under its bottom edge.
    if (onBoard(x, y - 1) && inCloud(x, y + 1)) set(x, y + 1, C.cloudShade);
  }
  for (const [x, y] of [[11, 8], [11, 7], [18, 7], [21, 8], [9, 9]]) set(x, y, C.grass);
  set(18, 6, C.grassLight);

  // ── Front puffs over the board's front corner ──
  for (const [y, a, b] of FRONT) for (let x = a; x <= b; x++) {
    const top = !FRONT.some(([fy, fa, fb]) => fy === y - 1 && x >= fa && x <= fb);
    set(x, y, top ? C.cloud : C.cloudMid);
  }

  return px;
}
