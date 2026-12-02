import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { Lock, ShipEvent, ShipPlan, ShipRequest, ShipResult } from '../shared/governance';
import type { GovernanceInfo } from '../main/governance';

// Typed, minimal bridge between the editor UI and the main process.
const api = {
  platform: process.platform,
  governance: {
    info: (): Promise<GovernanceInfo> => ipcRenderer.invoke('gov:info'),
    /** Check a Claude API key and save it to ~/.config/akimbo (never the project). */
    setKey: (key: string): Promise<GovernanceInfo> => ipcRenderer.invoke('gov:setKey', key),
    lock: (): Promise<Lock> => ipcRenderer.invoke('gov:lock'),
    /** Shipped Rust source per behavior key, as the engine compiles it (null = not shipped). */
    source: (keys: string[]): Promise<Record<string, string | null>> => ipcRenderer.invoke('gov:source', keys),
    plan: (req: ShipRequest): Promise<ShipPlan> => ipcRenderer.invoke('gov:plan', req),
    ship: (req: ShipRequest): Promise<ShipResult> => ipcRenderer.invoke('gov:ship', req),
    /** Subscribe to progress events; returns an unsubscribe function. */
    onEvent: (cb: (e: ShipEvent) => void): (() => void) => {
      const h = (_: IpcRendererEvent, e: ShipEvent) => cb(e);
      ipcRenderer.on('gov:event', h);
      return () => ipcRenderer.removeListener('gov:event', h);
    },
  },
};

contextBridge.exposeInMainWorld('akimbo', api);

export type AkimboApi = typeof api;
