// Extending a class from the Inspector: declare fields, declare events and the
// data they carry, and watch live values while the game runs.

import { EventCard, HoverCard } from './HoverCard';
import { DATA_TYPE_NAME, typeName } from '../model/typeNames';
import { useEffect, useRef, useState, type Dispatch } from 'react';
import { ADDED_GROUP, allKinds, baseEvent, kindChain, scopeOf } from '../model/kinds';
import { declared, eventNameProblem, FIELD_TYPES, fieldNameProblem, newField } from '../model/extend';
import { ruleList } from '../model/contracts';
import { KERNEL_EVENTS, undeclaredEmits } from '../model/events';
import type { EditorAction } from '../model/store';
import type { DataType, EventDataDef, EventDef, FieldDef, Project } from '../model/types';
import { formatLive, useLiveValue } from '../engine/live';
import { Select } from './fields';
import { Combobox } from './Combobox';
import { Icon } from './icons';

/** A text input that commits on Enter or blur and reverts on Escape. */
function CommitInput({ value, onCommit, placeholder, mono, className }: { value: string; onCommit: (v: string) => void; placeholder?: string; mono?: boolean; className?: string }) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  // Escape blurs synchronously, before `text` re-renders: this tells onBlur not to commit.
  const cancelled = useRef(false);
  const shown = focused ? text : value;
  return (
    <input
      className={`decl-input ${mono ? 'mono' : ''} ${className ?? ''}`}
      value={shown}
      placeholder={placeholder}
      spellCheck={false}
      onFocus={() => {
        setText(value);
        setFocused(true);
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        setFocused(false);
        if (cancelled.current) cancelled.current = false;
        else if (text !== value) onCommit(text.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          setText(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

const TYPE_OPTIONS = FIELD_TYPES.map((t) => ({ value: t.type, label: t.label }));

// ── Fields ───────────────────────────────────────────────────────────────────

/** Declare a new field, or change one this class declares. */
/** Group names a field of this class can go under: its own groups first, then the ones it inherits. */
export function fieldGroups(kind: string): string[] {
  const out: string[] = [];
  for (const d of kindChain(kind)) for (const f of d.fields) if (f.group && f.group !== ADDED_GROUP && !out.includes(f.group)) out.push(f.group);
  return out;
}

export function FieldDeclForm({ project, kind, field, group: startGroup, dispatch, onDone }: { project: Project; kind: string; field?: FieldDef; group?: string; dispatch: Dispatch<EditorAction>; onDone: () => void }) {
  const [key, setKey] = useState(field?.key ?? '');
  // The field as declared: on a built-in class an ungrouped one is only shown under ADDED_GROUP.
  const raw = field && declared(project, kind).fields.find((x) => x.key === field.key);
  const [group, setGroup] = useState(field ? (raw?.group ?? '') : startGroup && startGroup !== ADDED_GROUP ? startGroup : '');
  const groups = fieldGroups(kind);
  // A group typed in another case joins the existing one ("transform" → Transform).
  const groupName = ((g: string) => groups.find((x) => x.toLowerCase() === g.toLowerCase()) ?? g)(group.trim().replace(/\s+/g, ' '));
  const [type, setType] = useState<FieldDef['type']>(field?.type ?? 'float');
  const [unit, setUnit] = useState(field?.unit ?? '');
  const [hint, setHint] = useState(field?.hint ?? '');
  const [options, setOptions] = useState((field?.options ?? []).join(', '));
  const [refKind, setRefKind] = useState(field?.refKind ?? 'Node2D');
  const problem = key ? fieldNameProblem(project, kind, key, field?.key) : null;
  const opts = options
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const extra: Partial<FieldDef> = {
    unit: unit.trim() || undefined,
    hint: hint.trim() || undefined,
    options: type === 'enum' ? opts : undefined,
    refKind: type === 'nodeRef' ? refKind : undefined,
    group: groupName || undefined,
  };
  const save = () => {
    if (!key || problem) return;
    if (field) {
      const patch: Partial<FieldDef> = { ...extra, key, type, label: key === field.key ? field.label : newField(key, type).label };
      if (type === 'enum' && opts.length && !opts.includes(String(field.default))) patch.default = opts[0];
      dispatch({ type: 'updateField', kind, key: field.key, patch });
    } else {
      const f = newField(key, type, extra);
      dispatch({ type: 'addField', kind, field: type === 'enum' && opts.length ? { ...f, default: opts[0] } : f });
    }
    onDone();
  };
  return (
    <div className="decl-form" onKeyDown={(e) => e.key === 'Escape' && onDone()}>
      <div className="decl-row">
        <input className="decl-input mono" autoFocus placeholder="field_name" value={key} spellCheck={false} onChange={(e) => setKey(e.target.value.replace(/\s+/g, '_'))} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <Select value={type} options={TYPE_OPTIONS} onChange={(v) => setType(v as FieldDef['type'])} />
        {(type === 'float' || type === 'int' || type === 'uint' || type === 'vec2') && <input className="decl-input unit" placeholder="unit" value={unit} onChange={(e) => setUnit(e.target.value)} />}
      </div>
      {type === 'enum' && <input className="decl-input" placeholder="choices, comma separated (Low, High)" value={options} onChange={(e) => setOptions(e.target.value)} />}
      {type === 'nodeRef' && (
        <div className="decl-row">
          <span className="decl-label">points at a</span>
          <Select value={refKind} options={allKinds().map((k) => ({ value: k.kind }))} onChange={setRefKind} />
        </div>
      )}
      <div className="decl-row">
        <span className="decl-label">under</span>
        <Combobox value={group} options={[...(group ? [{ value: '', label: 'No group' }] : []), ...groups.map((g) => ({ value: g }))]} onChange={setGroup} freeText placeholder="a group, like Combat (optional)" title="Fields in the same group are listed together under its heading" />
      </div>
      <input className="decl-input" placeholder="What it means (shown to agents and in hovers)" value={hint} onChange={(e) => setHint(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
      {problem && <div className="decl-error">{problem}</div>}
      {field && field.key !== key && !problem && key && <div className="decl-note">Renaming updates every contract, default and instance value that uses `{field.key}`.</div>}
      <div className="decl-actions">
        {field && (
          <button className="mini-btn ghost danger" onClick={() => (dispatch({ type: 'removeField', kind, key: field.key }), onDone())} title="Remove the field. Contracts that still use it will show an error.">
            <Icon name="x" size={12} /> Remove
          </button>
        )}
        <span className="tree-spacer" />
        <button className="mini-btn ghost" onClick={onDone}>
          Cancel
        </button>
        <button className="mini-btn" disabled={!key || !!problem} onClick={save}>
          {field ? 'Save' : 'Add field'}
        </button>
      </div>
    </div>
  );
}

/** The engine's value of a field right now (during Play). */
export function LiveValue({ nodeId, fieldKey }: { nodeId?: string; fieldKey: string }) {
  const v = useLiveValue(nodeId, fieldKey);
  if (v === undefined) return null;
  return (
    <span className="live-value" title="The running game's value right now">
      now {formatLive(v)}
    </span>
  );
}

// ── Events ───────────────────────────────────────────────────────────────────

const DATA_TYPES: { value: DataType; label: string }[] = [
  { value: 'number', label: DATA_TYPE_NAME.number },
  { value: 'bool', label: DATA_TYPE_NAME.bool },
  { value: 'text', label: DATA_TYPE_NAME.text },
  { value: 'vec2', label: DATA_TYPE_NAME.vec2 },
];

function DataChips({ data }: { data: EventDataDef[] }) {
  if (!data.length) return <span className="ship-muted">no data</span>;
  return (
    <span className="data-chips">
      {data.map((d) => (
        <span key={d.key} className="data-chip" title={d.description ?? ''}>
          <span className="mono"><span className="syn-kw">event</span><span className="syn-punct">.</span><span className="syn-field">{d.key}</span></span> <em className="syn-type">{typeName(d.type)}</em>
        </span>
      ))}
    </span>
  );
}

function usage(project: Project, name: string): { senders: string[]; listeners: string[] } {
  const senders: string[] = [];
  const listeners: string[] = [];
  for (const [kind, list] of Object.entries(project.behaviors)) {
    for (const b of list) {
      if (ruleList(b, 'emits').includes(name)) senders.push(`${kind}.${b.name}`);
      if (b.trigger.kind === 'event' && b.trigger.event === name) listeners.push(`${kind}.${b.name}`);
    }
  }
  return { senders, listeners };
}

function OwnEvent({ kind, ev, project, dispatch }: { kind: string; ev: EventDef; project: Project; dispatch: Dispatch<EditorAction> }) {
  const [error, setError] = useState<string | null>(null);
  // Rows are keyed by position, so a row can come to show another event (after a removal).
  useEffect(() => setError(null), [ev.name]);
  const update = (patch: Partial<EventDef>) => {
    if (patch.name !== undefined && patch.name !== ev.name) {
      const why = eventNameProblem(project, patch.name, ev.name);
      if (why) return setError(why);
    }
    const data = patch.data ?? ev.data ?? [];
    if (new Set(data.map((d) => d.key)).size !== data.length) return setError('Two pieces of data have the same name.');
    if (data.some((d) => !/^[a-z_][a-z0-9_]*$/.test(d.key))) return setError('Data names: lowercase letters, digits and _.');
    setError(null);
    dispatch({ type: 'updateEvent', kind, name: ev.name, patch });
  };
  const data = ev.data ?? [];
  const setData = (i: number, patch: Partial<EventDataDef>) => update({ data: data.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  const { senders, listeners } = usage(project, ev.name);
  const freeKey = () => {
    let i = data.length + 1;
    while (data.some((d) => d.key === `value${i}`)) i++;
    return `value${i}`;
  };
  return (
    <div className={`event-decl ${ev.draft ? 'draft' : ''}`}>
      <div className="decl-row">
        <CommitInput className="event-name" mono value={ev.name} onCommit={(name) => update({ name })} />
        {ev.draft ? (
          <>
            <span className="status-pill draft" title="Not real yet: the engine and agents don't see it, and published behaviors can't use it, until you publish it.">
              <span className="status-dot" />
              Draft
            </span>
            <button className="mini-btn primary" title="Make it real: sent to the engine and agents, usable by published behaviors" onClick={() => update({ draft: false })}>
              <Icon name="check" size={12} /> Publish
            </button>
          </>
        ) : (
          listeners.length + senders.length === 0 && (
            <button className="mini-btn ghost" title="Unpublish it while you keep working on it" onClick={() => update({ draft: true })}>
              Back to draft
            </button>
          )
        )}
        <button className="icon-btn sm" title="Remove this event. Behaviors that use it will show an error." onClick={() => dispatch({ type: 'removeEvent', kind, name: ev.name })}>
          <Icon name="x" size={12} />
        </button>
      </div>
      <CommitInput value={ev.description} placeholder="When is it sent? (shown to agents)" onCommit={(description) => update({ description })} />
      <div className="data-decls">
        {data.map((d, i) => (
          <div key={i} className="decl-row data-decl">
            <span className="decl-label mono">event.</span>
            <CommitInput mono value={d.key} onCommit={(key) => setData(i, { key })} />
            <Select value={d.type} options={DATA_TYPES} onChange={(type) => setData(i, { type: type as DataType })} />
            <CommitInput value={d.description ?? ''} placeholder="meaning" onCommit={(description) => setData(i, { description: description || undefined })} />
            <button className="icon-btn sm" title="Remove this data" onClick={() => update({ data: data.filter((_, j) => j !== i) })}>
              <Icon name="x" size={10} />
            </button>
          </div>
        ))}
        <button className="add-condition" onClick={() => update({ data: [...data, { key: freeKey(), type: 'number' }] })}>
          + data
        </button>
      </div>
      {error && <div className="decl-error">{error}</div>}
      <div className="event-usage">
        {senders.length ? (
          <span>sent by {senders.join(', ')}</span>
        ) : (
          <span className="ship-muted">
            Nothing sends it yet: add <b>emits {ev.name}</b> to a behavior’s rules.
          </span>
        )}
        {listeners.length > 0 && <span> · triggers {listeners.join(', ')}</span>}
      </div>
    </div>
  );
}

/**
 * An event a library class declares, as this project has it. Its description can be
 * rewritten and data added; the declared data is locked (the engine or the library's own
 * behaviors send it), and events whose data the engine fixes take a description only.
 */
function LibraryEvent({ kind, ev, project, dispatch }: { kind: string; ev: EventDef & { owner: string }; project: Project; dispatch: Dispatch<EditorAction> }) {
  const [error, setError] = useState<string | null>(null);
  const base = baseEvent(ev.name) ?? ev;
  const edit = project.eventEdits?.[ev.name];
  const extra = edit?.data ?? [];
  const locked = base.data ?? [];
  const fixed = KERNEL_EVENTS.has(ev.name);
  const save = (next: { description?: string; data?: EventDataDef[] }) => {
    const data = next.data ?? extra;
    const keys = [...locked, ...data].map((d) => d.key);
    if (new Set(keys).size !== keys.length) return setError('Two pieces of data have the same name.');
    if (data.some((d) => !/^[a-z_][a-z0-9_]*$/.test(d.key))) return setError('Data names: lowercase letters, digits and _.');
    setError(null);
    dispatch({ type: 'editEvent', name: ev.name, edit: { description: next.description ?? edit?.description, data } });
  };
  const setData = (i: number, patch: Partial<EventDataDef>) => save({ data: extra.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  const freeKey = () => {
    let i = 1;
    while ([...locked, ...extra].some((d) => d.key === `value${i}`)) i++;
    return `value${i}`;
  };
  const { senders, listeners } = usage(project, ev.name);
  return (
    <div className={`event-row ${edit ? 'edited' : ''}`}>
      <div className="decl-row">
        <HoverCard as="span" className="event-chip" card={() => <EventCard owner={ev.owner} ev={ev} project={project} />}>
          {ev.name}
        </HoverCard>
        <em className="from-tag">{ev.owner === 'Body' ? 'built-in combat' : ev.owner === kind ? 'built in' : `from ${ev.owner}`}</em>
        {edit && (
          <>
            <span className="edited-tag" title="This project changed the event: every class that has it sees the change">edited</span>
            <button className="mini-btn ghost" title="Go back to the library's description and data" onClick={() => dispatch({ type: 'editEvent', name: ev.name, edit: null })}>
              Reset
            </button>
          </>
        )}
      </div>
      {/* The description as the project has it; typing the library's text back undoes the edit. */}
      <CommitInput className="event-desc-input" value={edit?.description || base.description} placeholder="When is it sent? (shown to agents)" onCommit={(description) => save({ description: description.trim() === base.description.trim() ? '' : description })} />
      <div className="data-decls">
        {(locked.length > 0 || fixed) && (
          <div className="decl-row" title={fixed ? 'The engine defines this event’s data. To carry more, declare your own event and send it from a behavior.' : 'Declared by the library (its senders fill it); it can’t change, but you can add more'}>
            <Icon name="lock" size={11} /> <DataChips data={locked} />
            {fixed && <span className="ship-muted">fixed by the engine</span>}
          </div>
        )}
        {extra.map((d, i) => (
          <div key={i} className="decl-row data-decl">
            <span className="decl-label mono">event.</span>
            <CommitInput mono value={d.key} onCommit={(key) => setData(i, { key })} />
            <Select value={d.type} options={DATA_TYPES} onChange={(type) => setData(i, { type: type as DataType })} />
            <CommitInput value={d.description ?? ''} placeholder="meaning" onCommit={(description) => setData(i, { description: description || undefined })} />
            <button className="icon-btn sm" title="Remove this data" onClick={() => save({ data: extra.filter((_, j) => j !== i) })}>
              <Icon name="x" size={10} />
            </button>
          </div>
        ))}
        {!fixed && (
          <button className="add-condition" title="Data your own senders can fill; where the engine or a library behavior sends it, it reads as zero" onClick={() => save({ data: [...extra, { key: freeKey(), type: 'number' }] })}>
            + data
          </button>
        )}
      </div>
      {extra.length > 0 && <div className="ship-muted">Added data reads as zero (or empty) when the sender leaves it out; your behaviors that send {ev.name} can fill it.</div>}
      {error && <div className="decl-error">{error}</div>}
      {(senders.length > 0 || listeners.length > 0) && (
        <div className="event-usage">
          {senders.length > 0 && <span>sent by {senders.join(', ')}</span>}
          {listeners.length > 0 && <span>{senders.length ? ' · ' : ''}triggers {listeners.join(', ')}</span>}
        </div>
      )}
    </div>
  );
}

/** A class's events: the ones the developer added (editable) and the rest (built in or inherited). */
export function ClassEventsTab({ kind, project, dispatch }: { kind: string; project: Project; dispatch: Dispatch<EditorAction> }) {
  const mine = declared(project, kind).events;
  const own = { events: mine };
  const mineNames = new Set(mine.map((e) => e.name));
  const inherited = kindChain(kind).flatMap((d) => (d.events ?? []).filter((e) => !(d.kind === kind && mineNames.has(e.name))).map((e) => ({ ...e, owner: d.kind })));
  const loose = undeclaredEmits(project, kind);
  const add = () => {
    let i = 1;
    let name = `${kind}Event`;
    while (eventNameProblem(project, name)) name = `${kind}Event${++i}`;
    // New events start as drafts: the engine and agents don't see them until published.
    dispatch({ type: 'addEvent', kind, event: { name, description: '', data: [], draft: true } });
  };
  return (
    <div className="event-list">
      {scopeOf(kind) !== 'global' && (
        <>
          {/* Keyed by position, not name: a rename must not remount the row, or focus
              drops to the page and the next keys typed fire editor hotkeys. */}
          {(own.events ?? []).map((ev, i) => (
            <OwnEvent key={`own:${i}`} kind={kind} ev={ev} project={project} dispatch={dispatch} />
          ))}
          <button className="mini-btn add-decl" onClick={add}>
            <Icon name="plus" size={12} /> Add event
          </button>
        </>
      )}
      {loose.map((ev) => (
        <div key={`emitted:${ev.name}`} className="event-row">
          <div className="decl-row">
            <span className="event-chip">{ev.name}</span>
            <em className="from-tag">sent by {ev.by.join(', ')}</em>
            {scopeOf(kind) !== 'global' && (
              <button className="mini-btn ghost" onClick={() => dispatch({ type: 'addEvent', kind, event: { name: ev.name, description: '', data: [] } })} title={`Declare ${ev.name} on ${kind}, so you can describe it and give it data`}>
                <Icon name="plus" size={12} /> Declare here
              </button>
            )}
          </div>
          <div className="event-desc">Not declared on any class yet, so it carries no data. Behaviors can still trigger on it.</div>
        </div>
      ))}
      {inherited.map((ev) => (
        <LibraryEvent key={`${ev.owner}.${ev.name}`} kind={kind} ev={ev} project={project} dispatch={dispatch} />
      ))}
      <p className="hint-note">
        Behaviors trigger on events (<b>runs when Hit</b>), can narrow them with a condition on their data (<b>, only if event.height is at least 0.7</b>), and send them with <b>emits</b>. The engine checks that data matches what’s declared here.

      </p>
    </div>
  );
}
