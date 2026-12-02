import { Icon } from './icons';
import { menuOrigin, openMenu } from './ContextMenu';
import { openAppearance } from './Appearance';
import { useEffect, useRef, useState, type Dispatch } from 'react';
import type { EditorAction, EditorState } from '../model/store';
import type { Stage } from '../model/types';

/**
 * Stage tabs: as many as you like. The strip scrolls sideways (mouse wheel works)
 * and keeps the active tab in view; the + stays put. Double-click a tab to rename
 * it; × removes it (asking first if it has anything in it).
 */
function StageTabs({ stages, active, dispatch }: { stages: Stage[]; active: string; dispatch: Dispatch<EditorAction> }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [edge, setEdge] = useState({ left: false, right: false });

  const measure = () => {
    const el = scroller.current;
    if (el) setEdge({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  };
  useEffect(() => {
    scroller.current?.querySelector('.stage-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    measure();
  }, [active, stages.length]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const remove = (st: Stage) => {
    const things = Object.keys(st.nodes).length - 1;
    if (things > 0 && !window.confirm(`Remove ${st.name} and the ${things} node${things === 1 ? '' : 's'} in it? Anything that leads to it (like a Goal's next stage) will lead nowhere.`)) return;
    dispatch({ type: 'removeStage', id: st.id });
  };
  const commit = () => {
    if (renaming && draft.trim()) dispatch({ type: 'renameStage', id: renaming, name: draft });
    setRenaming(null);
  };

  return (
    <nav className={`stage-tabs ${edge.left ? 'fade-left' : ''} ${edge.right ? 'fade-right' : ''}`}>
      <div
        className="stage-tabs-scroll"
        ref={scroller}
        onScroll={measure}
        onWheel={(e) => {
          if (scroller.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) scroller.current.scrollLeft += e.deltaY;
        }}
      >
        {stages.map((st) =>
          renaming === st.id ? (
            <input
              key={st.id}
              className="stage-tab-input"
              autoFocus
              value={draft}
              size={Math.max(4, draft.length)}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') setRenaming(null);
              }}
            />
          ) : (
            <div
              key={st.id}
              className={`stage-tab ${st.id === active ? 'active' : ''}`}
              title={`${st.name}: double-click to rename`}
              onContextMenu={(e) =>
                openMenu(e, [
                  { heading: st.name },
                  { label: 'Open', icon: 'stage', disabled: st.id === active, onSelect: () => dispatch({ type: 'setStage', id: st.id }) },
                  {
                    label: 'Rename',
                    icon: 'brush',
                    onSelect: () => {
                      setDraft(st.name);
                      setRenaming(st.id);
                    },
                  },
                  { label: 'Icon & colour…', icon: 'brush', onSelect: () => openAppearance(menuOrigin(), { type: 'stage', id: st.id }) },
                  { label: 'New stage', icon: 'plus', onSelect: () => dispatch({ type: 'addStage' }) },
                  'sep',
                  { label: 'Remove stage', icon: 'trash', danger: true, disabled: stages.length <= 1, hint: stages.length <= 1 ? 'A project always has one stage.' : undefined, onSelect: () => remove(st) },
                ])
              }
            >
              <button
                className="stage-tab-name"
                onClick={() => dispatch({ type: 'setStage', id: st.id })}
                onDoubleClick={() => {
                  setDraft(st.name);
                  setRenaming(st.id);
                }}
              >
                {(st.appearance?.icon || st.appearance?.color) && (
                  <span className="stage-tab-icon" style={st.appearance.color ? { color: st.appearance.color } : undefined}>
                    <Icon name={st.appearance.icon ?? 'stage'} size={14} exact />
                  </span>
                )}
                {st.name}
              </button>
              {stages.length > 1 && (
                <button className="stage-tab-close" title={`Remove ${st.name}`} onClick={() => remove(st)}>
                  <Icon name="x" size={10} />
                </button>
              )}
            </div>
          ),
        )}
      </div>
      <button className="icon-btn ghost sm stage-add" title="New stage" onClick={() => dispatch({ type: 'addStage' })}>
        <Icon name="plus" size={16} />
      </button>
    </nav>
  );
}

export function TopBar({ state, dispatch, agents, onShip }: { state: EditorState; dispatch: Dispatch<EditorAction>; agents: number; onShip: () => void }) {
  const stages = state.project.stages;
  let shipping = 0;
  let failing = 0;
  for (const list of Object.values(state.project.behaviors))
    for (const b of list) {
      if (b.draft) continue;
      if (b.status === 'shipping') shipping++;
      if (b.status === 'failing') failing++;
    }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <div className="brand-mark">
            <Icon name="brand" size={16} />
          </div>
          <span className="brand-name">Akimbo</span>
        </div>
        <button className="project-switch">
          <span>{state.project.name}</span>
          <Icon name="chevronDown" size={12} />
        </button>
        <StageTabs stages={stages} active={state.stageId} dispatch={dispatch} />
      </div>


      <div className="transport">
        <button className={`transport-btn play ${state.play === 'running' ? 'active' : ''}`} title={state.play === 'running' ? 'Pause' : 'Play stage'} onClick={() => dispatch({ type: 'togglePlay' })}>
          {state.play === 'running' ? <Icon name="pause" size={20} /> : <Icon name="play" size={20} />}
        </button>
        <button className="transport-btn" title="Step one tick" disabled={state.play === 'running'} onClick={() => dispatch({ type: 'stepTick' })}>
          <Icon name="step" size={20} />
        </button>
        <button className="transport-btn" title="Stop" disabled={state.play === 'stopped'} onClick={() => dispatch({ type: 'stopPlay' })}>
          <Icon name="stop" size={20} />
        </button>
      </div>

      <div className="topbar-right">
        <button className="agent-pill" title="Agent activity: open the Ship panel" onClick={onShip}>
          <Icon name="agent" size={20} />
          <span>{agents > 0 ? `${agents} agent${agents === 1 ? '' : 's'} at work` : shipping > 0 ? `${shipping} shipping` : 'Agents idle'}</span>
          {(agents > 0 || shipping > 0) && <span className="pulse" />}
          {failing > 0 && <span className="pill-badge danger">{failing} failing</span>}
        </button>
        <button className="btn primary" onClick={onShip} title="Plan and ship: node agents implement changed contracts">
          <Icon name="ship" size={20} />
          Ship
        </button>
      </div>
    </header>
  );
}
