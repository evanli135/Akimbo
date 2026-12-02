// Behaviors and their contracts.
//
// A Behavior is what used to be a hard-coded "action": a trigger, an optional
// intent, and a contract made of three sections:
//   rules        boundaries that are impossible to break (enforced by the engine)
//   checkpoints  state that must hold at given moments (verified in simulation)
//   goals        objectives to aim for (scored over scenarios)
//
// Every contract item is generic data, `{ type, params }`. What an item
// *means* and which widgets edit it come from the ITEM_DEFS registry below:
// each def declares typed slots and a sentence template. Adding a new rule,
// checkpoint or goal type is one `registerItem` call; the editor renders it
// automatically (see components/widgets.tsx for the slot widget registry).

import { ScriptError, namesIn, parseExpr } from './script/expr';
import { canonicalJson, hash } from '../../../shared/governance';

export type Section = 'rule' | 'check' | 'goal';
export type ParamValue = string | number | boolean | string[];

export type Trigger = (
  | { kind: 'tick' }
  | { kind: 'event'; event: string }
  | { kind: 'touch'; target: string }
  | { kind: 'every'; seconds: number }
  | { kind: 'enter' }
) & {
  /**
   * Optional condition, enforced by the kernel like a rule: the behavior only
   * runs when it holds. Event triggers can read the event's data (`event.height`),
   * touch triggers the touched node (`other.health`).
   */
  where?: string;
};

export interface ContractItem {
  id: string;
  type: string;
  params: Record<string, ParamValue>;
}

export type ShipStatus = 'unshipped' | 'shipping' | 'verified' | 'failing';

export interface Behavior {
  id: string;
  name: string;
  trigger: Trigger;
  intent: string;
  rules: ContractItem[];
  checks: ContractItem[];
  goals: ContractItem[];
  /** Derived from the lockfile (governance/brief.ts `shipStatus`), not authored. */
  status: ShipStatus;
  /** Weighted goal score, 0..1, from the last verification. */
  score?: number;
  /** Why the last ship isn't verified (compile errors, faults, checkpoint breaks). */
  report?: string[];
  /** Hash of the code the lockfile says was verified for this exact contract (derived, like `status`). */
  verifiedCode?: string;
  /**
   * Still being written: the engine, agents and other behaviors ignore it, and
   * its problems are a to-do list instead of errors, until it's published.
   */
  draft?: boolean;
}

// ── Slot & item registry ─────────────────────────────────────────────────────

/**
 * Slot types. Each has a widget registered in components/widgets.tsx.
 *   field / writableField   one field of the class (vec2 split into .x/.y)
 *   fieldList               several writable fields
 *   target / targetList     things a behavior can read: globals, Tiles, classes, ref fields
 *   event / eventList       events: global input events and behavior-emitted ones
 *   expr                    expression in the pure expression language
 *   number, text, bool      plain values
 *   scenario                a named input script to score a goal against
 */
export type SlotType =
  | 'field'
  | 'writableField'
  | 'fieldList'
  | 'target'
  | 'targetList'
  | 'event'
  | 'eventList'
  | 'expr'
  | 'number'
  | 'text'
  | 'bool'
  | 'scenario';

export interface SlotDef {
  key: string;
  type: SlotType;
  default: ParamValue;
  unit?: string;
  placeholder?: string;
}

export interface ItemDef {
  type: string;
  section: Section;
  label: string;
  description: string;
  /** Sentence with `{slot}` placeholders, e.g. "clamp {field} between {min} and {max}". */
  template: string;
  slots: SlotDef[];
}

const ITEM_DEFS = new Map<string, ItemDef>();

export function registerItem(def: ItemDef): void {
  ITEM_DEFS.set(def.type, def);
}
export function itemDef(type: string): ItemDef | undefined {
  return ITEM_DEFS.get(type);
}
export function itemDefs(section: Section): ItemDef[] {
  return [...ITEM_DEFS.values()].filter((d) => d.section === section);
}

/** Goals always carry these, in addition to their own slots. */
export const GOAL_COMMON: SlotDef[] = [
  { key: 'scenario', type: 'scenario', default: 'auto' },
  { key: 'weight', type: 'number', default: 1 },
  { key: 'required', type: 'bool', default: false },
];

// Rules: boundaries. The engine makes these impossible to violate.
[
  { type: 'reads', label: 'Reads', description: 'What this behavior may look at. Anything else is invisible to it.', template: 'reads {targets}', slots: [{ key: 'targets', type: 'targetList', default: [] }] },
  { type: 'writes', label: 'Writes', description: 'Fields this behavior owns. Each field has exactly one writer (D1).', template: 'writes {fields}', slots: [{ key: 'fields', type: 'fieldList', default: [] }] },
  { type: 'emits', label: 'Emits', description: 'Events this behavior may publish for others to trigger on.', template: 'emits {events}', slots: [{ key: 'events', type: 'eventList', default: [] }] },
  {
    type: 'clamp',
    label: 'Clamp',
    description: 'The runtime clamps this field after the behavior writes it.',
    template: 'keeps {field} between {min} and {max}',
    slots: [
      { key: 'field', type: 'writableField', default: '' },
      { key: 'min', type: 'expr', default: '0' },
      { key: 'max', type: 'expr', default: '1' },
    ],
  },
  { type: 'cooldown', label: 'Cooldown', description: 'The behavior cannot run again until the cooldown passes.', template: 'runs at most once every {seconds}', slots: [{ key: 'seconds', type: 'number', default: 1, unit: 's' }] },
  { type: 'budget', label: 'Budget', description: 'Hard cap on behavior-API calls each time it runs. Going over is a fault: that run changes nothing.', template: 'uses at most {ops} ops per tick', slots: [{ key: 'ops', type: 'number', default: 5000 }] },
].forEach((d) => registerItem({ ...d, section: 'rule' } as ItemDef));

// Checkpoints: state that must hold. Verified in simulation; failure rejects the code.
[
  { type: 'always', label: 'Always', description: 'Must hold after every tick.', template: 'always {expr}', slots: [{ key: 'expr', type: 'expr', default: '', placeholder: 'not stuck' }] },
  {
    type: 'on',
    label: 'On event',
    description: 'Must hold whenever an event fires.',
    template: 'when {event} fires, {expr}',
    slots: [
      { key: 'event', type: 'event', default: '' },
      { key: 'expr', type: 'expr', default: '', placeholder: 'grounded' },
    ],
  },
  { type: 'after', label: 'After running', description: 'Must hold right after this behavior runs.', template: 'after running, {expr}', slots: [{ key: 'expr', type: 'expr', default: '' }] },
].forEach((d) => registerItem({ ...d, section: 'check' } as ItemDef));

// Goals: objectives the agent aims for. Not measured yet (SCRIPT.md, step 4), so they never gate a ship.
[
  {
    type: 'apex',
    label: 'Jump apex',
    description: 'Peak height of a jump.',
    template: 'jumps between {min} and {max} tiles high',
    slots: [
      { key: 'min', type: 'number', default: 3 },
      { key: 'max', type: 'number', default: 4 },
    ],
  },
  {
    type: 'airtime',
    label: 'Airtime',
    description: 'Time spent airborne per jump or hop.',
    template: 'stays airborne between {min} and {max}',
    slots: [
      { key: 'min', type: 'number', default: 0.4, unit: 's' },
      { key: 'max', type: 'number', default: 0.8, unit: 's' },
    ],
  },
  {
    type: 'time_to_speed',
    label: 'Time to top speed',
    description: 'How quickly it reaches its maximum speed.',
    template: 'reaches top speed in {min} to {max}',
    slots: [
      { key: 'min', type: 'number', default: 0.2, unit: 's' },
      { key: 'max', type: 'number', default: 0.4, unit: 's' },
    ],
  },
  { type: 'turn_time', label: 'Turn time', description: 'Delay between hitting a wall and turning around.', template: 'turns around within {max} of hitting a wall', slots: [{ key: 'max', type: 'number', default: 0.1, unit: 's' }] },
  { type: 'reach', label: 'Can reach', description: 'A path exists and is taken from spawn to the target.', template: 'can reach {target}', slots: [{ key: 'target', type: 'target', default: 'Goal' }] },
  {
    type: 'distance_to',
    label: 'Stay near',
    description: 'Average distance to a target over the scenario.',
    template: 'stays within {max} tiles of {target}',
    slots: [
      { key: 'max', type: 'number', default: 2 },
      { key: 'target', type: 'target', default: 'Player' },
    ],
  },
  {
    type: 'distance_from',
    label: 'Keep away',
    description: 'Minimum distance kept from a target.',
    template: 'keeps at least {min} tiles from {target}',
    slots: [
      { key: 'min', type: 'number', default: 4 },
      { key: 'target', type: 'target', default: 'Player' },
    ],
  },
  {
    type: 'contacts',
    label: 'Contacts',
    description: 'How many times it touches a target.',
    template: 'touches {target} at most {max} times',
    slots: [
      { key: 'target', type: 'target', default: 'Player' },
      { key: 'max', type: 'number', default: 1 },
    ],
  },
].forEach((d) => registerItem({ ...d, section: 'goal' } as ItemDef));

// ── Scenarios (built-in, CONTRACTS.md D4) ────────────────────────────────────

export const SCENARIOS: { id: string; label: string; description: string }[] = [
  { id: 'auto', label: 'auto', description: 'The simulator plays the stage with a search-based controller.' },
  { id: 'idle', label: 'idle', description: 'No input for 5 seconds.' },
  { id: 'run_right', label: 'run_right', description: 'Hold right for 3 seconds.' },
  { id: 'jump_once', label: 'jump_once', description: 'Press jump once while grounded.' },
  { id: 'wall_bounce', label: 'wall_bounce', description: 'Walk into a wall and keep holding.' },
  { id: 'chase', label: 'chase', description: 'Player runs past the node and back.' },
];

// ── Expression language (CONTRACTS.md D7) ────────────────────────────────────

export const PREDICATES: { name: string; description: string }[] = [
  { name: 'solid', description: 'solid(p): is there a solid tile at p' },
  { name: 'grounded', description: 'standing on something this tick' },
  { name: 'touching', description: 'touching(X): overlapping a node of class X' },
  { name: 'distance', description: 'distance(a, b) in tiles' },
  { name: 'abs', description: 'absolute value' },
  { name: 'min', description: 'smaller of two values' },
  { name: 'max', description: 'larger of two values' },
  { name: 'all_collected', description: 'every Collectible in the stage is collected' },
  { name: 'time', description: 'seconds since the stage started' },
  { name: 'air_time', description: 'seconds since this node was last grounded' },
  { name: 'alive', description: 'health is above 0 and the node is still in play' },
  { name: 'invincible', description: 'still blinking after being hurt' },
  { name: 'stuck', description: 'this node’s box overlaps a solid tile' },
  { name: 'spawn', description: 'where this node started (position at stage start)' },
  { name: 'clips', description: 'the clip names in this node’s sprite sheet' },
  { name: 'anim_time', description: 'seconds since the current clip started' },
];

/** Identifiers in an expression that don't resolve against `known`. Unparsable text reports itself. */
export function unknownIdentifiers(expr: string, known: Set<string>): string[] {
  let names: Set<string>;
  try {
    names = namesIn(parseExpr(expr));
  } catch (e) {
    return [e instanceof ScriptError ? e.message : 'unreadable expression'];
  }
  const out: string[] = [];
  for (const id of names) {
    const root = id.split('.')[0];
    if (PREDICATES.some((p) => p.name === root)) continue;
    if (known.has(id) || known.has(root)) continue;
    out.push(id);
  }
  return out;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

let seq = 0;
export function uid(prefix: string): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}`;
}

/** Build an item from its def's defaults plus any overrides. */
export function item(type: string, params: Record<string, ParamValue> = {}): ContractItem {
  const def = itemDef(type);
  const base: Record<string, ParamValue> = {};
  for (const s of def?.slots ?? []) base[s.key] = s.default;
  if (def?.section === 'goal') for (const s of GOAL_COMMON) base[s.key] = s.default;
  return { id: uid('i'), type, params: { ...base, ...params } };
}

export function behavior(name: string, trigger: Trigger, parts: Partial<Omit<Behavior, 'id' | 'name' | 'trigger'>> = {}): Behavior {
  return { id: uid('b'), name, trigger, intent: '', rules: [], checks: [], goals: [], status: 'unshipped', ...parts };
}

export function cloneBehavior(b: Behavior, patch: Partial<Behavior> = {}): Behavior {
  const re = (xs: ContractItem[]) => xs.map((x) => ({ ...x, id: uid('i'), params: { ...x.params } }));
  return { ...b, id: uid('b'), rules: re(b.rules), checks: re(b.checks), goals: re(b.goals), status: 'unshipped', score: undefined, ...patch };
}

/** All values of one rule type across a behavior, flattened (e.g. every written field). */
/**
 * Hash of everything that defines a behavior's contract (ids, status and score
 * excluded). Shipped code carries the hash it was written for; the kernel
 * compares it with this at load (`outdated`), and the lockfile with it to
 * decide what Ship has to do.
 */
export function contractHash(b: Behavior): string {
  const items = (xs: ContractItem[]) => xs.map((x) => ({ type: x.type, params: x.params }));
  return hash(canonicalJson({ name: b.name, trigger: b.trigger, intent: b.intent.trim(), rules: items(b.rules), checks: items(b.checks), goals: items(b.goals) }));
}

export function ruleList(b: Behavior, type: 'reads' | 'writes' | 'emits'): string[] {
  const key = type === 'reads' ? 'targets' : type === 'writes' ? 'fields' : 'events';
  return b.rules.filter((r) => r.type === type).flatMap((r) => (r.params[key] as string[]) ?? []);
}

export function triggerLabel(t: Trigger): string {
  switch (t.kind) {
    case 'tick':
      return 'every tick';
    case 'event':
      return t.event ? `on ${t.event}` : 'on event…';
    case 'touch':
      return `on touch ${t.target}`;
    case 'every':
      return `every ${t.seconds}s`;
    case 'enter':
      return 'on enter stage';
  }
}

// ── Templates for "Add behavior" ─────────────────────────────────────────────

export interface BehaviorTemplate {
  id: string;
  label: string;
  description: string;
  make: () => Behavior;
}

export const TEMPLATES: BehaviorTemplate[] = [
  {
    id: 'blank',
    label: 'Blank',
    description: 'An empty contract. Write the rules yourself.',
    make: () => behavior('NewBehavior', { kind: 'tick' }),
  },
  {
    id: 'hop',
    label: 'Hop',
    description: 'Jump straight up on a timer while grounded.',
    make: () =>
      behavior('Hop', { kind: 'every', seconds: 1.5 }, {
        intent: 'Hop straight up whenever grounded, like a bouncing slime.',
        rules: [item('writes', { fields: ['velocity.y'] }), item('clamp', { field: 'velocity.y', min: '-12', max: '0' })],
        checks: [item('always', { expr: 'velocity.y is at least -12' })],
        goals: [item('airtime', { min: 0.4, max: 0.7, scenario: 'idle' })],
      }),
  },
  {
    id: 'chase',
    label: 'Chase',
    description: 'Move toward the player when nearby.',
    make: () =>
      behavior('Chase', { kind: 'tick' }, {
        intent: 'Walk toward the player when they are within 8 tiles; otherwise stand still.',
        rules: [item('reads', { targets: ['Player', 'Tiles'] }), item('writes', { fields: ['velocity.x', 'facing'] }), item('clamp', { field: 'velocity.x', min: '-speed', max: 'speed' })],
        checks: [item('always', { expr: 'not stuck' })],
        goals: [item('distance_to', { max: 2, target: 'Player', scenario: 'chase' })],
      }),
  },
  {
    id: 'flee',
    label: 'Flee',
    description: 'Keep away from the player.',
    make: () =>
      behavior('Flee', { kind: 'tick' }, {
        intent: 'Run away from the player, turning at walls instead of getting stuck.',
        rules: [item('reads', { targets: ['Player', 'Tiles'] }), item('writes', { fields: ['velocity.x', 'facing'] }), item('clamp', { field: 'velocity.x', min: '-speed', max: 'speed' })],
        goals: [item('distance_from', { min: 4, target: 'Player', scenario: 'chase' })],
      }),
  },
  {
    id: 'animate',
    label: 'Animate',
    description: 'Pick an animation clip from motion.',
    make: () =>
      behavior('Animate', { kind: 'tick' }, {
        intent: 'Play idle when still and walk or run when moving; jump and fall clips while airborne if the sheet has them.',
        rules: [item('writes', { fields: ['animation'] })],
        checks: [item('always', { expr: 'animation is in clips' })],
      }),
  },
  {
    id: 'pulse',
    label: 'Pulse',
    description: 'Gently grow and shrink. Visual only.',
    make: () =>
      behavior('Pulse', { kind: 'tick' }, {
        intent: 'Breathe: scale smoothly between 0.9 and 1.1 about once per second.',
        rules: [item('writes', { fields: ['scale'] }), item('clamp', { field: 'scale.x', min: '0.9', max: '1.1' }), item('budget', { ops: 200 })],
      }),
  },
];
