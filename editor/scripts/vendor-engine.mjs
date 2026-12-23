// `npm run vendor`: copy the crates the engine depends on into engine/vendor, so the installed
// app's Ship builds offline (main/governance/engineHome.ts points cargo at them). `npm run dist` runs it.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const engine = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'engine');
const cargoBin = join(homedir(), '.cargo', 'bin');
const env = { ...process.env, PATH: existsSync(cargoBin) ? `${cargoBin}${delimiter}${process.env.PATH ?? ''}` : process.env.PATH };
const r = spawnSync('cargo', ['vendor', '--locked', '--versioned-dirs', 'vendor'], { cwd: engine, env, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
if (r.status !== 0) process.exit(r.status ?? 1);
console.log('vendor: engine/vendor is up to date');
