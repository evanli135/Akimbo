// End to end with real Claude node agents: a developer creates a new class with
// formal rules, places it in a stage, and ships. The orchestrator starts one
// agent per node with work, builds and verifies a staged copy of the engine,
// and either commits each behavior or reports why it was dropped.
//
// Calls the Claude API (costs money; a few minutes). Skipped without credentials.
//   npm run test:claude
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative } from 'path';
import { sampleProject, makeNode } from '../src/renderer/src/model/project';
import { behavior, item } from '../src/renderer/src/model/contracts';
import { buildShipRequest } from '../src/renderer/src/governance/brief';
import { Orchestrator } from '../src/main/governance/orchestrator';
import { ClaudeNodeAgent, systemPrompt } from '../src/main/governance/agent';
import { credentialSource, makeClient } from '../src/main/governance/credentials';
import type { Lock } from '../src/shared/governance';

const REAL = join(process.cwd(), '..', 'engine');

function tempEngine(): string {
  const dir = mkdtempSync(join(tmpdir(), 'akimbo-engine-'));
  cpSync(REAL, dir, { recursive: true, filter: (src) => !relative(REAL, src).startsWith('target') && !relative(REAL, src).startsWith('.git') });
  return dir;
}

test('a new class with formal rules is implemented by Claude, then committed or reported', { skip: credentialSource() === 'none' && 'no Claude credentials', timeout: 1_800_000 }, async () => {
  const engine = tempEngine();
  const project = sampleProject();

  // What a developer does in the editor: new class "Hopper" (an Enemy), one behavior with rules and a checkpoint…
  project.classes.push({ kind: 'Hopper', extends: 'Enemy', description: 'A frog-like enemy that pounces when the player comes close.' });
  project.behaviors.Hopper = [
    behavior('Pounce', { kind: 'every', seconds: 1.5 }, {
      intent: 'When the player is within 6 tiles and the hopper is standing on the ground, leap about 3 tiles high. Otherwise do nothing.',
      rules: [item('reads', { targets: ['Player'] }), item('writes', { fields: ['velocity.y'] })],
      checks: [item('always', { expr: 'velocity.y is at least -12' })],
    }),
  ];
  // …and an instance near the player's spawn in the first stage.
  const stage = project.stages[0];
  const hopper = makeNode('Hopper', 'Hopper', stage.rootId, { position: { x: 7, y: 20 } });
  stage.nodes[hopper.id] = hopper;
  stage.nodes[stage.rootId].children.push(hopper.id);

  const client = makeClient()!;
  const system = systemPrompt(engine);
  const o = new Orchestrator({
    engine,
    agentName: 'claude',
    makeAgent: (kind) => new ClaudeNodeAgent(kind, client, system),
    stageDir: mkdtempSync(join(tmpdir(), 'akimbo-stage-')),
    targetDir: join(REAL, 'target', 'governance-test'),
  });

  const req = buildShipRequest(project);
  const plan = o.plan(req);
  assert.deepEqual(plan.nodes.filter((n) => n.agent).map((n) => n.kind).sort(), ['Hopper', 'Slime']);

  const t0 = Date.now();
  const r = await o.ship(req, (e) => {
    if (e.type === 'agent') console.log(`  [${e.kind}] ${e.state}${e.detail ? `: ${e.detail}` : ''}`);
    if (e.type === 'log') console.log(`  ${e.kind ? `[${e.kind}] ` : ''}${e.text}`);
  });
  console.log(`\nshipped in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${r.rounds} fix round(s), ${r.tokens.input} in / ${r.tokens.output} out tokens`);
  for (const b of r.behaviors.filter((b) => ['Hopper.Pounce', 'Slime.Hop'].includes(b.key))) console.log(`  ${b.key}: ${b.status}${b.report.length ? `\n    ${b.report.join('\n    ')}` : ''}`);

  assert.equal(r.error, undefined, r.error);
  const lock: Lock = JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8'));
  for (const key of ['Hopper.Pounce', 'Slime.Hop']) {
    const res = r.behaviors.find((b) => b.key === key)!;
    const file = join(engine, `crates/behaviors/src/nodes/${key.split('.')[0].toLowerCase()}/${key.toLowerCase().replace('.', '_')}.rs`);
    if (res.status === 'verified') {
      // Committed: the agent's code is in the engine, under a generated header, and the lock says verified.
      assert.ok(existsSync(file), `${key} verified but not committed`);
      assert.match(readFileSync(file, 'utf8'), /agent code/);
      assert.equal(lock.behaviors[key].status, 'verified');
      assert.equal(lock.behaviors[key].by, 'claude');
      console.log(`\n── ${key} (committed) ──\n${readFileSync(file, 'utf8')}`);
    } else {
      // Not verified: the reason is reported, and recorded for the next ship's retry.
      assert.ok(res.report.length, `${key} failed without a report`);
      assert.equal(lock.behaviors[key]?.status, 'failing');
    }
  }
  // Built-ins nobody touched stay verified.
  assert.equal(r.behaviors.find((b) => b.key === 'Player.Move')!.status, 'verified');
});
