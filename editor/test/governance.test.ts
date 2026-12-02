// Orchestrator end to end, with scripted stub agents and real cargo builds on a
// temporary copy of the engine. Slow (builds Rust): `npm run test:governance`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative, sep } from 'path';
import { sampleProject } from '../src/renderer/src/model/project';
import { item } from '../src/renderer/src/model/contracts';
import { buildShipRequest } from '../src/renderer/src/governance/brief';
import { addField, newField, renameClass, updateField } from '../src/renderer/src/model/extend';
import { syncProject } from '../src/renderer/src/model/kinds';
import { Orchestrator } from '../src/main/governance/orchestrator';
import { StubNodeAgent, type AgentTask } from '../src/main/governance/agent';
import { hash, type Lock, type ShipEvent } from '../src/shared/governance';

const REAL = join(process.cwd(), '..', 'engine');

function tempEngine(): string {
  const dir = mkdtempSync(join(tmpdir(), 'akimbo-engine-'));
  cpSync(REAL, dir, { recursive: true, filter: (src) => !relative(REAL, src).startsWith(`target`) && !relative(REAL, src).startsWith('.git') });
  return dir;
}

type Script = (turn: number, task: AgentTask, problems?: string) => Record<string, string>;
function orchestrator(engine: string, scripts: Record<string, Script> = {}) {
  return new Orchestrator({
    engine,
    agentName: 'stub',
    makeAgent: (kind) => new StubNodeAgent(kind, scripts[kind]),
    stageDir: mkdtempSync(join(tmpdir(), 'akimbo-stage-')),
    targetDir: join(REAL, 'target', 'governance-test'),
  });
}

const HOP_GOOD = `/// Slime.Hop: hop straight up when grounded.
pub fn slime_hop(_ctx: &Ctx, me: &Me, out: &mut Out) {
    if me.grounded() { out.set_num("velocity.y", -9.0); }
}`;
const HOP_BROKEN = `pub fn slime_hop(_ctx: &Ctx, me: &Me, out: &mut Out) { out.set_num("velocity.y", me.nope()); }`;
const HOP_FAULTY = `pub fn slime_hop(_ctx: &Ctx, me: &Me, out: &mut Out) { if me.grounded() { out.set_num("velocity.x", 3.0); } }`;

test('plan: everything built in is kept; the developer-made Slime.Hop gets an agent', () => {
  const o = orchestrator(tempEngine());
  const plan = o.plan(buildShipRequest(sampleProject()));
  assert.equal(plan.work, 1);
  const slime = plan.nodes.find((n) => n.kind === 'Slime')!;
  assert.equal(slime.agent, true);
  assert.deepEqual(slime.ops.map((o) => [o.key, o.op]), [['Slime.Hop', 'implement']]);
  assert.ok(slime.links.some((l) => l.includes('inherits') && l.includes('Enemy.Patrol')), slime.links.join('\n'));
  assert.ok(plan.nodes.filter((n) => n.kind !== 'Slime').every((n) => !n.agent));
  const camera = plan.nodes.find((n) => n.kind === 'Camera')!;
  assert.ok(camera.links.some((l) => l.includes('`follow`, a reference to another node')), camera.links.join('\n'));
});

test('ship: compile errors and faults go back to the owning agent until it is verified', { timeout: 600_000 }, async () => {
  const engine = tempEngine();
  const seen: string[] = [];
  const o = orchestrator(engine, {
    Slime: (turn, _task, problems) => {
      if (problems) seen.push(problems);
      return { 'Slime.Hop': [HOP_BROKEN, HOP_FAULTY, HOP_GOOD][turn] };
    },
  });
  const events: ShipEvent[] = [];
  const r = await o.ship(buildShipRequest(sampleProject()), (e) => events.push(e));
  assert.equal(r.error, undefined);
  assert.equal(r.rounds, 2);
  assert.match(seen[0], /Compile errors in Slime\.Hop[\s\S]*nope/);
  assert.match(seen[1], /fault: wrote `velocity.x` without declaring it/);
  const hop = r.behaviors.find((b) => b.key === 'Slime.Hop')!;
  assert.equal(hop.status, 'verified', hop.report.join('\n'));
  assert.ok(r.ok, JSON.stringify(r.behaviors.filter((b) => b.status !== 'verified')));
  // committed into the engine, with a generated signature and an updated lock
  const file = join(engine, 'crates/behaviors/src/nodes/slime/slime_hop.rs');
  assert.ok(readFileSync(file, 'utf8').includes('-9.0'));
  const hopHash = buildShipRequest(sampleProject()).nodes.find((n) => n.kind === 'Slime')!.behaviors[0].hash;
  assert.ok(readFileSync(join(engine, 'crates/behaviors/src/nodes/slime/mod.rs'), 'utf8').includes(`ship!(slime_hop::slime_hop, contract "${hopHash}", code include_bytes!("slime_hop.rs"), "every", reads [], writes ["velocity.y"], emits [])`));
  const lock: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));
  assert.equal(lock.behaviors['Slime.Hop'].status, 'verified');
  assert.equal(lock.behaviors['Slime.Hop'].by, 'stub');
  assert.equal(lock.behaviors['Slime.Hop'].code, hash(readFileSync(file, 'utf8')), 'the lock records the hash of the verified file');
  assert.ok(events.some((e) => e.type === 'agent' && e.state === 'fixing'));
  // A second plan has nothing to do.
  assert.equal(o.plan(buildShipRequest(sampleProject())).work, 0);
});

test('ship: code that never compiles is dropped, the rest still ships; removed behaviors retire', { timeout: 600_000 }, async () => {
  const engine = tempEngine();
  const project = sampleProject();
  // Change Player.Jump's contract (new checkpoint) and delete Area.Fire.
  const jump = project.behaviors.Player.find((b) => b.name === 'Jump')!;
  jump.checks.push(item('always', { expr: 'velocity.y is at most 20' }));
  project.behaviors.Area = [];
  const o = orchestrator(engine, { Slime: () => ({ 'Slime.Hop': HOP_BROKEN }) });
  const req = buildShipRequest(project);
  const plan = o.plan(req);
  assert.deepEqual(plan.nodes.find((n) => n.kind === 'Player')!.ops.find((x) => x.key === 'Player.Jump')!.op, 'reimplement');
  assert.deepEqual(plan.nodes.find((n) => n.kind === 'Area')!.ops.map((x) => x.op), ['retire']);

  const r = await o.ship(req);
  const status = Object.fromEntries(r.behaviors.map((b) => [b.key, b.status]));
  assert.equal(status['Slime.Hop'], 'failing');
  assert.equal(status['Player.Jump'], 'verified', 'stub kept the previous code, which meets the new contract');
  assert.equal(status['Player.Move'], 'verified');
  assert.ok(!existsSync(join(engine, 'crates/behaviors/src/nodes/slime/slime_hop.rs')), 'dropped, not committed');
  assert.ok(!existsSync(join(engine, 'crates/behaviors/src/nodes/area')), 'retired');
  const lock: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));
  assert.equal(lock.behaviors['Area.Fire'], undefined);
  assert.equal(lock.behaviors['Slime.Hop'].status, 'failing');
  assert.match(lock.behaviors['Slime.Hop'].report.join('\n'), /compile error/);
  assert.equal(lock.behaviors['Player.Jump'].hash, req.nodes.find((n) => n.kind === 'Player')!.behaviors.find((b) => b.key === 'Player.Jump')!.hash);
});
test('code edited outside Ship is noticed, re-verified and recorded as hand-written', { timeout: 600_000 }, async () => {
  const engine = tempEngine();
  const file = join(engine, 'crates/behaviors/src/nodes/enemy/enemy_patrol.rs');
  writeFileSync(file, readFileSync(file, 'utf8') + '\n// tuned by hand\n');
  const o = orchestrator(engine, { Slime: () => ({ 'Slime.Hop': HOP_GOOD }) });
  const req = buildShipRequest(sampleProject());
  const op = o.plan(req).nodes.find((n) => n.kind === 'Enemy')!.ops.find((x) => x.key === 'Enemy.Patrol')!;
  assert.equal(op.op, 'keep');
  assert.match(op.reason, /edited outside Ship/);
  const r = await o.ship(req);
  assert.equal(r.behaviors.find((b) => b.key === 'Enemy.Patrol')!.status, 'verified');
  const lock: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));
  assert.equal(lock.behaviors['Enemy.Patrol'].by, 'hand');
  assert.equal(lock.behaviors['Enemy.Patrol'].code, hash(readFileSync(file, 'utf8')));
  assert.match(o.plan(req).nodes.find((n) => n.kind === 'Enemy')!.ops[0].reason, /up to date/);
});

test('a renamed class moves its verified code without an agent; a retyped field sends code back', { timeout: 600_000 }, async () => {
  const engine = tempEngine();
  let p = addField(sampleProject(), 'Slime', newField('bounce', 'float', { default: 1 }));
  syncProject(p);
  const r1 = await orchestrator(engine, { Slime: () => ({ 'Slime.Hop': HOP_GOOD }) }).ship(buildShipRequest(p));
  assert.ok(r1.ok, JSON.stringify(r1.behaviors.filter((b) => b.status !== 'verified')));
  const lock1: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));
  assert.equal(lock1.behaviors['Slime.Hop'].deps!.fields.bounce, 'float', 'the lock records what the code relied on');

  // A field it can reach changes type: the plan re-implements it and tells the agent why.
  const retyped = updateField(p, 'Slime', 'bounce', { type: 'int' });
  syncProject(retyped);
  const op = orchestrator(engine).plan(buildShipRequest(retyped)).nodes.find((n) => n.kind === 'Slime')!.ops[0];
  assert.deepEqual([op.op, op.reason], ['reimplement', 'field `bounce` changed type: float → int']);

  // Rename Slime → Blob: Blob.Hop takes over Slime.Hop's code; no agent may run.
  p = renameClass(p, 'Slime', 'Blob');
  syncProject(p);
  const o = orchestrator(engine, {
    Blob: () => {
      throw new Error('no agent should run for a rename');
    },
  });
  const req = buildShipRequest(p);
  const blob = o.plan(req).nodes.find((n) => n.kind === 'Blob')!;
  assert.deepEqual(blob.ops.map((x) => [x.key, x.op, x.from]), [['Blob.Hop', 'move', 'Slime.Hop']]);
  assert.equal(blob.agent, false);
  assert.ok(!o.plan(req).nodes.some((n) => n.ops.some((x) => x.op === 'retire')), 'the old key moves, it doesn\'t retire');
  const r2 = await o.ship(req);
  assert.equal(r2.behaviors.find((b) => b.key === 'Blob.Hop')!.status, 'verified', JSON.stringify(r2));
  const moved = join(engine, 'crates/behaviors/src/nodes/blob/blob_hop.rs');
  assert.match(readFileSync(moved, 'utf8'), /pub fn blob_hop\(/);
  assert.ok(!existsSync(join(engine, 'crates/behaviors/src/nodes/slime')), 'the old module is gone');
  const lock2: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));
  assert.equal(lock2.behaviors['Slime.Hop'], undefined);
  assert.equal(lock2.behaviors['Blob.Hop'].by, 'stub', 'history carries over');
  assert.equal(lock2.behaviors['Blob.Hop'].code, hash(readFileSync(moved, 'utf8')));
  assert.equal(o.plan(req).work, 0);
  syncProject(sampleProject());
});
void sep;
