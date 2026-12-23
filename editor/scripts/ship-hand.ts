// Ship a project with code you wrote yourself. It's the same pipeline as Ship (stage the
// engine, build, check every contract, simulate every stage, commit, write the lock),
// with a person in place of the node agents: each behavior that needs code reads it
// from `<dir>/<Class.Behavior>.rs`. Behaviors already up to date are kept, as in Ship.
//
//   npm run ship:hand -- <project.akimbo.json> <dir>
//
// Then `npm run engine` rebuilds the editor's engine with the new code.
import { existsSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import type { Project } from '../src/renderer/src/model/types';
import { buildShipRequest } from '../src/renderer/src/governance/brief';
import { syncProject } from '../src/renderer/src/model/kinds';
import { Orchestrator } from '../src/main/governance/orchestrator';
import { HandNodeAgent } from '../src/main/governance/agent';

const [file, dir] = process.argv.slice(2);
if (!file || !dir) {
  console.error('usage: npm run ship:hand -- <project.akimbo.json> <code dir>');
  process.exit(2);
}
const project = JSON.parse(readFileSync(resolve(file), 'utf8')) as Project;
syncProject(project);
const read = (key: string) => {
  const f = join(resolve(dir), `${key}.rs`);
  return existsSync(f) ? readFileSync(f, 'utf8') : null;
};
const engine = join(process.cwd(), '..', 'engine');
const o = new Orchestrator({ engine, agentName: 'hand', makeAgent: (kind) => new HandNodeAgent(kind, read), maxRounds: 0 });
const req = buildShipRequest(project);
const r = await o.ship(req, (e) => {
  if (e.type === 'plan') for (const n of e.plan.nodes) for (const op of n.ops) if (op.op !== 'keep') console.log(`plan  ${op.key}: ${op.op} (${op.reason})`);
  if (e.type === 'log') console.log(`log   ${e.kind ? `${e.kind}: ` : ''}${e.text}`);
});
if (r.error) console.error(`error ${r.error}`);
for (const b of r.behaviors) console.log(`${b.status.padEnd(9)} ${b.key}${b.report.length ? `\n          ${b.report.join('\n          ')}` : ''}`);
process.exit(r.ok ? 0 : 1);
