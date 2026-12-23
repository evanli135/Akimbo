// `Akimbo --smoke-test`: does the built app actually work, end to end?
//
// Run by CI against the packaged app (and by `npm run smoke` locally). It opens
// the editor on the sample project in a throwaway profile, then checks, in order:
//   1. the wasm engine loads (the "Starting the engine" placeholder goes away);
//   2. the stage renders: the game canvas has a real picture, not a blank frame;
//   3. Play starts the simulation;
//   4. the engine source Ship builds from is present (bundled with the app).
// Prints one JSON line with every check, and exits 0 if all passed, 1 otherwise.

import { app, type BrowserWindow } from 'electron';
import { existsSync } from 'fs';
import { join, resolve } from 'path';

export const SMOKE = process.argv.includes('--smoke-test');
const TIMEOUT_MS = 45_000;

/** Runs in the renderer. Kept self-contained: it is sent as source text. */
async function inRenderer(): Promise<Record<string, unknown>> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const until = async (f: () => boolean, ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (f()) return true;
    return false;
  };
  const canvas = () => document.querySelector<HTMLCanvasElement>('.game-canvas');
  const out: Record<string, unknown> = {};

  out.engineLoaded = await until(() => !document.querySelector('.frame-empty') && (canvas()?.width ?? 0) > 0, 20_000);
  const loadError = document.querySelector('.frame-empty-sub')?.textContent;
  if (loadError) out.engineError = loadError;

  // A rendered stage has many distinct colours; a blank or failed frame has one or two.
  const colours = new Set<string>();
  const c = canvas();
  if (c && c.width > 0) {
    const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < px.length; i += 4 * 97) colours.add(`${px[i]},${px[i + 1]},${px[i + 2]}`);
  }
  out.distinctColours = colours.size;
  out.stageRendered = colours.size > 20;

  document.querySelector<HTMLButtonElement>('.transport-btn.play')?.click();
  out.playing = await until(() => /Playing/.test(document.querySelector('.live-badge')?.textContent ?? ''), 5_000);
  await sleep(500); // let it run a moment: a crash in the tick loop would surface as a load error
  out.stillRunning = !document.querySelector('.frame-empty') && /Playing/.test(document.querySelector('.live-badge')?.textContent ?? '');
  return out;
}

export async function runSmokeTest(win: BrowserWindow): Promise<void> {
  const timer = setTimeout(() => finish({ error: `timed out after ${TIMEOUT_MS / 1000}s` }, false), TIMEOUT_MS);
  const errors: string[] = [];
  win.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) errors.push(message);
  });
  try {
    const r = await win.webContents.executeJavaScript(`(${inRenderer.toString()})()`);
    const engine = process.env.AKIMBO_ENGINE ?? resolve(app.getAppPath(), '..', 'engine');
    r.engineSource = existsSync(join(engine, 'Cargo.toml')) ? engine : `missing: ${engine}`;
    r.packaged = app.isPackaged;
    if (errors.length) r.consoleErrors = errors.slice(0, 5);
    const ok = r.engineLoaded === true && r.stageRendered === true && r.playing === true && r.stillRunning === true && !String(r.engineSource).startsWith('missing');
    clearTimeout(timer);
    finish(r, ok);
  } catch (e) {
    clearTimeout(timer);
    finish({ error: String(e) }, false);
  }
}

function finish(result: Record<string, unknown>, ok: boolean): void {
  process.stdout.write(`${JSON.stringify({ smoke: ok ? 'pass' : 'fail', ...result })}\n`);
  app.exit(ok ? 0 : 1);
}
