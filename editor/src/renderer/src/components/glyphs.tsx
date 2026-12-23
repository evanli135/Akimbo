// Akimbo's vector interface icons.
//
// Rules for the set (24×24 grid, drawn by <Icon> with a 1.5 stroke, round caps and joins):
//   • minimal: one idea per icon, no decoration that doesn't read at 16px
//   • 3D where the object has volume: isometric forms, shaded with `.top`
//     (lit face) and `.side` (shadow face); flat objects stay flat
//   • `.duo` is a soft tone of currentColor for an icon's main area,
//     `.fill` a solid fill that keeps the rounded stroke
//
// Node kinds draw the object itself; their pixel-art sprites (pixelart.ts)
// remain for places that show the game's art (`<Icon art>`).

import type { ReactElement } from 'react';

const duo = 'duo';
const top = 'top';
const side = 'side';
const fill = 'fill';

/** An isometric block centred on x = 12; `y` is its top vertex, `w` its width, `h` its height. */
function block(y: number, w: number, h: number, extra?: ReactElement) {
  const d = w / 2;
  const q = d / 1.75; // isometric rise for half the width
  return (
    <>
      <path className={top} d={`M12 ${y}l${d} ${q}-${d} ${q}-${d}-${q}z`} />
      <path className={side} d={`M${12 + d} ${y + q}v${h}L12 ${y + 2 * q + h}v-${h}z`} />
      <path d={`M12 ${y}l${d} ${q}v${h}L12 ${y + 2 * q + h}l-${d}-${q}v-${h}zM${12 - d} ${y + q}L12 ${y + 2 * q}l${d}-${q}M12 ${y + 2 * q}v${h}`} />
      {extra}
    </>
  );
}

const r2 = (n: number) => Math.round(n * 100) / 100;
type UV = [number, number];

/**
 * Points on the faces of `block(y, w, h)`, so details sit on its surfaces in
 * true isometric (eyes on the front face, buttons on the lid). `L` and `R` are
 * the left (front) and right faces, (u across, v down); `T` is the top, from the
 * back vertex with u toward the right corner and v toward the left. Each takes
 * points and returns a closed path; `open` variants return polylines and `at`
 * the coordinates.
 */
function faces(y: number, w: number, h: number) {
  const d = w / 2;
  const q = d / 1.75;
  const at = {
    L: ([u, v]: UV): UV => [12 - d + u * d, y + q + u * q + v * h],
    R: ([u, v]: UV): UV => [12 + u * d, y + 2 * q - u * q + v * h],
    T: ([u, v]: UV): UV => [12 + (u - v) * d, y + (u + v) * q],
  };
  const path = (f: (p: UV) => UV, pts: UV[], close: boolean) => `M${pts.map((p) => f(p).map(r2).join(' ')).join('L')}${close ? 'z' : ''}`;
  return {
    at,
    L: (...p: UV[]) => path(at.L, p, true),
    R: (...p: UV[]) => path(at.R, p, true),
    T: (...p: UV[]) => path(at.T, p, true),
    open: {
      L: (...p: UV[]) => path(at.L, p, false),
      R: (...p: UV[]) => path(at.R, p, false),
    },
  };
}

/** A mark on a face (an eye), `s` wide and `t` tall in face units. Fill only: a stroke would close the gap between two eyes at icon size. */
function dot(f: (...p: UV[]) => string, u: number, v: number, s = 0.16, t = s) {
  return <path className={fill} stroke="none" d={f([u, v], [u + s, v], [u + s, v + t], [u, v + t])} />;
}

const player = faces(7, 13, 7.5);
const goblin = faces(8, 12, 7);
const skull = faces(5, 14, 8.5);
const bat = faces(8, 9, 6);
const ghost = faces(4, 14, 10);
const spider = faces(6.5, 10, 6);
const mouse = faces(7, 12, 6);
const chest = faces(5, 16, 8.5);
const pack = faces(5, 13, 10);
const shroom = faces(4, 18, 3.5);
const cam = faces(8.5, 13, 6.5);
const knight = faces(7, 13, 8);
const wizard = faces(10, 12, 6.5);
const king = faces(9.5, 13, 7);
const frog = faces(9, 14, 6);
const crate = faces(4, 16, 8);

export const VECTOR: Record<string, ReactElement> = {
  // ── Brand: a lit block ──
  brand: block(3, 15, 8.5),

  // ── Navigation & editing ──
  chevronRight: <path d="m9 6 6 6-6 6" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  trash: (
    <>
      <path className={duo} d="m6 7 1 13h10l1-13z" />
      <path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v5M14 11v5" />
    </>
  ),
  search: (
    <>
      <circle className={duo} cx="11" cy="11" r="6.5" />
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" />
      <circle className={duo} cx="12" cy="12" r="3" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: <path d="m3 3 18 18M10.6 5.6c.5-.1.9-.1 1.4-.1 6.5 0 10 6.5 10 6.5a17 17 0 0 1-2.6 3.4M6.6 6.6C3.7 8.3 2 12 2 12s3.5 6.5 10 6.5c1.6 0 3.1-.4 4.4-1.1" />,
  revert: <path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,

  // ── Transport (filled, so they read at a glance) ──
  play: <path className={fill} d="M7.5 5v14l11-7z" />,
  pause: (
    <>
      <rect className={fill} x="6.5" y="5" width="3.5" height="14" rx="1" />
      <rect className={fill} x="14" y="5" width="3.5" height="14" rx="1" />
    </>
  ),
  step: (
    <>
      <path className={fill} d="M5.5 5.5v13l9.5-6.5z" />
      <path d="M18.5 5.5v13" />
    </>
  ),
  stop: <rect className={fill} x="6" y="6" width="12" height="12" rx="2" />,

  // ── Agents & shipping ──
  agent: (
    <>
      <rect className={duo} x="4" y="8" width="16" height="11.5" rx="3.5" />
      <rect x="4" y="8" width="16" height="11.5" rx="3.5" />
      <path d="M12 8V5M2 12.5v3M22 12.5v3" />
      <circle className={fill} cx="12" cy="4" r="1" />
      <circle className={fill} cx="9" cy="13.5" r="1.25" />
      <circle className={fill} cx="15" cy="13.5" r="1.25" />
    </>
  ),
  ship: (
    <>
      <path className={duo} d="M12 2.5c3 2.5 4.5 6 4.5 10v4h-9v-4c0-4 1.5-7.5 4.5-10z" />
      <path d="M12 2.5c3 2.5 4.5 6 4.5 10v4h-9v-4c0-4 1.5-7.5 4.5-10zM7.5 12.5 4.5 15.5v3l3-1.5M16.5 12.5l3 3v3l-3-1.5M10 19.5l2 2.5 2-2.5" />
      <circle cx="12" cy="9.5" r="1.75" />
    </>
  ),
  deploy: <path d="M12 3v11M7.5 9.5 12 14l4.5-4.5M4 15v4.5h16V15" />,
  spark: (
    <>
      <path className={duo} d="m11 2.5 1.8 6.2L19 10.5l-6.2 1.8L11 18.5l-1.8-6.2L3 10.5l6.2-1.8z" />
      <path d="m11 2.5 1.8 6.2L19 10.5l-6.2 1.8L11 18.5l-1.8-6.2L3 10.5l6.2-1.8zM19 16v5M16.5 18.5h5" />
    </>
  ),

  // ── Viewport tools ──
  pointer: (
    <>
      <path className={duo} d="m5 3 14 6.5-6 2-2.5 6.5z" />
      <path d="m5 3 14 6.5-6 2-2.5 6.5zM13 13l6 6" />
    </>
  ),
  move: <path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3" />,
  brush: (
    <>
      <path className={duo} d="m15 4 5 5L9 20H4v-5z" />
      <path d="m15 4 5 5L9 20H4v-5zM13 6l5 5" />
    </>
  ),
  bucket: (
    <>
      <path className={duo} d="m4 11 7-7 8 8-7 7z" />
      <path d="m4 11 7-7 8 8-7 7zM4 11h15M19 15.5s2 2.3 2 3.5a2 2 0 0 1-4 0c0-1.2 2-3.5 2-3.5z" />
    </>
  ),
  swap: <path d="M12 3v18M8 7 4 12l4 5M16 7l4 5-4 5" />,
  hand: <path d="M8 13.5V6.5a1.5 1.5 0 0 1 3 0V12m0-1V4.5a1.5 1.5 0 0 1 3 0V12m0-1V6a1.5 1.5 0 0 1 3 0v7.5c0 4-2.5 7-6 7h-1c-2.5 0-3.5-1-5-3l-2.5-4A1.5 1.5 0 0 1 5 12l3 3.5" />,
  grid: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
    </>
  ),
  magnet: (
    <>
      <path className={duo} d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0z" />
      <path d="M5 4h4v8a3 3 0 0 0 6 0V4h4v8a7 7 0 0 1-14 0zM5 8h4M15 8h4" />
    </>
  ),
  fit: (
    <>
      <path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5" />
      <rect className={duo} x="8" y="8" width="8" height="8" rx="1" />
      <rect x="8" y="8" width="8" height="8" rx="1" />
    </>
  ),

  // ── Status & system ──
  lock: (
    <>
      <rect className={duo} x="5" y="10.5" width="14" height="10" rx="2" />
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5M12 14.5v2" />
    </>
  ),
  kernel: (
    <>
      <rect className={duo} x="6" y="6" width="12" height="12" rx="2" />
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect className={fill} x="9.5" y="9.5" width="5" height="5" rx="1" />
      <path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5" />
    </>
  ),
  branch: (
    <>
      <circle cx="6" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="7" r="2" />
      <path d="M6 7v10M18 9c0 5-12 4-12 8" />
    </>
  ),
  fps: (
    <>
      <path d="M3 17a9 9 0 0 1 18 0M12 17l4-5M12 8v1.5M6 10.5l1 1M18 10.5l-1 1" />
      <circle className={fill} cx="12" cy="17" r="1.25" />
    </>
  ),
  loop: <path d="M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3" />,
  frames: (
    <>
      <rect className={duo} x="8" y="4" width="8" height="16" />
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5" />
    </>
  ),

  // ── Contracts ──
  rule: (
    <>
      <path className={duo} d="m12 2.5 8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z" />
      <path d="m12 2.5 8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6zM8.5 12h7" />
    </>
  ),
  check: (
    <>
      <rect className={duo} x="3.5" y="3.5" width="17" height="17" rx="3" />
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  goalTarget: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle className={duo} cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="5" />
      <circle className={fill} cx="12" cy="12" r="1.5" />
    </>
  ),

  // ── Assets ──
  image: (
    <>
      <path className={duo} d="m3 16 5-5 4 4 3-3 6 6v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="m3 16 5-5 4 4 3-3 6 6" />
      <circle cx="15.5" cy="8.5" r="1.5" />
    </>
  ),
  audio: (
    <>
      <path className={duo} d="M4 9h3.5L12 5v14l-4.5-4H4z" />
      <path d="M4 9h3.5L12 5v14l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
    </>
  ),

  // ── Class / instance / global ──
  tree: (
    <>
      <rect className={duo} x="3" y="3" width="7" height="5" rx="1" />
      <rect x="3" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="10" width="7" height="4.5" rx="1" />
      <rect x="14" y="17" width="7" height="4.5" rx="1" />
      <path d="M6.5 8v11.25H14M6.5 12.25H14" />
    </>
  ),
  classMark: (
    <>
      <path d="M12 2.5 21.5 12 12 21.5 2.5 12z" strokeDasharray="2.5 2.5" />
      <path className={fill} d="m12 8 4 4-4 4-4-4z" />
    </>
  ),
  instanceMark: (
    <>
      <path className={duo} d="M12 2.5 21.5 12 12 21.5 2.5 12z" />
      <path d="M12 2.5 21.5 12 12 21.5 2.5 12z" />
      <path className={fill} d="m12 8 4 4-4 4-4-4z" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18M4.5 7.5h15M4.5 16.5h15" />
    </>
  ),

  // ── Node kinds ──
  // A folder: holds other nodes.
  directory: (
    <>
      <path className={duo} d="M3 9h18v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
      <path d="M3 18.5V6a1.5 1.5 0 0 1 1.5-1.5h4.4l2.1 2.5h8.5A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5zM3 10h18" />
    </>
  ),
  // The same folder, open: the front flap tips forward to show it holds things.
  // Rows that are expanded use `<name>Open` when a glyph has one (KindIcon).
  directoryOpen: (
    <>
      <path className={duo} d="M3 18.5 6 11.2A1.5 1.5 0 0 1 7.4 10.2h14.1a1 1 0 0 1 .95 1.3L19.9 19a1.5 1.5 0 0 1-1.4 1H4.5A1.5 1.5 0 0 1 3 18.5z" />
      <path d="M3 18.5V6a1.5 1.5 0 0 1 1.5-1.5h4.4l2.1 2.5h7.5A1.5 1.5 0 0 1 20 8.5v1.7M3 18.5 6 11.2A1.5 1.5 0 0 1 7.4 10.2h14.1a1 1 0 0 1 .95 1.3L19.9 19a1.5 1.5 0 0 1-1.4 1H4.5A1.5 1.5 0 0 1 3 18.5z" />
    </>
  ),
  // Transform gizmo: x and y handles, a rotation arc, the pivot.
  node2d: (
    <>
      <path d="M6 18h14M17 15l3 3-3 3M6 18V4M3 7l3-3 3 3" />
      <path d="M6 11a7 7 0 0 1 7 7" strokeDasharray="1.5 2" />
      <circle className={fill} cx="6" cy="18" r="2" />
    </>
  ),
  // A level: an isometric ground slab with a mountain on it.
  stage: (
    <>
      <path className={top} d="m12 10 9 5-9 5-9-5z" />
      <path className={side} d="M21 15v2.5l-9 5V20z" />
      <path d="m12 10 9 5-9 5-9-5zM3 15v2.5l9 5 9-5V15M12 20v2.5" />
      <path className={duo} d="M7.5 15 11 6.5l3 5 1.5-2 3 5.5z" />
      <path d="M7.5 15 11 6.5l3 5 1.5-2 3 5.5" />
    </>
  ),
  // Camera: a box body with two reels on top and a lens hood on its side.
  camera: block(
    8.5,
    13,
    6.5,
    <>
      <circle cx="8.5" cy="5.5" r="2.5" />
      <circle cx="14" cy="4.5" r="2.5" />
      <path className={top} d={`M${[cam.at.R([0.2, 0.25]), cam.at.R([0.8, 0.25]), cam.at.R([0.8, 0.75]), cam.at.R([0.2, 0.75])].map(([x, y]) => `${r2(x + 2.6)} ${r2(y + 1.5)}`).join('L')}z`} />
      <path d={`M${[cam.at.R([0.2, 0.25]), cam.at.R([0.8, 0.25]), cam.at.R([0.8, 0.75]), cam.at.R([0.2, 0.75])].map(([x, y]) => `${r2(x + 2.6)} ${r2(y + 1.5)}`).join('L')}z${[cam.at.R([0.8, 0.25]), cam.at.R([0.8, 0.75])].map(([x, y]) => `M${r2(x)} ${r2(y)}l2.6 1.5`).join('')}`} />
    </>,
  ),
  // Tile terrain: an isometric block divided into tiles, one picked out.
  tilemap: (
    <>
      <path className={top} d="m12 4 9 5-9 5-9-5z" />
      <path className={side} d="M21 9v6l-9 5v-6z" />
      <path className={fill} d="m12 4 4.5 2.5L12 9 7.5 6.5z" />
      <path d="m12 4 9 5v6l-9 5-9-5V9zM3 9l9 5 9-5M12 14v6M7.5 6.5l9 5M16.5 6.5l-9 5M3 12l9 5 9-5" />
    </>
  ),
  // Sprite: an image card standing in isometric space, with its edge thickness.
  sprite: (
    <>
      <path className={top} d="m4 3 12 6.9v10L4 13z" />
      <path className={side} d="m16 9.9 2.5-1.45v10L16 19.9z" />
      <path d="m4 3 12 6.9v10L4 13zM4 3l2.5-1.45 12 6.9v10L16 19.9M16 9.9l2.5-1.45" />
      <path d="m5.5 12.9 3.5-3 2.5 3.9 1.5-.6 2 5.1" />
      <ellipse className={fill} cx="12.5" cy="9.9" rx="1.1" ry="1.3" />
    </>
  ),
  // Rigid body: a block with gravity pulling it down.
  body: block(2.5, 13, 7.5, <path d="M20.5 9.5v10M18 17l2.5 2.5L23 17" />),
  // The player: a block head with a face, and the "you" marker above.
  player: block(
    7,
    13,
    7.5,
    <>
      <path className={fill} d="M9.75 1.5h4.5L12 4z" />
      {dot(player.L, 0.14, 0.26, 0.28, 0.34)}
      {dot(player.L, 0.58, 0.26, 0.28, 0.34)}
    </>,
  ),
  // An enemy: a horned block head, face on its front side.
  enemy: block(
    6,
    14,
    7,
    <>
      <path d="M6.5 9.25 4.5 3M17.5 9.25 19.5 3M7 16l3.5 2" />
      <path className={fill} d="m6.5 11 2.25 1.3v1.6L6.5 12.6zM9.75 12.9 12 14.2v1.6l-2.25-1.3z" />
    </>,
  ),
  // A coin seen at an angle: face, edge thickness, inner ring.
  collectible: (
    <>
      <path className={side} d="M11 4h2a6 8 0 0 1 0 16h-2z" />
      <ellipse className={top} cx="11" cy="12" rx="6" ry="8" />
      <ellipse cx="11" cy="12" rx="6" ry="8" />
      <path d="M11 4h2a6 8 0 0 1 0 16h-2" />
      <ellipse cx="11" cy="12" rx="2.75" ry="4" />
    </>
  ),
  // A flag waving on its pole, planted in a base.
  goal: (
    <>
      {block(16.5, 9, 2)}
      <path className={top} d="M12 4c3-1.5 5.5 1 9-.5v7c-3.5 1.5-6-1-9 .5z" />
      <path d="M12 19V2.5M12 4c3-1.5 5.5 1 9-.5v7c-3.5 1.5-6-1-9 .5" />
    </>
  ),
  // A trigger volume: a dashed wireframe box with a sensor in the middle.
  area: (
    <>
      <path className={top} d="m12 3 8 4.5-8 4.5-8-4.5z" />
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5 12 12l8-4.5M12 12v9" strokeDasharray="2 2" />
      <circle className={fill} cx="12" cy="12" r="1.75" />
    </>
  ),
  // A keycap.
  keyboard: block(4, 16, 5.5, <path d="m10 8.5 2-1 2 1" />),
  // A mouse: a low block, its left button pressed, the cord out the back.
  mouse: block(
    7,
    12,
    6,
    <>
      <path className={fill} d={mouse.T([0.5, 0.5], [0.5, 1], [1, 1])} />
      <path d={`M${mouse.at.T([1, 0.5]).join(' ')}L${mouse.at.T([0.5, 0.5]).join(' ')}L${mouse.at.T([0.5, 1]).join(' ')}M${mouse.at.T([0.5, 0.5]).join(' ')}L${mouse.at.T([1, 1]).join(' ')}M12 7c0-2 1.5-3 3.5-4.5`} />
    </>,
  ),

  // ── Library ─────────────────────────────────────────────────────────────
  // Books on a shelf, one leaning.
  library: (
    <>
      <rect className={duo} x="3" y="4" width="4" height="16" rx="1" />
      <rect x="3" y="4" width="4" height="16" rx="1" />
      <rect x="8.5" y="6" width="4" height="14" rx="1" />
      <path d="m14.5 6.5 3.5-1 4 14-3.5 1zM2 21h20" />
    </>
  ),
  // An arrow in flight, lying along the isometric axis: shaded head, fletching, trail.
  projectile: (
    <>
      <path className={top} d="M19.5 9.14 14.91 9.23 16 11.14z" />
      <path className={side} d="M19.5 9.14 16 11.14l1.09 1.91z" />
      <path d="M19.5 9.14 14.91 9.23l2.18 3.82zM16 11.14 4 18M6.2 16.7l-1.1-1.9M6.2 16.7l1.1 1.9M4.6 17.6l-1.1-1.9M4.6 17.6l1.1 1.9" />
      <path d="M2 12.5l4-2.3M7 21.5l4-2.3" strokeDasharray="1.5 2" />
    </>
  ),
  // Spikes: two shaded pyramids standing on a slab.
  hazard: (
    <>
      {block(11.5, 16, 2.5)}
      <path className={top} d="M8.5 6.07 5.5 16.07l3 1.71zM15.5 6.07l-3 10 3 1.71z" />
      <path className={side} d="M8.5 6.07v11.71l3-1.71zM15.5 6.07v11.71l3-1.71z" />
      <path d="M8.5 6.07 5.5 16.07l3 1.71 3-1.71zM8.5 6.07v11.71M15.5 6.07l-3 10 3 1.71 3-1.71zM15.5 6.07v11.71" />
    </>
  ),
  // A map pin standing on the ground.
  checkpoint: (
    <>
      <ellipse className={side} cx="12" cy="21" rx="4.5" ry="1.25" />
      <path className={duo} d="M12 20s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" />
      <path d="M12 20s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" />
      <circle className={fill} cx="12" cy="9" r="2.5" />
    </>
  ),
  // A portal ring, seen at an angle, sending something out.
  spawner: (
    <>
      <ellipse className={top} cx="9" cy="12" rx="2.5" ry="5.5" />
      <ellipse cx="9" cy="12" rx="5" ry="9" />
      <ellipse cx="9" cy="12" rx="2.5" ry="5.5" />
      <path d="M14 12h7.5M19 9.5l2.5 2.5-2.5 2.5" />
    </>
  ),
  // A floating slab with travel arrows.
  platform: (
    <>
      <path className={top} d="m12 11 8 4-8 4-8-4z" />
      <path className={side} d="M20 15v2.5l-8 4V19z" />
      <path d="m12 11 8 4-8 4-8-4zM4 15v2.5l8 4 8-4V15M12 19v2.5M3 6.5h18M6 3.5l-3 3 3 3M18 3.5l3 3-3 3" />
    </>
  ),
  // A burst of particles.
  particles: (
    <>
      <circle className={fill} cx="12" cy="12" r="2.25" />
      <circle className={fill} cx="12" cy="3.5" r="1.25" />
      <circle className={fill} cx="12" cy="20.5" r="1.25" />
      <circle className={fill} cx="3.5" cy="12" r="1.25" />
      <circle className={fill} cx="20.5" cy="12" r="1.25" />
      <circle cx="6.25" cy="6.25" r="1.25" />
      <circle cx="17.75" cy="6.25" r="1.25" />
      <circle cx="6.25" cy="17.75" r="1.25" />
      <circle cx="17.75" cy="17.75" r="1.25" />
    </>
  ),
  // A speaker with sound waves.
  sound: (
    <>
      <path className={duo} d="M3 9h3.5L11 5v14l-4.5-4H3z" />
      <path d="M3 9h3.5L11 5v14l-4.5-4H3zM14.5 9.5a3.5 3.5 0 0 1 0 5M17 7a7 7 0 0 1 0 10M19.5 4.5a10.5 10.5 0 0 1 0 15" />
    </>
  ),
  // A T and a text caret.
  text: <path d="M4 6.5V4h12v2.5M10 4v16M7.5 20h5M19.5 11v9" />,

  // ── Bestiary: each enemy its own head ──
  // Goblin: a block head with long pointed ears, a scowl and fangs.
  goblinHead: block(
    8,
    12,
    7,
    <>
      <path className={top} d={`M${goblin.at.L([0.04, 0.1]).join(' ')}L3 6.5L${goblin.at.L([0.04, 0.55]).join(' ')}z`} />
      <path className={side} d={`M${goblin.at.R([0.96, 0.1]).join(' ')}L21 6.5L${goblin.at.R([0.96, 0.55]).join(' ')}z`} />
      <path d={`M${goblin.at.L([0.04, 0.1]).join(' ')}L3 6.5L${goblin.at.L([0.04, 0.55]).join(' ')}M${goblin.at.R([0.96, 0.1]).join(' ')}L21 6.5L${goblin.at.R([0.96, 0.55]).join(' ')}`} />
      {dot(goblin.L, 0.14, 0.26, 0.28, 0.28)}
      {dot(goblin.L, 0.58, 0.26, 0.28, 0.28)}
      <path className={fill} d={goblin.L([0.4, 0.68], [0.6, 0.68], [0.5, 0.9])} />
    </>,
  ),
  // Skeleton: a bone-white block skull, hollow eyes and teeth.
  skull: block(
    5,
    14,
    8.5,
    <>
      {dot(skull.L, 0.1, 0.18, 0.32, 0.38)}
      {dot(skull.L, 0.58, 0.18, 0.32, 0.38)}
      <path d={`${skull.open.L([0.36, 0.72], [0.36, 1])}${skull.open.L([0.64, 0.72], [0.64, 1])}`} />
    </>,
  ),
  // Bat: a small block body, ears up, wings spread.
  batWings: block(
    8,
    9,
    6,
    <>
      <path className={top} d="M7.5 11.2 1.5 8.5l1 4.5 1.5-.8 1 3.3 1.3-1.1 1.2 1.9z" />
      <path className={side} d="m16.5 11.2 6-2.7-1 4.5-1.5-.8-1 3.3-1.3-1.1-1.2 1.9z" />
      <path d="M7.5 11.2 1.5 8.5l1 4.5 1.5-.8 1 3.3 1.3-1.1 1.2 1.9M16.5 11.2l6-2.7-1 4.5-1.5-.8-1 3.3-1.3-1.1-1.2 1.9M8.6 9.9 8.5 5.5l2.5 3.1M15.4 9.9l.1-4.4L13 8.6" />
      {dot(bat.L, 0.1, 0.28, 0.32, 0.32)}
      {dot(bat.L, 0.58, 0.28, 0.32, 0.32)}
    </>,
  ),
  // Ghost: a block with a ragged hem, drifting.
  ghostSheet: (
    <>
      <path className={top} d={ghost.T([0, 0], [1, 0], [1, 1], [0, 1])} />
      <path className={side} d={ghost.R([0, 0], [1, 0], [1, 1], [0.75, 0.86], [0.5, 1], [0.25, 0.86], [0, 1])} />
      <path d={`${ghost.T([0, 0], [1, 0], [1, 1], [0, 1])}${ghost.L([0, 0], [1, 0], [1, 1], [0.75, 0.86], [0.5, 1], [0.25, 0.86], [0, 1])}${ghost.R([0, 0], [1, 0], [1, 1], [0.75, 0.86], [0.5, 1], [0.25, 0.86], [0, 1])}`} />
      {dot(ghost.L, 0.14, 0.22, 0.28, 0.36)}
      {dot(ghost.L, 0.58, 0.22, 0.28, 0.36)}
    </>
  ),

  // Mushroom: a spotted slab cap on a stubby stem.
  mushroomCap: (
    <>
      <path className={side} d="M12 17.78 15.5 15.78V20L12 22z" />
      <path d="M8.5 15.78V20l3.5 2 3.5-2v-4.22M12 17.78V22" />
      {block(4, 18, 3.5)}
      <ellipse className={fill} cx={shroom.at.T([0.3, 0.3])[0]} cy={shroom.at.T([0.3, 0.3])[1]} rx="1.6" ry=".9" />
      <ellipse className={fill} cx={shroom.at.T([0.7, 0.4])[0]} cy={shroom.at.T([0.7, 0.4])[1]} rx="1.2" ry=".7" />
      <ellipse className={fill} cx={shroom.at.T([0.35, 0.75])[0]} cy={shroom.at.T([0.35, 0.75])[1]} rx="1.2" ry=".7" />
    </>
  ),
  // Spider: a block body on its legs, hanging from a thread.
  spiderBody: block(
    6.5,
    10,
    6,
    <>
      <path d="M7 11 4 8.5l-2 2M7 13H3.5l-2 3M7.6 15.6 5 18.5l-1 3M17 11l3-2.5 2 2M17 13h3.5l2 3M16.4 15.6l2.6 2.9 1 3M12 6.5V2" />
      {dot(spider.L, 0.12, 0.28, 0.3, 0.3)}
      {dot(spider.L, 0.58, 0.28, 0.3, 0.3)}
    </>,
  ),

  // ── Treasure ──
  // Heart: a life.
  heart: (
    <>
      <path className={duo} d="M12 20s-8-4.8-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.2 12 20 12 20z" />
      <path d="M12 20s-8-4.8-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.2 12 20 12 20z" />
      <path d="M7.5 9.5a2 2 0 0 1 1.5-1.75" />
    </>
  ),
  // Potion: a round flask, half full.
  potion: (
    <>
      <path className={duo} d="M5.6 14h12.8a6.5 6.5 0 0 1-12.8 0z" />
      <path d="M10 3h4M10.5 3v5.2a6.5 6.5 0 1 0 3 0V3M5.6 14h12.8" />
      <circle className={fill} cx="10" cy="17" r=".9" />
    </>
  ),
  // Key: a ring bow and a toothed bit.
  key: (
    <>
      <circle className={duo} cx="7" cy="12" r="4" />
      <circle cx="7" cy="12" r="4" />
      <path d="M11 12h10.5M17.5 12v3.5M20.5 12v2.5" />
    </>
  ),
  // Gem: a brilliant cut, lit table and shaded pavilion.
  gem: (
    <>
      <path className={top} d="M7 4h10l4 5H3z" />
      <path className={side} d="M12 21 16 9h5z" />
      <path d="M7 4h10l4 5-9 12L3 9zM3 9h18M9.5 4 8 9l4 12 4-12-1.5-5" />
    </>
  ),
  // Chest: a box with a lid seam and a lock on its front.
  chest: block(
    5,
    16,
    8.5,
    <>
      <path d={`${chest.open.L([0, 0.36], [1, 0.36])}${chest.open.R([0, 0.36], [1, 0.36])}`} />
      {dot(chest.L, 0.4, 0.24, 0.22, 0.34)}
    </>,
  ),

  // ── Possessions ──
  // Backpack: a tall pack with a carry loop, a flap and a front pocket (Inventory).
  backpack: block(
    5,
    13,
    10,
    <>
      <path className={top} d={pack.L([0, 0], [1, 0], [1, 0.3], [0.5, 0.42], [0, 0.3])} />
      <path d={`${pack.open.L([0, 0.3], [0.5, 0.42], [1, 0.3])}${pack.L([0.2, 0.58], [0.8, 0.58], [0.8, 0.9], [0.2, 0.9])}M10 6.1V3.5h4v2.6`} />
    </>,
  ),
  // Star: a faceted power-up star, lit on its left facets.
  star: (
    <>
      <path className={duo} d="M12 3.4l2.35 5.96 6.4.4-4.95 4.08 1.61 6.2L12 16.6l-5.41 3.44 1.61-6.2-4.95-4.08 6.4-.4z" />
      <path className={top} d="M12 12.6 12 3.4 9.65 9.36zM12 12.6 3.25 9.76 8.2 13.84zM12 12.6 20.75 9.76 14.35 9.36z" />
      <path className={side} d="M12 12.6 17.41 20.04 12 16.6zM12 12.6 6.59 20.04 8.2 13.84z" />
      <path d="M12 3.4l2.35 5.96 6.4.4-4.95 4.08 1.61 6.2L12 16.6l-5.41 3.44 1.61-6.2-4.95-4.08 6.4-.4z" />
    </>
  ),
  // Sword: a blade with a lit and a shaded edge, crossguard and pommel.
  sword: (
    <>
      <path className={top} d="M20 4 16.5 4.8 8 13.3l1.35 1.35z" />
      <path className={side} d="M20 4 19.2 7.5 10.7 16l-1.35-1.35z" />
      <path d="M20 4 16.5 4.8 8 13.3l2.7 2.7 8.5-8.5zM6 12l6 6M8.6 15.4 5 19" />
      <circle className={fill} cx="4.4" cy="19.6" r="1.1" />
    </>
  ),
  // Crossed swords (Weapon).
  swords: (
    <>
      <path className={duo} d="M4 4h3l9 9-3 3-9-9z" />
      <path d="M4 4h3l9 9-3 3-9-9zM20 4h-3l-9 9 3 3 9-9zM12.5 17.5l5-5M11.5 17.5l-5-5M16 16l3 3M8 16l-3 3" />
      <circle className={fill} cx="19.8" cy="19.8" r="1.1" />
      <circle className={fill} cx="4.2" cy="19.8" r="1.1" />
    </>
  ),
  // Bow: a drawn bow with its string and a nocked arrow.
  bow: (
    <>
      <path className={duo} d="M5 4Q20 4 20 19z" />
      <path d="M5 4Q20 4 20 19M5 4l15 15" />
      <path d="M4 20 17.5 6.5M17.5 6.5H14M17.5 6.5V10M4 20l1.5-3M4 20l3-1.5" />
    </>
  ),

  // ── System ──
  // Gamepad: a controller with a lit top, d-pad and two buttons (Game).
  gamepad: (
    <>
      <path className={duo} d="M7.5 7h9a5 5 0 0 1 4.9 4l.9 4.6a2.6 2.6 0 0 1-4.6 2.1L15.5 15h-7l-2.2 2.7a2.6 2.6 0 0 1-4.6-2.1l.9-4.6A5 5 0 0 1 7.5 7z" />
      <path className={top} d="M7.5 7h9a5 5 0 0 1 4.6 3H2.9a5 5 0 0 1 4.6-3z" />
      <path d="M7.5 7h9a5 5 0 0 1 4.9 4l.9 4.6a2.6 2.6 0 0 1-4.6 2.1L15.5 15h-7l-2.2 2.7a2.6 2.6 0 0 1-4.6-2.1l.9-4.6A5 5 0 0 1 7.5 7zM7.5 10.5v3M6 12h3" />
      <circle className={fill} cx="15.5" cy="11" r="1" />
      <circle className={fill} cx="17.5" cy="13" r="1" />
    </>
  ),
  // Save: a floppy disk with a shutter and a label.
  save: (
    <>
      <path className={duo} d="M4 4h12.5L20 7.5V20H4z" />
      <path className={top} d="M7.5 4h8v5h-8z" />
      <path d="M4 4h12.5L20 7.5V20H4zM7.5 4v5h8V4M13 5.5v2M7 20v-6h10v6" />
    </>
  ),

  // ── Power-ups & tools ──
  // Fire flower: a flame rising from a cup of petals, on a leafy stem.
  fireFlower: (
    <>
      <path className={top} d="M12 2.5c2.2 2.4 3.4 4.2 3.4 6.2a3.4 3.4 0 0 1-6.8 0c0-1.2.6-2.2 1.3-2.8.2 1 .8 1.7 1.5 1.9-.2-2 .1-3.7.6-5.3z" />
      <path className={side} d="M6.5 10.5c.3 3.8 2.6 6 5.5 6s5.2-2.2 5.5-6c-1.6 1.3-3.4 1.8-5.5 1.8s-3.9-.5-5.5-1.8z" />
      <path d="M12 2.5c2.2 2.4 3.4 4.2 3.4 6.2a3.4 3.4 0 0 1-6.8 0c0-1.2.6-2.2 1.3-2.8.2 1 .8 1.7 1.5 1.9-.2-2 .1-3.7.6-5.3zM6.5 10.5c.3 3.8 2.6 6 5.5 6s5.2-2.2 5.5-6c-1.6 1.3-3.4 1.8-5.5 1.8s-3.9-.5-5.5-1.8zM12 16.5v5.5" />
      <path className={duo} d="M12 20.5c-1.6-2.1-3.7-2.7-5.5-2.2.9 1.9 3 2.7 5.5 2.2zM12 19.5c1.6-1.9 3.5-2.4 5.2-2-.9 1.7-2.8 2.4-5.2 2z" />
      <path d="M12 20.5c-1.6-2.1-3.7-2.7-5.5-2.2.9 1.9 3 2.7 5.5 2.2zM12 19.5c1.6-1.9 3.5-2.4 5.2-2-.9 1.7-2.8 2.4-5.2 2z" />
    </>
  ),
  // Ice staff: a faceted crystal, lit and shaded halves, on a diagonal staff with frost glints.
  iceStaff: (
    <>
      <path className={top} d="M16 2 12.5 7 16 8.6z" />
      <path className={side} d="M16 2l3.5 5L16 8.6z" />
      <path className={duo} d="M12.5 7 16 8.6l3.5-1.6L16 12.5z" />
      <path d="M16 2l3.5 5-3.5 5.5L12.5 7zM12.5 7 16 8.6l3.5-1.6M16 2v6.6M14.2 11.3 4 21.5M12.3 13.2l1.5 1.5M6.6 18.9l1.5 1.5" />
      <path d="M5.5 4.5v3M4 6h3M20.5 14v2.4M19.3 15.2h2.4" />
    </>
  ),
  // Umbrella: an open canopy, its left panels lit, a scalloped hem and a crook handle.
  umbrella: (
    <>
      <path className={top} d="M12 4.5c-4.5 0-8.2 3.2-9 7.5 1-1 2-1 3 0 1-1 2-1 3 0 1-1 2-1 3 0 .1-2.9-.3-5.4 0-7.5z" />
      <path className={side} d="M12 4.5c4.5 0 8.2 3.2 9 7.5-1-1-2-1-3 0-1-1-2-1-3 0-1-1-2-1-3 0z" />
      <path d="M12 4.5c-4.5 0-8.2 3.2-9 7.5 1-1 2-1 3 0 1-1 2-1 3 0 1-1 2-1 3 0 1-1 2-1 3 0 1-1 2-1 3 0 1-1 2-1 3 0-.8-4.3-4.5-7.5-9-7.5zM12 4.5c-1.8 1.8-3 4.3-3 7.5M12 4.5c1.8 1.8 3 4.3 3 7.5M12 4.5V2.5M12 12v7.5a2 2 0 0 1-4 0" />
    </>
  ),
  // Hammer: a long mallet head lying in isometric (lit top, shaded end), banded, on a haft.
  hammer: (
    <>
      <path className={top} d="m3 6 11 6.29 4-2.29L7 3.71z" />
      <path className={side} d="m14 12.29 4-2.29v5l-4 2.29z" />
      <path d="m3 6 11 6.29 4-2.29L7 3.71zM3 6v5l11 6.29 4-2.29v-5M14 12.29v5M5.5 7.43v5M11.5 10.86v5M9.5 5.14l-4 2.29M15.5 8.57l-4 2.29M10.5 15.29V22" />
      <path className={fill} stroke="none" d="M9.75 18.5h1.5v3.5h-1.5z" />
    </>
  ),
  // ── More characters ──
  // Knight: a helmet block with a visor slit and a plume.
  knight: block(
    7,
    13,
    8,
    <>
      <path className={top} d="M12 7c0-3 2.5-5 6-5-1 2.5-2.8 4.2-6 5z" />
      <path d="M12 7c0-3 2.5-5 6-5-1 2.5-2.8 4.2-6 5" />
      <path d={`${knight.open.L([0.08, 0.36], [0.92, 0.36])}${knight.open.L([0.5, 0.36], [0.5, 0.8])}`} />
    </>,
  ),
  // Wizard: a block head under a tall pointed hat.
  wizard: (
    <>
      {block(10, 12, 6.5)}
      <path className={top} d="M13.5 1.5 7.5 12.2h6z" />
      <path className={side} d="M13.5 1.5v10.7h3z" />
      <path d="M13.5 1.5 7.5 12.2M13.5 1.5l3 10.7M13.5 1.5v10.7" />
      {dot(wizard.L, 0.14, 0.34, 0.28, 0.32)}
      {dot(wizard.L, 0.58, 0.34, 0.28, 0.32)}
    </>
  ),
  // King: a block head wearing a crown.
  king: block(
    9.5,
    13,
    7,
    <>
      <path className={top} d="M5.5 13.2V7.5l2.5 2.2 2-4.2 2 3.2 2-3.2 2 4.2 2.5-2.2v5.7L12 9.5z" />
      <path d="M5.5 13.2V7.5l2.5 2.2 2-4.2 2 3.2 2-3.2 2 4.2 2.5-2.2v5.7" />
      {dot(king.L, 0.14, 0.34, 0.28, 0.3)}
      {dot(king.L, 0.58, 0.34, 0.28, 0.3)}
    </>,
  ),
  // Frog: a squat block with eyes bulging on top and a wide mouth.
  frog: block(
    9,
    14,
    6,
    <>
      <circle className={top} cx="8" cy="8.5" r="2.2" />
      <circle className={top} cx="14.5" cy="7.5" r="2.2" />
      <circle cx="8" cy="8.5" r="2.2" />
      <circle cx="14.5" cy="7.5" r="2.2" />
      <circle className={fill} stroke="none" cx="8" cy="8.5" r=".9" />
      <circle className={fill} stroke="none" cx="14.5" cy="7.5" r=".9" />
      <path d={frog.open.L([0.1, 0.55], [0.5, 0.72], [0.92, 0.55])} />
    </>,
  ),
  // Fish: a body with a lit back, a tail and an eye.
  fish: (
    <>
      <path className={top} d="M3 12c3-4.5 8.5-5.5 12.5-2l5-3.5V12z" />
      <path className={duo} d="M3 12c3 4.5 8.5 5.5 12.5 2l5 3.5V12z" />
      <path d="M3 12c3-4.5 8.5-5.5 12.5-2l5-3.5v11L15.5 14C11.5 17.5 6 16.5 3 12zM11.5 9c1 2 1 4 0 6" />
      <circle className={fill} stroke="none" cx="7" cy="11" r="1.1" />
    </>
  ),
  // Slime: a glossy mound with eyes, sitting on its shadow.
  slimeBlob: (
    <>
      <ellipse className={side} cx="12" cy="19" rx="8.5" ry="2.2" />
      <path className={top} d="M3.5 18c0-6 3.8-11 8.5-11s8.5 5 8.5 11c-2.3 1.4-5.3 2-8.5 2s-6.2-.6-8.5-2z" />
      <path d="M3.5 18c0-6 3.8-11 8.5-11s8.5 5 8.5 11c-2.3 1.4-5.3 2-8.5 2s-6.2-.6-8.5-2zM7 11.5a5 5 0 0 1 2.5-2.5" />
      <path className={fill} stroke="none" d="M9 13h1.8v2.6H9zM13.2 13H15v2.6h-1.8z" />
    </>
  ),

  // ── More treasure ──
  // Coin stack: three discs, the top one lit.
  coinStack: (
    <>
      <path className={side} d="M5 16.5V19a7 3.5 0 0 0 14 0v-2.5M5 13v2.5a7 3.5 0 0 0 14 0V13M5 9.5V12a7 3.5 0 0 0 14 0V9.5" />
      <ellipse className={top} cx="12" cy="9.5" rx="7" ry="3.5" />
      <ellipse cx="12" cy="9.5" rx="7" ry="3.5" />
      <path d="M5 9.5V19a7 3.5 0 0 0 14 0V9.5M5 13a7 3.5 0 0 0 14 0M5 16.5a7 3.5 0 0 0 14 0" />
    </>
  ),
  // Crown: five points on a band, jewels set in it.
  crown: (
    <>
      <path className={top} d="M4 8.5 7.5 12 12 5l4.5 7L20 8.5 18.5 19h-13z" />
      <path d="M4 8.5 7.5 12 12 5l4.5 7L20 8.5 18.5 19h-13zM5.2 16h13.6" />
      <circle className={fill} stroke="none" cx="12" cy="13.5" r="1.3" />
      <circle className={fill} stroke="none" cx="8" cy="14.2" r=".9" />
      <circle className={fill} stroke="none" cx="16" cy="14.2" r=".9" />
    </>
  ),
  // Ring: a band seen at an angle, a cut stone on top.
  ring: (
    <>
      <path className={top} d="M12 3.5 14.5 6.5 12 9.5z" />
      <path className={side} d="M12 3.5 9.5 6.5 12 9.5z" />
      <path d="M12 3.5l2.5 3-2.5 3-2.5-3zM12 3.5v6" />
      <ellipse cx="12" cy="15" rx="7" ry="5" />
      <ellipse className={duo} cx="12" cy="15" rx="7" ry="5" />
      <ellipse cx="12" cy="15.6" rx="4.3" ry="2.8" />
    </>
  ),
  // Money bag: a tied sack with a coin mark.
  moneyBag: (
    <>
      <path className={duo} d="M9 3h6l-1.5 3.5c3.5 1.5 6 5 6 9 0 3.5-3.5 5.5-7.5 5.5s-7.5-2-7.5-5.5c0-4 2.5-7.5 6-9z" />
      <path d="M9 3h6l-1.5 3.5c3.5 1.5 6 5 6 9 0 3.5-3.5 5.5-7.5 5.5s-7.5-2-7.5-5.5c0-4 2.5-7.5 6-9zM10.5 6.5h3" />
      <circle className={fill} stroke="none" cx="12" cy="14.5" r="2.6" />
    </>
  ),
  // Trophy: a cup with handles on a slab base.
  trophy: (
    <>
      {block(16, 9, 2)}
      <path className={top} d="M7 3.5h10v5a5 5 0 0 1-10 0z" />
      <path d="M7 3.5h10v5a5 5 0 0 1-10 0zM7 5.5H4.5a2.5 2.5 0 0 0 2.6 4M17 5.5h2.5a2.5 2.5 0 0 1-2.6 4M12 13.5v4.5" />
    </>
  ),
  // Scroll: a parchment rolled at both ends, a few lines of writing.
  scroll: (
    <>
      <path className={duo} d="M7 4h11a2 2 0 0 1 0 4h-1v11a2 2 0 0 1-2 2H6a2 2 0 0 1 0-4h1z" />
      <path d="M7 4h11a2 2 0 0 1 0 4h-1v11a2 2 0 0 1-2 2H6a2 2 0 0 1 0-4h1V4zM7 4a2 2 0 0 0-2 2M6 17h9a2 2 0 0 1 0 4M10 10h4M10 13h4" />
    </>
  ),

  // ── More power-ups ──
  // Lightning: a bolt, its left facets lit.
  bolt: (
    <>
      <path className={top} d="M13.5 2 5 13.5h6.5z" />
      <path className={side} d="M12.5 10.5H19L9.5 22z" />
      <path d="M13.5 2 5 13.5h6.5L9.5 22 19 10.5h-6.5z" />
    </>
  ),
  // Wings: a pair of feathered wings.
  wings: (
    <>
      <path className={top} d="M11 13C8.5 7 5 4.5 2 4.5c0 5.5 3 9.5 9 9.5z" />
      <path className={side} d="M13 13c2.5-6 6-8.5 9-8.5 0 5.5-3 9.5-9 9.5z" />
      <path d="M11 13C8.5 7 5 4.5 2 4.5c0 5.5 3 9.5 9 9.5zM13 13c2.5-6 6-8.5 9-8.5 0 5.5-3 9.5-9 9.5zM3 9l5 2M5 6.5l4 3.5M21 9l-5 2M19 6.5l-4 3.5M12 13v6" />
    </>
  ),
  // Speed boots: a boot with a winged heel and motion lines.
  boots: (
    <>
      <path className={top} d="M8 3h6v9l5.5 2.8V18H8z" />
      <path d="M8 3h6v9l5.5 2.8V18H8zM7 18h13.5v2.5H7zM8 7.5 4.5 6 5.5 9.5 8 9.5M1.5 12.5h4M2.5 15.5h3" />
    </>
  ),
  // Hourglass: time, sand running through.
  hourglass: (
    <>
      <path className={top} d="M8 4.5h8c0 3.5-4 5-4 7.5 0-2.5-4-4-4-7.5z" />
      <path className={fill} stroke="none" d="M9 19.5h6L12 16z" />
      <path d="M6 3h12M6 21h12M7.5 3c0 5 4.5 6 4.5 9s-4.5 4-4.5 9M16.5 3c0 5-4.5 6-4.5 9s4.5 4 4.5 9" />
    </>
  ),
  // Bubble shield: a sphere with a shine.
  bubble: (
    <>
      <circle className={duo} cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="9" />
      <path d="M7 9a6 6 0 0 1 4-3.5M6.5 12.5v.5" />
      <ellipse className={side} cx="12" cy="18.5" rx="5.5" ry="1.6" />
    </>
  ),
  // Feather: a quill feather (float, double jump).
  feather: (
    <>
      <path className={top} d="M19 3C11 4 6 10 6 18c6 0 11-5 13-15z" />
      <path d="M19 3C11 4 6 10 6 18c6 0 11-5 13-15zM19 3 4 21M10 13h4.5M12.5 9.5h4" />
    </>
  ),
  // Wand: a short rod with a star at its tip.
  wand: (
    <>
      <path className={top} d="m17 3 1 2.5 2.5 1-2.5 1L17 10l-1-2.5-2.5-1 2.5-1z" />
      <path d="m17 3 1 2.5 2.5 1-2.5 1L17 10l-1-2.5-2.5-1 2.5-1zM14.5 9.5 4 20M6 3.5v2M5 4.5h2M20.5 14v2M19.5 15h2" />
    </>
  ),

  // ── More weapons ──
  // Axe: a lit, curved blade on a haft.
  axe: (
    <>
      <path className={top} d="M13 4.5c3-2 6.5-1 8 1-2 1.2-3 3.4-3 6.5-2.5-1.2-5-4-5-7.5z" />
      <path d="M13 4.5c3-2 6.5-1 8 1-2 1.2-3 3.4-3 6.5-2.5-1.2-5-4-5-7.5zM15.5 8.5 4 20" />
    </>
  ),
  // Spear: a leaf head, a collar, a long shaft.
  spear: (
    <>
      <path className={top} d="M21 3 15.5 6 18 8.5z" />
      <path className={side} d="M21 3 18 8.5l-2.5-2.5z" />
      <path d="M21 3l-5.5 3L18 8.5zM14 8l2 2M16.7 7.3 3 21" />
    </>
  ),
  // Dagger: a short blade, guard and pommel.
  dagger: (
    <>
      <path className={top} d="m19.5 3.5 1 1-8 8-1-1z" />
      <path d="m19.5 3.5 1 1-8 8-2-2zM8 10l6 6M11 15 6.5 19.5" />
      <circle className={fill} cx="5.5" cy="20.5" r="1.2" />
    </>
  ),
  // Shield: a heater shield, its left half lit, a cross on it.
  shield: (
    <>
      <path className={top} d="M12 3 4 6v6c0 5 3.5 8 8 10z" />
      <path className={side} d="m12 3 8 3v6c0 5-3.5 8-8 10z" />
      <path d="m12 3 8 3v6c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6zM12 7v11M8 11h8" />
    </>
  ),
  // Bomb: a round bomb with a lit fuse.
  bomb: (
    <>
      <circle className={duo} cx="11" cy="14" r="7" />
      <circle cx="11" cy="14" r="7" />
      <path d="M7.5 12a4 4 0 0 1 3-3M15.5 9l2-2c1-1 2.5-.5 3 .5M21 2.5v2M20 3.5h2" />
    </>
  ),
  // Mace: a spiked ball on a handle.
  mace: (
    <>
      <circle className={top} cx="15.5" cy="8.5" r="4" />
      <circle cx="15.5" cy="8.5" r="4" />
      <path d="M12.7 11.3 4 20M15.5 2.5V4.5M21.5 8.5h-2M19.7 4.3l-1.4 1.4M19.7 12.7l-1.4-1.4M11.3 4.3l1.4 1.4" />
    </>
  ),
  // Shuriken: a four-point throwing star.
  shuriken: (
    <>
      <path className={top} d="M12 3 10 10 3 12l7 2 2 7z" />
      <path d="m12 3 2 7 7 2-7 2-2 7-2-7-7-2 7-2z" />
      <circle cx="12" cy="12" r="1.4" />
    </>
  ),
  // Cannon: a barrel on a wheel.
  cannon: (
    <>
      <path className={top} d="m3.5 12 12-6.5 2.5 5-12 6.5z" />
      <path d="m3.5 12 12-6.5 2.5 5-12 6.5zM15.5 5.5c1.6-.9 3 1.8 2.5 5" />
      <circle className={duo} cx="9" cy="17.5" r="3.5" />
      <circle cx="9" cy="17.5" r="3.5" />
      <path d="M4 21.5h16" />
    </>
  ),

  // ── More objects ──
  // Crate: a wooden block, braced with an X on its front and a diagonal on its side.
  crate: block(
    4,
    16,
    8,
    <path d={`${crate.open.L([0.12, 0.12], [0.88, 0.88])}${crate.open.L([0.12, 0.88], [0.88, 0.12])}${crate.open.R([0.12, 0.88], [0.88, 0.12])}`} />,
  ),
  // Door: a panel standing in isometric, its edge showing, a knob.
  door: (
    <>
      <path className={side} d="M14 12.1 16.5 10.7v10.6L14 22.7z" />
      <path className={duo} d="M5 7v10.6l9 5.1V12.1z" />
      <path d="M5 7l2.5-1.4 9 5.1-2.5 1.4zM5 7v10.6l9 5.1V12.1M16.5 10.7v10.6L14 22.7M7.5 10.5l4 2.3" />
      <circle className={fill} stroke="none" cx="12" cy="17" r="1" />
    </>
  ),
  // Ladder: two rails and rungs.
  ladder: <path d="M7 21 9.5 3M15 21l2.5-18M9 6.5h8M8.5 10h8M8 13.5h8M7.5 17h8" />,
  // Lever: a switch on a slab, thrown to one side.
  lever: (
    <>
      {block(14, 12, 3)}
      <path d="M12 17.4 16.5 6.5" />
      <circle className={fill} cx="17" cy="5.5" r="1.8" />
    </>
  ),
  // Pressure plate: a raised button on a slab.
  pressButton: (
    <>
      {block(11.5, 16, 2.5)}
      <path className={top} d="M12 13.3c2.2 0 4 .9 4 2.1s-1.8 2.1-4 2.1-4-.9-4-2.1 1.8-2.1 4-2.1z" />
      <path d="M8 13.4v2.2c0 1.2 1.8 2.1 4 2.1s4-.9 4-2.1v-2.2M12 11.3c2.2 0 4 .9 4 2.1s-1.8 2.1-4 2.1-4-.9-4-2.1 1.8-2.1 4-2.1z" />
    </>
  ),
  // Teleporter: a pad on a slab, beams rising.
  teleporter: (
    <>
      {block(13, 16, 2.5)}
      <path d="M7 14V5M12 16V2.5M17 14V5" strokeDasharray="2 2" />
    </>
  ),
  // Bell: a bell with a clapper (alarms, checkpoints).
  bell: (
    <>
      <path className={top} d="M12 4.5c-3.5 0-6 2.5-6 7v4L4 18h8z" />
      <path className={side} d="M12 4.5c3.5 0 6 2.5 6 7v4l2 2.5h-8z" />
      <path d="M12 4.5c-3.5 0-6 2.5-6 7v4L4 18h16l-2-2.5v-4c0-4.5-2.5-7-6-7zM12 2.5v2M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  // Bridge: an arched span of planks.
  bridge: (
    <>
      <path className={top} d="M2 13c6-4 14-4 20 0v3c-6-4-14-4-20 0z" />
      <path d="M2 13c6-4 14-4 20 0M2 16c6-4 14-4 20 0M2 13v8M22 13v8M7 11v3M12 10v3M17 11v3" />
    </>
  ),

  // ── Nature & props ──
  // Pine tree: two tiers, lit left, on a short trunk.
  pine: (
    <>
      <path className={top} d="M12 2.5 5.5 11h3l-4 5.5H12z" />
      <path className={side} d="M12 2.5 18.5 11h-3l4 5.5H12z" />
      <path d="M12 2.5 18.5 11h-3l4 5.5h-15l4-5.5h-3zM12 2.5v14M11 16.5v5h2v-5" />
    </>
  ),
  // Rock: a faceted boulder, its top facet lit.
  rock: (
    <>
      <path className={top} d="M6 10l5-4 6 1-6 6z" />
      <path className={side} d="m17 7 3 6-1 5-8-5z" />
      <path d="M4 18 6 10l5-4 6 1 3 6-1 5zM6 10l5 3 6-6M11 13l8 5M11 13l-2 5" />
    </>
  ),
  // Bush: a leafy clump on the ground.
  bush: (
    <>
      <path className={top} d="M4 18a3.5 3.5 0 0 1 1.5-6.5A4.5 4.5 0 0 1 14 9.5" />
      <path className={duo} d="M4 18a3.5 3.5 0 0 1 1.5-6.5 4.5 4.5 0 0 1 8.5-2 3.5 3.5 0 0 1 5.5 4A3 3 0 0 1 20 18z" />
      <path d="M4 18a3.5 3.5 0 0 1 1.5-6.5 4.5 4.5 0 0 1 8.5-2 3.5 3.5 0 0 1 5.5 4A3 3 0 0 1 20 18zM2 18h20" />
    </>
  ),
  // Cloud.
  cloud: (
    <>
      <path className={duo} d="M6.5 18a4 4 0 0 1-.6-8 6 6 0 0 1 11.6-1.5A4.8 4.8 0 0 1 17.5 18z" />
      <path d="M6.5 18a4 4 0 0 1-.6-8 6 6 0 0 1 11.6-1.5A4.8 4.8 0 0 1 17.5 18zM9 9.5a3.5 3.5 0 0 1 3-2" />
    </>
  ),
  // Sun: a disc and its rays.
  sun: (
    <>
      <circle className={top} cx="12" cy="12" r="4" />
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
    </>
  ),
  // Moon: a crescent and a star.
  moon: (
    <>
      <path className={top} d="M14 3a9 9 0 1 0 7 13.5A7.5 7.5 0 0 1 14 3z" />
      <path d="M14 3a9 9 0 1 0 7 13.5A7.5 7.5 0 0 1 14 3zM19 3.5v3M17.5 5h3" />
    </>
  ),
  // Campfire: crossed logs and a flame.
  campfire: (
    <>
      <path className={top} d="M12 3c2.2 2.4 3.4 4.2 3.4 6.2a3.4 3.4 0 0 1-6.8 0c0-1.2.6-2.2 1.3-2.8.2 1 .8 1.7 1.5 1.9-.2-2 .1-3.7.6-5.3z" />
      <path d="M12 3c2.2 2.4 3.4 4.2 3.4 6.2a3.4 3.4 0 0 1-6.8 0c0-1.2.6-2.2 1.3-2.8.2 1 .8 1.7 1.5 1.9-.2-2 .1-3.7.6-5.3zM4 20.5l15-5M5 15.5l15 5" />
    </>
  ),
  // Fence: pointed posts and two rails.
  fence: <path d="M5 21V6.5L6.5 4 8 6.5V21M12 21V6.5L13.5 4 15 6.5V21M16 21V6.5L17.5 4 19 6.5V21M3 10.5h18M3 16h18" />,
  // Lamp post: a lantern block glowing on a pole.
  lampPost: (
    <>
      {block(3, 7, 5)}
      <path d="M12 12.5V21M9 21h6M12 3V1.5" />
    </>
  ),
  // Vase: a round pot with a band.
  vase: (
    <>
      <path className={duo} d="M10 3h4v2c3 1 5 4 5 8 0 5-3 8-7 8s-7-3-7-8c0-4 2-7 5-8z" />
      <path className={top} d="M10 5c-3 1-5 4-5 8h7V5z" />
      <path d="M9 3h6M10 3v2c-3 1-5 4-5 8 0 5 3 8 7 8s7-3 7-8c0-4-2-7-5-8V3M5.5 11h13" />
    </>
  ),

  // ── More symbols ──
  // Map: a folded map with a route and an X.
  map: (
    <>
      <path className={top} d="m9 4 6 2v14l-6-2z" />
      <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" />
      <path d="M5 15l2-2.5 3 1.5 3-3" strokeDasharray="1.5 1.5" />
      <path d="M16.5 9l2 2M18.5 9l-2 2" />
    </>
  ),
  // Compass: a dial and a needle, the north half filled.
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path className={fill} d="M15.5 8.5 13 13l-2-2z" />
      <path d="m15.5 8.5-2.5 4.5-4.5 2.5L11 11z" />
    </>
  ),
  // Speech: a dialogue bubble with lines of text.
  speech: (
    <>
      <path className={duo} d="M4 4.5h16v10.5H11l-4.5 4v-4H4z" />
      <path d="M4 4.5h16v10.5H11l-4.5 4v-4H4zM7.5 8.5h9M7.5 11.5h6" />
    </>
  ),
  // Music: two beamed notes.
  music: (
    <>
      <path d="M9 18V6l11-2.5v12M9 9.5l11-2.5" />
      <ellipse className={fill} cx="6.5" cy="18" rx="2.5" ry="2" />
      <ellipse className={fill} cx="17.5" cy="15.5" rx="2.5" ry="2" />
    </>
  ),
  // ── Props ──
  // Torch: a flame in a sconce.
  torch: (
    <>
      <path className={duo} d="M12 3.5s4 3.2 4 6.3a4 4 0 0 1-8 0c0-1.6 1.2-2.6 1.2-2.6s.4 1.8 1.6 1.8c0-2.5 1.2-5.5 1.2-5.5z" />
      <path d="M12 3.5s4 3.2 4 6.3a4 4 0 0 1-8 0c0-1.6 1.2-2.6 1.2-2.6s.4 1.8 1.6 1.8c0-2.5 1.2-5.5 1.2-5.5zM8 14h8l-2 2.5h-4zM12 16.5v5" />
    </>
  ),
  // Barrel: a hooped cylinder, top face lit.
  barrel: (
    <>
      <ellipse className={top} cx="12" cy="5.5" rx="6" ry="2" />
      <path className={side} d="M15 7.3c1.6 4 1.6 9.4 0 13.4 1.8-.3 3-.9 3-1.7.8-3.4.8-6.6 0-10z" />
      <ellipse cx="12" cy="5.5" rx="6" ry="2" />
      <path d="M6 5.5c-.8 4.5-.8 9 0 13.5 0 1.1 2.7 2 6 2s6-.9 6-2c.8-4.5.8-9 0-13.5M5.4 10c1.6.8 3.9 1.2 6.6 1.2s5-.4 6.6-1.2M5.4 15c1.6.8 3.9 1.2 6.6 1.2s5-.4 6.6-1.2" />
    </>
  ),
  // Signpost: an arrow board with thickness, on a post.
  sign: (
    <>
      <path className={top} d="m4.5 5 11.5 6.57 1.2-.69L5.7 4.31z" />
      <path className={duo} d="m4.5 5 11.5 6.57 2.45 3.9L16 16.57 4.5 10z" />
      <path d="m4.5 5 11.5 6.57 2.45 3.9L16 16.57 4.5 10zM4.5 5l1.2-.69 11.5 6.57-1.2.69M17.2 10.88l2.45 3.9-1.2.69M10 13.14v8.36M7.5 20.1l2.5 1.4 2.5-1.4" />
    </>
  ),
  // Snowflake: the frost tileset.
  snowflake: <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5M3.5 10.6l3.4.9-.9-3.4M18 15.9l-.9-3.4 3.4.9M3.5 13.4l3.4-.9-.9 3.4M18 8.1l-.9 3.4 3.4-.9" />,

  // ── New-behavior templates ──
  // Blank: an empty contract sheet.
  tmplBlank: (
    <>
      <path className={duo} d="M6 3h8l4 4v14H6z" />
      <path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6" />
    </>
  ),
  // Hop: a block lifted off the ground, with its drop path and an up arrow.
  tmplHop: block(3, 10, 5, <path d="M3 21h14M19.5 11V4.5M17.5 6.5l2-2 2 2" />),
  // Chase: closing in on a target.
  tmplChase: (
    <>
      <circle className={duo} cx="18" cy="12" r="3.5" />
      <circle cx="18" cy="12" r="3.5" />
      <circle className={fill} cx="18" cy="12" r="1" />
      <path d="M3 12h9.5M9.5 9l3 3-3 3" />
      <path d="M3 7.5h4M3 16.5h4" strokeDasharray="1.5 2" />
    </>
  ),
  // Flee: running from a threat.
  tmplFlee: (
    <>
      <circle className={fill} cx="5.5" cy="12" r="2.5" />
      <path d="M9.5 7.5a6.5 6.5 0 0 1 0 9" strokeDasharray="1.5 2" />
      <path d="M12 12h9M18 9l3 3-3 3" />
    </>
  ),
  // Animate: onion-skinned frames, the current one playing.
  tmplAnimate: (
    <>
      <rect x="3" y="5" width="10" height="14" rx="1.5" strokeDasharray="2 2" />
      <rect className={duo} x="10" y="5" width="11" height="14" rx="1.5" />
      <rect x="10" y="5" width="11" height="14" rx="1.5" />
      <path className={fill} d="m14 9.5 4 2.5-4 2.5z" />
    </>
  ),
  // Pulse: a core with its grow and shrink outlines.
  tmplPulse: (
    <>
      <rect className={fill} x="9" y="9" width="6" height="6" rx="1" />
      <rect x="5.5" y="5.5" width="13" height="13" rx="2.5" />
      <rect x="2" y="2" width="20" height="20" rx="4" strokeDasharray="2 2.5" />
    </>
  ),

  // ── Blocks: an isometric block, with what makes each one special ──
  blockBase: block(4, 16, 8, <path d="M12 2v1M12 22.5v1" strokeDasharray="1 1.5" />),
  blockGround: block(4, 16, 8, <path d="M4 12.5l8 4.6 8-4.6" />),
  blockIce: block(4, 16, 8, <path d="M8.5 6.8 11 8.2M13 9.4l2.5 1.4M6.5 12.5l1.5.9M16 15l1.5-.9" />),
  blockSpike: block(
    10,
    16,
    5,
    <>
      <path className={top} d="M6.5 12.3 8 3l2 10.2zM13.5 13.5 15.5 4l1.5 8.6z" />
      <path d="M6.5 12.3 8 3l2 10.2M13.5 13.5 15.5 4l1.5 8.6" />
    </>,
  ),
  blockTreasure: block(4, 16, 8, <path className={fill} d="m8 12.3 1.8 2.9L8 18.1l-1.8-2.9z" />),
  blockSpent: block(
    4,
    16,
    8,
    <>
      <circle className={fill} cx="6" cy="12.5" r=".8" />
      <circle className={fill} cx="10" cy="14.8" r=".8" />
      <circle className={fill} cx="6" cy="17.3" r=".8" />
      <circle className={fill} cx="10" cy="19.6" r=".8" />
    </>,
  ),
  blockBrick: block(4, 16, 8, <path d="M4 11.4l8 4.6 8-4.6M4 14.1l8 4.6 8-4.6M8 13.1v2.7M6 14.7v2.6M10 18.4v2.4M16 13.1v2.7M18 14.7v2.6M14 18.4v2.4" />),
  blockSpring: (
    <>
      {block(2.5, 14, 1.5)}
      <path d="M8.5 11.5 15.5 13 8.5 14.5l7 1.5" />
      {block(15, 16, 2.5)}
    </>
  ),
  blockLedge: block(5, 18, 2.5, <path d="M12 22.5v-6M9.5 19 12 16.5l2.5 2.5" strokeDasharray="0" />),
};

export function hasVector(name: string): boolean {
  return name in VECTOR;
}
