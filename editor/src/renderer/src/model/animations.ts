// Animation rules: which clip a node plays, as a list the engine follows every tick.
//
//   jump   when  not grounded and velocity.y < 0
//   fall   when  not grounded
//   run    when  abs(velocity.x) > 0.5
//   idle   (always)
//
// The first rule whose condition holds wins; a rule with no condition always matches,
// so it belongs last. Set on any class, inherited by its subclasses until one sets its
// own list. The kernel applies them after physics (ENGINE.md, "Animation"), so no
// behavior and no code is needed, and the `animation` field then belongs to the rules.
// Conditions are the same language as a trigger's `only if` (SCRIPT.md).

export interface AnimRule {
  clip: string;
  /** Empty = always. */
  when: string;
}

export type ProjectAnimations = Record<string, AnimRule[]>;

let current: ProjectAnimations = {};

/** Point lookups at the open project's rules (called from syncProject). */
export function setProjectAnimations(next: ProjectAnimations | undefined): void {
  current = next ?? {};
}

/** The rules a class's instances follow: its own, else the nearest ancestor's (chain is nearest first). */
export function animRulesOf(chain: string[]): { rules: AnimRule[]; from: string | null } {
  for (const kind of chain) if (current[kind]?.length) return { rules: current[kind], from: kind };
  return { rules: [], from: null };
}

/** The rules `kind` sets itself (not inherited). */
export const ownAnimRules = (kind: string): AnimRule[] | undefined => current[kind];

/**
 * A first set of rules for a sheet's clips, by the usual names: jump and fall while in
 * the air, run or walk while moving, idle otherwise. Clips with other names are left for
 * the developer to place. Purely a starting point; every rule stays editable.
 */
export function suggestRules(clips: string[]): AnimRule[] {
  const has = (c: string) => clips.includes(c);
  const out: AnimRule[] = [];
  if (has('jump')) out.push({ clip: 'jump', when: has('fall') ? 'not grounded and velocity.y < 0' : 'not grounded' });
  if (has('fall')) out.push({ clip: 'fall', when: 'not grounded' });
  for (const c of ['run', 'walk']) if (has(c)) { out.push({ clip: c, when: 'abs(velocity.x) > 0.5' }); break; }
  const rest = has('idle') ? 'idle' : clips[0];
  if (rest) out.push({ clip: rest, when: '' });
  return out;
}
