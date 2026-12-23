// Field limits (model/limits.ts) and remembered values (`before running, remember …`):
// what the editor accepts, and what reaches the kernel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProject } from '../src/renderer/src/model/project';
import { behavior, item } from '../src/renderer/src/model/contracts';
import { syncProject } from '../src/renderer/src/model/kinds';
import { validateBehavior } from '../src/renderer/src/model/validate';
import { buildScene } from '../src/renderer/src/engine/scene';
import { parseBehavior, printBehavior } from '../src/renderer/src/model/script/contract';
import { initialState, reducer } from '../src/renderer/src/model/store';

const regen = () =>
  behavior('Regenerate', { kind: 'every', seconds: 15 }, {
    intent: 'Heal one point.',
    rules: [item('emits', { events: ['Change'] })],
    checks: [item('remember', { name: 'prev_health', expr: 'health' }), item('after', { expr: 'health is prev_health + 1 or health is max_hp' })],
  });

test('remember: a value noted before the run, usable only after it', () => {
  const p = sampleProject();
  p.extensions = { ...p.extensions, Player: { fields: [{ key: 'max_hp', label: 'Max hp', type: 'uint', default: 3 }] } };
  syncProject(p);
  const errors = (b: ReturnType<typeof regen>) => validateBehavior('Player', b, p).filter((i) => i.level === 'error').map((i) => i.message);
  assert.deepEqual(errors(regen()), []);

  const src = printBehavior(regen(), 'Player');
  assert.match(src, /before running, remember prev_health as health/);
  const back = parseBehavior(src);
  assert.deepEqual(back.issues, []);
  assert.deepEqual(back.behavior.checks.map((c) => c.type), ['remember', 'after']);

  const early = { ...regen(), checks: [item('remember', { name: 'prev_health', expr: 'health' }), item('always', { expr: 'health is at least prev_health' })] };
  assert.ok(errors(early).some((m) => /only `after running`/.test(m)), 'an always-checkpoint can’t use a remembered value');
  const clash = { ...regen(), checks: [item('remember', { name: 'health', expr: 'health' })] };
  assert.ok(errors(clash).some((m) => /already a name/.test(m)));
});

test('remember and limits reach the kernel', () => {
  let s = initialState();
  syncProject(s.project);
  s = reducer(s, { type: 'setLimit', kind: 'Body', key: 'health', limit: { min: '0' } });
  s = reducer(s, { type: 'setLimit', kind: 'Player', key: 'health', limit: { max: '3' } });
  syncProject(s.project);
  const scene = JSON.parse(buildScene(s.project, s.project.stages[0]));
  const player = scene.entities.find((e: { chain: string[]; pool?: boolean }) => e.chain[0] === 'Player' && !e.pool);
  const lim = player.limits.find((l: { field: string }) => l.field === 'health');
  assert.equal(lim.min, '0', 'inherited from Body');
  assert.equal(lim.max, '3', "Player's own side");
  assert.deepEqual(lim.max_expr, { k: 'num', v: 3 });
  // Clearing both sides removes it.
  s = reducer(s, { type: 'setLimit', kind: 'Player', key: 'health', limit: null });
  assert.equal(s.project.limits?.Player, undefined);

  // A behavior's remember rules go out with it.
  const p = sampleProject();
  p.behaviors.Player = [...(p.behaviors.Player ?? []), regen()];
  syncProject(p);
  const sc = JSON.parse(buildScene(p, p.stages[0]));
  const spec = sc.entities.find((e: { chain: string[]; pool?: boolean }) => e.chain[0] === 'Player' && !e.pool).behaviors.find((b: { key: string }) => b.key === 'Player.Regenerate');
  assert.deepEqual(spec.remembers.map((r: { name: string; expr: string }) => [r.name, r.expr]), [['prev_health', 'health']]);
  assert.ok(spec.remembers[0].expr_expr, 'with its expression tree');
  assert.ok(!spec.checks.some((c: { text: string }) => c.text === 'health'), 'remember is not itself a checkpoint');
});
