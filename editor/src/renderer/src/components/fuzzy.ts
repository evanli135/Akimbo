// Fuzzy matching in the style of VS Code's quick open: the query's characters
// must appear in order; matches at the start, at word boundaries (`.`, `_`,
// space, camelCase) and in runs score higher. Used by every Combobox.

export interface FuzzyMatch {
  score: number;
  /** Indices of the matched characters in the target, for highlighting. */
  hits: number[];
}

function boundary(s: string, i: number): boolean {
  if (i === 0) return true;
  const p = s[i - 1];
  const c = s[i];
  return p === '.' || p === '_' || p === ' ' || p === '-' || p === '@' || (p >= 'a' && p <= 'z' && c >= 'A' && c <= 'Z');
}

/** Match `query` against `target`; null if it isn't a subsequence. */
export function fuzzy(query: string, target: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, hits: [] };
  const t = target.toLowerCase();
  // Exact substring beats everything else: prefer it when there is one.
  const sub = t.indexOf(q);
  if (sub >= 0) {
    const hits = Array.from({ length: q.length }, (_, k) => sub + k);
    return { score: 1000 - sub * 3 + (boundary(target, sub) ? 200 : 0) + (sub === 0 ? 300 : 0) - (t.length - q.length) * 0.5, hits };
  }
  const hits: number[] = [];
  let score = 0;
  let ti = 0;
  let prev = -2;
  for (const ch of q) {
    // Prefer the next occurrence that sits on a word boundary.
    let found = -1;
    for (let j = ti; j < t.length; j++) {
      if (t[j] !== ch) continue;
      if (found < 0) found = j;
      if (boundary(target, j)) {
        found = j;
        break;
      }
    }
    if (found < 0) return null;
    score += boundary(target, found) ? 30 : 5;
    if (found === prev + 1) score += 20;
    score -= Math.min(10, found - ti);
    hits.push(found);
    prev = found;
    ti = found + 1;
  }
  return { score: score - (t.length - q.length) * 0.5, hits };
}

/** Best match of `query` over several strings of one option (e.g. label, value). */
export function fuzzyAny(query: string, targets: string[]): (FuzzyMatch & { index: number }) | null {
  let best: (FuzzyMatch & { index: number }) | null = null;
  targets.forEach((t, index) => {
    const m = fuzzy(query, t);
    if (m && (!best || m.score > best.score)) best = { ...m, index };
  });
  return best;
}
