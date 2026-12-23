// `npm run smoke:packaged`: run the smoke test (src/main/smoke.ts) against the
// app electron-builder just made in dist/, whatever the platform. Exits with its result.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const find = () => {
  if (process.platform === 'darwin') {
    const dir = readdirSync(dist).find((d) => d.startsWith('mac') && existsSync(join(dist, d, 'Akimbo.app')));
    return dir && join(dist, dir, 'Akimbo.app', 'Contents', 'MacOS', 'Akimbo');
  }
  if (process.platform === 'win32') return join(dist, 'win-unpacked', 'Akimbo.exe');
  return join(dist, 'linux-unpacked', 'akimbo-editor');
};

const bin = find();
if (!bin || !existsSync(bin)) {
  console.error(`smoke: no packaged app in ${dist} (run npm run dist first)`);
  process.exit(1);
}
// Linux CI has no setuid sandbox helper; the smoke test loads only the app's own files.
const args = ['--smoke-test', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
console.log(`smoke: ${bin}`);
const r = spawnSync(bin, args, { stdio: 'inherit', timeout: 120_000 });
process.exit(r.status ?? 1);
