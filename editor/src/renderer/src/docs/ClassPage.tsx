// The class reference: one page per class, generated from the class itself
// (model/kinds.ts, model/library.ts and the project's own classes), so it can
// never fall behind. Like an engine's API reference: inheritance, properties
// with types and defaults, what the engine does with each, events, behaviors.

import { Fragment, type ReactNode } from 'react';
import { KindIcon } from '../components/KindIcon';
import { Prose, Script } from '../components/syntax';
import { engineField } from '../model/engineFields';
import { PACKS } from '../model/library';
import { classDefault, disabledHere, getKind, kindChain, libraryKinds, allKinds, ownBehaviors, registeredKinds, scopeOf, shippedBehaviors } from '../model/kinds';
import { printBehavior } from '../model/script/contract';
import type { FieldDef, FieldValue, NodeKindDef, Project } from '../model/types';

/** Every class the docs know: the whole library (registered or not), then the project's own. */
export function docClasses(): NodeKindDef[] {
  const lib = libraryKinds().map((d) => getKind(d.kind));
  return [...lib, ...allKinds().filter((d) => !d.builtin)];
}

export interface ClassNode {
  def: NodeKindDef;
  depth: number;
}

/** The classes as an inheritance tree, depth-first, roots in library order. */
export function classTree(defs: NodeKindDef[]): ClassNode[] {
  const known = new Set(defs.map((d) => d.kind));
  const kids = new Map<string, NodeKindDef[]>();
  const roots: NodeKindDef[] = [];
  for (const d of defs) {
    if (d.extends && known.has(d.extends)) {
      if (!kids.has(d.extends)) kids.set(d.extends, []);
      kids.get(d.extends)!.push(d);
    } else roots.push(d);
  }
  const out: ClassNode[] = [];
  const walk = (d: NodeKindDef, depth: number) => {
    out.push({ def: d, depth });
    for (const c of kids.get(d.kind) ?? []) walk(c, depth + 1);
  };
  roots.forEach((r) => walk(r, 0));
  return out;
}

/** The manual page that explains a class's family (chrome only: it decides nothing in the game). */
const SEE_ALSO: [string, string, string][] = [
  ['Stage', 'stage', 'Stage'],
  ['Camera', 'camera', 'Camera, screen and text'],
  ['TextBox', 'camera', 'Camera, screen and text'],
  ['Sprite', 'animation', 'Sprites and animation'],
  ['Tilemap', 'tiles', 'Tilemaps and blocks'],
  ['Block', 'tiles', 'Tilemaps and blocks'],
  ['Possession', 'possessions', 'Pickups and possessions'],
  ['Collectible', 'possessions', 'Pickups and possessions'],
  ['Goal', 'game-state', 'Game, lives and saves'],
  ['Game', 'game-state', 'Game, lives and saves'],
  ['Save', 'game-state', 'Game, lives and saves'],
  ['Keyboard', 'input', 'Input'],
  ['Mouse', 'input', 'Input'],
  ['Body', 'physics', 'Bodies and physics'],
  ['Node2D', 'scene-tree', 'The scene tree'],
];

function seeAlso(kind: string): { id: string; title: string }[] {
  const chain = new Set(kindChain(kind).map((d) => d.kind));
  const out: { id: string; title: string }[] = [];
  for (const [k, id, title] of SEE_ALSO) if (chain.has(k) && !out.some((o) => o.id === id)) out.push({ id, title });
  if (chain.has('Body')) out.splice(1, 0, { id: 'combat', title: 'Combat' });
  return out.slice(0, 3);
}

export function fmtValue(v: FieldValue | undefined): string {
  if (v === undefined) return '—';
  if (typeof v === 'string') return v === '' ? '""' : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.length ? `[${v.join(', ')}]` : '[]';
  if ('x' in v && 'y' in v && Object.keys(v).length === 2) return `(${v.x}, ${v.y})`;
  const entries = Object.entries(v);
  if (!entries.length) return '{}';
  return entries.map(([k, x]) => `${k} → ${Array.isArray(x) ? x.join(', ') : typeof x === 'object' ? '…' : String(x)}`).join('; ');
}

function fmtType(f: FieldDef): string {
  let t: string = f.type;
  if ((f.type === 'nodeRef' || f.type === 'classRef') && f.refKind) t += ` → ${f.refKind.replace('|', ' | ')}`;
  if (f.type === 'enum' && f.options) t = f.options.join(' · ');
  return t;
}

function range(f: FieldDef): string | null {
  const parts: string[] = [];
  if (f.min !== undefined && f.max !== undefined) parts.push(`${f.min} … ${f.max}`);
  else if (f.min !== undefined) parts.push(`≥ ${f.min}`);
  else if (f.max !== undefined) parts.push(`≤ ${f.max}`);
  if (f.unit) parts.push(f.unit);
  return parts.length ? parts.join(' ') : null;
}

interface Props {
  kind: string;
  project: Project;
  open: (id: string) => void;
}

const classLink = (kind: string, open: (id: string) => void, label: ReactNode = kind) => (
  <a className="docs-link" href={`class/${kind}`} onClick={(e) => (e.preventDefault(), open(`class/${kind}`))}>
    {label}
  </a>
);

export function ClassPage({ kind, project, open }: Props) {
  const def = getKind(kind);
  const chain = kindChain(kind);
  const registered = !def.builtin || registeredKinds(project).has(kind);
  const children = docClasses().filter((d) => d.extends === kind);
  const pack = PACKS.find((p) => p.id === def.pack);
  const ownKeys = new Set(def.fields.map((f) => f.key));

  // Fields this class gives a different default than it inherits.
  const overrides: [string, FieldValue][] = [];
  const projectDefaults = project.classDefaults[kind] ?? {};
  for (const [k, v] of Object.entries({ ...(def.defaults ?? {}), ...projectDefaults })) if (!ownKeys.has(k)) overrides.push([k, v]);

  const behaviors = (registered ? ownBehaviors(kind) : shippedBehaviors(kind)).filter((b) => !b.draft);
  const switchedOff = registered ? disabledHere(kind) : [];
  const kernel = chain.flatMap((d) => d.kernelWrites ?? []);
  const also = seeAlso(kind);

  return (
    <>
      <header className="docs-class-head">
        <span className="docs-class-art">
          <KindIcon kind={kind} size={32} art />
        </span>
        <div>
          <h1 className="docs-h">{def.abstract ? def.label.toUpperCase() : def.label}</h1>
          <div className="docs-inherits">
            {chain.length > 1 && (
              <span>
                <b>Inherits:</b>{' '}
                {chain.slice(1).map((d, i) => (
                  <Fragment key={d.kind}>
                    {i > 0 && ' < '}
                    {classLink(d.kind, open)}
                  </Fragment>
                ))}
              </span>
            )}
            {children.length > 0 && (
              <span>
                <b>Inherited by:</b>{' '}
                {children.map((d, i) => (
                  <Fragment key={d.kind}>
                    {i > 0 && ', '}
                    {classLink(d.kind, open)}
                  </Fragment>
                ))}
              </span>
            )}
          </div>
          <div className="docs-badges">
            <span className="docs-badge">{def.builtin ? `Library · ${pack?.label ?? 'Core'}` : 'Your class'}</span>
            {def.abstract && <span className="docs-badge">Abstract: extend it, don't place it</span>}
            {scopeOf(kind) === 'global' && <span className="docs-badge">Global: one per project</span>}
            {def.builtin && !registered && <span className="docs-badge dim">Not in this project</span>}
            {def.preview && <span className="docs-badge dim">Preview</span>}
          </div>
        </div>
      </header>

      <h2 className="docs-h">Description</h2>
      <p>
        <Prose text={def.description || 'No description yet.'} />
      </p>
      {also.length > 0 && (
        <p className="docs-see">
          <b>See also:</b>{' '}
          {also.map((a, i) => (
            <Fragment key={a.id}>
              {i > 0 && ' · '}
              <a className="docs-link" href={a.id} onClick={(e) => (e.preventDefault(), open(a.id))}>
                {a.title}
              </a>
            </Fragment>
          ))}
        </p>
      )}

      <h2 className="docs-h" id="properties">Properties</h2>
      {def.fields.length === 0 ? (
        <p className="docs-empty">Adds no fields of its own{chain.length > 1 ? '; everything comes from its ancestors (below).' : '.'}</p>
      ) : (
        <div className="docs-table-wrap">
          <table className="docs-table docs-props">
            <thead>
              <tr>
                <th>Field</th>
                <th>Type</th>
                <th>Default</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {def.fields.map((f) => {
                const eng = engineField(kind, f.key);
                const r = range(f);
                return (
                  <tr key={f.key} id={`field-${f.key}`}>
                    <td>
                      <code className="guide-k">{f.key}</code>
                      <div className="docs-sub">{f.label}</div>
                    </td>
                    <td>
                      <span className="docs-type">{fmtType(f)}</span>
                      {r && <div className="docs-sub">{r}</div>}
                    </td>
                    <td>
                      <code className="docs-default">{fmtValue(classDefault(kind, f.key))}</code>
                    </td>
                    <td>
                      {f.hint && <Prose text={f.hint} />}
                      {(f.const || kernel.includes(f.key)) && (
                        <div className="docs-sub">{f.const ? 'Constant: no behavior may write it.' : 'Owned by the engine: behaviors read it, never write it.'}</div>
                      )}
                      {eng && !eng.quiet && (
                        <div className="docs-engine">
                          <span className="docs-badge engine">{eng.system}</span> <Prose text={eng.does} />
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {overrides.length > 0 && (
        <>
          <h3 className="docs-h">Different defaults</h3>
          <p>
            {overrides.map(([k, v], i) => (
              <Fragment key={k}>
                {i > 0 && ' · '}
                <code className="guide-k">{k}</code> = <code className="docs-default">{fmtValue(v)}</code>
              </Fragment>
            ))}
          </p>
        </>
      )}

      {chain.slice(1).some((d) => d.fields.length) && (
        <>
          <h3 className="docs-h">Inherited fields</h3>
          <dl className="docs-inherited">
            {chain.slice(1).filter((d) => d.fields.length).map((d) => (
              <Fragment key={d.kind}>
                <dt>{classLink(d.kind, open)}</dt>
                <dd>
                  {d.fields.map((f, i) => (
                    <Fragment key={f.key}>
                      {i > 0 && ' '}
                      <code className="guide-k" title={f.hint}>
                        {f.key}
                      </code>
                    </Fragment>
                  ))}
                </dd>
              </Fragment>
            ))}
          </dl>
        </>
      )}

      <h2 className="docs-h" id="events">Events</h2>
      {(def.events ?? []).filter((e) => !e.draft).length === 0 ? (
        <p className="docs-empty">Declares no events.</p>
      ) : (
        <div className="docs-table-wrap">
          <table className="docs-table">
            <thead>
              <tr>
                <th>Event</th>
                <th>Data</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {(def.events ?? []).filter((e) => !e.draft).map((e) => (
                <tr key={e.name}>
                  <td>
                    <code className="guide-k">{e.name}</code>
                  </td>
                  <td>
                    {(e.data ?? []).length === 0
                      ? '—'
                      : e.data!.map((d) => (
                          <div key={d.key} title={d.description}>
                            <code className="guide-k">{d.key}</code> <span className="docs-sub-inline">{d.type}</span>
                          </div>
                        ))}
                  </td>
                  <td>
                    <Prose text={e.description} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="docs-h" id="behaviors">Behaviors</h2>
      {behaviors.length === 0 ? (
        <p className="docs-empty">
          Defines no behaviors of its own. {chain.length > 1 ? 'It runs what it inherits.' : ''}
        </p>
      ) : (
        <>
          <p>{registered ? 'As defined in this project.' : 'What it ships with. Adding it to the project copies these in, where you can change them.'}</p>
          {behaviors.map((b) => (
            <pre key={b.id} className="guide-code docs-code">
              <Script text={printBehavior(b, kind)} />
            </pre>
          ))}
        </>
      )}
      {switchedOff.length > 0 && (
        <p className="docs-sub">
          Switches off: {switchedOff.map((e) => `${e.owner}.${e.behavior.name}`).join(', ')}
        </p>
      )}
    </>
  );
}
