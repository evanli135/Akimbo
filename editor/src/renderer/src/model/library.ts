// The node library: everything Akimbo ships, grouped into packs.
//
// THREE LAYERS
//   Library   (this file + kinds.ts BUILTINS): system default classes. Read-only,
//             identical in every project. Growing over time (projectiles,
//             effects, text boxes, …), so most projects only want a few.
//   Classes   (Project.registered + Project.classes): what this project uses.
//             Registering a library class copies it into the project, where the
//             developer can change its defaults, fields and behaviors; their own
//             subclasses live here too. Only registered classes appear in the
//             Classes view, the deploy menu and every class picker.
//   Instances (Stage.nodes): deployments of registered classes.

import { behavior, item, type Behavior } from './contracts';
import { POP_FIELDS, popBehaviors } from './pop';
import type { NodeKindDef } from './types';

export type PackId = 'core' | 'world' | 'blocks' | 'characters' | 'bestiary' | 'combat' | 'logic' | 'possessions' | 'effects' | 'ui' | 'system';

export const PACKS: { id: PackId; label: string; note: string }[] = [
  { id: 'core', label: 'Core', note: 'always registered' },
  { id: 'world', label: 'World', note: 'cameras, maps, images' },
  { id: 'blocks', label: 'Blocks', note: 'tiles with special properties' },
  { id: 'characters', label: 'Characters', note: 'bodies that move and fight' },
  { id: 'bestiary', label: 'Bestiary', note: 'ready-made enemies' },
  { id: 'combat', label: 'Combat', note: 'things that hurt' },
  { id: 'logic', label: 'Logic', note: 'pickups, triggers, flow' },
  { id: 'possessions', label: 'Possessions', note: 'items, inventory, power-ups, weapons' },
  { id: 'effects', label: 'Effects', note: 'particles and sound' },
  { id: 'ui', label: 'Interface', note: 'on-screen text' },
  { id: 'system', label: 'System', note: 'game-wide state: score, lives, saves' },
];

/** Classes every project has; they can't be removed. */
export const CORE = ['Stage', 'Node2D', 'Directory', 'Keyboard', 'Mouse'];

/** What a project made before the library existed has registered: every class Akimbo had then. */
export const LEGACY_REGISTERED = ['Node2D', 'Stage', 'Camera', 'Tilemap', 'Sprite', 'Body', 'Player', 'Enemy', 'Collectible', 'Goal', 'Area', 'Keyboard', 'Mouse'];

/** Pack of each original built-in (the new ones carry `pack` themselves). */
export const BUILTIN_PACK: Record<string, PackId> = {
  Node2D: 'core',
  Directory: 'core',
  Stage: 'core',
  Keyboard: 'core',
  Mouse: 'core',
  Input: 'core',
  Visual: 'world',
  Terrain: 'blocks',
  Effect: 'effects',
  Logic: 'logic',
  Camera: 'world',
  Tilemap: 'blocks',
  Sprite: 'world',
  Body: 'characters',
  Player: 'characters',
  Enemy: 'characters',
  Collectible: 'logic',
  Goal: 'logic',
  Area: 'logic',
};

// ── Library classes beyond the originals ────────────────────────────────────
// The kernel runs these from their chain (a Body is a Body), their fields and
// their contracts. `preview` marks the ones the kernel doesn't draw or run yet.

const Goblin: NodeKindDef = {
  kind: 'Goblin',
  label: 'Goblin',
  category: 'body',
  icon: 'goblin',
  glyph: 'goblinHead',
  extends: 'Enemy',
  pack: 'bestiary',
  description: 'Quick, fragile patroller. Dies to one stomp.',
  fields: [],
  defaults: { speed: 3, health: 1 },
  behaviors: [],
};

const Skeleton: NodeKindDef = {
  kind: 'Skeleton',
  label: 'Skeleton',
  category: 'body',
  icon: 'skeleton',
  glyph: 'skull',
  extends: 'Enemy',
  pack: 'bestiary',
  description: 'Slow and sturdy. Takes three hits; can’t be stomped.',
  fields: [],
  defaults: { speed: 1.2, health: 3, stompable: false, contact_damage: 1 },
  behaviors: [],
};

const Bat: NodeKindDef = {
  kind: 'Bat',
  label: 'Bat',
  category: 'body',
  icon: 'bat',
  glyph: 'batWings',
  extends: 'Enemy',
  pack: 'bestiary',
  description: 'Flies its patrol, ignoring gravity.',
  fields: [],
  defaults: { gravity_scale: 0, speed: 2.5, size: { x: 0.8, y: 0.6 } },
  behaviors: [],
};

const Ghost: NodeKindDef = {
  kind: 'Ghost',
  label: 'Ghost',
  category: 'body',
  icon: 'ghost',
  glyph: 'ghostSheet',
  extends: 'Enemy',
  pack: 'bestiary',
  description: 'Drifts through walls. Only attacks hurt it.',
  fields: [],
  defaults: { gravity_scale: 0, collides: false, stompable: false, speed: 1 },
  behaviors: [],
};

const Projectile: NodeKindDef = {
  kind: 'Projectile',
  label: 'Projectile',
  category: 'body',
  icon: 'arrow',
  glyph: 'projectile',
  extends: 'Body',
  pack: 'combat',
  description: 'Flies in a straight line and hurts the first body of another team it touches.',
  fields: [
    { key: 'speed', label: 'Speed', type: 'float', default: 12, unit: 'tiles/s', min: 0, max: 60, step: 0.5, hint: 'Flight speed.', group: 'Flight' },
    { key: 'lifetime', label: 'Lifetime', type: 'float', default: 2, unit: 's', min: 0.05, max: 20, step: 0.05, hint: 'Seconds before it disappears on its own.', group: 'Flight' },
    { key: 'pierce', label: 'Pierce', type: 'uint', default: 0, min: 0, max: 9, hint: 'Bodies it passes through before it’s spent.', group: 'Flight' },
  ],
  defaults: { gravity_scale: 0, size: { x: 0.5, y: 0.2 }, contact_damage: 1, team: 'Enemy', on_death: 'Disappear' },
  behaviors: [],
};

const Hazard: NodeKindDef = {
  kind: 'Hazard',
  label: 'Hazard',
  category: 'body',
  icon: 'hazard',
  glyph: 'hazard',
  extends: 'Body',
  pack: 'combat',
  description: 'Spikes, lava, saws: a still body that hurts the player on touch.',
  fields: [],
  defaults: { gravity_scale: 0, contact_damage: 1, team: 'Enemy', health: 99, size: { x: 1, y: 0.5 } },
  behaviors: [],
};

const Checkpoint: NodeKindDef = {
  kind: 'Checkpoint',
  noArt: true,
  label: 'Checkpoint',
  category: 'logic',
  icon: 'checkpoint',
  glyph: 'checkpoint',
  extends: 'Area',
  pack: 'logic',
  description: 'Touch it and the player respawns here instead of at the start (when the Player\'s On Death is Respawn).',
  fields: [{ key: 'reached', label: 'Reached', type: 'bool', default: false, hint: 'The player has touched it. It becomes the respawn point.', group: 'Checkpoint' }],
  defaults: { size: { x: 1, y: 2 }, event: 'CheckpointReached' },
  behaviors: [],
};

const Spawner: NodeKindDef = {
  kind: 'Spawner',
  label: 'Spawner',
  category: 'logic',
  icon: 'spawner',
  glyph: 'spawner',
  extends: 'Logic',
  pack: 'logic',
  preview: true,
  description: 'Deploys copies of a node on a timer, up to a limit.',
  fields: [
    { key: 'template', label: 'Template', type: 'nodeRef', default: '', hint: 'The node it copies each time it spawns.', group: 'Spawn' },
    { key: 'interval', label: 'Interval', type: 'float', default: 3, unit: 's', min: 0.1, max: 60, step: 0.1, hint: 'Seconds between spawns.', group: 'Spawn' },
    { key: 'limit', label: 'Alive At Once', type: 'uint', default: 3, min: 1, max: 64, hint: 'Most copies alive at once. It waits while the limit is reached.', group: 'Spawn' },
  ],
  behaviors: [],
};

const MovingPlatform: NodeKindDef = {
  kind: 'MovingPlatform',
  label: 'Moving Platform',
  category: 'body',
  icon: 'platform',
  glyph: 'platform',
  extends: 'Body',
  pack: 'world',
  preview: true,
  description: 'A solid ledge that travels between two points and carries whatever stands on it.',
  fields: [
    { key: 'travel', label: 'Travel', type: 'vec2', default: { x: 4, y: 0 }, unit: 'tiles', step: 0.5, hint: 'How far it moves from its start before turning back.', group: 'Path' },
    { key: 'period', label: 'Round Trip', type: 'float', default: 4, unit: 's', min: 0.2, max: 60, step: 0.1, hint: 'Seconds for one full trip out and back.', group: 'Path' },
  ],
  // Its `travel` puts it on a path; `platform` lets bodies ride it (engine caps.rs).
  defaults: { gravity_scale: 0, size: { x: 3, y: 0.5 }, platform: true },
  behaviors: [],
};

const Particles: NodeKindDef = {
  kind: 'Particles',
  label: 'Particles',
  category: 'effect',
  icon: 'particles',
  glyph: 'particles',
  extends: 'Effect',
  pack: 'effects',
  preview: true,
  description: 'Sparks, dust, smoke: many small sprites with a lifetime.',
  fields: [
    { key: 'rate', label: 'Rate', type: 'float', default: 20, unit: '/s', min: 0, max: 500, step: 1, hint: 'Particles per second.', group: 'Emission' },
    { key: 'lifetime', label: 'Lifetime', type: 'float', default: 0.6, unit: 's', min: 0.05, max: 10, step: 0.05, hint: 'Seconds each particle lives.', group: 'Emission' },
    { key: 'spread', label: 'Spread', type: 'float', default: 45, unit: '°', min: 0, max: 360, step: 1, hint: 'Cone the particles fly out in, in degrees.', group: 'Emission' },
    { key: 'color', label: 'Color', type: 'color', default: '#f2b84b', hint: 'Particle color.', group: 'Look' },
    { key: 'burst', label: 'One Burst', type: 'bool', default: false, hint: 'Emit everything at once, then stop.', group: 'Emission' },
  ],
  behaviors: [],
};

const SoundEmitter: NodeKindDef = {
  kind: 'SoundEmitter',
  label: 'Sound',
  category: 'effect',
  icon: 'sound',
  glyph: 'sound',
  extends: 'Effect',
  pack: 'effects',
  preview: true,
  description: 'Plays a sound when an event fires, quieter the further away it is.',
  fields: [
    { key: 'clip', label: 'Clip', type: 'asset', default: '', assetType: 'audio', hint: 'The sound it plays.', group: 'Sound' },
    { key: 'volume', label: 'Volume', type: 'float', default: 1, min: 0, max: 1, step: 0.05, hint: 'Loudness, 0 to 1.', group: 'Sound' },
    { key: 'range', label: 'Range', type: 'float', default: 12, unit: 'tiles', min: 0, max: 100, step: 0.5, hint: 'Distance at which it fades to silence.', group: 'Sound' },
  ],
  behaviors: [],
};

const TextBox: NodeKindDef = {
  kind: 'TextBox',
  noArt: true,
  label: 'Text Box',
  category: 'visual',
  icon: 'text',
  glyph: 'text',
  extends: 'Visual',
  pack: 'ui',
  description:
    'Text in the world (a sign, a speech bubble) or pinned to the screen (a HUD, a dialogue box). Behaviors change what it says by writing `text`, and show or hide it with `visible`. Any class can show text the same way: give it a `text` field.',
  fields: [
    { key: 'text', label: 'Text', type: 'text', default: 'Hello!', hint: 'What it says. A new line starts with \\n.', group: 'Text' },
    { key: 'on_screen', label: 'Pinned To Screen', type: 'bool', default: false, hint: 'Off: it sits in the world at its position. On: its position is in screen tiles from the top-left (the screen is 20 × 11 tiles).', group: 'Text' },
    { key: 'text_color', label: 'Color', type: 'color', default: '#ffffff', hint: 'Text color.', group: 'Text' },
    { key: 'text_size', label: 'Size', type: 'uint', default: 1, min: 1, max: 8, unit: '×', hint: '1 = one font pixel per art pixel.', group: 'Text' },
    { key: 'text_align', label: 'Align', type: 'enum', default: 'Center', options: ['Left', 'Center', 'Right'], hint: 'Text alignment within the box.', group: 'Text' },
    { key: 'text_width', label: 'Wrap Width', type: 'float', default: 0, min: 0, max: 40, step: 0.5, unit: 'tiles', hint: 'Lines wrap at this width. 0 = never wrap.', group: 'Text' },
    { key: 'panel', label: 'Panel Color', type: 'color', default: '#0d1030', hint: 'A box behind the text.', group: 'Panel' },
    { key: 'panel_opacity', label: 'Panel Opacity', type: 'float', default: 0, min: 0, max: 1, step: 0.05, hint: '0 = no panel.', group: 'Panel' },
  ],
  behaviors: [],
};

// ── Blocks: tile types painted into a Tilemap (or placed alone as a node) ──
// The kernel reads these fields per cell (ENGINE.md, "Blocks").

const Block: NodeKindDef = {
  kind: 'Block',
  label: 'Block',
  category: 'block',
  icon: 'tile_dirt',
  glyph: 'blockBase',
  extends: 'Terrain',
  abstract: true,
  pack: 'blocks',
  description: 'A tile type you paint into a Tilemap; each painted cell is an instance. Edit one cell, the whole class, or make a new type. Fields you add are readable from the block underfoot (`reads Tiles`).',
  fields: [
    { key: 'collision', label: 'Collision', type: 'enum', default: 'Solid', options: ['Solid', 'One-Way', 'Passable'], hint: 'One-Way: land on it from above, jump up through it.', group: 'Block' },
    { key: 'friction', label: 'Traction', type: 'float', default: 1, min: 0, max: 1, step: 0.01, hint: '1 = normal ground; near 0 = ice (slow to start, slow to stop).', group: 'Block' },
    { key: 'bounce', label: 'Bounce', type: 'float', default: 0, unit: 'tiles', min: 0, max: 20, step: 0.25, hint: 'Launches whatever lands on it this high. 0 = none.', group: 'Block' },
    { key: 'damage', label: 'Damage', type: 'uint', default: 0, min: 0, max: 99, hint: 'Hurts any body on a team that touches it.', group: 'Block' },
    { key: 'breakable', label: 'Breakable', type: 'bool', default: false, hint: 'Breaks when hit from below by a body that Breaks Blocks (the Player). Anyone else just bonks it.', group: 'When hit from below' },
    { key: 'drops', label: 'Drops', type: 'classRef', default: '', refKind: 'Collectible|Possession', hint: 'What pops out on top when the player hits it from below: a pickup, item, power-up or weapon.', group: 'When hit from below' },
    { key: 'drop_count', label: 'Drop Count', type: 'uint', default: 1, min: 1, max: 20, hint: 'How many pickups pop out when it’s hit.', group: 'When hit from below' },
    { key: 'becomes', label: 'Becomes', type: 'classRef', default: '', refKind: 'Block', hint: 'What it turns into once used up.', group: 'When hit from below' },
  ],
  events: [
    { name: 'Bumped', description: 'A body hit a block from below (source: that body; sent to everyone). On the body itself: `runs when Bumped, only if event.from_me`.', data: [{ key: 'x', type: 'number' }, { key: 'y', type: 'number' }, { key: 'block', type: 'text' }] },
    { name: 'Broken', description: 'A body that breaks blocks broke one (source: that body; sent to everyone).', data: [{ key: 'x', type: 'number' }, { key: 'y', type: 'number' }, { key: 'block', type: 'text' }] },
  ],
  behaviors: [],
};

const block = (kind: string, label: string, icon: NodeKindDef['icon'], glyph: string, description: string, defaults: NodeKindDef['defaults'] = {}, extra: Partial<NodeKindDef> = {}): NodeKindDef => ({
  kind,
  label,
  category: 'block',
  icon,
  glyph,
  extends: 'Block',
  pack: 'blocks',
  description,
  fields: [],
  defaults,
  behaviors: [],
  ...extra,
});

const Ground = block('Ground', 'Ground', 'tile_dirt', 'blockGround', 'Plain solid terrain, drawn in the tilemap’s style (meadow or cave).');
const Ice = block('Ice', 'Ice', 'block_ice', 'blockIce', 'Slippery: slow to get going and slow to stop.', { friction: 0.08 });
const Spike = block('Spike', 'Spike', 'block_spike', 'blockSpike', 'Hurts anything on a team that touches it.', { damage: 1 });
const TreasureBlock = block('TreasureBlock', 'Treasure Block', 'block_treasure', 'blockTreasure', 'Hit it from below and a pickup pops out; then it’s spent.', { drops: 'Collectible', becomes: 'SpentBlock' }, { requires: ['SpentBlock', 'Collectible'] });
const SpentBlock = block('SpentBlock', 'Spent Block', 'block_spent', 'blockSpent', 'A used-up treasure block. Solid, nothing left inside.');
const Brick = block('Brick', 'Brick', 'block_brick', 'blockBrick', 'Breaks when a body that Breaks Blocks hits it from below.', { breakable: true });
const Spring = block('Spring', 'Spring', 'block_spring', 'blockSpring', 'Launches whatever lands on it.', { bounce: 4 });
const Ledge = block('Ledge', 'Ledge', 'block_ledge', 'blockLedge', 'Stand on it from above; jump up through it from below.', { collision: 'One-Way' });
const LockBlock = block('LockBlock', 'Lock Block', 'block_lock', 'key', 'Solid until the player touches it holding a Key that opens its lock; then it vanishes.', {}, {
  fields: [{ key: 'lock', label: 'Lock', type: 'text', default: 'Gold', hint: 'A Key whose Opens matches this opens it.', group: 'Lock' }],
});

export const BLOCK_KINDS: NodeKindDef[] = [Block, Ground, Ice, Spike, TreasureBlock, SpentBlock, Brick, Spring, Ledge, LockBlock];

// ── Possessions: things a body can own, carry, use or wield ─────────────────
// The kernel runs them (possession.rs), like combat: configured by fields, no
// behavior or agent needed. A player picks one up by touching it.

const Possession: NodeKindDef = {
  kind: 'Possession',
  label: 'Possession',
  category: 'possession',
  icon: 'chest',
  glyph: 'chest',
  extends: 'Node2D',
  abstract: true,
  pack: 'possessions',
  description: 'Things a body can own: items it carries, its inventory, power-ups and weapons.',
  fields: [
    { key: 'owner', label: 'Owner', type: 'nodeRef', default: '', hint: 'Who holds it. Empty = lying in the world, waiting to be picked up.', group: 'Ownership' },
    { key: 'pickup_radius', label: 'Pickup Radius', type: 'float', default: 0.5, unit: 'tiles', min: 0.05, max: 4, step: 0.05, hint: 'How close a body must be to pick it up.', group: 'Ownership' },    ...POP_FIELDS,
  ],
  events: [{ name: 'PickedUp', description: 'A body picked it up (source: the body; target: this).' }],
  kernelWrites: ['owner', 'visible'],
  behaviors: [],
};

const Inventory: NodeKindDef = {
  kind: 'Inventory',
  noArt: true,
  label: 'Inventory',
  category: 'possession',
  icon: 'chest',
  glyph: 'backpack',
  extends: 'Possession',
  pack: 'possessions',
  description: 'Slots that hold items. Put one under a body: items it touches go here.',
  fields: [
    { key: 'slots', label: 'Slots', type: 'uint', default: 8, min: 1, max: 64, hint: 'How many items it can hold.', group: 'Inventory' },
    { key: 'drop_on_death', label: 'Drop On Death', type: 'bool', default: false, hint: 'When its holder dies, the items fall where they died.', group: 'Inventory' },
  ],
  events: [
    { name: 'ItemAdded', description: 'An item went into a slot.', data: [{ key: 'item', type: 'text' }, { key: 'slot', type: 'number' }] },
    { name: 'ItemRemoved', description: 'An item left its slot (used, dropped or spent).', data: [{ key: 'item', type: 'text' }, { key: 'slot', type: 'number' }] },
    { name: 'InventoryFull', description: 'Something was picked up with no free slot.' },
  ],
  behaviors: [],
};

const Item: NodeKindDef = {
  kind: 'Item',
  label: 'Item',
  category: 'possession',
  icon: 'gem',
  glyph: 'gem',
  extends: 'Possession',
  pack: 'possessions',
  description: 'Something you pick up and carry in an Inventory, and maybe use.',
  fields: [
    { key: 'stack', label: 'Stack Size', type: 'uint', default: 1, min: 1, max: 999, hint: 'How many share one slot.', group: 'Item' },
    { key: 'usable', label: 'Usable', type: 'bool', default: false, hint: 'Can be used from the inventory.', group: 'Item' },
    { key: 'consumed', label: 'Used Up On Use', type: 'bool', default: true, hint: 'Disappears after one use.', group: 'Item' },
  ],
  events: [{ name: 'Used', description: 'Its holder used it.' }],
  defaults: {},
  behaviors: [],
};

const Key: NodeKindDef = {
  kind: 'Key',
  label: 'Key',
  category: 'possession',
  icon: 'key',
  glyph: 'key',
  extends: 'Item',
  pack: 'possessions',
  description: 'Opens Lock Blocks that share its name when its holder touches one.',
  fields: [{ key: 'opens', label: 'Opens', type: 'text', default: 'Gold', hint: 'Lock Blocks with this Lock open for it.', group: 'Key' }],
  events: [{ name: 'Unlocked', description: 'Its holder opened a Lock Block (source: the holder; target: the tilemap).', data: [{ key: 'x', type: 'number' }, { key: 'y', type: 'number' }, { key: 'block', type: 'text' }] }],
  defaults: { usable: true },
  behaviors: [],
};

const Potion: NodeKindDef = {
  kind: 'Potion',
  label: 'Potion',
  category: 'possession',
  icon: 'potion',
  glyph: 'potion',
  extends: 'Item',
  pack: 'possessions',
  description: 'Drunk as soon as its holder is hurt: gives health back.',
  fields: [{ key: 'heals', label: 'Heals', type: 'uint', default: 1, min: 1, max: 99, hint: 'Health restored when used.', group: 'Potion' }],
  defaults: { usable: true, stack: 5 },
  behaviors: [],
};

const PowerUp: NodeKindDef = {
  kind: 'PowerUp',
  label: 'Power-Up',
  category: 'possession',
  icon: 'star',
  glyph: 'star',
  extends: 'Possession',
  pack: 'possessions',
  description: 'Picked up and used at once: whoever grabbed it hears PoweredUp, with this power’s name and duration. What the power does is up to them: usually their behavior wraps them into a powered-up subclass (FirePlayer) for that long.',
  fields: [
    { key: 'power', label: 'Power', type: 'text', default: '', hint: 'The name the holder hears in PoweredUp (`event.power`). Empty = this class’s name.', group: 'Power' },
    { key: 'duration', label: 'Duration', type: 'float', default: 8, unit: 's', min: 0, max: 120, step: 0.5, hint: 'Sent along as `event.duration`, for the holder to use (a Wrap for this long). 0 = for good.', group: 'Power' },
  ],
  events: [
    {
      name: 'PoweredUp',
      description: 'A body picked up a power-up (source: the power-up; target: the body). `event.power` is the power-up’s Power field (its class name when that’s empty), so a body can tell powers apart: `runs when PoweredUp, only if event.power is "<a Power value>"`.',
      data: [{ key: 'power', type: 'text' }, { key: 'duration', type: 'number' }],
    },
  ],
  behaviors: [],
};

const Weapon: NodeKindDef = {
  kind: 'Weapon',
  label: 'Weapon',
  category: 'possession',
  icon: 'sword',
  glyph: 'swords',
  extends: 'Possession',
  pack: 'possessions',
  description: 'Equipped on pickup; its holder attacks with it.',
  fields: [
    { key: 'attack', label: 'Attack', type: 'enum', default: 'Swing', options: ['Swing', 'Thrust', 'Shoot'], hint: 'How the weapon attacks: swing, thrust or shoot.', group: 'Weapon' },
    { key: 'damage', label: 'Damage', type: 'uint', default: 1, min: 0, max: 99, hint: 'Damage per hit.', group: 'Weapon' },
    { key: 'range', label: 'Range', type: 'float', default: 1.2, unit: 'tiles', min: 0.25, max: 20, step: 0.25, hint: 'How far it reaches (or shoots).', group: 'Weapon' },
    { key: 'cooldown', label: 'Cooldown', type: 'float', default: 0.35, unit: 's', min: 0, max: 10, step: 0.05, hint: 'Wait between attacks.', group: 'Weapon' },
    { key: 'projectile', label: 'Projectile', type: 'classRef', default: '', refKind: 'Projectile', hint: 'What a Shoot attack fires.', group: 'Weapon' },
    { key: 'ammo', label: 'Ammo', type: 'int', default: -1, min: -1, max: 999, hint: '-1 = unlimited.', group: 'Weapon' },
  ],
  events: [{ name: 'Attacked', description: 'Its holder attacked with it.' }],
  kernelWrites: ['ammo'],
  behaviors: [],
};

const Sword: NodeKindDef = {
  kind: 'Sword',
  label: 'Sword',
  category: 'possession',
  icon: 'sword',
  glyph: 'sword',
  extends: 'Weapon',
  pack: 'possessions',
  description: 'A close swing in front of its holder.',
  fields: [],
  defaults: { attack: 'Swing', damage: 1, range: 1.2, cooldown: 0.35 },
  behaviors: [],
};

const Bow: NodeKindDef = {
  kind: 'Bow',
  label: 'Bow',
  category: 'possession',
  icon: 'bow',
  glyph: 'bow',
  extends: 'Weapon',
  pack: 'possessions',
  description: 'Shoots arrows; carries a limited quiver.',
  requires: ['Projectile'],
  fields: [],
  defaults: { attack: 'Shoot', projectile: 'Projectile', range: 12, cooldown: 0.6, ammo: 10 },
  behaviors: [],
};

export const POSSESSION_KINDS: NodeKindDef[] = [Possession, Inventory, Item, Key, Potion, PowerUp, Weapon, Sword, Bow];

// ── System: game-wide globals, one per project, outside every stage ────────

const System: NodeKindDef = {
  kind: 'System',
  label: 'System',
  category: 'system',
  icon: 'gamepad',
  glyph: 'kernel',
  scope: 'global',
  abstract: true,
  pack: 'system',
  description: 'Game-wide state that outlives a stage: the run (score, lives) and the save file. One of each per project.',
  fields: [],
  behaviors: [],
};

const Game: NodeKindDef = {
  kind: 'Game',
  label: 'Game',
  category: 'system',
  icon: 'gamepad',
  glyph: 'gamepad',
  extends: 'System',
  pack: 'system',
  description: 'The run: score, coins, lives and time, kept across stages. Reaching a Goal moves on to its next stage.',
  fields: [
    { key: 'starting_lives', label: 'Starting Lives', type: 'uint', default: 3, min: 0, max: 99, hint: '0 = unlimited.', group: 'Rules' },
    { key: 'on_game_over', label: 'On Game Over', type: 'enum', default: 'Restart game', options: ['Restart game', 'Restart stage'], hint: 'Restart game: back to the first stage with a fresh score.', group: 'Rules' },
    { key: 'first_stage', label: 'First Stage', type: 'stageRef', default: '', hint: 'Where a new game starts. Empty = the first stage in the list.', group: 'Rules' },
    { key: 'score', label: 'Score', type: 'uint', default: 0, min: 0, max: 9999999, hint: 'Each pickup adds its value.', group: 'Run' },
    { key: 'coins', label: 'Coins', type: 'uint', default: 0, min: 0, max: 99999, hint: 'Pickups collected, including ones that pop out of blocks.', group: 'Run' },
    { key: 'lives', label: 'Lives', type: 'uint', default: 3, min: 0, max: 99, hint: 'Starts at Starting Lives each new game.', group: 'Run' },
    { key: 'time', label: 'Time', type: 'float', default: 0, unit: 's', min: 0, max: 99999, step: 0.1, hint: 'Seconds since the run started.', group: 'Run' },
    { key: 'time_scale', label: 'Time Scale', type: 'float', default: 1, min: 0, max: 1, step: 0.05, hint: '1 = normal, 0.5 = slow motion, 0 = paused. Behaviors change it with a `Change` request; ones that keep running while paused (menus, dialogue) still run at 0.', group: 'Run' },
  ],
  kernelWrites: ['score', 'coins', 'lives', 'time', 'time_scale'],
  events: [
    { name: 'LifeLost', description: 'The player died or fell out of the stage and lost a life.' },
    { name: 'GameOver', description: 'The last life is gone.' },
  ],
  behaviors: [],
};

const Save: NodeKindDef = {
  kind: 'Save',
  label: 'Save',
  category: 'system',
  icon: 'save',
  glyph: 'save',
  extends: 'System',
  pack: 'system',
  description: 'Progress that survives quitting: best score, fastest finish, stages cleared, where you got to.',
  fields: [
    { key: 'slot', label: 'Slot', type: 'uint', default: 1, min: 1, max: 99, hint: 'Separate save files; each keeps its own progress. Switch, name and copy them from the save picker next to Play.', group: 'File' },
    { key: 'resume', label: 'Resume', type: 'bool', default: false, hint: 'Play starts from the save: its last stage, with the score and lives it had there, instead of the stage open in the editor.', group: 'File' },
    { key: 'high_score', label: 'High Score', type: 'uint', default: 0, min: 0, max: 9999999, hint: 'Best score so far. Kept between runs.', group: 'Progress' },
    { key: 'best_time', label: 'Fastest Finish', type: 'float', default: 0, unit: 's', min: 0, max: 99999, step: 0.1, hint: '0 = not finished yet.', group: 'Progress' },
    { key: 'stages_cleared', label: 'Stages Cleared', type: 'uint', default: 0, min: 0, max: 999, hint: 'Stages finished so far. Kept between runs.', group: 'Progress' },
    { key: 'last_stage', label: 'Last Stage', type: 'stageRef', default: '', hint: 'The furthest stage reached.', group: 'Progress' },
  ],
  kernelWrites: ['high_score', 'best_time', 'stages_cleared', 'last_stage'],
  behaviors: [],
};

export const SYSTEM_KINDS: NodeKindDef[] = [System, Game, Save];

export const LIBRARY_KINDS: NodeKindDef[] = [...BLOCK_KINDS, ...POSSESSION_KINDS, ...SYSTEM_KINDS, Goblin, Skeleton, Bat, Ghost, Projectile, Hazard, Checkpoint, Spawner, MovingPlatform, Particles, SoundEmitter, TextBox];

/** Contracts the new library classes ship with. Agents implement them once registered. */
export const LIBRARY_BEHAVIORS: Record<string, () => Behavior[]> = {
  // Projectile has none: the kernel flies every Projectile (ENGINE.md, "Every Projectile flies the same way").
  Possession: () => popBehaviors(),
  Checkpoint: () => [
    behavior('Save', { kind: 'touch', target: 'Player' }, {
      intent: 'The first time the player touches it: mark it reached and make the player respawn here, by sending the player `Change` with `spawn_x` and `spawn_y` set to this checkpoint\'s position.',
      rules: [item('reads', { targets: ['Player'] }), item('writes', { fields: ['reached'] }), item('emits', { events: ['CheckpointReached', 'Change'] })],
      checks: [item('after', { expr: 'reached' })],
    }),
  ],
};
