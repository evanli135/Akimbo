// Extending classes: fields, events with data, trigger conditions.
// The critical-hit test builds a mechanic Akimbo has no special support for,
// using only these general pieces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProject } from '../src/renderer/src/model/project';
import { behavior, item } from '../src/renderer/src/model/contracts';
import { allFields, syncProject } from '../src/renderer/src/model/kinds';
import { addEvent, addField, fieldNameProblem, newField, removeField, renameClass, updateEvent, updateField } from '../src/renderer/src/model/extend';
import { eventCatalog } from '../src/renderer/src/model/events';
import { validateBehavior } from '../src/renderer/src/model/validate';
import { buildScene } from '../src/renderer/src/engine/scene';
import { buildShipRequest, contractHash, shipStatus } from '../src/renderer/src/governance/brief';
import type { Lock } from '../src/shared/governance';
import { parseBehavior, printBehavior } from '../src/renderer/src/model/script/contract';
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
  assert.deepEqual(sceneOf(p).events, [{ name: 'Splat', data: [{ key: 'size', type: 'number' }] }]);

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
