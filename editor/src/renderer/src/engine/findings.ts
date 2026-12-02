// The engine's load-time findings, per behavior key, for the rest of the UI.
//
// The Viewport publishes what the kernel reported when it loaded the stage;
// behavior cards read it, so a badge never says "Verified" while the engine
// says the code it runs is stale, outdated or unverified (GOVERNANCE.md, "Invariants").

import { useSyncExternalStore } from 'react';
import type { Diagnostic } from './runtime';

/** Diagnostic codes that mean the engine and the editor's contract disagree. */
export const DRIFT = ['stale', 'outdated', 'unverified'] as const;
export type Drift = (typeof DRIFT)[number];

let byKey: Record<string, Diagnostic[]> = {};
let last = '';
const listeners = new Set<() => void>();

export function publishFindings(diagnostics: Diagnostic[]): void {
  const sig = JSON.stringify(diagnostics.map((d) => [d.behavior, d.code, d.message]));
  if (sig === last) return;
  last = sig;
  byKey = {};
  for (const d of diagnostics) (byKey[d.behavior] ??= []).push(d);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

const NONE: Diagnostic[] = [];

/** What the engine reported about one behavior at load (empty when all is in sync). */
export function useEngineFindings(key: string): Diagnostic[] {
  return useSyncExternalStore(subscribe, () => byKey[key] ?? NONE);
}

/** The most serious disagreement between the editor and the engine for a behavior, if any. */
export function driftOf(findings: Diagnostic[]): Diagnostic | undefined {
  for (const code of DRIFT) {
    const d = findings.find((f) => f.code === code);
    if (d) return d;
  }
  return undefined;
}
