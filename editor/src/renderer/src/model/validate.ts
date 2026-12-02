// Live checks that keep behaviors "within the rules".
//
// These are static: they run as the developer edits, before any agent or
// simulator is involved. They enforce the structural decisions in
// CONTRACTS.md (single writer D1, const and kernel-owned fields D6, typed
// events D10) and catch broken references in expressions.

import { eventCatalog, eventInfo, triggerNames } from './events';
import { itemDef, ruleList, unknownIdentifiers, type Behavior, type ContractItem } from './contracts';
import { allFields, allKinds, classDefault, effectiveBehaviors, hasKind, kernelOwned, scopeOf } from './kinds';
import type { Bindings, FieldDef, Project } from './types';

export interface Issue {
  level: 'error' | 'warn';
  message: string;
  itemId?: string;
}

// ── Option lists (shared with the slot widgets) ──────────────────────────────

export interface FieldOption {
  value: string;
  label: string;
  writable: boolean;
  reason?: string;
}

/** Every field path on `kind`, with vec2 fields split into .x/.y. */
export function fieldOptions(kind: string): FieldOption[] {
  const out: FieldOption[] = [];
  const add = (f: FieldDef, path: string) => {
    const reason = f.const ? 'const' : kernelOwned(kind, f.key) ? 'kernel' : undefined;
    out.push({ value: path, label: path, writable: !reason, reason });
  };
  for (const f of allFields(kind)) {
    if (f.type === 'bindings') continue;
    add(f, f.key);
    if (f.type === 'vec2') {
      add(f, `${f.key}.x`);
      add(f, `${f.key}.y`);
    }
  }
  return out;
}

function keyboardInputs(project: Project): string[] {
  const kb = Object.values(project.globals).find((g) => g.kind === 'Keyboard');
  const b = (kb?.values.bindings ?? classDefault('Keyboard', 'bindings')) as Bindings | undefined;
  return Object.keys(b ?? {});
}

/** Things a behavior on `kind` may read. */
export function readTargets(kind: string, project: Project): string[] {
  const refs = allFields(kind)
    .filter((f) => f.type === 'nodeRef')
    .map((f) => f.key);
  const classes = allKinds()
    .filter((k) => scopeOf(k.kind) === 'stage' && k.kind !== 'Stage' && !k.abstract)
    .map((k) => k.kind);
  const keyboard = keyboardInputs(project).map((i) => `Keyboard.${i}`);
  return ['Tiles', ...refs, ...keyboard, 'Mouse.position', 'Mouse.left', 'Mouse.right', ...classes];
}

/** Every event something in the project can emit. */
export function knownEvents(project: Project): string[] {
  return eventCatalog(project).map((e) => e.name);
}

/** Field paths of a class, for `other.<field>` in touch-trigger conditions. */
export function fieldPaths(kind: string): string[] {
  return hasKind(kind) ? fieldOptions(kind).map((f) => f.value) : [];
}

/** Names a behavior's trigger condition may use: its own names plus `event.*` / `other.*`. */
export function conditionNames(kind: string, b: Pick<Behavior, 'trigger'>, project: Project): Set<string> {
  const extra = triggerNames(project, b.trigger as { kind: string; event?: string; target?: string }, fieldPaths).map((n) => n.value);
  return new Set([...knownNames(kind, project), ...extra]);
}

export function touchTargets(): string[] {
  return allKinds()
    .filter((k) => scopeOf(k.kind) === 'stage' && k.kind !== 'Stage')
    .map((k) => k.kind);
}

/** Names an expression on `kind` may reference. */
export function knownNames(kind: string, project: Project): Set<string> {
  const targets = readTargets(kind, project);
  return new Set<string>([...fieldOptions(kind).map((f) => f.value), ...targets, ...targets.map((t) => t.split('.')[0]), ...allKinds().map((k) => k.kind)]);
}

// ── Validation ───────────────────────────────────────────────────────────────

const overlaps = (a: string, b: string) => a === b || a.startsWith(`${b}.`) || b.startsWith(`${a}.`);

/** Validate `b` as it runs on an instance of `kind`. */
export function validateBehavior(kind: string, b: Behavior, project: Project): Issue[] {
  const issues: Issue[] = [];
  const fields = fieldOptions(kind);
  const targets = readTargets(kind, project);
  const known = knownNames(kind, project);
  const others = effectiveBehaviors(kind).filter((e) => e.behavior.id !== b.id && e.behavior.name !== b.name);
  const writes = ruleList(b, 'writes');

  if (!b.name.trim()) issues.push({ level: 'error', message: 'Behavior needs a name.' });
  if (others.some((e) => e.behavior.name === b.name)) issues.push({ level: 'error', message: `Another behavior on ${kind} is already named ${b.name}.` });

  // Trigger
  if (b.trigger.kind === 'event') {
    if (!b.trigger.event) issues.push({ level: 'error', message: 'Pick the event that triggers this behavior.' });
    else if (!knownEvents(project).includes(b.trigger.event)) issues.push({ level: 'warn', message: `Nothing in the project emits ${b.trigger.event} yet.` });
  }
  if (b.trigger.kind === 'touch' && !hasKind(b.trigger.target)) issues.push({ level: 'error', message: `Unknown class ${b.trigger.target} in the touch trigger.` });
  const where = b.trigger.where?.trim();
  if (where) {
    const bad = unknownIdentifiers(where, conditionNames(kind, b, project));
    if (bad.length) {
      const hint = bad.some((n) => n.startsWith('event.')) ? (b.trigger.kind === 'event' ? ` ${b.trigger.event} doesn't carry that data.` : ' `event` only exists on event triggers.') : bad.some((n) => n.startsWith('other.')) ? ' `other` only exists on touch triggers.' : '';
      issues.push({ level: 'error', message: `Trigger condition: unknown name${bad.length > 1 ? 's' : ''} ${bad.join(', ')}.${hint}` });
    }
  }

  // Rules
  const exprCheck = (it: ContractItem, key: string, what: string) => {
    const src = String(it.params[key] ?? '').trim();
    if (!src) return issues.push({ level: 'error', message: `${what} is empty.`, itemId: it.id });
    if (/^-?\d+(\.\d+)?$/.test(src)) return;
    const bad = unknownIdentifiers(src, known);
    if (bad.length) issues.push({ level: 'error', message: `${what}: unknown name${bad.length > 1 ? 's' : ''} ${bad.join(', ')}.`, itemId: it.id });
  };

  for (const r of b.rules) {
    if (r.type === 'writes') {
      for (const w of (r.params.fields as string[]) ?? []) {
        const opt = fields.find((f) => f.value === w);
        if (!opt) {
          issues.push({ level: 'error', message: `${kind} has no field ${w}.`, itemId: r.id });
          continue;
        }
        if (opt.reason === 'const') issues.push({ level: 'error', message: `${w} is const; no behavior may write it (D6).`, itemId: r.id });
        if (opt.reason === 'kernel') issues.push({ level: 'error', message: `${w} is written by the kernel every tick.`, itemId: r.id });
        const clash = others.find((e) => ruleList(e.behavior, 'writes').some((x) => overlaps(x, w)));
        if (clash) {
          const where = clash.owner === kind ? '' : ` (from ${clash.owner})`;
          issues.push({ level: 'error', message: `${w} is already written by ${clash.behavior.name}${where}. Each field has one writer (D1).`, itemId: r.id });
        }
      }
    }
    if (r.type === 'reads') {
      for (const t of (r.params.targets as string[]) ?? []) if (!targets.includes(t)) issues.push({ level: 'warn', message: `Can't resolve read target ${t}.`, itemId: r.id });
    }
    if (r.type === 'clamp') {
      const f = String(r.params.field ?? '');
      if (!f) issues.push({ level: 'error', message: 'Clamp needs a field.', itemId: r.id });
      else if (!writes.some((w) => overlaps(w, f))) issues.push({ level: 'error', message: `Clamp on ${f}, but this behavior doesn't write it.`, itemId: r.id });
      exprCheck(r, 'min', 'Clamp minimum');
      exprCheck(r, 'max', 'Clamp maximum');
    }
  }

  // Checkpoints
  for (const c of b.checks) {
    exprCheck(c, 'expr', `${itemDef(c.type)?.label ?? 'Checkpoint'} condition`);
    if (c.type === 'on' && !c.params.event) issues.push({ level: 'error', message: 'Pick the event this checkpoint watches.', itemId: c.id });
  }

  // Goals
  for (const g of b.goals) {
    const { min, max, target } = g.params;
    if (typeof min === 'number' && typeof max === 'number' && min > max) issues.push({ level: 'error', message: `${itemDef(g.type)?.label}: minimum is above maximum.`, itemId: g.id });
    if (typeof target === 'string' && target && !targets.includes(target) && !hasKind(target)) issues.push({ level: 'warn', message: `Can't resolve goal target ${target}.`, itemId: g.id });
  }

  if (writes.length === 0 && ruleList(b, 'emits').length === 0) {
    issues.push({ level: 'warn', message: 'Writes no fields and emits no events, so it has no observable effect.' });
  }

  // A published behavior can't lean on a draft event: the engine doesn't know it.
  if (!b.draft) {
    const used = new Set<string>();
    if (b.trigger.kind === 'event' && b.trigger.event) used.add(b.trigger.event);
    for (const e of ruleList(b, 'emits')) used.add(e);
    for (const c of b.checks) if (c.type === 'on' && c.params.event) used.add(String(c.params.event));
    for (const n of used) if (eventInfo(project, n)?.draft) issues.push({ level: 'error', message: `${n} is a draft event. Publish it first (its class's Events tab).` });
  }
  return issues;
}

/** Why a draft can't be published yet (its first error), or null when it's ready. */
export function publishBlocker(kind: string, b: Behavior, project: Project): string | null {
  return validateBehavior(kind, { ...b, draft: false }, project).find((i) => i.level === 'error')?.message ?? null;
}

export function hasErrors(issues: Issue[]): boolean {
  return issues.some((i) => i.level === 'error');
}

