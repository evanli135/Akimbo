// Every event in a project: where it comes from and the data it carries.
//
// One catalog feeds the event pickers, validation, trigger-condition
// autocomplete (`event.height`), the scene the kernel loads (declared data is
// enforced: sending undeclared data is a fault), and the agents' briefs.

import { ruleList } from './contracts';
import { allKinds, effectiveBehaviors, scopeOf } from './kinds';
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
export const KERNEL_EVENTS = new Set(['Hit', 'Stomped', 'Died', 'Damage', 'Attack', 'Change', 'Spawned', 'Wrap', 'Unwrap', 'Wrapped', 'Unwrapped']);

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
  // Requests the kernel handles for anything (not one class's events).
  add({
    name: 'Change',
    source: 'combat',
    description: 'Change an engine-kept number: coins, score, lives, health (capped at full), ammo. `by` adds (negative spends); `to` sets. Your own fields change through your behaviors.',
    data: [
      { key: 'field', type: 'text', description: 'Which number: coins, score, lives, health, ammo.' },
      { key: 'by', type: 'number', description: 'Add this much (negative to take away).' },
      { key: 'to', type: 'number', description: 'Or set it to this.' },
    ],
  });
  add({
    name: 'Wrap',
    source: 'combat',
    description: 'Temporarily turn a node into one of its subclasses (Player + Fire Flower → FirePlayer), then revert. The sender needs `wraps into <class>`; send to a node, or to no one to wrap itself. A further subclass stacks; any other replaces the wrap.',
    data: [
      { key: 'class', type: 'text', description: 'The subclass to become.' },
      { key: 'seconds', type: 'number', description: 'How long before it goes back by itself. 0 = until something unwraps it.' },
    ],
  });
  add({
    name: 'Unwrap',
    source: 'combat',
    description: 'Send it to undo a wrap: back one wrap, or down to `to`. Never below the class the node was placed as.',
    data: [{ key: 'to', type: 'text', description: 'Unwrap down to this class. Empty = one wrap.' }],
  });
  add({ name: 'Wrapped', source: 'combat', description: 'This node just wrapped itself in a subclass.', data: [{ key: 'class', type: 'text', description: 'The class it became.' }] });
  add({ name: 'Unwrapped', source: 'combat', description: 'This node just went back from a wrap.', data: [{ key: 'class', type: 'text', description: 'The class it stopped being.' }] });
  add({ name: 'Spawned', source: 'combat', description: 'A behavior just brought this entity into the game (`out.spawn`). Source: the spawner.', data: [] });
  for (const list of Object.values(project.behaviors)) {
    for (const b of list) if (!b.draft) for (const name of ruleList(b, 'emits')) add({ name, source: 'emitted', description: 'Sent by a behavior; not declared on any class, so it carries no data.', data: [] });
  }
  return [...out.values()];
}

/**
 * Events this class's behaviors send that no class declares. They work (as events with no data),
 * so the Events tab lists them alongside the declared ones, ready to be declared.
 */
export function undeclaredEmits(project: Project, kind: string): { name: string; by: string[] }[] {
  const declared = new Set(eventCatalog(project).filter((e) => e.source !== 'emitted').map((e) => e.name));
  const out = new Map<string, string[]>();
  for (const { behavior: b, owner } of effectiveBehaviors(kind)) {
    for (const name of ruleList(b, 'emits')) if (!declared.has(name)) out.set(name, [...(out.get(name) ?? []), `${owner}.${b.name}`]);
  }
  return [...out].map(([name, by]) => ({ name, by }));
}

export function eventInfo(project: Project, name: string): EventInfo | undefined {
  return eventCatalog(project).find((e) => e.name === name);
}

/** Names a trigger condition can use besides the node's own: `event.<data>`, `other.<field>`. */
export function triggerNames(project: Project, trigger: { kind: string; event?: string; target?: string }, otherFields: (kind: string) => string[]): { value: string; detail: string }[] {
  if (trigger.kind === 'event' && trigger.event) {
    const info = eventInfo(project, trigger.event);
    return [
      ...(info?.data ?? []).map((d) => ({ value: `event.${d.key}`, detail: d.description ?? d.type })),
      { value: 'event.from_me', detail: 'this node sent it' },
      { value: 'event.to_me', detail: 'it was sent to this node' },
      { value: 'event.source', detail: 'who sent it: `event.source.health`, `"BigPlayer" is in event.source.classes`' },
      { value: 'event.target', detail: 'who it was sent to (if anyone): `event.target.<field>`' },
    ];
  }
  if (trigger.kind === 'touch' && trigger.target) {
    return [{ value: 'other', detail: `the touched ${trigger.target}'s position` }, { value: 'other.classes', detail: `the touched node's classes right now` }, ...otherFields(trigger.target).map((f) => ({ value: `other.${f}`, detail: `the touched ${trigger.target}` }))];
  }
  return [];
}
