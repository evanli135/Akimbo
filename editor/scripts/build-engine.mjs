// `npm run engine`: build the Rust kernel to wasm and copy it into the editor.
// Plain Node so it runs the same on macOS, Linux and Windows (CI packages all three).
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const editor = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const engine = resolve(editor, '..', 'engine');
const cargoBin = join(homedir(), '.cargo', 'bin');
const env = { ...process.env, PATH: existsSync(cargoBin) ? `${cargoBin}${delimiter}${process.env.PATH ?? ''}` : process.env.PATH };

const r = spawnSync('cargo', ['build', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'akimbo-wasm'], { cwd: engine, env, stdio: 'inherit', shell: process.platform === 'win32' });
if (r.error) {  console.error('Could not start Cargo. Install Rust via https://rustup.rs and restart your terminal.', r.error.message);}if (r.status !== 0) process.exit(r.status ?? 1);

copyFileSync(join(engine, 'target', 'wasm32-unknown-unknown', 'release', 'akimbo_wasm.wasm'), join(editor, 'src', 'renderer', 'src', 'engine', 'akimbo.wasm'));
console.log('engine: akimbo.wasm updated');
