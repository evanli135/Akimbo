// The Save global's file: progress that survives quitting the game.
//
// In the editor, a save file lives in this browser's storage, one per project
// and slot. Play reads it (Save.resume, and behaviors reading Save.*) and
// writes it as the run goes: stages cleared, the furthest stage, best score
// and fastest finish. Clear it from the Save node's Inspector.

import type { Project } from './types';

export interface SaveFile {
  high_score: number;
  best_time: number;
  /** Stage ids cleared at least once. */
  cleared: string[];
  last_stage: string;
  /** When it was last written (ms since epoch). */
  saved_at: number;
}

const EMPTY: SaveFile = { high_score: 0, best_time: 0, cleared: [], last_stage: '', saved_at: 0 };
const key = (project: Project, slot: number) => `akimbo.save.v1:${project.name}:${slot}`;

/** The Save global's slot (1 if there's no Save node). */
export function saveSlot(project: Project): number {
  const node = Object.values(project.globals).find((g) => g.kind === 'Save');
  return Math.max(1, Math.round(Number(node?.values.slot ?? 1)));
}

export function readSave(project: Project, slot = saveSlot(project)): SaveFile {
  try {
    const raw = localStorage.getItem(key(project, slot));
    return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<SaveFile>) } : { ...EMPTY };
  } catch {
    return { ...EMPTY };
  }
}

export function writeSave(project: Project, patch: Partial<SaveFile>, slot = saveSlot(project)): SaveFile {
  const next = { ...readSave(project, slot), ...patch, saved_at: Date.now() };
  try {
    localStorage.setItem(key(project, slot), JSON.stringify(next));
  } catch {
    /* storage full or unavailable: progress lasts this session only */
  }
  window.dispatchEvent(new CustomEvent(SAVE_EVENT));
  return next;
}

export function clearSave(project: Project, slot = saveSlot(project)): void {
  try {
    localStorage.removeItem(key(project, slot));
  } catch {
    /* nothing to clear */
  }
  window.dispatchEvent(new CustomEvent(SAVE_EVENT));
}

/** Fired whenever a save file changes, so the Inspector can show it. */
export const SAVE_EVENT = 'akimbo:save';

/** The Save node's fields as the kernel sees them, from the file. */
export function saveFields(project: Project, file = readSave(project)): Record<string, number | string> {
  return { high_score: file.high_score, best_time: file.best_time, stages_cleared: file.cleared.length, last_stage: file.last_stage };
}
