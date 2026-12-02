import { GOTO_BEHAVIOR_EVENT } from './actions';
import { Code, EventName, Prose } from './syntax';
import { typeName } from '../model/typeNames';
import { useEffect, useState, type Dispatch, type ReactNode } from 'react';
import { allFields, classDefault, effectiveBehaviors, fieldOwners, getKind, inheritedDefault, isKindOf, kindChain, subclasses } from '../model/kinds';
import { instancesOf, type EditorAction, type EditorState, type NodeTarget, type AppearanceTarget } from '../model/store';
import type { Bindings, FieldDef, FieldValue, NodeKindDef, Project, SceneNode, Stage } from '../model/types';
import { BehaviorsTab } from './Behaviors';
import { FieldEditor } from './fields';
import { Icon, isSprite } from './icons';
import { openMenu } from './ContextMenu';
import { openAppearanceAt } from './Appearance';
import { KindIcon } from './KindIcon';
import { ClassEventsTab, FieldDeclForm, LiveValue } from './Extend';
import { declared } from '../model/extend';
import { ScriptView } from './ScriptView';
import { clearSave, readSave, SAVE_EVENT, saveSlot } from '../model/savegame';
import { blockAt, isBackgroundArt, isBlockKind, isTilemap, requestPaint, specialOf, tilemapsOf } from '../model/terrain';

type Mode = 'instance' | 'global' | 'class';
type Tab = 'traits' | 'actions' | 'events' | 'instances';

const equal = (a: FieldValue | undefined, b: FieldValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

// ── Fields ───────────────────────────────────────────────────────────────────

function OwnerBadge({ kind, field }: { kind: string; field: FieldDef }) {
  if (field.const) {
    return (
      <span className="owner-badge const" title="Constant: no action may write this field">
        <Icon name="lock" size={12} />
        const
      </span>
    );
  }
  const owners = fieldOwners(kind, field.key);
  if (owners.length === 0) return null;
  const kernel = owners.some((o) => o.action === 'Kernel');
  const text = owners.map((o) => (o.part ? `${o.action}.${o.part}` : o.action)).join(' · ');
  return (
    <span className={`owner-badge ${kernel ? 'kernel' : 'state'}`} title={`Runtime state, written by ${text}. The value here is its starting value.`}>
      <Icon name={kernel ? 'kernel' : 'spark'} size={12} />
      {text}
    </span>
  );
}

interface FieldBinding {
  value: FieldValue;
  overridden: boolean;
  onChange: (v: FieldValue) => void;
  onRevert: () => void;
  revertTitle: string;
}

interface FieldRowExtras {
  /** For instance and global rows: the node whose live value to show during Play. */
  nodeId?: string;
  /** For fields this class declares: open the declaration editor. */
  onEdit?: () => void;
}

/** Copy / Paste value between fields of the same type (right-click a field row). */
let fieldClipboard: { type: FieldDef['type']; value: FieldValue } | null = null;

function FieldRow({ kind, field, bind, stage, project, mode, sheet, nodeId, onEdit, dispatch }: { kind: string; field: FieldDef; bind: FieldBinding; stage: Stage; project: Project; mode: Mode; sheet: string; dispatch?: Dispatch<EditorAction> } & FieldRowExtras) {
  const wide = field.type === 'bindings' || field.type === 'clip' || field.type === 'palette' || field.type === 'specialCells';
  return (
    <div
      className={`field-row ${wide ? 'wide' : ''} ${bind.overridden ? `overridden over-${mode}` : ''}`}
      onContextMenu={(e) => {
        if (e.target instanceof Element && e.target.closest('input, textarea')) return;
        openMenu(e, [
          { heading: `${field.label} · ${field.key}` },
          { label: 'Reset to default', icon: 'revert', disabled: !bind.overridden, hint: bind.revertTitle, onSelect: bind.onRevert },
          'sep',
          { label: 'Copy value', icon: 'link', onSelect: () => (fieldClipboard = { type: field.type, value: structuredClone(bind.value) }) },
          {
            label: 'Paste value',
            icon: 'deploy',
            disabled: fieldClipboard?.type !== field.type,
            hint: fieldClipboard && fieldClipboard.type !== field.type ? `The copied value is a ${typeName(fieldClipboard.type)}, this field is a ${typeName(field.type)}.` : undefined,
            onSelect: () => fieldClipboard && bind.onChange(structuredClone(fieldClipboard.value)),
          },
          { label: 'Copy key', icon: 'classMark', onSelect: () => void navigator.clipboard?.writeText(field.key) },
          ...(onEdit ? ['sep' as const, { label: 'Edit field…', icon: 'brush', onSelect: onEdit }] : []),
        ]);
      }}
    >
      <div className="field-label" title={`${field.key}${field.hint ? ` · ${field.hint}` : ''}`}>
        <span className="field-name">{field.label}</span>
        {onEdit && (
          <button className="field-edit" title="Rename, retype or remove this field" onClick={onEdit}>
            <Icon name="brush" size={11} />
          </button>
        )}
        <OwnerBadge kind={kind} field={field} />
        {field.type !== 'bindings' && field.type !== 'tilegrid' && <LiveValue nodeId={nodeId} fieldKey={field.key} />}
      </div>
      <div className="field-editor">
        <FieldEditor field={field} value={bind.value} stage={stage} project={project} onChange={bind.onChange} sheet={sheet} nodeId={nodeId} dispatch={dispatch} />
      </div>
      <button className={`revert ${bind.overridden ? 'show' : ''}`} title={bind.revertTitle} onClick={bind.onRevert} tabIndex={bind.overridden ? 0 : -1}>
        <Icon name="revert" size={12} />
      </button>
    </div>
  );
}

function KindSection({
  def,
  kind,
  defaultOpen,
  bindField,
  stage,
  project,
  mode,
  sheet,
  nodeId,
  dispatch,
}: {
  def: NodeKindDef;
  kind: string;
  defaultOpen: boolean;
  bindField: (f: FieldDef) => FieldBinding;
  stage: Stage;
  project: Project;
  mode: Mode;
  sheet: string;
  nodeId?: string;
  dispatch: Dispatch<EditorAction>;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [editing, setEditing] = useState<string | null>(null);
  // Fields can be added to any class, here in its own section (from the class or one of its instances).
  // Only the ones the developer added can be renamed or removed; built-in fields are fixed.
  const declares = mode !== 'global' && def.kind === kind;
  const mine = new Set(declared(project, kind).fields.map((f) => f.key));
  if (def.fields.length === 0 && !declares) return null;
  const groups = new Map<string, FieldDef[]>();
  for (const f of def.fields) groups.set(f.group ?? '', [...(groups.get(f.group ?? '') ?? []), f]);
  const overrides = def.fields.filter((f) => bindField(f).overridden).length;

  return (
    <div className={`kind-section ${open ? 'open' : ''}`}>
      <button className="kind-section-header" onClick={() => setOpen(!open)}>
        <Icon name="chevronRight" size={12} className="chev" />
        <KindIcon kind={def.kind} size={24} />
        <span>{def.label}</span>
        {def.kind !== kind && <em className="from-tag">inherited</em>}
        {overrides > 0 && <em className={`override-count over-${mode}`}>{overrides} set</em>}
        <span className="kind-section-count">{def.fields.length}</span>
      </button>
      {open && (
        <div className="kind-section-body">
          {[...groups].map(([group, fields]) => (
            <div key={group} className="field-group">
              {group && <div className="field-group-label">{group}</div>}
              {fields.map((f) =>
                editing === f.key ? (
                  <FieldDeclForm key={f.key} project={project} kind={kind} field={f} dispatch={dispatch} onDone={() => setEditing(null)} />
                ) : (
                  <FieldRow key={f.key} kind={kind} field={f} bind={bindField(f)} stage={stage} project={project} mode={mode} sheet={sheet} nodeId={nodeId} dispatch={dispatch} onEdit={declares && mine.has(f.key) ? () => setEditing(f.key) : undefined} />
                ),
              )}
            </div>
          ))}
          {declares &&
            (editing === '+' ? (
              <FieldDeclForm project={project} kind={kind} dispatch={dispatch} onDone={() => setEditing(null)} />
            ) : (
              <div className="field-group">
                {def.fields.length === 0 && <div className="hint-note"><Code kind="class">{kind}</Code> has only what it inherits. Add fields for anything its behaviors need to know or remember, like <Code kind="field">crit_bonus</Code> or <Code kind="field">weak_spot</Code>.</div>}
                <button className="mini-btn add-decl" onClick={() => setEditing('+')} title={`Every ${kind}${mode === 'instance' ? '' : ' and every class that extends it'} gets the new field`}>
                  <Icon name="plus" size={12} /> {mode === 'instance' ? `Add field to ${kind}` : 'Add field'}
                </button>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

/** The kind-chain sections, most derived first. */
function Traits({ kind, bindField, stage, project, mode, sheet, nodeId, dispatch }: { kind: string; bindField: (f: FieldDef) => FieldBinding; stage: Stage; project: Project; mode: Mode; sheet: string; nodeId?: string; dispatch: Dispatch<EditorAction> }) {
  const chain = kindChain(kind).filter((d) => d.fields.length > 0 || (mode !== 'global' && d.kind === kind));
  return (
    <>
      {chain.map((d, i) => (
        <KindSection key={`${kind}-${d.kind}`} def={d} kind={kind} defaultOpen={i === 0 || chain.length <= 2} bindField={bindField} stage={stage} project={project} mode={mode} sheet={sheet} nodeId={nodeId} dispatch={dispatch} />
      ))}
    </>
  );
}

/** The sprite sheet a node draws with: its Sprite child's texture, else its class icon. */
function sheetOf(kind: string, node: SceneNode | undefined, stage: Stage): string {
  for (const id of node?.children ?? []) {
    const c = stage.nodes[id];
    const tex = c?.kind === 'Sprite' ? (c.values.texture as string | undefined) : undefined;
    if (tex) return tex;
  }
  return getKind(kind).icon;
}

// ── Actions & events ─────────────────────────────────────────────────────────

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function EventsTab({ kind, node }: { kind: string; node?: SceneNode }) {
  const events = kindChain(kind).flatMap((d) => d.events ?? []);
  const bindings = (node?.values.bindings ?? classDefault(kind, 'bindings')) as Bindings | undefined;
  return (
    <div className="event-list">
      {events.map((ev) => {
        const expanded = ev.name.startsWith('<input>') && bindings ? Object.keys(bindings).map((i) => ev.name.replace('<input>', i)) : [ev.name];
        return (
          <div key={ev.name} className="event-row">
            <div className="event-desc"><Prose text={ev.description} /></div>
            <div className="event-names">
              {expanded.map((n) => (
                <span key={n} className="event-chip">
                  <EventName owner={kind} name={n} />
                </span>
              ))}
            </div>
          </div>
        );
      })}
      <p className="hint-note">
        Behaviors trigger on these. For example, <Code kind="class">Player</Code> › <Code kind="fn">Jump</Code> runs <Code>on Keyboard.jump.pressed</Code>.
      </p>
    </div>
  );
}

function InstancesTab({ kind, project, dispatch }: { kind: string; project: Project; dispatch: Dispatch<EditorAction> }) {
  const list = instancesOf(project, kind);
  return (
    <div className="instance-list">
      {list.length === 0 && <div className="hint-note">No instances yet. Deploy one into the current stage.</div>}
      {list.map(({ stage, node }) => {
        const overrides = Object.keys(node.values).length;
        return (
          <button
            key={node.id}
            className="instance-row"
            onClick={() => {
              dispatch({ type: 'setStage', id: stage.id });
              dispatch({ type: 'select', selection: { type: 'instance', id: node.id } });
            }}
          >
            <span className="node-chip chip-instance">
              <KindIcon kind={kind} size={24} />
            </span>
            <span className="instance-name">{node.name}</span>
            <span className="instance-stage">{stage.name}</span>
            <span className="tree-spacer" />
            <span className={`override-count ${overrides ? 'over-instance' : ''}`}>{overrides ? plural(overrides, 'override') : 'pure'}</span>
          </button>
        );
      })}
    </div>
  );
}

// ── Header pieces ────────────────────────────────────────────────────────────

const MODE_BADGE: Record<Mode, { label: string; icon: 'classMark' | 'instanceMark' | 'globe' }> = {
  class: { label: 'Class', icon: 'classMark' },
  instance: { label: 'Instance', icon: 'instanceMark' },
  global: { label: 'Global', icon: 'globe' },
};

function ModeBadge({ mode }: { mode: Mode }) {
  const b = MODE_BADGE[mode];
  return (
    <span className={`mode-badge mode-${mode}`}>
      <Icon name={b.icon} size={8} />
      {b.label}
    </span>
  );
}

function Banner({ mode, children }: { mode: Mode; children: ReactNode }) {
  return <div className={`mode-banner banner-${mode}`}>{children}</div>;
}

function NameInput({ value, disabled, onCommit }: { value: string; disabled?: boolean; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="name-input"
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => (draft.trim() && draft !== value ? onCommit(draft.trim()) : setDraft(value))}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

/**
 * What the game actually draws for a node (render.rs): its visible Sprite
 * child's texture when that names a sprite, otherwise its class sprite.
 */
function gameSprite(kind: string, node: SceneNode | null | undefined, stage: Stage): { sheet: string; flip: boolean; from: string } {
  const own = getKind(kind).icon;
  const child = node?.children.map((c) => stage.nodes[c]).find((c) => c && isKindOf(c.kind, 'Sprite') && c.values.visible !== false);
  if (child) {
    const tex = String(child.values.texture ?? classDefault(child.kind, 'texture') ?? '');
    const flip = Boolean(child.values.flip_x ?? classDefault(child.kind, 'flip_x'));
    if (tex && isSprite(tex)) return { sheet: tex, flip, from: `its Sprite child ${child.name}` };
    return { sheet: own, flip, from: `class ${kind} (its Sprite child has no texture)` };
  }
  return { sheet: own, flip: false, from: `class ${kind}` };
}

// ── The Save global's file ──────────────────────────────────────────────────

function SaveFileView({ project }: { project: Project }) {
  const [, bump] = useState(0);
  useEffect(() => {
    const on = () => bump((n) => n + 1);
    window.addEventListener(SAVE_EVENT, on);
    return () => window.removeEventListener(SAVE_EVENT, on);
  }, []);
  const slot = saveSlot(project);
  const f = readSave(project, slot);
  const stageName = (id: string) => project.stages.find((s) => s.id === id)?.name ?? '—';
  return (
    <>
      {' '}
      Play writes progress to save slot {slot} as you go; the <b>Progress</b> fields below are what a new file starts with.
      {f.saved_at ? (
        <dl className="save-file">
          <dt>High score</dt>
          <dd>{f.high_score}</dd>
          <dt>Fastest finish</dt>
          <dd>{f.best_time ? `${f.best_time.toFixed(1)} s` : 'not yet'}</dd>
          <dt>Stages cleared</dt>
          <dd>{f.cleared.length ? f.cleared.map(stageName).join(', ') : 'none'}</dd>
          <dt>Last stage</dt>
          <dd>{f.last_stage ? stageName(f.last_stage) : '—'}</dd>
          <dt>Saved</dt>
          <dd>{new Date(f.saved_at).toLocaleString()}</dd>
        </dl>
      ) : (
        <div className="save-file">Slot {slot} is empty: nothing saved yet.</div>
      )}
      <div className="banner-actions">
        <button className="mini-btn ghost" disabled={!f.saved_at} onClick={() => window.confirm(`Clear save slot ${slot}?`) && clearSave(project, slot)}>
          <Icon name="trash" size={12} /> Clear slot {slot}
        </button>
      </div>
    </>
  );
}

// ── One painted cell ─────────────────────────────────────────────────────────

/** A single cell of a tilemap: its block, and values only this cell has. */
function CellInspector({ sel, stage, project, dispatch }: { sel: { id: string; x: number; y: number }; stage: Stage; project: Project; dispatch: Dispatch<EditorAction> }) {
  const map = stage.nodes[sel.id];
  const kind = map ? blockAt(map, sel.x, sel.y) : undefined;
  if (!map || !kind) {
    return (
      <div className="panel">
        <div className="panel-header">
          <span className="panel-title">Inspector</span>
        </div>
        <div className="empty-state">
          <Icon name="brush" size={32} />
          <span>This cell is empty now.</span>
        </div>
      </div>
    );
  }
  const def = getKind(kind);
  const key = `${sel.x},${sel.y}`;
  const special = specialOf(map);
  const own = special[key] ?? {};
  const isSpecial = key in special;
  const write = (vals: Record<string, number | boolean | string> | null) => {
    const next = { ...special };
    if (vals) next[key] = vals;
    else delete next[key];
    dispatch({ type: 'setField', target: 'instance', id: map.id, key: 'special', value: next });
  };
  // The Block fields (and whatever subclasses add); not Node2D's position and such.
  const chain = kindChain(kind);
  const upto = chain.findIndex((d) => d.kind === 'Block');
  const fields = chain.slice(0, upto < 0 ? chain.length : upto + 1).flatMap((d) => d.fields);
  const bindField = (f: FieldDef): FieldBinding => ({
    value: own[f.key] ?? classDefault(kind, f.key) ?? f.default,
    overridden: f.key in own,
    onChange: (v) => write({ ...own, [f.key]: v as number | boolean | string }),
    onRevert: () => {
      const next = { ...own };
      delete next[f.key];
      write(next);
    },
    revertTitle: `Revert to the ${def.label} class value`,
  });
  const changed = Object.keys(own).length;

  return (
    <div className="panel inspector mode-instance">
      <div className="panel-header">
        <span className="panel-title">Inspector</span>
        <span className="mode-badge mode-instance">
          <Icon name="brush" size={8} />
          Cell
        </span>
      </div>
      <div className="inspector-head">
        <div className="head-icon head-instance" title={`In game: the ${def.icon} tile`}>
          <span className="head-sprite">
            <Icon name={def.icon} size={40} art />
          </span>
          <span className="head-badge">
            <KindIcon kind={kind} size={22} />
          </span>
        </div>
        <div className="head-main">
          <div className="name-input cell-name">{def.label}</div>
          <div className="kind-chain">
            <span>
              cell ({sel.x}, {sel.y}) of
            </span>
            <button className="chain-link" onClick={() => dispatch({ type: 'select', selection: { type: 'instance', id: map.id } })}>
              {map.name}
            </button>
            <span>· block</span>
            <button className="class-pill" onClick={() => dispatch({ type: 'select', selection: { type: 'class', kind } })}>
              <Icon name="classMark" size={8} />
              {kind}
            </button>
          </div>
        </div>
      </div>
      <p className="kind-desc"><Prose text={def.description} /></p>
      <Banner mode="instance">
        {isSpecial ? (
          <>
            A one-off cell. {changed > 0 ? `${plural(changed, 'value')} ${changed === 1 ? 'differs' : 'differ'} from class ${def.label}.` : `Same as class ${def.label} until you change something.`} Edits apply to this cell only.
          </>
        ) : (
          <>Reads its values from class <Code kind="class">{def.kind}</Code>, like every {def.label} cell in this map. Make it special to give just this one its own values.</>
        )}
        <div className="banner-actions">
          {isSpecial ? (
            <button className="mini-btn ghost" onClick={() => write(null)}>
              <Icon name="revert" size={12} /> Make ordinary
            </button>
          ) : (
            <button className="mini-btn" onClick={() => write({})}>
              <Icon name="spark" size={12} /> Make this one special
            </button>
          )}
          <button className="mini-btn ghost" onClick={() => dispatch({ type: 'select', selection: { type: 'instance', id: map.id } })}>
            <Icon name="tilemap" size={12} /> Open {map.name}
          </button>
        </div>
      </Banner>
      <div className="inspector-body">
        {isSpecial && (
          <div className="field-group cell-fields">
            {fields.map((f) => (
              <FieldRow key={f.key} kind={kind} field={f} bind={bindField(f)} stage={stage} project={project} mode="instance" sheet={def.icon} dispatch={dispatch} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Inspector ────────────────────────────────────────────────────────────────

export function Inspector({ state, stage, dispatch }: { state: EditorState; stage: Stage; dispatch: Dispatch<EditorAction> }) {
  const { project, selection } = state;
  const [tab, setTab] = useState<Tab>('traits');
  /** A behavior to open and scroll to (from the engine report's Go to). */
  const [focus, setFocus] = useState<{ key: string; n: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      setTab('actions');
      setFocus((f) => ({ key: (e as CustomEvent<{ key: string }>).detail.key, n: (f?.n ?? 0) + 1 }));
    };
    window.addEventListener(GOTO_BEHAVIOR_EVENT, on);
    return () => window.removeEventListener(GOTO_BEHAVIOR_EVENT, on);
  }, []);
  const selKey = selection ? JSON.stringify(selection) : '';
  const mode: Mode | null = !selection || selection.type === 'cell' ? null : selection.type;

  // Fall back to the first tab when a tab doesn't exist for the new selection.
  useEffect(() => {
    if (!mode) return;
    const valid: Tab[] = mode === 'class' ? ['traits', 'actions', 'instances'] : mode === 'global' ? ['traits', 'events'] : ['traits', 'actions'];
    if (!valid.includes(tab)) setTab('traits');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);

  if (selection?.type === 'cell') return <CellInspector sel={selection} stage={stage} project={project} dispatch={dispatch} />;

  const node: SceneNode | undefined =
    selection?.type === 'instance' ? stage.nodes[selection.id] : selection?.type === 'global' ? project.globals[selection.id] : undefined;
  const kind = selection?.type === 'class' ? selection.kind : node?.kind;

  if (!selection || !mode || !kind || (selection.type !== 'class' && !node)) {
    return (
      <div className="panel">
        <div className="panel-header">
          <span className="panel-title">Inspector</span>
        </div>
        <div className="empty-state">
          <Icon name="pointer" size={32} />
          <span>Select a node or class to view its traits</span>
        </div>
      </div>
    );
  }

  const def = getKind(kind);
  const chain = kindChain(kind);

  // How each field reads and writes in this mode.
  const bindField = (f: FieldDef): FieldBinding => {
    if (mode === 'class') {
      const own = project.classDefaults[kind];
      const overridden = !!own && f.key in own && !equal(own[f.key], inheritedDefault(kind, f.key));
      return {
        value: classDefault(kind, f.key) ?? f.default,
        overridden,
        onChange: (v) => dispatch({ type: 'setClassDefault', kind, key: f.key, value: v }),
        onRevert: () => dispatch({ type: 'clearClassDefault', kind, key: f.key }),
        revertTitle: `Revert to the ${def.extends ?? 'built-in'} default`,
      };
    }
    const target: NodeTarget = mode === 'global' ? 'global' : 'instance';
    const own = node!.values;
    const overridden = f.key in own && !equal(own[f.key], classDefault(kind, f.key));
    return {
      value: own[f.key] ?? classDefault(kind, f.key) ?? f.default,
      overridden,
      onChange: (v) => dispatch({ type: 'setField', target, id: node!.id, key: f.key, value: v }),
      onRevert: () => dispatch({ type: 'clearField', target, id: node!.id, key: f.key }),
      revertTitle: `Revert to the ${kind} class value`,
    };
  };

  const tabs: { id: Tab; label: string; count: number }[] =
    mode === 'class'
      ? [
          { id: 'traits', label: 'Fields', count: allFields(kind).length },
          { id: 'actions', label: 'Behaviors', count: effectiveBehaviors(kind, { drafts: true }).length },
          { id: 'events', label: 'Events', count: chain.flatMap((d) => d.events ?? []).length },
          { id: 'instances', label: 'Instances', count: instancesOf(project, kind).length },
        ]
      : mode === 'global'
        ? [
            { id: 'traits', label: 'Traits', count: allFields(kind).length },
            { id: 'events', label: 'Events', count: chain.flatMap((d) => d.events ?? []).length },
          ]
        : [
            { id: 'traits', label: 'Traits', count: allFields(kind).length },
            { id: 'actions', label: 'Behaviors', count: effectiveBehaviors(kind, { drafts: true }).length },
            { id: 'events', label: 'Events', count: chain.flatMap((d) => d.events ?? []).length },
          ];

  const isRoot = mode === 'instance' && node!.parent === null;
  const instanceCount = instancesOf(project, kind).length;
  const overrideCount = node ? Object.keys(node.values).length : 0;
  const isBlock = mode === 'class' && isBlockKind(kind);
  const paintMap = tilemapsOf(stage)[0];
  const canDeploy = mode === 'class' && !def.abstract && def.kind !== 'Stage' && def.scope !== 'global' && !isBlock;
  const subCount = subclasses(kind).length;

  return (
    <div className={`panel inspector mode-${mode}`}>
      <div className="panel-header">
        <span className="panel-title">Inspector</span>
        <ModeBadge mode={mode} />
      </div>

      <div className="inspector-head">
        {(() => {
          // Two things, side by side: what the game draws (the sprite, never restyled here)
          // and the editor icon used in lists (restylable, except for library classes).
          const target: AppearanceTarget | null =
            mode === 'class' ? (def.builtin ? null : { type: 'class', kind }) : isRoot ? { type: 'stage', id: stage.id } : mode === 'global' ? { type: 'global', id: node!.id } : { type: 'instance', id: node!.id };
          const look = mode === 'class' ? undefined : isRoot ? stage.appearance : node!.appearance;
          const sprite = gameSprite(kind, mode === 'class' ? null : node, stage);
          return (
            <div className={`head-icon head-${mode}`} title={`In game: the ${sprite.sheet} sprite, from ${sprite.from}`}>
              <span className="head-sprite" style={sprite.flip ? { transform: 'scaleX(-1)' } : undefined}>
                <Icon name={sprite.sheet} size={40} art />
              </span>
              <button
                className={`head-badge ${target ? 'restylable' : ''}`}
                disabled={!target}
                title={target ? 'Editor icon (lists and menus): click to change name, icon and colour' : 'Editor icon. Library classes keep their look.'}
                onClick={(e) => target && openAppearanceAt(e.currentTarget, target)}
              >
                <KindIcon kind={kind} size={22} look={look} />
              </button>
            </div>
          );
        })()}
        <div className="head-main">
          {mode === 'class' ? (
            <NameInput value={def.abstract ? def.label.toUpperCase() : def.label} disabled={def.builtin} onCommit={(name) => dispatch({ type: 'renameClass', kind, name })} />
          ) : (
            <NameInput
              value={isRoot ? stage.name : node!.name}
              onCommit={(name) => (isRoot ? dispatch({ type: 'renameStage', id: stage.id, name }) : dispatch({ type: 'rename', id: node!.id, name, target: mode === 'global' ? 'global' : 'instance' }))}
            />
          )}
          <div className="kind-chain">
            {mode === 'class' ? (
              def.extends ? (
                <>
                  <span>extends</span>
                  {chain.slice(1).map((k, i) => (
                    <span key={k.kind} className="chain-item">
                      {i > 0 && <Icon name="chevronRight" size={8} />}
                      <button className="chain-link" onClick={() => dispatch({ type: 'select', selection: { type: 'class', kind: k.kind } })}>
                        {k.abstract ? k.label.toUpperCase() : k.label}
                      </button>
                    </span>
                  ))}
                </>
              ) : (
                <span>base class</span>
              )
            ) : (
              <>
                <span>{mode === 'global' ? 'global instance of' : 'instance of'}</span>
                <button className="class-pill" onClick={() => dispatch({ type: 'select', selection: { type: 'class', kind } })}>
                  <Icon name="classMark" size={8} />
                  {kind}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      <p className="kind-desc"><Prose text={def.description} /></p>

      {mode === 'class' && (
        <Banner mode="class">
          <b>Fields</b> and their starting values for {plural(instanceCount, 'instance')}
          {subCount > 0 && ` and ${plural(subCount, 'subclass')}`}. Instances that set a field keep their own value.
          <div className="banner-actions">
            {canDeploy && (
              <button className="mini-btn" onClick={() => dispatch({ type: 'addNode', kind, parentId: stage.rootId })}>
                <Icon name="deploy" size={12} /> Deploy to {stage.name}
              </button>
            )}
            {isBlock && (
              <button className="mini-btn" disabled={!paintMap} title={paintMap ? `Blocks are painted into a tilemap, not deployed` : `Add a Tilemap to ${stage.name} first`} onClick={() => paintMap && requestPaint(paintMap.id, kind)}>
                <Icon name="brush" size={12} /> {paintMap ? `Paint into ${paintMap.name}` : 'Paint (no tilemap)'}
              </button>
            )}
            {def.kind !== 'Stage' && def.scope !== 'global' && (
              <button className="mini-btn ghost" onClick={() => dispatch({ type: 'addClass', base: kind })}>
                <Icon name="classMark" size={12} /> New subclass
              </button>
            )}
          </div>
        </Banner>
      )}
      {mode === 'instance' && !isRoot && (
        <Banner mode="instance">
          Reads its values from class <Code kind="class">{kind}</Code>. {overrideCount > 0 ? `${plural(overrideCount, 'field')} overridden here.` : 'Nothing overridden yet.'} Edits apply
          to this instance only.
          {isTilemap(node) && isBackgroundArt(node!) && (
            <>
              {' '}
              <b>Background art:</b> drawn behind everything; nothing collides with it.
            </>
          )}
        </Banner>
      )}
      {mode === 'global' && (
        <Banner mode="global">
          One per project, shared by every stage. Any behavior can read <Code kind="class">{kind}</Code> or trigger on its events.
          {isKindOf(kind, 'Game') && (
            <>
              {' '}
              The <b>Run</b> values are kept by the engine during play and carried from stage to stage; reaching a Goal moves on to its Next Stage.
            </>
          )}
          {isKindOf(kind, 'Save') && <SaveFileView project={project} />}
        </Banner>
      )}

      <div className="tabs">
        {tabs.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label} <span className="tab-count">{t.count}</span>
          </button>
        ))}
      </div>

      <div className="inspector-body">
        {tab === 'traits' && <Traits kind={kind} bindField={bindField} stage={stage} project={project} mode={mode} sheet={sheetOf(kind, node, stage)} nodeId={node?.id} dispatch={dispatch} />}
        {tab === 'actions' && <BehaviorsTab kind={kind} project={project} dispatch={dispatch} fromInstance={mode === 'instance'} focus={focus} />}
        {tab === 'events' && (mode !== 'global' ? <ClassEventsTab kind={kind} project={project} dispatch={dispatch} /> : <EventsTab kind={kind} node={node} />)}
        {tab === 'instances' && <InstancesTab kind={kind} project={project} dispatch={dispatch} />}
        {/* Always last: the script this class actually runs, whatever the tab. */}
        <ScriptView project={project} kind={kind} node={mode === 'instance' ? node : undefined} focus={tab} />
      </div>
    </div>
  );
}
