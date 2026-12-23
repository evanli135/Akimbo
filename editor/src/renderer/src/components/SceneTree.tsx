import { Prose } from './syntax';
import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { allKinds, displayName, effectiveBehaviors, libraryKinds, getKind, isKindOf, scopeOf, subclasses } from '../model/kinds';
import { instancesOf, type EditorAction, type EditorState } from '../model/store';
import type { Appearance, Category, NodeKindDef, SceneNode, Stage } from '../model/types';
import { Icon } from './icons';
import { useDismiss, useFloating } from './Dropdown';
import { KindIcon } from './KindIcon';
import { useTypeahead } from './Combobox';
import { Library } from './Library';
import { menuOrigin, openMenu } from './ContextMenu';
import { openAppearance } from './Appearance';
import { classMenu, instanceMenu, UI_EVENT } from './actions';
import { blocksUsed, isBackgroundArt, isBlockKind, isTilemap, requestPaint } from '../model/terrain';

const CATEGORY_LABEL: Record<Category, string> = {
  core: 'Core',
  spatial: 'Spatial',
  visual: 'Visual',
  effect: 'Effects',
  block: 'Terrain',
  body: 'Bodies',
  logic: 'Logic',
  possession: 'Possessions',
  system: 'System',
  input: 'Input',
};

type RowStyle = 'instance' | 'class' | 'global';

// ── Menus ────────────────────────────────────────────────────────────────────

function KindMenu({
  title,
  anchor,
  kinds,
  onPick,
  onClose,
  onBrowse,
}: {
  title: string;
  anchor: HTMLElement | null;
  kinds: NodeKindDef[];
  onPick: (kind: string) => void;
  onClose: () => void;
  /** Open the library, for classes the project hasn't registered. */
  onBrowse?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const style = useFloating(anchor, ref, { align: 'right' });
  useDismiss(ref, anchor, onClose);

  const { query, rows, active, setActive, input, Highlight } = useTypeahead(
    kinds,
    (k) => [k.label, k.kind, k.description],
    (k) => onPick(k.kind),
  );

  // Unfiltered: grouped by category. Filtered: one ranked list.
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const g = query.trim() ? '' : CATEGORY_LABEL[r.item.category];
    groups.set(g, [...(groups.get(g) ?? []), r]);
  }
  let i = -1;

  return createPortal(
    <div className="menu add-menu" ref={ref} style={style}>
      <div className="menu-title">{title}</div>
      {input}
      {rows.length === 0 && <div className="dropdown-empty">No node type matches “{query}”</div>}
      {[...groups].map(([cat, list]) => (
        <div key={cat || 'results'} className="menu-group">
          {cat && <div className="menu-group-label">{cat}</div>}
          {list.map(({ item: k, hits }) => {
            const idx = ++i;
            return (
              <button
                key={k.kind}
                className={`menu-item ${idx === active ? 'active' : ''}`}
                onMouseEnter={() => setActive(idx)}
                onClick={() => onPick(k.kind)}
                ref={(el) => idx === active && el?.scrollIntoView({ block: 'nearest' })}
              >
                <KindIcon kind={k.kind} size={28} chip />
                <div className="menu-item-text">
                  <span>
                    <Highlight text={displayName(k.kind)} hits={hits} />
                    {!k.builtin && <em className="custom-tag">custom</em>}
                  </span>
                  <small><Prose text={k.description} /></small>
                </div>
              </button>
            );
          })}
        </div>
      ))}
      {onBrowse && (
        <button className="menu-foot" onClick={onBrowse}>
          <Icon name="library" size={12} />
          <span>More in the library</span>
          <small>only registered classes are listed</small>
        </button>
      )}
    </div>,
    document.body,
  );
}

// ── Rows ─────────────────────────────────────────────────────────────────────

function Row({
  depth,
  style,
  kind,
  name,
  selected,
  open,
  hasKids,
  dim,
  onClick,
  onToggle,
  tag,
  right,
  onContextMenu,
  look,
  abstract,
}: {
  abstract?: boolean;
  onContextMenu?: (e: React.MouseEvent) => void;
  look?: Appearance;
  depth: number;
  style: RowStyle;
  kind: string;
  name: string;
  selected: boolean;
  open: boolean;
  hasKids: boolean;
  dim?: boolean;
  onClick: () => void;
  onToggle: () => void;
  tag?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className={`tree-row row-${style} ${selected ? 'selected' : ''} ${dim ? 'hidden-node' : ''} ${abstract ? 'row-abstract' : ''}`} style={{ paddingLeft: 8 + depth * 18 }} onClick={onClick} onContextMenu={onContextMenu}>
      {Array.from({ length: depth }, (_, i) => (
        <span key={i} className="guide" style={{ left: 17 + i * 18 }} />
      ))}
      <button
        className={`twisty ${hasKids ? '' : 'leaf'} ${open ? 'open' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          if (hasKids) onToggle();
        }}
        tabIndex={-1}
      >
        {hasKids && <Icon name="chevronRight" size={12} />}
      </button>
      <span className={`node-chip chip-${style}`}>
        <KindIcon kind={kind} size={33} look={look} open={open && hasKids} />
      </span>
      <span className="tree-name">{name}</span>
      {tag}
      <span className="tree-spacer" />
      {right}
    </div>
  );
}

function statusOf(node: SceneNode): 'failing' | 'shipping' | 'unshipped' | 'verified' | null {
  const states = effectiveBehaviors(node.kind).map((e) => e.behavior.status);
  if (states.length === 0) return null;
  if (states.includes('failing')) return 'failing';
  if (states.includes('shipping')) return 'shipping';
  if (states.includes('unshipped')) return 'unshipped';
  return 'verified';
}

/** Clickable class pill shown on instance rows: "this is a deployment of X". */
function ClassPill({ kind, state, dispatch }: { kind: string; state: EditorState; dispatch: Dispatch<EditorAction> }) {
  return (
    <button
      className="class-pill"
      title={`Instance of class ${kind}. Click to open the class.`}
      onClick={(e) => {
        e.stopPropagation();
        dispatch({ type: 'select', selection: { type: 'class', kind } });
      }}
      onContextMenu={(e) => openMenu(e, classMenu({ state, dispatch }, kind))}
    >
      <Icon name="classMark" size={8} />
      {kind}
    </button>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

export function SceneTree({ stage, state, dispatch }: { stage: Stage; state: EditorState; dispatch: Dispatch<EditorAction> }) {
  const { project, selection, view, collapsed } = state;
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const addBtn = useRef<HTMLButtonElement>(null);
  const q = query.trim().toLowerCase();
  const matches = (name: string, kind: string) => !q || name.toLowerCase().includes(q) || kind.toLowerCase().includes(q);

  useEffect(() => setMenuOpen(false), [view]);
  useEffect(() => {
    const onUi = (e: Event) => (e as CustomEvent).detail === 'deploy' && setMenuOpen(true);
    window.addEventListener(UI_EVENT, onUi);
    return () => window.removeEventListener(UI_EVENT, onUi);
  }, []);

  // ── Scene view: instance hierarchy ──
  const visibleInstances = useMemo(() => {
    if (!q) return null;
    const keep = new Set<string>();
    for (const n of Object.values(stage.nodes)) {
      if (matches(n.name, n.kind)) {
        let cur: SceneNode | undefined = n;
        while (cur) {
          keep.add(cur.id);
          cur = cur.parent ? stage.nodes[cur.parent] : undefined;
        }
      }
    }
    return keep;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, stage]);

  const renderInstance = (id: string, depth: number): ReactNode => {
    const node = stage.nodes[id];
    if (!node || (visibleInstances && !visibleInstances.has(id))) return null;
    const open = q ? true : !collapsed[id];
    const isRoot = node.parent === null;
    const isVisible = node.values.visible !== false;
    const status = statusOf(node);
    // A tilemap lists the blocks it's painted with; click one to paint it.
    const blocks = isTilemap(node) ? blocksUsed(node) : [];
    return (
      <div key={id}>
        <Row
          depth={depth}
          style="instance"
          kind={node.kind}
          name={isRoot ? stage.name : node.name}
          selected={selection?.type === 'instance' && selection.id === id}
          open={open}
          hasKids={node.children.length > 0 || blocks.length > 0}
          dim={!isVisible}
          onClick={() => dispatch({ type: 'select', selection: { type: 'instance', id } })}
          onContextMenu={(e) => openMenu(e, instanceMenu({ state, dispatch }, id))}
          look={isRoot ? stage.appearance : node.appearance}
          onToggle={() => dispatch({ type: 'toggleExpand', key: id })}
          tag={
            <>
              <ClassPill kind={node.kind} state={state} dispatch={dispatch} />
              {isTilemap(node) && isBackgroundArt(node) && (
                <em className="bg-tag" title="Scenery: drawn behind everything; nothing collides with it">
                  background art
                </em>
              )}
            </>
          }
          right={
            <>
              {status && <span className={`status-dot ${status}`} title={`Behaviors: ${status}`} />}
              {!isRoot && isKindOf(node.kind, 'Node2D') && (
                <button
                  className="row-btn"
                  title={isVisible ? 'Hide' : 'Show'}
                  onClick={(e) => {
                    e.stopPropagation();
                    dispatch({
                      type: 'setField',
                      target: 'instance',
                      id,
                      key: 'visible',
                      value: !isVisible,
                    });
                  }}
                >
                  <Icon name={isVisible ? 'eye' : 'eyeOff'} size={16} />
                </button>
              )}
            </>
          }
        />
        {node.children.length > 0 && open && node.children.map((c) => renderInstance(c, depth + 1))}
        {open &&
          blocks.map(({ kind, count }) => (
            <Row
              key={`block:${kind}`}
              depth={depth + 1}
              style="class"
              kind={kind}
              name={getKind(kind).label}
              selected={false}
              open={false}
              hasKids={false}
              onClick={() => dispatch({ type: 'select', selection: { type: 'class', kind } })}
              onContextMenu={(e) =>
                openMenu(e, [
                  { heading: `${getKind(kind).label} · in ${node.name}` },
                  { label: `Paint ${getKind(kind).label} into ${node.name}`, icon: 'brush', onSelect: () => requestPaint(id, kind) },
                  { label: `Open class ${kind}`, icon: 'classMark', onSelect: () => dispatch({ type: 'select', selection: { type: 'class', kind } }) },
                ])
              }
              onToggle={() => {}}
              tag={<em className="block-tag">block</em>}
              right={
                <>
                  <span className="instance-count" title={`Block class ${kind}: ${count} painted cell${count === 1 ? '' : 's'} in ${node.name}. Click to open the class.`}>
                    {count} {count === 1 ? 'cell' : 'cells'}
                  </span>
                  <span
                    className="row-paint"
                    role="button"
                    title={`Paint ${getKind(kind).label} into ${node.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      requestPaint(id, kind);
                    }}
                  >
                    <Icon name="brush" size={12} />
                  </span>
                </>
              }
            />
          ))}
      </div>
    );
  };

  // ── Classes view: inheritance hierarchy ──
  const classMatches = (kind: string): boolean => matches(kind, kind) || subclasses(kind).some((k) => classMatches(k.kind));

  const renderClass = (def: NodeKindDef, depth: number): ReactNode => {
    if (!classMatches(def.kind)) return null;
    const kids = subclasses(def.kind);
    const key = `class:${def.kind}`;
    const open = q ? true : !collapsed[key];
    const count = instancesOf(project, def.kind).length;
    const descendants = (k: string): number => subclasses(k).reduce((n, c) => n + 1 + descendants(c.kind), 0);
    return (
      // Abstract classes organize: their subtree's guide lines take the family colour.
      <div key={def.kind} className={def.abstract ? 'class-group' : undefined} style={def.abstract ? ({ ['--group-c' as string]: `var(--cat-${def.category})` } as React.CSSProperties) : undefined}>
        <Row
          depth={depth}
          style="class"
          kind={def.kind}
          name={displayName(def.kind)}
          abstract={def.abstract}
          selected={selection?.type === 'class' && selection.kind === def.kind}
          open={open}
          hasKids={kids.length > 0}
          onClick={() =>
            dispatch({
              type: 'select',
              selection: { type: 'class', kind: def.kind },
            })
          }
          onContextMenu={(e) => {
            dispatch({ type: 'select', selection: { type: 'class', kind: def.kind } });
            openMenu(e, classMenu({ state, dispatch }, def.kind));
          }}
          onToggle={() => dispatch({ type: 'toggleExpand', key })}
          tag={
            <>
              {!def.builtin && <em className="custom-tag">custom</em>}
            </>
          }
          right={
            def.abstract ? (
              <span className="group-count" title={`${descendants(def.kind)} classes in this group`}>
                {descendants(def.kind)}
              </span>
            ) : count > 0 ? (
              <span className="instance-count" title={`${count} instance${count === 1 ? '' : 's'}`}>
                ×{count}
              </span>
            ) : null
          }
        />
        {kids.length > 0 && open && kids.map((k) => renderClass(k, depth + 1))}
      </div>
    );
  };

  const stageRoots = allKinds().filter((k) => !k.extends && scopeOf(k.kind) === 'stage');

  // ── Globals (pinned in both views) ──
  const globalsKey = 'section:globals';
  const globalsOpen = !collapsed[globalsKey];
  const globals = Object.values(project.globals).filter((g) => matches(g.name, g.kind));
  const globalClasses = allKinds().filter((k) => scopeOf(k.kind) === 'global' && !k.extends && classMatches(k.kind));

  // ── Toolbar actions ──
  const selectedInstance = selection?.type === 'instance' ? stage.nodes[selection.id] : undefined;
  const parentForAdd = selectedInstance ? selectedInstance.id : stage.rootId;
  // Blocks aren't deployed: they're painted into a tilemap.
  const instantiable = allKinds().filter((k) => !k.abstract && k.kind !== 'Stage' && scopeOf(k.kind) === 'stage' && !isBlockKind(k.kind));
  const extendable = allKinds().filter((k) => k.kind !== 'Stage' && scopeOf(k.kind) === 'stage');

  const selectedClass = selection?.type === 'class' ? getKind(selection.kind) : undefined;
  const canDeleteClass = !!selectedClass && !selectedClass.builtin && instancesOf(project, selectedClass.kind).length === 0 && subclasses(selectedClass.kind).length === 0;
  const canDeleteInstance = !!selectedInstance && selectedInstance.parent !== null;

  const totalInstances = Object.keys(stage.nodes).length;
  const totalClasses = allKinds().length;

  return (
    <div className="panel browser">
      <div className="panel-header">
        <span className="panel-title">Browser</span>
        <div className="view-toggle" role="tablist">
          <button className={`vt-scene ${view === 'scene' ? 'active' : ''}`} onClick={() => dispatch({ type: 'setView', view: 'scene' })} title="Scene: instances deployed in this stage">
            <Icon name="tree" size={12} />
            Scene
            <span className="vt-count">{totalInstances}</span>
          </button>
          <button
            className={`vt-classes ${view === 'classes' ? 'active' : ''}`}
            onClick={() => dispatch({ type: 'setView', view: 'classes' })}
            title="Classes: the ones this project registered, plus your own. Instances copy their logic."
          >
            <Icon name="classMark" size={12} />
            Classes
            <span className="vt-count">{totalClasses}</span>
          </button>
          <button
            className={`vt-library ${view === 'library' ? 'active' : ''}`}
            onClick={() => dispatch({ type: 'setView', view: 'library' })}
            title="Library: every node class Akimbo ships. Register the ones this project needs."
          >
            <Icon name="library" size={12} />
            Library
            <span className="vt-count">{libraryKinds().length}</span>
          </button>
        </div>
        {view !== 'library' && (
          <div className="panel-actions">
            <div className="menu-anchor">
              <button ref={addBtn} className={`icon-btn ${menuOpen ? 'active' : ''}`} title={view === 'scene' ? 'Deploy an instance' : 'New class'} onClick={() => setMenuOpen((o) => !o)}>
                <Icon name="plus" size={20} />
              </button>
              {menuOpen && (
                <KindMenu
                  title={view === 'scene' ? `Deploy into ${selectedInstance && selectedInstance.parent !== null ? selectedInstance.name : stage.name}` : 'New class extending…'}
                  anchor={addBtn.current}
                  kinds={view === 'scene' ? instantiable : extendable}
                  onClose={() => setMenuOpen(false)}
                  onBrowse={() => {
                    setMenuOpen(false);
                    dispatch({ type: 'setView', view: 'library' });
                  }}
                  onPick={(kind) => {
                    if (view === 'scene')
                      dispatch({
                        type: 'addNode',
                        kind,
                        parentId: parentForAdd,
                      });
                    else dispatch({ type: 'addClass', base: kind });
                    setMenuOpen(false);
                  }}
                />
              )}
            </div>
            <button
              className="icon-btn"
              title={view === 'scene' ? 'Delete instance (Del)' : 'Delete class (custom, unused classes only)'}
              disabled={view === 'scene' ? !canDeleteInstance : !canDeleteClass}
              onClick={() => {
                if (view === 'scene' && selectedInstance) dispatch({ type: 'deleteNode', id: selectedInstance.id });
                if (view === 'classes' && selectedClass) dispatch({ type: 'deleteClass', kind: selectedClass.kind });
              }}
            >
              <Icon name="trash" size={20} />
            </button>
          </div>
        )}
      </div>

      <div className="search">
        <Icon name="search" size={16} />
        <input placeholder={view === 'scene' ? 'Filter instances' : view === 'classes' ? 'Filter classes' : 'Search the library'} value={query} onChange={(e) => setQuery(e.target.value)} />
        {query && (
          <button className="search-clear" onClick={() => setQuery('')}>
            <Icon name="x" size={12} />
          </button>
        )}
      </div>

      {view === 'library' ? (
        <Library state={state} dispatch={dispatch} query={query} />
      ) : (
        <div className="tree" role="tree">
          {/* Globals: one instance each, outside every stage */}
          <div className="tree-section globals">
            <button className="section-head" onClick={() => dispatch({ type: 'toggleExpand', key: globalsKey })}>
              <span className={`twisty ${globalsOpen ? 'open' : ''}`}>
                <Icon name="chevronRight" size={12} />
              </span>
              <Icon name="globe" size={12} />
              <span>Global</span>
              <span className="section-note">{view === 'scene' ? 'shared by every stage' : 'one instance each'}</span>
            </button>
            {globalsOpen &&
              (view === 'scene'
                ? globals.map((g) => (
                    <Row
                      key={g.id}
                      depth={0}
                      style="global"
                      kind={g.kind}
                      name={g.name}
                      selected={selection?.type === 'global' && selection.id === g.id}
                      open={false}
                      hasKids={false}
                      onClick={() =>
                        dispatch({
                          type: 'select',
                          selection: { type: 'global', id: g.id },
                        })
                      }
                      look={g.appearance}
                      onContextMenu={(e) => {
                        dispatch({ type: 'select', selection: { type: 'global', id: g.id } });
                        openMenu(e, [
                          { heading: `${g.name} · global` },
                          { label: 'Name, icon & colour…', icon: 'brush', onSelect: () => openAppearance(menuOrigin(), { type: 'global', id: g.id }) },
                          'sep',
                          ...classMenu({ state, dispatch }, g.kind).slice(1),
                        ]);
                      }}
                      onToggle={() => {}}
                      tag={<em className="global-tag">global</em>}
                    />
                  ))
                : globalClasses.map((k) => renderClass(k, 0)))}
          </div>

          <div className="tree-section">
            <div className="section-head static">
              <Icon name={view === 'scene' ? 'tree' : 'classMark'} size={12} />
              <span>{view === 'scene' ? stage.name : 'Stage classes'}</span>
              <span className="section-note">{view === 'scene' ? 'deployed instances' : 'logic instances copy'}</span>
            </div>
            {view === 'scene' ? renderInstance(stage.rootId, 0) : stageRoots.map((k) => renderClass(k, 0))}
          </div>
        </div>
      )}
    </div>
  );
}
