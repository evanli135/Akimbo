import { app, BrowserWindow, nativeImage, shell } from 'electron';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import icon from '../../build/icon.png?asset';
import { registerGovernance } from './governance';
import { registerProjects } from './projects';
import { runSmokeTest, SMOKE } from './smoke';
import { filesIn, openFile, registerMenu } from './menu';
import { registerUpdates } from './updates';

// Main process. Agent governance (orchestrator, node agents, staged builds,
// headless verification, lockfile) lives in ./governance, exposed over IPC.

// `--smoke-test` (CI, release checks): a throwaway profile, so it never sees or saves a real project.
if (SMOKE) app.setPath('userData', mkdtempSync(join(tmpdir(), 'akimbo-smoke-')));

// Brand the app in dev too, where Electron would otherwise show its own name and icon.
// (Packaged builds get both from electron-builder: productName, build/icon.*)
// `npm run icons` regenerates build/icon.* from the mascot in src/shared/logo.ts.
app.setName('Akimbo');
app.setAboutPanelOptions({
  applicationName: 'Akimbo',
  applicationVersion: app.getVersion(),
  credits: 'An agent-native 2D platformer editor.',
  iconPath: icon,
});

// One app, one window: opening a project file while Akimbo runs hands it to the open editor.
// (Smoke tests run their own throwaway instance alongside.)
if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, argv) => {
  const w = BrowserWindow.getAllWindows()[0];
  if (w?.isMinimized()) w.restore();
  w?.focus();
  for (const f of filesIn(argv)) openFile(f);
});
// macOS: a double-clicked .akimbo file, or one dropped on the Dock icon (may come before ready).
app.on('open-file', (e, path) => {
  e.preventDefault();
  openFile(path);
});

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    title: 'Akimbo',
    icon, // window and taskbar icon on Windows and Linux
    backgroundColor: '#0d1030',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 14 },
    webPreferences: {
      // The package is an ES module, so electron-vite emits the preload as .mjs.
      preload: join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      sandbox: false,
      // A smoke test may run in a virtual display, possibly unfocused: keep animation frames coming.
      backgroundThrottling: !SMOKE,
    },
  });

  win.once('ready-to-show', () => win.show());
  if (SMOKE) win.webContents.once('did-finish-load', () => void runSmokeTest(win));
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(nativeImage.createFromPath(icon));
  registerGovernance();
  registerProjects();
  registerMenu(registerUpdates(SMOKE).check);
  createWindow();
  for (const f of filesIn(process.argv)) openFile(f); // Windows/Linux: the file the app was opened with
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
