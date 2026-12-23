import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { Viewport } from './components/Viewport';
import { SceneTree } from './components/SceneTree';
import { Inspector } from './components/Inspector';
import { StatusBar } from './components/StatusBar';
import { activeStage, initialState, reducer, saveProject } from './model/store';
import { ShipPanel } from './components/ShipPanel';
import { useGovernance } from './governance/useGovernance';
import { syncProject } from './model/kinds';
import { ContextMenuHost, openMenu } from './components/ContextMenu';
import { appMenu, handleHotkey, UI_EVENT } from './components/actions';
import { Shortcuts } from './components/Shortcuts';
import { Guide } from './components/Guide';
import { Docs } from './components/Docs';
import { ArtStudio } from './components/ArtStudio';
import { AppearanceHost } from './components/Appearance';
import { Orchestrator } from './components/Orchestrator';
import { trackPointer } from './components/drag';
import { NativeApp } from './components/NativeApp';

/** Drag handle that reports pointer deltas along one axis. */
function useDrag(onDelta: (d: number) => void, axis: 'x' | 'y') {
  const last = useRef(0);
  return useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      last.current = axis === 'x' ? e.clientX : e.clientY;
      document.body.classList.add(axis === 'x' ? 'resizing-x' : 'resizing-y');
      trackPointer(
        e,
        (ev) => {
          const p = axis === 'x' ? ev.clientX : ev.clientY;
          onDelta(p - last.current);
          last.current = p;
        },
        () => document.body.classList.remove('resizing-x', 'resizing-y'),
      );
    },
    [onDelta, axis],
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Panel proportions: the Inspector's share of the width, the Browser's share of the left column. */
type Layout = { panel: number; tree: number };
const DEFAULT_LAYOUT: Layout = { panel: 0.375, tree: 0.44 };
const LAYOUT_KEY = 'akimbo.layout.v1';

function loadLayout(): Layout {
  try {
    const l = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null') as Partial<Layout> | null;
    const ok = (v: unknown): v is number => typeof v === 'number' && v > 0.05 && v < 0.95;
    return { panel: ok(l?.panel) ? l.panel : DEFAULT_LAYOUT.panel, tree: ok(l?.tree) ? l.tree : DEFAULT_LAYOUT.tree };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

/** Why the last edit didn't happen, for a few seconds. */
function Refused({ refused }: { refused?: { text: string; n: number } }) {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (!refused) return;
    setShown(refused.n);
    const t = setTimeout(() => setShown(null), 5000);
    return () => clearTimeout(t);
  }, [refused]);
  if (!refused || shown !== refused.n) return null;
  return (
    <div className="refused" role="alert" onClick={() => setShown(null)}>
      <span className="toast bad">Couldn’t do that: {refused.text}</span>
    </div>
  );
}

/** A seam between panels. Only the grip in its middle drags; double-click it to restore the default split. */
function Splitter({ axis, onPointerDown, onReset }: { axis: 'x' | 'y'; onPointerDown: (e: React.PointerEvent) => void; onReset: () => void }) {
  return (
    <div className={`splitter splitter-${axis}`}>
      <div className="splitter-grip" onPointerDown={onPointerDown} onDoubleClick={onReset} title="Drag to resize · double-click to reset" />
    </div>
  );
}

export function App() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  // Panel sizes are proportions of the window, so a resize keeps the layout; only the grips change them.
  const [layout, setLayout] = useState(loadLayout);
  const workspace = useRef<HTMLElement>(null);
  const column = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      /* storage unavailable: the layout just isn't remembered */
    }
  }, [layout]);

  syncProject(state.project); // registry reflects this project's classes + defaults
  const stage = activeStage(state);
  const gov = useGovernance(state.project, dispatch);
  const [shipOpen, setShipOpen] = useState(false);

  // Keep the project across reloads (debounced).
  useEffect(() => {
    const t = setTimeout(() => saveProject(state.project), 400);
    return () => clearTimeout(t);
  }, [state.project]);

  const dragPanel = useDrag(
    useCallback((d: number) => {
      const w = workspace.current?.clientWidth ?? 0;
      if (w) setLayout((l) => ({ ...l, panel: clamp(l.panel - d / w, 320 / w, 0.6) }));
    }, []),
    'x',
  );
  // The browser sits under the stage: dragging the grip down makes it shorter.
  const dragTree = useDrag(
    useCallback((d: number) => {
      const h = column.current?.clientHeight ?? 0;
      if (h) setLayout((l) => ({ ...l, tree: clamp(l.tree - d / h, 140 / h, 0.75) }));
    }, []),
    'y',
  );

  // Hotkeys (actions.ts). Read the latest state through a ref so the listener stays put.
  const live = useRef({ state, dispatch });
  live.current = { state, dispatch };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => handleHotkey(e, live.current);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [shortcuts, setShortcuts] = useState(false);
  /** The open Guide page ('' = where it was), or null when closed. */
  const [guide, setGuide] = useState<string | null>(null);
  /** The open Docs page ('' = where it was), or null when closed. */
  const [docs, setDocs] = useState<string | null>(null);
  /** The Art Studio: the sheet it opens on ('' = last one, 'new' = make one), or null when closed. */
  const [art, setArt] = useState<string | null>(null);
  useEffect(() => {
    const onUi = (e: Event) => {
      const what = String((e as CustomEvent).detail);
      if (what === 'shortcuts') setShortcuts((v) => !v);
      else if (what === 'guide') setGuide((g) => (g === null ? '' : null));
      else if (what.startsWith('guide:')) setGuide(what.slice(6));
      else if (what === 'docs') setDocs((d) => (d === null ? '' : null));
      else if (what.startsWith('docs:')) setDocs(what.slice(5));
      else if (what === 'art') setArt((a) => (a === null ? '' : null));
      else if (what.startsWith('art:')) setArt(what.slice(4));
    };
    window.addEventListener(UI_EVENT, onUi);
    return () => window.removeEventListener(UI_EVENT, onUi);
  }, []);

  return (
    <div
      className="app"
      style={{ ['--panel-w' as string]: `${layout.panel * 100}%`, ['--tree-h' as string]: `${layout.tree * 100}%` }}
      onContextMenu={(e) => {
        // Text fields keep the system menu (copy, paste); everything else gets the editor's.
        if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
        openMenu(e, appMenu({ state, dispatch }));
      }}
    >
      <TopBar state={state} dispatch={dispatch} agents={gov.running ? gov.agents.filter((a) => a.state !== 'done' && a.state !== 'failed').length : 0} onShip={() => setShipOpen(true)} />
      <main className="workspace" ref={workspace}>
        <div className="center-column" ref={column}>
          <Viewport state={state} stage={stage} dispatch={dispatch} />
          <Splitter axis="y" onPointerDown={dragTree} onReset={() => setLayout((l) => ({ ...l, tree: DEFAULT_LAYOUT.tree }))} />
          <section className="dock">
            <SceneTree stage={stage} state={state} dispatch={dispatch} />
          </section>
        </div>
        <Splitter axis="x" onPointerDown={dragPanel} onReset={() => setLayout((l) => ({ ...l, panel: DEFAULT_LAYOUT.panel }))} />
        <aside className="side-panel">
          <section className="dock dock-fill">
            <Inspector state={state} stage={stage} dispatch={dispatch} />
          </section>
          <Orchestrator gov={gov} onOpen={() => setShipOpen(true)} />
        </aside>
      </main>
      <StatusBar state={state} />
      {shipOpen && <ShipPanel gov={gov} project={state.project} onClose={() => setShipOpen(false)} />}
      {shortcuts && <Shortcuts state={state} dispatch={dispatch} onClose={() => setShortcuts(false)} />}
      {guide !== null && <Guide start={guide || undefined} project={state.project} dispatch={dispatch} onClose={() => setGuide(null)} />}
      {docs !== null && <Docs start={docs || undefined} project={state.project} onClose={() => setDocs(null)} />}
      {art !== null && <ArtStudio project={state.project} dispatch={dispatch} start={art || undefined} onClose={() => setArt(null)} />}
      <Refused refused={state.refused} />
      <NativeApp state={state} dispatch={dispatch} />
      <ContextMenuHost />
      <AppearanceHost state={state} dispatch={dispatch} />
    </div>
  );
}
