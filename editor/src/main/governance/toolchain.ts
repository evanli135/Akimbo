// The Rust toolchain Ship builds with (GOVERNANCE.md, "Installed app").
//
// Found in this order: AKIMBO_CARGO (an explicit cargo), Akimbo's own copy in
// <userData>/toolchain, the user's rustup (~/.cargo/bin), then PATH. Apps started from the
// Dock or Start menu don't get the shell's PATH, so ~/.cargo/bin is checked by name.
//
// Akimbo's own copy is a pinned Rust installed with the official rustup-init into its own
// folder (RUSTUP_HOME / CARGO_HOME there): nothing on the system or in the shell profile changes.
// Native builds (verification) also need a linker: Apple's Command Line Tools on macOS, a C
// compiler on Linux; on Windows the GNU toolchain brings its own.

import { spawn, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { delimiter, join } from 'path';

/** The Rust Akimbo installs (and tests against). Bump with the engine. */
export const RUST_VERSION = '1.100.1';
const WASM = 'wasm32-unknown-unknown';
const exe = (name: string) => (process.platform === 'win32' ? `${name}.exe` : name);

export interface Toolchain {
  cargo: string;
  /** Environment to run cargo with (PATH, and RUSTUP_HOME / CARGO_HOME for Akimbo's copy). */
  env: Record<string, string>;
  source: 'env' | 'akimbo' | 'user' | 'path';
}

export interface ToolchainStatus {
  /** Ship can build: cargo, the wasm target and a linker are all there. */
  ready: boolean;
  source?: Toolchain['source'];
  version?: string;
  /** cargo found but it can't build for the browser engine. */
  wasm: boolean;
  /** A system linker for native builds; `hint` says how to get one. */
  linker: { ok: boolean; hint?: string; install?: 'xcode' };
  /** Rough disk space Akimbo's own copy takes (Rust 1.100 minimal + wasm target: ~560 MB), for the prompt. */
  downloadMb: number;
}

export type InstallEvent = { stage: 'download' | 'install' | 'done' | 'error'; text: string };

export class Toolchains {
  constructor(readonly home: string) {}

  private akimbo(): Toolchain | null {
    const cargoHome = join(this.home, 'cargo');
    const cargo = join(cargoHome, 'bin', exe('cargo'));
    if (!existsSync(cargo)) return null;
    return { cargo, source: 'akimbo', env: { CARGO_HOME: cargoHome, RUSTUP_HOME: join(this.home, 'rustup'), RUSTUP_TOOLCHAIN: RUST_VERSION, PATH: `${join(cargoHome, 'bin')}${delimiter}${process.env.PATH ?? ''}` } };
  }

  /** The toolchain Ship should use, or null when there's none. */
  find(): Toolchain | null {
    if (process.env.AKIMBO_CARGO) return { cargo: process.env.AKIMBO_CARGO, env: {}, source: 'env' };
    const own = this.akimbo();
    if (own) return own;
    const userBin = join(homedir(), '.cargo', 'bin');
    if (existsSync(join(userBin, exe('cargo')))) return { cargo: join(userBin, exe('cargo')), env: { PATH: `${userBin}${delimiter}${process.env.PATH ?? ''}` }, source: 'user' };
    const r = spawnSync(exe('cargo'), ['--version'], { encoding: 'utf8' });
    return r.status === 0 ? { cargo: exe('cargo'), env: {}, source: 'path' } : null;
  }

  status(): ToolchainStatus {
    const linker = linkerStatus();
    const downloadMb = 600;
    const t = this.find();
    if (!t) return { ready: false, wasm: false, linker, downloadMb };
    const env = { ...process.env, ...t.env };
    const version = spawnSync(t.cargo, ['--version'], { env, encoding: 'utf8' }).stdout?.trim();
    // rustc --print sysroot tells where the targets are; a missing wasm std means no browser build.
    const sysroot = spawnSync(join(t.cargo, '..', exe('rustc')), ['--print', 'sysroot'], { env, encoding: 'utf8' }).stdout?.trim();
    const wasm = t.source === 'env' || (!!sysroot && existsSync(join(sysroot, 'lib', 'rustlib', WASM)));
    return { ready: !!version && wasm && linker.ok, source: t.source, version, wasm, linker, downloadMb };
  }

  /**
   * Install Akimbo's own Rust: download rustup-init from static.rust-lang.org, check it
   * against its published SHA-256, run it into <home>. Only on the user's say-so (the Ship panel asks).
   */
  async install(on: (e: InstallEvent) => void): Promise<boolean> {
    const triple = hostTriple();
    if (!triple) {
      on({ stage: 'error', text: `Akimbo can't install Rust on ${process.platform}/${process.arch}. Install it from rustup.rs instead.` });
      return false;
    }
    try {
      mkdirSync(this.home, { recursive: true });
      const url = `https://static.rust-lang.org/rustup/dist/${triple}/${exe('rustup-init')}`;
      on({ stage: 'download', text: 'Downloading the Rust installer…' });
      const [bin, sum] = await Promise.all([fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url}: ${r.status}`)))), fetch(`${url}.sha256`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${url}.sha256: ${r.status}`))))]);
      const want = sum.trim().split(/\s+/)[0];
      const got = createHash('sha256').update(Buffer.from(bin)).digest('hex');
      if (want !== got) throw new Error('the Rust installer failed its checksum; nothing was installed');
      const init = join(this.home, exe('rustup-init'));
      writeFileSync(init, Buffer.from(bin));
      chmodSync(init, 0o755);
      // rustup prints nothing while it downloads unless it has a terminal: show the time instead.
      const t0 = Date.now();
      let step = `Installing Rust ${RUST_VERSION}`;
      const tick = () => {
        const s = Math.round((Date.now() - t0) / 1000);
        on({ stage: 'install', text: `${step}… ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} (usually a few minutes)` });
      };
      tick();
      const timer = setInterval(tick, 1000);
      const args = ['-y', '--no-modify-path', '--profile', 'minimal', '--default-toolchain', RUST_VERSION, '--target', WASM, ...(process.platform === 'win32' ? ['--default-host', triple] : [])];
      const env = { ...process.env, CARGO_HOME: join(this.home, 'cargo'), RUSTUP_HOME: join(this.home, 'rustup') };
      const code = await new Promise<number | null>((resolve) => {
        const p = spawn(init, args, { env });
        const line = (d: Buffer) => {
          for (const l of d.toString().split(/\r?\n/)) {
            const m = /(downloading|installing) component '([^']+)'/.exec(l);
            if (m) step = `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}`;
          }
        };
        p.stdout.on('data', line);
        p.stderr.on('data', line);
        p.on('close', resolve);
        p.on('error', () => resolve(-1));
      });
      clearInterval(timer);
      rmSync(init, { force: true });
      if (code !== 0) throw new Error(`the Rust installer exited with ${code}`);
      on({ stage: 'done', text: `Rust ${RUST_VERSION} is ready.` });
      return true;
    } catch (e) {
      on({ stage: 'error', text: `Couldn't set up Rust: ${(e as Error).message}` });
      return false;
    }
  }
}

/** rustup's name for this machine. Windows uses the GNU host, which brings its own linker. */
export function hostTriple(platform = process.platform, arch = process.arch): string | null {
  const a = arch === 'arm64' ? 'aarch64' : arch === 'x64' ? 'x86_64' : null;
  if (!a) return null;
  if (platform === 'darwin') return `${a}-apple-darwin`;
  if (platform === 'linux') return `${a}-unknown-linux-gnu`;
  if (platform === 'win32') return a === 'x86_64' ? 'x86_64-pc-windows-gnu' : null;
  return null;
}

function linkerStatus(): ToolchainStatus['linker'] {
  if (process.platform === 'darwin') {
    const ok = spawnSync('xcode-select', ['-p']).status === 0;
    return ok ? { ok } : { ok, hint: "Ship also needs Apple's Command Line Tools (free, about 1 GB).", install: 'xcode' };
  }
  if (process.platform === 'linux') {
    const ok = spawnSync('cc', ['--version']).status === 0;
    return ok ? { ok } : { ok, hint: 'Ship also needs a C compiler to link with: install gcc or clang (e.g. `sudo apt install build-essential`).' };
  }
  return { ok: true };
}

/** Opens Apple's installer for the Command Line Tools (the user finishes it there). */
export function installXcodeTools(): void {
  spawn('xcode-select', ['--install'], { detached: true, stdio: 'ignore' }).unref();
}
