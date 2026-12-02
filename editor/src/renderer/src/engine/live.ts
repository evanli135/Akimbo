// Live field values from the running engine, for the Inspector during Play.
// The Viewport publishes each snapshot's per-entity fields; rows read one value.

import { useSyncExternalStore } from 'react';

type Fields = Record<string, unknown>;
let byId: Record<string, Fields> = {};
const listeners = new Set<() => void>();

export function publishLive(entities: { id: string; fields?: Fields }[] | null): void {
  byId = {};
  for (const e of entities ?? []) if (e.fields) byId[e.id] = e.fields;
  listeners.forEach((l) => l());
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
  return String(v);
}
