// Opening another project from the editor: save what's open, then open the new one.
// Shared by the project menu (ProjectSwitch) and the Guide's "Open the finished project".
import type { Dispatch } from 'react';
import { migrate, saveProject, type EditorAction } from '../model/store';
import { freshName } from '../model/projectFiles';
import type { Project } from '../model/types';

/** A copy of `p` under a fresh name and file, so the original is never overwritten. */
export function copyOf(p: Project, base: string): Project {
  const { name, id } = freshName(base);
  return { ...structuredClone(p), name, id };
}

/** Save `current` (the autosave waits a moment after each edit), save `next`, and open it. */
export function openProject(current: Project, opened: Project, dispatch: Dispatch<EditorAction>): void {
  // Files from an older version (an example, another project) are brought up to date first.
  const next = migrate(structuredClone(opened));
  saveProject(current);
  saveProject(next);
  dispatch({ type: 'openProject', project: next });
}
