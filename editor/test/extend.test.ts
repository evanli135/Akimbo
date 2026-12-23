// Extending classes: fields, events with data, trigger conditions.
// The critical-hit test builds a mechanic Akimbo has no special support for,
// using only these general pieces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProject } from '../src/renderer/src/model/project';
import { behavior, item } from '../src/renderer/src/model/contracts';
import { allFields, classDefault, inheritedDefault, syncProject } from '../src/renderer/src/model/kinds';
import { addEvent, addField, declared, editEvent, fieldNameProblem, newField, removeField, renameClass, updateEvent, updateField } from '../src/renderer/src/model/extend';
import { eventCatalog } from '../src/renderer/src/model/events';
import { validateBehavior } from '../src/renderer/src/model/validate';
import { buildScene } from '../src/renderer/src/engine/scene';
import { buildShipRequest, contractHash, shipStatus } from '../src/renderer/src/governance/brief';
import type { Lock } from '../src/shared/governance';
import { parseBehavior, printBehavior } from '../src/renderer/src/model/script/contract';
import { classScript as printClass } from '../src/renderer/src/model/script/classScript';
import type { Project } from '../src/renderer/src/model/types';

function sceneOf(p: Project) {
  syncProject(p);
  return JSON.parse(buildScene(p, p.stages[0]));
}

test('a class declares its own fields; they reach instances, the scene and the agents', () => {
  let p = sampleProject();
  p = addField(p, 'Slime', newField('crit_bonus', 'float', { hint: 'Extra damage from a hit on the head.', default: 2 }));
  syncProject(p);
  assert.ok(allFields('Slime').some((f) => f.key === 'crit_bonus'));
  const slime = sceneOf(p).entities.find((e: { chain: string[] }) => e.chain[0] === 'Slime');
  assert.equal(slime.fields.crit_bonus, 2);
  const brief = buildShipRequest(p).nodes.find((n) => n.kind === 'Slime')!;
  assert.equal(brief.fields.find((f) => f.key === 'crit_bonus')!.hint, 'Extra damage from a hit on the head.');
});

test('field names must be new to the class, its parents and its subclasses', () => {
  const p = sampleProject();
  syncProject(p);
  assert.match(fieldNameProblem(p, 'Slime', 'speed')!, /already has/); // inherited from Enemy
  assert.match(fieldNameProblem(p, 'Slime', 'Bad Name')!, /lowercase/);
  assert.match(fieldNameProblem(p, 'Slime', 'event')!, /built-in name/);
  assert.equal(fieldNameProblem(p, 'Slime', 'weak_spot'), null);
});

test('renaming a field updates contracts, defaults and instances; removing one leaves a visible error', () => {
  let p = sampleProject();
  p = addField(p, 'Slime', newField('hop_power', 'float', { default: 9 }));
  p.classDefaults.Slime = { ...(p.classDefaults.Slime ?? {}), hop_power: 11 };
  const node = Object.values(p.stages[0].nodes).find((n) => n.kind === 'Slime')!;
  node.values.hop_power = 12;
  p.behaviors.Slime.push(
    behavior('Boing', { kind: 'tick', where: 'hop_power > 3 and other.hop_power > 1' }, {
      rules: [item('writes', { fields: ['velocity.y'] }), item('clamp', { field: 'velocity.y', min: '-hop_power', max: '0' })],
      checks: [item('always', { expr: 'velocity.y is at least -hop_power' })],
    }),
  );
  p = updateField(p, 'Slime', 'hop_power', { key: 'bounce' });
  const b = p.behaviors.Slime.find((x) => x.name === 'Boing')!;
  assert.equal(b.trigger.where, 'bounce > 3 and other.hop_power > 1', '`other.hop_power` is another node: untouched');
  assert.equal(b.rules[1].params.min, '-bounce');
  assert.equal(b.checks[0].params.expr, 'velocity.y is at least -bounce');
  assert.equal(p.classDefaults.Slime.bounce, 11);
  assert.equal(Object.values(p.stages[0].nodes).find((n) => n.id === node.id)!.values.bounce, 12);

  p = removeField(p, 'Slime', 'bounce');
  syncProject(p);
  assert.equal(p.classDefaults.Slime.bounce, undefined);
  const issues = validateBehavior('Slime', p.behaviors.Slime.find((x) => x.name === 'Boing')!, p);
  assert.ok(issues.some((i) => i.level === 'error' && /bounce/.test(i.message)), JSON.stringify(issues));
});

test('a class declares events with data; renaming one updates every trigger, emits and checkpoint', () => {
  let p = sampleProject();
  p = addEvent(p, 'Slime', { name: 'Splat', description: 'A slime burst.', data: [{ key: 'size', type: 'number' }] });
  p.behaviors.Slime.push(behavior('Burst', { kind: 'tick' }, { rules: [item('emits', { events: ['Splat'] })], checks: [item('on', { event: 'Splat', expr: 'alive' })] }));
  p.behaviors.Coin = [behavior('React', { kind: 'event', event: 'Splat', where: 'event.size > 1' })];
  syncProject(p);
  const splat = eventCatalog(p).find((e) => e.name === 'Splat')!;
  assert.equal(splat.source, 'declared');
  // The kernel is told the event and its data (other classes may declare events of their own).
  assert.deepEqual(sceneOf(p).events.find((e: { name: string }) => e.name === 'Splat'), { name: 'Splat', data: [{ key: 'size', type: 'number' }] });

  p = updateEvent(p, 'Slime', 'Splat', { name: 'Burst' });
  const burst = p.behaviors.Slime.find((b) => b.name === 'Burst')!;
  assert.deepEqual(burst.rules[0].params.events, ['Burst']);
  assert.equal(burst.checks[0].params.event, 'Burst');
  assert.deepEqual(p.behaviors.Coin[0].trigger, { kind: 'event', event: 'Burst', where: 'event.size > 1' });
  assert.throws(() => addEvent(p, 'Slime', { name: 'Hit', description: '' }), /built-in/);
});

test('trigger conditions: printed and parsed as script, checked against the event’s data', () => {
  const p = sampleProject();
  syncProject(p);
  const b = behavior('Crit', { kind: 'event', event: 'Hit', where: 'event.height is at least 0.7' }, { rules: [item('emits', { events: ['Damage'] })] });
  const script = printBehavior(b, 'Slime');
  assert.match(script, /runs when Hit, only if event\.height is at least 0\.7/);
  const back = parseBehavior(script);
  assert.deepEqual(back.behavior?.trigger, b.trigger, JSON.stringify(back.issues));

  assert.deepEqual(validateBehavior('Slime', b, p), []);
  const typo = { ...b, trigger: { kind: 'event' as const, event: 'Hit', where: 'event.hieght > 0.7' } };
  assert.match(validateBehavior('Slime', typo, p).map((i) => i.message).join(), /event\.hieght.*doesn't carry/);
  const wrongTrigger = { ...b, trigger: { kind: 'tick' as const, where: 'event.height > 0.7' } };
  assert.match(validateBehavior('Slime', wrongTrigger, p).map((i) => i.message).join(), /only exists on event triggers/);
});

test('critical hit box, assembled from fields, a trigger condition and Damage', () => {
  let p = sampleProject();
  p = addField(p, 'Slime', newField('weak_spot', 'float', { default: 0.3, hint: 'Top fraction of the body that counts as the head.' }));
  p = addField(p, 'Slime', newField('crit_bonus', 'float', { default: 2, hint: 'Extra damage for a hit on the head.' }));
  p.behaviors.Slime.push(
    behavior('Crit', { kind: 'event', event: 'Hit', where: 'event.height is at least 1 - weak_spot' }, {
      intent: 'A hit on the head takes crit_bonus extra health.',
      rules: [item('emits', { events: ['Damage'] })],
    }),
  );
  syncProject(p);
  const crit = p.behaviors.Slime.find((b) => b.name === 'Crit')!;
  assert.deepEqual(validateBehavior('Slime', crit, p), []);

  // The engine gets the condition as a tree it enforces…
  const slime = sceneOf(p).entities.find((e: { chain: string[] }) => e.chain[0] === 'Slime');
  const spec = slime.behaviors.find((b: { key: string }) => b.key === 'Slime.Crit');
  assert.equal(spec.trigger.where_expr.k, 'ge');
  assert.deepEqual(spec.emits, ['Damage']);
  // …and the agent gets the fields' meanings and both events' data.
  const brief = buildShipRequest(p).nodes.find((n) => n.kind === 'Slime')!;
  assert.deepEqual(brief.events!.map((e) => e.name).sort(), ['Damage', 'Hit']);
  assert.ok(brief.events!.find((e) => e.name === 'Hit')!.data.some((d) => d.key === 'height'));
  assert.match(brief.behaviors.find((b) => b.key === 'Slime.Crit')!.script, /only if event\.height is at least 1 - weak_spot/);
});

test('stages: add and remove as many as you like; removing one unlinks what led to it', async () => {
  const { reducer, initialState } = await import('../src/renderer/src/model/store');
  let s = initialState();
  const first = s.project.stages[0].id;
  for (let i = 0; i < 12; i++) s = reducer(s, { type: 'addStage' });
  assert.equal(s.project.stages.length, 14);
  assert.equal(new Set(s.project.stages.map((st) => st.name)).size, 14, 'names stay unique');

  // Meadow's Goal leads to Caverns; remove Caverns.
  const caverns = s.project.stages.find((st) => st.name === 'Caverns')!;
  s = reducer(s, { type: 'setStage', id: caverns.id });
  s = reducer(s, { type: 'removeStage', id: caverns.id });
  assert.ok(!s.project.stages.some((st) => st.id === caverns.id));
  assert.notEqual(s.stageId, caverns.id, 'moved to a neighbour');
  const goal = Object.values(s.project.stages.find((st) => st.id === first)!.nodes).find((n) => n.kind === 'Goal')!;
  assert.equal(goal.values.next_stage, undefined, 'next_stage no longer points at a removed stage');

  // Remove all but one; the last can't go.
  for (const st of [...s.project.stages]) s = reducer(s, { type: 'removeStage', id: st.id });
  assert.equal(s.project.stages.length, 1);
  s = reducer(s, { type: 'addStage' });
  assert.equal(s.project.stages[1].name, 'Stage 2');
  s = reducer(s, { type: 'renameStage', id: s.project.stages[1].id, name: s.project.stages[0].name });
  assert.equal(s.project.stages[1].name, 'Stage 2', 'duplicate names are refused');
});

test('built-in classes take added fields and events too', async () => {
  const { classScript } = await import('../src/renderer/src/model/script/classScript');
  let p = sampleProject();
  syncProject(p);
  assert.match(fieldNameProblem(p, 'Body', 'speed')!, /Enemy already has/, 'built-in subclasses count');
  p = addField(p, 'Player', newField('mana', 'float', { default: 5, hint: 'Spent by spells.' }));
  p = addEvent(p, 'Player', { name: 'Cast', description: 'A spell went off.', data: [{ key: 'cost', type: 'number' }] });
  syncProject(p);
  assert.ok(allFields('Player').some((f) => f.key === 'mana'));
  assert.equal(eventCatalog(p).find((e) => e.name === 'Cast')!.owner, 'Player');
  const player = sceneOf(p).entities.find((e: { chain: string[] }) => e.chain[0] === 'Player');
  assert.equal(player.fields.mana, 5);
  assert.throws(() => addEvent(p, 'Keyboard', { name: 'Typed', description: '' }), /global/);

  const script = classScript(p, 'Player');
  assert.match(script, /^class Player extends Body/);
  assert.match(script, /field mana: float = 5 {2}# Spent by spells\./);
  assert.match(script, /event Cast with cost: float/);
  assert.match(script, /behavior Player\.Jump/);
  assert.match(classScript(p, 'Slime'), /# inherited from Enemy · .*\nbehavior Enemy\.Patrol/);

  p = removeField(p, 'Player', 'mana');
  syncProject(p);
  assert.ok(!allFields('Player').some((f) => f.key === 'mana'), 'the built-in definition is restored');
});

/** A lock that says every behavior in `p` was verified against the project as it is now. */
function lockFor(p: Project): Lock {
  const lock: Lock = { version: 1, behaviors: {} };
  for (const n of buildShipRequest(p).nodes) for (const b of n.behaviors) lock.behaviors[b.key] = { hash: b.hash, status: 'verified', file: '', shippedAt: '', by: 'stub', report: [], deps: b.deps };
  return lock;
}

test('changing what shipped code relies on sends it back, with the reason', () => {
  let p = addField(sampleProject(), 'Slime', newField('bounce', 'float', { default: 1 }));
  p = addEvent(p, 'Slime', { name: 'Landed', description: '', data: [{ key: 'speed', type: 'number' }] });
  p.behaviors.Slime.push(behavior('Squish', { kind: 'event', event: 'Landed' }, { intent: 'Flatten a little.' }));
  syncProject(p);
  const lock = lockFor(p);
  const status = (q: Project, key: string) => shipStatus(q, lock)[key];
  assert.equal(status(p, 'Slime.Hop').status, 'verified');

  // Unrelated additions don't touch verified code.
  const added = addField(p, 'Slime', newField('shine', 'bool'));
  assert.equal(status(added, 'Slime.Hop').status, 'verified');
  assert.equal(status(added, 'Enemy.Patrol').status, 'verified');

  // A field it can reach changes type, or goes away.
  const retyped = updateField(p, 'Slime', 'bounce', { type: 'int' });
  assert.equal(status(retyped, 'Slime.Hop').status, 'unshipped');
  assert.match(status(retyped, 'Slime.Hop').report.join(), /field `bounce` changed type: float → int/);
  assert.equal(status(retyped, 'Enemy.Patrol').status, 'verified', 'Enemy\'s code can\'t reach Slime\'s fields');
  assert.match(status(removeField(p, 'Slime', 'bounce'), 'Slime.Hop').report.join(), /field `bounce` no longer exists/);

  // The data of an event it runs on changes.
  const redata = updateEvent(p, 'Slime', 'Landed', { data: [{ key: 'speed', type: 'vec2' }] });
  assert.match(status(redata, 'Slime.Squish').report.join(), /event Landed now carries speed:vec2 \(was speed:number\)/);
  assert.equal(status(redata, 'Slime.Hop').status, 'verified');

  // Its class extends something else.
  const rebased = { ...p, classes: p.classes.map((c) => (c.kind === 'Slime' ? { ...c, extends: 'Body' } : c)) };
  assert.match(status(rebased, 'Slime.Hop').report.join(), /Slime now extends Body → Node2D/);
  syncProject(p);
});

test('renaming a class renames it in every contract; its own contracts keep their hashes', () => {
  let p = sampleProject();
  p.behaviors.Player.push(
    behavior('Bounce', { kind: 'touch', target: 'Slime', where: 'other.speed is above 1' }, {
      intent: 'Bounce off a Slime.',
      rules: [item('reads', { targets: ['Slime'] })],
      checks: [item('always', { expr: 'not touching Slime or velocity.y is at most 0' })],
    }),
  );
  p.classes.push({ kind: 'BigSlime', extends: 'Slime', description: '', fields: [newField('pet', 'nodeRef', { refKind: 'Slime' })] });
  syncProject(p);
  const hop = contractHash(p.behaviors.Slime[0]);
  p = renameClass(p, 'Slime', 'Blob');
  syncProject(p);
  const bounce = p.behaviors.Player.find((b) => b.name === 'Bounce')!;
  assert.deepEqual(bounce.trigger, { kind: 'touch', target: 'Blob', where: 'other.speed is above 1' });
  assert.deepEqual(bounce.rules[0].params.targets, ['Blob']);
  assert.equal(bounce.checks[0].params.expr, 'not touching Blob or velocity.y is at most 0');
  assert.equal(bounce.intent, 'Bounce off a Slime.', 'prose stays as written');
  assert.deepEqual(validateBehavior('Player', bounce, p).filter((i) => i.level === 'error'), []);
  assert.equal(p.classes.find((c) => c.kind === 'BigSlime')!.extends, 'Blob');
  assert.equal(p.classes.find((c) => c.kind === 'BigSlime')!.fields![0].refKind, 'Blob');
  assert.ok(p.stages.every((st) => Object.values(st.nodes).every((n) => n.kind !== 'Slime')));
  assert.equal(contractHash(p.behaviors.Blob[0]), hop, 'so Ship can move its code instead of rewriting it');
  // The badge says what Ship will do.
  const lock: Lock = { version: 1, behaviors: { 'Slime.Hop': { hash: hop, status: 'verified', file: '', shippedAt: '', by: 'stub', report: [] } } };
  assert.match(shipStatus(p, lock)['Blob.Hop'].report.join(), /Ship moves Slime\.Hop's verified code here/);
  syncProject(sampleProject());
});

test('a new block type made from a cell carries its values, and its fields reach the engine', async () => {
  const { reducer } = await import('../src/renderer/src/model/store');
  const { blockAt, tilemapsOf, specialOf } = await import('../src/renderer/src/model/terrain');
  let p = sampleProject();
  syncProject(p);
  const stage = p.stages[0];
  const map = tilemapsOf(stage)[0];
  // Find a painted cell, and make it a slippery one-off first.
  const rows = String(map.values.cells).split('\n');
  const y = rows.findIndex((r) => /[^. ]/.test(r));
  const x = rows[y].search(/[^. ]/);
  const base = blockAt(map, x, y)!;
  map.values.special = { ...specialOf(map), [`${x},${y}`]: { friction: 0.05 } };
  let s = { project: p, stageId: stage.id, selection: null, collapsed: {}, view: 'scene', play: 'stopped', stepNonce: 0, history: { past: [], future: [], lastKey: '', lastAt: 0 } } as never;
  s = reducer(s, { type: 'blockTypeFromCell', mapId: map.id, x, y, name: 'IcyGround' });
  p = (s as { project: Project }).project;
  syncProject(p);
  const after = p.stages[0].nodes[map.id];
  assert.equal(blockAt(after, x, y), 'IcyGround', 'the cell is repainted with the new type');
  assert.ok(!(`${x},${y}` in specialOf(after)), 'and is no longer a one-off');
  assert.equal(p.classes.find((c) => c.kind === 'IcyGround')!.extends, base);
  assert.equal(p.classDefaults.IcyGround.friction, 0.05, 'its one-off value became the class value');

  // A field added to the block class reaches the engine's palette, with the class chain.
  p = addField(p, 'IcyGround', newField('slip', 'float', { default: 0.9 }));
  const tiles = sceneOf(p).entities.find((e: { id: string }) => e.id === map.id).tiles;
  const icy = tiles.palette.find((b: { name: string }) => b.name === 'IcyGround');
  assert.equal(icy.fields.slip, 0.9);
  assert.equal(icy.friction, 0.05);
  assert.deepEqual(icy.classes.slice(-2), [base === 'Block' ? 'Block' : base, 'Block'].slice(base === 'Block' ? 1 : 0));
});

test('a behavior that spawns things: the rule round-trips through Akimbo Script and the scene gets a pool', () => {
  let p = sampleProject();
  syncProject(p);
  const fire = behavior('Fire', { kind: 'every', seconds: 1 }, { rules: [item('spawns', { classes: ['Coin'], max: 3 })] });
  const text = printBehavior(fire, 'Slime');
  assert.match(text, /spawns Coin, up to 3 at a time/);
  const back = parseBehavior(text);
  assert.deepEqual(back.behavior.rules.find((r) => r.type === 'spawns')!.params, { classes: ['Coin'], max: 3 });
  assert.equal(back.issues.length, 0);
  assert.equal(validateBehavior('Slime', fire, p).filter((i) => i.level === 'error').length, 0);
  assert.ok(validateBehavior('Slime', behavior('Bad', { kind: 'tick' }, { rules: [item('spawns', { classes: ['Ground'], max: 2 })] }), p).some((i) => /can't be spawned/.test(i.message)));

  p = { ...p, behaviors: { ...p.behaviors, Slime: [...(p.behaviors.Slime ?? []), fire] } };
  const scene = sceneOf(p);
  const slime = scene.entities.find((e: { chain: string[] }) => e.chain[0] === 'Slime');
  const pool = scene.entities.filter((e: { id: string }) => e.id.startsWith(`${slime.id}:spawn:Coin:`));
  assert.equal(pool.length, 3);
  assert.ok(pool.every((e: { pool: boolean; spawner: string; fields: { visible: boolean } }) => e.pool && e.spawner === slime.id && e.fields.visible === false));
  assert.deepEqual(slime.behaviors.find((b: { key: string }) => b.key === 'Slime.Fire').spawns, [{ class: 'Coin', max: 3 }]);
});

test('the scene tells the kernel which engine-kept numbers a Change request may adjust', () => {
  const p = sampleProject();
  const scene = sceneOf(p);
  const player = scene.entities.find((e: { chain: string[] }) => e.chain[0] === 'Player');
  assert.deepEqual(player.changeable, ['health']);
  const names = eventCatalog(p).map((e) => e.name);
  for (const n of ['Change', 'Attack', 'Spawned']) assert.ok(names.includes(n), n);
});

test('a behavior can keep running while the game is paused, and pausing is a Change to Game time_scale', () => {
  const p = sampleProject();
  syncProject(p);
  const menu = behavior('Menu', { kind: 'tick' }, { rules: [item('unpausable'), item('emits', { events: ['Change'] })] });
  const text = printBehavior(menu, 'Slime');
  assert.match(text, /keeps running while the game is paused/);
  const back = parseBehavior(text);
  assert.equal(back.issues.length, 0);
  assert.ok(back.behavior.rules.some((r) => r.type === 'unpausable'));
  const withMenu = { ...p, behaviors: { ...p.behaviors, Slime: [...(p.behaviors.Slime ?? []), menu] } };
  const slime = sceneOf(withMenu).entities.find((e: { chain: string[] }) => e.chain[0] === 'Slime');
  assert.equal(slime.behaviors.find((b: { key: string }) => b.key === 'Slime.Menu').unpausable, true);
});

test('list fields: a developer adds dialogue lines and prices, and the scene sends them as lists', () => {
  let p = sampleProject();
  p = addField(p, 'Slime', newField('lines', 'textList', { default: ['Hi!', 'Bye.'] }));
  p = addField(p, 'Slime', newField('prices', 'numberList', { default: [5, 12] }));
  const slime = sceneOf(p).entities.find((e: { chain: string[] }) => e.chain[0] === 'Slime');
  assert.deepEqual(slime.fields.lines, { list: ['Hi!', 'Bye.'] });
  assert.deepEqual(slime.fields.prices, { list: [5, 12] }, 'two numbers stay a list, not a vec2');
});

test('added fields can be organized under groups', () => {
  let p = sampleProject();
  p = addField(p, 'Player', newField('mana', 'float', { group: 'Magic' }));
  p = addField(p, 'Player', newField('mana_regen', 'float', { group: 'Magic' }));
  p = addField(p, 'Player', newField('lives', 'int'));
  syncProject(p);
  assert.equal(allFields('Player').find((f) => f.key === 'mana_regen')!.group, 'Magic');
  // Grouped first, ungrouped last (under "Added" on a built-in class), the way the Inspector lists them.
  assert.match(printClass(p, 'Player'), /# ── Magic\n {2}field mana: float = 0\n {2}field mana_regen: float = 0\n {2}# ── Added\n {2}field lives: integer = 0/);
  // Moving a field to another group, or out of every group.
  p = updateField(p, 'Player', 'lives', { group: 'Magic' });
  p = updateField(p, 'Player', 'mana', { group: undefined });
  syncProject(p);
  assert.equal(allFields('Player').find((f) => f.key === 'lives')!.group, 'Magic');
  assert.equal(declared(p, 'Player').fields.find((f) => f.key === 'mana')!.group, undefined);
  assert.equal(allFields('Player').find((f) => f.key === 'mana')!.group, 'Added', 'a built-in class lists it under Added');
});

test('a value equal to the inherited one is not stored, so it keeps following the class', async () => {
  const { reducer, initialState, activeStage } = await import('../src/renderer/src/model/store');
  let s = initialState();
  syncProject(s.project);
  const coin = Object.values(activeStage(s).nodes).find((n) => n.kind === 'Coin')!;
  const radius = () => activeStage(s).nodes[coin.id].values.radius;
  const base = classDefault('Coin', 'radius', s.project.classDefaults);
  s = reducer(s, { type: 'setField', target: 'instance', id: coin.id, key: 'radius', value: 0.9 });
  assert.equal(radius(), 0.9, 'a real override is kept');
  s = reducer(s, { type: 'setField', target: 'instance', id: coin.id, key: 'radius', value: base! });
  assert.equal(radius(), undefined, 'back to the class value: no hidden copy');
  // Subclasses follow the same rule against their parent.
  s = reducer(s, { type: 'setClassDefault', kind: 'Coin', key: 'value', value: 5 });
  assert.equal(s.project.classDefaults.Coin.value, 5);
  s = reducer(s, { type: 'setClassDefault', kind: 'Coin', key: 'value', value: inheritedDefault('Coin', 'value', s.project.classDefaults)! });
  assert.ok(!('value' in s.project.classDefaults.Coin));
});

test('every event a class sends shows up in its Events tab', async () => {
  const { undeclaredEmits } = await import('../src/renderer/src/model/events');
  let p = sampleProject();
  syncProject(p);
  // The built-in pickups, goals and areas declare what they send.
  for (const kind of ['Coin', 'Goal', 'Area']) assert.deepEqual(undeclaredEmits(p, kind), [], kind);
  assert.equal(eventCatalog(p).find((e) => e.name === 'Collected')!.owner, 'Collectible');
  // A behavior that sends an event nobody declared: listed as sent, and declaring it clears that.
  p = { ...p, behaviors: { ...p.behaviors, Slime: [...(p.behaviors.Slime ?? []), behavior('Squeal', { kind: 'tick' }, { intent: 'x', rules: [item('emits', { events: ['Squealed'] })] })] } };
  syncProject(p);
  assert.deepEqual(undeclaredEmits(p, 'Slime'), [{ name: 'Squealed', by: ['Slime.Squeal'] }]);
  p = addEvent(p, 'Slime', { name: 'Squealed', description: '', data: [] });
  syncProject(p);
  assert.deepEqual(undeclaredEmits(p, 'Slime'), []);
});

test('class names are checked against the project, not a registry synced to an older snapshot', async () => {
  const { classNameProblem } = await import('../src/renderer/src/model/store');
  const { syncProject, hasKind } = await import('../src/renderer/src/model/kinds');
  const { buildShipRequest } = await import('../src/renderer/src/governance/brief');
  const now = sampleProject();
  const before = { ...now, classes: [...now.classes, { kind: 'FireFlower', extends: 'Coin', description: '' }] };
  syncProject(now);
  // Building a plan from the older snapshot leaves the registry as it was.
  buildShipRequest(before);
  assert.equal(hasKind('FireFlower'), false);
  // Even if the registry is stale, the name is free in this project.
  syncProject(before);
  assert.equal(classNameProblem(now, 'Slime', 'FireFlower'), null);
  assert.match(classNameProblem(before, 'Slime', 'FireFlower') ?? '', /already a class called FireFlower/);
  syncProject(now);
});

test('a library event can be described and given more data; what it already carries stays', () => {
  let p = sampleProject();
  syncProject(p);
  const before = eventCatalog(p).find((e) => e.name === 'Collected')!;
  p = editEvent(p, 'Collected', { description: 'A coin was grabbed.', data: [{ key: 'combo', type: 'number', description: 'pickups in a row' }] });
  syncProject(p);
  const after = eventCatalog(p).find((e) => e.name === 'Collected')!;
  assert.equal(after.description, 'A coin was grabbed.');
  assert.deepEqual(after.data.map((d) => d.key), [...before.data.map((d) => d.key), 'combo'], 'declared data first, then the extra');
  // The engine is told, so a behavior that sends Collected with `combo` isn't faulted.
  const scene = sceneOf(p);
  assert.ok(scene.events.find((e: { name: string }) => e.name === 'Collected').data.some((d: { key: string }) => d.key === 'combo'));
  // Its declared data can't be shadowed, and the engine's own events keep their data.
  assert.throws(() => editEvent(p, 'Collected', { data: [{ key: before.data[0]?.key ?? 'value', type: 'text' }, ...(before.data.length ? [] : [{ key: 'value', type: 'text' as const }])] }), /same name/);
  assert.throws(() => editEvent(p, 'Hit', { data: [{ key: 'crit', type: 'bool' }] }), /fixed by the engine/);
  p = editEvent(p, 'Hit', { description: 'Ouch.' });
  syncProject(p);
  assert.equal(eventCatalog(p).find((e) => e.name === 'Hit')!.description, 'Ouch.');
  // Reset: back to the library's.
  p = editEvent(editEvent(p, 'Collected', null), 'Hit', null);
  syncProject(p);
  assert.deepEqual(eventCatalog(p).find((e) => e.name === 'Collected'), before);
  assert.deepEqual(p.eventEdits, {});
});
