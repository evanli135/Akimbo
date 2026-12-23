// Where Ship works on the engine (GOVERNANCE.md, "Installed app").
//
// In the repo (dev) it's ../engine. An installed app carries the engine source in its
// Resources, but that folder is part of the signed bundle and may not be writable, so Ship
// works on a copy in the user's data folder instead:
//
//   first launch   copy Resources/engine → <userData>/engine
//   app update     a fresh copy of the new bundle, with the user's shipped code merged back in
//                  (their lock entries win over the bundle's for the same behavior key)
//
// Pure fs, so tests can run it without Electron.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { join, relative, sep } from 'path';
import type { Lock, LockEntry } from '../../shared/governance';
import { moduleName, NODES_DIR, nodeModule, nodesIndex, shippedRows, type ShippedRow } from './rust';

const STAMP = '.akimbo-bundle';

/** Points cargo at the crates bundled in `vendor/` (made by `npm run dist`), so builds work offline. */
const VENDOR_CONFIG = `# Written by Akimbo: build with the crates bundled in vendor/, never the network.
[source.crates-io]
replace-with = "vendored"

[source.vendored]
directory = "vendor"
`;

export interface EngineHome {
  /** The engine Ship builds, verifies and commits to. */
  engine: string;
  /** What happened at startup, for the log. */
  event: 'dev' | 'env' | 'fresh' | 'current' | 'updated';
  /** Behavior keys whose shipped code was carried across an update. */
  carried?: string[];
}

function copyTree(from: string, to: string): void {
  cpSync(from, to, {
    recursive: true,
    filter: (src) => {
      const rel = relative(from, src);
      return !(rel === 'target' || rel.startsWith(`target${sep}`) || rel.startsWith('.git') || rel === '.cargo' || rel.startsWith(`.cargo${sep}`));
    },
  });
}

function readLock(engine: string): Lock {
  try {
    return JSON.parse(readFileSync(join(engine, 'akimbo.lock.json'), 'utf8')) as Lock;
  } catch {
    return { version: 1, behaviors: {} };
  }
}

/** The user shipped this (or changed it) since the bundle it came from: keep theirs. */
function theirs(mine: LockEntry, bundled: LockEntry | undefined): boolean {
  return !bundled || bundled.code !== mine.code || bundled.hash !== mine.hash;
}

/** A lock entry's file (repo-relative: `engine/crates/…`) under an engine folder. */
const fileIn = (engine: string, file: string) => join(engine, file.replace(/^engine[\\/]/, ''));

function writeConfig(engine: string): void {
  if (!existsSync(join(engine, 'vendor'))) return;
  mkdirSync(join(engine, '.cargo'), { recursive: true });
  writeFileSync(join(engine, '.cargo', 'config.toml'), VENDOR_CONFIG);
}

/**
 * Make `home` a writable engine for the bundle at `bundled`, version `version`.
 * Returns what it did. Never touches `bundled`.
 */
export function syncEngineHome(bundled: string, home: string, version: string): EngineHome {
  const stamp = join(home, STAMP);
  if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === version) return { engine: home, event: 'current' };

  const fresh = `${home}.new`;
  rmSync(fresh, { recursive: true, force: true });
  copyTree(bundled, fresh);
  const carried: string[] = [];

  if (existsSync(home)) {
    // An update: bring back what the user shipped.
    const old = readLock(home);
    const lock = readLock(fresh);
    const mine = Object.entries(old.behaviors).filter(([k, e]) => theirs(e, lock.behaviors[k]) && existsSync(fileIn(home, e.file)));
    const rows = new Map<string, Map<string, ShippedRow>>(); // module → key → row
    const rowsOf = (root: string, mod: string) => {
      const f = join(root, NODES_DIR, mod, 'mod.rs');
      return existsSync(f) ? shippedRows(readFileSync(f, 'utf8')) : new Map<string, ShippedRow>();
    };
    for (const [key, e] of mine) {
      const mod = moduleName(key.slice(0, key.indexOf('.')));
      const row = rowsOf(home, mod).get(key);
      if (!row) continue; // not in its generated table: nothing a build would use
      if (!rows.has(mod)) rows.set(mod, rowsOf(fresh, mod));
      rows.get(mod)!.set(key, row);
      mkdirSync(join(fileIn(fresh, e.file), '..'), { recursive: true });
      cpSync(fileIn(home, e.file), fileIn(fresh, e.file));
      lock.behaviors[key] = e;
      carried.push(key);
    }
    // Regenerate the tables of the modules that changed, and the index of every module.
    for (const [mod, table] of rows) {
      const kind = [...table.keys()][0]?.split('.')[0] ?? mod;
      writeFileSync(join(fresh, NODES_DIR, mod, 'mod.rs'), nodeModule(kind, [], [...table.values()]));
    }
    if (rows.size) {
      const root = join(fresh, NODES_DIR);
      const kinds = readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'mod.rs')))
        .map((d) => [...rowsOf(fresh, d.name).keys()][0]?.split('.')[0] ?? d.name);
      writeFileSync(join(root, 'mod.rs'), nodesIndex(kinds));
    }
    writeFileSync(join(fresh, 'akimbo.lock.json'), JSON.stringify(lock, null, 2) + '\n');
    // Keep the build cache: the next build is incremental.
    if (existsSync(join(home, 'target'))) renameSync(join(home, 'target'), join(fresh, 'target'));
  }

  writeConfig(fresh);
  writeFileSync(join(fresh, STAMP), version + '\n');
  const existed = existsSync(home);
  rmSync(home, { recursive: true, force: true });
  renameSync(fresh, home);
  return { engine: home, event: existed ? 'updated' : 'fresh', carried };
}
