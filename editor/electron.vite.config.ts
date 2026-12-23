import { exec } from 'child_process';
import { resolve } from 'path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/**
 * Dev only: rebuild the wasm engine whenever Rust under engine/crates changes.
 * The new akimbo.wasm then reloads the window (engine/runtime.ts), so the editor
 * never runs against an engine from an older build.
 */
function engineWatch(): Plugin {
  const crates = resolve(__dirname, '../engine/crates');
  let building = false;
  let again = false;
  let timer: NodeJS.Timeout | undefined;
  return {
    name: 'akimbo-engine-watch',
    apply: 'serve',
    configureServer(server) {
      const log = server.config.logger;
      const build = (): void => {
        if (building) {
          again = true;
          return;
        }
        building = true;
        log.info('[engine] Rust changed, rebuilding wasm…', { timestamp: true });
        exec('npm run engine', { cwd: __dirname, env: { ...process.env, PATH: `${process.env.HOME}/.cargo/bin:${process.env.PATH}` } }, (err, _out, stderr) => {
          building = false;
          if (err) log.error(`[engine] build failed; the editor keeps the last good engine\n${stderr.split('\n').filter((l) => /error|-->/.test(l)).slice(0, 12).join('\n')}`, { timestamp: true });
          else log.info('[engine] rebuilt; the editor swaps in the new engine', { timestamp: true });
          if (again) {
            again = false;
            build();
          }
        });
      };
      server.watcher.add(crates);
      server.watcher.on('change', (file) => {
        if (!file.startsWith(crates) || !/\.(rs|toml)$/.test(file)) return;
        clearTimeout(timer);
        timer = setTimeout(build, 250);
      });
    },
  };
}

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()] },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: {
    resolve: { alias: { '@': resolve('src/renderer/src') } },
    plugins: [react(), engineWatch()],
    // The Docs window bundles the repo's Markdown (docs/, ENGINE.md…), which lives above editor/.
    server: { fs: { allow: [resolve(__dirname, '..')] } },
  },
});
