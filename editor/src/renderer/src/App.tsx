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
import { AppearanceHost } from './components/Appearance';
import { Orchestrator } from './components/Orchestrator';
import { trackPointer } from './components/drag';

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

export function App() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [panelWidth, setPanelWidth] = useState(400);
  const [treeHeight, setTreeHeight] = useState(260);

  syncProject(state.project); // registry reflects this project's classes + defaults
  const stage = activeStage(state);
  const gov = useGovernance(state.project, dispatch);
  const [shipOpen, setShipOpen] = useState(false);

  // Keep the project across reloads (debounced).
  useEffect(() => {
    const t = setTimeout(() => saveProject(state.project), 400);
    return () => clearTimeout(t);
  }, [state.project]);

  const dragPanel = useDrag(useCallback((d: number) => setPanelWidth((w) => clamp(w - d, 320, 720)), []), 'x');
  // The node tree sits under the View: dragging the splitter down makes it shorter.
  const dragTree = useDrag(useCallback((d: number) => setTreeHeight((h) => clamp(h - d, 140, 560)), []), 'y');

  // Hotkeys (actions.ts). Read the latest state through a ref so the listener stays put.
  const live = useRef({ state, dispatch });
  live.current = { state, dispatch };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => handleHotkey(e, live.current);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [shortcuts, setShortcuts] = useState(false);
  useEffect(() => {
    const onUi = (e: Event) => (e as CustomEvent).detail === 'shortcuts' && setShortcuts((v) => !v);
    window.addEventListener(UI_EVENT, onUi);
    return () => window.removeEventListener(UI_EVENT, onUi);
  }, []);

  return (
    <div
      className="app"
      style={{ ['--panel-w' as string]: `${panelWidth}px` }}
      onContextMenu={(e) => {
        // Text fields keep the system menu (copy, paste); everything else gets the editor's.
        if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
        openMenu(e, appMenu({ state, dispatch }));
      }}
    >
      <TopBar state={state} dispatch={dispatch} agents={gov.running ? gov.agents.filter((a) => a.state !== 'done' && a.state !== 'failed').length : 0} onShip={() => setShipOpen(true)} />
      <main className="workspace">
        <div className="center-column">
          <Viewport state={state} stage={stage} dispatch={dispatch} />
          <div className="splitter splitter-y" onPointerDown={dragTree} />
          <section className="dock" style={{ height: treeHeight }}>
            <SceneTree stage={stage} state={state} dispatch={dispatch} />
          </section>
        </div>
        <div className="splitter splitter-x" onPointerDown={dragPanel} />
        <aside className="side-panel">
          <section className="dock dock-fill">
            <Inspector state={state} stage={stage} dispatch={dispatch} />
          </section>
          <Orchestrator gov={gov} onOpen={() => setShipOpen(true)} />
        </aside>
      </main>
      <StatusBar state={state} />
      {shipOpen && <ShipPanel gov={gov} onClose={() => setShipOpen(false)} />}
      {shortcuts && <Shortcuts state={state} dispatch={dispatch} onClose={() => setShortcuts(false)} />}
      <ContextMenuHost />
      <AppearanceHost state={state} dispatch={dispatch} />
    </div>
  );
}
