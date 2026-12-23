// Contract widgets.
//
// Contract items are rendered as editable sentences: the item's template
// ("clamp {field} between {min} and {max}") is split into text and slots, and
// each slot is drawn by the widget registered for its SlotType. New slot
// types plug in with `registerSlotWidget`; new item types need no UI code.

import { useEffect, useState, type ComponentType } from 'react';
import { canonicalExpr } from '../model/script/expr';
import { GOAL_COMMON, PREDICATES, ruleList, SCENARIOS, unitFor, unknownIdentifiers, type ContractItem, type ItemDef, type ParamValue, type SlotDef, type SlotType, type Trigger } from '../model/contracts';
import type { Project } from '../model/types';
import { conditionNames, fieldOptions, fieldPaths, knownNames, readTargets, spawnTargets, touchTargets, type Issue } from '../model/validate';
import { eventCatalog, triggerNames, type EventInfo } from '../model/events';
import { allFields, kindChain } from '../model/kinds';
import { Toggle } from './fields';
import { Icon } from './icons';
import { Combobox, ExprInput, type ComboOption } from './Combobox';

export interface SlotContext {
  kind: string;
  project: Project;
  readOnly?: boolean;
}

export interface SlotWidgetProps {
  slot: SlotDef;
  value: ParamValue;
  onChange: (v: ParamValue) => void;
  ctx: SlotContext;
}

const SLOT_WIDGETS = new Map<SlotType, ComponentType<SlotWidgetProps>>();
export function registerSlotWidget(type: SlotType, widget: ComponentType<SlotWidgetProps>): void {
  SLOT_WIDGETS.set(type, widget);
}

// ── Primitive inline controls ────────────────────────────────────────────────


/** Inline type-or-pick token: a Combobox styled to sit inside a contract sentence. */
function TokenSelect({ value, options, onChange, placeholder, tone, freeText }: { value: string; options: ComboOption[]; onChange: (v: string) => void; placeholder?: string; tone?: string; freeText?: boolean }) {
  const known = options.some((o) => o.value === value);
  const all = known || !value ? options : [{ value, label: value, detail: 'unknown' }, ...options];
  return <Combobox variant="token" tone={tone} value={value} options={all} onChange={onChange} placeholder={placeholder} freeText={freeText} />;
}

function TokenInput({ value, onCommit, mono, invalid, placeholder, width }: { value: string; onCommit: (v: string) => void; mono?: boolean; invalid?: boolean; placeholder?: string; width?: number }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={`token token-input ${mono ? 'mono' : ''} ${invalid ? 'invalid' : ''}`}
      value={draft}
      placeholder={placeholder}
      size={Math.max(width ?? 3, draft.length || (placeholder?.length ?? 3))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function ChipList({ values, options, onChange, freeText, tone }: { values: string[]; options: ComboOption[]; onChange: (v: string[]) => void; freeText?: boolean; tone?: string }) {
  const remaining = options.filter((o) => !values.includes(o.value));
  return (
    <span className="chip-list">
      {values.map((v) => (
        <button key={v} className={`token chip ${tone ?? ''}`} title={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
          {v}
          <Icon name="x" size={8} />
        </button>
      ))}
      {(freeText || remaining.length > 0) && (
        <Combobox variant="token" tone="add" value="" options={remaining} clearOnCommit freeText={freeText} placeholder="+ add" onChange={(v) => v.trim() && !values.includes(v.trim()) && onChange([...values, v.trim()])} />
      )}
    </span>
  );
}

// ── Built-in slot widgets ────────────────────────────────────────────────────

registerSlotWidget('number', ({ slot, value, onChange }) => (
  <span className="token-num">
    <TokenInput value={String(value)} mono onCommit={(t) => !Number.isNaN(Number(t)) && t.trim() !== '' && onChange(Number(t))} />
    {slot.unit && <span className="token-unit">{unitFor(slot, value)}</span>}
  </span>
));

/** Completions for a condition on `kind`: its fields, then runtime names and functions. */
function exprNames(ctx: SlotContext): ComboOption[] {
  const seen = new Set<string>();
  const out: ComboOption[] = [];
  const add = (o: ComboOption) => !seen.has(o.value) && (seen.add(o.value), out.push(o));
  for (const f of fieldOptions(ctx.kind)) add({ value: f.value, label: f.value, detail: 'field' });
  for (const p of PREDICATES) add({ value: p.name, detail: p.description.replace(/^\w+\([^)]*\):\s*/, '') });
  for (const n of knownNames(ctx.kind, ctx.project)) add({ value: n, detail: 'name' });
  return out;
}

registerSlotWidget('expr', ({ slot, value, onChange, ctx }) => {
  const src = String(value ?? '');
  const bad = src && !/^-?\d+(\.\d+)?$/.test(src.trim()) ? unknownIdentifiers(src, knownNames(ctx.kind, ctx.project)) : [];
  return (
    <span className="expr-wrap">
      <ExprInput
        value={src}
        names={exprNames(ctx)}
        invalid={bad.length > 0 || !src.trim()}
        title={bad.length ? `Unknown: ${bad.join(', ')}` : 'Type a condition; suggestions appear as you type (Ctrl+Space for all)'}
        placeholder={slot.placeholder ?? 'condition'}
        onCommit={(v) => onChange(canonicalExpr(v) ?? v)}
      />
    </span>
  );
});

const fieldSlot = (writableOnly: boolean) =>
  function FieldSlot({ value, onChange, ctx }: SlotWidgetProps) {
    const opts = fieldOptions(ctx.kind).map((f) => ({ value: f.value, label: f.label, detail: writableOnly && f.reason ? f.reason : undefined, disabled: writableOnly && !f.writable }));
    return <TokenSelect value={String(value ?? '')} options={opts} onChange={onChange} placeholder="field" tone="field" />;
  };
registerSlotWidget('field', fieldSlot(false));
registerSlotWidget('writableField', fieldSlot(true));

registerSlotWidget('fieldList', ({ value, onChange, ctx }) => {
  const opts = fieldOptions(ctx.kind).map((f) => ({ value: f.value, label: f.label, detail: f.reason || undefined, disabled: !f.writable }));
  return <ChipList values={(value as string[]) ?? []} options={opts} onChange={onChange} tone="field" />;
});

const targetOpts = (ctx: SlotContext) => readTargets(ctx.kind, ctx.project).map((t) => ({ value: t, label: t }));
registerSlotWidget('targetList', ({ value, onChange, ctx }) => <ChipList values={(value as string[]) ?? []} options={targetOpts(ctx)} onChange={onChange} tone="target" />);
registerSlotWidget('target', ({ value, onChange, ctx }) => <TokenSelect value={String(value ?? '')} options={targetOpts(ctx)} onChange={onChange} tone="target" placeholder="target" />);

/**
 * Events grouped by where they come from, nearest first: the class's own
 * (and inherited) events, other classes', combat, then keyboard and mouse
 * input folded away, so the list starts short. Typing searches all of them.
 */
const eventOpts = (project: Project, kind: string): ComboOption[] => {
  const chain = new Set(kindChain(kind).map((d) => d.kind));
  const data = (e: EventInfo) => (e.data.length ? e.data.map((d) => d.key).join(', ') : '');
  const senders = (name: string) =>
    Object.entries(project.behaviors).flatMap(([k, list]) => list.filter((b) => ruleList(b, 'emits').includes(name)).map((b) => `${k}.${b.name}`));
  const mine: ComboOption[] = [];
  const others: ComboOption[] = [];
  const keyboard: ComboOption[] = [];
  const mouse: ComboOption[] = [];
  const emitted: ComboOption[] = [];
  for (const e of eventCatalog(project)) {
    if ((e.source === 'declared' || e.source === 'combat') && e.owner && chain.has(e.owner)) mine.push({ value: e.name, group: `${kind} events`, detail: [e.draft ? 'draft' : '', e.owner !== kind ? `from ${e.owner}` : '', data(e)].filter(Boolean).join(' · ') });
    else if (e.source === 'declared' || e.source === 'combat') others.push({ value: e.name, group: 'Other classes', detail: [e.draft ? 'draft' : '', e.owner, data(e)].filter(Boolean).join(' · '), fold: true });
    else if (e.source === 'input') keyboard.push({ value: e.name, group: 'Keyboard', detail: e.name.split('.').pop(), fold: true });
    else if (e.source === 'mouse') mouse.push({ value: e.name, group: 'Mouse', detail: e.description.replace(/\.$/, ''), fold: true });
    else emitted.push({ value: e.name, group: 'Sent by behaviors', detail: senders(e.name).join(', ') || 'no data' });
  }
  return [...mine, ...emitted, ...others, ...keyboard, ...mouse];
};
registerSlotWidget('event', ({ value, onChange, ctx }) => <TokenSelect value={String(value ?? '')} options={eventOpts(ctx.project, ctx.kind)} onChange={onChange} tone="event" placeholder="event" freeText />);
registerSlotWidget('classList', ({ value, onChange }) => (
  <ChipList values={(value as string[]) ?? []} options={spawnTargets().map((c) => ({ value: c, label: c }))} onChange={onChange} tone="target" />
));
/**
 * Who an event goes to: itself, what it touched, the sender, the node one of its
 * reference fields points at (each instance picks its own in the Inspector), or
 * every node of a class.
 */
registerSlotWidget('recipient', ({ value, onChange, ctx }) => {
  const refs = allFields(ctx.kind).filter((f) => f.type === 'nodeRef');
  const opts: ComboOption[] = [
    { value: 'touched', label: 'the touched node', group: 'Who', detail: 'touch triggers' },
    { value: 'sender', label: 'the sender', group: 'Who', detail: 'whoever sent the event it reacts to' },
    { value: 'self', label: 'itself', group: 'Who' },
    ...refs.map((f) => ({ value: `field:${f.key}`, label: `its ${f.key}`, group: 'A node it points at', detail: `${f.label}: each instance picks one` })),
    ...spawnTargets().map((c) => ({ value: `class:${c}`, label: `any ${c}`, group: 'Every node of a class', fold: true })),
  ];
  return <TokenSelect value={String(value ?? 'touched')} options={opts} onChange={onChange} tone="target" placeholder="whom" />;
});
registerSlotWidget('eventList', ({ value, onChange, ctx }) => <ChipList values={(value as string[]) ?? []} options={eventOpts(ctx.project, ctx.kind)} onChange={onChange} freeText tone="event" />);

registerSlotWidget('scenario', ({ value, onChange }) => (
  <TokenSelect value={String(value ?? '')} options={SCENARIOS.map((s) => ({ value: s.id, label: s.label, detail: s.description }))} onChange={onChange} tone="scenario" />
));
registerSlotWidget('text', ({ slot, value, onChange }) => <TokenInput value={String(value ?? '')} onCommit={onChange} placeholder={slot.placeholder} />);
registerSlotWidget('name', ({ slot, value, onChange }) => <TokenInput value={String(value ?? '')} onCommit={(v) => onChange(String(v).trim())} placeholder={slot.placeholder} />);
registerSlotWidget('bool', ({ value, onChange }) => <Toggle value={!!value} onChange={onChange} />);

// ── Item editor ──────────────────────────────────────────────────────────────

function Slot({ slot, item, ctx, onChange }: { slot: SlotDef; item: ContractItem; ctx: SlotContext; onChange: (key: string, v: ParamValue) => void }) {
  const value = item.params[slot.key] ?? slot.default;
  if (ctx.readOnly) {
    const shown = Array.isArray(value) ? value.join(', ') || '—' : String(value);
    return <span className={`token static slot-${slot.type}`}>{shown}{slot.unit ? ` ${unitFor(slot, value)}` : ''}</span>;
  }
  const Widget = SLOT_WIDGETS.get(slot.type);
  if (!Widget) return <span className="token invalid">{slot.type}?</span>;
  return <Widget slot={slot} value={value} ctx={ctx} onChange={(v) => onChange(slot.key, v)} />;
}

export function ItemEditor({
  item,
  def,
  ctx,
  issues,
  onChange,
  onRemove,
}: {
  item: ContractItem;
  def: ItemDef;
  ctx: SlotContext;
  issues: Issue[];
  onChange: (params: Record<string, ParamValue>) => void;
  onRemove: () => void;
}) {
  const set = (key: string, v: ParamValue) => onChange({ ...item.params, [key]: v });
  const parts = def.template.split(/\{(\w+)\}/);
  const level = issues.some((i) => i.level === 'error') ? 'error' : issues.length ? 'warn' : '';
  const common = (key: string) => GOAL_COMMON.find((s) => s.key === key)!;

  return (
    <div className={`item-row ${level}`} title={def.description}>
      <div className="item-main">
      <div className="item-sentence">
        {parts.map((p, i) => {
          if (i % 2 === 0) return p ? <span key={i} className="item-text">{p}</span> : null;
          const slot = def.slots.find((s) => s.key === p);
          return slot ? <Slot key={i} slot={slot} item={item} ctx={ctx} onChange={set} /> : null;
        })}
        {def.section === 'goal' && (
          <span className="goal-tail">
            <span className="item-text">in</span>
            <Slot slot={common('scenario')} item={item} ctx={ctx} onChange={set} />
            <span className="item-text">· weight</span>
            <Slot slot={common('weight')} item={item} ctx={ctx} onChange={set} />
            {ctx.readOnly ? (
              item.params.required ? <span className="token static req">required</span> : null
            ) : (
              <button className={`token req-toggle ${item.params.required ? 'on' : ''}`} onClick={() => set('required', !item.params.required)} title="Required goals must score 1">
                required
              </button>
            )}
          </span>
        )}
      </div>
      {issues.map((i, n) => (
        <div key={n} className={`item-issue ${i.level}`}>
          {i.message}
        </div>
      ))}
      </div>
      {!ctx.readOnly && (
        <button className="item-remove" title="Remove" onClick={onRemove}>
          <Icon name="x" size={12} />
        </button>
      )}
    </div>
  );
}

// ── Trigger editor ───────────────────────────────────────────────────────────

const TRIGGER_KINDS: ComboOption[] = [
  { value: 'tick', label: 'every tick' },
  { value: 'event', label: 'on event' },
  { value: 'touch', label: 'on touch' },
  { value: 'every', label: 'on a timer' },
  { value: 'enter', label: 'on enter stage' },
];

export function TriggerEditor({ trigger, ctx, onChange }: { trigger: Trigger; ctx: SlotContext; onChange: (t: Trigger) => void }) {
  // Keep the condition when the trigger itself changes; validation flags names that stop making sense.
  const set = (t: Trigger) => onChange(trigger.where ? { ...t, where: trigger.where } : t);
  const setKind = (k: string) => {
    if (k === 'tick') set({ kind: 'tick' });
    if (k === 'event') set({ kind: 'event', event: '' });
    if (k === 'touch') set({ kind: 'touch', target: 'Player' });
    if (k === 'every') set({ kind: 'every', seconds: 1 });
    if (k === 'enter') set({ kind: 'enter' });
  };
  const [adding, setAdding] = useState(false);
  const where = trigger.where ?? '';
  const names = [...triggerNames(ctx.project, trigger as { kind: string; event?: string; target?: string }, fieldPaths).map((n) => ({ ...n, label: n.value })), ...exprNames(ctx)];
  const known = conditionNames(ctx.kind, { trigger }, ctx.project);
  const bad = where.trim() ? unknownIdentifiers(where, known) : [];
  const setWhere = (v: string) => {
    const text = v.trim() ? (canonicalExpr(v) ?? v) : '';
    const { where: _old, ...rest } = trigger;
    onChange(text ? { ...rest, where: text } : (rest as Trigger));
    setAdding(false);
  };
  return (
    <div className="item-sentence trigger-sentence">
      <span className="item-text">runs</span>
      <TokenSelect value={trigger.kind} options={TRIGGER_KINDS} onChange={setKind} tone="trigger" />
      {trigger.kind === 'event' && (
        <TokenSelect value={trigger.event} options={eventOpts(ctx.project, ctx.kind)} onChange={(event) => set({ kind: 'event', event })} tone="event" placeholder="event" freeText />
      )}
      {trigger.kind === 'touch' && (
        <TokenSelect value={trigger.target} options={touchTargets().map((t) => ({ value: t, label: t }))} onChange={(target) => set({ kind: 'touch', target })} tone="target" />
      )}
      {trigger.kind === 'every' && (
        <>
          <span className="item-text">every</span>
          <span className="token-num">
            <TokenInput value={String(trigger.seconds)} mono onCommit={(t) => Number(t) > 0 && set({ kind: 'every', seconds: Number(t) })} />
            <span className="token-unit">s</span>
          </span>
        </>
      )}
      {where || adding ? (
        <>
          <span className="item-text">, only if</span>
          <span className="expr-wrap">
            <ExprInput
              value={where}
              names={names}
              invalid={bad.length > 0}
              title={bad.length ? `Unknown: ${bad.join(', ')}` : trigger.kind === 'event' ? 'The engine runs this only when the condition holds. `event.` reads the event’s data.' : trigger.kind === 'touch' ? 'The engine runs this only when the condition holds. `other.` reads the touched node.' : 'The engine runs this only when the condition holds.'}
              placeholder={trigger.kind === 'event' ? 'event.height is at least 0.7' : 'condition'}
              onCommit={setWhere}
            />
          </span>
        </>
      ) : (
        !ctx.readOnly && (
          <button className="add-condition" title="Only run when a condition holds (checked by the engine)" onClick={() => setAdding(true)}>
            + only if…
          </button>
        )
      )}
    </div>
  );
}
