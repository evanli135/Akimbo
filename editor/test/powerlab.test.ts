// The Power Lab example project (examples/power-lab.akimbo.json): three power-ups made
// only from classes, fields, contracts and Art Studio sheets. Checks what the editor
// sends the kernel, and writes engine/crates/behaviors/tests/fixtures/powerlab_scene.json
// for the kernel test that plays it (behaviors/tests/powerlab.rs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Project } from '../src/renderer/src/model/types';
import { syncProject } from '../src/renderer/src/model/kinds';
import { validateBehavior } from '../src/renderer/src/model/validate';
import { buildScene } from '../src/renderer/src/engine/scene';
import { buildShipRequest } from '../src/renderer/src/governance/brief';

const project = JSON.parse(readFileSync(resolve(process.cwd(), 'examples/power-lab.akimbo.json'), 'utf8')) as Project;
const FIXTURE = resolve(process.cwd(), '../engine/crates/behaviors/tests/fixtures/powerlab_scene.json');
type E = { id: string; chain: string[]; pool?: boolean; spawner?: string; forms?: { class: string; fields: Record<string, unknown> }[] };

test('power lab: every contract is valid', () => {
  syncProject(project);
  for (const [kind, list] of Object.entries(project.behaviors))
    for (const b of list) assert.deepEqual(validateBehavior(kind, b, project).filter((i) => i.level === 'error'), [], `${kind}.${b.name}`);
});

test('power lab: block drops can wrap, and the hero has its forms’ projectiles ready', () => {
  syncProject(project);
  const scene = JSON.parse(buildScene(project, project.stages[0]));
  const es = scene.entities as E[];
  const drops = es.filter((e) => e.id.includes(':drop:'));
  assert.ok(drops.length >= 6);
  for (const d of drops) assert.deepEqual(d.forms?.map((f) => f.class).sort(), ['FireFlower', 'Hammer', 'Umbrella'], 'a pooled drop gets forms');
  const hero = es.find((e) => e.chain[0] === 'Hero')!;
  assert.deepEqual(hero.forms?.map((f) => f.class).sort(), ['FireHero', 'HammerHero', 'UmbrellaHero']);
  const pool = es.filter((e) => e.spawner === hero.id).map((e) => e.chain[0]);
  assert.deepEqual(pool.sort(), ['Fireball', 'Fireball', 'ThrownHammer', 'ThrownHammer'], 'spawn pools include what its forms spawn');
  writeFileSync(FIXTURE, JSON.stringify(scene, null, 1) + '\n');
});

test('power lab: the ship request lists the project’s own clips', () => {
  const req = buildShipRequest(project);
  for (const c of ['power_bar@t8', 'power_bar@t1', 'fire_hero@run', 'umbrella_hero@jump']) assert.ok(req.clips.includes(c), c);
  assert.equal(req.project, 'power-lab');
  // The kernel test registers these, as the editor does before loading a scene.
  writeFileSync(FIXTURE.replace('_scene.json', '_clips.json'), JSON.stringify(req.clips) + '\n');
});
