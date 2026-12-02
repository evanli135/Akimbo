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
  // Camera: a body with two reels and its view cone.
  camera: (
    <>
      <path className={top} d="m15 12 6.5-4v12L15 16z" />
      <rect className={duo} x="2" y="8.5" width="13" height="10" rx="2" />
      <rect x="2" y="8.5" width="13" height="10" rx="2" />
      <path d="m15 12 6.5-4v12L15 16" />
      <circle cx="5.5" cy="5" r="2.5" />
      <circle cx="11.5" cy="5" r="2.5" />
    </>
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
  // The player: a figure with the "you" marker above.
  player: (
    <>
      <path className={fill} d="M9.75 1.5h4.5L12 4z" />
      <circle className={duo} cx="12" cy="9" r="3.5" />
      <circle cx="12" cy="9" r="3.5" />
      <path className={duo} d="M5 21.5a7 7 0 0 1 14 0z" />
      <path d="M5 21.5a7 7 0 0 1 14 0" />
    </>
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
  // A flag waving on its pole.
  goal: (
    <>
      <path className={duo} d="M5 4c3-1.5 6 1.5 9 0s4-.5 5 0v8c-1-.5-2-1.5-5 0s-6-1.5-9 0z" />
      <path d="M5 21.5V3M5 4c3-1.5 6 1.5 9 0s4-.5 5 0v8c-1-.5-2-1.5-5 0s-6-1.5-9 0M3 21.5h4" />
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
  // A mouse with its left button pressed.
  mouse: (
    <>
      <path className={fill} d="M12 3a6 6 0 0 0-6 6h6z" />
      <rect x="6" y="3" width="12" height="18" rx="6" />
      <path d="M6 9h12M12 3v6" />
    </>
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
  // An arrow in flight.
  projectile: (
    <>
      <path d="M5 19 19 5M11 5h8v8M5 19v-4M5 19h4" />
      <path d="M3 12l3-3M12 21l3-3" strokeDasharray="1.5 2" />
    </>
  ),
  // Spikes: two shaded pyramids on a base.
  hazard: (
    <>
      <path className={top} d="M3 18 7.5 5 9.5 18zM12 18l4.5-13 2 13z" />
      <path className={side} d="M7.5 5 12 18H9.5zM16.5 5 21 18h-2.5z" />
      <path d="M3 18 7.5 5 12 18M12 18l4.5-13L21 18M7.5 5l2 13M16.5 5l2 13" />
      <rect x="2" y="18" width="20" height="3.5" rx="1" />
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
  // Goblin: long pointed ears.
  goblinHead: (
    <>
      <path className={duo} d="M7 8h10l1 6-3 5.5H9L6 14z" />
      <path d="M7 8h10l1 6-3 5.5H9L6 14zM7 9.5 1.5 6.5 6.5 13M17 9.5l5.5-3-5 6.5M10.5 16.5h3" />
      <circle className={fill} cx="9.75" cy="12" r="1" />
      <circle className={fill} cx="14.25" cy="12" r="1" />
    </>
  ),
  // Skeleton: a skull.
  skull: (
    <>
      <path className={duo} d="M12 3a7 7 0 0 0-7 7v3l2 2v3h10v-3l2-2v-3a7 7 0 0 0-7-7z" />
      <path d="M12 3a7 7 0 0 0-7 7v3l2 2v3h10v-3l2-2v-3a7 7 0 0 0-7-7zM10 18v3M14 18v3M8.5 21h7" />
      <circle className={fill} cx="9" cy="10.5" r="1.75" />
      <circle className={fill} cx="15" cy="10.5" r="1.75" />
    </>
  ),
  // Bat: spread wings.
  batWings: (
    <>
      <path className={duo} d="M12 9 10 7l-2.5 2.5-6-3 2 8 3.5-1.5 2.5 3L12 19l2.5-3 2.5-3 3.5 1.5 2-8-6 3L14 7z" />
      <path d="M12 9 10 7l-2.5 2.5-6-3 2 8 3.5-1.5 2.5 3L12 19l2.5-3 2.5-3 3.5 1.5 2-8-6 3L14 7zM10.5 7.5l-1-3M13.5 7.5l1-3" />
      <circle className={fill} cx="10.75" cy="11.5" r=".9" />
      <circle className={fill} cx="13.25" cy="11.5" r=".9" />
    </>
  ),
  // Ghost: a sheet with a wavy hem.
  ghostSheet: (
    <>
      <path className={duo} d="M5.5 21V11a6.5 6.5 0 0 1 13 0v10l-2.2-1.6-2.1 1.6-2.2-1.6-2.1 1.6-2.2-1.6z" />
      <path d="M5.5 21V11a6.5 6.5 0 0 1 13 0v10l-2.2-1.6-2.1 1.6-2.2-1.6-2.1 1.6-2.2-1.6z" />
      <circle className={fill} cx="9.75" cy="11.5" r="1.25" />
      <circle className={fill} cx="14.25" cy="11.5" r="1.25" />
    </>
  ),

  // Mushroom: a spotted cap on a stubby stem.
  mushroomCap: (
    <>
      <path className={duo} d="M3 13a9 8 0 0 1 18 0z" />
      <path d="M3 13a9 8 0 0 1 18 0zM8.5 13v5.5a2 2 0 0 0 2 2h3a2 2 0 0 0 2-2V13" />
      <circle className={fill} cx="9" cy="8.5" r="1.25" />
      <circle className={fill} cx="15" cy="9.5" r="1" />
      <circle className={fill} cx="12" cy="5.75" r=".9" />
    </>
  ),
  // Spider: a round body and four legs a side.
  spiderBody: (
    <>
      <ellipse className={duo} cx="12" cy="12.5" rx="4" ry="4.5" />
      <ellipse cx="12" cy="12.5" rx="4" ry="4.5" />
      <path d="M8.5 10 5 7.5 2.5 9M8 12.5H4l-2 2.5M8.5 15 5 17l-1 3M15.5 10 19 7.5l2.5 1.5M16 12.5h4l2 2.5M15.5 15l3.5 2 1 3M12 8V4" />
      <circle className={fill} cx="10.5" cy="12" r=".9" />
      <circle className={fill} cx="13.5" cy="12" r=".9" />
    </>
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
  // Chest: a box with a lit, domed lid and a lock.
  chest: (
    <>
      <path className={top} d="M3 10V8.5A3.5 3.5 0 0 1 6.5 5h11A3.5 3.5 0 0 1 21 8.5V10z" />
      <path className={duo} d="M3 10h18v9.5H3z" />
      <path d="M3 10V8.5A3.5 3.5 0 0 1 6.5 5h11A3.5 3.5 0 0 1 21 8.5V10M3 10h18v9.5H3zM7 5v14.5M17 5v14.5" />
      <rect className={fill} x="10.5" y="9" width="3" height="4" rx=".75" />
    </>
  ),

  // ── Possessions ──
  // Backpack: a pack with a lit flap and a front pocket (Inventory).
  backpack: (
    <>
      <path className={duo} d="M5 10a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v10H5z" />
      <path className={top} d="M5 10a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1.5H5z" />
      <path d="M9.5 5V3.5h5V5M5 10a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v10H5zM5 11.5h14M8.5 15h7v5H8.5zM12 11.5v2" />
    </>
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
  // Signpost: an arrow board on a post.
  sign: (
    <>
      <path className={duo} d="M4 5h13l3 3.25-3 3.25H4z" />
      <path d="M4 5h13l3 3.25-3 3.25H4zM10 11.5V21M10 5V3M7 21h6" />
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
