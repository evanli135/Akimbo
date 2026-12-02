import { Prose } from './syntax';
import { useState, type CSSProperties, type Dispatch } from 'react';
import { libraryKinds, registeredKinds, registrationOf, shippedBehaviors } from '../model/kinds';
import { CORE } from '../model/library';
import { instancesOf, isCustomized, unregisterBlocker, type EditorAction, type EditorState } from '../model/store';
import type { NodeKindDef } from '../model/types';
import { Icon } from './icons';
import { KindIcon } from './KindIcon';
import { openMenu } from './ContextMenu';
import { classMenu } from './actions';

type Filter = 'all' | 'registered' | 'available';

/** Library class → its chain inside the library ("Goblin › Enemy › Body › Node2D"). */
function chainOf(def: NodeKindDef, all: Map<string, NodeKindDef>): string[] {
  const out: string[] = [];
  for (let d: NodeKindDef | undefined = def; d; d = d.extends ? all.get(d.extends) : undefined) out.push(d.label);
  return out;
}

/**
 * The library: every node class Akimbo ships, grouped under the abstract classes that organize them. Registering one
 * copies it into the project's Classes, where it can be edited; the library
 * entry itself never changes.
 */
export function Library({ state, dispatch, query }: { state: EditorState; dispatch: Dispatch<EditorAction>; query: string }) {
  const { project, collapsed, selection } = state;
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const registered = registeredKinds(project);
  const all = libraryKinds();
  const byKind = new Map(all.map((d) => [d.kind, d]));
  const q = query.trim().toLowerCase();

  const visible = all.filter((d) => {
    if (filter === 'registered' && !registered.has(d.kind)) return false;
    if (filter === 'available' && registered.has(d.kind)) return false;
    return !q || d.label.toLowerCase().includes(q) || d.kind.toLowerCase().includes(q) || d.description.toLowerCase().includes(q);
  });
  const inProject = all.filter((d) => registered.has(d.kind)).length;

  // Grouped by the abstract classes that organize them (BODY, BLOCK, VISUAL, …); classes
  // with no abstract ancestor (Stage, Node2D, Camera) are the core.
  // The outermost abstract ancestor: BLOCK sits inside TERRAIN, Ice inside both.
  const groupOf = (d: NodeKindDef): string => {
    let g = d.abstract ? d.kind : 'core';
    for (let p = d.extends ? byKind.get(d.extends) : undefined; p; p = p.extends ? byKind.get(p.extends) : undefined) if (p.abstract) g = p.kind;
    return g;
  };
  /** Steps from a class up to its group's head (Goblin → Enemy → BODY is 1). */
  const depthIn = (d: NodeKindDef, g: string): number => {
    let n = 0;
    for (let p = d.extends ? byKind.get(d.extends) : undefined; p && p.kind !== g; p = p.extends ? byKind.get(p.extends) : undefined) n++;
    return n;
  };
  const order = new Map<string, number>();
  const walk = (d: NodeKindDef) => {
    order.set(d.kind, order.size);
    all.filter((c) => c.extends === d.kind).forEach(walk);
  };
  all.filter((d) => !d.extends).forEach(walk);
  const FAMILY_ORDER = ['core', 'Visual', 'Terrain', 'Body', 'Possession', 'Logic', 'Effect', 'System', 'Input'];
  const groups = [...FAMILY_ORDER, ...all.filter((d) => d.abstract && groupOf(d) === d.kind && !FAMILY_ORDER.includes(d.kind)).map((d) => d.kind)];

  const unregister = (d: NodeKindDef) => {
    if (isCustomized(project, d.kind) && !window.confirm(`Remove ${d.label} from the project? Your changes to it (defaults, fields, behaviors) will be lost. The library copy stays.`)) return;
    dispatch({ type: 'unregisterClass', kind: d.kind });
  };
  const reset = (d: NodeKindDef) => {
    if (window.confirm(`Reset ${d.label} to the library default? This discards the project's changes to its defaults, added fields and events, and behaviors.`)) dispatch({ type: 'resetClass', kind: d.kind });
  };

  return (
    <div className="library">
      <div className="lib-bar">
        <div className="seg" role="tablist">
          {(
            [
              ['all', 'All', all.length],
              ['registered', 'In project', inProject],
              ['available', 'Available', all.length - inProject],
            ] as const
          ).map(([id, label, n]) => (
            <button key={id} className={filter === id ? 'active' : ''} onClick={() => setFilter(id)}>
              {label}
              <span className="vt-count">{n}</span>
            </button>
          ))}
        </div>
        <span className="lib-legend" title="Library classes are read-only system defaults. Registering one copies it into this project's Classes, where you can change it. Instances in the Scene are deployments of those classes.">
          library <Icon name="chevronRight" size={10} /> classes <Icon name="chevronRight" size={10} /> scene
        </span>
      </div>

      <div className="tree lib-list">
        {visible.length === 0 && <div className="lib-empty">Nothing in the library matches{q ? ` “${query.trim()}”` : ''}.</div>}
        {groups.map((g) => {
          // Nested abstract classes (BLOCK inside TERRAIN) show as rows of their outer group.
          const items = visible.filter((d) => d.kind !== g && groupOf(d) === g).sort((x, y) => (order.get(x.kind) ?? 0) - (order.get(y.kind) ?? 0));
          const head = g === 'core' ? undefined : byKind.get(g);
          const headShown = head && visible.includes(head);
          if (!items.length && !headShown) return null;
          const key = `libgroup:${g}`;
          const isOpen = q ? true : !collapsed[key];
          const members = all.filter((d) => !d.abstract && groupOf(d) === g);
          const have = members.filter((d) => registered.has(d.kind)).length;
          const color = head ? `var(--cat-${head.category})` : 'var(--cat-core)';
          return (
            <div key={g} className="tree-section lib-group" style={{ ['--group-c' as string]: color } as CSSProperties}>
              <button
                className="section-head lib-group-head"
                onClick={() => dispatch({ type: 'toggleExpand', key })}
                onContextMenu={(e) => head && openMenu(e, classMenu({ state, dispatch }, head.kind))}
                title={head ? `${head.description} (abstract: organizes the classes below)` : 'Classes every project builds on'}
              >
                <span className={`twisty ${isOpen ? 'open' : ''}`}>
                  <Icon name="chevronRight" size={12} />
                </span>
                {head ? <KindIcon kind={head.kind} size={24} /> : <Icon name="kernel" size={14} />}
                <span className="lib-group-name">{head ? head.label.toUpperCase() : 'CORE'}</span>
                <span className="section-note">{head ? head.description : 'stage, space and camera'}</span>
                <span className="tree-spacer" />
                <span className={`lib-ratio ${have === members.length ? 'full' : have === 0 ? 'none' : ''}`}>
                  {have}/{members.length}
                </span>
              </button>
              {isOpen &&
                items.map((d) => {
                  const reg = registered.has(d.kind);
                  const core = CORE.includes(d.kind);
                  const depth = depthIn(d, g);
                  const custom = reg && isCustomized(project, d.kind);
                  const blocker = reg ? unregisterBlocker(project, d.kind) : null;
                  const brings = reg ? [] : registrationOf(project, d.kind);
                  const expanded = open === d.kind;
                  const count = reg ? instancesOf(project, d.kind).length : 0;
                  const selected = selection?.type === 'class' && selection.kind === d.kind;
                  return (
                    <div key={d.kind} className={`lib-item ${reg ? 'registered' : 'available'} ${expanded ? 'expanded' : ''}`}>
                      <div className={`tree-row lib-row ${selected ? 'selected' : ''}`} style={{ paddingLeft: 12 + depth * 20 }} onClick={() => setOpen(expanded ? null : d.kind)} onDoubleClick={() => !reg && dispatch({ type: 'registerClass', kind: d.kind })} onContextMenu={(e) => openMenu(e, classMenu({ state, dispatch }, d.kind))}>
                        <span className={`node-chip ${reg ? 'chip-class' : 'chip-lib'}`}>
                          <KindIcon kind={d.kind} size={33} />
                        </span>
                        <span className="lib-name">
                          <span className="tree-name">{d.abstract ? d.label.toUpperCase() : d.label}</span>
                          {d.extends && <span className="lib-base">: {byKind.get(d.extends)?.label ?? d.extends}</span>}
                        </span>
                        {core && <em className="lib-tag core">core</em>}
                        {d.abstract && <em className="abstract-tag">abstract</em>}
                        {d.preview && (
                          <em className="lib-tag preview" title="The kernel doesn't draw or run this class yet: you can register, configure and contract it now.">
                            preview
                          </em>
                        )}
                        {custom && (
                          <em className="lib-tag modified" title="This project has changed this class. The library copy is untouched.">
                            modified
                          </em>
                        )}
                        <span className="tree-spacer" />
                        {count > 0 && (
                          <span className="instance-count" title={`${count} instance${count === 1 ? '' : 's'}`}>
                            ×{count}
                          </span>
                        )}
                        {reg ? (
                          <span className="lib-state" title="Registered: it appears under Classes and in the deploy menu.">
                            <Icon name="check" size={12} />
                            in project
                          </span>
                        ) : (
                          <button
                            className="lib-add"
                            title={brings.length > 1 ? `Register ${d.label}, with ${brings.slice(1).join(', ')}` : `Register ${d.label} in this project`}
                            onClick={(e) => {
                              e.stopPropagation();
                              dispatch({ type: 'registerClass', kind: d.kind });
                            }}
                          >
                            <Icon name="plus" size={12} />
                            add
                          </button>
                        )}
                      </div>

                      {expanded && (
                        <div className="lib-detail">
                          <p><Prose text={d.description} /></p>
                          <dl>
                            <dt>Chain</dt>
                            <dd className="mono">{chainOf(d, byKind).map((c, i) => <span key={c}>{i > 0 && <span className="syn-punct"> › </span>}<span className="syn-class">{c}</span></span>)}</dd>
                            <dt>Fields</dt>
                            <dd>{d.fields.length ? d.fields.map((f) => f.label).join(', ') : <span className="muted">inherits only{d.defaults ? `, ${Object.keys(d.defaults).length} new defaults` : ''}</span>}</dd>
                            {shippedBehaviors(d.kind).length > 0 && (
                              <>
                                <dt>Behaviors</dt>
                                <dd className="mono">{shippedBehaviors(d.kind).map((b, i) => <span key={b.name}>{i > 0 && <span className="syn-punct">, </span>}<span className="syn-fn">{b.name}</span></span>)}</dd>
                              </>
                            )}
                            {brings.length > 1 && (
                              <>
                                <dt>Also adds</dt>
                                <dd className="mono">{brings.slice(1).map((c, i) => <span key={c}>{i > 0 && <span className="syn-punct">, </span>}<span className="syn-class">{c}</span></span>)}</dd>
                              </>
                            )}
                          </dl>
                          <div className="lib-actions">
                            {reg ? (
                              <>
                                <button className="btn sm" onClick={() => dispatch({ type: 'select', selection: { type: 'class', kind: d.kind } })}>
                                  <Icon name="classMark" size={10} />
                                  Edit class
                                </button>
                                {custom && (
                                  <button className="btn sm ghost" onClick={() => reset(d)} title="Back to the library default">
                                    <Icon name="revert" size={12} />
                                    Reset
                                  </button>
                                )}
                                {!core && (
                                  <button className="btn sm ghost danger" disabled={!!blocker} title={blocker ?? `Remove ${d.label} from this project`} onClick={() => unregister(d)}>
                                    <Icon name="x" size={10} />
                                    Remove from project
                                  </button>
                                )}
                                {blocker && !core && <span className="lib-why">{blocker}</span>}
                              </>
                            ) : (
                              <button className="btn sm primary" onClick={() => dispatch({ type: 'registerClass', kind: d.kind })}>
                                <Icon name="plus" size={12} />
                                Add to project
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
