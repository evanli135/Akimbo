import { Icon } from './icons';
import { SceneryLayers, SceneryPicker } from './SceneryPicker';
import { trackPointer } from './drag';
import { Combobox, type ComboOption } from './Combobox';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { allKinds, getKind, hasKind, matchesRef } from '../model/kinds';
import type { Bindings, FieldDef, FieldType, FieldValue, Palette, Project, SpecialCells, Stage, Vec2 } from '../model/types';
import type { Dispatch } from 'react';
import type { EditorAction } from '../model/store';
import { BLOCK_CHARS, blockAt, blocksUsed, paintableBlocks, requestPaint } from '../model/terrain';
import { openMenu } from './ContextMenu';
import { KindIcon } from './KindIcon';
import { ClipPicker } from './ClipPicker';
import { AssetInput } from './AssetPicker';

const round = (v: number, step = 0.01) => {
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  return Number(v.toFixed(decimals));
};

/**
 * Numeric input with Blender/Godot-style drag-to-scrub on its label.
 */
export function NumberInput({
  value,
  onChange,
  step = 0.1,
  min,
  max,
  integer,
  unit,
  axis,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  integer?: boolean;
  unit?: string;
  axis?: 'x' | 'y';
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const clampV = (v: number) => {
    let n = integer ? Math.round(v) : round(v, step);
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    return n;
  };

  const scrub = (e: React.PointerEvent) => {
    if (disabled) return;
    e.preventDefault();
    const startX = e.clientX;
    const start = value;
    const s = integer ? 1 : step;
    document.body.classList.add('scrubbing');
    trackPointer(
      e,
      (ev) => {
        const dx = ev.clientX - startX;
        const mult = ev.shiftKey ? 0.1 : 1;
        onChange(clampV(start + Math.round(dx / 4) * s * mult));
      },
      () => document.body.classList.remove('scrubbing'),
    );
  };

  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    if (!Number.isNaN(n)) onChange(clampV(n));
    setDraft(null);
  };

  const shown = integer ? String(value) : String(round(value, step));

  return (
    <div className={`num-input ${disabled ? 'disabled' : ''}`}>
      <span className={`num-handle ${axis ? `axis-${axis}` : ''}`} onPointerDown={scrub} title="Drag to adjust">
        {axis ? axis.toUpperCase() : <span className="scrub-grip" />}
      </span>
      <input
        value={draft ?? shown}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(null);
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(clampV(value + (e.key === 'ArrowUp' ? 1 : -1) * (integer ? 1 : step)));
          }
        }}
      />
      {unit && <span className="num-unit">{unit}</span>}
    </div>
  );
}

function Slider({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range"
      className="slider"
      min={min}
      max={max}
      step={(max - min) / 200}
      value={value}
      style={{ ['--pct' as string]: `${pct}%` }}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

export function Toggle({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button className={`toggle ${value ? 'on' : ''}`} role="switch" aria-checked={value} disabled={disabled} onClick={() => onChange(!value)}>
      <span className="toggle-knob" />
    </button>
  );
}

/** Type-or-pick field (enums, references): a full-width Combobox. */
export function Select({ value, options, onChange, freeText }: { value: string; options: ComboOption[]; onChange: (v: string) => void; freeText?: boolean }) {
  return (
    <div className="select">
      <Combobox variant="field" value={value} options={options} onChange={onChange} freeText={freeText} />
    </div>
  );
}

export function TextInput({ value, onChange, mono }: { value: string; onChange: (v: string) => void; mono?: boolean }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={`text-input ${mono ? 'mono' : ''}`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onChange(draft)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="color-input">
      <button className="swatch" style={{ background: value }} onClick={() => ref.current?.click()} />
      <input ref={ref} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="color-native" />
      <TextInput value={value.toUpperCase()} onChange={(v) => /^#[0-9a-f]{6}$/i.test(v) && onChange(v.toLowerCase())} mono />
    </div>
  );
}

/** Display name for a KeyboardEvent, matching the names used in bindings. */
function keyName(e: KeyboardEvent): string {
  if (e.key === ' ') return 'Space';
  if (e.key.length === 1) return e.key.toUpperCase();
  return e.key;
}

const KEY_GLYPH: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc' };

/**
 * Input map editor: each named input has a list of keys. Click + to capture
 * a key, click a key cap to remove it.
 */
function BindingsEditor({ value, onChange }: { value: Bindings; onChange: (v: Bindings) => void }) {
  const [capturing, setCapturing] = useState<string | null>(null);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    if (!capturing) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== 'Escape' || e.shiftKey) {
        const k = keyName(e);
        const keys = value[capturing] ?? [];
        if (!keys.includes(k)) onChange({ ...value, [capturing]: [...keys, k] });
      }
      setCapturing(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing, value, onChange]);

  const addInput = () => {
    const n = newName.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (n && !(n in value)) onChange({ ...value, [n]: [] });
    setNewName('');
  };

  return (
    <div className="bindings">
      {Object.entries(value).map(([input, keys]) => (
        <div key={input} className="binding-row">
          <span className="binding-name">{input}</span>
          <div className="binding-keys">
            {keys.map((k) => (
              <button key={k} className="keycap" title={`Remove ${k}`} onClick={() => onChange({ ...value, [input]: keys.filter((x) => x !== k) })}>
                {KEY_GLYPH[k] ?? k}
              </button>
            ))}
            <button className={`keycap add ${capturing === input ? 'capturing' : ''}`} onClick={() => setCapturing(capturing === input ? null : input)}>
              {capturing === input ? 'press a key…' : '+'}
            </button>
          </div>
          <button
            className="binding-remove"
            title={`Remove input ${input}`}
            onClick={() => {
              const { [input]: _, ...rest } = value;
              onChange(rest);
            }}
          >
            <Icon name="x" size={12} />
          </button>
        </div>
      ))}
      <div className="binding-row new">
        <input className="text-input mono" placeholder="new input…" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addInput()} />
        <button className="mini-btn" onClick={addInput} disabled={!newName.trim()}>
          <Icon name="plus" size={12} /> Add
        </button>
      </div>
    </div>
  );
}

// ── Field widget registry ────────────────────────────────────────────────────
//
// Each field type maps to one widget. Register a new FieldType's widget with
// `registerFieldWidget` and every inspector picks it up; nothing else changes.

export interface FieldWidgetProps {
  field: FieldDef;
  value: FieldValue;
  onChange: (v: FieldValue) => void;
  stage: Stage;
  project: Project;
  /** Sprite sheet of the node being edited (for clip pickers). */
  sheet?: string;
  /** The instance or global being edited (absent for class defaults). */
  nodeId?: string;
  dispatch?: Dispatch<EditorAction>;
}
export type FieldWidget = ComponentType<FieldWidgetProps>;

const FIELD_WIDGETS = new Map<FieldType, FieldWidget>();
export function registerFieldWidget(type: FieldType, widget: FieldWidget): void {
  FIELD_WIDGETS.set(type, widget);
}

const NumberField: FieldWidget = ({ field, value, onChange }) => {
  const n = value as number;
  const hasRange = field.min !== undefined && field.max !== undefined;
  return (
    <div className="num-row">
      {hasRange && <Slider value={n} min={field.min!} max={field.max!} onChange={(v) => onChange(field.type !== 'float' ? Math.round(v) : round(v, field.step))} />}
      <NumberInput value={n} onChange={onChange} step={field.step} min={field.type === 'uint' ? Math.max(0, field.min ?? 0) : field.min} max={field.max} integer={field.type !== 'float'} unit={field.unit} />
    </div>
  );
};

registerFieldWidget('float', NumberField);
registerFieldWidget('int', NumberField);
registerFieldWidget('uint', NumberField);
registerFieldWidget('vec2', ({ field, value, onChange }) => {
  const v = value as Vec2;
  return (
    <div className="vec2">
      <NumberInput axis="x" value={v.x} step={field.step} onChange={(x) => onChange({ ...v, x })} />
      <NumberInput axis="y" value={v.y} step={field.step} onChange={(y) => onChange({ ...v, y })} />
      {field.unit && <span className="vec-unit">{field.unit}</span>}
    </div>
  );
});
registerFieldWidget('bool', ({ value, onChange }) => <Toggle value={value as boolean} onChange={onChange} />);
registerFieldWidget('color', ({ value, onChange }) => <ColorInput value={value as string} onChange={onChange} />);
registerFieldWidget('enum', ({ field, value, onChange }) => (
  <Select value={value as string} options={(field.options ?? []).map((o) => ({ value: o, label: o }))} onChange={onChange} />
));
registerFieldWidget('text', ({ value, onChange }) => <TextInput value={value as string} onChange={onChange} />);
registerFieldWidget('asset', ({ field, value, onChange }) => <AssetInput value={value as string} assetType={field.assetType} onChange={onChange} />);
registerFieldWidget('scenery', ({ value, onChange, stage, nodeId }) => <SceneryPicker value={value as string} onChange={onChange} stage={stage} nodeId={nodeId} />);
registerFieldWidget('sceneryLayers', ({ value, onChange, stage, nodeId }) => <SceneryLayers value={value as string} onChange={onChange} stage={stage} nodeId={nodeId} />);
registerFieldWidget('stageRef', ({ value, onChange, project }) => (
  <Select value={value as string} options={[{ value: '', label: 'None' }, ...project.stages.map((s) => ({ value: s.id, label: s.name }))]} onChange={onChange} />
));
registerFieldWidget('bindings', ({ value, onChange }) => <BindingsEditor value={value as Bindings} onChange={onChange} />);
registerFieldWidget('nodeRef', ({ field, value, onChange, stage }) => {
  const candidates = Object.values(stage.nodes).filter((n) => matchesRef(n.kind, field.refKind));
  const current = stage.nodes[value as string];
  return (
    <div className="ref-input">
      <span className="ref-icon">{current ? <KindIcon kind={current.kind} size={16} /> : <Icon name="link" size={16} />}</span>
      <Select value={(value as string) || ''} options={[{ value: '', label: 'None' }, ...candidates.map((n) => ({ value: n.id, label: n.name, detail: n.kind }))]} onChange={onChange} />
    </div>
  );
});

registerFieldWidget('clip', ({ value, onChange, sheet }) => <ClipPicker sheet={sheet ?? ''} value={value as string} onChange={onChange} />);

/** A class this project uses (registered or the developer's own), optionally deriving from `refKind`. */
registerFieldWidget('classRef', ({ field, value, onChange }) => {
  const options = allKinds().filter((k) => !k.abstract && matchesRef(k.kind, field.refKind));
  const current = value && hasKind(value as string) ? (value as string) : '';
  return (
    <div className="ref-input">
      <span className="ref-icon">{current ? <KindIcon kind={current} size={16} /> : <Icon name="classMark" size={16} />}</span>
      <Select value={current} options={[{ value: '', label: 'None' }, ...options.map((k) => ({ value: k.kind, label: k.label, detail: k.extends ?? '' }))]} onChange={onChange} />
    </div>
  );
});

/** Sprite of a block for the editor (Ground draws in the map's style; show its fill tile). */
function BlockArt({ kind, size = 26 }: { kind: string; size?: number }) {
  let icon = 'tile_dirt';
  try {
    icon = getKind(kind).icon;
  } catch {
    return <Icon name="x" size={14} exact />;
  }
  return <Icon name={icon} size={size} art />;
}

/** A tilemap's blocks, as tiles: click one to paint it into this map. Cell characters stay hidden. */
registerFieldWidget('palette', ({ value, onChange, project, stage, nodeId, dispatch }) => {
  const map = (value ?? {}) as Palette;
  const node = nodeId ? stage.nodes[nodeId] : undefined;
  const used = node ? blocksUsed({ ...node, values: { ...node.values, palette: map } }) : Object.values(map).map((kind) => ({ kind, count: 0 }));
  const all = paintableBlocks(project);
  const unused = all.filter((b) => !Object.values(map).includes(b.kind));
  const free = [...BLOCK_CHARS].find((c) => !(c in map));
  const charOf = (kind: string) => Object.entries(map).find(([, k]) => k === kind)?.[0];
  const add = (kind: string) => {
    if (!kind || !free) return;
    if (!all.find((b) => b.kind === kind)?.registered) dispatch?.({ type: 'registerClass', kind });
    onChange({ ...map, [free]: kind });
  };
  const label = (kind: string) => {
    try {
      return getKind(kind).label;
    } catch {
      return kind;
    }
  };
  return (
    <div className="block-palette">
      <div className="block-tiles">
        {used.map(({ kind, count }) => (
          <button
            key={kind}
            className="block-tile"
            disabled={!nodeId}
            title={nodeId ? `Paint ${label(kind)} into this map · right-click for more` : label(kind)}
            onClick={() => nodeId && requestPaint(nodeId, kind)}
            onContextMenu={(e) => {
              const c = charOf(kind);
              openMenu(e, [
                { heading: label(kind) },
                ...(nodeId ? [{ label: 'Paint with it', icon: 'brush', onSelect: () => requestPaint(nodeId, kind) }] : []),
                { label: 'Open class', icon: 'classMark', onSelect: () => dispatch?.({ type: 'select', selection: { type: 'class', kind } }) },
                {
                  label: 'Swap for',
                  icon: 'loop',
                  hint: 'Every cell painted with it becomes the other block.',
                  submenu: all.filter((b) => b.kind !== kind && !Object.values(map).includes(b.kind)).map((b) => ({ label: b.label, kind: b.kind, onSelect: () => {
                    if (!b.registered) dispatch?.({ type: 'registerClass', kind: b.kind });
                    if (c) onChange({ ...map, [c]: b.kind });
                  } })),
                },
                'sep',
                {
                  label: 'Remove from this map',
                  icon: 'x',
                  danger: true,
                  disabled: count > 0 || used.length <= 1,
                  hint: count > 0 ? `Erase its ${count} cells first, or swap it for another block.` : used.length <= 1 ? 'A tilemap needs at least one block.' : undefined,
                  onSelect: () => {
                    if (!c) return;
                    const next = { ...map };
                    delete next[c];
                    onChange(next);
                  },
                },
              ]);
            }}
          >
            <BlockArt kind={kind} />
            <span className="block-tile-name">{label(kind)}</span>
            {nodeId && <small>{count}</small>}
          </button>
        ))}
      </div>
      <div className="block-palette-foot">
        {free && unused.length > 0 && (
          <Select value="" options={[{ value: '', label: '+ Add block…' }, ...unused.map((b) => ({ value: b.kind, label: b.label, detail: b.registered ? '' : 'from library' }))]} onChange={add} />
        )}
        {nodeId && (
          <button className="btn sm" onClick={() => requestPaint(nodeId)} title="Paint into this map (B)">
            <Icon name="brush" size={12} exact /> Paint
          </button>
        )}
      </div>
    </div>
  );
});

/** A tilemap's painted grid: its size only (paint it in the viewport). */
registerFieldWidget('tilegrid', ({ value, nodeId }) => {
  const rows = String(value ?? '').split('\n');
  const w = Math.max(0, ...rows.map((r) => r.length));
  const filled = rows.reduce((n, r) => n + [...r].filter((c) => c !== '.' && c !== ' ').length, 0);
  return (
    <span className="tilegrid-summary">
      {w} × {rows.filter((r) => r.length).length ? rows.length : 0} tiles · {filled} painted
      {nodeId && (
        <button className="mini-btn ghost" onClick={() => requestPaint(nodeId)} title="Paint into this map">
          <Icon name="brush" size={11} exact /> Paint
        </button>
      )}
    </span>
  );
});

/** A tilemap's one-off cells: each opens in the Inspector. */
registerFieldWidget('specialCells', ({ value, onChange, stage, nodeId, dispatch }) => {
  const cells = (value ?? {}) as SpecialCells;
  const node = nodeId ? stage.nodes[nodeId] : undefined;
  const entries = Object.entries(cells);
  if (entries.length === 0) return <span className="hint-note">None. Right-click a painted cell → Make this one special.</span>;
  return (
    <div className="special-cells">
      {entries.map(([key, vals]) => {
        const [x, y] = key.split(',').map(Number);
        const kind = node ? blockAt(node, x, y) : undefined;
        const n = Object.keys(vals).length;
        return (
          <div key={key} className="special-cell">
            <button className="special-cell-open" disabled={!nodeId} onClick={() => nodeId && dispatch?.({ type: 'select', selection: { type: 'cell', id: nodeId, x, y } })} title="Open this cell">
              {kind ? <BlockArt kind={kind} size={20} /> : <Icon name="x" size={12} exact />}
              <span>{kind ? getKind(kind).label : 'empty cell'}</span>
              <small>
                ({x}, {y}) · {n} {n === 1 ? 'change' : 'changes'}
              </small>
            </button>
            <button
              className="icon-btn sm"
              title="Make it ordinary again"
              onClick={() => {
                const next = { ...cells };
                delete next[key];
                onChange(next);
              }}
            >
              <Icon name="x" size={12} exact />
            </button>
          </div>
        );
      })}
    </div>
  );
});

export function FieldEditor(props: FieldWidgetProps) {
  const Widget = FIELD_WIDGETS.get(props.field.type);
  if (!Widget) return <span className="hint-note">No widget for {props.field.type}</span>;
  return <Widget {...props} />;
}
