// Migration: regenerate every node's generated mod.rs with the contract and
// code fingerprints, and record each file's code hash and dependencies in the lock.
// Only behaviors whose lock entry matches the sample project's current contract
// are resealed; anything else is left for Ship. `npm run reseal`.
//
// Behaviors the lock vouches for that aren't in the sample project (a developer's
// own, shipped from their project) are kept exactly as they were: their row in the
// node's current mod.rs is carried over, and their node stays in the index.
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { sampleProject } from '../src/renderer/src/model/project';
import { buildShipRequest } from '../src/renderer/src/governance/brief';
import { moduleName, nodeModule, nodesIndex, NODES_DIR } from '../src/main/governance/rust';
import { hash, type BehaviorBrief, type Lock } from '../src/shared/governance';

const engine = join(process.cwd(), '..', 'engine');
const lockPath = join(engine, 'akimbo.lock.json');
const lock: Lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const req = buildShipRequest(sampleProject());
const modPath = (kind: string) => join(engine, NODES_DIR, moduleName(kind), 'mod.rs');

/** A node's current mod.rs, as `mod` lines and SHIPPED rows keyed by behavior. */
function currentRows(kind: string): Map<string, { mod: string; row: string }> {
  const out = new Map<string, { mod: string; row: string }>();
  if (!existsSync(modPath(kind))) return out;
  const src = readFileSync(modPath(kind), 'utf8');
  for (const line of src.split('\n')) {
    const m = /^\s*\("([^"]+)", ship!\((\w+)::/.exec(line);
    if (m) out.set(m[1], { mod: `mod ${m[2]};`, row: line });
  }
  return out;
}

const resealed = new Map<string, BehaviorBrief[]>();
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
  if (briefs.length) resealed.set(n.kind, briefs);
}

// Everything else the lock vouches for, with its file still there: keep its row as is.
const kept = new Map<string, { key: string; mod: string; row: string }[]>();
const done = new Set([...resealed.values()].flat().map((b) => b.key));
for (const [key, e] of Object.entries(lock.behaviors)) {
  if (done.has(key) || !e.code || !existsSync(join(engine, '..', e.file))) continue;
  const kind = key.slice(0, key.indexOf('.'));
  const old = currentRows(kind).get(key);
  if (!old) {
    console.warn(`${key}: in the lock but not in ${moduleName(kind)}/mod.rs, so it can't be carried over; ship it again.`);
    continue;
  }
  kept.set(kind, [...(kept.get(kind) ?? []), { key, ...old }]);
}

const kinds = [...new Set([...resealed.keys(), ...kept.keys()])];
for (const kind of kinds) {
  let src = nodeModule(kind, resealed.get(kind) ?? []);
  const extra = kept.get(kind) ?? [];
  if (extra.length) {
    const mods = extra.map((x) => x.mod).join('\n');
    const rows = extra.map((x) => x.row).join('\n');
    src = src.replace('\n\npub const SHIPPED', `\n${mods}\n\npub const SHIPPED`).replace('\n];\n', `\n${rows}\n];\n`);
    // A node with only kept rows starts from empty lists; drop the blank lines they leave.
    src = src.replace(/\n{3,}/g, '\n\n').replace('&[\n\n', '&[\n');
  }
  writeFileSync(modPath(kind), src);
  const names = [...(resealed.get(kind) ?? []).map((b) => b.key), ...extra.map((x) => `${x.key} (kept)`)];
  console.log(`${kind}: ${names.join(', ')}`);
}
writeFileSync(join(engine, NODES_DIR, 'mod.rs'), nodesIndex(kinds));
writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
