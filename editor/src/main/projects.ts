// Project files: each project is one JSON file in <userData>/projects, named by its id
// (`meadow-run.akimbo.json`). The renderer reads them synchronously at startup and on
// switching, and writes them as you work (renderer/src/model/projectFiles.ts).
import { app, ipcMain, shell } from 'electron';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';

export interface ProjectMeta {
  id: string;
  name: string;
  /** Last written (ms since epoch). */
  updated: number;
}

const SUFFIX = '.akimbo.json';
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export const projectsDir = () => join(app.getPath('userData'), 'projects');
const fileOf = (id: string) => {
  if (!ID.test(id)) throw new Error(`bad project id: ${id}`);
  return join(projectsDir(), id + SUFFIX);
};

export function listProjects(): ProjectMeta[] {
  const dir = projectsDir();
  if (!existsSync(dir)) return [];
  const out: ProjectMeta[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(SUFFIX)) continue;
    const id = f.slice(0, -SUFFIX.length);
    if (!ID.test(id)) continue;
    try {
      const path = join(dir, f);
      const name = (JSON.parse(readFileSync(path, 'utf8')) as { name?: string }).name ?? id;
      out.push({ id, name, updated: statSync(path).mtimeMs });
    } catch {
      /* unreadable file: not listed */
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function readProject(id: string): string | null {
  try {
    return readFileSync(fileOf(id), 'utf8');
  } catch {
    return null;
  }
}

/** Write atomically (temp file, then rename), so a crash never leaves half a project. */
export function writeProject(id: string, json: string): void {
  mkdirSync(projectsDir(), { recursive: true });
  const file = fileOf(id);
  writeFileSync(file + '.tmp', json);
  renameSync(file + '.tmp', file);
}

export function registerProjects(): void {
  ipcMain.on('projects:list', (e) => (e.returnValue = listProjects()));
  ipcMain.on('projects:read', (e, id: string) => (e.returnValue = readProject(id)));
  ipcMain.on('projects:dir', (e) => (e.returnValue = projectsDir()));
  ipcMain.handle('projects:write', (_e, id: string, json: string) => writeProject(id, json));
  ipcMain.handle('projects:reveal', (_e, id?: string) => {
    if (id && existsSync(fileOf(id))) shell.showItemInFolder(fileOf(id));
    else {
      mkdirSync(projectsDir(), { recursive: true });
      void shell.openPath(projectsDir());
    }
  });
}
