// Wrapping (ENGINE.md, "Wrapping") and recipients ("Recipients"): what the editor
// exports for them, how their rules read, and how they're validated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProject } from '../src/renderer/src/model/project';
import { behavior, item, ruleList, sendList } from '../src/renderer/src/model/contracts';
import { syncProject } from '../src/renderer/src/model/kinds';
import { validateBehavior } from '../src/renderer/src/model/validate';
import { buildScene } from '../src/renderer/src/engine/scene';
import { parseBehavior, printBehavior } from '../src/renderer/src/model/script/contract';
import type { Project } from '../src/renderer/src/model/types';

/** The sample project plus FirePlayer (extends Player, attack range 8) and a FireFlower that wraps whoever touches it. */
function fireProject(): Project {
  const p = sampleProject();
  p.classes.push({ kind: 'FirePlayer', extends: 'Player', description: 'Shoots fire.' }, { kind: 'FireFlower', extends: 'Node2D', description: 'Grab it.' });
  p.classDefaults = { ...p.classDefaults, FirePlayer: { attack_range: 8 } };
  p.behaviors.FireFlower = [
    behavior('Give', { kind: 'touch', target: 'Player' }, {
      intent: 'Wrap the player in FirePlayer for 10 s, then disappear.',
      rules: [item('sends', { events: ['Wrap'], to: 'touched' }), item('wraps', { classes: ['FirePlayer'] })],
    }),
  ];
  syncProject(p);
  return p;
}

const sceneOf = (p: Project) => JSON.parse(buildScene(p, p.stages[0]));

test('a node gets a form for each class a wraps rule names that extends its class', () => {
  const p = fireProject();
  const player = sceneOf(p).entities.find((e: { chain: string[] }) => e.chain[0] === 'Player');
  assert.equal(player.forms.length, 1);
  const f = player.forms[0];
  assert.equal(f.class, 'FirePlayer');
  assert.deepEqual(f.chain.slice(0, 2), ['FirePlayer', 'Player']);
  assert.equal(f.fields.attack_range, 8, 'the value the subclass sets');
  assert.ok(!('position' in f.fields) && !('health' in f.fields), 'live state is never in a form');
  // Things that aren't Players can't become a FirePlayer.
  const camera = sceneOf(p).entities.find((e: { chain: string[] }) => e.chain[0] === 'Camera');
  assert.equal(camera.forms, undefined);
});

test('a sends rule reaches the kernel as recipients, and its events count as emitted', () => {
  const p = fireProject();
  const b = p.behaviors.FireFlower[0];
  assert.deepEqual(ruleList(b, 'emits'), ['Wrap']);
  assert.deepEqual(sendList(b), [{ event: 'Wrap', to: 'touched' }]);
  const st = p.stages[0];
  st.nodes.ff = { id: 'ff', kind: 'FireFlower', name: 'Flower', parent: st.rootId, children: [], values: {} };
  st.nodes[st.rootId].children.push('ff');
  const spec = sceneOf(p).entities.find((e: { id: string }) => e.id === 'ff').behaviors[0];
  assert.deepEqual(spec.emits, ['Wrap']);
  assert.deepEqual(spec.sends, [{ event: 'Wrap', to: 'touched' }]);
  assert.deepEqual(spec.wraps, ['FirePlayer']);
});

test('sends and wraps rules read as sentences and parse back', () => {
  const p = fireProject();
  const src = printBehavior(p.behaviors.FireFlower[0], 'FireFlower');
  assert.match(src, /sends Wrap to the touched node/);
  assert.match(src, /wraps into FirePlayer/);
  const back = parseBehavior(src.replace('the touched node', 'its target'));
  assert.equal(back.issues.length, 0, JSON.stringify(back.issues));
  assert.deepEqual(sendList(back.behavior), [{ event: 'Wrap', to: 'field:target' }]);
  assert.ok(parseBehavior(src.replace('the touched node', 'any Door')).behavior.rules.some((r) => r.params.to === 'class:Door'));
});

test('validation: a Wrap needs a wraps rule, and recipients must be able to receive', () => {
  const p = fireProject();
  const ok = validateBehavior('FireFlower', p.behaviors.FireFlower[0], p);
  assert.ok(!ok.some((i) => i.level === 'error'), JSON.stringify(ok));

  const noWraps = behavior('Give', { kind: 'touch', target: 'Player' }, { rules: [item('sends', { events: ['Wrap'], to: 'touched' })] });
  assert.ok(validateBehavior('FireFlower', noWraps, p).some((i) => i.level === 'error' && /wraps into/.test(i.message)));

  const abstract = behavior('Give', { kind: 'touch', target: 'Player' }, { rules: [item('sends', { events: ['Wrap'], to: 'touched' }), item('wraps', { classes: ['Body'] })] });
  assert.ok(validateBehavior('FireFlower', abstract, p).some((i) => /abstract/.test(i.message)));

  const badRef = behavior('Open', { kind: 'tick' }, { rules: [item('sends', { events: ['Open'], to: 'field:door' })] });
  assert.ok(validateBehavior('FireFlower', badRef, p).some((i) => i.level === 'error' && /no field door/.test(i.message)));
});

test('a condition can ask who sent or received the event, and what class it is right now', () => {
  const p = fireProject();
  const ok = (where: string, event = 'Bumped') => {
    const b = behavior('React', { kind: 'event', event, where }, { rules: [item('writes', { fields: ['animation'] })] });
    return validateBehavior('Player', b, p).filter((i) => i.level === 'error' && /condition/i.test(i.message));
  };
  assert.deepEqual(ok('event.from_me'), []);
  assert.deepEqual(ok('not event.to_me'), []);
  assert.deepEqual(ok('"BigPlayer" is in event.source.classes'), []);
  assert.deepEqual(ok('event.source.breaks_blocks'), [], "a sender's fields can't be known ahead, so they aren't flagged");
  assert.deepEqual(ok('"FirePlayer" is in classes'), [], 'its own classes, wrap included');
  assert.equal(ok('event.nonsense').length, 1, 'other event names are still checked');
});
