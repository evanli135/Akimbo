// Live checks that keep behaviors "within the rules".
//
// These are static: they run as the developer edits, before any agent or
// simulator is involved. They enforce the structural decisions in
// CONTRACTS.md (single writer D1, const and kernel-owned fields D6, typed
// events D10) and catch broken references in expressions.

import { eventCatalog, eventInfo, triggerNames } from './events';
import { itemDef, recipientLabel, ruleList, unknownIdentifiers, VALUE_RULES, type Behavior, type ContractItem, rememberedNames } from './contracts';
import { allFields, allKinds, classDefault, effectiveBehaviors, getKind, hasKind, isKindOf, kernelOwned, scopeOf } from './kinds';
import type { Bindings, FieldDef, Project } from './types';
import { parseExpr } from './script/expr';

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
  // Globals other than the input devices (Game, Save, the developer's own): a shop reads Game's coins.
  const globals = allKinds()
    .filter((k) => scopeOf(k.kind) === 'global' && !k.abstract && k.kind !== 'Keyboard' && k.kind !== 'Mouse')
    .map((k) => k.kind);
  return ['Tiles', ...refs, ...keyboard, 'Mouse.position', 'Mouse.left', 'Mouse.right', ...classes, ...globals];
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

/** Classes a behavior may spawn: things that live in a stage and can be placed (not stages, blocks or tilemaps). */
export function spawnTargets(): string[] {
  return allKinds()
    .filter((k) => scopeOf(k.kind) === 'stage' && !k.abstract && !['Stage', 'Camera'].includes(k.kind) && !isKindOf(k.kind, 'Block') && !isKindOf(k.kind, 'Tilemap') && isKindOf(k.kind, 'Node2D'))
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
    // The sender and receiver can be any class, so their fields can't be checked here (the kernel reports a bad one).
    const bad = unknownIdentifiers(where, conditionNames(kind, b, project)).filter((n) => !(b.trigger.kind === 'event' && /^event\.(source|target)\./.test(n)));
    if (bad.length) {
      const hint = bad.some((n) => n.startsWith('event.')) ? (b.trigger.kind === 'event' ? ` ${b.trigger.event} doesn't carry that data.` : ' `event` only exists on event triggers.') : bad.some((n) => n.startsWith('other.')) ? ' `other` only exists on touch triggers.' : '';
      issues.push({ level: 'error', message: `Trigger condition: unknown name${bad.length > 1 ? 's' : ''} ${bad.join(', ')}.${hint}` });
    }
  }

  // Rules
  const exprCheck = (it: ContractItem, key: string, what: string, names: Set<string> = known) => {
    const src = String(it.params[key] ?? '').trim();
    if (!src) return issues.push({ level: 'error', message: `${what} is empty.`, itemId: it.id });
    if (/^-?\d+(\.\d+)?$/.test(src)) return;
    const bad = unknownIdentifiers(src, names);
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
    if (VALUE_RULES.includes(r.type)) {
      const label = itemDef(r.type)?.label ?? 'Rule';
      const f = String(r.params.field ?? '');
      if (!f) issues.push({ level: 'error', message: `${label} needs a field.`, itemId: r.id });
      else if (!writes.some((w) => overlaps(w, f))) issues.push({ level: 'error', message: `${label} on ${f}, but this behavior doesn't write it, so there's nothing to hold back. Add it to \`writes\`, or drop this rule.`, itemId: r.id });
      if ('min' in r.params) exprCheck(r, 'min', `${label}: the lowest value`);
      if ('max' in r.params) exprCheck(r, 'max', `${label}: the highest value`);
      if ('amount' in r.params) exprCheck(r, 'amount', `${label}: the amount`);
    }
    const n = (k: string) => Number(r.params[k]);
    if (r.type === 'limit' && !(n('times') >= 1 && Number.isInteger(n('times')))) issues.push({ level: 'error', message: 'Run limit needs a whole number of runs, 1 or more.', itemId: r.id });
    if ((r.type === 'cooldown' || r.type === 'delay') && !(n('seconds') >= 0)) issues.push({ level: 'error', message: `${itemDef(r.type)?.label} can't be negative.`, itemId: r.id });
    if (r.type === 'budget' && !(n('ops') >= 1)) issues.push({ level: 'error', message: 'Work budget needs at least 1 operation.', itemId: r.id });
  }

  // Checkpoints. `remember` names exist only for `after running` ones (they're noted just before the run).
  const remembered = rememberedNames(b);
  const afterNames = new Set([...known, ...remembered]);
  for (const c of b.checks) {
    if (c.type === 'remember') {
      const n = String(c.params.name ?? '').trim();
      if (!/^[a-z_][a-z0-9_]*$/.test(n)) issues.push({ level: 'error', message: 'Remember needs a name in lowercase letters, digits and _ (like `prev_health`).', itemId: c.id });
      else if (known.has(n)) issues.push({ level: 'error', message: `\`${n}\` is already a name here (a field or class). Pick another, like \`prev_${n}\`.`, itemId: c.id });
      else if (remembered.filter((x) => x === n).length > 1) issues.push({ level: 'error', message: `\`${n}\` is remembered twice.`, itemId: c.id });
      exprCheck(c, 'expr', 'Remember: the value');
      continue;
    }
    if (c.type !== 'after') {
      const src = String(c.params.expr ?? '');
      const early = remembered.filter((n) => unknownIdentifiers(src, known).includes(n));
      if (early.length) issues.push({ level: 'error', message: `${early.join(', ')} ${early.length > 1 ? 'are' : 'is'} remembered before the run, so only \`after running\` checkpoints can use ${early.length > 1 ? 'them' : 'it'}.`, itemId: c.id });
    }
    exprCheck(c, 'expr', `${itemDef(c.type)?.label ?? 'Checkpoint'} condition`, c.type === 'after' ? afterNames : known);
    if (c.type === 'on' && !c.params.event) issues.push({ level: 'error', message: 'Pick the event this checkpoint watches.', itemId: c.id });
  }

  // Goals
  for (const g of b.goals) {
    const { min, max, target } = g.params;
    if (typeof min === 'number' && typeof max === 'number' && min > max) issues.push({ level: 'error', message: `${itemDef(g.type)?.label}: minimum is above maximum.`, itemId: g.id });
    if (typeof target === 'string' && target && !targets.includes(target) && !hasKind(target)) issues.push({ level: 'warn', message: `Can't resolve goal target ${target}.`, itemId: g.id });
  }

  // Spawns: real, placeable classes.
  for (const r of b.rules.filter((r) => r.type === 'spawns')) {
    const classes = (r.params.classes as string[]) ?? [];
    if (!classes.length) issues.push({ level: 'error', message: 'Spawns needs at least one class.', itemId: r.id });
    const ok = new Set(spawnTargets());
    for (const c of classes) {
      if (!hasKind(c)) issues.push({ level: 'error', message: `Spawns ${c}, but there's no class ${c}.`, itemId: r.id });
      else if (!ok.has(c)) issues.push({ level: 'error', message: `${c} can't be spawned: only things placed in a stage can (not stages, blocks, tilemaps or abstract classes).`, itemId: r.id });
    }
  }

  // Wraps: concrete subclasses of something placeable (ENGINE.md, "Wrapping").
  const wraps = ruleList(b, 'wraps');
  for (const r of b.rules.filter((r) => r.type === 'wraps')) {
    const classes = (r.params.classes as string[]) ?? [];
    if (!classes.length) issues.push({ level: 'error', message: 'Wraps needs at least one class.', itemId: r.id });
    for (const c of classes) {
      if (!hasKind(c)) issues.push({ level: 'error', message: `Wraps into ${c}, but there's no class ${c}.`, itemId: r.id });
      else if (getKind(c).abstract) issues.push({ level: 'error', message: `${c} is abstract, so nothing can become one. Wrap into a concrete subclass of it.`, itemId: r.id });
      else if (scopeOf(c) !== 'stage' || !getKind(c).extends) issues.push({ level: 'error', message: `${c} can't be wrapped into: only subclasses of things placed in a stage can.`, itemId: r.id });
    }
  }
  if (wraps.length && !ruleList(b, 'emits').includes('Wrap')) issues.push({ level: 'warn', message: 'Wraps into a class but never sends `Wrap`. Add `sends Wrap to the touched node` (or `emits Wrap` to wrap itself).' });
  if (ruleList(b, 'emits').includes('Wrap') && !wraps.length) issues.push({ level: 'error', message: 'Sends `Wrap` but names no class it may wrap into. Add `wraps into <Class>`.' });

  // `emits E` lets E go anywhere, which overrides a `sends E to …` (its recipients are ignored).
  const emitted = new Set(b.rules.filter((r) => r.type === 'emits').flatMap((r) => (r.params.events as string[]) ?? []));
  for (const r of b.rules.filter((r) => r.type === 'sends')) {
    const both = ((r.params.events as string[]) ?? []).filter((e) => emitted.has(e));
    if (both.length) issues.push({ level: 'warn', message: `\`emits ${both.join(', ')}\` lets ${both.length > 1 ? 'them' : 'it'} go anywhere, so \`sends ${both.join(', ')} to ${recipientLabel(String(r.params.to ?? 'touched'))}\` does nothing (and one sent to no one is lost). Remove \`${both.join(', ')}\` from emits: sends already allows it.`, itemId: r.id });
  }

  // Recipients: something that can receive.
  for (const r of b.rules.filter((r) => r.type === 'sends')) {
    const to = String(r.params.to ?? 'touched');
    if (!((r.params.events as string[]) ?? []).length) issues.push({ level: 'error', message: 'Sends needs at least one event.', itemId: r.id });
    if (to.startsWith('field:')) {
      const f = allFields(kind).find((x) => x.key === to.slice(6));
      if (!f) issues.push({ level: 'error', message: `Sends to its ${to.slice(6)}, but ${kind} has no field ${to.slice(6)}. Add a node reference field for it.`, itemId: r.id });
      else if (f.type !== 'nodeRef') issues.push({ level: 'error', message: `Sends to its ${f.key}, but ${f.key} isn't a reference to a node.`, itemId: r.id });
    } else if (to.startsWith('class:') && !hasKind(to.slice(6))) issues.push({ level: 'error', message: `Sends to any ${to.slice(6)}, but there's no class ${to.slice(6)}.`, itemId: r.id });
    else if (to === 'touched' && b.trigger.kind !== 'touch') issues.push({ level: 'warn', message: 'Sends to the touched node, but its trigger isn\'t a touch, so it touches nothing.', itemId: r.id });
    else if (to === 'sender' && b.trigger.kind !== 'event') issues.push({ level: 'warn', message: 'Sends to the sender, but its trigger isn\'t an event, so there is no sender.', itemId: r.id });
  }

  // `Change` is sent to one entity, and Game's numbers (coins, lives, score, time_scale) are the usual
  // target: the code can only find the Game if it reads it. A `sends Change to …` rule names the
  // target already (itself, the touched node, a reference), so it needs no Game.
  const addressed = b.rules.some((r) => r.type === 'sends' && ((r.params.events as string[]) ?? []).includes('Change'));
  if (ruleList(b, 'emits').includes('Change') && !addressed && !ruleList(b, 'reads').some((t) => t === 'Game' || t.startsWith('Game.'))) {
    issues.push({ level: 'warn', message: 'Emits Change but doesn’t read Game, so its code can’t find the Game to spend coins, add lives or pause. Add `reads Game`, unless it only changes bodies it touches.' });
  }

  if (writes.length === 0 && ruleList(b, 'emits').length === 0 && ruleList(b, 'spawns').length === 0) {
    issues.push({ level: 'warn', message: 'Writes no fields, emits no events and spawns nothing, so it has no observable effect.' });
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


/**
 * What's wrong with an animation rule on `kind` (model/animations.ts), or null. The clip
 * must be on the sheet (else it falls back to idle: a warning), and the condition must be
 * one the engine can evaluate on this node: its own fields and the built-in senses.
 */
export function animRuleProblem(kind: string, rule: { clip: string; when: string }, clips: string[], project: Project): Issue | null {
  if (!rule.clip.trim()) return { level: 'error', message: 'Pick a clip.' };
  const when = rule.when.trim();
  if (when) {
    try {
      parseExpr(when);
    } catch (e) {
      return { level: 'error', message: `The condition doesn't read: ${(e as Error).message}` };
    }
    const bad = unknownIdentifiers(when, conditionNames(kind, { trigger: { kind: 'tick' } }, project));
    if (bad.length) return { level: 'error', message: `${kind} has nothing called ${bad.map((b) => `\`${b}\``).join(', ')}.` };
  }
  if (clips.length && !clips.includes(rule.clip)) return { level: 'warn', message: `The sprite has no clip “${rule.clip}”: it would show idle.` };
  return null;
}
