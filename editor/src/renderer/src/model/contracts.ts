// Behaviors and their contracts.
//
// A Behavior is what used to be a hard-coded "action": a trigger, an optional
// intent, and a contract made of three sections:
//   rules        boundaries that are impossible to break (enforced by the engine)
//   checkpoints  state that must hold at given moments (verified in simulation)
//   goals        objectives to aim for (currently unscored)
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
  /** Legacy sample metadata. Ship does not compute goal scores. */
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
  /** Class names (`spawns Arrow, Coin`). */
  | 'classList'
  /** Who an event goes to (`sends Open to its door`): `self`, `touched`, `sender`, `field:<ref>`, `class:<Class>`. */
  | 'recipient'
  | 'expr'
  /** A new name this item introduces (`remember prev_health as health`). */
  | 'name'
  | 'number'
  | 'text'
  | 'bool'
  | 'scenario';

export interface SlotDef {
  key: string;
  type: SlotType;
  default: ParamValue;
  /** Shown after the value. `singular|plural` picks by the value (`time|times`). */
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
  /** Older or looser wordings the script parser also accepts (printed as `template`). */
  aliases?: string[];
  /** Family heading in the "+ add" list (RULE_GROUPS for rules). */
  group?: string;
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
//
// Every rule is a limit, never a promise: the kernel can stop a behavior from
// doing something, but it can't make it do something. (To make it run more,
// change its trigger; to require that something happens, add a checkpoint.)
// They come in four families, each answering one question about the behavior:
export const RULE_GROUPS = ['What it can touch', 'When it can run', 'Which values it can set', 'How much work it can do'] as const;
const [TOUCH, WHEN, VALUES, WORK] = RULE_GROUPS;

[
  // ── What it can touch ──
  { group: TOUCH, type: 'reads', label: 'Reads', description: 'What this behavior may look at. Anything else is invisible to it.', template: 'reads {targets}', slots: [{ key: 'targets', type: 'targetList', default: [] }] },
  { group: TOUCH, type: 'writes', label: 'Writes', description: 'Fields this behavior owns. Each field has exactly one writer.', template: 'writes {fields}', slots: [{ key: 'fields', type: 'fieldList', default: [] }] },
  { group: TOUCH, type: 'emits', label: 'Emits', description: 'Events this behavior may send for others to react to.', template: 'emits {events}', slots: [{ key: 'events', type: 'eventList', default: [] }] },
  {
    group: TOUCH,
    type: 'sends',
    label: 'Sends to',
    description: 'Events this behavior sends to someone in particular: itself, what it touched, whoever sent the event it reacts to, the node one of its reference fields points at (picked per instance in the Inspector), or every node of a class. They can go nowhere else, and one sent to no one goes there.',
    template: 'sends {events} to {to}',
    slots: [
      { key: 'events', type: 'eventList', default: [] },
      { key: 'to', type: 'recipient', default: 'touched' },
    ],
  },
  {
    group: TOUCH,
    type: 'wraps',
    label: 'Wraps',
    description: 'Subclasses this behavior may ask a node to become for a while, with a `Wrap` request (`class`, `seconds`): a Player that touches a Fire Flower wraps itself in FirePlayer. The node must be an instance of a class they extend.',
    template: 'wraps into {classes}',
    slots: [{ key: 'classes', type: 'classList', default: [] }],
  },
  {
    group: TOUCH,
    type: 'spawns',
    label: 'Spawns',
    description: 'Classes this behavior may bring into the game (projectiles, loot, enemies), and how many of each can be out at once.',
    template: 'spawns {classes}, up to {max} at a time',
    aliases: ['spawns {classes} up to {max} at a time'],
    slots: [
      { key: 'classes', type: 'classList', default: [] },
      { key: 'max', type: 'number', default: 4 },
    ],
  },

  // ── When it can run ──
  {
    group: WHEN,
    type: 'cooldown',
    label: 'Cooldown',
    description: 'After it runs, the trigger is ignored until this much time has passed. A sword that can only swing so fast.',
    template: 'waits at least {seconds} between runs',
    aliases: ['runs at most once every {seconds}'],
    slots: [{ key: 'seconds', type: 'number', default: 1, unit: 's' }],
  },
  {
    group: WHEN,
    type: 'delay',
    label: 'Start delay',
    description: 'Ignores its trigger for this long after the node appears (the stage starts, or it is spawned). An arrow that can\'t hit its archer, an enemy that waits before attacking.',
    template: 'waits {seconds} after appearing before it first runs',
    slots: [{ key: 'seconds', type: 'number', default: 0.5, unit: 's' }],
  },
  {
    group: WHEN,
    type: 'limit',
    label: 'Run limit',
    description: 'Stops for good after running this many times. A chest that opens once, a greeting said once. A spawned copy starts its count fresh.',
    template: 'runs at most {times}',
    aliases: ['runs at most once', 'runs only once'],
    slots: [{ key: 'times', type: 'number', default: 1, unit: 'time|times' }],
  },
  {
    group: WHEN,
    type: 'unpausable',
    label: 'Runs while paused',
    description: 'Keeps running when the Game is paused (Time Scale 0): for menus, dialogue and shops. Everything else waits.',
    template: 'keeps running while the game is paused',
    slots: [],
  },

  // ── Which values it can set ──
  {
    group: VALUES,
    type: 'clamp',
    label: 'Range',
    description: 'Whatever the behavior writes, the engine keeps the field inside this range.',
    template: 'keeps {field} between {min} and {max}',
    slots: [
      { key: 'field', type: 'writableField', default: '' },
      { key: 'min', type: 'expr', default: '0' },
      { key: 'max', type: 'expr', default: '1' },
    ],
  },
  {
    group: VALUES,
    type: 'floor',
    label: 'Minimum',
    description: 'Whatever the behavior writes, the engine never lets the field go below this.',
    template: 'keeps {field} no lower than {min}',
    slots: [
      { key: 'field', type: 'writableField', default: '' },
      { key: 'min', type: 'expr', default: '0' },
    ],
  },
  {
    group: VALUES,
    type: 'ceiling',
    label: 'Maximum',
    description: 'Whatever the behavior writes, the engine never lets the field go above this.',
    template: 'keeps {field} no higher than {max}',
    slots: [
      { key: 'field', type: 'writableField', default: '' },
      { key: 'max', type: 'expr', default: '1' },
    ],
  },
  {
    group: VALUES,
    type: 'rate',
    label: 'Rate of change',
    description: 'The field can change by at most this much per second, however the behavior writes it: smooth acceleration, no teleporting, a health bar that drains instead of jumping.',
    template: 'changes {field} by at most {amount} per second',
    slots: [
      { key: 'field', type: 'writableField', default: '' },
      { key: 'amount', type: 'expr', default: '10' },
    ],
  },

  // ── How much work it can do ──
  {
    group: WORK,
    type: 'budget',
    label: 'Work budget',
    description: 'Caps the calls into the behavior API (each ctx, me, out or other-node call is one operation) each time it runs. Going over is a fault: that run changes nothing.',
    template: 'uses at most {ops} each run',
    aliases: ['uses at most {ops} ops per tick'],
    slots: [{ key: 'ops', type: 'number', default: 5000, unit: 'operation|operations' }],
  },
].forEach((d) => registerItem({ ...d, section: 'rule' } as ItemDef));

/** Rules that bound a field's value: the field must be one this behavior writes. */
export const VALUE_RULES = ['clamp', 'floor', 'ceiling', 'rate'];

/**
 * Where a new item goes: after the last item of its own family (or an earlier
 * one), so a contract always reads in registry order: touch, when, values, work.
 */
export function insertItem(items: ContractItem[], it: ContractItem): ContractItem[] {
  const order = [...ITEM_DEFS.keys()];
  const rank = (x: ContractItem) => order.indexOf(x.type);
  const at = items.findIndex((x) => rank(x) > rank(it));
  return at < 0 ? [...items, it] : [...items.slice(0, at), it, ...items.slice(at)];
}

/** A slot's unit for a value: `time|times` reads "1 time", "3 times". */
export function unitFor(slot: SlotDef, value: unknown): string {
  if (!slot.unit) return '';
  const [one, many] = slot.unit.split('|');
  return many !== undefined && Number(value) !== 1 ? many : one;
}

// Checkpoints: state that must hold. Verified in simulation; failure rejects the code.
[
  {
    type: 'remember',
    label: 'Remember',
    description: 'Note a value just before it runs, to compare after: `remember prev_health as health`, then `after running, health is prev_health + 1`.',
    template: 'before running, remember {name} as {expr}',
    slots: [
      { key: 'name', type: 'name', default: '', placeholder: 'prev_health' },
      { key: 'expr', type: 'expr', default: '', placeholder: 'health' },
    ],
  },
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
  { name: 'classes', description: 'this node’s classes right now, most derived first (`"BigPlayer" is in classes`); a wrapped node includes its form' },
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

/** A rule's list. `emits` includes the events of `sends … to …` rules: those are emitted too, to someone in particular. */
/** Names a behavior's `remember` checkpoints introduce, for its `after running` checkpoints. */
export function rememberedNames(b: Pick<Behavior, 'checks'>): string[] {
  return b.checks.filter((c) => c.type === 'remember').map((c) => String(c.params.name ?? '').trim()).filter(Boolean);
}

export function ruleList(b: Behavior, type: 'reads' | 'writes' | 'emits' | 'spawns' | 'wraps'): string[] {
  const key = type === 'reads' ? 'targets' : type === 'writes' ? 'fields' : type === 'spawns' || type === 'wraps' ? 'classes' : 'events';
  const types = type === 'emits' ? ['emits', 'sends'] : [type];
  return [...new Set(b.rules.filter((r) => types.includes(r.type)).flatMap((r) => (r.params[key] as string[]) ?? []))];
}

/** `sends E to R` rules as (event, recipient) pairs, for events no plain `emits` rule frees. */
export function sendList(b: Behavior): { event: string; to: string }[] {
  const free = new Set(b.rules.filter((r) => r.type === 'emits').flatMap((r) => (r.params.events as string[]) ?? []));
  return b.rules
    .filter((r) => r.type === 'sends')
    .flatMap((r) => ((r.params.events as string[]) ?? []).filter((e) => !free.has(e)).map((event) => ({ event, to: String(r.params.to ?? 'touched') })));
}

/** How a recipient reads in a sentence: `itself`, `the touched node`, `its door`, `any Door`. */
export function recipientLabel(to: string): string {
  if (to === 'self') return 'itself';
  if (to === 'touched') return 'the touched node';
  if (to === 'sender') return 'the sender';
  if (to.startsWith('field:')) return `its ${to.slice(6)}`;
  if (to.startsWith('class:')) return `any ${to.slice(6)}`;
  return to;
}

/** The inverse of `recipientLabel`; null if it isn't one. */
export function parseRecipient(text: string): string | null {
  const s = text.trim().replace(/\s+/g, ' ');
  if (/^(itself|self)$/i.test(s)) return 'self';
  if (/^(the )?touched( node)?$/i.test(s)) return 'touched';
  if (/^(the )?sender$/i.test(s)) return 'sender';
  let m = /^its ([A-Za-z_]\w*)$/i.exec(s);
  if (m) return `field:${m[1]}`;
  m = /^(any|every) ([A-Za-z_]\w*)$/i.exec(s);
  if (m) return `class:${m[2]}`;
  return null;
}

/** `spawns` rules as class → how many can be out at once (the largest if a class is named twice). */
export function spawnList(b: Behavior): { class: string; max: number }[] {
  const out = new Map<string, number>();
  for (const r of b.rules.filter((r) => r.type === 'spawns'))
    for (const c of (r.params.classes as string[]) ?? []) out.set(c, Math.max(out.get(c) ?? 0, Math.max(1, Math.min(32, Math.round(Number(r.params.max ?? 4))))));
  return [...out].map(([c, max]) => ({ class: c, max }));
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
