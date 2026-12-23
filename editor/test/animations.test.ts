// Animation rules (model/animations.ts): "play this clip when …", followed by the kernel
// every tick. What the editor accepts, and what reaches the kernel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProject } from '../src/renderer/src/model/project';
import { fieldOwners, syncProject } from '../src/renderer/src/model/kinds';
import { animRulesOf, suggestRules } from '../src/renderer/src/model/animations';
import { animRuleProblem } from '../src/renderer/src/model/validate';
import { buildScene } from '../src/renderer/src/engine/scene';
import { initialState, reducer } from '../src/renderer/src/model/store';
import { clipNames } from '../src/renderer/src/components/pixelart';

const playerClips = clipNames('player');

test('suggested rules: air clips first, then moving, then idle as the fallback', () => {
  assert.deepEqual(suggestRules(playerClips), [
    { clip: 'jump', when: 'not grounded and velocity.y < 0' },
    { clip: 'fall', when: 'not grounded' },
    { clip: 'run', when: 'abs(velocity.x) > 0.5' },
    { clip: 'idle', when: '' },
  ]);
  assert.deepEqual(suggestRules(['walk', 'idle']), [{ clip: 'walk', when: 'abs(velocity.x) > 0.5' }, { clip: 'idle', when: '' }]);
});

test('the suggested conditions are valid; bad names and missing clips are caught', () => {
  const p = sampleProject();
  syncProject(p);
  for (const r of suggestRules(playerClips)) assert.equal(animRuleProblem('Player', r, playerClips, p), null, r.when);
  assert.equal(animRuleProblem('Player', { clip: 'run', when: 'speeed > 1' }, playerClips, p)?.level, 'error');
  assert.equal(animRuleProblem('Player', { clip: 'run', when: 'grounded and' }, playerClips, p)?.level, 'error');
  assert.equal(animRuleProblem('Player', { clip: 'swim', when: '' }, playerClips, p)?.level, 'warn');
});

test('rules reach the kernel as trees, inherited by subclasses, and own the animation field', () => {
  let s = initialState(sampleProject());
  s = reducer(s, { type: 'setAnimations', kind: 'Player', rules: suggestRules(playerClips) });
  syncProject(s.project);
  assert.equal(animRulesOf(['Slime', 'Enemy', 'Body']).rules.length, 0, 'other classes are untouched');
  const scene = JSON.parse(buildScene(s.project, s.project.stages[0]));
  const player = scene.entities.find((e: { chain: string[] }) => e.chain[0] === 'Player');
  assert.equal(player.animate.length, 4);
  assert.equal(player.animate[0].clip, 'jump');
  assert.equal(player.animate[0].when_expr.k, 'and', 'a parsed condition');
  assert.equal(player.animate[3].when_expr, null, 'the last always matches');
  assert.ok(fieldOwners('Player', 'animation').some((o) => o.action === 'Animation rules'));
  // Undo takes them away again.
  s = reducer(s, { type: 'undo' });
  syncProject(s.project);
  assert.equal(animRulesOf(['Player']).rules.length, 0);
});
