// The MVP's talking NPC, chest and shop, built the way a developer would: through the editor's
// own actions (the ones the Inspector and Behaviors tab dispatch), with contracts typed in Akimbo
// Script. Nothing here is a Shop, Chest or Dialogue node: only general classes, fields, events and rules.
//
// It checks every contract is one the editor accepts, then writes the scene the editor hands the
// engine to engine/crates/behaviors/tests/fixtures/mvp_scene.json. The kernel test
// engine/crates/behaviors/tests/mvp.rs plays that scene with code like an agent would write.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { reducer, initialState, activeStage, type EditorAction, type EditorState } from '../src/renderer/src/model/store';
import { syncProject } from '../src/renderer/src/model/kinds';
import { parseBehavior } from '../src/renderer/src/model/script/contract';
import { validateBehavior } from '../src/renderer/src/model/validate';
import { buildScene } from '../src/renderer/src/engine/scene';
import type { FieldDef, FieldValue } from '../src/renderer/src/model/types';
import { newField } from '../src/renderer/src/model/extend';
import { paintCell } from '../src/renderer/src/model/terrain';

// npm test runs from editor/.
const FIXTURE = resolve(process.cwd(), '../engine/crates/behaviors/tests/fixtures/mvp_scene.json');

function developer() {
  let s: EditorState = initialState();
  syncProject(s.project);
  const run = (a: EditorAction) => {
    const before = s.refused?.n;
    s = reducer(s, a);
    syncProject(s.project); // the app re-syncs the registry on every render
    assert.equal(s.refused?.n, before, `the editor refused ${a.type}: ${s.refused?.text}`);
  };
  /** New class from the Library's "New subclass", renamed. */
  const newClass = (base: string, name: string) => {
    run({ type: 'addClass', base });
    const made = (s.selection as { kind: string }).kind;
    run({ type: 'renameClass', kind: made, name });
  };
  const field = (kind: string, key: string, type: FieldDef['type'], extra: Partial<FieldDef> = {}) => run({ type: 'addField', kind, field: newField(key, type, extra) });
  /** A behavior from the Behaviors tab, its contract typed as Akimbo Script, then published. */
  const behavior = (kind: string, script: string) => {
    const parsed = parseBehavior(script);
    assert.deepEqual(parsed.issues.map((i) => i.message), [], `script for ${parsed.behavior.name}`);
    run({ type: 'addBehavior', kind, template: 'blank' });
    const draft = s.project.behaviors[kind].at(-1)!;
    const { id: _id, ...contract } = parsed.behavior;
    run({ type: 'updateBehavior', kind, id: draft.id, patch: { ...contract, draft: false } });
    const b = s.project.behaviors[kind].find((x) => x.name === parsed.behavior.name)!;
    // Not even a warning: the editor should see nothing wrong with any of these.
    const issues = validateBehavior(kind, b, s.project);
    assert.deepEqual(issues.map((e) => `${e.level}: ${e.message}`), [], `${kind}.${b.name} is a contract the editor accepts`);
  };
  const place = (kind: string, values: Record<string, FieldValue>) => {
    run({ type: 'addNode', kind, parentId: activeStage(s).rootId, values });
    return (s.selection as { id: string }).id;
  };
  const global = (kind: string) => Object.values(s.project.globals).find((g) => g.kind === kind)!;
  return { run, newClass, field, behavior, place, global, get state() { return s; } };
}

test('a talking NPC, a chest and a shop need only general pieces', () => {
  const d = developer();
  for (const k of ['Game', 'TextBox', 'Potion', 'Key']) d.run({ type: 'registerClass', kind: k });

  // Two more inputs: talk/open/buy, and moving up a menu.
  const kb = d.global('Keyboard');
  d.run({ type: 'setField', target: 'global', id: kb.id, key: 'bindings', value: { ...(kb.values.bindings as object ?? {}), left: ['ArrowLeft', 'A'], right: ['ArrowRight', 'D'], jump: ['Space', 'W'], down: ['ArrowDown', 'S'], attack: ['X', 'J'], pause: ['Escape'], interact: ['E'], up: ['ArrowUp'] } });

  // ── A dialogue box: a text box that shows whatever it's told to say ──
  d.newClass('TextBox', 'DialogueBox');
  d.run({ type: 'addEvent', kind: 'DialogueBox', event: { name: 'Say', description: 'Show this text in the dialogue box; empty text closes it.', data: [{ key: 'text', type: 'text' }] } });
  d.behavior('DialogueBox', `behavior DialogueBox.Show
  runs when Say
  writes text, visible
  keeps running while the game is paused
  intent: Show the said text; hide when it's empty.`);
  const box = d.place('DialogueBox', { position: { x: 10, y: 9 }, on_screen: true, text: '', visible: false, panel_opacity: 0.85, text_width: 16 });

  // ── NPC with lines: interact near it steps through them with the game paused ──
  d.newClass('Body', 'Villager');
  d.field('Villager', 'lines', 'textList', { group: 'Talk' });
  d.field('Villager', 'line', 'int', { group: 'Talk', hint: 'The next line to say.' });
  d.field('Villager', 'reach', 'float', { group: 'Talk', default: 1.5, unit: 'tiles' });
  d.behavior('Villager', `behavior Villager.Talk
  runs when Keyboard.interact.pressed
  reads Player, Game
  writes line
  emits Say, Change
  keeps running while the game is paused
  intent: Within reach of the player, say the next line and pause the game; after the last, close and unpause.`);

  // ── Chest: interact near it once to open it and pop out what's inside ──
  d.newClass('Area', 'Chest');
  d.field('Chest', 'opened', 'bool');
  d.behavior('Chest', `behavior Chest.Open
  runs when Keyboard.interact.pressed
  reads Player
  writes opened, animation
  spawns Potion, up to 1 at a time
  runs at most once
  intent: When the player is in the chest, open it and a Potion appears in it.`);

  // ── Shop: an NPC with stock and prices; up/down chooses, interact buys ──
  d.newClass('Body', 'Merchant');
  d.field('Merchant', 'stock', 'textList', { group: 'Shop' });
  d.field('Merchant', 'prices', 'numberList', { group: 'Shop' });
  d.field('Merchant', 'choice', 'int', { group: 'Shop' });
  d.field('Merchant', 'open', 'bool', { group: 'Shop' });
  d.behavior('Merchant', `behavior Merchant.Trade
  runs every tick
  reads Keyboard.interact, Keyboard.up, Keyboard.down, Player, Game
  writes choice, open
  emits Say, Change
  spawns Potion, Key, up to 1 at a time
  keeps running while the game is paused
  intent: Interact nearby opens the menu (pauses). Up/down picks; interact buys if the player has the coins: take them, give the item at the player.`);

  // On the flat ground between the wall at x 26 and the step at x 44 (the ground's top is y 20).
  d.place('Villager', { position: { x: 31, y: 19.5 }, lines: ['Hello, traveller!', 'The bridge is out.', 'Take care.'] });
  d.place('Chest', { position: { x: 35, y: 19.5 }, size: { x: 1, y: 1 } });
  d.place('Merchant', { position: { x: 40, y: 19.5 }, stock: ['Potion', 'Key'], prices: [3, 8] });
  d.run({ type: 'setField', target: 'global', id: d.global('Game').id, key: 'coins', value: 10 });

  const p = d.state.project;
  const scene = JSON.parse(buildScene(p, activeStage(d.state)));
  // The pieces arrive in the scene the engine loads.
  const villager = scene.entities.find((e: { chain: string[] }) => e.chain[0] === 'Villager');
  assert.deepEqual(villager.fields.lines, { list: ['Hello, traveller!', 'The bridge is out.', 'Take care.'] });
  assert.ok(scene.entities.some((e: { pool?: boolean; chain: string[] }) => e.pool && e.chain[0] === 'Key'), 'the shop gets a pool of Keys to hand out');
  assert.equal(scene.bindings.interact[0], 'E');
  assert.ok(box);
  mkdirSync(dirname(FIXTURE), { recursive: true });
  writeFileSync(FIXTURE, JSON.stringify(scene, null, 1) + '\n');
});

test('a behavior that sends Change without reading Game is warned it can’t find the Game', () => {
  const d = developer();
  d.newClass('Body', 'Seller');
  const b = parseBehavior(`behavior Seller.Sell
  runs when Keyboard.interact.pressed
  reads Player
  emits Change
  intent: Take a coin.`).behavior;
  const warn = (x: typeof b) => validateBehavior('Seller', x, d.state.project).map((i) => i.message).filter((m) => m.includes('read Game'));
  assert.equal(warn(b).length, 1);
  const fixed = parseBehavior(`behavior Seller.Sell
  runs when Keyboard.interact.pressed
  reads Player, Game
  emits Change
  intent: Take a coin.`).behavior;
  assert.equal(warn(fixed).length, 0);
});

const COMBAT_FIXTURE = resolve(process.cwd(), '../engine/crates/behaviors/tests/fixtures/mvp_combat_scene.json');

test('an enemy that shoots, and a power-up that lets the player shoot, need only general pieces', () => {
  const d = developer();
  for (const k of ['Projectile', 'PowerUp', 'TreasureBlock']) d.run({ type: 'registerClass', kind: k });

  // ── Projectiles: two Projectile classes; the kernel flies them and hurts what they hit ──
  d.newClass('Projectile', 'Spit'); // the enemy's (Projectile's team is Enemy)
  d.run({ type: 'setClassDefault', kind: 'Spit', key: 'speed', value: 8 });
  d.newClass('Projectile', 'Fireball'); // the player's
  d.run({ type: 'setClassDefault', kind: 'Fireball', key: 'team', value: 'Player' });
  d.run({ type: 'setClassDefault', kind: 'Fireball', key: 'speed', value: 14 });

  // ── An enemy that shoots at the player ──
  d.newClass('Enemy', 'Gunner');
  d.behavior('Gunner', `behavior Gunner.Shoot
  runs every 1 s
  reads Player
  spawns Spit, up to 3 at a time
  intent: Shoot a Spit straight at the player.`);

  // ── A power-up: for 5 s its holder can shoot ──
  // The Fire Flower only says "FireFlower, 5 s". The Player decides what that means: it becomes a
  // FirePlayer (a subclass with can_shoot on) for that long. No power is built into the engine.
  d.field('Player', 'can_shoot', 'bool', { group: 'Powers', hint: 'On while powered up with fire.' });
  d.behavior('Player', `behavior Player.Shoot
  runs when Keyboard.attack.pressed, only if can_shoot
  spawns Fireball, up to 2 at a time
  intent: Throw a Fireball the way the player faces.`);
  d.newClass('Player', 'FirePlayer');
  d.run({ type: 'setClassDefault', kind: 'FirePlayer', key: 'can_shoot', value: true });
  d.behavior('Player', `behavior Player.PowerUp
  runs when PoweredUp, only if event.power is "FireFlower"
  emits Wrap
  wraps into FirePlayer
  intent: Become a FirePlayer for as long as the power lasts (event.duration seconds).`);
  d.newClass('PowerUp', 'FireFlower');
  d.run({ type: 'setClassDefault', kind: 'FireFlower', key: 'duration', value: 5 });
  // Treasure Blocks can drop it (hit from below), like any pickup: paint one, set what it drops.
  d.run({ type: 'setClassDefault', kind: 'TreasureBlock', key: 'drops', value: 'FireFlower' });
  const ground = Object.values(activeStage(d.state).nodes).find((n) => n.kind === 'Tilemap' && n.name === 'Ground')!;
  d.run({ type: 'setFields', target: 'instance', id: ground.id, values: paintCell(ground, 30, 16, 'TreasureBlock')!, label: 'Paint' });

  const player = Object.values(activeStage(d.state).nodes).find((n) => n.kind === 'Player')!;
  d.run({ type: 'setField', target: 'instance', id: player.id, key: 'health', value: 50 });
  d.place('FireFlower', { position: { x: 34, y: 19.5 } });
  d.place('Gunner', { position: { x: 41, y: 19.5 }, facing: 'Left' });

  const scene = JSON.parse(buildScene(d.state.project, activeStage(d.state)));
  const pools = (cls: string) => scene.entities.filter((e: { pool?: boolean; chain: string[] }) => e.pool && e.chain[0] === cls).length;
  assert.equal(pools('Spit'), 3, 'the Gunner gets 3 Spits to fire');
  assert.ok(pools('Fireball') >= 2, 'the Player gets Fireballs to throw');
  assert.ok(pools('FireFlower') >= 1, 'the Treasure Block gets a Fire Flower to drop');
  const flower = scene.entities.find((e: { pool?: boolean; chain: string[] }) => !e.pool && e.chain[0] === 'FireFlower');
  assert.equal(flower.fields.duration, 5);
  const placed = scene.entities.find((e: { pool?: boolean; chain: string[] }) => !e.pool && e.chain[0] === 'Player');
  assert.deepEqual(placed.forms.map((f: { class: string }) => f.class), ['FirePlayer'], 'the Player can become a FirePlayer');
  writeFileSync(COMBAT_FIXTURE, JSON.stringify(scene, null, 1) + '\n');
});
