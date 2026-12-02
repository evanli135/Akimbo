// Akimbo Script round-trip tests. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getKind } from '../src/renderer/src/model/kinds';
import { sampleProject } from '../src/renderer/src/model/project';
import { TEMPLATES, type Behavior } from '../src/renderer/src/model/contracts';
import { parseExpr, printExpr, canonicalExpr } from '../src/renderer/src/model/script/expr';
import { parseBehavior, printBehavior } from '../src/renderer/src/model/script/contract';

const strip = (b: Behavior) => ({
  name: b.name,
  trigger: b.trigger,
  intent: b.intent,
  rules: b.rules.map((x) => ({ type: x.type, params: x.params })),
  checks: b.checks.map((x) => ({ type: x.type, params: x.params })),
  goals: b.goals.map((x) => ({ type: x.type, params: x.params })),
});

// The sample project carries every built-in behavior (plus the developer's Slime.Hop).
const project = sampleProject();
const builtins: [string, Behavior][] = Object.entries(project.behaviors).flatMap(([k, bs]) => bs.map((b) => [k, b] as [string, Behavior]));

test('every built-in and template behavior round-trips: IR → script → IR', () => {
  const all = [...builtins, ...TEMPLATES.map((t) => ['Template', t.make()] as [string, Behavior])];
  assert.ok(all.length >= 12);
  for (const [owner, b] of all) {
    const text = printBehavior(b, owner);
    const back = parseBehavior(text);
    assert.deepEqual(back.issues, [], `${owner}.${b.name}:\n${text}`);
    assert.equal(back.owner, owner);
    assert.deepEqual(strip(back.behavior), strip(b), text);
    assert.equal(printBehavior(back.behavior, owner), text, 'printing is stable');
  }
});

test('built-in conditions are already canonical English', () => {
  for (const [, b] of builtins) for (const c of b.checks) assert.equal(canonicalExpr(String(c.params.expr)), c.params.expr);
});

test('conditions: symbols and English mean the same thing', () => {
  const same = [
    ['velocity.y >= -20', 'velocity.y is at least -20'],
    ['!solid(position)', 'not solid(position)'],
    ['a && b || !c', 'a and b or not c'],
    ['health == 0', 'health is 0'],
    ['x != "Left"', 'x is not "Left"'],
    ['speed * 0.5 < max_speed - 1', 'speed * 0.5 is below max_speed - 1'],
  ];
  for (const [a, b] of same) assert.deepEqual(parseExpr(a), parseExpr(b), `${a} vs ${b}`);
});

test('conditions: canonical printing keeps meaning (parens where needed)', () => {
  for (const src of [
    'grounded or air_time is below coyote_time',
    '(a or b) and c',
    'not (a and b)',
    'position.x - spawn.x is between patrol_min and patrol_max',
    'position is within 12 of follow',
    'animation is not in clips',
    'touching Enemy and not grounded',
    '-(a + b) * 2 is at most -max_speed',
    'distance(position, follow) is below 12',
  ]) {
    const e = parseExpr(src);
    assert.equal(printExpr(e), src);
    assert.deepEqual(parseExpr(printExpr(e)), e);
  }
});

test('condition errors point at the problem', () => {
  assert.throws(() => parseExpr('speed is between 1'), /`and`/);
  assert.throws(() => parseExpr('grounded and'), /expected a value/);
  assert.throws(() => parseExpr('x is at least 3 3'), /didn't expect/);
});

test('hand-written script parses, with friendly issues', () => {
  const { behavior: b, issues } = parseBehavior(`
behavior Slime.Hop
  runs every 1.5 s
  writes velocity.y
  keeps velocity.y between -12 and 0
  always velocity.y >= -12        # symbols are fine; stored as English
  goal in idle: stays airborne between 0.4 and 0.7 s, weight 2
  keep velocity.y betwen 0 and 1
  intent: Hop like a slime.
`);
  assert.equal(b.name, 'Hop');
  assert.deepEqual(b.trigger, { kind: 'every', seconds: 1.5 });
  assert.equal(b.checks[0].params.expr, 'velocity.y is at least -12');
  assert.equal(b.goals[0].params.weight, 2);
  assert.equal(b.goals[0].params.scenario, 'idle');
  assert.equal(b.intent, 'Hop like a slime.');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].line, 8);
  assert.match(issues[0].hint ?? '', /keeps \{field\} between/);
});

test('a bad slot is reported against its sentence', () => {
  const { issues } = parseBehavior('behavior X\n  runs every tick\n  always velocity.y is between 1');
  assert.equal(issues[0].line, 3);
  assert.match(issues[0].message, /Always: in `velocity.y is between 1`/);
});

test('kinds exist', () => assert.ok(getKind('Player')));

// ── Type-or-pick inputs ──────────────────────────────────────────────────────
import { fuzzy } from '../src/renderer/src/components/fuzzy';
import { rank } from '../src/renderer/src/components/Combobox';
import { parseSentence } from '../src/renderer/src/model/script/contract';

test('fuzzy: subsequences match, word starts and runs rank first', () => {
  assert.ok(fuzzy('vy', 'velocity.y'));
  assert.equal(fuzzy('xz', 'velocity.y'), null);
  const names = ['max_speed', 'jump_buffer', 'jump_height', 'gravity_scale', 'air_time'].map((value) => ({ value }));
  assert.deepEqual(rank(names, 'jh').map((r) => r.option.value)[0], 'jump_height');
  assert.deepEqual(rank(names, 'jump').map((r) => r.option.value).slice(0, 2).sort(), ['jump_buffer', 'jump_height']);
  assert.equal(rank(names, 'gs')[0].option.value, 'gravity_scale');
  assert.deepEqual(rank(names, 'jh')[0].hits, [0, 5]);
});

test('typed sentences become contract items', () => {
  const clamp = parseSentence('keeps velocity.x between -speed and speed', 'rule');
  assert.ok('item' in clamp && clamp.item.type === 'clamp' && clamp.item.params.min === '-speed');
  const check = parseSentence('always velocity.y >= -20', 'check');
  assert.ok('item' in check && check.item.params.expr === 'velocity.y is at least -20');
  const goal = parseSentence('in idle: stays airborne between 0.4 and 0.7 s, required', 'goal');
  assert.ok('item' in goal && goal.item.params.scenario === 'idle' && goal.item.params.required === true);
  const bad = parseSentence('keep velocity.x betwen 0 and 1', 'rule');
  assert.ok('error' in bad && bad.hint === 'keeps {field} between {min} and {max}', JSON.stringify(bad));
  assert.ok('error' in parseSentence('always velocity.y >= -20', 'rule'), 'a checkpoint is not a rule');
});
