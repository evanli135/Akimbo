// The Guide's seven how-tos, each built from a new project exactly as its page says, through
// the editor's own actions (test/developer.ts). Every contract must be one the editor accepts.
//
// Each writes the scene the editor hands the engine to engine/crates/behaviors/tests/fixtures/
// howto_<slug>.json; engine/crates/behaviors/tests/howto.rs plays it with the shipped code.
// With AKIMBO_WRITE_EXAMPLES=1 it also writes the finished save files to editor/examples/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { developer } from './developer';
import { activeStage } from '../src/renderer/src/model/store';
import { buildScene } from '../src/renderer/src/engine/scene';
import { SPRITES } from '../src/renderer/src/components/pixelart';
import type { ArtSheet } from '../src/renderer/src/model/art';
import { parseBehavior } from '../src/renderer/src/model/script/contract';
import { validateBehavior } from '../src/renderer/src/model/validate';

const FIXTURES = resolve(process.cwd(), '../engine/crates/behaviors/tests/fixtures');
const EXAMPLES = resolve(process.cwd(), 'examples');

type Dev = ReturnType<typeof developer>;
type Entity = { id: string; name: string; chain: string[]; fields: Record<string, unknown>; pool?: boolean; behaviors?: { key: string }[]; tiles?: { palette: { kind?: string; class?: string }[] } };

function finish(d: Dev, slug: string) {
  const scene = JSON.parse(buildScene(d.project, activeStage(d.state)));
  mkdirSync(FIXTURES, { recursive: true });
  writeFileSync(resolve(FIXTURES, `howto_${slug}.json`), JSON.stringify(scene, null, 1) + '\n');
  if (process.env.AKIMBO_WRITE_EXAMPLES) writeFileSync(resolve(EXAMPLES, `${d.project.id}.akimbo.json`), JSON.stringify({ ...d.project, version: 6 }, null, 2) + '\n');
  return scene as { entities: Entity[]; bindings: Record<string, string[]> };
}
const byClass = (scene: { entities: Entity[] }, c: string) => scene.entities.filter((e) => e.chain[0] === c);

/** The page's opening: ground top is y 20 here, the player starts at x 3. */
const NEW = (name: string, slug: string) => developer(`How-to: ${name}`, `howto-${slug}`);

// ── 1. Treasure Block: a Ground subclass, two fields. No code. ──────────────
export function treasureBlock() {
  const d = NEW('Treasure Block', 'treasure-block');
  d.newClass('Ground', 'UsedBlock');
  d.sprite('UsedBlock', 'block_spent');
  d.newClass('Ground', 'CoinBlock');
  d.sprite('CoinBlock', 'block_treasure');
  d.set('CoinBlock', { drops: 'Coin', becomes: 'UsedBlock' });
  // Any pickup works: a block that pops out three coins, one per hit.
  d.newClass('CoinBlock', 'MultiCoinBlock');
  d.set('MultiCoinBlock', { drop_count: 3 });
  // Bottoms 2 tiles up (hit from below), tops 3 up (hop on to grab what popped out).
  d.paint('Ground', 'CoinBlock', [[5, 17], [9, 17]]);
  d.paint('Ground', 'MultiCoinBlock', [[7, 17]]);
  return d;
}

test('how-to: a treasure block from Ground, with no code', () => {
  const scene = finish(treasureBlock(), 'treasure_block');
  const map = scene.entities.find((e) => e.name === 'Ground')!;
  assert.ok(JSON.stringify(map.tiles).includes('CoinBlock'), 'painted into the ground');
  assert.ok(byClass(scene, 'Coin').some((e) => e.pool), 'the engine pools coins for the block to drop');
});

// ── 2. Fire Slime: an Enemy subclass that spits embers. One behavior. ───────
export function fireSlime() {
  const d = NEW('Fire Slime', 'fire-slime');
  d.newClass('Projectile', 'Ember');
  d.sprite('Ember', 'fireball');
  d.set('Ember', { team: 'Enemy', speed: 6, lifetime: 3, contact_damage: 1 });
  d.newClass('Enemy', 'FireSlime');
  d.sprite('FireSlime', 'cinder_slime');
  d.set('FireSlime', { health: 2, stompable: true, contact_damage: 1, speed: 1.5 });
  d.behavior('FireSlime', `behavior FireSlime.Spit
  runs every 2 s
  reads Player
  spawns Ember, up to 3 at a time
  intent: If the player is within 8 tiles, spit an Ember from my middle straight at the player.`);
  d.place('FireSlime', { position: { x: 14, y: 20 } }, 'Fire Slime');
  return d;
}

test('how-to: a fire slime that spits embers', () => {
  const scene = finish(fireSlime(), 'fire_slime');
  const slime = scene.entities.find((e) => e.name === 'Fire Slime')!;
  assert.ok(slime.behaviors!.some((b) => b.key === 'FireSlime.Spit'));
  assert.ok(slime.behaviors!.some((b) => b.key === 'Enemy.Patrol'), 'it still patrols, inherited from Enemy');
  assert.ok(byClass(scene, 'Ember').filter((e) => e.pool).length >= 3, 'a pool of embers to spit');
});

// ── 3. Hammer and Umbrella: two power-ups, two forms. ───────────────────────
export function hammerUmbrella() {
  const d = NEW('Hammer and Umbrella', 'hammer-umbrella');
  // The hammer the player throws: a projectile with gravity, so it arcs.
  d.newClass('Projectile', 'ThrownHammer');
  d.sprite('ThrownHammer', 'thrown_hammer');
  d.set('ThrownHammer', { team: 'Player', gravity_scale: 1, contact_damage: 2, pierce: 2, lifetime: 3, size: { x: 0.7, y: 0.7 } });
  // The forms.
  // Only the hammer form smashes bricks: the plain Player bonks them.
  d.set('Player', { breaks_blocks: false });
  d.newClass('Player', 'HammerPlayer');
  d.sprite('HammerPlayer', 'hammer_player');
  d.set('HammerPlayer', { breaks_blocks: true, attack_input: '' });
  d.behavior('HammerPlayer', `behavior HammerPlayer.Throw
  runs when Keyboard.attack.pressed
  spawns ThrownHammer, up to 2 at a time
  intent: Toss a hammer forward and up from my head, so it arcs: 5 tiles/s forward, 11 up.`);
  d.newClass('Player', 'UmbrellaPlayer');
  d.sprite('UmbrellaPlayer', 'umbrella_player');
  d.set('UmbrellaPlayer', { gravity_scale: 0.3, air_control: 1 });
  // The pickups.
  d.newClass('PowerUp', 'Hammer');
  d.sprite('Hammer', 'hammer');
  d.set('Hammer', { duration: 10 });
  d.newClass('PowerUp', 'Umbrella');
  d.sprite('Umbrella', 'umbrella');
  d.set('Umbrella', { duration: 10 });
  // What picking one up means, on the Player.
  d.behavior('Player', `behavior Player.HammerPower
  runs when PoweredUp, only if event.power is "Hammer"
  emits Wrap
  wraps into HammerPlayer
  intent: Become a HammerPlayer for event.duration seconds.`);
  d.behavior('Player', `behavior Player.UmbrellaPower
  runs when PoweredUp, only if event.power is "Umbrella"
  emits Wrap
  wraps into UmbrellaPlayer
  intent: Become an UmbrellaPlayer for event.duration seconds.`);
  d.place('Hammer', { position: { x: 7, y: 20 } }, 'Hammer');
  d.place('Umbrella', { position: { x: 16, y: 20 } }, 'Umbrella');
  d.paint('Ground', 'Brick', [[9, 17], [10, 17]]);
  return d;
}

test('how-to: a hammer to throw and an umbrella to float', () => {
  const scene = finish(hammerUmbrella(), 'hammer_umbrella');
  const player = byClass(scene, 'Player').find((e) => !e.pool)! as Entity & { forms?: { class: string }[] };
  assert.deepEqual(player.forms?.map((f) => f.class).sort(), ['HammerPlayer', 'UmbrellaPlayer'], 'the player can become either');
  assert.ok(byClass(scene, 'ThrownHammer').some((e) => e.pool), "the hammer form's throws are pooled for the player");
});

// ── 4. Fire Flower: from a block, become FirePlayer, throw fireballs. ───────
export function fireFlower() {
  const d = NEW('Fire Flower', 'fire-flower');
  d.newClass('Projectile', 'Fireball');
  d.sprite('Fireball', 'fireball');
  d.set('Fireball', { team: 'Player', speed: 11, lifetime: 1.5, contact_damage: 1 });
  d.newClass('Player', 'FirePlayer');
  d.sprite('FirePlayer', 'fire_player');
  d.set('FirePlayer', { attack_input: '' });
  d.behavior('FirePlayer', `behavior FirePlayer.Throw
  runs when Keyboard.attack.pressed
  spawns Fireball, up to 2 at a time
  intent: Throw a Fireball the way I'm facing, from chest height just in front of me.`);
  d.behavior('FirePlayer', `behavior FirePlayer.Douse
  runs when Hit
  emits Unwrap
  intent: Getting hit puts the fire out: stop being a FirePlayer.`);
  d.newClass('PowerUp', 'FireFlower');
  d.sprite('FireFlower', 'fire_flower');
  d.set('FireFlower', { duration: 0 });
  d.behavior('Player', `behavior Player.FirePower
  runs when PoweredUp, only if event.power is "FireFlower"
  emits Wrap
  wraps into FirePlayer
  intent: Become a FirePlayer until something undoes it (seconds 0).`);
  // It comes out of a block, like a coin does (see Treasure Block).
  d.newClass('Ground', 'UsedBlock');
  d.sprite('UsedBlock', 'block_spent');
  d.newClass('Ground', 'FlowerBlock');
  d.sprite('FlowerBlock', 'block_treasure');
  d.set('FlowerBlock', { drops: 'FireFlower', becomes: 'UsedBlock' });
  d.paint('Ground', 'FlowerBlock', [[6, 17]]);
  return d;
}

test('how-to: a fire flower from a block, and fireballs', () => {
  const scene = finish(fireFlower(), 'fire_flower');
  assert.ok(byClass(scene, 'FireFlower').some((e) => e.pool), 'the block has a flower to drop');
  assert.ok(byClass(scene, 'Fireball').some((e) => e.pool), 'fireballs are ready for the FirePlayer form');
});

// ── 5. Chest: an Area you open with E; a sword inside. ──────────────────────
/** The chest's art with an `open` clip, as drawn in the Art Studio (Animation tab → Edit a copy). */
export function chestArt(): ArtSheet {
  const base = (SPRITES as Record<string, { palette: Record<string, string>; rows: string[] }>).chest;
  const open = [
    '................',
    '..kkkkkkkkkkkk..',
    '.kagaaaaaaaagak.',
    '.kwgwwwwwwwwgwk.',
    '.kkkkkkkkkkkkkk.',
    '.kddyddyddyddyk.',
    '.kyyyoyyyyoyyyk.',
    '.kkkkkkkkkkkkkk.',
    '.kwgwwwwwwwwgwk.',
    '.kwgwwwwwwwwgwk.',
    '.kwgwwwwwwwwgwk.',
    '.kwgwwwwwwwwgwk.',
    '.kdgddddddddgdk.',
    '.kdoddddddddodk.',
    '.kkkkkkkkkkkkkk.',
    '................',
  ];
  return { w: 16, h: 16, palette: { ...base.palette }, rows: [...base.rows], clips: { idle: { fps: 1, loop: true, frames: [[...base.rows]] }, open: { fps: 1, loop: false, frames: [open] } } };
}

export function chest() {
  const d = NEW('Chest', 'chest');
  d.bind('interact', ['E']);
  d.newClass('Area', 'Chest');
  d.run({ type: 'setArt', name: 'chest', sheet: chestArt(), label: 'Copy chest into the project' });
  d.sprite('Chest', 'chest');
  d.set('Chest', { z_index: -1 }); // drawn behind the player
  d.field('Chest', 'opened', 'bool', { group: 'Chest', hint: 'Opened already.' });
  d.run({ type: 'setAnimations', kind: 'Chest', rules: [{ clip: 'open', when: 'opened' }, { clip: 'idle', when: '' }] });
  d.run({ type: 'registerClass', kind: 'Sword' });
  d.set('Sword', { damage: 2, range: 1.5 }); // better than bare hands (1)
  d.behavior('Chest', `behavior Chest.Open
  runs on touching Player, only if not opened
  reads Keyboard.interact
  writes opened
  spawns Sword, up to 1 at a time
  intent: When interact is pressed, open: set opened, and a Sword appears where I am.`);
  d.place('Chest', { position: { x: 9, y: 20 }, size: { x: 1, y: 1 } }, 'Chest');
  return d;
}

test('how-to: a chest that opens with E and holds a sword', () => {
  const scene = finish(chest(), 'chest');
  assert.equal(scene.bindings.interact[0], 'E');
  const box = scene.entities.find((e) => e.name === 'Chest')! as Entity & { animate?: { clip: string }[]; sprite?: string };
  assert.deepEqual(box.animate?.map((r) => r.clip), ['open', 'idle'], 'the engine plays open once opened');
  assert.ok(byClass(scene, 'Sword').some((e) => e.pool), 'a sword waits inside');
});

// ── 6. Extra Heart: a power-up that raises max_health. ──────────────────────
export function extraHeart() {
  const d = NEW('Extra Heart', 'extra-heart');
  d.field('Player', 'max_health', 'int', { group: 'Combat', default: 3, hint: 'Healing stops here. The engine reads it.' });
  d.newClass('PowerUp', 'Heart');
  d.sprite('Heart', 'heart');
  d.set('Heart', { duration: 0 });
  d.behavior('Player', `behavior Player.ExtraHeart
  runs when PoweredUp, only if event.power is "Heart"
  writes max_health
  sends Change to itself
  after running, max_health is at most 10
  intent: One more heart: raise max_health by 1 (up to 10), and heal 1 (Change health by 1).`);
  // A row of hearts at the top left of the screen.
  d.newClass('TextBox', 'HeartsHUD');
  d.behavior('HeartsHUD', `behavior HeartsHUD.Show
  runs every tick
  reads Player
  writes text
  intent: Show the player's hearts: one ♥ per point of health, then one ♡ for each missing up to max_health.`);
  d.place('HeartsHUD', { position: { x: 0.5, y: 1 }, on_screen: true, text: '', text_align: 'Left', text_color: '#ff4d6d', text_size: 2 }, 'Hearts');
  d.place('Heart', { position: { x: 8, y: 20 } }, 'Heart');
  return d;
}

test('how-to: an extra heart that raises max health', () => {
  const scene = finish(extraHeart(), 'extra_heart');
  const player = byClass(scene, 'Player').find((e) => !e.pool)!;
  assert.equal(player.fields.max_health, 3);
  assert.ok(player.behaviors!.some((b) => b.key === 'Player.ExtraHeart'));
});

// ── 7. Friendly NPC: a Body that talks, a text box that shows it. ───────────
export function npc() {
  const d = NEW('Friendly NPC', 'npc');
  d.run({ type: 'registerClass', kind: 'Game' }); // Library → Game: it holds pause (time_scale)
  d.bind('interact', ['E']);
  d.newClass('TextBox', 'DialogueBox');
  d.run({ type: 'addEvent', kind: 'DialogueBox', event: { name: 'Say', description: 'Show this text in the dialogue box; empty text closes it.', data: [{ key: 'text', type: 'text' }] } });
  d.behavior('DialogueBox', `behavior DialogueBox.Show
  runs when Say
  writes text, visible
  keeps running while the game is paused
  intent: Show the said text; hide when it's empty.`);
  d.newClass('Body', 'Villager');
  d.sprite('Villager', 'ranger_player');
  d.set('Villager', { team: 'Neutral' });
  d.field('Villager', 'lines', 'textList', { group: 'Talk', hint: 'What it says, in order.' });
  d.field('Villager', 'line', 'int', { group: 'Talk', hint: 'The next line to say.' });
  d.field('Villager', 'reach', 'float', { group: 'Talk', default: 1.5, unit: 'tiles', hint: 'How close the player must be.' });
  d.behavior('Villager', `behavior Villager.Talk
  runs when Keyboard.interact.pressed
  reads Player, Game
  writes line
  emits Say, Change
  keeps running while the game is paused
  intent: Within reach of the player, say the next line and pause the game; after the last, close and unpause.`);
  d.place('DialogueBox', { position: { x: 10, y: 9 }, on_screen: true, text: '', visible: false, panel_opacity: 0.85, text_width: 16 }, 'Dialogue');
  d.place('Villager', { position: { x: 9, y: 20 }, lines: ['Hello, traveller!', 'Slimes past the wall. Stomp them!', 'Good luck.'] }, 'Villager');
  return d;
}

test('how-to: a friendly NPC with dialogue', () => {
  const scene = finish(npc(), 'npc');
  const v = scene.entities.find((e) => e.name === 'Villager')!;
  assert.deepEqual(v.fields.lines, { list: ['Hello, traveller!', 'Slimes past the wall. Stomp them!', 'Good luck.'] });
  assert.equal(v.fields.team, 'Neutral');
});

test('emits and sends of the same event: the editor warns that sends would do nothing', () => {
  const d = NEW('Scratch', 'scratch');
  const parsed = parseBehavior(`behavior Player.Mixed
  runs every tick
  emits Change
  sends Change to itself
  intent: Heal.`);
  d.run({ type: 'addBehavior', kind: 'Player', template: 'blank' });
  const draft = d.project.behaviors.Player.at(-1)!;
  const { id: _id, ...contract } = parsed.behavior;
  d.run({ type: 'updateBehavior', kind: 'Player', id: draft.id, patch: { ...contract, draft: false } });
  const b = d.project.behaviors.Player.find((x) => x.name === 'Mixed')!;
  assert.ok(validateBehavior('Player', b, d.project).some((i) => /sends Change to itself` does nothing/.test(i.message)));
});
