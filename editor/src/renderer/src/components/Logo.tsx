// The Akimbo mark in the top bar: the app icon's own pixels
// (src/shared/logo.ts), trimmed to what's painted, one CSS px per cell so it
// stays crisp on 1x and 2x screens.

import { memo } from 'react';
import { logoPixels } from '../../../shared/logo';

type Run = { x: number; y: number; w: number; fill: string };

const { runs, x0, y0, w, h } = (() => {
  const px = logoPixels();
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  px.forEach((row, y) => row.forEach((c, x) => {
    if (!c) return;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }));
  const out: Run[] = [];
  px.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      let end = x + 1;
      while (end < row.length && row[end] === row[x]) end++;
      if (row[x]) out.push({ x, y, w: end - x, fill: row[x]! });
      x = end;
    }
  });
  return { runs: out, x0: minX, y0: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
})();

export const Logo = memo(function Logo() {
  return (
    <svg className="logo" width={w} height={h} viewBox={`${x0} ${y0} ${w} ${h}`} shapeRendering="crispEdges" aria-hidden>
      {runs.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />)}
    </svg>
  );
});
