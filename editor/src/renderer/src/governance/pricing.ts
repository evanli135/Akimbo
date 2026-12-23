// What a ship cost, from its token counts. Anthropic first-party API rates,
// USD per million tokens (input, output). Unknown models (and the offline stub)
// cost nothing.

const RATES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};

export function costUsd(model: string | undefined, tokens: { input: number; output: number }): number {
  const r = model ? RATES[model] : undefined;
  if (!r) return 0;
  return (tokens.input * r[0] + tokens.output * r[1]) / 1_000_000;
}

/** A ship's cost: per model when the ship reports the split, else all at `model`'s rates. */
export function shipCostUsd(model: string | undefined, r: { tokens: { input: number; output: number }; tokensByModel?: Record<string, { input: number; output: number }> }): number {
  if (!r.tokensByModel) return costUsd(model, r.tokens);
  return Object.entries(r.tokensByModel).reduce((sum, [m, t]) => sum + costUsd(m, t), 0);
}
