// Live field values from the running engine, for the Inspector during Play.
// The Viewport publishes each snapshot's per-entity fields; rows read one value.

import { useSyncExternalStore } from 'react';

type Fields = Record<string, unknown>;
let byId: Record<string, Fields> = {};
const listeners = new Set<() => void>();

let wrapsById: Record<string, string> = {};

export function publishLive(entities: { id: string; fields?: Fields; wraps?: { class: string; left: number | null }[] }[] | null): void {
  byId = {};
  wrapsById = {};
  for (const e of entities ?? []) {
    if (e.fields) byId[e.id] = e.fields;
    // "FirePlayer (6 s left)", innermost last.
    if (e.wraps?.length) wrapsById[e.id] = e.wraps.map((w) => (w.left == null ? w.class : `${w.class} (${Math.ceil(w.left)} s left)`)).join(' → ');
  }
  listeners.forEach((l) => l());
}

/** What node `id` is wrapped in right now during Play ("BigPlayer → FirePlayer (6 s left)"), or undefined. */
export function useLiveWraps(id: string | undefined): string | undefined {
  return useSyncExternalStore(subscribe, () => (id ? wrapsById[id] : undefined));
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The engine's current value of `key` on node `id` (undefined when not playing or unknown). */
export function useLiveValue(id: string | undefined, key: string): unknown {
  return useSyncExternalStore(subscribe, () => (id ? byId[id]?.[key] : undefined));
}

export function formatLive(v: unknown): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (Array.isArray(v) && v.length === 2) return `(${formatLive(v[0])}, ${formatLive(v[1])})`;
  if (v && typeof v === 'object' && 'ref' in v) return String((v as { ref: unknown }).ref ?? 'none');
  if (v && typeof v === 'object' && 'list' in v) {
    const xs = ((v as { list: unknown[] }).list ?? []).map((x) => (typeof x === 'string' ? JSON.stringify(x) : formatLive(x)));
    return `[${xs.length > 4 ? [...xs.slice(0, 4), `… ${xs.length - 4} more`].join(', ') : xs.join(', ')}]`;
  }
  if (typeof v === 'string' && v.length > 60) return `${v.slice(0, 57)}…`;
  return String(v);
}
