import { Prose } from './syntax';
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import { buildScene } from '../engine/scene';
import { publishFindings } from '../engine/findings';
import { publishLive } from '../engine/live';
import { engine, onEngineSwap, type AkimboEngine, type Snapshot } from '../engine/runtime';
import { allFields, classDefault, getKind, hasKind, isKindOf } from '../model/kinds';
import type { EditorAction, EditorState } from '../model/store';
import type { FieldValue, SceneNode, Stage, Vec2 } from '../model/types';
import { readSave, saveFields, writeSave, type SaveFile } from '../model/savegame';
import { Icon } from './icons';
import { openMenu } from './ContextMenu';
import { instanceMenu, keyLabel, requestBehavior, TOOLS, UI_EVENT, viewportMenu, type Tool } from './actions';
import { blockAt, cellAt, isBackgroundArt, isTilemap, originOf, paintableBlocks, moveBlock, paintCell, paintLine, PAINT_EVENT, specialOf, tilemapsOf } from '../model/terrain';
import { Select } from './fields';
import type { MenuEntry } from './ContextMenu';

const GRID_MINOR = 'rgba(160, 200, 255, 0.09)';
const GRID_MAJOR = 'rgba(160, 200, 255, 0.22)'; // every 5 tiles

const ZOOMS = [0.5, 1, 2, 3];
const MAX_CATCHUP = 5; // ticks per animation frame
const TICK_SLACK = 0.3; // fraction of a tick a frame may borrow from the next

/** Key name as used in Keyboard bindings ("Space", "A", "ArrowLeft"). */
function keyName(e: KeyboardEvent): string {
  if (e.key === ' ') return 'Space';
  return e.key.length === 1 ? e.key.toUpperCase() : e.key;
}

function resolveVec(node: SceneNode | undefined, key: string, d: Vec2): Vec2 {
  if (!node) return d;
  return (node.values[key] ?? classDefault(node.kind, key) ?? d) as Vec2;
}

interface Toast {
  id: number;
  text: string;
  tone: 'good' | 'bad' | 'info';
}

/** Toolbar tooltip width cap (styles.css .tool-tip max-width). */
const TIP_MAX_W = 260;

/** Tooltips for load-time contract findings (kernel check.rs). */
const DIAG_HELP: Record<string, string> = {
  error: 'Checked when the stage loaded. This behavior is switched off until its contract and implementation agree again.',
  warning: 'Checked when the stage loaded. The behavior runs, but probably not as intended.',
  outdated: 'The code was written for an earlier version of this contract. It still runs inside the current rules (reads, writes, clamps, cooldown, budget), which the engine takes from the editor. Ship to update the code.',
  unverified: "The engine is running code that the last ship didn't verify: someone edited the file, or the engine wasn't rebuilt. Ship to verify it.",
};

export function Viewport({ state, stage, dispatch }: { state: EditorState; stage: Stage; dispatch: Dispatch<EditorAction> }) {
  const { project, play, selection } = state;
  const [tool, setTool] = useState<Tool>('select');
  const [grid, setGrid] = useState(true);
  const [snap, setSnap] = useState(true);
  const [eng, setEng] = useState<AkimboEngine | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // The pointer's world position is written straight into the HUD (no re-render per move);
  // only the paint ghost's cell is state, and it changes once per cell.
  const hudPosRef = useRef<HTMLSpanElement>(null);
  const [ghost, setGhost] = useState<Vec2 | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const areaRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState({ w: 0, h: 0 });

  const cameraNode = Object.values(stage.nodes).find((n) => isKindOf(n.kind, 'Camera'));
  const res = resolveVec(cameraNode, 'resolution', { x: 1280, y: 720 });
  const aspect = res.x / res.y;

  // Editor camera (edit mode): starts on the stage's Camera.
  const [view, setView] = useState({ x: 10, y: 12, zoom: 1 });
  useEffect(() => {
    const p = resolveVec(cameraNode, 'position', { x: 10, y: 12 });
    setView({ x: p.x, y: p.y, zoom: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.id]);

  // ── engine boot ──
  useEffect(() => {
    engine().then(setEng, (e) => setLoadError(String(e)));
    // A rebuilt engine (e.g. after a ship) replaces this one; effects below reload the scene into it.
    return onEngineSwap((e) => {
      setEng(e);
      toast('Engine rebuilt: running the newly shipped code', 'info');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── layout: fit the camera frame into the viewport ──
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const pad = 48;
      const W = entry.contentRect.width - pad * 2;
      const H = entry.contentRect.height - pad * 2;
      const w = Math.max(0, Math.min(W, H * aspect));
      setFrame({ w: Math.floor(w), h: Math.floor(w / aspect) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  // ── drawing ──
  /** Pixels only: no snapshot, so React doesn't re-render (edit-mode animation). */
  const paint = useCallback(() => {
    if (!eng || !gameRef.current) return;
    const img = eng.render();
    const g = gameRef.current;
    if (g.width !== img.width) {
      g.width = img.width;
      g.height = img.height;
    }
    g.getContext('2d')!.putImageData(img, 0, 0);
  }, [eng]);

  const draw = useCallback(() => {
    if (!eng) return;
    paint();
    setSnapshot(eng.snapshot());
  }, [eng, paint]);

  const sceneJson = useMemo(() => buildScene(project, stage), [project, stage]);
  // When the engine last received a changed scene (pan/zoom doesn't count).
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  useEffect(() => {
    if (eng) setUpdatedAt(new Date());
  }, [eng, sceneJson]);
  // Debug hook: the last scene handed to the kernel (inspect from devtools).
  (window as unknown as { __akimboScene?: string }).__akimboScene = sceneJson;

  const load = useCallback(() => {
    if (!eng) return;
    eng.syncArt(project.art);
    const err = eng.loadScene(sceneJson);
    if (err) toast(`Scene failed to load: ${err}`, 'bad');
  }, [eng, sceneJson, toast]);

  // Edit mode: reload on every project change...
  useEffect(() => {
    if (!eng || play !== 'stopped') return;
    eng.setMode('edit');
    load();
    eng.setView(view.x, view.y, view.zoom);
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eng, play, load, draw]);
  // ...but panning and zooming only move the camera.
  useEffect(() => {
    if (!eng || play !== 'stopped') return;
    eng.setView(view.x, view.y, view.zoom);
    draw();
  }, [eng, play, draw, view]);

  // Edit mode: idle animations keep playing (clocks only; nothing is simulated).
  useEffect(() => {
    if (!eng || play !== 'stopped') return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const loop = (now: number) => {
      acc += (now - last) / 1000;
      last = now;
      // A little slack (TICK_SLACK) so frame-timing noise on a 60 Hz display doesn't
      // alternate 0- and 2-tick frames, which reads as stutter.
      const ticks = Math.min(MAX_CATCHUP, Math.floor(acc * 60 + TICK_SLACK));
      acc -= ticks / 60;
      if (ticks > 0) {
        eng.animate(ticks);
        paint();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [eng, play, paint]);

  // ── The run across stages (the Game global) and the save file (Save) ──
  const gameNode = Object.values(project.globals).find((g) => hasKind(g.kind) && isKindOf(g.kind, 'Game'));
  const saveNode = Object.values(project.globals).find((g) => hasKind(g.kind) && isKindOf(g.kind, 'Save'));
  const gameValue = (key: string, d: FieldValue): FieldValue => (gameNode ? (gameNode.values[key] ?? classDefault(gameNode.kind, key) ?? d) : d);
  /** This play session: where it started, and the Game's run carried between stage loads. */
  const session = useRef<{ startStage: string; game: Record<string, unknown> | null; done: boolean; wraps?: Map<string, { class: string; left: number | null }[]> } | null>(null);

  /** Load a stage for play, seeding the globals: the run so far (or a new one) and the save file. */
  const loadPlay = useCallback(
    (st: Stage) => {
      if (!eng) return;
      const live: Record<string, Record<string, unknown>> = {};
      if (gameNode) live[gameNode.id] = session.current?.game ?? { score: 0, coins: 0, time: 0, lives: Number(gameValue('starting_lives', 3)) };
      if (saveNode) live[saveNode.id] = saveFields(project);
      // Wraps carried from the stage before go to the one node of the same class here (the Player).
      const wrapped: Record<string, { class: string; left: number | null }[]> = {};
      for (const [kind, wraps] of session.current?.wraps ?? []) {
        const same = Object.values(st.nodes).filter((n) => n.kind === kind);
        if (same.length === 1) wrapped[same[0].id] = wraps;
      }
      if (session.current) session.current.wraps = undefined;
      eng.syncArt(project.art);
      const err = eng.loadScene(buildScene(project, st, live, wrapped));
      if (err) toast(`Scene failed to load: ${err}`, 'bad');
      eng.setMode('play');
      if (session.current) session.current.done = false;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eng, project, toast],
  );

  /** Remember the run (score, lives, …) from the engine before the stage is reloaded or left. */
  const carry = useCallback(() => {
    if (!eng || !session.current) return;
    const snap = eng.snapshot();
    // Wrapped nodes (a FirePlayer) stay wrapped in the next stage, by their placed class.
    const wraps = new Map<string, { class: string; left: number | null }[]>();
    for (const x of snap.entities) {
      const n = stage.nodes[x.id];
      if (n && x.wraps?.length) wraps.set(n.kind, x.wraps);
    }
    session.current.wraps = wraps;
    if (!gameNode) return;
    const f = snap.entities.find((x) => x.id === gameNode.id)?.fields;
    if (f) session.current.game = { score: f.score, coins: f.coins, lives: f.lives, time: f.time };
  }, [eng, gameNode, stage]);

  const recordSave = useCallback(
    (patch: (file: SaveFile) => Partial<SaveFile>) => {
      if (saveNode) writeSave(project, patch(readSave(project)));
    },
    [project, saveNode],
  );

  // Entering play: a new run in this stage (or, with Save.resume, the furthest one reached).
  // Stopping: back to the stage you started in.
  const prevPlay = useRef(play);
  useEffect(() => {
    if (!eng) return;
    if (prevPlay.current === 'stopped' && play !== 'stopped') {
      (document.activeElement as HTMLElement | null)?.blur();
      session.current = { startStage: stage.id, game: null, done: false };
      let st = stage;
      const resume = saveNode && Boolean(saveNode.values.resume ?? classDefault(saveNode.kind, 'resume'));
      const last = resume ? project.stages.find((x) => x.id === readSave(project).last_stage) : undefined;
      if (last) {
        const run = readSave(project).run;
        if (run && gameNode) session.current.game = { ...run, time: 0 };
        if (last.id !== stage.id) {
          st = last;
          dispatch({ type: 'setStage', id: last.id });
        }
        toast(`Resuming from ${last.name}${run && gameNode ? ` with ${run.score} pts and ${run.lives} lives` : ''}`, 'info');
      }
      loadPlay(st);
      draw();
    }
    if (prevPlay.current !== 'stopped' && play === 'stopped' && session.current) {
      carry();
      const score = Number(session.current.game?.score ?? 0);
      recordSave((f) => ({ high_score: Math.max(f.high_score, score) }));
      if (session.current.startStage !== stage.id && project.stages.some((x) => x.id === session.current!.startStage)) dispatch({ type: 'setStage', id: session.current.startStage });
      session.current = null;
    }
    prevPlay.current = play;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eng, play]);

  /** A Goal was reached: save progress, then its next stage (or the end of the game). */
  const finishStage = (goalId: string | null) => {
    carry();
    const goal = goalId ? stage.nodes[goalId] : undefined;
    const nextId = goal ? String(goal.values.next_stage ?? classDefault(goal.kind, 'next_stage') ?? '') : '';
    const next = project.stages.find((x) => x.id === nextId);
    const run = session.current?.game;
    const score = Number(run?.score ?? 0);
    const time = Number(run?.time ?? 0);
    recordSave((f) => ({
      cleared: [...new Set([...f.cleared, stage.id])],
      last_stage: next?.id ?? stage.id,
      ...(run ? { run: { score, coins: Number(run.coins ?? 0), lives: Number(run.lives ?? 0) } } : {}),
      high_score: Math.max(f.high_score, score),
      ...(!next && run ? { best_time: f.best_time > 0 ? Math.min(f.best_time, time) : time } : {}),
    }));
    if (next) {
      toast(`Stage complete! On to ${next.name}`, 'good');
      dispatch({ type: 'setStage', id: next.id });
      loadPlay(next);
    } else {
      toast(gameNode ? `You finished the game! Score ${score} in ${time.toFixed(1)}s` : 'You finished the game!', 'good');
      dispatch({ type: 'stopPlay' });
    }
  };

  // Handle engine events (stage complete, lives, game over, respawn).
  const handleEvents = useCallback(() => {
    if (!eng) return;
    const events = eng.drainEvents();
    // Game over first: it replaces the restart that came with it.
    if (events.some((e) => e.name === 'GameOver')) {
      carry();
      const score = Number(session.current?.game?.score ?? 0);
      recordSave((f) => ({ high_score: Math.max(f.high_score, score) }));
      if (session.current) {
        session.current.game = null;
        session.current.wraps = undefined;
      }
      const again = gameValue('on_game_over', 'Restart game') === 'Restart stage' ? stage : (project.stages.find((x) => x.id === gameValue('first_stage', '')) ?? project.stages[0]);
      toast(`Game over. Score ${score}.`, 'bad');
      if (again.id !== stage.id) dispatch({ type: 'setStage', id: again.id });
      loadPlay(again);
      return;
    }
    for (const ev of events) {
      if (ev.name === 'StageComplete' && session.current && !session.current.done) {
        session.current.done = true;
        finishStage(ev.source);
        return;
      }
      if (ev.name === 'Collected') {
        const n = ev.source ? stage.nodes[ev.source] : undefined;
        toast(`+${n ? Number(n.values.value ?? classDefault(n.kind, 'value') ?? 1) : 1}`, 'good');
      }
      // A body with on_death = "Restart stage" died: hurt, or fallen out of the stage (the
      // kernel treats both as dying). Any body, whatever its class.
      if (ev.name === 'RestartStage') {
        const fell = events.some((e) => e.name === 'OutOfBounds' && e.source === ev.source);
        carry();
        // A restart is the stage from the top: wraps don't survive it (only moving on keeps them).
        if (session.current) session.current.wraps = undefined;
        const lives = session.current?.game?.lives;
        const left = gameNode && Number(gameValue('starting_lives', 3)) > 0 && lives !== undefined ? ` ${lives} ${lives === 1 ? 'life' : 'lives'} left.` : '';
        toast(`${fell ? 'Fell out of the stage.' : 'Defeated.'}${left}`, 'bad');
        loadPlay(stage);
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eng, stage, project, loadPlay, carry, toast]);

  // Running: fixed 60 Hz ticks, catching up at most a few per frame.
  useEffect(() => {
    if (!eng || play !== 'running') return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const loop = (now: number) => {
      acc += (now - last) / 1000;
      last = now;
      // A little slack (TICK_SLACK) so frame-timing noise on a 60 Hz display doesn't
      // alternate 0- and 2-tick frames, which reads as stutter.
      const ticks = Math.min(MAX_CATCHUP, Math.floor(acc * 60 + TICK_SLACK));
      acc -= ticks / 60;
      if (acc > 0.1) acc = 0;
      if (ticks > 0) {
        eng.step(ticks);
        handleEvents();
        draw();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [eng, play, draw, handleEvents]);

  // Paused: single-step on request.
  useEffect(() => {
    if (!eng || state.stepNonce === 0 || play !== 'paused') return;
    eng.step(1);
    handleEvents();
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.stepNonce]);

  // Hotkeys and menus that act on the view (actions.ts).
  const fitRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onUi = (e: Event) => {
      const what = (e as CustomEvent).detail;
      if (what === 'grid') setGrid((g) => !g);
      if (what === 'snap') setSnap((v) => !v);
      if (what === 'fit') fitRef.current();
      if (typeof what === 'string' && what.startsWith('tool:')) setTool(what.slice(5) as Tool);
    };
    window.addEventListener(UI_EVENT, onUi);
    return () => window.removeEventListener(UI_EVENT, onUi);
  }, []);

  // Keyboard → engine while a session is active.
  useEffect(() => {
    if (!eng || play === 'stopped') return;
    const on = (down: boolean) => (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (t instanceof Element && t.closest('input, textarea, select')) return;
      if (e.key === 'Escape' && down) return dispatch({ type: 'stopPlay' });
      eng.setKey(keyName(e), down);
      if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
    };
    const kd = on(true);
    const ku = on(false);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, [eng, play, dispatch]);

  // ── Paint tool: blocks into a tilemap ──
  const [brush, setBrush] = useState('Ground');
  const [paintMapId, setPaintMapId] = useState<string | null>(null);
  const blocks = paintableBlocks(project);
  // '' is the eraser; a brush whose class is gone falls back to the first block.
  const brushKind = brush === '' ? '' : blocks.some((b) => b.kind === brush) ? brush : (blocks[0]?.kind ?? '');
  const maps = tilemapsOf(stage);
  /** Where paint goes: the map picked in the palette, else the selected one, else the stage's first solid one. */
  const paintTarget = (() => {
    const sel = selection?.type === 'instance' || selection?.type === 'cell' ? stage.nodes[selection.id] : undefined;
    if (paintMapId && stage.nodes[paintMapId]) return stage.nodes[paintMapId];
    if (isTilemap(sel)) return sel;
    return maps[0];
  })();
  const pickBrush = (kind: string) => {
    if (kind && !blocks.find((b) => b.kind === kind)?.registered) dispatch({ type: 'registerClass', kind });
    setBrush(kind);
  };
  const startPaint = (mapId: string, kind?: string) => {
    setPaintMapId(mapId);
    if (kind !== undefined) pickBrush(kind);
    setTool('paint');
  };
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ mapId: string; kind?: string }>).detail;
      startPaint(d.mapId, d.kind);
    };
    window.addEventListener(PAINT_EVENT, on);
    return () => window.removeEventListener(PAINT_EVENT, on);
  });
  const [erasing, setErasing] = useState(false);
  const paintMode = tool === 'paint' && play === 'stopped';

  // ── overlay: selection and editor-only shapes ──
  const entityById = useMemo(() => new Map((snapshot?.entities ?? []).map((e) => [e.id, e])), [snapshot]);
  useEffect(() => {
    const c = overlayRef.current;
    if (!c || !snapshot?.loaded) return;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(frame.w * dpr);
    const H = Math.round(frame.h * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    const k = (frame.w / snapshot.view.frame[0]) * dpr;
    const toPx = (x: number, y: number): [number, number] => [(x * snapshot.view.scale - snapshot.view.origin[0]) * k, (y * snapshot.view.scale - snapshot.view.origin[1]) * k];
    const box = (r: [number, number, number, number], color: string, dash: number[]) => {
      const [x0, y0] = toPx(r[0], r[1]);
      const [x1, y1] = toPx(r[2], r[3]);
      g.setLineDash(dash.map((d) => d * dpr));
      g.strokeStyle = color;
      g.lineWidth = 2 * dpr;
      g.strokeRect(Math.round(x0) - dpr, Math.round(y0) - dpr, Math.round(x1 - x0) + 2 * dpr, Math.round(y1 - y0) + 2 * dpr);
    };
    /** A name tag above a box's top-left corner. */
    const tag = (x: number, y: number, text: string) => {
      const [lx, ly] = toPx(x, y);
      g.setLineDash([]);
      g.font = `600 ${10 * dpr}px Tahoma, Verdana, sans-serif`;
      g.fillStyle = '#5aaef0';
      g.fillRect(Math.round(lx) - dpr, Math.round(ly) - 18 * dpr, g.measureText(text).width + 10 * dpr, 16 * dpr);
      g.fillStyle = '#06101c';
      g.fillText(text, Math.round(lx) + 4 * dpr, Math.round(ly) - 6 * dpr);
    };
    const cellBox = (map: SceneNode, x: number, y: number): [number, number, number, number] => {
      const o = originOf(map);
      return [o.x + x, o.y + y, o.x + x + 1, o.y + y + 1];
    };
    if (play === 'stopped') {
      // The tile grid, on world tiles: one path per weight.
      if (grid) {
        const s = snapshot.view.scale * k;
        const [ox, oy] = toPx(0, 0);
        g.setLineDash([]);
        g.lineWidth = 1;
        for (const major of [false, true]) {
          g.beginPath();
          for (let i = Math.ceil(-ox / s); ox + i * s <= W; i++) {
            if ((i % 5 === 0) !== major) continue;
            const x = Math.round(ox + i * s) + 0.5;
            g.moveTo(x, 0);
            g.lineTo(x, H);
          }
          for (let j = Math.ceil(-oy / s); oy + j * s <= H; j++) {
            if ((j % 5 === 0) !== major) continue;
            const y = Math.round(oy + j * s) + 0.5;
            g.moveTo(0, y);
            g.lineTo(W, y);
          }
          g.strokeStyle = major ? GRID_MAJOR : GRID_MINOR;
          g.stroke();
        }
      }
      for (const n of Object.values(stage.nodes)) {
        const e = isKindOf(n.kind, 'Area') && entityById.get(n.id);
        if (e) box(e.rect, 'rgba(255, 211, 182, 0.8)', [4, 4]);
      }
      // One-off cells: a green corner tag, so they stand out from ordinary ones.
      for (const map of tilemapsOf(stage)) {
        for (const key of Object.keys(specialOf(map))) {
          const [x, y] = key.split(',').map(Number);
          if (!blockAt(map, x, y)) continue;
          const r = cellBox(map, x, y);
          box(r, 'rgba(63, 224, 160, 0.9)', [3, 3]);
          const [px, py] = toPx(r[2], r[1]);
          g.setLineDash([]);
          g.fillStyle = '#4fcf9f';
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px - 7 * dpr, py);
          g.lineTo(px, py + 7 * dpr);
          g.fill();
        }
      }
    }
    if (selection?.type === 'cell') {
      const map = stage.nodes[selection.id];
      const kind = map && blockAt(map, selection.x, selection.y);
      if (map && kind) {
        const r = cellBox(map, selection.x, selection.y);
        box(r, '#5aaef0', []);
        tag(r[0], r[1], `${kind} (${selection.x}, ${selection.y})`);
      }
    }
    if (selection?.type === 'instance') {
      const e = entityById.get(selection.id);
      if (e && e.rect[2] > e.rect[0]) {
        box(e.rect, '#5aaef0', []);
        tag(e.rect[0], e.rect[1], stage.nodes[selection.id]?.name ?? '');
      }
    }
  }, [snapshot, entityById, selection, frame, play, stage, grid]);

  // ── pointer: coordinates, select, pan, zoom ──
  const toWorld = (clientX: number, clientY: number): Vec2 | null => {
    const c = gameRef.current;
    if (!c || !snapshot?.loaded) return null;
    const r = c.getBoundingClientRect();
    const fx = ((clientX - r.left) / r.width) * snapshot.view.frame[0];
    const fy = ((clientY - r.top) / r.height) * snapshot.view.frame[1];
    return { x: (fx + snapshot.view.origin[0]) / snapshot.view.scale, y: (fy + snapshot.view.origin[1]) / snapshot.view.scale };
  };

  /** World tiles per CSS pixel of the frame. */
  const tilesPerPx = () => (snapshot && frame.w ? snapshot.view.frame[0] / frame.w / snapshot.view.scale : 0);

  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  /** The smallest node under a client point (sprites belong to their parent). */
  const hitAt = (clientX: number, clientY: number): string | null => {
    const w = toWorld(clientX, clientY);
    if (!w || !snapshot) return null;
    const pad = 6 * tilesPerPx(); // a few pixels of slack, so small sprites are easy to grab
    const hits = snapshot.entities
      .filter((x) => !x.hidden && x.rect[2] > x.rect[0] && w.x >= x.rect[0] - pad && w.x <= x.rect[2] + pad && w.y >= x.rect[1] - pad && w.y <= x.rect[3] + pad)
      .filter((x) => stage.nodes[x.id] && !isKindOf(stage.nodes[x.id].kind, 'Sprite'))
      .sort((a, b) => (a.rect[2] - a.rect[0]) * (a.rect[3] - a.rect[1]) - (b.rect[2] - b.rect[0]) * (b.rect[3] - b.rect[1]));
    return hits[0]?.id ?? null;
  };

  // Right button: drag pans; a click without movement opens the menu for what's under it.
  const rightDown = useRef<{ x: number; y: number } | null>(null);
  const onRightUp = (e: React.PointerEvent) => {
    const r = rightDown.current;
    rightDown.current = null;
    if (e.button !== 2 || !r || Math.hypot(e.clientX - r.x, e.clientY - r.y) > 4) return;
    const ctx = { state, dispatch };
    const w = toWorld(e.clientX, e.clientY);
    const cell = w && play === 'stopped' ? cellAt(stage, w) : null;
    const id = hitAt(e.clientX, e.clientY);
    const base = id ? instanceMenu(ctx, id) : viewportMenu(ctx, w, { grid, snap });
    if (!cell) return openMenu(e, base);
    const { map, x, y, kind } = cell;
    const special = specialOf(map);
    const isSpecial = `${x},${y}` in special;
    const selectCell = () => dispatch({ type: 'select', selection: { type: 'cell', id: map.id, x, y } });
    openMenu(e, [
      { heading: `${getKind(kind).label} · cell (${x}, ${y}) of ${map.name}` },
      isSpecial
        ? { label: 'Edit this cell', icon: 'spark', onSelect: selectCell }
        : {
            label: 'Make this one special',
            icon: 'spark',
            hint: `Give just this ${getKind(kind).label} its own values (e.g. what it drops).`,
            onSelect: () => {
              dispatch({ type: 'setField', target: 'instance', id: map.id, key: 'special', value: { ...special, [`${x},${y}`]: {} } });
              selectCell();
            },
          },
      ...(isSpecial
        ? [
            {
              label: 'Make ordinary',
              icon: 'revert',
              onSelect: () => {
                const next = { ...special };
                delete next[`${x},${y}`];
                dispatch({ type: 'setField', target: 'instance', id: map.id, key: 'special', value: next });
              },
            } as MenuEntry,
          ]
        : []),
      { label: `Paint with ${getKind(kind).label}`, icon: 'brush', onSelect: () => startPaint(map.id, kind) },
      {
        label: 'Erase this cell',
        icon: 'x',
        onSelect: () => {
          const values = paintCell(map, x, y, '');
          if (values) dispatch({ type: 'setFields', target: 'instance', id: map.id, values, label: 'Erase' });
        },
      },
      { label: `Open class ${kind}`, icon: 'classMark', onSelect: () => dispatch({ type: 'select', selection: { type: 'class', kind } }) },
      'sep',
      { label: map.name, icon: 'tilemap', submenu: instanceMenu(ctx, map.id) },
      ...(id && id !== map.id ? [{ label: stage.nodes[id]?.name ?? id, icon: 'pointer', submenu: instanceMenu(ctx, id) } as MenuEntry] : []),
    ]);
  };

  /** A stroke in progress: the last world cell it touched, and the map as this stroke has left it. */
  const painting = useRef<{ last: Vec2 | null; erase: boolean; map: SceneNode } | null>(null);
  const paintAt = (w: Vec2) => {
    const p = painting.current!;
    const to = { x: Math.floor(w.x), y: Math.floor(w.y) };
    if (p.last && p.last.x === to.x && p.last.y === to.y) return;
    // Every cell since the last sample, so a fast drag leaves no gaps.
    const done = paintLine(p.map, p.last ?? to, to, p.erase ? '' : brushKind, !!p.last);
    p.last = to;
    if (!done) return;
    p.map = done.map;
    dispatch({ type: 'setFields', target: 'instance', id: done.map.id, values: done.values, label: p.erase ? 'Erase' : 'Paint' });
  };

  // ── Move tool: drag an instance (with snap on, by whole tiles), or a block from cell to cell ──
  const moving = useRef<{ id: string; start: Vec2; at: Vec2 } | null>(null);
  /** A block being dragged: its map as the drag has left it, and the world cell it sits in now. */
  const movingBlock = useRef<{ map: SceneNode; cell: Vec2 } | null>(null);
  const moveBlockAt = (w: Vec2) => {
    const m = movingBlock.current!;
    const to = { x: Math.floor(w.x), y: Math.floor(w.y) };
    const done = moveBlock(m.map, m.cell, to);
    if (!done) return; // same cell, or another block is in the way
    m.map = done.map;
    m.cell = to;
    const o = originOf(done.map);
    dispatch({ type: 'setFields', target: 'instance', id: done.map.id, values: done.values, label: 'Move block' });
    dispatch({ type: 'select', selection: { type: 'cell', id: done.map.id, x: to.x - o.x, y: to.y - o.y } });
  };
  const moveAt = (w: Vec2) => {
    const m = moving.current!;
    const node = stage.nodes[m.id];
    const step = (d: number) => (snap ? Math.round(d) : d);
    const next = { x: +(m.start.x + step(w.x - m.at.x)).toFixed(3), y: +(m.start.y + step(w.y - m.at.y)).toFixed(3) };
    const cur = resolveVec(node, 'position', { x: 0, y: 0 });
    if (node && (cur.x !== next.x || cur.y !== next.y)) dispatch({ type: 'setField', target: 'instance', id: m.id, key: 'position', value: next });
  };

  const endGesture = () => {
    drag.current = null;
    painting.current = null;
    moving.current = null;
    movingBlock.current = null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) rightDown.current = { x: e.clientX, y: e.clientY };
    if (play !== 'stopped') return;
    const capture = () => (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const w = toWorld(e.clientX, e.clientY);
    if (e.button === 0 && tool === 'paint') {
      if (!paintTarget) return toast('Add a tilemap to paint into', 'info');
      if (!w) return;
      painting.current = { last: null, erase: e.altKey || !brushKind, map: paintTarget };
      capture();
      return paintAt(w);
    }
    if (e.button === 0 && tool === 'move') {
      const hit = hitAt(e.clientX, e.clientY);
      let node = hit ? stage.nodes[hit] : undefined;
      if (!w) return;
      // A block of a solid map (not background art) moves on its own; a node on top of it still wins.
      if (!node || isTilemap(node)) {
        const cell = cellAt(stage, w);
        if (cell && !isBackgroundArt(cell.map)) {
          dispatch({ type: 'select', selection: { type: 'cell', id: cell.map.id, x: cell.x, y: cell.y } });
          movingBlock.current = { map: cell.map, cell: { x: Math.floor(w.x), y: Math.floor(w.y) } };
          return capture();
        }
        // Background art and empty space don't move with this tool.
        if (node && isBackgroundArt(node)) node = undefined;
      }
      if (!node) return;
      dispatch({ type: 'select', selection: { type: 'instance', id: node.id } });
      if (node.id === stage.rootId || !isKindOf(node.kind, 'Node2D')) return;
      moving.current = { id: node.id, start: resolveVec(node, 'position', { x: 0, y: 0 }), at: w };
      return capture();
    }
    if (tool === 'pan' || e.button === 1 || e.button === 2) {
      drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
      return capture();
    }
    if (tool !== 'select') return;
    const hit = hitAt(e.clientX, e.clientY);
    // A block is selected like anything else: a node standing on it still wins, and
    // background art selects its tilemap (its cells aren't blocks anything meets).
    if (e.button === 0 && w && (!hit || isTilemap(stage.nodes[hit]))) {
      const cell = cellAt(stage, w);
      if (cell && !isBackgroundArt(cell.map)) return dispatch({ type: 'select', selection: { type: 'cell', id: cell.map.id, x: cell.x, y: cell.y } });
    }
    if (hit) dispatch({ type: 'select', selection: { type: 'instance', id: hit } });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const w = toWorld(e.clientX, e.clientY);
    if (hudPosRef.current) hudPosRef.current.textContent = w ? `x ${w.x.toFixed(1)}  y ${w.y.toFixed(1)}` : 'x —  y —';
    if (paintMode) {
      const cell = w && { x: Math.floor(w.x), y: Math.floor(w.y) };
      if (cell?.x !== ghost?.x || cell?.y !== ghost?.y) setGhost(cell);
      if (e.altKey !== erasing) setErasing(e.altKey);
    }
    if (!w) return;
    if (painting.current) return paintAt(w);
    if (moving.current) return moveAt(w);
    if (movingBlock.current) return moveBlockAt(w);
    const d = drag.current;
    if (!d) return;
    const t = tilesPerPx();
    setView((v) => ({ ...v, x: d.vx - (e.clientX - d.x) * t, y: d.vy - (e.clientY - d.y) * t }));
  };

  const onWheel = (e: React.WheelEvent) => {
    if (play !== 'stopped') return;
    const i = ZOOMS.indexOf(view.zoom);
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 1 : i) + (e.deltaY < 0 ? 1 : -1)))];
    if (next !== view.zoom) setView((v) => ({ ...v, zoom: next }));
  };

  // ── Toolbar tooltips: what each tool does, shown right away under its button ──
  // Anchored to the button's left edge, or to its right edge when it would run past the panel.
  const [tip, setTip] = useState<{ label: string; key: string; desc: string; left?: number; right?: number } | null>(null);
  const tipProps = (label: string, key: string, desc: string) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      const b = e.currentTarget.getBoundingClientRect();
      const area = areaRef.current?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
      const fits = b.left + TIP_MAX_W + 8 <= area.right;
      setTip({ label, key, desc, ...(fits ? { left: b.left - area.left } : { right: Math.max(0, area.right - b.right) }) });
    },
    onMouseLeave: () => setTip(null),
  });

  /** Engine report → the thing it's about: select the node (or its class), center on it, open the behavior. */
  const goTo = (entity: string, behavior: string) => {
    const owner = behavior.includes('.') ? behavior.slice(0, behavior.lastIndexOf('.')) : '';
    if (entity && stage.nodes[entity]) {
      dispatch({ type: 'select', selection: { type: 'instance', id: entity } });
      const e = snapshot?.entities.find((x) => x.id === entity);
      if (e && play === 'stopped' && e.rect[2] > e.rect[0]) setView((v) => ({ ...v, x: (e.rect[0] + e.rect[2]) / 2, y: (e.rect[1] + e.rect[3]) / 2 }));
    } else if (entity && project.globals[entity]) dispatch({ type: 'select', selection: { type: 'global', id: entity } });
    // No entity (a behavior not shipped yet): behaviors belong to classes, so open the class.
    else if (owner && hasKind(owner)) dispatch({ type: 'select', selection: { type: 'class', kind: owner } });
    if (behavior) requestAnimationFrame(() => requestBehavior(behavior));
  };
  const GoTo = ({ entity, behavior }: { entity: string; behavior: string }) => (
    <button className="report-goto" title={`Go to ${behavior || 'it'}${entity && stage.nodes[entity] ? ` on ${stage.nodes[entity].name}` : ''}: select it and open the behavior`} onClick={() => goTo(entity, behavior)}>
      Go to
      <Icon name="chevronRight" size={10} />
    </button>
  );

  fitRef.current = () => fit();
  const fit = () => {
    const p = resolveVec(cameraNode, 'position', { x: 10, y: 12 });
    setView({ x: p.x, y: p.y, zoom: 1 });
  };

  // ── HUD data ──
  // The HUD follows whatever costs a life (`uses_lives`), the way the engine does: not a class name.
  const has = (n: SceneNode, key: string) => allFields(n.kind).some((f) => f.key === key);
  const flag = (n: SceneNode, key: string) => (n.values[key] ?? classDefault(n.kind, key)) === true;
  const player = snapshot?.entities.find((x) => stage.nodes[x.id] && flag(stage.nodes[x.id], 'uses_lives'));
  const coinIds = Object.values(stage.nodes).filter((n) => has(n, 'collected')).map((n) => n.id);
  const collected = snapshot?.entities.filter((x) => coinIds.includes(x.id) && x.hidden).length ?? 0;
  const gameLive = gameNode ? snapshot?.entities.find((x) => x.id === gameNode.id)?.fields : undefined;
  // What the player carries (possession.rs): held items by class, and power-ups still running.
  const carried = (() => {
    if (!player) return [];
    const by = new Map<string, number>();
    for (const x of snapshot?.entities ?? []) {
      const f = x.fields ?? {};
      if ((f.owner as { ref?: string } | undefined)?.ref !== player.id || f.spent === true) continue;
      const kind = stage.nodes[x.id]?.kind;
      if (!kind || !hasKind(kind) || allFields(kind).some((f) => f.key === 'slots')) continue;
      by.set(kind, (by.get(kind) ?? 0) + 1);
    }
    return [...by].map(([kind, n]) => ({ kind, n }));
  })();
  const unimplemented = snapshot?.unimplemented ?? [];
  const faults = play === 'stopped' ? [] : (snapshot?.faults ?? []);
  const diagnostics = snapshot?.diagnostics ?? [];
  useEffect(() => {
    if (snapshot) publishFindings(snapshot.diagnostics ?? []);
    publishLive(play === 'stopped' ? null : (snapshot?.entities ?? null));
  }, [snapshot, play]);
  const zoomPct = Math.round((play === 'stopped' ? view.zoom : (snapshot?.view.zoom ?? 1)) * 100);

  const shownFaults = faults.slice(-3);
  const reportCount = diagnostics.length + unimplemented.length + shownFaults.length;
  const reportTone: 'bad' | 'warn' | 'info' =
    diagnostics.some((d) => d.level === 'error' || d.code === 'stale') || shownFaults.some((f) => f.kind !== 'checkpoint')
      ? 'bad'
      : diagnostics.length > 0 || shownFaults.length > 0
        ? 'warn'
        : 'info';

  return (
    <section className="viewport">
      <div className="titlebar">Stage</div>
      <div className="viewport-toolbar">
        <div className="tool-group">
          {TOOLS.map((t) => (
            <button key={t.id} className={`tool-btn ${tool === t.id ? 'active' : ''}`} aria-label={t.label} {...tipProps(t.label, keyLabel(t.key), t.desc)} onClick={() => setTool(t.id)}>
              <Icon name={t.icon} size={20} />
            </button>
          ))}
        </div>
        <div className="tool-group">
          <button className={`tool-btn ${grid ? 'on' : ''}`} aria-label="Grid" {...tipProps('Grid', 'G', `Show the tile grid over the stage. The button is lit when it's on.`)} onClick={() => setGrid(!grid)}>
            <Icon name="grid" size={20} />
          </button>
          <button className={`tool-btn ${snap ? 'on' : ''}`} aria-label="Snap to tiles" {...tipProps('Snap to tiles', 'S', `Moved nodes land on whole tiles. Blocks always snap. Lit when on.`)} onClick={() => setSnap(!snap)}>
            <Icon name="magnet" size={20} />
          </button>
        </div>
        <div className="toolbar-spacer" />
        <div className="viewport-meta">
          <span className="meta-chip">
            <Icon name="camera" size={24} />
            {cameraNode?.name ?? 'No camera'} · {res.x}×{res.y}
          </span>
          <span className="meta-chip mono">{zoomPct}%</span>
          <button className="tool-btn" aria-label="Fit to camera" {...tipProps('Fit to camera', '', 'Go back to the stage camera\'s view at 100%.')} onClick={fit} disabled={play !== 'stopped'}>
            <Icon name="fit" size={20} />
          </button>
        </div>
      </div>

      <div
        className={`viewport-area ${grid ? 'with-grid' : ''} ${paintMode ? 'painting' : ''}`}
        ref={areaRef}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => {
          endGesture();
          onRightUp(e);
        }}
        onPointerCancel={endGesture}
        onPointerLeave={() => {
          if (hudPosRef.current) hudPosRef.current.textContent = 'x —  y —';
          setGhost(null);
        }}
        onContextMenu={(e) => {
          // The menu opens on release (above), so right-drag can still pan.
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="ruler ruler-x" aria-hidden />
        <div className="ruler ruler-y" aria-hidden />
        {paintMode && (
          <div className="paint-palette" onPointerDown={(e) => e.stopPropagation()}>
            <div className="paint-head">
              <Icon name="brush" size={12} exact />
              <span>Painting into</span>
            </div>
            {maps.length === 0 ? (
              <div className="paint-empty">
                No tilemap in {stage.name} yet.
                <button className="btn sm" onClick={() => dispatch({ type: 'addNode', kind: 'Tilemap', parentId: stage.rootId })} disabled={!hasKind('Tilemap')} title={hasKind('Tilemap') ? '' : 'Add Tilemap to the project from the Library first'}>
                  <Icon name="tilemap" size={12} exact /> Add a tilemap
                </button>
              </div>
            ) : (
              <>
                <div className="paint-target">
                  <Select
                    value={paintTarget?.id ?? ''}
                    options={maps.map((m) => ({ value: m.id, label: m.name, detail: isBackgroundArt(m) ? 'background art' : '' }))}
                    onChange={(id) => setPaintMapId(id)}
                  />
                </div>
                {paintTarget && isBackgroundArt(paintTarget) && <div className="paint-note">Background art: drawn behind everything, nothing collides with it.</div>}
                <div className="paint-blocks">
                  {blocks.map((b) => (
                    <button
                      key={b.kind}
                      className={`paint-block ${brushKind === b.kind ? 'on' : ''} ${b.registered ? '' : 'unregistered'}`}
                      title={`${getKind(b.kind).description}${b.registered ? '' : ' · from the library: picking it adds it to your project'}`}
                      onClick={() => pickBrush(b.kind)}
                    >
                      <Icon name={getKind(b.kind).icon} size={22} art />
                      <span>{b.label}</span>
                    </button>
                  ))}
                  <button className={`paint-block eraser ${brush === '' ? 'on' : ''}`} title="Erase (or hold ⌥ while painting)" onClick={() => setBrush('')}>
                    <Icon name="x" size={16} exact />
                    <span>Erase</span>
                  </button>
                </div>
              </>
            )}
            <div className="paint-foot">{paintTarget ? 'Drag to paint, in any direction · ⌥ erases · click a block with Select to edit it' : 'Add a tilemap to paint into.'}</div>
          </div>
        )}
        <div className={`camera-frame ${play !== 'stopped' ? 'playing' : ''}`} style={{ width: frame.w, height: frame.h }} onPointerDown={onPointerDown}
          onWheel={onWheel}
          onDoubleClick={(e) => {
            // Double-click a painted cell to open just that cell.
            if (tool !== 'select' || play !== 'stopped') return;
            const w = toWorld(e.clientX, e.clientY);
            const cell = w && cellAt(stage, w);
            if (cell) dispatch({ type: 'select', selection: { type: 'cell', id: cell.map.id, x: cell.x, y: cell.y } });
          }}
        >
          <canvas ref={gameRef} className={`game-canvas tool-${tool}`} />
          <canvas ref={overlayRef} className="overlay-canvas" />
          {paintMode && ghost && paintTarget && snapshot?.loaded && (
            // The cell the brush will hit (red while erasing). A plain box, so moving it redraws nothing else.
            <span
              className={`paint-ghost ${erasing || !brushKind ? 'erase' : ''}`}
              style={(() => {
                const k = frame.w / snapshot.view.frame[0];
                const px = snapshot.view.scale * k;
                return { left: (ghost.x * snapshot.view.scale - snapshot.view.origin[0]) * k, top: (ghost.y * snapshot.view.scale - snapshot.view.origin[1]) * k, width: px, height: px };
              })()}
            />
          )}
          <span className="corner tl" />
          <span className="corner tr" />
          <span className="corner bl" />
          <span className="corner br" />

          <div className="frame-label">
            <Icon name="camera" size={16} />
            {play === 'stopped' ? 'Editor view' : 'Camera'}
          </div>

          {play !== 'stopped' && (
            <>
              <div className="live-badge">
                <span className="live-dot" />
                {play === 'running' ? 'Playing' : `Paused · tick ${snapshot?.tick ?? 0}`}
              </div>
              <div className="game-hud">
                <span className="hud-hearts">
                  {Array.from({ length: Math.max(0, Math.round(player?.health ?? 0)) }, (_, i) => (
                    <span key={i} className="heart" />
                  ))}
                </span>
                {carried.length > 0 && (
                  <span className="hud-items">
                    {carried.map(({ kind, n }) => (
                      <span key={kind} className="hud-item" title={`${getKind(kind).label}${n > 1 ? ` ×${n}` : ''}`}>
                        <Icon name={getKind(kind).icon} size={16} art />
                        {n > 1 && <span className="hud-item-n">{n}</span>}
                      </span>
                    ))}
                  </span>
                )}
                {gameLive ? (
                  <span className="hud-run">
                    {Number(gameValue('starting_lives', 3)) > 0 && (
                      <span className="hud-lives" title="Lives (Game)">
                        <Icon name="player" size={16} art />×{Number(gameLive.lives ?? 0)}
                      </span>
                    )}
                    <span className="hud-coins" title="Coins this run (Game)">
                      <Icon name="collectible" size={16} art />
                      {Number(gameLive.coins ?? 0)}
                    </span>
                    <span className="hud-score" title="Score (Game)">{Number(gameLive.score ?? 0)}</span>
                  </span>
                ) : (
                  coinIds.length > 0 && (
                    <span className="hud-coins">
                      <Icon name="collectible" size={16} art />
                      {collected}/{coinIds.length}
                    </span>
                  )
                )}
              </div>
            </>
          )}

          {!eng && (
            <div className="frame-empty">
              <div className="frame-empty-title">{loadError ? 'Engine failed to load' : 'Starting the engine…'}</div>
              {loadError && <div className="frame-empty-sub">{loadError}</div>}
            </div>
          )}

          <div className="toasts">
            {toasts.map((t) => (
              <div key={t.id} className={`toast ${t.tone}`}>
                {t.text}
              </div>
            ))}
          </div>
        </div>

        {reportCount > 0 && (
          <div className={`report-drawer ${reportOpen ? 'open' : ''} tone-${reportTone}`}>
            <button
              className="report-caret"
              title={reportOpen ? 'Hide the engine report' : `Show the engine report: ${reportCount} item${reportCount === 1 ? '' : 's'}`}
              aria-expanded={reportOpen}
              onClick={() => setReportOpen((o) => !o)}
            >
              <Icon name="chevronRight" size={12} />
              <span className="report-count">{reportCount}</span>
              <span className="report-caret-label">{reportTone === 'bad' ? 'errors' : reportTone === 'warn' ? 'warnings' : 'report'}</span>
            </button>
            <div className="report-body" aria-hidden={!reportOpen}>
              <div className="report-head">
                <span>Engine report</span>
                <span className="report-head-note">{reportCount} item{reportCount === 1 ? '' : 's'}</span>
              </div>
              <div className="engine-report">
                {diagnostics.map((d, i) => (
                  <div key={`d${i}`} className={`report-row ${d.code === 'stale' || d.code === 'outdated' || d.code === 'unverified' ? 'stale' : d.level}`} title={DIAG_HELP[d.code] ?? DIAG_HELP[d.level]}>
                    <span className="report-tag">{d.code === 'stale' || d.code === 'outdated' || d.code === 'unverified' ? d.code : d.level === 'error' ? 'off' : 'warn'}</span>
                    <span className="mono">{d.behavior}</span>
                    <span className="report-msg">
                      <Prose text={d.message} />
                      {d.count > 1 ? ` (×${d.count})` : ''}
                    </span>
                    <GoTo entity={d.entity} behavior={d.behavior} />
                  </div>
                ))}
                {unimplemented.map((k) => (
                  <div key={k} className="report-row unshipped" title="The kernel skips behaviors that have no implementation yet. An agent will ship these.">
                    <span className="report-tag">not shipped</span>
                    <span className="mono">{k}</span>
                    <span className="tree-spacer" />
                    <GoTo entity="" behavior={k} />
                  </div>
                ))}
                {faults.slice(-3).map((f, i) => (
                  <div key={i} className={`report-row fault ${f.kind}`} title={`tick ${f.tick}${f.kind === 'checkpoint' ? ' · a checkpoint is verified, not enforced: nothing was rolled back' : ''}`}>
                    <span className="report-tag">{f.kind === 'checkpoint' ? 'checkpoint' : 'fault'}</span>
                    <span className="mono">{f.behavior}</span>
                    <span className="report-msg"><Prose text={f.message} /></span>
                    <GoTo entity={f.entity} behavior={f.behavior} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="viewport-hud">
          <span className="mono" ref={hudPosRef}>x —  y —</span>
          <span className="hud-sep" />
          <span>tiles</span>
          <span className="hud-sep" />
          <span>{play !== 'stopped' ? 'Esc to stop' : TOOLS.find((t) => t.id === tool)!.hint}</span>
        </div>

        {tip && (
          <div className="tool-tip" style={{ left: tip.left, right: tip.right, top: 8 }} role="tooltip">
            <div className="tool-tip-head">
              <span>{tip.label}</span>
              {tip.key && <kbd>{tip.key}</kbd>}
            </div>
            <p>{tip.desc}</p>
          </div>
        )}

        {updatedAt && (
          <div className="last-updated" title={`Scene last sent to the engine: ${updatedAt.toLocaleString()}`}>
            <span className="last-updated-label">Last updated</span>
            <span className="last-updated-time">{updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          </div>
        )}
      </div>
    </section>
  );
}
