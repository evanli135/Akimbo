// Migration: regenerate every node's generated mod.rs with the contract and
// code fingerprints, and record each file's code hash and dependencies in the lock.
// Only behaviors whose lock entry matches the sample project's current contract
// are resealed; anything else is left for Ship. `npm run reseal`.
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { sampleProject } from '../src/renderer/src/model/project';
import { buildShipRequest } from '../src/renderer/src/governance/brief';
import { moduleName, nodeModule, nodesIndex, NODES_DIR } from '../src/main/governance/rust';
import { hash, type BehaviorBrief, type Lock } from '../src/shared/governance';

const engine = join(process.cwd(), '..', 'engine');
const lockPath = join(engine, 'akimbo.lock.json');
const lock: Lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const req = buildShipRequest(sampleProject());
const kinds: string[] = [];
for (const n of req.nodes) {
  const briefs: BehaviorBrief[] = [];
  for (const b of n.behaviors) {
    const e = lock.behaviors[b.key];
    if (!e || e.hash !== b.hash) continue;
    const file = join(engine, NODES_DIR, moduleName(n.kind), `${b.fn}.rs`);
    let src: string;
    try {
      src = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    e.code = hash(src);
    e.deps = b.deps;
    briefs.push(b);
  }
  if (!briefs.length) continue;
  kinds.push(n.kind);
  writeFileSync(join(engine, NODES_DIR, moduleName(n.kind), 'mod.rs'), nodeModule(n.kind, briefs));
  console.log(`${n.kind}: ${briefs.map((b) => b.key).join(', ')}`);
}
writeFileSync(join(engine, NODES_DIR, 'mod.rs'), nodesIndex(kinds));
writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
