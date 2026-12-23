import { behavior, item, ruleList, type Behavior } from './contracts';
import type { EventDataDef, EventDef, FieldDef, FieldValue, IconName, NodeKindDef, Project } from './types';
import { POP_FIELDS, popBehaviors } from './pop';
import { setProjectArt } from './art';
import { setProjectLimits } from './limits';
import { animRulesOf, setProjectAnimations } from './animations';
import { BUILTIN_PACK, CORE, LEGACY_REGISTERED, LIBRARY_BEHAVIORS, LIBRARY_KINDS } from './library';

/** Data `Hit` and `Stomped` carry (kernel/combat.rs). */
const HIT_DATA: EventDataDef[] = [
  { key: 'amount', type: 'number', description: 'Damage dealt.' },
  { key: 'kind', type: 'text', description: '`touch`, `stomp` or `attack`.' },
  { key: 'height', type: 'number', description: 'Where on the victim it landed: 0 = feet, 1 = top of the head.' },
  { key: 'side', type: 'number', description: 'Where across the victim it landed: -1 = left edge, 1 = right edge.' },
];


/** Where a built-in class lists the ungrouped fields the developer added to it. A heading, not a group name. */
export const ADDED_GROUP = 'Added';

// Built-in node kinds. New kinds are added by registering another
// NodeKindDef; the editor discovers them automatically.
//
// Units: world space is measured in tiles; time in seconds.

const Node2D: NodeKindDef = {
  kind: 'Node2D',
  label: 'Node2D',
  category: 'spatial',
  icon: 'node2d',
  description: 'A point in the world: the base of every spatial node. To organize nodes, use a Directory.',
  fields: [
    { key: 'position', label: 'Position', type: 'vec2', default: { x: 0, y: 0 }, unit: 'tiles', step: 0.5, hint: 'Where it is: the bottom-center, in tiles. Children move with their parent.', group: 'Transform' },
    { key: 'rotation', label: 'Rotation', type: 'float', default: 0, unit: '°', min: -180, max: 180, step: 1, hint: 'Turn in degrees, clockwise.', group: 'Transform' },
    { key: 'scale', label: 'Scale', type: 'vec2', default: { x: 1, y: 1 }, step: 0.1, hint: 'Size multiplier on each axis. Negative flips.', group: 'Transform' },
    { key: 'z_index', label: 'Z Index', type: 'int', default: 0, min: -64, max: 64, hint: 'Draw order: higher draws in front.', group: 'Ordering' },
    { key: 'visible', label: 'Visible', type: 'bool', default: true, hint: 'Whether it’s drawn. A hidden node keeps running.', group: 'Ordering' },
    {
      key: 'animation',
      label: 'Animation',
      type: 'clip',
      default: 'idle',
      hint: 'The clip playing from this node’s sprite sheet. One behavior may write it (usually Animate).',
      group: 'Animation',
    },
  ],
  events: [
    { name: 'Dropped', description: 'A block released this node when it was hit from below (source: the body that hit it; target: this). It is already placed on top of the block; a behavior on it can play the pop-out (rise, arc, bounce).', data: [{ key: 'x', type: 'number' }, { key: 'y', type: 'number' }, { key: 'block', type: 'text' }] },
  ],
  behaviors: [],
};

const Stage: NodeKindDef = {
  kind: 'Stage',
  label: 'Stage',
  category: 'core',
  icon: 'stage',
  description: 'Root of a level. Owns the stage’s physics and bounds.',
  fields: [
    { key: 'gravity', label: 'Gravity', type: 'float', default: 30, unit: 'tiles/s²', min: 0, max: 200, step: 0.5, hint: 'How fast bodies fall faster, in tiles/s².', group: 'Physics' },
    { key: 'terminal_velocity', label: 'Terminal Velocity', type: 'float', default: 20, unit: 'tiles/s', min: 0, max: 100, step: 0.5, hint: 'The fastest anything can fall.', group: 'Physics' },
    { key: 'time_scale', label: 'Time Scale', type: 'float', default: 1, min: 0, max: 4, step: 0.05, hint: 'Game speed: 1 normal, 0.5 slow motion, 0 paused.', group: 'Physics' },
    { key: 'bounds', label: 'Bounds', type: 'vec2', default: { x: 120, y: 24 }, unit: 'tiles', step: 1, hint: 'The stage’s width and height in tiles. Leaving it counts as falling out.', group: 'World' },
    { key: 'spawn', label: 'Spawn', type: 'nodeRef', default: '', refKind: 'Player', hint: 'Where the player starts and respawns.', group: 'World' },
    { key: 'scenery', label: 'Scenery', type: 'scenery', default: 'Auto', group: 'Scenery', hint: 'The picture painted behind the stage.' },
    { key: 'background', label: 'Tint', type: 'color', default: '#1b2547', group: 'Scenery', hint: 'Every colour in the scenery is mixed from this one.' },
    { key: 'scenery_layers', label: 'Layers', type: 'sceneryLayers', default: '', group: 'Scenery', hint: 'Switch parts of the scenery off.', showIf: (get) => get('scenery') !== 'None' },
    { key: 'scenery_parallax', label: 'Parallax', type: 'float', default: 1, min: 0, max: 2, step: 0.05, group: 'Scenery', hint: 'How far the scenery scrolls as the camera moves. 0 makes it a still picture.', showIf: (get) => get('scenery') !== 'None' },
    { key: 'music', label: 'Music', type: 'asset', default: '', assetType: 'audio', hint: 'Background music for this stage.', group: 'Presentation' },
  ],
  behaviors: [],
};

/**
 * Directory: a folder in the scene tree. Technically a Node2D (children move and hide
 * with it), but to the developer it's organization, not a thing in the game: it
 * has no physics, draws nothing and isn't meant to carry behaviors.
 */
const Directory: NodeKindDef = {
  kind: 'Directory',
  label: 'Directory',
  category: 'spatial',
  icon: 'directory',
  extends: 'Node2D',
  description: 'A folder for nodes. Keeps the scene tree tidy: moving or hiding a directory moves or hides everything in it. It does nothing in the game itself.',
  fields: [],
  behaviors: [],
};

const Camera: NodeKindDef = {
  kind: 'Camera',
  label: 'Camera',
  category: 'spatial',
  icon: 'camera',
  extends: 'Node2D',
  description: 'Side-scrolling camera. What the player sees.',
  fields: [
    { key: 'follow', label: 'Follow', type: 'nodeRef', default: '', refKind: 'Body', hint: 'The body the camera tracks.', group: 'Tracking' },
    { key: 'deadzone', label: 'Deadzone', type: 'vec2', default: { x: 2, y: 1.5 }, unit: 'tiles', step: 0.25, hint: 'How far the target can move before the camera follows.', group: 'Tracking' },
    { key: 'lookahead', label: 'Lookahead', type: 'float', default: 3, unit: 'tiles', min: 0, max: 12, step: 0.25, hint: 'How far ahead of a moving target the camera looks.', group: 'Tracking' },
    { key: 'smoothing', label: 'Smoothing', type: 'float', default: 0.15, min: 0, max: 1, step: 0.01, group: 'Tracking', hint: '0 = locked on, 1 = half a second to catch up' },
    { key: 'resolution', label: 'Resolution', type: 'vec2', default: { x: 1280, y: 720 }, unit: 'px', step: 1, const: true, hint: 'The game’s screen size in pixels.', group: 'View' },
    { key: 'zoom', label: 'Zoom', type: 'float', default: 1, min: 0.25, max: 4, step: 0.05, hint: 'Magnification: 2 shows half as much at twice the size.', group: 'View' },
    { key: 'clamp_to_stage', label: 'Clamp to Stage', type: 'bool', default: true, hint: 'Keeps the view inside the stage bounds.', group: 'View' },
  ],
  behaviors: [],
};

// ── Organizing classes: abstract groups that keep the class tree readable ──
// (shown in ALL CAPS; each carries its family's colour)

const Visual: NodeKindDef = {
  kind: 'Visual',
  label: 'Visual',
  category: 'visual',
  icon: 'sprite',
  glyph: 'image',
  extends: 'Node2D',
  abstract: true,
  description: 'Things that draw: sprites, tile terrain, text.',
  fields: [],
  behaviors: [],
};

const Effect: NodeKindDef = {
  kind: 'Effect',
  label: 'Effect',
  category: 'effect',
  icon: 'particles',
  glyph: 'particles',
  extends: 'Node2D',
  abstract: true,
  description: 'Short-lived flourishes: particles and sound.',
  fields: [],
  behaviors: [],
};

const Logic: NodeKindDef = {
  kind: 'Logic',
  label: 'Logic',
  category: 'logic',
  icon: 'area',
  glyph: 'goalTarget',
  extends: 'Node2D',
  abstract: true,
  description: 'Invisible rules in the world: pickups, goals, trigger zones, spawners.',
  fields: [],
  behaviors: [],
};

const Terrain: NodeKindDef = {
  kind: 'Terrain',
  label: 'Terrain',
  category: 'block',
  icon: 'tilemap',
  glyph: 'blockGround',
  extends: 'Node2D',
  abstract: true,
  description: 'The ground of a stage: tilemaps and the blocks you paint into them.',
  fields: [],
  behaviors: [],
};

const Input: NodeKindDef = {
  kind: 'Input',
  label: 'Input',
  category: 'input',
  icon: 'keyboard',
  glyph: 'keyboard',
  scope: 'global',
  abstract: true,
  description: 'Devices the player controls the game with. One instance each, shared by every stage.',
  fields: [],
  behaviors: [],
};

const Tilemap: NodeKindDef = {
  kind: 'Tilemap',
  label: 'Tilemap',
  category: 'block',
  icon: 'tilemap',
  extends: 'Terrain',
  description: 'A grid of painted blocks. Solid layers collide with bodies; a Background layer is scenery only.',
  requires: ['Ground'],
  fields: [
    { key: 'tileset', label: 'Tileset', type: 'asset', default: '', assetType: 'tileset', hint: 'The tile art and its rules.', group: 'Tiles' },
    { key: 'palette', label: 'Blocks', type: 'palette', default: { '#': 'Ground' }, hint: 'The blocks this map is painted with. Click one to paint it.', group: 'Tiles' },
    { key: 'special', label: 'Special Cells', type: 'specialCells', default: {}, hint: 'Single cells with their own values. Click a painted block and choose Just this cell.', group: 'Tiles' },
    { key: 'cells', label: 'Cells', type: 'tilegrid', default: '', hint: 'The painted grid, row by row from the top-left. Use the Paint tool rather than editing it here.', group: 'Tiles' },
    { key: 'tile_size', label: 'Tile Size', type: 'uint', default: 16, unit: 'px', const: true, hint: 'Pixel size of one tile in the tileset.', group: 'Tiles' },
    { key: 'layer', label: 'Layer', type: 'enum', default: 'Solid', options: ['Solid', 'One-Way', 'Background', 'Foreground'], hint: 'Solid blocks, One-Way lets you jump up through, Background/Foreground only draw.', group: 'Tiles' },
    { key: 'collision', label: 'Collision', type: 'bool', default: true, hint: 'Whether bodies collide with its tiles.', group: 'Collision' },
  ],
  behaviors: [],
};

const Sprite: NodeKindDef = {
  kind: 'Sprite',
  label: 'Sprite',
  category: 'visual',
  icon: 'sprite',
  extends: 'Visual',
  description: 'Draws an image or animation. Sprites are nodes like anything else.',
  fields: [
    { key: 'texture', label: 'Texture', type: 'asset', default: '', assetType: 'image', hint: 'The image (or sheet) it draws.', group: 'Image' },
    { key: 'frame_size', label: 'Frame Size', type: 'vec2', default: { x: 16, y: 16 }, unit: 'px', step: 1, hint: 'Size of one animation frame in the sheet, in pixels.', group: 'Image' },
    { key: 'pivot', label: 'Pivot', type: 'vec2', default: { x: 0.5, y: 1 }, step: 0.05, hint: 'Which point of the image sits on the node’s position (0 to 1; 0.5, 1 = bottom-center).', group: 'Image' },
    { key: 'tint', label: 'Tint', type: 'color', default: '#ffffff', hint: 'Color multiplied over the image. White keeps it as is.', group: 'Image' },
    { key: 'anim_speed', label: 'Playback Speed', type: 'float', default: 1, min: 0, max: 4, step: 0.05, hint: 'Multiplies every clip’s fps.', group: 'Animation' },
    { key: 'flip_x', label: 'Flip X', type: 'bool', default: false, hint: 'Mirror the image horizontally.', group: 'Animation' },
  ],
  behaviors: [],
};

const Body: NodeKindDef = {
  kind: 'Body',
  label: 'Body',
  category: 'body',
  icon: 'body',
  extends: 'Node2D',
  abstract: true,
  description: 'Anything that moves and collides. The kernel applies gravity, resolves collisions and runs combat between teams.',
  kernelWrites: ['position', 'grounded', 'health'],
  fields: [
    { key: 'size', label: 'Hitbox', type: 'vec2', default: { x: 0.8, y: 1 }, unit: 'tiles', step: 0.05, hint: 'The collision box in tiles, anchored at the bottom-center.', group: 'Collision' },
    { key: 'collides', label: 'Collides', type: 'bool', default: true, hint: 'Whether it bumps into solid tiles and other bodies.', group: 'Collision' },
    { key: 'velocity', label: 'Velocity', type: 'vec2', default: { x: 0, y: 0 }, unit: 'tiles/s', step: 0.1, hint: 'Current speed and direction, in tiles/s. Positive y is down.', group: 'Motion' },
    { key: 'gravity_scale', label: 'Gravity Scale', type: 'float', default: 1, min: 0, max: 4, step: 0.05, hint: 'Multiplies the stage’s gravity for this body. 0 floats.', group: 'Motion' },
    { key: 'grounded', label: 'Grounded', type: 'bool', default: false, hint: 'Standing on something this tick. The kernel sets it.', group: 'Motion' },
    // Built-in combat (ENGINE.md, "Combat"): no behavior needed. Bodies on different teams hurt each other.
    { key: 'team', label: 'Team', type: 'enum', default: 'Neutral', options: ['Neutral', 'Player', 'Enemy'], hint: 'Bodies on different teams hurt each other. Neutral bodies never fight.', group: 'Combat' },
    { key: 'health', label: 'Health', type: 'uint', default: 1, min: 0, max: 99, hint: 'Reaches 0 → dies. The kernel manages it.', group: 'Combat' },
    { key: 'contact_damage', label: 'Touch Damage', type: 'uint', default: 0, min: 0, max: 99, hint: 'Damage dealt to the other team by touching them.', group: 'Combat' },
    { key: 'stompable', label: 'Stompable', type: 'bool', default: false, hint: 'Landing on it from above hurts it instead of you.', group: 'Combat' },
    { key: 'stomp_damage', label: 'Stomp Damage', type: 'uint', default: 0, min: 0, max: 99, hint: 'Damage dealt by landing on a stompable body of the other team.', group: 'Combat' },
    { key: 'stomp_bounce', label: 'Stomp Bounce', type: 'float', default: 2, unit: 'tiles', min: 0, max: 10, step: 0.25, hint: 'How high you bounce off after a stomp.', group: 'Combat' },
    { key: 'invincible_time', label: 'Invincible After Hit', type: 'float', default: 0.5, unit: 's', min: 0, max: 5, step: 0.05, hint: 'Ignores damage for this long after being hurt (blinks).', group: 'Combat' },
    { key: 'invulnerable', label: 'Invulnerable', type: 'bool', default: false, hint: 'Takes no damage at all while on. A powered-up form can set it (a star).', group: 'Combat' },
    { key: 'knockback', label: 'Knockback', type: 'float', default: 6, unit: 'tiles/s', min: 0, max: 30, step: 0.5, hint: 'How hard a hit pushes this body away.', group: 'Combat' },
    { key: 'on_death', label: 'On Death', type: 'enum', default: 'Disappear', options: ['Disappear', 'Respawn', 'Restart stage'], hint: 'What happens when health reaches 0, or it falls out of the stage.', group: 'Combat' },
    // Abilities: what the kernel does for any body that switches them on (engine caps.rs, docs/atoms.md).
    // The Player is just a Body with these set; a developer's own class can set them too.
    { key: 'collects', label: 'Picks Things Up', type: 'bool', default: false, hint: 'Picks up possessions it touches (items, keys, potions, power-ups, weapons).', group: 'Abilities' },
    { key: 'bumps_blocks', label: 'Bumps Blocks', type: 'bool', default: false, hint: 'Hitting a block from below pops its drop, breaks it (if it can), or turns it into its Becomes block.', group: 'Abilities' },
    { key: 'breaks_blocks', label: 'Breaks Blocks', type: 'bool', default: false, hint: 'Bumping a breakable block (Brick) breaks it. Off: just a bonk. Give a "big" form this, and leave the small one without.', group: 'Abilities' },
    { key: 'uses_lives', label: 'Costs A Life', type: 'bool', default: false, hint: 'Its dying (hurt, or fallen out of the stage) takes a life from Game.', group: 'Abilities' },
    { key: 'platform', label: 'Platform', type: 'bool', default: false, hint: 'Other bodies can stand on its top and ride it. Move it with a behavior (a falling platform, an elevator) or give it a path.', group: 'Abilities' },
    { key: 'attack_input', label: 'Attack Input', type: 'text', default: '', hint: 'A Keyboard input that makes it attack (`attack`). Empty: only when a behavior emits Attack.', group: 'Abilities' },
  ],
  behaviors: [],
  events: [
    { name: 'Hit', description: 'This body took damage (target: it; source: the attacker).', data: HIT_DATA },
    { name: 'Stomped', description: 'This body was landed on (target: it; source: the stomper).', data: HIT_DATA },
    {
      name: 'Died',
      description: 'Health reached 0, or it fell out of the stage (source: the body that died).',
      data: [
        { key: 'x', type: 'number', description: 'Where it died: bottom-center, in tiles.' },
        { key: 'y', type: 'number', description: 'Where it died: bottom-center, in tiles.' },
      ],
    },
    {
      name: 'Damage',
      description: 'Send it to a body to take health directly: no invincibility, no knockback, no Hit. For bonus damage, poison, traps, critical hits.',
      data: [{ key: 'amount', type: 'number', description: 'Health to take away.' }],
    },
    {
      name: 'Attack',
      description: 'Emit to attack: a melee swing (Attack Damage, Range, Cooldown) plus the held weapon (sword swings, bow shoots). Any body can; Attack Input also triggers it.',
    },
  ],
};

const Player: NodeKindDef = {
  kind: 'Player',
  label: 'Player',
  category: 'body',
  icon: 'player',
  extends: 'Body',
  description: 'The controllable character.',
  fields: [
    { key: 'max_speed', label: 'Max Speed', type: 'float', default: 8, unit: 'tiles/s', min: 0, max: 40, step: 0.25, hint: 'Top running speed.', group: 'Movement' },
    { key: 'acceleration', label: 'Acceleration', type: 'float', default: 60, unit: 'tiles/s²', min: 0, max: 400, step: 1, hint: 'How quickly it reaches top speed, and slows when you let go.', group: 'Movement' },
    { key: 'air_control', label: 'Air Control', type: 'float', default: 0.7, min: 0, max: 1, step: 0.05, hint: 'Steering in the air: 1 is full control, 0 none.', group: 'Movement' },
    { key: 'jump_height', label: 'Jump Height', type: 'float', default: 3.5, unit: 'tiles', min: 0, max: 20, step: 0.1, hint: 'How high a full jump goes.', group: 'Jump' },
    { key: 'coyote_time', label: 'Coyote Time', type: 'float', default: 0.1, unit: 's', min: 0, max: 0.5, step: 0.01, hint: 'Grace time to still jump after running off a ledge.', group: 'Jump' },
    { key: 'jump_buffer', label: 'Jump Buffer', type: 'float', default: 0.1, unit: 's', min: 0, max: 0.5, step: 0.01, hint: 'A jump pressed this early before landing still happens.', group: 'Jump' },
    { key: 'attack_damage', label: 'Attack Damage', type: 'uint', default: 1, min: 0, max: 99, hint: 'Damage of a melee swing at the other team in front: on its Attack Input, or when a behavior emits `Attack`. 0 = no attack.', group: 'Attack' },
    { key: 'attack_range', label: 'Attack Range', type: 'float', default: 1.2, unit: 'tiles', min: 0, max: 8, step: 0.1, hint: 'How far in front a melee attack reaches.', group: 'Attack' },
    { key: 'attack_cooldown', label: 'Attack Cooldown', type: 'float', default: 0.35, unit: 's', min: 0, max: 3, step: 0.05, hint: 'Wait between attacks.', group: 'Attack' },
  ],
  // A Player is a Body with these switched on; nothing in the engine knows the name "Player".
  defaults: { team: 'Player', health: 3, stomp_damage: 1, invincible_time: 1, on_death: 'Restart stage', collects: true, bumps_blocks: true, breaks_blocks: true, uses_lives: true, attack_input: 'attack' },
  behaviors: [],
};

const Enemy: NodeKindDef = {
  kind: 'Enemy',
  label: 'Enemy',
  category: 'body',
  icon: 'enemy',
  extends: 'Body',
  description: 'A hostile body that patrols. Touching it hurts the player; landing on it or attacking it defeats it.',
  fields: [
    { key: 'speed', label: 'Speed', type: 'float', default: 2, unit: 'tiles/s', min: 0, max: 20, step: 0.1, hint: 'Walking speed.', group: 'Patrol' },
    { key: 'patrol_min', label: 'Patrol Min', type: 'float', default: -3, unit: 'tiles', step: 0.5, hint: 'Left end of its patrol, relative to where it starts.', group: 'Patrol' },
    { key: 'patrol_max', label: 'Patrol Max', type: 'float', default: 3, unit: 'tiles', step: 0.5, hint: 'Right end of its patrol, relative to where it starts.', group: 'Patrol' },
    { key: 'facing', label: 'Facing', type: 'enum', default: 'Right', options: ['Left', 'Right'], hint: 'Which way it faces and walks.', group: 'Patrol' },
  ],
  defaults: { team: 'Enemy', health: 1, contact_damage: 1, stompable: true, invincible_time: 0.2 },
  behaviors: [],
};

const Collectible: NodeKindDef = {
  kind: 'Collectible',
  label: 'Collectible',
  category: 'logic',
  icon: 'collectible',
  extends: 'Logic',
  description: 'A pickup. Emits Collected when the player touches it.',
  fields: [
    { key: 'value', label: 'Value', type: 'uint', default: 1, min: 0, max: 9999, hint: 'How much picking it up is worth (added to coins or score).', group: 'Pickup' },
    { key: 'radius', label: 'Radius', type: 'float', default: 0.4, unit: 'tiles', min: 0.05, max: 4, step: 0.05, hint: 'How close the player must get to pick it up.', group: 'Pickup' },
    { key: 'collected', label: 'Collected', type: 'bool', default: false, hint: 'Picked up already. Collected pickups stop drawing.', group: 'Pickup' },
    { key: 'respawns', label: 'Respawns', type: 'bool', default: false, hint: 'Comes back when the player respawns.', group: 'Pickup' },    ...POP_FIELDS,
  ],
  behaviors: [],
  events: [{ name: 'Collected', description: 'This pickup was just collected (source: it). Listen for it to count, score or play a sound.' }],
};

const Goal: NodeKindDef = {
  kind: 'Goal',
  label: 'Goal',
  category: 'logic',
  icon: 'goal',
  extends: 'Logic',
  description: 'Ends the stage when reached and moves to the next one.',
  fields: [
    { key: 'size', label: 'Size', type: 'vec2', default: { x: 1, y: 3 }, unit: 'tiles', step: 0.25, hint: 'The finish zone in tiles.', group: 'Goal' },
    { key: 'next_stage', label: 'Next Stage', type: 'stageRef', default: '', hint: 'Where reaching it goes. Empty ends the game.', group: 'Goal' },
    { key: 'require_all', label: 'Require All Pickups', type: 'bool', default: false, hint: 'Only finishes once every pickup in the stage is collected.', group: 'Goal' },
  ],
  behaviors: [],
  events: [{ name: 'StageComplete', description: 'The player reached this goal with its pickup requirement met; the stage ends (source: the goal).' }],
};

const Area: NodeKindDef = {
  kind: 'Area',
  noArt: true,
  label: 'Area',
  category: 'logic',
  icon: 'area',
  extends: 'Logic',
  description: 'An invisible region that emits an event when the player enters.',
  fields: [
    { key: 'size', label: 'Size', type: 'vec2', default: { x: 2, y: 2 }, unit: 'tiles', step: 0.25, hint: 'The region it watches, in tiles.', group: 'Region' },
    { key: 'event', label: 'Event', type: 'text', default: 'Entered', hint: 'The event it sends when the player enters.', group: 'Region' },
    { key: 'once', label: 'Once', type: 'bool', default: true, hint: 'Fires only the first time.', group: 'Region' },
  ],
  behaviors: [],
  events: [{ name: 'Entered', description: 'The player walked into this area (source: the area).' }],
};


// ── Global classes: one instance per project, outside every stage ──────────

const Keyboard: NodeKindDef = {
  kind: 'Keyboard',
  label: 'Keyboard',
  category: 'input',
  icon: 'keyboard',
  extends: 'Input',
  description: 'Named inputs mapped to keys. Actions read inputs and trigger on their events.',
  fields: [
    {
      key: 'bindings',
      label: 'Bindings',
      type: 'bindings',
      default: { left: ['ArrowLeft', 'A'], right: ['ArrowRight', 'D'], jump: ['Space', 'W'], down: ['ArrowDown', 'S'], attack: ['X', 'J'], pause: ['Escape'] },
      group: 'Input Map',
    },
    { key: 'repeat_delay', label: 'Repeat Delay', type: 'float', default: 0.35, unit: 's', min: 0, max: 2, step: 0.05, hint: 'Hold time before a held input starts repeating.', group: 'Timing' },
    { key: 'buffer', label: 'Input Buffer', type: 'float', default: 0.1, unit: 's', min: 0, max: 0.5, step: 0.01, hint: 'How long a press is remembered, so early presses still count.', group: 'Timing' },
  ],
  behaviors: [],
  events: [
    { name: '<input>.pressed', description: 'An input went down this tick.' },
    { name: '<input>.released', description: 'An input went up this tick.' },
    { name: '<input>.held', description: 'Every tick while an input is down.' },
  ],
};

const Mouse: NodeKindDef = {
  kind: 'Mouse',
  label: 'Mouse',
  category: 'input',
  icon: 'mouse',
  extends: 'Input',
  description: 'Pointer position in world space and button state.',
  kernelWrites: ['position', 'left', 'right'],
  fields: [
    { key: 'position', label: 'Position', type: 'vec2', default: { x: 0, y: 0 }, unit: 'tiles', step: 0.1, hint: 'Pointer position in stage tiles.', group: 'State' },
    { key: 'left', label: 'Left Button', type: 'bool', default: false, hint: 'Left button is down.', group: 'State' },
    { key: 'right', label: 'Right Button', type: 'bool', default: false, hint: 'Right button is down.', group: 'State' },
    { key: 'cursor_visible', label: 'Show Cursor', type: 'bool', default: true, hint: 'Show the system cursor over the game.', group: 'Cursor' },
    { key: 'cursor', label: 'Cursor Image', type: 'asset', default: '', assetType: 'image', hint: 'Custom cursor image. Empty uses the system cursor.', group: 'Cursor' },
    { key: 'world_space', label: 'World Space', type: 'bool', default: true, hint: 'Report position in tiles instead of screen pixels.', group: 'Cursor' },
  ],
  behaviors: [],
  events: [
    { name: 'click', description: 'Left button pressed.' },
    { name: 'release', description: 'Left button released.' },
    { name: 'alt_click', description: 'Right button pressed.' },
    { name: 'move', description: 'Pointer moved this tick.' },
  ],
};


// ── Built-in behaviors, written as full contracts ──────────────────────────

const BUILTIN_BEHAVIORS: Record<string, () => Behavior[]> = {
  Camera: () => [
    behavior('Track', { kind: 'tick' }, {
      intent: 'Follow the target inside the deadzone, leading in proportion to its speed. Hold still vertically during jumps; re-centre on landing.',
      rules: [item('reads', { targets: ['follow'] }), item('writes', { fields: ['position'] }), item('budget', { ops: 2000 })],
      checks: [item('always', { expr: 'position is within 12 of follow' })],
      goals: [item('distance_to', { max: 3, target: 'follow', scenario: 'run_right' })],
      status: 'verified',
      score: 0.97,
    }),
  ],
  Player: () => [
    behavior('Move', { kind: 'tick' }, {
      intent: 'Run left/right from input; accelerate and decelerate smoothly.',
      rules: [
        item('reads', { targets: ['Keyboard.left', 'Keyboard.right'] }),
        item('writes', { fields: ['velocity.x'] }),
        item('clamp', { field: 'velocity.x', min: '-max_speed', max: 'max_speed' }),
      ],
      checks: [item('always', { expr: 'not stuck' })],
      goals: [item('time_to_speed', { min: 0.2, max: 0.4, scenario: 'run_right' }), item('reach', { target: 'Goal', scenario: 'auto', required: true })],
      status: 'verified',
      score: 1,
    }),
    behavior('Jump', { kind: 'tick' }, {
      intent: 'Variable-height jump; release early to cut it short. Honour coyote_time after leaving a ledge and jump_buffer before landing.',
      rules: [item('reads', { targets: ['Keyboard.jump'] }), item('writes', { fields: ['velocity.y'] })],
      checks: [item('always', { expr: 'velocity.y is at least -20' })],
      goals: [item('apex', { min: 3, max: 4, scenario: 'jump_once' }), item('airtime', { min: 0.5, max: 0.8, scenario: 'jump_once', weight: 0.5 })],
      status: 'verified',
      score: 0.92,
    }),
    behavior('Animate', { kind: 'tick' }, {
      intent: 'Pick a clip from motion: jump while rising, fall while descending, run when moving on the ground, idle otherwise.',
      rules: [item('writes', { fields: ['animation'] })],
      checks: [item('always', { expr: 'animation is in clips' })],
      status: 'verified',
      score: 1,
    }),
  ],
  Enemy: () => [
    behavior('Patrol', { kind: 'tick' }, {
      intent: 'Walk between patrol bounds, turning at walls and ledges.',
      rules: [item('reads', { targets: ['Tiles'] }), item('writes', { fields: ['velocity.x', 'facing'] }), item('clamp', { field: 'velocity.x', min: '-speed', max: 'speed' })],
      checks: [item('always', { expr: 'position.x - spawn.x is between patrol_min and patrol_max' })],
      goals: [item('turn_time', { max: 0.1, scenario: 'wall_bounce' })],
      status: 'failing',
      score: 0.61,
    }),
    behavior('Animate', { kind: 'tick' }, {
      intent: 'Walk while moving, idle while still.',
      rules: [item('writes', { fields: ['animation'] })],
      checks: [item('always', { expr: 'animation is in clips' })],
      status: 'verified',
      score: 1,
    }),
  ],
  Collectible: () => [
    ...popBehaviors(),
    behavior('Collect', { kind: 'touch', target: 'Player' }, {
      intent: 'Disappear and emit Collected when the player touches it.',
      rules: [item('writes', { fields: ['collected'] }), item('emits', { events: ['Collected'] })],
      checks: [item('after', { expr: 'collected' })],
      status: 'verified',
      score: 1,
    }),
  ],
  Goal: () => [
    // The pickup requirement is the trigger's condition, so the kernel checks it: the code
    // can't (it reads no pickups), and doesn't need to.
    behavior('Complete', { kind: 'touch', target: 'Player', where: 'not require_all or all_collected' }, {
      intent: 'Finish the stage.',
      rules: [item('emits', { events: ['StageComplete'] })],
      checks: [item('on', { event: 'StageComplete', expr: 'not require_all or all_collected' })],
      status: 'verified',
      score: 1,
    }),
  ],
  Area: () => [
    behavior('Fire', { kind: 'touch', target: 'Player' }, {
      intent: 'Emit this area’s event when the player enters.',
      rules: [item('emits', { events: ['Entered'] })],
      status: 'shipping',
    }),
  ],
};

const SHIPPED_BEHAVIORS: Record<string, () => Behavior[]> = { ...BUILTIN_BEHAVIORS, ...LIBRARY_BEHAVIORS };

/** Fresh copies of the built-in behaviors of `kinds` (default: the classes a new project registers), keyed by class. */
export function seedBehaviors(kinds: string[] = LEGACY_REGISTERED): Record<string, Behavior[]> {
  return Object.fromEntries(kinds.filter((k) => SHIPPED_BEHAVIORS[k]).map((k) => [k, SHIPPED_BEHAVIORS[k]()]));
}

// ── Registry ────────────────────────────────────────────────────────────────

/** The whole library: every class Akimbo ships, registered in this project or not. */
const BUILTINS = [Directory, Node2D, Stage, Camera, Visual, Terrain, Tilemap, Sprite, Body, Player, Enemy, Logic, Collectible, Goal, Area, Effect, Input, Keyboard, Mouse, ...LIBRARY_KINDS].map(
  (d): NodeKindDef => ({ ...d, builtin: true, pack: d.pack ?? BUILTIN_PACK[d.kind] }),
);
const CATALOG = new Map(BUILTINS.map((d) => [d.kind, d]));

/** Every library class, in library order (registered or not). */
export function libraryKinds(): NodeKindDef[] {
  return BUILTINS;
}

/** The pristine library definition (ignores this project's changes). */
export function libraryKind(kind: string): NodeKindDef | undefined {
  return CATALOG.get(kind);
}

export function inLibrary(kind: string): boolean {
  return CATALOG.has(kind);
}

/** A library class plus everything it needs: its ancestors and what it `requires` (Tilemap → Ground), recursively. */
function closure(kind: string, into: Set<string>, skip?: Set<string>): void {
  const d = CATALOG.get(kind);
  if (!d || into.has(kind) || skip?.has(kind)) return;
  into.add(kind);
  if (d.extends) closure(d.extends, into, skip);
  for (const r of d.requires ?? []) closure(r, into, skip);
}

/** Library classes a project uses: always the core, plus everything what it registered needs. */
export function registeredKinds(project: Project): Set<string> {
  const out = new Set<string>();
  for (const k of [...CORE, ...(project.registered ?? LEGACY_REGISTERED)]) closure(k, out);
  return out;
}

/** Library classes registering `kind` brings along (itself, and what it needs that isn't registered yet). */
export function registrationOf(project: Project, kind: string): string[] {
  const out = new Set<string>();
  closure(kind, out, registeredKinds(project));
  return [...out];
}

/** Registered library classes that need `kind` (they extend or require it). */
export function dependents(project: Project, kind: string): string[] {
  return [...registeredKinds(project)].filter((k) => {
    const d = CATALOG.get(k);
    return k !== kind && !!d && (d.extends === kind || (d.requires ?? []).includes(kind));
  });
}

/** Built-in behaviors a library class ships with (fresh copies). */
export function shippedBehaviors(kind: string): Behavior[] {
  return SHIPPED_BEHAVIORS[kind]?.() ?? [];
}

const registry = new Map<string, NodeKindDef>();
let classDefaults: Project['classDefaults'] = {};
let classBehaviors: Project['behaviors'] = {};
let disabled: Project['disabledBehaviors'] = {};

BUILTINS.forEach((d) => LEGACY_REGISTERED.includes(d.kind) && registry.set(d.kind, d));

/**
 * Sync the registry with a project's developer-defined classes and class
 * defaults. Called once per render from the root, so every lookup below
 * reflects the current project.
 */
/** The project the registry was last synced to. */
let synced: Project | null = null;

export function syncProject(project: Project): void {
  synced = project;
  setProjectArt(project.art);
  setProjectLimits(project.limits);
  setProjectAnimations(project.animations);
  registry.clear();
  const registered = registeredKinds(project);
  // Registered library classes: start from the shipped definition, then add what the developer declared.
  for (const d of BUILTINS) {
    if (!registered.has(d.kind)) continue;
    const ext = project.extensions?.[d.kind];
    registry.set(
      d.kind,
      ext ? { ...d, fields: [...d.fields, ...(ext.fields ?? []).map((f) => ({ ...f, group: f.group ?? ADDED_GROUP }))], events: [...(d.events ?? []), ...(ext.events ?? [])] } : d,
    );
  }
  for (const c of project.classes) {
    const parent = registry.get(c.extends);
    if (!parent) continue;
    registry.set(c.kind, {
      kind: c.kind,
      label: c.kind,
      category: parent.category,
      icon: (c.sprite as IconName | undefined) ?? parent.icon,
      noArt: c.sprite ? undefined : parent.noArt,
      glyph: c.appearance?.icon ?? parent.glyph ?? parent.icon,
      color: c.appearance?.color ?? parent.color,
      extends: c.extends,
      scope: parent.scope,
      description: c.description,
      fields: c.fields ?? [],
      events: c.events ?? [],
      behaviors: [],
    });
  }
  // The developer's edits to library events: their description, plus extra data.
  baseEvents.clear();
  const edits = project.eventEdits ?? {};
  if (Object.keys(edits).length) {
    for (const [k, d] of registry) {
      if (!d.events?.some((e) => edits[e.name])) continue;
      registry.set(k, {
        ...d,
        events: (d.events ?? []).map((e) => {
          const ed = edits[e.name];
          if (!ed) return e;
          baseEvents.set(e.name, e);
          const have = new Set((e.data ?? []).map((x) => x.key));
          return { ...e, description: ed.description?.trim() ? ed.description : e.description, data: [...(e.data ?? []), ...(ed.data ?? []).filter((x) => !have.has(x.key))] };
        }),
      });
    }
  }
  classDefaults = project.classDefaults;
  classBehaviors = project.behaviors;
  disabled = project.disabledBehaviors;
}

/** Events as the library declares them, before the project's `eventEdits` (only edited ones). */
const baseEvents = new Map<string, EventDef>();
/** An edited library event as it was declared (undefined when it isn't edited). */
export function baseEvent(name: string): EventDef | undefined {
  return baseEvents.get(name);
}

/** Sync the registry to `project` unless it already is (cheap: compares by identity). */
export function ensureSynced(project: Project): void {
  if (synced !== project) syncProject(project);
}

/**
 * Run `fn` with the registry synced to `project`, then put back the project it
 * was synced to before. For code that reads some other snapshot (a ship plan
 * built from an earlier edit), so the editor's registry never goes stale.
 */
export function withProject<T>(project: Project, fn: () => T): T {
  const prev = synced;
  if (prev === project) return fn();
  syncProject(project);
  try {
    return fn();
  } finally {
    if (prev) syncProject(prev);
  }
}

/** Whether `project` has a class called `name` (its own, or a registered built-in or library class). */
export function classNameTaken(project: Project, name: string): boolean {
  return project.classes.some((c) => c.kind === name) || registeredKinds(project).has(name);
}

export function hasKind(kind: string): boolean {
  return registry.has(kind);
}

/** A registered class, or (for library previews) an unregistered library class. */
export function getKind(kind: string): NodeKindDef {
  const def = registry.get(kind) ?? CATALOG.get(kind);
  if (!def) throw new Error(`Unknown node kind: ${kind}`);
  return def;
}

export function allKinds(): NodeKindDef[] {
  return [...registry.values()];
}

/** Most-derived first: Player → Body → Node2D. */
export function kindChain(kind: string): NodeKindDef[] {
  const chain: NodeKindDef[] = [];
  let k: string | undefined = kind;
  while (k) {
    const def = getKind(k);
    chain.push(def);
    k = def.extends;
  }
  return chain;
}

export function isKindOf(kind: string, ancestor: string): boolean {
  return kindChain(kind).some((d) => d.kind === ancestor);
}

/** Does a class satisfy a field's `refKind` ("Collectible|Possession" means either)? */
export function matchesRef(kind: string, refKind: string | undefined): boolean {
  return !refKind || refKind.split('|').some((r) => isKindOf(kind, r));
}

export function allFields(kind: string): FieldDef[] {
  return kindChain(kind).flatMap((d) => d.fields);
}

export interface EffectiveBehavior {
  behavior: Behavior;
  /** The class that defines it. */
  owner: string;
  /** Set when a subclass redefines a behavior of the same name. */
  overrides?: string;
}

/**
 * The behaviors an instance of `kind` actually runs: walk base → derived;
 * a subclass behavior with the same name replaces the inherited one, and a
 * class can switch off inherited behaviors by name.
 */
export function effectiveBehaviors(kind: string, opts: { drafts?: boolean } = {}): EffectiveBehavior[] {
  const chain = kindChain(kind).reverse();
  const byName = new Map<string, EffectiveBehavior>();
  for (const d of chain) {
    for (const name of disabled[d.kind] ?? []) byName.delete(name);
    for (const b of classBehaviors[d.kind] ?? []) {
      // Drafts aren't real yet: only the editor's own lists (opts.drafts) see them,
      // and they never replace a published behavior of the same name.
      if (b.draft) {
        if (opts.drafts) byName.set(`\u0000draft:${b.id}`, { behavior: b, owner: d.kind });
        continue;
      }
      const prev = byName.get(b.name);
      byName.set(b.name, { behavior: b, owner: d.kind, overrides: prev?.owner });
    }
  }
  return [...byName.values()];
}

/** Inherited behaviors this class has switched off. */
export function disabledHere(kind: string): EffectiveBehavior[] {
  const def = getKind(kind);
  if (!def.extends) return [];
  const names = new Set(disabled[kind] ?? []);
  return effectiveBehaviors(def.extends).filter((e) => names.has(e.behavior.name));
}

export function ownBehaviors(kind: string): Behavior[] {
  return classBehaviors[kind] ?? [];
}

/**
 * The value an instance of `kind` gets for `key` when it doesn't override it:
 * the nearest class in the chain that sets a default wins.
 */
export function classDefault(kind: string, key: string, defaults: Project['classDefaults'] = classDefaults): FieldValue | undefined {
  for (const d of kindChain(kind)) {
    const o = defaults[d.kind];
    if (o && key in o) return o[key];
    if (d.defaults && key in d.defaults) return d.defaults[key];
    const f = d.fields.find((x) => x.key === key);
    if (f) return f.default;
  }
  return undefined;
}

/** The default `kind` inherits from its parent (ignoring its own override). */
export function inheritedDefault(kind: string, key: string, defaults: Project['classDefaults'] = classDefaults): FieldValue | undefined {
  const def = getKind(kind);
  const own = def.fields.find((f) => f.key === key);
  if (own) return own.default;
  if (def.defaults && key in def.defaults) return def.defaults[key];
  return def.extends ? classDefault(def.extends, key, defaults) : undefined;
}

/** How a class is named in lists: abstract (organizing) classes in ALL CAPS. */
export function displayName(kind: string): string {
  const d = getKind(kind);
  return d.abstract ? d.label.toUpperCase() : d.label;
}

export function subclasses(kind: string): NodeKindDef[] {
  return allKinds().filter((d) => d.extends === kind);
}

export function scopeOf(kind: string): 'stage' | 'global' {
  return kindChain(kind).find((d) => d.scope)?.scope ?? 'stage';
}

export function kernelOwned(kind: string, key: string): boolean {
  return kindChain(kind).some((d) => d.kernelWrites?.includes(key));
}

/**
 * Which behaviors own a field (CONTRACTS.md D6). `velocity` may be split
 * across owners by sub-field: Move owns velocity.x, Jump owns velocity.y.
 */
export function fieldOwners(kind: string, key: string): { action: string; part?: string }[] {
  const owners: { action: string; part?: string }[] = [];
  if (kernelOwned(kind, key)) owners.push({ action: 'Kernel' });
  // Animation rules pick the clip: the engine writes `animation` for them.
  if (key === 'animation' && animRulesOf(kindChain(kind).map((d) => d.kind)).rules.length) owners.push({ action: 'Animation rules' });
  for (const { behavior: b } of effectiveBehaviors(kind)) {
    for (const w of ruleList(b, 'writes')) {
      const [root, part] = w.split('.');
      if (root === key) owners.push({ action: b.name, part });
    }
  }
  return owners;
}
