// Fields the engine itself reads (or writes). A field's name is all the kernel
// looks at: any class that declares `collects: true` picks things up, whatever
// it's called. The Inspector badges these fields so nobody has to wonder how
// `collected` hides a coin when no behavior seems to do it.
//
// test/engineFields.test.ts reads the kernel's source and fails when this list
// and the fields the kernel touches drift apart.
import { allFields, isKindOf } from './kinds';

export interface EngineField {
  /** Which engine system uses it, e.g. "Pickups". */
  system: string;
  /** What the engine does with it, in one plain sentence. */
  does: string;
  /** The engine also changes it while the game runs. */
  writes?: boolean;
  /**
   * Some names mean different things on different classes (a Sound's `range`
   * isn't a weapon's). When set, the badge shows only where this holds.
   */
  when?: (kind: string) => boolean;
  /** Every node has it and it's obvious: explain it on hover, but no badge. */
  quiet?: boolean;
}

const has = (kind: string, key: string) => allFields(kind).some((f) => f.key === key);
const body = (kind: string) => isKindOf(kind, 'Body');
/** Something that attacks when held: it declares `attack`. */
const weapon = (kind: string) => has(kind, 'attack');
/** A flying body that ends on its own: it declares `lifetime`. */
const shot = (kind: string) => body(kind) && has(kind, 'lifetime');

export const ENGINE_FIELDS: Record<string, EngineField> = {
  // Transform and drawing
  position: { system: 'Movement', does: 'Where it is. Physics, moving platforms and pickups move it.', writes: true, quiet: true },
  visible: { system: 'Drawing', does: 'Off: not drawn and nothing touches it, but it keeps running. Pickups and deaths turn it off.', writes: true, quiet: true },
  z_index: { system: 'Drawing', does: 'Sorts what is drawn: higher in front.', quiet: true },
  texture: { system: 'Drawing', does: 'The image the renderer draws.' },
  tint: { system: 'Drawing', does: 'Multiplied over the image when drawn.' },
  flip_x: { system: 'Drawing', does: 'Mirrors the image when drawn.' },
  animation: { system: 'Animation', does: 'The clip that plays. Setting it switches clips.' },
  anim_speed: { system: 'Animation', does: 'Multiplies every clip’s frame rate.' },
  facing: { system: 'Movement', does: 'Which way it faces. Melee attacks and shots go this way; the sprite mirrors to match.' },
  // Camera and game
  follow: { system: 'Camera', does: 'The camera centers on this body every frame.' },
  zoom: { system: 'Camera', does: 'How much the camera magnifies.' },
  time_scale: { system: 'Game', does: 'How fast the whole game runs: 1 normal, 0 paused.' },
  lives: { system: 'Lives', does: 'Each death of a body with Uses Lives takes one. At 0 the game is over.', writes: true },
  starting_lives: { system: 'Lives', does: 'Lives a new game starts with. 0 turns lives off.' },
  // Text
  text: { system: 'Text', does: 'Drawn as text in the world or on screen.' },
  on_screen: { system: 'Text', does: 'On: drawn fixed to the screen. Off: placed in the world.' },
  text_size: { system: 'Text', does: 'Font scale.' },
  text_color: { system: 'Text', does: 'Text color.' },
  text_align: { system: 'Text', does: 'Line alignment.' },
  text_width: { system: 'Text', does: 'Where lines wrap.' },
  panel: { system: 'Text', does: 'The box drawn behind the text.' },
  panel_opacity: { system: 'Text', does: 'How solid that box is. 0 hides it.' },
  // Bodies
  size: { system: 'Physics', does: 'The collision box used for touching, standing and hitting.' },
  radius: { system: 'Physics', does: 'Its touch area is a circle this big.' },
  velocity: { system: 'Physics', does: 'Moves it every tick. Gravity, blocks, stomps and knockback change it.', writes: true },
  gravity_scale: { system: 'Physics', does: 'How strongly gravity pulls it. 0 floats.' },
  grounded: { system: 'Physics', does: 'Set by the engine each tick: true while standing on something.', writes: true },
  platform: { system: 'Platforms', does: 'Other bodies can stand on its top and ride along.' },
  travel: { system: 'Platforms', does: 'Moves it back and forth this far from where it starts.' },
  period: { system: 'Platforms', does: 'Seconds for one trip out and back.' },
  bumps_blocks: { system: 'Blocks', does: 'Hitting a block from below bumps it: drops pop, ? blocks turn into their Becomes.' },
  breaks_blocks: { system: 'Blocks', does: 'A bump breaks breakable blocks instead of just bonking them.' },
  tiles: { system: 'Blocks', does: 'The tile grid the engine collides with.' },
  // Combat
  team: { system: 'Combat', does: 'Bodies on different teams hurt each other. Empty never fights.' },
  health: { system: 'Combat', does: 'Hits take it down; at 0 the body dies (see On Death).', writes: true },
  max_health: { system: 'Combat', does: 'A health Change can’t heal past this.' },
  on_death: { system: 'Combat', does: 'At 0 health the engine respawns it, restarts the stage, or makes it disappear.' },
  uses_lives: { system: 'Lives', does: 'Its death takes a life from Game.' },
  contact_damage: { system: 'Combat', does: 'Touching a body of another team hurts it this much.' },
  stomp_damage: { system: 'Combat', does: 'Landing on a stompable enemy hurts it this much.' },
  stompable: { system: 'Combat', does: 'Landing on it from above hurts it instead of the lander.' },
  stomp_bounce: { system: 'Combat', does: 'How high a stomp bounces the lander.' },
  invincible_time: { system: 'Combat', does: 'After a hit, further hits are ignored this long.' },
  invulnerable: { system: 'Combat', does: 'While on, no damage lands at all.' },
  knockback: { system: 'Combat', does: 'How hard a hit pushes it away.' },
  attack_input: { system: 'Combat', does: 'Pressing this Keyboard input makes it attack.' },
  attack_damage: { system: 'Combat', does: 'Damage of its melee attack.' },
  attack_range: { system: 'Combat', does: 'How far its melee attack reaches.' },
  attack_cooldown: { system: 'Combat', does: 'Wait between attacks.' },
  // Possessions
  collects: { system: 'Pickups', does: 'Touching a holdable item picks it up: coins, keys, potions, power-ups, weapons.' },
  collected: { system: 'Pickups', does: 'True: already picked up. The engine stops drawing it, nothing touches it, its behaviors stop, and it counts toward “all collected”.' },
  value: { system: 'Pickups', does: 'When it’s collected, Game adds this to coins and score.' },
  pickup_radius: { system: 'Pickups', does: 'Declaring it makes the node holdable; a collector this close picks it up.' },
  owner: { system: 'Pickups', does: 'Who holds it. The engine sets it on pickup and clears it on drop.', writes: true },
  spent: { system: 'Pickups', does: 'Used up: the engine ignores it from now on.', writes: true },
  slots: { system: 'Inventory', does: 'Declaring it makes the node a container; this many items fit.' },
  stack: { system: 'Inventory', does: 'Declaring it lets copies share a slot, this many each.' },
  drop_on_death: { system: 'Inventory', does: 'When the holder dies, its items fall to the ground.' },
  heals: { system: 'Potions', does: 'Declaring it makes the item a potion: using it restores this much health.' },
  opens: { system: 'Keys', does: 'Declaring it makes the item a key: Lock Blocks with this lock open for its holder.' },
  consumed: { system: 'Keys', does: 'The key is used up when it opens a lock.' },
  power: { system: 'Power-ups', does: 'Declaring it makes the item a power-up: picking it up sends PoweredUp to the picker with this name.' },
  duration: { system: 'Power-ups', does: 'Sent along in PoweredUp as event.duration.', when: (k) => has(k, 'power') },
  // Weapons and shots
  attack: { system: 'Weapons', does: 'Declaring it makes the item a weapon; this says how it attacks (Shoot fires shots).' },
  damage: { system: 'Combat', does: 'How much it hurts what it hits.', when: (k) => weapon(k) || shot(k) || isKindOf(k, 'Block') },
  range: { system: 'Weapons', does: 'How far the weapon reaches.', when: weapon },
  cooldown: { system: 'Weapons', does: 'Wait between attacks with it.', when: weapon },
  ammo: { system: 'Weapons', does: 'Each shot uses one; at 0 it stops firing. -1 never runs out.', writes: true },
  lifetime: { system: 'Shots', does: 'The engine removes it this many seconds after it appears.', when: body },
  speed: { system: 'Shots', does: 'How fast a fired shot flies.', when: shot },
  pierce: { system: 'Shots', does: 'Bodies a shot passes through before it’s spent.' },
};

/** What the engine does with this field on this class, or null if it never looks. */
export function engineField(kind: string, key: string): EngineField | null {
  const e = ENGINE_FIELDS[key];
  if (!e) return null;
  return !e.when || e.when(kind) ? e : null;
}
