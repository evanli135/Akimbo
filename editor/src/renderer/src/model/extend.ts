// Extending classes: fields and events a developer declares on their own
// classes. Pure functions on the project; the store wraps them as actions.
//
// Renames carry through everywhere the name is used, so a rename never leaves
// a contract pointing at something that no longer exists:
//   field  class defaults, instance values, and the contracts of the class and
//          its subclasses (writes/clamps/fields, conditions, trigger conditions)
//   event  every trigger, emits rule and `when … fires` checkpoint in the project
// Removing one doesn't touch contracts: validation flags what still uses it.

import { TYPE_NAME } from './typeNames';
import { itemDef, type Behavior, type ContractItem, type ParamValue } from './contracts';
import { allFields, allKinds, baseEvent, hasKind, isKindOf, scopeOf } from './kinds';
import { KERNEL_EVENTS, eventCatalog } from './events';
import type { EventDef, EventEdit, FieldDef, FieldValue, Project, UserClass } from './types';

const IDENT = /^[a-z_][a-z0-9_]*$/;
const EVENT = /^[A-Z][A-Za-z0-9_]*$/;

/** The class and every class that extends it (built-in or the project's own). */
export function family(project: Project, kind: string): Set<string> {
  const out = new Set([kind]);
  for (const k of allKinds()) if (hasKind(kind) && isKindOf(k.kind, kind)) out.add(k.kind);
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of project.classes) if (out.has(c.extends) && !out.has(c.kind)) out.add(c.kind), (grew = true);
  }
  return out;
}

type Decl = { fields?: FieldDef[]; events?: EventDef[] };

/** What the developer declared on a class: its own class, or an extension of a built-in. */
export function declared(project: Project, kind: string): { fields: FieldDef[]; events: EventDef[] } {
  const c: Decl | undefined = project.classes.find((x) => x.kind === kind) ?? project.extensions?.[kind];
  return { fields: c?.fields ?? [], events: c?.events ?? [] };
}

function userClass(project: Project, kind: string): Decl {
  const c = project.classes.find((x) => x.kind === kind);
  if (c) return c;
  if (!hasKind(kind)) throw new Error(`Unknown class ${kind}.`);
  return project.extensions?.[kind] ?? {};
}

function withClass(project: Project, kind: string, fn: (c: Decl) => Decl): Project {
  if (project.classes.some((c) => c.kind === kind)) return { ...project, classes: project.classes.map((c) => (c.kind === kind ? ({ ...c, ...fn(c) } as UserClass) : c)) };
  if (!hasKind(kind)) throw new Error(`Unknown class ${kind}.`);
  return { ...project, extensions: { ...(project.extensions ?? {}), [kind]: fn(project.extensions?.[kind] ?? {}) } };
}

// ── Fields ───────────────────────────────────────────────────────────────────

/** Why `key` can't be a new field on `kind` (null = fine). */
export function fieldNameProblem(project: Project, kind: string, key: string, except?: string): string | null {
  if (!IDENT.test(key)) return 'Use lowercase letters, digits and _ (like `crit_bonus`).';
  if (['event', 'other', 'spawn', 'time', 'grounded', 'air_time', 'alive', 'stuck', 'invincible', 'clips', 'anim_time', 'classes'].includes(key)) return `\`${key}\` is a built-in name in conditions.`;
  for (const k of family(project, kind)) {
    if (!hasKind(k)) continue;
    if (allFields(k).some((f) => f.key === key && f.key !== except)) return k === kind ? `${kind} already has \`${key}\`.` : `Subclass ${k} already has \`${key}\`.`;
  }
  return null;
}

export const FIELD_TYPES: { type: FieldDef['type']; label: string; default: FieldValue }[] = [
  { type: 'float', label: TYPE_NAME.float, default: 0 },
  { type: 'int', label: TYPE_NAME.int, default: 0 },
  { type: 'uint', label: TYPE_NAME.uint, default: 0 },
  { type: 'bool', label: TYPE_NAME.bool, default: false },
  { type: 'text', label: TYPE_NAME.text, default: '' },
  { type: 'vec2', label: TYPE_NAME.vec2, default: { x: 0, y: 0 } },
  { type: 'enum', label: TYPE_NAME.enum, default: '' },
  { type: 'nodeRef', label: TYPE_NAME.nodeRef, default: '' },
  { type: 'textList', label: TYPE_NAME.textList, default: [] },
  { type: 'numberList', label: TYPE_NAME.numberList, default: [] },
];

export function newField(key: string, type: FieldDef['type'], extra: Partial<FieldDef> = {}): FieldDef {
  const t = FIELD_TYPES.find((x) => x.type === type) ?? FIELD_TYPES[0];
  const label = key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  return { key, label, type, default: t.default, ...extra };
}

export function addField(project: Project, kind: string, field: FieldDef): Project {
  const why = fieldNameProblem(project, kind, field.key);
  if (why) throw new Error(why);
  return withClass(project, kind, (c) => ({ ...c, fields: [...(c.fields ?? []), field] }));
}

export function updateField(project: Project, kind: string, key: string, patch: Partial<FieldDef>): Project {
  const c = userClass(project, kind);
  const f = (c.fields ?? []).find((x) => x.key === key);
  if (!f) throw new Error(`${kind} declares no field \`${key}\`.`);
  const next = { ...f, ...patch };
  if (patch.type && patch.type !== f.type) next.default = patch.default ?? (FIELD_TYPES.find((t) => t.type === patch.type)?.default ?? 0);
  let p = withClass(project, kind, (cl) => ({ ...cl, fields: (cl.fields ?? []).map((x) => (x.key === key ? next : x)) }));
  if (next.key !== key) {
    const why = fieldNameProblem(project, kind, next.key, key);
    if (why) throw new Error(why);
    p = renameFieldRefs(p, kind, key, next.key);
  }
  if (patch.type && patch.type !== f.type) p = dropFieldValues(p, kind, next.key); // old values don't fit the new type
  return p;
}

export function removeField(project: Project, kind: string, key: string): Project {
  return dropFieldValues(
    withClass(project, kind, (c) => ({ ...c, fields: (c.fields ?? []).filter((x) => x.key !== key) })),
    kind,
    key,
  );
}

function dropFieldValues(project: Project, kind: string, key: string): Project {
  const fam = family(project, kind);
  const omit = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
  return {
    ...project,
    classDefaults: Object.fromEntries(Object.entries(project.classDefaults).map(([k, v]) => [k, fam.has(k) ? omit(v) : v])),
    stages: project.stages.map((st) => ({ ...st, nodes: Object.fromEntries(Object.entries(st.nodes).map(([id, n]) => [id, fam.has(n.kind) ? { ...n, values: omit(n.values) } : n])) })),
  };
}

/** `from` → `to` as a whole name or a path root (`from.x`), not as part of `other.from`. */
function renameInExpr(src: string, from: string, to: string): string {
  return src.replace(new RegExp(`(?<![\\w.])${from}(?![\\w])`, 'g'), to);
}

function renamePath(path: string, from: string, to: string): string {
  return path === from ? to : path.startsWith(`${from}.`) ? to + path.slice(from.length) : path;
}

function mapItems(items: ContractItem[], fn: (slotType: string, v: ParamValue) => ParamValue): ContractItem[] {
  return items.map((it) => {
    const slots = [...(itemDef(it.type)?.slots ?? []), { key: 'scenario', type: 'scenario' }];
    const params = { ...it.params };
    for (const s of slots) if (s.key in params) params[s.key] = fn(s.type, params[s.key]);
    return { ...it, params };
  });
}

function renameFieldRefs(project: Project, kind: string, from: string, to: string): Project {
  const fam = family(project, kind);
  const rename = (v: Record<string, FieldValue>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k === from ? to : k, x]));
  const inBehavior = (b: Behavior): Behavior => {
    const fix = (type: string, v: ParamValue): ParamValue => {
      if (type === 'expr' && typeof v === 'string') return renameInExpr(v, from, to);
      if ((type === 'field' || type === 'writableField') && typeof v === 'string') return renamePath(v, from, to);
      if ((type === 'fieldList' || type === 'targetList') && Array.isArray(v)) return v.map((x) => renamePath(String(x), from, to));
      return v;
    };
    const where = b.trigger.where ? renameInExpr(b.trigger.where, from, to) : undefined;
    return { ...b, trigger: where === undefined ? b.trigger : { ...b.trigger, where }, rules: mapItems(b.rules, fix), checks: mapItems(b.checks, fix), goals: mapItems(b.goals, fix) };
  };
  return {
    ...project,
    behaviors: Object.fromEntries(Object.entries(project.behaviors).map(([k, list]) => [k, fam.has(k) ? list.map(inBehavior) : list])),
    classDefaults: Object.fromEntries(Object.entries(project.classDefaults).map(([k, v]) => [k, fam.has(k) ? rename(v) : v])),
    stages: project.stages.map((st) => ({ ...st, nodes: Object.fromEntries(Object.entries(st.nodes).map(([id, n]) => [id, fam.has(n.kind) ? { ...n, values: rename(n.values) } : n])) })),
  };
}

// ── Events ───────────────────────────────────────────────────────────────────

export function eventNameProblem(project: Project, name: string, except?: string): string | null {
  if (!EVENT.test(name)) return 'Start with a capital letter; letters, digits and _ (like `CritHit`).';
  if (KERNEL_EVENTS.has(name)) return `\`${name}\` is a built-in event.`;
  if (eventCatalog(project).some((e) => e.name === name && e.name !== except && e.source !== 'emitted')) return `\`${name}\` already exists.`;
  return null;
}

export function addEvent(project: Project, kind: string, ev: EventDef): Project {
  if (scopeOf(kind) === 'global') throw new Error(`${kind} is global; declare events on a stage class.`);
  const why = eventNameProblem(project, ev.name);
  if (why) throw new Error(why);
  return withClass(project, kind, (c) => ({ ...c, events: [...(c.events ?? []), ev] }));
}

export function updateEvent(project: Project, kind: string, name: string, patch: Partial<EventDef>): Project {
  const c = userClass(project, kind);
  const ev = (c.events ?? []).find((e) => e.name === name);
  if (!ev) throw new Error(`${kind} declares no event \`${name}\`.`);
  const next = { ...ev, ...patch };
  for (const d of next.data ?? []) if (!IDENT.test(d.key)) throw new Error(`Data name \`${d.key}\`: use lowercase letters, digits and _.`);
  if (new Set((next.data ?? []).map((d) => d.key)).size !== (next.data ?? []).length) throw new Error('Two pieces of data have the same name.');
  let p = withClass(project, kind, (cl) => ({ ...cl, events: (cl.events ?? []).map((e) => (e.name === name ? next : e)) }));
  if (next.name !== name) {
    const why = eventNameProblem(project, next.name, name);
    if (why) throw new Error(why);
    p = renameEventRefs(p, name, next.name);
  }
  return p;
}

/**
 * Edit an event a library class declares (`Project.eventEdits`): give it your own description
 * and extra data. Its declared data stays; events whose data the engine fixes (Hit, Wrap, …)
 * take a description only. `null` (or an empty edit) undoes the edits.
 */
export function editEvent(project: Project, name: string, edit: EventEdit | null): Project {
  const base = baseEvent(name) ?? eventCatalog(project).find((e) => e.name === name && e.source !== 'emitted' && e.source !== 'input' && e.source !== 'mouse');
  if (!base) throw new Error(`No library event \`${name}\` to edit.`);
  const extra = edit?.data ?? [];
  if (extra.length && KERNEL_EVENTS.has(name)) throw new Error(`\`${name}\`'s data is fixed by the engine; send your own event to carry more.`);
  for (const d of extra) if (!IDENT.test(d.key)) throw new Error(`Data name \`${d.key}\`: use lowercase letters, digits and _.`);
  const keys = [...(base.data ?? []).map((d) => d.key), ...extra.map((d) => d.key)];
  if (new Set(keys).size !== keys.length) throw new Error('Two pieces of data have the same name.');
  const { [name]: _, ...rest } = project.eventEdits ?? {};
  const keep = edit && (edit.description?.trim() || extra.length) ? { ...(edit.description?.trim() ? { description: edit.description } : {}), ...(extra.length ? { data: extra } : {}) } : null;
  return { ...project, eventEdits: keep ? { ...rest, [name]: keep } : rest };
}

export function removeEvent(project: Project, kind: string, name: string): Project {
  return withClass(project, kind, (c) => ({ ...c, events: (c.events ?? []).filter((e) => e.name !== name) }));
}

function renameEventRefs(project: Project, from: string, to: string): Project {
  const fix = (type: string, v: ParamValue): ParamValue => {
    if (type === 'event' && v === from) return to;
    if (type === 'eventList' && Array.isArray(v)) return v.map((x) => (x === from ? to : x));
    return v;
  };
  const inBehavior = (b: Behavior): Behavior => ({
    ...b,
    trigger: b.trigger.kind === 'event' && b.trigger.event === from ? { ...b.trigger, event: to } : b.trigger,
    rules: mapItems(b.rules, fix),
    checks: mapItems(b.checks, fix),
  });
  return { ...project, behaviors: Object.fromEntries(Object.entries(project.behaviors).map(([k, list]) => [k, list.map(inBehavior)])) };
}

// ── Classes ──────────────────────────────────────────────────────────────────

/**
 * Rename one of the project's classes everywhere it's named: the class, its
 * subclasses' `extends`, defaults, behaviors, instances, node-reference fields,
 * and every contract that names it (`runs on touch Slime`, `reads Slime`,
 * `touching Slime` in conditions). Intents are prose and stay as written, so
 * the renamed class's own contracts keep their hashes and Ship can move their
 * verified code instead of re-implementing it.
 */
export function renameClass(project: Project, from: string, to: string): Project {
  const k = (x: string) => (x === from ? to : x);
  const re = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([x, v]) => [k(x), v]));
  const fields = (fs?: FieldDef[]) => fs?.map((f) => (f.refKind === from ? { ...f, refKind: to } : f));
  const fix = (type: string, v: ParamValue): ParamValue => {
    if (type === 'expr' && typeof v === 'string') return renameInExpr(v, from, to);
    if ((type === 'target' || type === 'field' || type === 'writableField') && typeof v === 'string') return renamePath(v, from, to);
    if ((type === 'targetList' || type === 'fieldList') && Array.isArray(v)) return v.map((x) => renamePath(String(x), from, to));
    return v;
  };
  const inBehavior = (b: Behavior): Behavior => {
    let trigger = b.trigger.kind === 'touch' && b.trigger.target === from ? { ...b.trigger, target: to } : b.trigger;
    if (trigger.where) trigger = { ...trigger, where: renameInExpr(trigger.where, from, to) };
    return { ...b, trigger, rules: mapItems(b.rules, fix), checks: mapItems(b.checks, fix), goals: mapItems(b.goals, fix) };
  };
  return {
    ...project,
    classes: project.classes.map((c) => ({ ...c, kind: k(c.kind), extends: k(c.extends), fields: fields(c.fields) })),
    extensions: project.extensions && Object.fromEntries(Object.entries(project.extensions).map(([x, e]) => [x, { ...e, fields: fields(e.fields) }])),
    classDefaults: re(project.classDefaults),
    behaviors: Object.fromEntries(Object.entries(project.behaviors).map(([x, list]) => [k(x), list.map(inBehavior)])),
    disabledBehaviors: re(project.disabledBehaviors),
    stages: project.stages.map((st) => ({ ...st, nodes: Object.fromEntries(Object.entries(st.nodes).map(([id, n]) => [id, n.kind === from ? { ...n, kind: to } : n])) })),
  };
}
