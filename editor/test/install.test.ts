// The installed app (GOVERNANCE.md, "Installed app"): Ship works on a writable copy of the
// bundled engine, and an app update keeps the code the user shipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative } from 'path';
import { syncEngineHome } from '../src/main/governance/engineHome';
import { hostTriple } from '../src/main/governance/toolchain';
import { behaviorFile, nodeModule, nodesIndex, NODES_DIR, shippedRows } from '../src/main/governance/rust';
import type { BehaviorBrief, Lock } from '../src/shared/governance';

const REAL = join(process.cwd(), '..', 'engine');
function bundle(): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'akimbo-bundle-')), 'engine');
  cpSync(REAL, dir, { recursive: true, filter: (s) => !/^(target|\.git|\.cargo|vendor)(\/|$)/.test(relative(REAL, s)) });
  mkdirSync(join(dir, 'vendor'), { recursive: true });
  return dir;
}
const lockOf = (e: string): Lock => JSON.parse(readFileSync(join(e, 'akimbo.lock.json'), 'utf8'));

test('installed: the first launch copies the bundled engine somewhere writable, once', () => {
  const b = bundle();
  const home = join(mkdtempSync(join(tmpdir(), 'akimbo-home-')), 'engine');
  assert.equal(syncEngineHome(b, home, '1.0.0').event, 'fresh');
  assert.ok(existsSync(join(home, 'Cargo.toml')));
  assert.match(readFileSync(join(home, '.cargo', 'config.toml'), 'utf8'), /directory = "vendor"/, 'builds use the bundled crates');
  assert.equal(syncEngineHome(b, home, '1.0.0').event, 'current', 'same version: left alone');
});

test("installed: an update starts from the new bundle but keeps the user's shipped code", () => {
  const b = bundle();
  const home = join(mkdtempSync(join(tmpdir(), 'akimbo-home-')), 'engine');
  syncEngineHome(b, home, '1.0.0');
  // The user ships a class of their own (Foo.Bar)…
  const brief: BehaviorBrief = { key: 'Foo.Bar', fn: 'foo_bar', script: '', signature: { trigger: 'tick', reads: [], writes: [], emits: [] }, hash: 'abc', deps: { chain: ['Foo'], fields: {}, events: {} } };
  const nodes = join(home, NODES_DIR);
  mkdirSync(join(nodes, 'foo'), { recursive: true });
  writeFileSync(join(nodes, 'foo', 'foo_bar.rs'), behaviorFile('Foo', brief, 'use akimbo_kernel::api::*;\npub fn foo_bar(_ctx: &Ctx, _me: &Me, _out: &mut Out) {}', 'claude'));
  writeFileSync(join(nodes, 'foo', 'mod.rs'), nodeModule('Foo', [brief]));
  const index = readFileSync(join(nodes, 'mod.rs'), 'utf8');
  const kinds = [...index.matchAll(/^pub mod (\w+);/gm)].map((m) => m[1]);
  writeFileSync(join(nodes, 'mod.rs'), nodesIndex([...kinds, 'Foo']));
  const lock = lockOf(home);
  lock.behaviors['Foo.Bar'] = { hash: 'abc', status: 'verified', file: `engine/${NODES_DIR}/foo/foo_bar.rs`, shippedAt: '', by: 'claude', report: [], code: 'u1' };
  // …and re-ships a bundled behavior (its code changed).
  const [mineKey, mine] = Object.entries(lock.behaviors).find(([k]) => k.startsWith('Player.'))!;
  lock.behaviors[mineKey] = { ...mine, code: 'changed', by: 'claude' };
  const mineFile = join(home, mine.file.replace(/^engine\//, ''));
  writeFileSync(mineFile, readFileSync(mineFile, 'utf8') + '\n// edited by the user\n');
  writeFileSync(join(home, 'akimbo.lock.json'), JSON.stringify(lock));

  const r = syncEngineHome(b, home, '1.1.0');
  assert.equal(r.event, 'updated');
  assert.deepEqual([...(r.carried ?? [])].sort(), [mineKey, 'Foo.Bar'].sort());
  const after = lockOf(home);
  assert.equal(after.behaviors['Foo.Bar']?.code, 'u1');
  assert.equal(after.behaviors[mineKey].code, 'changed');
  assert.match(readFileSync(mineFile, 'utf8'), /edited by the user/);
  assert.ok(shippedRows(readFileSync(join(nodes, 'foo', 'mod.rs'), 'utf8')).has('Foo.Bar'));
  assert.match(readFileSync(join(nodes, 'mod.rs'), 'utf8'), /pub mod foo;/, 'the index lists the carried module');
  assert.equal(readFileSync(join(home, '.akimbo-bundle'), 'utf8').trim(), '1.1.0');
});

test('installed: Akimbo installs Rust for the machines it ships to', () => {
  assert.equal(hostTriple('darwin', 'arm64'), 'aarch64-apple-darwin');
  assert.equal(hostTriple('darwin', 'x64'), 'x86_64-apple-darwin');
  assert.equal(hostTriple('linux', 'x64'), 'x86_64-unknown-linux-gnu');
  assert.equal(hostTriple('win32', 'x64'), 'x86_64-pc-windows-gnu', 'the GNU host brings its own linker');
  assert.equal(hostTriple('freebsd', 'x64'), null);
});
