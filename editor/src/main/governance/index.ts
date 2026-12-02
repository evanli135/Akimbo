// Governance over IPC: the editor asks for a plan, starts a ship, and listens
// for progress. One orchestrator per app; one ship at a time.

import type Anthropic from '@anthropic-ai/sdk';
import { app, ipcMain } from 'electron';
import { resolve } from 'path';
import { fnName, type ShipRequest } from '../../shared/governance';
import { moduleName } from './rust';
import { credentialSource, makeClient, saveKey, type CredentialSource } from './credentials';
import { ClaudeNodeAgent, MODEL, StubNodeAgent, systemPrompt } from './agent';
import { Orchestrator } from './orchestrator';

export interface GovernanceInfo {
  agent: 'claude' | 'stub';
  model: string;
  /** Whether Claude credentials were found, and where (credentials.ts). */
  credentials: boolean;
  source: CredentialSource;
  engine: string;
}

export function registerGovernance(): void {
  const engine = process.env.AKIMBO_ENGINE ?? resolve(app.getAppPath(), '..', 'engine');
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
    return { agent, model: agent === 'stub' ? 'stub' : MODEL, credentials: agent === 'stub' || source !== 'none', source, engine };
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
  ipcMain.handle('gov:ship', async (e, req: ShipRequest) => {
    if (!info().credentials) throw new Error('No Claude credentials. Paste an Anthropic API key in the Ship panel, or set ANTHROPIC_API_KEY.');
    return orchestrator.ship(req, (ev) => {
      if (!e.sender.isDestroyed()) e.sender.send('gov:event', ev);
    });
  });
}
