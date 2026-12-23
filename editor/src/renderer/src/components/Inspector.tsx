import { GOTO_BEHAVIOR_EVENT } from './actions';
import { Code, EventName, Prose } from './syntax';
import { typeName } from '../model/typeNames';
import { useEffect, useRef, useState, type Dispatch, type ReactNode } from 'react';
import { ADDED_GROUP, allFields, classDefault, effectiveBehaviors, fieldOwners, getKind, inheritedDefault, isKindOf, kindChain, subclasses } from '../model/kinds';
import { instancesOf, type EditorAction, type EditorState, type NodeTarget, type AppearanceTarget } from '../model/store';
import type { Bindings, FieldDef, FieldValue, NodeKindDef, Project, SceneNode, Stage } from '../model/types';
import { BehaviorsTab } from './Behaviors';
import { FieldEditor } from './fields';
import { Icon, isSprite } from './icons';
import { openMenu } from './ContextMenu';
import { openAppearanceAt } from './Appearance';
import { AssetMenu, type NoneChoice } from './AssetPicker';
import { KindIcon } from './KindIcon';
import { ClassEventsTab, FieldDeclForm, LiveValue } from './Extend';
import { declared } from '../model/extend';
import { undeclaredEmits } from '../model/events';
import { ScriptView } from './ScriptView';
import { LimitEditor } from './LimitEditor';
import { NUMBER_TYPES, limitText, limitsOf } from '../model/limits';
import { engineField } from '../model/engineFields';
import { clearSave, readSave, saveSlot, writeSave } from '../model/savegame';
import { useSaveFiles } from './SaveSwitcher';
import { useLiveWraps } from '../engine/live';
import { wrapTargets } from '../engine/scene';
import { EventCard, FieldCard, HoverCard } from './HoverCard';
import { blockAt, blockCells, isBackgroundArt, isBlockKind, isTilemap, requestPaint, specialOf, tilemapsOf } from '../model/terrain';
import { AnimationTab, animates } from './AnimationTab';
import { clipNames } from './pixelart';

type Mode = 'instance' | 'global' | 'class';
type Tab = 'traits' | 'actions' | 'animation' | 'events' | 'instances';

const equal = (a: FieldValue | undefined, b: FieldValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

// ── Fields ───────────────────────────────────────────────────────────────────

/** The engine itself reads this field: say what it does, so nothing looks like magic. */
function EngineBadge({ kind, field }: { kind: string; field: FieldDef }) {
  const e = engineField(kind, field.key);
  if (!e || e.quiet) return null;
  return (
    <span className="engine-badge" title={`${e.system}: ${e.does}${e.writes ? ' The engine also changes it while the game runs.' : ''}\nAny class with a ${field.key} field gets this.`}>
      <Icon name="kernel" size={11} />
      {e.system}
    </span>
  );
}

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
  const wide = field.type === 'bindings' || field.type === 'clip' || field.type === 'palette' || field.type === 'specialCells' || field.type === 'scenery';
  const [limiting, setLimiting] = useState(false);
  // Limits belong to a class's instances; painted blocks aren't instances the engine runs, so they get none.
  const limitable = !!dispatch && NUMBER_TYPES.includes(field.type) && !isKindOf(kind, 'Block') && !isKindOf(kind, 'Tilemap');
  const limit = limitable ? limitsOf(kindChain(kind).map((d) => d.kind))[field.key] : undefined;
  return (
    <>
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
          ...(limitable ? ['sep' as const, { label: limit ? `Limit: ${limitText(limit)}…` : 'Limit…', icon: 'lock', hint: `Keep ${field.key} inside a range on every ${kind}. The engine enforces it.`, onSelect: () => setLimiting(true) }] : []),
          ...(onEdit ? ['sep' as const, { label: 'Edit field…', icon: 'brush', onSelect: onEdit }] : []),
        ]);
      }}
    >
      <HoverCard className="field-label" card={() => <FieldCard kind={kind} field={field} />}>
        <span className="field-name">{field.label}</span>
        {onEdit && (
          <button className="field-edit" title="Rename, retype or remove this field" onClick={onEdit}>
            <Icon name="brush" size={11} />
          </button>
        )}
        <OwnerBadge kind={kind} field={field} />
        <EngineBadge kind={kind} field={field} />
        {limit && (
          <button className="limit-chip" title={`The engine keeps ${field.key} ${limitText(limit)} on every ${kind}. Click to change.`} onClick={() => setLimiting(true)}>
            <Icon name="lock" size={10} /> {limit.min && limit.max ? `${limit.min}–${limit.max}` : limit.max ? `≤ ${limit.max}` : `≥ ${limit.min}`}
          </button>
        )}
        {field.type !== 'bindings' && field.type !== 'tilegrid' && <LiveValue nodeId={nodeId} fieldKey={field.key} />}
      </HoverCard>
      <div className="field-editor">
        <FieldEditor field={field} value={bind.value} stage={stage} project={project} onChange={bind.onChange} sheet={sheet} nodeId={nodeId} dispatch={dispatch} />
      </div>
      <button className={`revert ${bind.overridden ? 'show' : ''}`} title={bind.revertTitle} onClick={bind.onRevert} tabIndex={bind.overridden ? 0 : -1}>
        <Icon name="revert" size={12} />
      </button>
    </div>
    {limiting && dispatch && <LimitEditor kind={kind} field={field} project={project} dispatch={dispatch} onDone={() => setLimiting(false)} />}
    </>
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
  const get = (key: string) => {
    const f = allFields(kind).find((x) => x.key === key);
    return f ? bindField(f).value : undefined;
  };
  const shown = def.fields.filter((f) => !f.showIf || f.showIf((key) => get(key) as FieldValue));
  const groups = new Map<string, FieldDef[]>();
  for (const f of shown) groups.set(f.group ?? '', [...(groups.get(f.group ?? '') ?? []), f]);
  // Ungrouped fields come last, under "Other" once anything else is grouped (a built-in class says ADDED_GROUP).
  for (const g of [ADDED_GROUP, '']) {
    const loose = groups.get(g);
    if (loose) groups.delete(g), groups.set(g, loose);
  }
  const overrides = def.fields.filter((f) => bindField(f).overridden).length;

  return (
    <div className={`kind-section ${open ? 'open' : ''}`} data-cat={def.category ?? 'core'}>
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
              {(group || groups.size > 1) && (
                <div className="field-group-label">
                  <span>{group || 'Other'}</span>
                  {declares && group && editing !== `+${group}` && (
                    <button className="field-group-add" onClick={() => setEditing(`+${group}`)} title={`Add a field to ${group}`}>
                      <Icon name="plus" size={10} />
                    </button>
                  )}
                </div>
              )}
              {fields.map((f) =>
                editing === f.key ? (
                  <FieldDeclForm key={f.key} project={project} kind={kind} field={f} dispatch={dispatch} onDone={() => setEditing(null)} />
                ) : (
                  <FieldRow key={f.key} kind={kind} field={f} bind={bindField(f)} stage={stage} project={project} mode={mode} sheet={sheet} nodeId={nodeId} dispatch={dispatch} onEdit={declares && mine.has(f.key) ? () => setEditing(f.key) : undefined} />
                ),
              )}
              {editing === `+${group}` && group && <FieldDeclForm project={project} kind={kind} group={group} dispatch={dispatch} onDone={() => setEditing(null)} />}
            </div>
          ))}
          {declares &&
            (editing === '+' ? (
              <FieldDeclForm project={project} kind={kind} dispatch={dispatch} onDone={() => setEditing(null)} />
            ) : (
              <div className="field-group">
                {def.fields.length === 0 &&
                  (isBlockKind(kind) ? (
                    <div className="hint-note">
                      <Code kind="class">{kind}</Code> has only what it inherits. Add a field (a number, bool, text or choice) for anything a body should know about standing on it, like <Code kind="field">slip</Code> or <Code kind="field">footstep</Code>. A behavior that <Code kind="kw">reads</Code> <Code kind="class">Tiles</Code> gets it from the block underfoot.
                    </div>
                  ) : (
                    <div className="hint-note"><Code kind="class">{kind}</Code> has only what it inherits. Add fields for anything its behaviors need to know or remember, like <Code kind="field">crit_bonus</Code> or <Code kind="field">weak_spot</Code>.</div>
                  ))}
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

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : /(s|x|ch|sh)$/.test(word) ? 'es' : 's'}`;

function EventsTab({ kind, node, project }: { kind: string; node?: SceneNode; project: Project }) {
  const events = kindChain(kind).flatMap((d) => (d.events ?? []).map((e) => ({ ...e, owner: d.kind })));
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
                <HoverCard as="span" key={n} className="event-chip" card={() => <EventCard owner={ev.owner} ev={ev} shown={n} project={project} />}>
                  <EventName owner={kind} name={n} />
                </HoverCard>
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

/** A block class's instances are its painted cells, grouped by the tilemap they're in. */
function BlockCellsTab({ kind, project, dispatch }: { kind: string; project: Project; dispatch: Dispatch<EditorAction> }) {
  const list = blockCells(project, kind);
  return (
    <div className="instance-list">
      <div className="hint-note">
        Each painted cell is an instance of <Code kind="class">{kind}</Code>. Click a cell on the stage to inspect it, or make it a one-off.
      </div>
      {list.length === 0 && <div className="hint-note">Not painted anywhere yet.</div>}
      {list.map(({ stage, map, count }) => {
        const oneOffs = Object.keys(specialOf(map)).filter((k) => {
          const [x, y] = k.split(',').map(Number);
          return blockAt(map, x, y) === kind;
        }).length;
        return (
          <button
            key={map.id}
            className="instance-row"
            title={`Open tilemap ${map.name}`}
            onClick={() => {
              dispatch({ type: 'setStage', id: stage.id });
              dispatch({ type: 'select', selection: { type: 'instance', id: map.id } });
            }}
          >
            <span className="node-chip chip-instance">
              <KindIcon kind={map.kind} size={24} />
            </span>
            <span className="instance-name">{map.name}</span>
            <span className="instance-stage">{stage.name}</span>
            <span className="tree-spacer" />
            {oneOffs > 0 && <span className="override-count over-instance">{plural(oneOffs, 'one-off')}</span>}
            <span className="override-count">{plural(count, 'cell')}</span>
          </button>
        );
      })}
    </div>
  );
}

function InstancesTab({ kind, project, dispatch }: { kind: string; project: Project; dispatch: Dispatch<EditorAction> }) {
  if (isBlockKind(kind)) return <BlockCellsTab kind={kind} project={project} dispatch={dispatch} />;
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

/**
 * An editable name. A commit always puts the field back to the current name:
 * if the edit took, `value` changes and the field follows it; if the model
 * refused it (and says why), the field doesn't keep text that never applied.
 */
function NameInput({ value, disabled, onCommit }: { value: string; disabled?: boolean; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const v = draft.trim();
    setDraft(value);
    if (v && v !== value) onCommit(v);
  };
  return (
    <input
      className="name-input"
      value={draft}
      disabled={disabled}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') (setDraft(value), (e.target as HTMLInputElement).blur());
      }}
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

/**
 * The sprite in the Inspector header: what the game draws, and the way to change it.
 * A class shows its default sprite (what every instance draws unless it picks its own);
 * an instance shows its own, set on its Sprite child (added if it has none).
 */
function HeadSprite({
  kind,
  mode,
  node,
  sprite,
  stage,
  project,
  dispatch,
}: {
  kind: string;
  mode: string;
  node: SceneNode | null | undefined;
  sprite: { sheet: string; flip: boolean; from: string };
  stage: Stage;
  project: Project;
  dispatch: Dispatch<EditorAction>;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const def = getKind(kind);
  const own = project.classes.find((c) => c.kind === kind);
  const child = node?.children.map((c) => stage.nodes[c]).find((c) => c && isKindOf(c.kind, 'Sprite') && c.values.visible !== false);

  let value = '';
  let none: NoneChoice;
  let pick: ((v: string) => void) | null;
  let what: string;
  if (mode === 'class') {
    // Library classes keep their sprite, like their icon; the developer's own classes choose one.
    const parent = def.extends ? getKind(def.extends).icon : def.icon;
    value = own?.sprite ?? '';
    none = { label: `Inherit from ${def.extends ?? 'parent'}`, hint: parent, sprite: parent };
    pick = own ? (v) => dispatch({ type: 'setClassSprite', kind, sprite: v || null }) : null;
    what = own ? `Default sprite for every ${def.label}: click to change` : `Library classes keep their sprite. Each instance can pick its own, or make a subclass.`;
  } else {
    value = child ? String(child.values.texture ?? classDefault(child.kind, 'texture') ?? '') : '';
    none = { label: 'Class default', hint: `${def.label} draws ${def.icon}`, sprite: def.icon };
    pick = node
      ? (v) => {
          if (child) return dispatch({ type: 'setField', target: 'instance', id: child.id, key: 'texture', value: v });
          if (!v) return;
          dispatch({ type: 'addNode', kind: 'Sprite', parentId: node.id, values: { texture: v } });
          dispatch({ type: 'select', selection: { type: 'instance', id: node.id } }); // stay on this node
        }
      : null;
    what = `In game: ${sprite.sheet}, from ${sprite.from}. Click to change`;
  }

  return (
    <>
      <button ref={ref} className={`head-sprite ${pick ? 'pickable' : ''} ${open ? 'open' : ''}`} disabled={!pick} title={what} onClick={() => setOpen((o) => !o)}>
        <span style={sprite.flip ? { transform: 'scaleX(-1)' } : undefined}>
          <Icon name={sprite.sheet} size={40} art />
        </span>
        {pick && (
          <span className="head-sprite-edit" aria-hidden>
            <Icon name="brush" size={10} exact />
          </span>
        )}
      </button>
      {open && pick && (
        <AssetMenu
          anchor={ref.current}
          assetType="image"
          title={mode === 'class' ? `Default sprite · ${def.label}` : `Sprite · ${node?.name ?? ''}`}
          value={value}
          none={none}
          onPick={(v) => {
            pick(v);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

// ── Wrapping ────────────────────────────────────────────────────────────────

/**
 * The subclasses this can become with a `Wrap` request (ENGINE.md, "Wrapping"),
 * and, during Play, what it is wrapped in right now.
 */
function WrapLine({ project, kind, id }: { project: Project; kind: string; id?: string }) {
  const now = useLiveWraps(id);
  const forms = wrapTargets(project).filter((c) => c !== kind && isKindOf(c, kind));
  if (!forms.length && !now) return null;
  return (
    <>
      {' '}
      {now ? (
        <>
          <b>Now wrapped:</b> {now}.
        </>
      ) : (
        <>
          Can wrap into {forms.map((c, i) => (
            <span key={c}>
              {i > 0 && ', '}
              <Code kind="class">{c}</Code>
            </span>
          ))}{' '}
          for a while (a <Code kind="kw">Wrap</Code> request).
        </>
      )}
    </>
  );
}

// ── The Save global's file ──────────────────────────────────────────────────

function SaveFileView({ project }: { project: Project }) {
  useSaveFiles();
  const slot = saveSlot(project);
  const f = readSave(project, slot);
  const [name, setName] = useState(f.name ?? '');
  useEffect(() => setName(f.name ?? ''), [f.name, slot]);
  const stageName = (id: string) => project.stages.find((s) => s.id === id)?.name ?? '—';
  const commitName = () => name.trim() !== (f.name ?? '') && writeSave(project, { name: name.trim() || undefined }, slot);
  return (
    <>
      {' '}
      Play writes progress to save slot {slot} as you go; the <b>Progress</b> fields below are what a new file starts with. Switch, copy and set up test saves from the save picker next to Play.
      <label className="save-name">
        <span>Name</span>
        <input
          className="text-input"
          value={name}
          placeholder={`Slot ${slot}`}
          spellCheck={false}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setName(f.name ?? '');
          }}
        />
      </label>
      {f.saved_at ? (
        <dl className="save-file">
          <dt>Last stage</dt>
          <dd>{f.last_stage ? stageName(f.last_stage) : '—'}</dd>
          {f.run && (
            <>
              <dt>Run there</dt>
              <dd>
                {f.run.score} pts · {f.run.coins} coins · {f.run.lives} lives
              </dd>
            </>
          )}
          <dt>High score</dt>
          <dd>{f.high_score}</dd>
          <dt>Fastest finish</dt>
          <dd>{f.best_time ? `${f.best_time.toFixed(1)} s` : 'not yet'}</dd>
          <dt>Stages cleared</dt>
          <dd>{f.cleared.length ? f.cleared.map(stageName).join(', ') : 'none'}</dd>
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
type CellScope = 'cell' | 'class' | 'new';

/**
 * One painted cell. A block is a class you paint with: each cell is an instance
 * of it, but a light one that lives inside its tilemap (no name, position or
 * behaviors), so editing here asks first what the change is for: this cell,
 * every cell of the class, or a new block type to paint where it should apply.
 */
function CellInspector({ sel, stage, project, dispatch }: { sel: { id: string; x: number; y: number }; stage: Stage; project: Project; dispatch: Dispatch<EditorAction> }) {
  const map = stage.nodes[sel.id];
  const kind = map ? blockAt(map, sel.x, sel.y) : undefined;
  const key = `${sel.x},${sel.y}`;
  const isSpecial = !!map && key in specialOf(map);
  const [scope, setScope] = useState<CellScope>('cell');
  const [name, setName] = useState('');
  const [made, setMade] = useState<string | null>(null);
  // A different cell starts over.
  useEffect(() => {
    setScope('cell');
    setName('');
  }, [sel.id, sel.x, sel.y]);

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
  const special = specialOf(map);
  const own = special[key] ?? {};
  const write = (vals: Record<string, number | boolean | string> | null) => {
    const next = { ...special };
    if (vals) next[key] = vals;
    else delete next[key];
    dispatch({ type: 'setField', target: 'instance', id: map.id, key: 'special', value: next });
  };
  // The Block fields and whatever its subclasses add; not Terrain's or Node2D's.
  const chain = kindChain(kind);
  const upto = chain.findIndex((d) => d.kind === 'Block');
  const fields = chain.slice(0, upto < 0 ? chain.length : upto + 1).flatMap((d) => d.fields);
  const where = blockCells(project, kind);
  const total = where.reduce((n, w) => n + w.count, 0);
  const elsewhere = where.filter((w) => w.map.id !== map.id).length;
  const changed = Object.keys(own).length;
  const suggested = `${kind.startsWith('My') ? '' : 'My'}${kind}`;

  const cellBind = (f: FieldDef): FieldBinding => ({
    value: own[f.key] ?? classDefault(kind, f.key) ?? f.default,
    overridden: f.key in own,
    onChange: (v) => write({ ...own, [f.key]: v as number | boolean | string }),
    onRevert: () => {
      const next = { ...own };
      delete next[f.key];
      write(Object.keys(next).length ? next : null);
    },
    revertTitle: `Back to the ${def.label} class value`,
  });
  const classBind = (f: FieldDef): FieldBinding => {
    const mine = project.classDefaults[kind];
    return {
      value: classDefault(kind, f.key) ?? f.default,
      overridden: !!mine && f.key in mine && !equal(mine[f.key], inheritedDefault(kind, f.key)),
      onChange: (v) => dispatch({ type: 'setClassDefault', kind, key: f.key, value: v }),
      onRevert: () => dispatch({ type: 'clearClassDefault', kind, key: f.key }),
      revertTitle: `Revert to the ${def.extends ?? 'built-in'} default`,
    };
  };
  const create = () => {
    dispatch({ type: 'blockTypeFromCell', mapId: map.id, x: sel.x, y: sel.y, name: name.trim() || suggested });
    setMade(name.trim() || suggested);
    // Straight to the new class's values: that's what you'd set next.
    setScope('class');
  };

  return (
    <div className="panel inspector mode-instance">
      <div className="panel-header">
        <span className="panel-title">Inspector</span>
        <span className="mode-badge mode-instance" title="A painted cell: an instance of a block class">
          <Icon name="brush" size={8} />
          Block cell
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
            <span>cell of</span>
            <button className="class-pill" onClick={() => dispatch({ type: 'select', selection: { type: 'class', kind } })} title={`Open block class ${kind}`}>
              <Icon name="classMark" size={8} />
              {kind}
            </button>
            <span>in</span>
            <button className="chain-link" onClick={() => dispatch({ type: 'select', selection: { type: 'instance', id: map.id } })} title={`Open tilemap ${map.name}`}>
              {map.name}
            </button>
            <span className="cell-xy">({sel.x}, {sel.y})</span>
          </div>
        </div>
      </div>
      <Banner mode="instance">
        <b>Blocks are classes you paint with.</b> Every painted cell is an instance of its block class, so this one reads <Code kind="class">{kind}</Code>&rsquo;s values
        {total > 1 ? `, like the other ${plural(total - 1, `${def.label} cell`)}` : ` (it's the only ${def.label} cell so far)`}. A cell lives inside its tilemap: it has no name, position or behaviors of its own.
        {isSpecial && (
          <>
            {' '}
            <b>This one is a one-off:</b> {changed > 0 ? `${plural(changed, 'value')} ${changed === 1 ? 'differs' : 'differ'} from the class.` : 'same as the class so far.'}
          </>
        )}
      </Banner>

      <div className="cell-scope" role="tablist" aria-label="What the change is for">
        <span className="cell-scope-label">Change</span>
        <button className={scope === 'cell' ? 'active' : ''} onClick={() => setScope('cell')} title="Give just this cell its own values">
          Just this cell
        </button>
        <button className={scope === 'class' ? 'active' : ''} onClick={() => setScope('class')} title={`Edit class ${kind}: every cell painted with it changes`}>
          Every {def.label} <span className="tab-count">{total}</span>
        </button>
        <button className={scope === 'new' ? 'active' : ''} onClick={() => setScope('new')} title={`A new kind of ${def.label}, to paint over just the cells you choose`}>
          <Icon name="plus" size={10} /> New type
        </button>
      </div>

      <div className="inspector-body">
        {scope === 'cell' && (
          <>
            <p className="cell-scope-note">
              Edits stay on this one cell. For a whole patch of {def.label}, make a <a onClick={() => setScope('new')}>new block type</a> and paint it there.
              {isSpecial && (
                <>
                  {' '}
                  <a onClick={() => write(null)}>Make it ordinary again</a>.
                </>
              )}
            </p>
            <div className="field-group cell-fields">
              {fields.map((f) => (
                <FieldRow key={f.key} kind={kind} field={f} bind={cellBind(f)} stage={stage} project={project} mode="instance" sheet={def.icon} dispatch={dispatch} />
              ))}
            </div>
          </>
        )}
        {scope === 'class' && (
          <>
            <p className="cell-scope-note">
              Edits class <Code kind="class">{kind}</Code>:{' '}
              {total > 1 ? `all ${total} of its cells${elsewhere > 0 ? `, here and in ${plural(elsewhere, 'other tilemap')},` : ''} change, except values a one-off cell sets itself.` : 'this cell, and every cell you paint with it later.'} To add a value Akimbo doesn&rsquo;t have, <a onClick={() => dispatch({ type: 'select', selection: { type: 'class', kind } })}>open the class</a> and add a field.
            </p>
            <div className="field-group cell-fields">
              {fields.map((f) => (
                <FieldRow key={f.key} kind={kind} field={f} bind={classBind(f)} stage={stage} project={project} mode="class" sheet={def.icon} dispatch={dispatch} />
              ))}
            </div>
          </>
        )}
        {scope === 'new' && (
          <div className="cell-new">
            <p className="cell-scope-note">
              A new block class that extends <Code kind="class">{kind}</Code>: it starts with {changed > 0 ? `this cell's ${plural(changed, 'one-off value')}` : `${def.label}'s values`}, and this cell is repainted with it. Then paint it over every cell that should behave the same way, and give it fields of its own if you need them.
            </p>
            <label className="cell-new-row">
              <span>Name</span>
              <input
                className="text-input"
                value={name}
                placeholder={suggested}
                spellCheck={false}
                onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && create()}
                autoFocus
              />
            </label>
            <div className="banner-actions">
              <button className="mini-btn" onClick={create}>
                <Icon name="classMark" size={12} /> Create {name.trim() || suggested}
              </button>
            </div>
            <p className="cell-scope-note dim">
              Example: for slippery ground, make <Code kind="class">IcyGround</Code>, set its Traction near 0 and paint it where the player should slide.
            </p>
          </div>
        )}
        {made && made === kind && (
          <div className="cell-made">
            <Icon name="check" size={12} />
            <span>
              Made <Code kind="class">{kind}</Code>. Set its values above, then paint it over the other cells.
            </span>
            <button className="mini-btn" onClick={() => requestPaint(map.id, kind)}>
              <Icon name="brush" size={12} /> Paint {kind}
            </button>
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
    const blockClass = mode === 'class' && !!kind && isBlockKind(kind);
    const valid: Tab[] = blockClass ? ['traits', 'events', 'instances'] : mode === 'class' ? ['traits', 'actions', 'events', 'instances'] : mode === 'global' ? ['traits', 'events'] : ['traits', 'actions', 'events'];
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

  // Declared events, plus ones its behaviors send without a declaration (the Events tab lists both).
  const eventCount = chain.flatMap((d) => d.events ?? []).length + (mode === 'global' ? 0 : undeclaredEmits(project, kind).length);
  const isRoot0 = mode === 'instance' && node?.parent === null;
  const tabs: { id: Tab; label: string; count: number }[] =
    mode === 'class' && isBlockKind(kind)
      ? [
          // Blocks are painted cells, not entities: they run no behaviors (a body's behavior reads them).
          { id: 'traits', label: 'Fields', count: allFields(kind).length },
          { id: 'events', label: 'Events', count: eventCount },
          { id: 'instances', label: 'Cells', count: blockCells(project, kind).reduce((n, w) => n + w.count, 0) },
        ]
      : mode === 'class'
      ? [
          { id: 'traits', label: 'Fields', count: allFields(kind).length },
          { id: 'actions', label: 'Behaviors', count: effectiveBehaviors(kind, { drafts: true }).length },
          ...(animates(kind) ? [{ id: 'animation' as Tab, label: 'Animation', count: clipNames(getKind(kind).icon).length }] : []),
          { id: 'events', label: 'Events', count: eventCount },
          { id: 'instances', label: 'Instances', count: instancesOf(project, kind).length },
        ]
      : mode === 'global'
        ? [
            { id: 'traits', label: 'Traits', count: allFields(kind).length },
            { id: 'events', label: 'Events', count: eventCount },
          ]
        : [
            { id: 'traits', label: 'Traits', count: allFields(kind).length },
            { id: 'actions', label: 'Behaviors', count: effectiveBehaviors(kind, { drafts: true }).length },
            ...(animates(kind) && !isRoot0 ? [{ id: 'animation' as Tab, label: 'Animation', count: clipNames(sheetOf(kind, node, stage)).length }] : []),
            { id: 'events', label: 'Events', count: eventCount },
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
            <div className={`head-icon head-${mode}`}>
              <HeadSprite kind={kind} mode={mode} node={mode === 'class' ? null : node} sprite={sprite} stage={stage} project={project} dispatch={dispatch} />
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
          {isBlock ? (
            <>
              <b>A block class:</b> a tile type you paint. Its instances are its painted cells, {plural(blockCells(project, kind).reduce((n, w) => n + w.count, 0), 'cell')} so far
              {subCount > 0 && `, plus ${plural(subCount, 'subclass')}`}. Values set here apply to every cell except one-offs. Blocks run no behaviors; a body&rsquo;s behavior reads the block underfoot (<Code kind="kw">reads</Code> <Code kind="class">Tiles</Code>), including fields you add.
            </>
          ) : (
            <>
              <b>Fields</b> and their starting values for {plural(instanceCount, 'instance')}
              {subCount > 0 && ` and ${plural(subCount, 'subclass')}`}. Instances that set a field keep their own value.
              <WrapLine project={project} kind={kind} />
            </>
          )}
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
          <WrapLine project={project} kind={kind} id={node?.id} />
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
        {tab === 'animation' && <AnimationTab kind={kind} node={mode === 'instance' ? node : undefined} stage={stage} project={project} sheet={mode === 'class' ? getKind(kind).icon : sheetOf(kind, node, stage)} dispatch={dispatch} />}
        {tab === 'actions' && <BehaviorsTab kind={kind} project={project} dispatch={dispatch} fromInstance={mode === 'instance'} focus={focus} />}
        {tab === 'events' && (mode !== 'global' ? <ClassEventsTab kind={kind} project={project} dispatch={dispatch} /> : <EventsTab kind={kind} node={node} project={project} />)}
        {tab === 'instances' && <InstancesTab kind={kind} project={project} dispatch={dispatch} />}
        {/* Always last: the script this class actually runs, whatever the tab. */}
        <ScriptView project={project} kind={kind} node={mode === 'instance' ? node : undefined} focus={tab === 'animation' ? 'traits' : tab} />
      </div>
    </div>
  );
}
