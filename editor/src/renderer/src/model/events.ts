// Every event in a project: where it comes from and the data it carries.
//
// One catalog feeds the event pickers, validation, trigger-condition
// autocomplete (`event.height`), the scene the kernel loads (declared data is
// enforced: sending undeclared data is a fault), and the agents' briefs.

import { ruleList } from './contracts';
import { allKinds, scopeOf } from './kinds';
import { classDefault } from './kinds';
import type { Bindings, EventDataDef, Project } from './types';

export type EventSource = 'input' | 'mouse' | 'combat' | 'declared' | 'emitted';

export interface EventInfo {
  name: string;
  source: EventSource;
  /** The class that declares it (declared and combat events). */
  owner?: string;
  description: string;
  data: EventDataDef[];
  /** Declared but not published: the engine and agents don't know it yet. */
  draft?: boolean;
}

/** Events the kernel itself sends or consumes (their data can't be redeclared). */
export const KERNEL_EVENTS = new Set(['Hit', 'Stomped', 'Died', 'Damage']);

function keyboardInputs(project: Project): string[] {
  const kb = Object.values(project.globals).find((g) => g.kind === 'Keyboard');
  const b = (kb?.values.bindings ?? classDefault('Keyboard', 'bindings')) as Bindings | undefined;
  return Object.keys(b ?? {});
}

export function eventCatalog(project: Project): EventInfo[] {
  const out = new Map<string, EventInfo>();
  const add = (e: EventInfo) => !out.has(e.name) && out.set(e.name, e);
  for (const i of keyboardInputs(project)) {
    add({ name: `Keyboard.${i}.pressed`, source: 'input', description: `${i} went down this tick.`, data: [] });
    add({ name: `Keyboard.${i}.released`, source: 'input', description: `${i} went up this tick.`, data: [] });
    add({ name: `Keyboard.${i}.held`, source: 'input', description: `Every tick while ${i} is down.`, data: [] });
  }
  for (const [n, d] of [
    ['click', 'Left button pressed.'],
    ['release', 'Left button released.'],
    ['alt_click', 'Right button pressed.'],
    ['move', 'Pointer moved this tick.'],
  ]) {
    add({ name: `Mouse.${n}`, source: 'mouse', description: d, data: [] });
  }
  for (const k of allKinds()) {
    if (scopeOf(k.kind) === 'global') continue;
    for (const e of k.events ?? []) {
      add({ name: e.name, source: KERNEL_EVENTS.has(e.name) ? 'combat' : 'declared', owner: k.kind, description: e.description, data: e.data ?? [], draft: e.draft || undefined });
    }
  }
  for (const list of Object.values(project.behaviors)) {
    for (const b of list) if (!b.draft) for (const name of ruleList(b, 'emits')) add({ name, source: 'emitted', description: 'Sent by a behavior; not declared on any class, so it carries no data.', data: [] });
  }
  return [...out.values()];
}

export function eventInfo(project: Project, name: string): EventInfo | undefined {
  return eventCatalog(project).find((e) => e.name === name);
}

/** Names a trigger condition can use besides the node's own: `event.<data>`, `other.<field>`. */
export function triggerNames(project: Project, trigger: { kind: string; event?: string; target?: string }, otherFields: (kind: string) => string[]): { value: string; detail: string }[] {
  if (trigger.kind === 'event' && trigger.event) {
    const info = eventInfo(project, trigger.event);
    return (info?.data ?? []).map((d) => ({ value: `event.${d.key}`, detail: d.description ?? d.type }));
  }
  if (trigger.kind === 'touch' && trigger.target) {
    return [{ value: 'other', detail: `the touched ${trigger.target}'s position` }, ...otherFields(trigger.target).map((f) => ({ value: `other.${f}`, detail: `the touched ${trigger.target}` }))];
  }
  return [];
}
