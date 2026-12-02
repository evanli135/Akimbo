// The orchestrator's sandbox: a staging copy of the engine where agents' code is
// integrated, built and verified before anything touches the real crate.
//
//   prepare()  copy engine/ (minus target/) into a temp dir
//   build()    cargo build the `verify` example; compile errors grouped by file
//   verify()   run it on every stage's scene; faults grouped by behavior
//   commit()   replace the real nodes/ dir with the staged one (the dev server
//              then rebuilds the wasm and the editor swaps engines)

import { spawn } from 'child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative, sep } from 'path';
import type { Lock } from '../../shared/governance';
import { NODES_DIR } from './rust';

export interface BuildResult {
  ok: boolean;
  /** Compile errors keyed by repo-relative file (`crates/behaviors/src/nodes/slime/slime_hop.rs`). */
  byFile: Map<string, string[]>;
  /** Errors in files no agent owns (should not happen; reported to every agent). */
  other: string[];
}

export interface VerifyFault {
  kind: string;
  behavior: string;
  message: string;
  count: number;
  tick: number;
  script: string;
}

export interface VerifyReport {
  scenes: { file: string; stage?: string; error?: string; unimplemented?: string[]; diagnostics?: { level: string; code: string; behavior: string; message: string }[]; faults?: VerifyFault[] }[];
}

const CARGO = existsSync(join(process.env.HOME ?? '', '.cargo/bin/cargo')) ? join(process.env.HOME ?? '', '.cargo/bin/cargo') : 'cargo';
const ANSI = /\u001b\[[0-9;]*m/g;

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      p.kill('SIGKILL');
    }, timeoutMs);
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
    p.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(e), timedOut });
    });
  });
}

export class Workspace {
  readonly stage: string;
  readonly target: string;

  constructor(
    /** The real engine directory (contains Cargo.toml). */
    readonly engine: string,
    stageDir?: string,
    targetDir?: string,
  ) {
    this.stage = stageDir ?? join(tmpdir(), 'akimbo-stage');
    // Separate target dir: staged builds never fight the dev server's wasm build.
    this.target = targetDir ?? join(engine, 'target', 'governance');
  }

  prepare(): void {
    rmSync(this.stage, { recursive: true, force: true });
    cpSync(this.engine, this.stage, {
      recursive: true,
      filter: (src) => {
        const rel = relative(this.engine, src);
        return !(rel === 'target' || rel.startsWith(`target${sep}`) || rel.startsWith('.git'));
      },
    });
  }

  private nodes(root: string): string {
    return join(root, NODES_DIR);
  }

  /** Repo-relative path of a behavior file. */
  rel(module: string, fn: string): string {
    return `${NODES_DIR}/${module}/${fn}.rs`;
  }

  /** A behavior file from the real engine (`engine`) or the staging copy. */
  read(module: string, fn: string, from: 'engine' | 'stage' = 'stage'): string | null {
    const p = join(this.nodes(from === 'engine' ? this.engine : this.stage), module, `${fn}.rs`);
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  }

  write(rel: string, text: string): void {
    const p = join(this.stage, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, text);
  }

  remove(rel: string): void {
    rmSync(join(this.stage, rel), { force: true });
  }

  /** Delete staged node dirs and behavior files that are no longer referenced. */
  prune(keep: Map<string, Set<string>>): void {
    const root = this.nodes(this.stage);
    if (!existsSync(root)) return;
    for (const d of readdirSync(root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const fns = keep.get(d.name);
      if (!fns) {
        rmSync(join(root, d.name), { recursive: true, force: true });
        continue;
      }
      for (const f of readdirSync(join(root, d.name))) {
        if (f !== 'mod.rs' && f.endsWith('.rs') && !fns.has(f.slice(0, -3))) rmSync(join(root, d.name, f));
      }
    }
  }

  async build(): Promise<BuildResult> {
    const r = await run(CARGO, ['build', '--offline', '-p', 'akimbo-behaviors', '--example', 'verify', '--message-format=json'], this.stage, { CARGO_TARGET_DIR: this.target }, 300_000);
    const byFile = new Map<string, string[]>();
    const other: string[] = [];
    for (const line of r.stdout.split('\n')) {
      if (!line.startsWith('{')) continue;
      let m: { reason?: string; message?: { level: string; rendered?: string; spans?: { file_name: string; is_primary: boolean }[] } };
      try {
        m = JSON.parse(line);
      } catch {
        continue;
      }
      if (m.reason !== 'compiler-message' || !m.message || m.message.level !== 'error') continue;
      const text = (m.message.rendered ?? '').replace(ANSI, '').trim();
      const span = m.message.spans?.find((s) => s.is_primary) ?? m.message.spans?.[0];
      const file = span?.file_name.replace(/\\/g, '/');
      if (file && file.includes(`${NODES_DIR}/`) && !file.endsWith('/mod.rs')) {
        const key = file.slice(file.indexOf(NODES_DIR));
        byFile.set(key, [...(byFile.get(key) ?? []), text]);
      } else if (text && !/^aborting due to|could not compile/.test(text.replace(/^error: /, ''))) {
        other.push(text);
      }
    }
    if (r.code !== 0 && byFile.size === 0 && other.length === 0) other.push((r.stderr || 'build failed').replace(ANSI, '').trim().split('\n').slice(-20).join('\n'));
    return { ok: r.code === 0, byFile, other };
  }

  async verify(scenes: { stage: string; json: string }[], clips: string[]): Promise<VerifyReport> {
    const dir = join(this.stage, 'scenes');
    mkdirSync(dir, { recursive: true });
    const files = scenes.map((s, i) => {
      const f = join(dir, `stage${i}.json`);
      writeFileSync(f, s.json);
      return f;
    });
    const bin = join(this.target, 'debug', 'examples', process.platform === 'win32' ? 'verify.exe' : 'verify');
    const r = await run(bin, ['--clips', clips.join(','), ...files], this.stage, {}, 60_000);
    if (r.timedOut) throw new Error('verification timed out (a behavior may loop forever)');
    try {
      return JSON.parse(r.stdout) as VerifyReport;
    } catch {
      throw new Error(`verification crashed: ${(r.stderr || r.stdout).trim().slice(-800)}`);
    }
  }

  /** Make the staged nodes/ the real one. */
  commit(): void {
    const from = this.nodes(this.stage);
    const to = this.nodes(this.engine);
    rmSync(to, { recursive: true, force: true });
    cpSync(from, to, { recursive: true });
  }

  // ── Lockfile ──

  lockPath(): string {
    return join(this.engine, 'akimbo.lock.json');
  }

  readLock(): Lock {
    try {
      const l = JSON.parse(readFileSync(this.lockPath(), 'utf8')) as Lock;
      if (l.version === 1 && l.behaviors) return l;
    } catch {
      /* missing or unreadable: start fresh */
    }
    return { version: 1, behaviors: {} };
  }

  writeLock(lock: Lock): void {
    const sorted: Lock = { version: 1, behaviors: Object.fromEntries(Object.entries(lock.behaviors).sort(([a], [b]) => a.localeCompare(b))) };
    writeFileSync(this.lockPath(), JSON.stringify(sorted, null, 2) + '\n');
  }
}
