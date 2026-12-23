// The app's native menu bar, and opening project files from outside the editor
// (File ▸ Open, double-clicking a .akimbo file, dropping one on the Dock icon).
//
// Menu items that act on the project are sent to the renderer as commands (`app:command`);
// the editor does them exactly as its own buttons would. Opened files go over as text
// (`app:openFile`): the editor opens a copy, so the file itself is never written.

import { app, BrowserWindow, dialog, ipcMain, Menu, shell, type MenuItemConstructorOptions } from 'electron';
import { readFileSync, statSync, writeFileSync } from 'fs';
import { basename, extname } from 'path';
import { isProjectFile } from './native';
import { releasesUrl } from './updates';
export { filesIn } from './native';

/** What the menu asks the editor to do (renderer: App.tsx). */
export type AppCommand = 'newProject' | 'exportProject' | 'guide' | 'docs' | 'shortcuts' | 'showProjects';
export interface OpenedFile {
  path: string;
  json: string;
}

const MAX_BYTES = 64 * 1024 * 1024;

const ISSUES = 'https://github.com/evanli135/Akimbo/issues/new';

let pending: OpenedFile[] = []; // opened before the editor was ready to take them
let ready = false;

const win = () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
const send = (c: AppCommand) => win()?.webContents.send('app:command', c);

/** Read a project file and hand it to the editor (now, or once it's loaded). */
export function openFile(path: string): void {
  if (!isProjectFile(path)) return;
  let json: string;
  try {
    if (statSync(path).size > MAX_BYTES) throw new Error('the file is too big to be an Akimbo project');
    json = readFileSync(path, 'utf8');
    JSON.parse(json);
  } catch (e) {
    dialog.showErrorBox('Couldn’t open that file', `${basename(path)}: ${(e as Error).message}`);
    return;
  }
  app.addRecentDocument(path);
  const f = { path, json };
  const w = win();
  if (ready && w) {
    if (w.isMinimized()) w.restore();
    w.focus();
    w.webContents.send('app:openFile', f);
  } else pending.push(f);
}

async function chooseFile(): Promise<void> {
  const r = await dialog.showOpenDialog({
    title: 'Open a project',
    defaultPath: app.getPath('documents'),
    properties: ['openFile'],
    filters: [{ name: 'Akimbo project', extensions: ['akimbo', 'json'] }],
  });
  for (const p of r.filePaths) openFile(p);
}

export function registerMenu(check: () => void): void {
  ipcMain.on('app:version', (e) => (e.returnValue = app.getVersion()));
  ipcMain.handle('app:ready', () => {
    ready = true;
    const out = pending;
    pending = [];
    return out;
  });
  // Export: the editor sends the project; the user picks where it goes.
  ipcMain.handle('app:export', async (e, name: string, json: string) => {
    const w = BrowserWindow.fromWebContents(e.sender) ?? undefined;
    const safe = name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Project';
    const r = await (w
      ? dialog.showSaveDialog(w, { title: 'Export project', defaultPath: `${app.getPath('documents')}/${safe}.akimbo`, filters: [{ name: 'Akimbo project', extensions: ['akimbo'] }] })
      : dialog.showSaveDialog({ title: 'Export project', defaultPath: `${app.getPath('documents')}/${safe}.akimbo`, filters: [{ name: 'Akimbo project', extensions: ['akimbo'] }] }));
    if (r.canceled || !r.filePath) return null;
    const file = extname(r.filePath) ? r.filePath : `${r.filePath}.akimbo`;
    writeFileSync(file, json);
    return file;
  });

  const mac = process.platform === 'darwin';
  const dev = !app.isPackaged;
  const about: MenuItemConstructorOptions = { role: 'about', label: 'About Akimbo' };
  const updates: MenuItemConstructorOptions = { label: 'Check for Updates…', click: check };

  const template: MenuItemConstructorOptions[] = [
    ...(mac
      ? [
          {
            label: 'Akimbo',
            submenu: [about, updates, { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }],
          } as MenuItemConstructorOptions,
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Project', accelerator: 'CmdOrCtrl+N', click: () => send('newProject') },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => void chooseFile() },
        { role: 'recentDocuments', submenu: [{ role: 'clearRecentDocuments' }] } as MenuItemConstructorOptions,
        { type: 'separator' },
        { label: 'Export Project…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('exportProject') },
        { label: 'Show Project Files', click: () => send('showProjects') },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' },
      ].filter((i) => mac || (i as MenuItemConstructorOptions).role !== 'recentDocuments') as MenuItemConstructorOptions[],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        ...(dev ? ([{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }] as MenuItemConstructorOptions[]) : []),
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        // No accelerators: the editor already owns F1, Shift+F1 and ? (its hotkeys show them).
        { label: 'Akimbo Guide', click: () => send('guide') },
        { label: 'Docs and Class Reference', click: () => send('docs') },
        { label: 'Keyboard Shortcuts', click: () => send('shortcuts') },
        { type: 'separator' },
        { label: 'Release Notes', click: () => void shell.openExternal(releasesUrl()) },
        { label: 'Report an Issue…', click: () => void shell.openExternal(ISSUES) },
        ...(mac ? [] : ([{ type: 'separator' }, updates, about] as MenuItemConstructorOptions[])),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
