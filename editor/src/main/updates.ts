// App updates from GitHub Releases (electron-builder.yml `publish`, CI's release job).
//
// An installed app checks shortly after launch and every few hours. Where it can replace
// itself (Windows installer, Linux AppImage, a signed Mac app) it downloads in the background
// and offers "Restart to update"; a quit installs it too. Where it can't (an unsigned Mac app:
// macOS only lets a signed app replace itself) it says a new version is out and links to it.
//
// Dev builds, smoke tests and AKIMBO_NO_UPDATES=1 never check.

import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { spawnSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';
import electronUpdater from 'electron-updater';
import { hasTeam } from './native';

export type UpdateState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current'; version: string }
  /** Out, but this app can't install it itself: `url` is where to get it. */
  | { kind: 'available'; version: string; url: string }
  | { kind: 'downloading'; version: string; percent: number }
  | { kind: 'ready'; version: string }
  | { kind: 'error'; text: string };

const FIRST_CHECK_MS = 10_000;
const EVERY_MS = 6 * 60 * 60 * 1000;

let state: UpdateState = { kind: 'idle' };
let manual = false; // the user asked (menu): answer even when there's nothing new

function set(next: UpdateState): void {
  state = next;
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('app:update', state);
}

/** Does this build check for updates at all? */
export const updatesEnabled = (smoke: boolean) => app.isPackaged && !smoke && process.env.AKIMBO_NO_UPDATES !== '1';

/** The releases page, from the feed electron-builder wrote into the app (app-update.yml). */
export function releasesUrl(): string {
  try {
    const yml = readFileSync(join(process.resourcesPath, 'app-update.yml'), 'utf8');
    const owner = /^owner:\s*(\S+)/m.exec(yml)?.[1];
    const repo = /^repo:\s*(\S+)/m.exec(yml)?.[1];
    if (owner && repo) return `https://github.com/${owner}/${repo}/releases/latest`;
  } catch {
    /* dev, or built without a publish config */
  }
  return 'https://github.com/evanli135/Akimbo/releases/latest';
}

/**
 * Can this app replace itself? macOS needs a Developer ID signature (an ad-hoc one, which
 * unsigned arm64 builds get, has no team); a Linux build only updates as an AppImage.
 */
export function canSelfUpdate(platform = process.platform): boolean {
  if (platform === 'linux') return !!process.env.APPIMAGE;
  if (platform !== 'darwin') return true;
  const bundle = join(process.execPath, '..', '..', '..');
  const r = spawnSync('codesign', ['-dv', bundle], { encoding: 'utf8' });
  return hasTeam(r.stderr ?? '');
}


export function registerUpdates(smoke: boolean): { check: () => void } {
  ipcMain.handle('app:update:state', () => state);
  ipcMain.handle('app:update:install', () => {
    if (state.kind === 'ready') electronUpdater.autoUpdater.quitAndInstall();
  });
  ipcMain.handle('app:update:open', () => shell.openExternal(releasesUrl()));

  if (!updatesEnabled(smoke)) {
    const check = () =>
      void dialog.showMessageBox({
        type: 'info',
        message: 'Updates come with installed builds',
        detail: app.isPackaged ? 'Update checks are turned off (AKIMBO_NO_UPDATES).' : 'This is a development build: pull the repo to update it.',
      });
    return { check };
  }

  const { autoUpdater } = electronUpdater;
  const install = canSelfUpdate();
  autoUpdater.autoDownload = install;
  autoUpdater.autoInstallOnAppQuit = install;
  autoUpdater.logger = null;
  // A different feed (a folder of latest*.yml + installers on any web server): for testing a release before publishing it.
  if (process.env.AKIMBO_UPDATE_FEED) autoUpdater.setFeedURL({ provider: 'generic', url: process.env.AKIMBO_UPDATE_FEED });

  autoUpdater.on('checking-for-update', () => set({ kind: 'checking' }));
  autoUpdater.on('update-not-available', () => {
    set({ kind: 'current', version: app.getVersion() });
    if (manual) void dialog.showMessageBox({ type: 'info', message: 'Akimbo is up to date', detail: `You have the latest version, ${app.getVersion()}.` });
    manual = false;
  });
  autoUpdater.on('update-available', (info) => {
    set(install ? { kind: 'downloading', version: info.version, percent: 0 } : { kind: 'available', version: info.version, url: releasesUrl() });
    manual = false;
  });
  autoUpdater.on('download-progress', (p) => {
    if (state.kind === 'downloading') set({ ...state, percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => set({ kind: 'ready', version: info.version }));
  autoUpdater.on('error', (e) => {
    // Offline or GitHub unreachable: say so only to someone who asked.
    const text = (e?.message ?? String(e)).split('\n')[0];
    set({ kind: 'error', text });
    if (manual) void dialog.showMessageBox({ type: 'warning', message: 'Couldn’t check for updates', detail: text });
    manual = false;
  });

  const run = () => void autoUpdater.checkForUpdates().catch(() => undefined);
  setTimeout(run, FIRST_CHECK_MS);
  setInterval(run, EVERY_MS);
  return {
    check: () => {
      if (state.kind === 'ready') return void autoUpdater.quitAndInstall();
      manual = true;
      run();
    },
  };
}

