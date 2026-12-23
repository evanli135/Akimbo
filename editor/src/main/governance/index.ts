// Governance over IPC: the editor asks for a plan, starts a ship, and listens
// for progress. One orchestrator per app; one ship at a time.

import type Anthropic from '@anthropic-ai/sdk';
import { app, ipcMain, webContents } from 'electron';
import { existsSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { fnName, type ShipEvent, type ShipRequest } from '../../shared/governance';
import { moduleName } from './rust';
import { credentialSource, makeClient, saveKey, type CredentialSource } from './credentials';
import { ClaudeNodeAgent, MODEL, MODELS, StubNodeAgent, systemPrompt } from './agent';
import { Orchestrator } from './orchestrator';
import { syncEngineHome, type EngineHome } from './engineHome';
import { installXcodeTools, Toolchains, type ToolchainStatus } from './toolchain';
import { useCargo } from './workspace';

export interface GovernanceInfo {
  agent: 'claude' | 'stub';
  /** The model node agents start on, and the one they escalate to. */
  model: string;
  escalation?: string;
  /** Whether Claude credentials were found, and where (credentials.ts). */
  credentials: boolean;
  source: CredentialSource;
  engine: string;
  /** Whether Ship can build here, and what's missing (toolchain.ts). */
  toolchain: ToolchainStatus;
}

/**
 * The engine Ship works on: AKIMBO_ENGINE, the repo's (dev), or, installed, a writable copy of
 * the bundled one in the user's data folder (engineHome.ts).
 */
function engineHome(): EngineHome {
  if (process.env.AKIMBO_ENGINE) return { engine: process.env.AKIMBO_ENGINE, event: 'env' };
  if (!app.isPackaged) return { engine: resolve(app.getAppPath(), '..', 'engine'), event: 'dev' };
  return syncEngineHome(join(process.resourcesPath, 'engine'), join(app.getPath('userData'), 'engine'), app.getVersion());
}

export function registerGovernance(): void {
  const home = engineHome();
  const engine = home.engine;
  // No dev server rebuilding the wasm after a ship: the app does it and swaps it in itself.
  // (Only for the installed app's own engine copy: a repo engine has the dev server, or `npm run engine`.)
  const ownsWasm = !process.env['ELECTRON_RENDERER_URL'] && ['fresh', 'current', 'updated'].includes(home.event);
  const toolchains = new Toolchains(process.env.AKIMBO_TOOLCHAIN_HOME ?? join(app.getPath('userData'), 'toolchain'));
  const pickCargo = () => {
    const t = toolchains.find();
    if (t) useCargo(t);
  };
  pickCargo();
  const agent: 'claude' | 'stub' = process.env.AKIMBO_AGENT === 'stub' ? 'stub' : 'claude';
  let client: Anthropic | null = null;
  let system: string | null = null;

  const orchestrator = new Orchestrator({
    engine,
    agentName: agent,
    makeAgent: (kind) => {
      if (agent === 'stub') return new StubNodeAgent(kind);
      client ??= makeClient();
      if (!client) throw new Error('No Claude credentials.');
      system ??= systemPrompt(engine);
      return new ClaudeNodeAgent(kind, client, system);
    },
  });

  const info = (): GovernanceInfo => {
    const source = credentialSource();
    return { agent, model: agent === 'stub' ? 'stub' : MODELS.node, ...(agent === 'stub' ? {} : { escalation: MODELS.escalation }), credentials: agent === 'stub' || source !== 'none', source, engine, toolchain: toolchains.status() };
  };

  ipcMain.handle('gov:info', () => info());
  ipcMain.handle('gov:lock', () => orchestrator.ws.readLock());
  // The shipped Rust for some behaviors, as the engine compiles it (null = not shipped).
  ipcMain.handle('gov:source', (_e, keys: string[]) =>
    Object.fromEntries((Array.isArray(keys) ? keys : []).map((key) => [key, orchestrator.ws.read(moduleName(String(key).split('.')[0]), fnName(String(key)), 'engine')])),
  );
  ipcMain.handle('gov:plan', (_e, req: ShipRequest) => orchestrator.plan(req));
  ipcMain.handle('gov:setKey', async (_e, key: string) => {
    await saveKey(String(key ?? ''), MODEL);
    client = null; // the next ship picks up the new key
    return info();
  });
  // ── Toolchain: Ship needs Rust; the Ship panel offers to set it up ──
  ipcMain.handle('gov:installRust', async (e) => {
    const ok = await toolchains.install((ev) => {
      if (!e.sender.isDestroyed()) e.sender.send('gov:toolchainEvent', ev);
    });
    if (ok) pickCargo();
    return info();
  });
  ipcMain.handle('gov:installXcode', () => installXcodeTools());

  // ── The engine the editor runs: the user's own build once they've shipped (installed app) ──
  const wasmFile = join(engine, 'akimbo.wasm');
  const send = (wc: Electron.WebContents, ev: ShipEvent) => {
    if (!wc.isDestroyed()) wc.send('gov:event', ev);
  };
  const rebuild = async (wc: Electron.WebContents | null) => {
    if (wc) send(wc, { type: 'log', text: 'Rebuilding the game engine with the new code…' });
    const r = await orchestrator.ws.buildWasm();
    if (!r.ok) {
      if (wc) send(wc, { type: 'log', text: `The engine didn't rebuild, so the editor keeps the last one it had:\n${r.error}` });
      return;
    }
    for (const w of webContents.getAllWebContents()) if (!w.isDestroyed()) w.send('gov:engineBuilt');
  };
  /** Bytes of the user's engine build, or null to use the one the editor came with. */
  ipcMain.handle('gov:wasm', () => (ownsWasm && existsSync(wasmFile) ? readFileSync(wasmFile) : null));
  // An update carried shipped code into a fresh engine: rebuild it in the background.
  if (ownsWasm && home.event === 'updated' && home.carried?.length && toolchains.find()) void rebuild(null);

  ipcMain.handle('gov:ship', async (e, req: ShipRequest) => {
    if (!info().credentials) throw new Error('No Claude credentials. Paste an Anthropic API key in the Ship panel, or set ANTHROPIC_API_KEY.');
    const tc = toolchains.status();
    if (!tc.ready) throw new Error(tc.version ? (tc.linker.hint ?? 'Rust is missing the wasm target. Set up Rust in the Ship panel.') : 'Ship needs Rust. Set it up in the Ship panel.');
    const before = JSON.stringify(orchestrator.ws.readLock());
    const result = await orchestrator.ship(req, (ev) => send(e.sender, ev));
    // Something was committed (the lock changed): the running engine must get it too.
    if (ownsWasm && JSON.stringify(orchestrator.ws.readLock()) !== before) await rebuild(e.sender);
    return result;
  });
}
