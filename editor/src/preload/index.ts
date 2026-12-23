import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { Lock, ShipEvent, ShipPlan, ShipRequest, ShipResult } from '../shared/governance';
import type { GovernanceInfo } from '../main/governance';
import type { InstallEvent } from '../main/governance/toolchain';
import type { ProjectMeta } from '../main/projects';
import type { AppCommand, OpenedFile } from '../main/menu';
import type { UpdateState } from '../main/updates';

const listen = <T>(channel: string, cb: (v: T) => void): (() => void) => {
  const h = (_: IpcRendererEvent, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
};

// Typed, minimal bridge between the editor UI and the main process.
const api = {
  platform: process.platform,
  /** Project files in <userData>/projects (main/projects.ts). Reads are synchronous: startup needs one. */
  projects: {
    list: (): ProjectMeta[] => ipcRenderer.sendSync('projects:list'),
    read: (id: string): string | null => ipcRenderer.sendSync('projects:read', id),
    dir: (): string => ipcRenderer.sendSync('projects:dir'),
    write: (id: string, json: string): Promise<void> => ipcRenderer.invoke('projects:write', id, json),
    reveal: (id?: string): Promise<void> => ipcRenderer.invoke('projects:reveal', id),
  },
  /** The native app around the editor: menu commands, opened files, updates (main/menu.ts, main/updates.ts). */
  app: {
    version: (): string => ipcRenderer.sendSync('app:version'),
    /** The editor is listening: returns files opened before it was. */
    ready: (): Promise<OpenedFile[]> => ipcRenderer.invoke('app:ready'),
    onCommand: (cb: (c: AppCommand) => void) => listen('app:command', cb),
    onOpenFile: (cb: (f: OpenedFile) => void) => listen('app:openFile', cb),
    /** Save a copy of the project where the user picks; resolves to the path, or null if cancelled. */
    exportProject: (name: string, json: string): Promise<string | null> => ipcRenderer.invoke('app:export', name, json),
    update: (): Promise<UpdateState> => ipcRenderer.invoke('app:update:state'),
    onUpdate: (cb: (s: UpdateState) => void) => listen('app:update', cb),
    installUpdate: (): Promise<void> => ipcRenderer.invoke('app:update:install'),
    openReleases: (): Promise<void> => ipcRenderer.invoke('app:update:open'),
  },
  governance: {
    info: (): Promise<GovernanceInfo> => ipcRenderer.invoke('gov:info'),
    /** Check a Claude API key and save it to ~/.config/akimbo (never the project). */
    setKey: (key: string): Promise<GovernanceInfo> => ipcRenderer.invoke('gov:setKey', key),
    lock: (): Promise<Lock> => ipcRenderer.invoke('gov:lock'),
    /** Shipped Rust source per behavior key, as the engine compiles it (null = not shipped). */
    source: (keys: string[]): Promise<Record<string, string | null>> => ipcRenderer.invoke('gov:source', keys),
    plan: (req: ShipRequest): Promise<ShipPlan> => ipcRenderer.invoke('gov:plan', req),
    ship: (req: ShipRequest): Promise<ShipResult> => ipcRenderer.invoke('gov:ship', req),
    /** Install Akimbo's own Rust (toolchain.ts); progress arrives on onToolchainEvent. */
    installRust: (): Promise<GovernanceInfo> => ipcRenderer.invoke('gov:installRust'),
    /** Open Apple's installer for the Command Line Tools (macOS). */
    installXcode: (): Promise<void> => ipcRenderer.invoke('gov:installXcode'),
    onToolchainEvent: (cb: (e: InstallEvent) => void): (() => void) => {
      const h = (_: IpcRendererEvent, e: InstallEvent) => cb(e);
      ipcRenderer.on('gov:toolchainEvent', h);
      return () => ipcRenderer.removeListener('gov:toolchainEvent', h);
    },
    /** The user's own engine build (installed app, after a ship), or null for the bundled one. */
    wasm: (): Promise<Uint8Array | null> => ipcRenderer.invoke('gov:wasm'),
    /** A ship rebuilt the engine: load gov.wasm() again. */
    onEngineBuilt: (cb: () => void): (() => void) => {
      const h = () => cb();
      ipcRenderer.on('gov:engineBuilt', h);
      return () => ipcRenderer.removeListener('gov:engineBuilt', h);
    },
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
