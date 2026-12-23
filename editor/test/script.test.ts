// Akimbo Script round-trip tests. Run: npm test
import { readFileSync } from 'node:fs';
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

// ── The rule set (contracts.ts): every rule is a limit, in four families ─────

import { item, itemDefs, insertItem, RULE_GROUPS, behavior as makeBehavior } from '../src/renderer/src/model/contracts';
import { parseSentence } from '../src/renderer/src/model/script/contract';

test('every rule belongs to a family, and families list in order', () => {
  const rules = itemDefs('rule');
  assert.deepEqual(rules.filter((d) => !d.group).map((d) => d.type), []);
  const order = rules.map((d) => RULE_GROUPS.indexOf(d.group as (typeof RULE_GROUPS)[number]));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'the registry lists each family together, in RULE_GROUPS order');
});

test('every rule prints and parses back, with singular and plural units', () => {
  const b = makeBehavior('Open', { kind: 'event', event: 'Keyboard.interact.pressed' }, {
    rules: [
      item('writes', { fields: ['velocity.x'] }),
      item('spawns', { classes: ['Coin'], max: 3 }),
      item('cooldown', { seconds: 0.5 }),
      item('delay', { seconds: 1 }),
      item('limit', { times: 1 }),
      item('unpausable'),
      item('clamp', { field: 'velocity.x', min: '-speed', max: 'speed' }),
      item('floor', { field: 'velocity.x', min: '-speed' }),
      item('ceiling', { field: 'velocity.x', max: 'speed' }),
      item('rate', { field: 'velocity.x', amount: '20' }),
      item('budget', { ops: 300 }),
    ],
  });
  const src = printBehavior(b, 'Slime');
  for (const line of [
    'waits at least 0.5 s between runs',
    'waits 1 s after appearing before it first runs',
    'runs at most 1 time',
    'keeps velocity.x no lower than -speed',
    'keeps velocity.x no higher than speed',
    'changes velocity.x by at most 20 per second',
    'uses at most 300 operations each run',
  ])
    assert.ok(src.includes(line), `missing \`${line}\` in\n${src}`);
  const back = parseBehavior(src);
  assert.deepEqual(back.issues, []);
  assert.deepEqual(strip(back.behavior).rules, strip(b).rules);
  assert.equal(back.behavior.trigger.kind, 'event', '`runs at most 1 time` is a rule, not the trigger');
  b.rules.find((r) => r.type === 'limit')!.params.times = 3;
  assert.ok(printBehavior(b).includes('runs at most 3 times'));
});

test('older wordings still parse into the same rules', () => {
  const r = (s: string) => {
    const x = parseSentence(s, 'rule');
    assert.ok('item' in x, `${s}: ${'error' in x ? x.error : ''}`);
    return x.item;
  };
  assert.equal(r('runs at most once every 2 s').type, 'cooldown');
  assert.equal(r('uses at most 500 ops per tick').params.ops, 500);
  assert.equal(r('spawns Arrow up to 6 at a time').params.max, 6);
  assert.equal(r('runs at most once').params.times, 1);
});

test('asking a rule to make something happen explains what to use instead', () => {
  const x = parseSentence('runs at least once every 2 s', 'rule');
  assert.ok('error' in x && /trigger/.test(x.error) && x.hint === 'runs every 0.5 s', JSON.stringify(x));
});

test('a new rule lands with its family, not at the end', () => {
  const items = [item('reads', { targets: ['Player'] }), item('budget', { ops: 100 })];
  const out = insertItem(items, item('cooldown', { seconds: 1 }));
  assert.deepEqual(out.map((x) => x.type), ['reads', 'cooldown', 'budget']);
  assert.deepEqual(insertItem(out, item('writes', { fields: ['x'] })).map((x) => x.type), ['reads', 'writes', 'cooldown', 'budget']);
});

test('the documented jump contract matches the sample project', () => {
  const jump = project.behaviors.Player.find(b => b.name === 'Jump');
  assert.ok(jump);
  const expected = printBehavior(jump, 'Player');
  for (const file of ['README.md', 'SCRIPT.md']) {
    const text = readFileSync(new URL('../../../' + file, import.meta.url), 'utf8');
    const block = text.match(/^(behavior Player\.Jump\n[\s\S]*?)\n```/m);
    assert.equal(block?.[1], expected, file);
  }
});
