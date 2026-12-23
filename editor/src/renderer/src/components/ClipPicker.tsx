// Clip picker for `clip` fields: one chip per clip on the node's sprite sheet,
// each with a live preview. Clips come from ANIMATIONS in pixelart.ts.

import { useEffect, useRef, useState } from 'react';
import { SPRITES, clipNames, clipOf } from './pixelart';
import { TextInput } from './fields';
import { requestUi } from './actions';
import { projectSprite } from '../model/art';

export function useClock(): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const loop = (now: number) => {
      setT(Math.max(0, (now - start) / 1000)); // rAF stamps can predate `start`
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return t;
}

/** One animated clip, drawn at integer scale. */
export function ClipPreview({ sheet, clip, t, size = 32 }: { sheet: string; clip: string; t: number; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const c = clipOf(sheet, clip);
  const frame = c ? (c.loop ? Math.floor(t * c.fps) % c.frames.length : Math.min(Math.floor(t * c.fps), c.frames.length - 1)) : 0;
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !c) return;
    const rows = c.frames[frame];
    const palette = projectSprite(sheet)?.palette ?? (SPRITES as Record<string, { palette: Record<string, string> }>)[sheet]?.palette ?? {};
    cv.width = rows[0].length;
    cv.height = rows.length;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, cv.width, cv.height);
    rows.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === '.') return;
        g.fillStyle = palette[ch] ?? '#ff00ff';
        g.fillRect(x, y, 1, 1);
      }),
    );
  }, [sheet, clip, frame, c]);
  // Keep the frame's shape: the longer side gets `size`.
  const rows = c?.frames[frame];
  const w = rows?.[0]?.length ?? 1;
  const h = rows?.length ?? 1;
  const k = size / Math.max(w, h);
  return <canvas ref={ref} className="clip-preview" style={{ width: w * k, height: h * k }} />;
}

export function ClipPicker({ sheet, value, onChange }: { sheet: string; value: string; onChange: (v: string) => void }) {
  const names = clipNames(sheet);
  const t = useClock();
  if (names.length === 0) {
    return <TextInput value={value} onChange={onChange} />;
  }
  const unknown = value && !names.includes(value);
  return (
    <div className="clip-picker">
      {names.map((n) => {
        const c = clipOf(sheet, n)!;
        return (
          <button
            key={n}
            className={`clip-chip ${n === value ? 'on' : ''}`}
            title={`${sheet}@${n} · ${c.frames.length} frames · ${c.fps} fps${c.loop ? ' · loop' : ''}`}
            onClick={() => onChange(n)}
          >
            <ClipPreview sheet={sheet} clip={n} t={t} />
            <span>{n}</span>
          </button>
        );
      })}
      {unknown && <span className="hint-note">“{value}” isn't on {sheet}; falls back to idle</span>}
      <button className="guide-link" onClick={() => requestUi('guide:animation')} title="Open the Guide's Animation page">
        How animation works
      </button>
    </div>
  );
}
