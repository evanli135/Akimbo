// Orchestrator end to end, with scripted stub agents and real cargo builds on a
// temporary copy of the engine. Slow (builds Rust): `npm run test:governance`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative, sep } from 'path';
import { sampleProject } from '../src/renderer/src/model/project';
import { item } from '../src/renderer/src/model/contracts';
import { buildShipRequest, shipStatus } from '../src/renderer/src/governance/brief';
import { addField, newField, renameClass, updateField } from '../src/renderer/src/model/extend';
import { syncProject } from '../src/renderer/src/model/kinds';
import { Orchestrator } from '../src/main/governance/orchestrator';
import { StubNodeAgent, type AgentTask } from '../src/main/governance/agent';
import { hash, movedFrom, type Lock, type ShipEvent } from '../src/shared/governance';

const REAL = join(process.cwd(), '..', 'engine');

function tempEngine(): string {
  const dir = mkdtempSync(join(tmpdir(), 'akimbo-engine-'));
  cpSync(REAL, dir, { recursive: true, filter: (src) => !relative(REAL, src).startsWith(`target`) && !relative(REAL, src).startsWith('.git') });
  // These tests ship the sample's Slime.Hop from scratch, whatever the real engine has shipped since.
  const lockPath = join(dir, 'akimbo.lock.json');
  const lock: Lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  delete lock.behaviors['Slime.Hop'];
  // And as if Meadow Run were the only project shipping the sample's behaviors: projects copied
  // from the sample (the how-to examples) co-own them in the real lock, which would keep them
  // from retiring here.
  for (const e of Object.values(lock.behaviors)) {
    if (e.projects?.includes('meadow-run')) {
      e.projects = ['meadow-run'];
      if (e.depsByProject) e.depsByProject = { 'meadow-run': e.depsByProject['meadow-run'] };
    }
  }
  writeFileSync(lockPath, JSON.stringify(lock, null, 2));
  rmSync(join(dir, 'crates/behaviors/src/nodes/slime'), { recursive: true, force: true });
  const index = join(dir, 'crates/behaviors/src/nodes/mod.rs');
  writeFileSync(index, readFileSync(index, 'utf8').replace('pub mod slime;\n', '').replace('slime::SHIPPED, ', '').replace(', slime::SHIPPED', ''));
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

test("check tool: an agent's draft is compiled alone, with errors per behavior", { timeout: 600_000 }, async () => {
  const { Checker } = await import('../src/main/governance/workspace');
  const req = buildShipRequest(sampleProject());
  const hop = req.nodes.find((n) => n.kind === 'Slime')!.behaviors.find((b) => b.key === 'Slime.Hop')!;
  const checker = new Checker(REAL, mkdtempSync(join(tmpdir(), 'akimbo-check-')), join(REAL, 'target', 'governance-check-test'));

  const broken = await checker.check('Slime', [{ brief: hop, code: HOP_BROKEN }]);
  assert.match(broken.byKey.get('Slime.Hop')?.join('\n') ?? '', /nope/);
  assert.deepEqual(broken.other, []);

  const gated = await checker.check('Slime', [{ brief: hop, code: `pub fn slime_hop(_ctx: &Ctx, _me: &Me, _out: &mut Out) { let _ = std::time::Instant::now(); }` }]);
  assert.match(gated.byKey.get('Slime.Hop')?.join('\n') ?? '', /behavior gate/);

  const good = await checker.check('Slime', [{ brief: hop, code: HOP_GOOD }]);
  assert.equal(good.byKey.size, 0);
  assert.deepEqual(good.other, []);

  // A wrong function name doesn't match the generated signature: reported, not attributed to a file.
  const misnamed = await checker.check('Slime', [{ brief: hop, code: HOP_GOOD.replace('slime_hop', 'hop') }]);
  assert.ok(misnamed.byKey.size + misnamed.other.length > 0);
});

test('plan: a project never retires behaviors another project ships (the crate is shared)', () => {
  const engine = tempEngine();
  const o = orchestrator(engine);
  const lock: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));
  // Another project, with nothing in it: everything Meadow Run ships must stay.
  const req = { ...buildShipRequest(sampleProject()), nodes: [], project: 'someone-else' };
  const retired = o.plan(req, lock).nodes.flatMap((n) => n.ops.filter((x) => x.op === 'retire').map((x) => x.key));
  const theirs = Object.entries(lock.behaviors).filter(([, e]) => e.projects?.some((p) => p !== 'someone-else')).map(([k]) => k);
  assert.ok(theirs.length > 0);
  assert.deepEqual(retired.filter((k) => theirs.includes(k)), [], 'owned elsewhere: kept');
  // The same request as the owner, though, retires what it dropped.
  const own = o.plan({ ...req, project: 'meadow-run' }, lock).nodes.flatMap((n) => n.ops.filter((x) => x.op === 'retire').map((x) => x.key));
  const solo = Object.entries(lock.behaviors).filter(([, e]) => e.projects?.length === 1 && e.projects[0] === 'meadow-run').map(([k]) => k);
  assert.ok(solo.length > 0);
  assert.deepEqual(solo.filter((k) => !own.includes(k)), [], 'everything only it ships retires');
});

test('a failing re-ship keeps the last verified code running, and the lock records the attempt', { timeout: 600_000 }, async () => {
  const engine = tempEngine();
  const file = join(engine, 'crates/behaviors/src/nodes/slime/slime_hop.rs');
  // First ship: verified.
  const first = await orchestrator(engine, { Slime: () => ({ 'Slime.Hop': HOP_GOOD }) }).ship(buildShipRequest(sampleProject()));
  assert.ok(first.ok, JSON.stringify(first.behaviors.filter((b) => b.status !== 'verified')));
  const good = readFileSync(file, 'utf8');
  const before: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));

  // The contract changes and the agent never gets it to compile.
  const project = sampleProject();
  project.behaviors.Slime.find((b) => b.name === 'Hop')!.checks.push(item('always', { expr: 'velocity.y is at most 20' }));
  const req = buildShipRequest(project);
  const r = await orchestrator(engine, { Slime: () => ({ 'Slime.Hop': HOP_BROKEN }) }).ship(req);
  assert.equal(r.behaviors.find((b) => b.key === 'Slime.Hop')!.status, 'failing');

  // The engine still has the verified file and its row, so the game keeps working.
  assert.equal(readFileSync(file, 'utf8'), good, 'failing code never replaces verified code');
  assert.ok(readFileSync(join(engine, 'crates/behaviors/src/nodes/slime/mod.rs'), 'utf8').includes(`contract "${before.behaviors['Slime.Hop'].hash}"`), 'the old row ships on');
  const lock: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));
  const hop = lock.behaviors['Slime.Hop'];
  assert.equal(hop.status, 'verified');
  assert.equal(hop.code, hash(good));
  assert.equal(hop.hash, before.behaviors['Slime.Hop'].hash, 'the lock still vouches for the old contract');
  const newHash = req.nodes.find((n) => n.kind === 'Slime')!.behaviors.find((b) => b.key === 'Slime.Hop')!.hash;
  assert.equal(hop.attempt?.hash, newHash);
  assert.match(hop.attempt!.report.join('\n'), /compile error/);

  // The editor shows it as failing, with the old version still running.
  syncProject(project);
  const status = shipStatus(project, lock)['Slime.Hop'];
  assert.equal(status.status, 'failing');
  assert.match(status.report.join('\n'), /last verified version/);
});

test('contract problems go to the developer, never to an agent', { timeout: 600_000 }, async () => {
  const engine = tempEngine();
  const project = sampleProject();
  project.behaviors.Slime.find((b) => b.name === 'Hop')!.trigger.where = 'no_such_field > 3';
  const asked: string[] = [];
  const o = orchestrator(engine, {
    Slime: (_turn, _task, problems) => {
      if (problems) asked.push(problems);
      return { 'Slime.Hop': HOP_GOOD };
    },
  });
  const r = await o.ship(buildShipRequest(project));
  const hop = r.behaviors.find((b) => b.key === 'Slime.Hop')!;
  assert.equal(hop.status, 'failing');
  assert.match(hop.report.join('\n'), /contract problem, fix it in the editor/);
  assert.deepEqual(asked, [], 'no fix round: the code is not what is wrong');
  assert.ok(!existsSync(join(engine, 'crates/behaviors/src/nodes/slime/slime_hop.rs')), 'not committed');
});

test('a rename never moves code another project owns', () => {
  const lock: Lock = {
    version: 1,
    behaviors: { 'Old.Hop': { hash: 'h1', status: 'verified', file: 'x.rs', shippedAt: '', by: 'stub', report: [], projects: ['other'] } },
  };
  assert.equal(movedFrom(lock, 'New.Hop', 'h1', () => false, 'mine'), undefined);
  assert.equal(movedFrom(lock, 'New.Hop', 'h1', () => false, 'other'), 'Old.Hop');
});

test('a ship that stops before verifying keeps its drafts; the next ship reuses them without the agent', { timeout: 600_000 }, async () => {
  const engine = tempEngine();
  const draftsDir = mkdtempSync(join(tmpdir(), 'akimbo-drafts-'));
  const turns: number[] = [];
  const make = () =>
    new Orchestrator({
      engine,
      agentName: 'stub',
      makeAgent: (kind) => new StubNodeAgent(kind, (turn) => (turns.push(turn), { 'Slime.Hop': HOP_GOOD })),
      stageDir: mkdtempSync(join(tmpdir(), 'akimbo-stage-')),
      targetDir: join(REAL, 'target', 'governance-test'),
      draftsDir,
    });
  // A stage that won't load stops the ship after the agent answered.
  const req = buildShipRequest(sampleProject());
  const broken = await make().ship({ ...req, scenes: req.scenes.map((s, i) => (i === 0 ? { ...s, json: '{"not a scene"' } : s)) });
  assert.ok(broken.error, 'the ship stopped');
  assert.equal(turns.length, 1, 'the agent wrote Slime.Hop once');
  assert.ok(!existsSync(join(engine, 'crates/behaviors/src/nodes/slime/slime_hop.rs')), 'nothing committed');

  const logs: string[] = [];
  const r = await make().ship(req, (e) => e.type === 'log' && logs.push(e.text));
  assert.equal(turns.length, 1, 'no second agent call: the draft was reused');
  assert.ok(logs.some((l) => l.includes('reused, no model call')), logs.join('\n'));
  assert.equal(r.behaviors.find((b) => b.key === 'Slime.Hop')!.status, 'verified');
  assert.ok(readFileSync(join(engine, 'crates/behaviors/src/nodes/slime/slime_hop.rs'), 'utf8').includes('-9.0'));
  assert.ok(!existsSync(join(draftsDir, 'Slime.Hop.json')), 'verified, so the draft is gone');
});

test('verification reaches code that only runs in a form or on an event no play sends', { timeout: 600_000 }, async () => {
  // How-to: Fire Flower. FirePlayer is never placed (the Player wraps into it), and PoweredUp only
  // comes from a flower the scripted inputs never reach; Douse needs a hit while wrapped.
  const engine = tempEngine();
  const project = JSON.parse(readFileSync(join(process.cwd(), 'examples', 'howto-fire-flower.akimbo.json'), 'utf8'));
  syncProject(project);
  const keys = ['Player.FirePower', 'FirePlayer.Throw', 'FirePlayer.Douse'];
  const lockPath = join(engine, 'akimbo.lock.json');
  const lock: Lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  for (const k of keys) delete lock.behaviors[k];
  writeFileSync(lockPath, JSON.stringify(lock, null, 2));
  const logs: string[] = [];
  // The stub resubmits the code already in the engine, so this tests verification, not an agent.
  const r = await orchestrator(engine).ship(buildShipRequest(project), (e: ShipEvent) => void (e.type === 'log' && logs.push(e.text)));
  for (const k of keys) {
    const b = r.behaviors.find((x) => x.key === k)!;
    assert.equal(b.status, 'verified', `${k}: ${b.report.join(' | ')}`);
    assert.ok(!b.unexercised, `${k} ran in verification`);
  }
  assert.ok(!logs.some((l) => l.includes('no stage has a FirePlayer')), 'a form counts as placed');
  assert.ok(logs.some((l) => l.startsWith('Player.FirePower: no scripted play sent its event')), 'it says when it sent the event itself');
});
