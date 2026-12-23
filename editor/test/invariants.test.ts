// Invariants between the editor's contracts and what the engine runs
// (GOVERNANCE.md, "Invariants"). Fast; part of `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProject } from '../src/renderer/src/model/project';
import { contractHash, item, itemDefs } from '../src/renderer/src/model/contracts';
import { syncProject } from '../src/renderer/src/model/kinds';
import { buildScene, RULE_ENFORCEMENT } from '../src/renderer/src/engine/scene';
import { shipStatus } from '../src/renderer/src/governance/brief';
import type { Lock } from '../src/shared/governance';

test('every rule type the editor offers is enforced by the kernel', () => {
  const missing = itemDefs('rule')
    .map((d) => d.type)
    .filter((t) => !RULE_ENFORCEMENT[t]);
  assert.deepEqual(missing, [], `rule types with no kernel enforcement: ${missing.join(', ')}. Wire them through engine/scene.ts and the kernel, then list them in RULE_ENFORCEMENT.`);
});

function sceneBehavior(project: ReturnType<typeof sampleProject>, key: string) {
  syncProject(project);
  const scene = JSON.parse(buildScene(project, project.stages[0]));
  for (const e of scene.entities) for (const b of e.behaviors) if (b.key === key) return b;
  throw new Error(`${key} not in the scene`);
}

test('every rule in a contract reaches the scene the kernel loads', () => {
  const project = sampleProject();
  const move = project.behaviors.Player.find((b) => b.name === 'Move')!;
  move.rules.push(item('cooldown', { seconds: 0.25 }), item('budget', { ops: 300 }), item('budget', { ops: 120 }), item('emits', { events: ['Stepped'] }));
  const b = sceneBehavior(project, 'Player.Move');
  assert.ok(b.reads.length && b.writes.includes('velocity.x') && b.emits.includes('Stepped'));
  assert.equal(b.clamps.length, 1);
  assert.equal(b.cooldown, 0.25);
  assert.equal(b.budget, 120, 'the strictest budget wins');
  assert.equal(sceneBehavior(sampleProject(), 'Player.Move').budget, null, 'no budget rule: no cap');
});

test('timing and value rules reach the scene: delay, run limit, minimum, maximum, rate', () => {
  const project = sampleProject();
  const move = project.behaviors.Player.find((b) => b.name === 'Move')!;
  move.rules.push(
    item('delay', { seconds: 0.5 }),
    item('limit', { times: 4 }),
    item('limit', { times: 2 }),
    item('floor', { field: 'velocity.x', min: '-3' }),
    item('ceiling', { field: 'velocity.x', max: '3' }),
    item('rate', { field: 'velocity.x', amount: 'max_speed' }),
  );
  const b = sceneBehavior(project, 'Player.Move');
  assert.equal(b.delay, 0.5);
  assert.equal(b.limit, 2, 'the strictest run limit wins');
  assert.ok(b.clamps.some((c: { min: string; max: string }) => c.min === '-3' && c.max === ''), 'a minimum is a clamp open at the top');
  assert.ok(b.clamps.some((c: { min: string; max: string }) => c.min === '' && c.max === '3'), 'a maximum is a clamp open at the bottom');
  assert.deepEqual(b.rates.map((r: { field: string; amount: string }) => [r.field, r.amount]), [['velocity.x', 'max_speed']]);
  assert.equal(sceneBehavior(sampleProject(), 'Player.Move').limit, null, 'no limit rule: no limit');
});

test('the scene carries the contract hash, and verified code only for a verified contract', () => {
  const project = sampleProject();
  const move = project.behaviors.Player.find((b) => b.name === 'Move')!;
  const lock: Lock = { version: 1, behaviors: { 'Player.Move': { hash: contractHash(move), status: 'verified', file: 'x', shippedAt: '', by: 'reference', report: [], code: 'abcdabcdabcdabcd' } } };
  const s = shipStatus(project, lock)['Player.Move'];
  assert.equal(s.code, 'abcdabcdabcdabcd');
  Object.assign(move, { status: s.status, verifiedCode: s.code });
  let b = sceneBehavior(project, 'Player.Move');
  assert.equal(b.contract, contractHash(move));
  assert.equal(b.verified_code, 'abcdabcdabcdabcd');

  // Change the contract: the lock no longer vouches for any code.
  move.intent = 'Something else entirely.';
  const after = shipStatus(project, lock)['Player.Move'];
  assert.equal(after.status, 'unshipped');
  assert.equal(after.code, undefined);
  Object.assign(move, { status: after.status, verifiedCode: after.code });
  b = sceneBehavior(project, 'Player.Move');
  assert.notEqual(b.contract, lock.behaviors['Player.Move'].hash);
  assert.equal(b.verified_code, null);
});
