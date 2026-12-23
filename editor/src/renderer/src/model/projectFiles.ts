// Which project is open, and where projects are kept. In the app each project is a
// file (main/projects.ts); without the app's bridge (tests, a plain browser) the one
// project lives in browser storage, as it always did.
import type { Project } from './types';

export interface ProjectMeta {
  id: string;
  name: string;
  updated: number;
}

const files = () => (typeof window !== 'undefined' ? window.akimbo?.projects : undefined);
const CURRENT_KEY = 'akimbo.currentProject';

/** Does this editor keep projects as files? */
export const hasProjectFiles = () => !!files();

/** "Meadow Run" → "meadow-run": the file name, and how Ship tells projects apart. */
export function slugId(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'project'
  );
}

/** A project's id: set when its file was made; older projects use their name's. */
export const projectId = (p: Pick<Project, 'id' | 'name'>) => p.id ?? slugId(p.name);

export function listProjects(): ProjectMeta[] {
  try {
    return files()?.list() ?? [];
  } catch {
    return [];
  }
}

export function readProjectFile(id: string): Project | null {
  try {
    const raw = files()?.read(id);
    return raw ? (JSON.parse(raw) as Project) : null;
  } catch {
    return null;
  }
}

export function writeProjectFile(project: Project): void {
  void files()
    ?.write(projectId(project), JSON.stringify(project))
    .catch(() => undefined);
}

export function revealProjects(id?: string): void {
  void files()?.reveal(id);
}

export function currentProjectId(): string | null {
  try {
    return localStorage.getItem(CURRENT_KEY);
  } catch {
    return null;
  }
}

export function setCurrentProject(id: string): void {
  try {
    localStorage.setItem(CURRENT_KEY, id);
  } catch {
    /* the app opens the first project next time */
  }
}

/** A name no project has yet: "Untitled", "Untitled 2", … (ids are compared, since they name the files). */
export function freshName(base: string, projects = listProjects()): { name: string; id: string } {
  const taken = new Set(projects.map((p) => p.id));
  const stem = slugId(base);
  for (let i = 1; ; i++) {
    const name = i === 1 ? base : `${base} ${i}`;
    // Reserve space for the number so truncation can't keep producing the same id.
    const suffix = i === 1 ? '' : `-${i}`;
    const id = stem.slice(0, 48 - suffix.length).replace(/-+$/, '') + suffix;
    if (!taken.has(id)) return { name, id };
  }
}

/** A file's text → a project, or why it isn't one. */
export function projectFromFile(json: string, path: string): Project | string {
  let p: unknown;
  try {
    p = JSON.parse(json);
  } catch {
    return 'it isn’t valid JSON';
  }
  const ok = !!p && typeof p === 'object' && Array.isArray((p as Project).stages) && Array.isArray((p as Project).classes) && typeof (p as Project).behaviors === 'object';
  if (!ok) return 'it isn’t an Akimbo project';
  const file = path.split(/[\\/]/).pop()?.replace(/\.akimbo(\.json)?$/i, '') ?? 'Project';
  const q = p as Project;
  return { ...q, name: q.name || file };
}
