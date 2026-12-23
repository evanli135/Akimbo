// The Save global's file: progress that survives quitting the game.
//
// In the editor, a save file lives in this browser's storage, one per project
// and slot. Play reads it (Save.resume, and behaviors reading Save.*) and
// writes it as the run goes: stages cleared, the furthest stage, best score
// and fastest finish, plus the run (score, lives) as it stood on reaching that
// stage, so resuming picks up where the file left off.
//
// Slots are open-ended so a developer can keep several test saves ("World 2,
// 1 life left") and switch between them from the save picker by Play.

import type { Project } from './types';

export interface SaveFile {
  high_score: number;
  best_time: number;
  /** Stage ids cleared at least once. */
  cleared: string[];
  last_stage: string;
  /** The run on reaching `last_stage`; resuming continues it. */
  run?: { score: number; coins: number; lives: number };
  /** What the developer called it, e.g. "Boss, 1 life". */
  name?: string;
  /** When it was last written (ms since epoch). */
  saved_at: number;
}

const EMPTY: SaveFile = { high_score: 0, best_time: 0, cleared: [], last_stage: '', saved_at: 0 };
const prefix = (project: Project) => `akimbo.save.v1:${project.name}:`;
const key = (project: Project, slot: number) => prefix(project) + slot;
export const MAX_SLOT = 99;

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

/** Every save file this project has, by slot. */
export function listSaves(project: Project): { slot: number; file: SaveFile }[] {
  const out: { slot: number; file: SaveFile }[] = [];
  try {
    const pre = prefix(project);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(pre)) continue;
      const slot = Number(k.slice(pre.length));
      if (Number.isInteger(slot) && slot >= 1) out.push({ slot, file: readSave(project, slot) });
    }
  } catch {
    /* storage unavailable: no files */
  }
  return out.sort((a, b) => a.slot - b.slot);
}

/** The lowest slot with no file in it. */
export function freeSlot(project: Project): number {
  const used = new Set(listSaves(project).map((s) => s.slot));
  let n = 1;
  while (used.has(n) && n < MAX_SLOT) n++;
  return n;
}

/** Copy one file into another slot (overwriting it). */
export function copySave(project: Project, from: number, to: number, name?: string): void {
  const f = readSave(project, from);
  clearSave(project, to);
  writeSave(project, { ...f, name: name ?? f.name }, to);
}

/** "Slot 2 · Caverns · 1,200 pts" */
export function describeSave(project: Project, slot: number, f: SaveFile): string {
  if (!f.saved_at) return `${f.name || `Slot ${slot}`} · empty`;
  const stage = project.stages.find((s) => s.id === f.last_stage)?.name;
  return [f.name || `Slot ${slot}`, stage, f.run ? `${f.run.score} pts, ${f.run.lives} lives` : f.high_score ? `best ${f.high_score}` : ''].filter(Boolean).join(' · ');
}

/** Fired whenever a save file changes, so the Inspector can show it. */
export const SAVE_EVENT = 'akimbo:save';

/** The Save node's fields as the kernel sees them, from the file. */
export function saveFields(project: Project, file = readSave(project)): Record<string, number | string> {
  return { high_score: file.high_score, best_time: file.best_time, stages_cleared: file.cleared.length, last_stage: file.last_stage };
}
