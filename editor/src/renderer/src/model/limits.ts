// Field limits: a class's promise about its numbers ("health is never above max_hp").
//
// Set on any class, library or your own, for any number field it has (its own or
// inherited), and inherited by its subclasses; a subclass can set a side again. The
// kernel keeps every instance inside them whatever changed the field: a behavior, a
// `Change` request, a potion, combat (ENGINE.md, "Field limits"). Limits are expressions
// over the node's own fields, like a rule's bounds: `0`, `max_hp`, `max_hp * 2`.

import type { FieldDef } from './types';

export interface FieldLimit {
  /** The lowest it may be; empty = no floor. */
  min?: string;
  /** The highest it may be; empty = no ceiling. */
  max?: string;
}

export type ProjectLimits = Record<string, Record<string, FieldLimit>>;

let current: ProjectLimits = {};

/** Point lookups at the open project's limits (called from syncProject). */
export function setProjectLimits(next: ProjectLimits | undefined): void {
  current = next ?? {};
}

export const NUMBER_TYPES: FieldDef['type'][] = ['float', 'int', 'uint'];

const clean = (s: string | undefined) => (s ?? '').trim();

/** The limits a class's instances live under: each side from the nearest class in its chain that sets it. */
export function limitsOf(chain: string[]): Record<string, FieldLimit> {
  const out: Record<string, FieldLimit> = {};
  // Base class first, so a subclass's side wins.
  for (const kind of [...chain].reverse()) {
    for (const [key, lim] of Object.entries(current[kind] ?? {})) {
      const was = out[key] ?? {};
      out[key] = { min: clean(lim.min) || was.min, max: clean(lim.max) || was.max };
    }
  }
  for (const k of Object.keys(out)) if (!out[k].min && !out[k].max) delete out[k];
  return out;
}

/** The limit `kind` itself sets on `key` (not inherited). */
export function ownLimit(kind: string, key: string): FieldLimit | undefined {
  return current[kind]?.[key];
}

/** "at most max_hp", "between 0 and max_hp", "at least 0". */
export function limitText(l: FieldLimit | undefined): string {
  const lo = clean(l?.min);
  const hi = clean(l?.max);
  if (lo && hi) return `between ${lo} and ${hi}`;
  if (hi) return `at most ${hi}`;
  if (lo) return `at least ${lo}`;
  return '';
}
