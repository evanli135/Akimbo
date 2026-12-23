// The Art Studio: draw or import the project's own sprites and animations (model/art.ts).
//
// Left: your sheets. Middle: the frame you're painting, with the clip's frames under it.
// Right: colours, clips (with a live preview) and PNG import. Every finished stroke or
// change is one edit in the project's undo history; the stage updates as you draw.

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import type { EditorAction } from '../model/store';
import type { Project } from '../model/types';
import {
  MAX_COLORS,
  MAX_SIZE,
  MIN_SIZE,
  blankRows,
  cleanSheetName,
  fill,
  flipX,
  newSheet,
  nextKey,
  resize,
  setPixel,
  shift,
  sliceImage,
  type ArtSheet,
} from '../model/art';
import { SPRITES } from './pixelart';
import { ClipPreview } from './ClipPicker';
import { Icon } from './icons';
import { requestUi } from './actions';

type Tool = 'pencil' | 'eraser' | 'fill' | 'picker';
/** What's on the canvas: the still picture, or one frame of a clip. */
type Target = { clip: null } | { clip: string; frame: number };

const TOOLS: { id: Tool; label: string; key: string; icon: string }[] = [
  { id: 'pencil', label: 'Pencil', key: 'b', icon: 'brush' },
  { id: 'eraser', label: 'Eraser (or right-click)', key: 'e', icon: 'x' },
  { id: 'fill', label: 'Fill', key: 'g', icon: 'bucket' },
  { id: 'picker', label: 'Pick colour', key: 'i', icon: 'eye' },
];
const COMMON_CLIPS = ['idle', 'run', 'walk', 'jump', 'fall', 'attack', 'hurt'];
const SIZES: [number, number][] = [[16, 16], [16, 24], [16, 32], [24, 24], [32, 32]];

function framesOf(sheet: ArtSheet, t: Target): string[] {
  if (t.clip === null) return sheet.rows;
  return sheet.clips[t.clip]?.frames[t.frame] ?? sheet.rows;
}

function withFrame(sheet: ArtSheet, t: Target, rows: string[]): ArtSheet {
  if (t.clip === null) return { ...sheet, rows };
  const c = sheet.clips[t.clip];
  if (!c) return sheet;
  const frames = c.frames.slice();
  frames[t.frame] = rows;
  return { ...sheet, clips: { ...sheet.clips, [t.clip]: { ...c, frames } } };
}

/** Every pixel on the line from a to b (so fast strokes leave no gaps). */
function line(a: [number, number], b: [number, number]): [number, number][] {
  const out: [number, number][] = [];
  let [x0, y0] = a;
  const [x1, y1] = b;
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) return out;
    const e2 = 2 * err;
    if (e2 >= dy) [err, x0] = [err + dy, x0 + sx];
    if (e2 <= dx) [err, y0] = [err + dx, y0 + sy];
  }
}

function drawRows(g: CanvasRenderingContext2D, rows: string[], palette: Record<string, string>, z: number, alpha = 1) {
  g.globalAlpha = alpha;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      g.fillStyle = palette[ch] ?? '#ff00ff';
      g.fillRect(x * z, y * z, z, z);
    }),
  );
  g.globalAlpha = 1;
}

/** A small still of one frame. */
function Thumb({ rows, palette, size = 40 }: { rows: string[]; palette: Record<string, string>; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    cv.width = rows[0]?.length ?? 1;
    cv.height = rows.length;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, cv.width, cv.height);
    drawRows(g, rows, palette, 1);
  }, [rows, palette]);
  const w = rows[0]?.length ?? 1;
  const k = size / Math.max(w, rows.length);
  return <canvas ref={ref} className="art-thumb" style={{ width: w * k, height: rows.length * k }} />;
}

function useClock(): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const loop = (now: number) => {
      setT(Math.max(0, (now - start) / 1000));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return t;
}

/** The painting surface. Strokes draw into a local copy and commit once, on release. */
function Canvas({ sheet, rows, under, tool, color, onCommit, onPick }: { sheet: ArtSheet; rows: string[]; under: string[] | null; tool: Tool; color: string; onCommit: (rows: string[]) => void; onPick: (key: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const last = useRef<[number, number] | null>(null);
  const erasing = useRef(false);
  const z = Math.max(4, Math.floor(420 / Math.max(sheet.w, sheet.h)));
  const shown = draft ?? rows;

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    cv.width = sheet.w * z;
    cv.height = sheet.h * z;
    const g = cv.getContext('2d')!;
    // Checkerboard = transparent.
    for (let y = 0; y < sheet.h; y++)
      for (let x = 0; x < sheet.w; x++) {
        g.fillStyle = (x + y) % 2 ? '#e4e8ef' : '#f6f8fb';
        g.fillRect(x * z, y * z, z, z);
      }
    if (under) drawRows(g, under, sheet.palette, z, 0.25);
    drawRows(g, shown, sheet.palette, z);
    if (z >= 8) {
      g.strokeStyle = 'rgba(0,0,0,0.08)';
      g.lineWidth = 1;
      g.beginPath();
      for (let x = 1; x < sheet.w; x++) (g.moveTo(x * z + 0.5, 0), g.lineTo(x * z + 0.5, sheet.h * z));
      for (let y = 1; y < sheet.h; y++) (g.moveTo(0, y * z + 0.5), g.lineTo(sheet.w * z, y * z + 0.5));
      g.stroke();
      // The feet line: the bottom row stands on the ground.
      g.strokeStyle = 'rgba(30,140,60,0.5)';
      g.beginPath();
      g.moveTo(0, sheet.h * z - 0.5);
      g.lineTo(sheet.w * z, sheet.h * z - 0.5);
      g.stroke();
    }
  }, [sheet, shown, under, z]);

  const cell = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) / r.width) * sheet.w), Math.floor(((e.clientY - r.top) / r.height) * sheet.h)];
  };
  const paint = (from: string[], pts: [number, number][]) => {
    const key = erasing.current || tool === 'eraser' ? '.' : color;
    return pts.reduce((acc, [x, y]) => setPixel(acc, x, y, key), from);
  };

  return (
    <canvas
      ref={ref}
      className={`art-canvas tool-${tool}`}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        const p = cell(e);
        erasing.current = e.button === 2;
        if (tool === 'picker' && !erasing.current) {
          const ch = rows[p[1]]?.[p[0]];
          if (ch && ch !== '.') onPick(ch);
          return;
        }
        if (tool === 'fill' && !erasing.current) {
          onCommit(fill(rows, p[0], p[1], color));
          return;
        }
        (e.target as Element).setPointerCapture(e.pointerId);
        last.current = p;
        setDraft(paint(rows, [p]));
      }}
      onPointerMove={(e) => {
        if (!draft || !last.current) return;
        const p = cell(e);
        setDraft((d) => paint(d ?? rows, line(last.current!, p)));
        last.current = p;
      }}
      onPointerUp={() => {
        if (draft) onCommit(draft);
        setDraft(null);
        last.current = null;
      }}
    />
  );
}

export function ArtStudio({ project, dispatch, start, onClose }: { project: Project; dispatch: Dispatch<EditorAction>; start?: string; onClose: () => void }) {
  const art = project.art ?? {};
  const names = Object.keys(art).sort();
  const [name, setName] = useState<string | null>(() => (start && start !== 'new' && art[start] ? start : (names[0] ?? null)));
  const [creating, setCreating] = useState(start === 'new' || names.length === 0);
  const [target, setTarget] = useState<Target>({ clip: null });
  const [tool, setTool] = useState<Tool>('pencil');
  const [color, setColor] = useState('a');
  const [onion, setOnion] = useState(true);
  const [note, setNote] = useState('');
  const sheet = name ? art[name] : undefined;
  const t = useClock();

  useEffect(() => {
    if (start && start !== 'new' && art[start]) {
      setName(start);
      setCreating(false);
    } else if (start === 'new') setCreating(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  // Keep the target valid when clips or frames go away (undo, delete).
  const live: Target = useMemo(() => {
    if (!sheet || target.clip === null) return { clip: null };
    const c = sheet.clips[target.clip];
    if (!c || !c.frames.length) return { clip: null };
    return { clip: target.clip, frame: Math.min(target.frame, c.frames.length - 1) };
  }, [sheet, target]);

  const save = useCallback((next: ArtSheet, label: string) => name && dispatch({ type: 'setArt', name, sheet: next, label }), [dispatch, name]);

  // Tool keys, without stealing them from text inputs or the editor's own shortcuts.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as Element)?.closest?.('input, textarea, select')) return;
      const tl = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (tl) setTool(tl.id);
      else if (e.key.toLowerCase() === 'o') setOnion((o) => !o);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);

  const clip = sheet && live.clip !== null ? sheet.clips[live.clip] : undefined;
  const frameIdx = live.clip !== null ? live.frame : 0;
  const rows = sheet ? framesOf(sheet, live) : [];
  const under = sheet && onion ? (clip ? (frameIdx > 0 ? clip.frames[frameIdx - 1] : null) : null) : null;

  const setFrames = (frames: string[][], label: string, frame = frameIdx) => {
    if (!sheet || !clip || live.clip === null) return;
    save({ ...sheet, clips: { ...sheet.clips, [live.clip]: { ...clip, frames } } }, label);
    setTarget({ clip: live.clip, frame: Math.max(0, Math.min(frame, frames.length - 1)) });
  };

  const importPng = async (file: File) => {
    if (!sheet || !name) return;
    const bmp = await createImageBitmap(file);
    const cv = document.createElement('canvas');
    cv.width = bmp.width;
    cv.height = bmp.height;
    const g = cv.getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    const img = g.getImageData(0, 0, bmp.width, bmp.height);
    const cut = sliceImage(img, sheet.w, sheet.h, sheet.palette);
    if (!cut.frames.length) return setNote('That image has no visible pixels at this frame size.');
    let next: ArtSheet = { ...sheet, palette: cut.palette };
    if (live.clip === null || !clip) {
      next = { ...next, rows: cut.frames[0] };
      if (cut.frames.length > 1) {
        let n = 'imported';
        for (let i = 2; next.clips[n]; i++) n = `imported_${i}`;
        next = { ...next, clips: { ...next.clips, [n]: { fps: 8, loop: true, frames: cut.frames } } };
      }
    } else {
      next = { ...next, clips: { ...next.clips, [live.clip]: { ...clip, frames: [...clip.frames, ...cut.frames] } } };
    }
    save(next, `Import ${file.name}`);
    setNote(
      `Imported ${cut.frames.length} frame${cut.frames.length === 1 ? '' : 's'} of ${sheet.w}×${sheet.h} from ${file.name}` +
        (cut.merged ? `. The palette is full, so ${cut.merged} colour${cut.merged === 1 ? ' was' : 's were'} matched to the nearest one.` : '.'),
    );
  };

  return (
    <div className="shortcuts-scrim" onPointerDown={onClose}>
      <div className="shortcuts menu art-window" role="dialog" aria-label="Art Studio" onPointerDown={(e) => e.stopPropagation()}>
        <div className="menu-title shortcuts-title">
          <span>Art Studio</span>
          <span className="shortcuts-note">
            <button className="guide-link" onClick={() => requestUi('guide:art')}>How to draw and animate</button>
          </span>
          <button className="icon-btn sm" onClick={onClose} title="Close (Esc)">
            <Icon name="x" size={14} exact />
          </button>
        </div>
        <div className="art-body">
          {/* ── Your sheets ── */}
          <aside className="art-sheets">
            <div className="art-label">Your art</div>
            {names.map((n) => (
              <button key={n} className={`art-sheet ${n === name && !creating ? 'active' : ''}`} onClick={() => (setName(n), setCreating(false), setTarget({ clip: null }))}>
                <Thumb rows={art[n].rows} palette={art[n].palette} size={28} />
                <span>{n}</span>
              </button>
            ))}
            <button className={`art-sheet new ${creating ? 'active' : ''}`} onClick={() => setCreating(true)}>
              <Icon name="plus" size={14} /> New sprite
            </button>
          </aside>

          {creating || !sheet ? (
            <NewSheet
              taken={(n) => n in art || n in SPRITES}
              onCreate={(n, w, h) => {
                dispatch({ type: 'setArt', name: n, sheet: newSheet(w, h), label: `New art ${n}` });
                setName(n);
                setCreating(false);
                setTarget({ clip: null });
                setColor('a');
              }}
            />
          ) : (
            <>
              {/* ── Canvas ── */}
              <section className="art-main">
                <div className="art-toolbar">
                  {TOOLS.map((x) => (
                    <button key={x.id} className={`tool-btn ${tool === x.id ? 'active' : ''}`} title={`${x.label} (${x.key.toUpperCase()})`} onClick={() => setTool(x.id)}>
                      <Icon name={x.icon} size={16} />
                    </button>
                  ))}
                  <span className="tool-sep" />
                  <button className="tool-btn" title="Mirror left–right" onClick={() => save(withFrame(sheet, live, flipX(rows)), 'Mirror frame')}>
                    <Icon name="swap" size={16} />
                  </button>
                  {(
                    [
                      ['←', -1, 0],
                      ['→', 1, 0],
                      ['↑', 0, -1],
                      ['↓', 0, 1],
                    ] as const
                  ).map(([l, dx, dy]) => (
                    <button key={l} className="tool-btn art-nudge" title="Move the whole frame one pixel" onClick={() => save(withFrame(sheet, live, shift(rows, dx, dy)), 'Move frame')}>
                      {l}
                    </button>
                  ))}
                  <button className="tool-btn" title="Clear this frame" onClick={() => save(withFrame(sheet, live, blankRows(sheet.w, sheet.h)), 'Clear frame')}>
                    <Icon name="trash" size={16} />
                  </button>
                  <label className="art-check" title="Show the previous frame faintly while you draw (O)">
                    <input type="checkbox" checked={onion} onChange={(e) => setOnion(e.target.checked)} /> Onion skin
                  </label>
                </div>
                <div className="art-stage">
                  <Canvas
                    sheet={sheet}
                    rows={rows}
                    under={under}
                    tool={tool}
                    color={color}
                    onCommit={(r) => save(withFrame(sheet, live, r), live.clip === null ? 'Paint picture' : `Paint ${live.clip} frame ${frameIdx + 1}`)}
                    onPick={(k) => (setColor(k), setTool('pencil'))}
                  />
                </div>
                <div className="art-where">
                  {live.clip === null ? 'The picture: how it looks when no clip is playing.' : `${live.clip}, frame ${frameIdx + 1} of ${clip?.frames.length}`}
                  <span className="muted"> · {sheet.w}×{sheet.h} px · right-click erases · the green line is where it stands</span>
                </div>
                {clip && (
                  <div className="art-frames">
                    {clip.frames.map((f, i) => (
                      <button key={i} className={`art-frame ${i === frameIdx ? 'active' : ''}`} onClick={() => setTarget({ clip: live.clip!, frame: i })} title={`Frame ${i + 1}`}>
                        <Thumb rows={f} palette={sheet.palette} size={44} />
                        <small>{i + 1}</small>
                      </button>
                    ))}
                    <div className="art-frame-actions">
                      <button className="mini-btn" title="Add a copy of this frame after it" onClick={() => setFrames([...clip.frames.slice(0, frameIdx + 1), rows, ...clip.frames.slice(frameIdx + 1)], 'Copy frame', frameIdx + 1)}>
                        + Copy
                      </button>
                      <button className="mini-btn ghost" title="Add an empty frame after this one" onClick={() => setFrames([...clip.frames.slice(0, frameIdx + 1), blankRows(sheet.w, sheet.h), ...clip.frames.slice(frameIdx + 1)], 'Add frame', frameIdx + 1)}>
                        + Empty
                      </button>
                      <button className="mini-btn ghost" disabled={frameIdx === 0} title="Move this frame earlier" onClick={() => { const f = clip.frames.slice(); [f[frameIdx - 1], f[frameIdx]] = [f[frameIdx], f[frameIdx - 1]]; setFrames(f, 'Move frame', frameIdx - 1); }}>
                        ←
                      </button>
                      <button className="mini-btn ghost" disabled={frameIdx >= clip.frames.length - 1} title="Move this frame later" onClick={() => { const f = clip.frames.slice(); [f[frameIdx + 1], f[frameIdx]] = [f[frameIdx], f[frameIdx + 1]]; setFrames(f, 'Move frame', frameIdx + 1); }}>
                        →
                      </button>
                      <button className="mini-btn ghost danger" disabled={clip.frames.length <= 1} title="Delete this frame" onClick={() => setFrames(clip.frames.filter((_, i) => i !== frameIdx), 'Delete frame', frameIdx - 1)}>
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* ── Colours, clips, import ── */}
              <aside className="art-side">
                <div className="art-label">Colours</div>
                <div className="art-palette">
                  {Object.entries(sheet.palette).map(([k, c]) => (
                    <button key={k} className={`art-swatch ${k === color ? 'on' : ''}`} style={{ background: c }} title={`${c} (click again to change)`} onClick={() => (k === color ? document.getElementById(`art-col-${k}`)?.click() : (setColor(k), tool === 'eraser' && setTool('pencil')))}>
                      <input id={`art-col-${k}`} type="color" value={c} onChange={(e) => save({ ...sheet, palette: { ...sheet.palette, [k]: e.target.value } }, 'Change colour')} />
                    </button>
                  ))}
                  {Object.keys(sheet.palette).length < MAX_COLORS && (
                    <label className="art-swatch add" title="Add a colour">
                      +
                      <input
                        type="color"
                        onChange={(e) => {
                          const k = nextKey(sheet.palette);
                          if (!k) return;
                          save({ ...sheet, palette: { ...sheet.palette, [k]: e.target.value } }, 'Add colour');
                          setColor(k);
                        }}
                      />
                    </label>
                  )}
                </div>

                <div className="art-label">Clips</div>
                <button className={`art-clip ${live.clip === null ? 'active' : ''}`} onClick={() => setTarget({ clip: null })}>
                  <Thumb rows={sheet.rows} palette={sheet.palette} size={24} />
                  <span>Picture</span>
                  <small>still</small>
                </button>
                {Object.entries(sheet.clips).map(([n, c]) => (
                  <button key={n} className={`art-clip ${live.clip === n ? 'active' : ''}`} onClick={() => setTarget({ clip: n, frame: 0 })}>
                    {name && c.frames.length ? <ClipPreview sheet={name} clip={n} t={t} size={24} /> : <span className="art-thumb" />}
                    <span>{n}</span>
                    <small>{c.frames.length}f</small>
                  </button>
                ))}
                <AddClip
                  taken={Object.keys(sheet.clips)}
                  onAdd={(n) => {
                    save({ ...sheet, clips: { ...sheet.clips, [n]: { fps: 8, loop: !['jump', 'fall', 'attack', 'hurt'].includes(n), frames: [sheet.rows] } } }, `Add clip ${n}`);
                    setTarget({ clip: n, frame: 0 });
                  }}
                />

                {clip && live.clip !== null && (
                  <div className="art-clip-props">
                    <label>
                      Speed
                      <input type="number" min={1} max={60} value={clip.fps} onChange={(e) => save({ ...sheet, clips: { ...sheet.clips, [live.clip!]: { ...clip, fps: Math.max(1, Math.min(60, Number(e.target.value) || 1)) } } }, 'Clip speed')} />
                      fps
                    </label>
                    <label className="art-check">
                      <input type="checkbox" checked={clip.loop} onChange={(e) => save({ ...sheet, clips: { ...sheet.clips, [live.clip!]: { ...clip, loop: e.target.checked } } }, 'Clip loop')} /> Loop
                    </label>
                    <button
                      className="mini-btn ghost danger"
                      onClick={() => {
                        const { [live.clip!]: _, ...rest } = sheet.clips;
                        save({ ...sheet, clips: rest }, `Delete clip ${live.clip}`);
                        setTarget({ clip: null });
                      }}
                    >
                      Delete clip
                    </button>
                  </div>
                )}

                <div className="art-label">Import</div>
                <label className="mini-btn art-import" title={`Cut a PNG into ${sheet.w}×${sheet.h} frames, left to right`}>
                  <Icon name="image" size={12} /> {live.clip === null ? 'PNG as picture…' : `PNG frames into ${live.clip}…`}
                  <input
                    type="file"
                    accept="image/png,image/gif,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void importPng(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {note && <p className="art-note">{note}</p>}

                <div className="art-label">Size</div>
                <SizeEdit sheet={sheet} onResize={(w, h) => save(resize(sheet, w, h), `Resize to ${w}×${h}`)} />
                <button
                  className="mini-btn ghost danger art-delete"
                  onClick={() => {
                    if (!window.confirm(`Delete ${name}? Things that draw it fall back to their class's sprite. You can undo this.`)) return;
                    dispatch({ type: 'setArt', name: name!, sheet: null });
                    setName(names.find((n) => n !== name) ?? null);
                  }}
                >
                  Delete {name}
                </button>
              </aside>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function NewSheet({ taken, onCreate }: { taken: (n: string) => boolean; onCreate: (name: string, w: number, h: number) => void }) {
  const [raw, setRaw] = useState('');
  const [size, setSize] = useState<[number, number]>([16, 16]);
  const n = cleanSheetName(raw);
  const problem = !n ? 'Give it a name.' : taken(n) ? `There's already art called ${n}.` : null;
  return (
    <section className="art-new">
      <h2>New sprite</h2>
      <p>A sprite is a picture plus any clips (idle, run, jump…) you animate for it. Once it exists, pick it for any class or Sprite, like the built-in art.</p>
      <label className="art-field">
        Name
        <input className="text-input" autoFocus value={raw} placeholder="hero, goomba, fire_flower…" onChange={(e) => setRaw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !problem && onCreate(n, size[0], size[1])} />
      </label>
      <div className="art-field">
        Size
        <div className="art-sizes">
          {SIZES.map(([w, h]) => (
            <button key={`${w}x${h}`} className={`mini-btn ${size[0] === w && size[1] === h ? 'active' : 'ghost'}`} onClick={() => setSize([w, h])}>
              {w}×{h}
            </button>
          ))}
        </div>
      </div>
      <p className="muted">16×16 is one tile, like the built-in characters. 16×32 suits a tall hero (big Mario). You can change it later.</p>
      <button className="btn primary" disabled={!!problem} title={problem ?? ''} onClick={() => onCreate(n, size[0], size[1])}>
        Create {n || 'sprite'}
      </button>
      {raw && problem && <p className="art-note">{problem}</p>}
    </section>
  );
}

function AddClip({ taken, onAdd }: { taken: string[]; onAdd: (name: string) => void }) {
  const [raw, setRaw] = useState('');
  const n = cleanSheetName(raw);
  const missing = COMMON_CLIPS.filter((c) => !taken.includes(c));
  return (
    <div className="art-add-clip">
      {missing.length > 0 && (
        <div className="art-chips">
          {missing.map((c) => (
            <button key={c} className="mini-btn ghost" onClick={() => onAdd(c)} title={`Add a ${c} clip`}>
              + {c}
            </button>
          ))}
        </div>
      )}
      <input
        className="text-input"
        placeholder="Another clip name, Enter"
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && n && !taken.includes(n)) {
            onAdd(n);
            setRaw('');
          }
        }}
      />
    </div>
  );
}

function SizeEdit({ sheet, onResize }: { sheet: ArtSheet; onResize: (w: number, h: number) => void }) {
  const [w, setW] = useState(sheet.w);
  const [h, setH] = useState(sheet.h);
  useEffect(() => (setW(sheet.w), setH(sheet.h)), [sheet.w, sheet.h]);
  const ok = (v: number) => Number.isInteger(v) && v >= MIN_SIZE && v <= MAX_SIZE;
  const changed = w !== sheet.w || h !== sheet.h;
  return (
    <div className="art-size">
      <input type="number" min={MIN_SIZE} max={MAX_SIZE} value={w} onChange={(e) => setW(Number(e.target.value))} />×
      <input type="number" min={MIN_SIZE} max={MAX_SIZE} value={h} onChange={(e) => setH(Number(e.target.value))} />
      <button className="mini-btn ghost" disabled={!changed || !ok(w) || !ok(h)} onClick={() => onResize(w, h)} title="Every frame keeps its feet on the ground">
        Resize
      </button>
    </div>
  );
}
