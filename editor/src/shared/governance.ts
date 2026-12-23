// Governance types shared by the editor (renderer) and the orchestrator (main).
//
// Flow (GOVERNANCE.md):
//   editor nodes → ShipRequest (one NodeBrief per class) → Orchestrator → one NodeAgent per class
//   → Rust files in engine/crates/behaviors/src/nodes/<class>/ → build + headless verify → lockfile

/** What a node agent knows about one field of its class. */
export interface FieldBrief {
  key: string;
  type: string;
  default: unknown;
  unit?: string;
  /** What the developer says it means. */
  hint?: string;
}

/** An event a node's behaviors trigger on or send, with the data it carries. */
export interface EventBrief {
  name: string;
  description: string;
  data: { key: string; type: string; description?: string }[];
}

/** The contract shape the generated `ship!` signature encodes (ENGINE.md, "Loading"). */
export interface Signature {
  trigger: string;
  reads: string[];
  writes: string[];
  emits: string[];
}

export interface BehaviorBrief {
  /** "Owner.Name" */
  key: string;
  /** Rust function name, e.g. `player_move`. */
  fn: string;
  /** The contract as Akimbo Script (SCRIPT.md). */
  script: string;
  signature: Signature;
  /** Hash of the contract; a change means the implementation must be re-shipped. */
  hash: string;
  /** What the code relies on outside its contract; a change also means a re-ship. */
  deps: Deps;
}

/**
 * What a behavior's code relies on besides its own contract (GOVERNANCE.md,
 * "Invariants"). The lock records it at ship time; when the project changes
 * underneath a behavior, the plan sends it back to its agent with the reason.
 */
export interface Deps {
  /** The class it belongs to and the ones that class extends, nearest first. */
  chain: string[];
  /** Type of each field its code can reach: its class's (`speed`) and those of classes it reads or touches (`Slime.health`). */
  fields: Record<string, string>;
  /** Data each event it runs on or sends carries (`amount:number, kind:text`; empty = none). */
  events: Record<string, string>;
  /** Classes in `chain` that only group others (LOGIC, TERRAIN): no fields or events, so adding or removing one changes nothing the code sees. */
  organizers?: string[];
}

/** Why `now` no longer matches what a behavior was shipped against (empty = nothing it relies on changed). */
/**
 * What a project's code was verified against: its own record, else (older locks, or a single
 * project) the shared one. A project that has never shipped a behavior other projects ship
 * has nothing to compare: its ship verifies the code in its own stages anyway.
 */
export function depsFor(e: LockEntry, project?: string): Deps | undefined {
  if (project && e.depsByProject) return e.depsByProject[project];
  // An older entry several projects share: its one record is whichever shipped last's.
  if (project && (e.projects?.length ?? 0) > 1) return undefined;
  return e.deps;
}

export function depsChanges(was: Deps | undefined, now: Deps): string[] {
  if (!was) return []; // shipped before dependencies were recorded: the next ship records them
  const out: string[] = [];
  // Organizing classes that add nothing (LOGIC, TERRAIN) don't change what the code sees.
  const skip = new Set([...(now.organizers ?? []), ...(was.organizers ?? [])]);
  const line = (chain: string[]) => chain.filter((k, i) => i === 0 || !skip.has(k)).join('>');
  // Integers and unsigned integers are the same number to shipped code.
  const type = (t: string) => (t === 'uint' ? 'int' : t);
  if (line(was.chain) !== line(now.chain)) {
    const [kind, ...base] = now.chain;
    out.push(`${kind} now extends ${base.join(' → ') || 'nothing'} (was ${was.chain.slice(1).join(' → ') || 'nothing'})`);
  }
  for (const [k, t] of Object.entries(was.fields)) {
    if (!(k in now.fields)) out.push(`field \`${k}\` no longer exists`);
    else if (type(now.fields[k]) !== type(t)) out.push(`field \`${k}\` changed type: ${t} → ${now.fields[k]}`);
  }
  for (const [e, d] of Object.entries(was.events)) {
    if (!(e in now.events)) out.push(`event ${e} is no longer declared`);
    else if (now.events[e] !== d) out.push(`event ${e} now carries ${now.events[e] || 'no data'} (was ${d || 'no data'})`);
  }
  return out;
}

/** One node class: the unit a NodeAgent owns. */
export interface NodeBrief {
  kind: string;
  extends?: string;
  description: string;
  fields: FieldBrief[];
  /** Behaviors this class defines itself (inherited ones belong to the parent's agent). */
  behaviors: BehaviorBrief[];
  /** Events its behaviors trigger on or emit, and the ones it declares. */
  events?: EventBrief[];
  /** When a behavior reads `Tiles`: block classes with fields of their own, readable through `ctx.block_at`. */
  blocks?: { kind: string; extends?: string; fields: FieldBrief[] }[];
}

export interface ShipRequest {
  nodes: NodeBrief[];
  /** Resolved scene JSON per stage, for headless verification. */
  scenes: { stage: string; json: string }[];
  /** Registered animation clips (`player@run`), so `animation is in clips` checks verify headlessly. */
  clips: string[];
  /**
   * Which project is shipping (its id). The behaviors crate is shared by every project,
   * so a ship only retires behaviors this project owned; other projects' code stays.
   * Absent: the request owns the whole crate (older callers, tests).
   */
  project?: string;
}

// ── Plan ─────────────────────────────────────────────────────────────────────

/** `move`: the class was renamed; its verified code moves to the new name without an agent. */
export type OpKind = 'implement' | 'reimplement' | 'retry' | 'keep' | 'move' | 'retire';

export interface PlanOp {
  key: string;
  op: OpKind;
  reason: string;
  /** `move`: the key the code was shipped under (`Slime.Hop` → `Blob.Hop`). */
  from?: string;
}

export interface NodePlan {
  kind: string;
  /** True when this node gets an agent (something to implement). */
  agent: boolean;
  ops: PlanOp[];
  /** Cross-node links the orchestrator gives the agent as context. */
  links: string[];
}

export interface ShipPlan {
  nodes: NodePlan[];
  /** Behaviors to implement across all agents. */
  work: number;
}

// ── Progress + results ───────────────────────────────────────────────────────

export type AgentState = 'queued' | 'writing' | 'integrating' | 'fixing' | 'verifying' | 'done' | 'failed';

export type ShipEvent =
  | { type: 'plan'; plan: ShipPlan }
  | { type: 'agent'; kind: string; state: AgentState; detail?: string }
  | { type: 'log'; kind?: string; text: string }
  | { type: 'done'; result: ShipResult };

export type BehaviorStatus = 'verified' | 'failing' | 'unshipped';

export interface BehaviorResult {
  key: string;
  status: BehaviorStatus;
  /** Why it isn't verified (compile errors, faults, checkpoint breaks). */
  report: string[];
  /** Verified, but no verification script made it run: it compiled and nothing more was tested. */
  unexercised?: boolean;
}

export interface ShipResult {
  ok: boolean;
  agent: 'claude' | 'stub' | 'hand';
  behaviors: BehaviorResult[];
  rounds: number;
  tokens: { input: number; output: number };
  /** The same tokens split by model, since agents start on Sonnet and may escalate to Opus. */
  tokensByModel?: Record<string, { input: number; output: number }>;
  error?: string;
}

// ── Lockfile (engine/akimbo.lock.json) ───────────────────────────────────────

export interface LockEntry {
  hash: string;
  status: 'verified' | 'failing';
  /** Repo-relative path of the implementation. */
  file: string;
  shippedAt: string;
  /** Who wrote the code: an agent, the reference set, or a person editing the file outside Ship. */
  by: 'claude' | 'stub' | 'reference' | 'hand';
  report: string[];
  /**
   * FNV-1a of the implementation file as verified. The engine bakes the same
   * hash into each behavior at compile time, so the editor and the kernel can
   * tell when the code running isn't the code that was verified.
   */
  code?: string;
  /** What the code relied on when it was verified (absent in entries shipped before it was recorded). */
  deps?: Deps;
  /**
   * The same, per project. A behavior key is shared by every project that ships it, and each
   * project has its own classes (one adds `max_health` to Player, another doesn't), so each
   * compares against what *it* had when the code was verified.
   */
  depsByProject?: Record<string, Deps>;
  /** Projects (ids) that ship this behavior. Absent in older locks: then whichever project ships next owns it. */
  projects?: string[];
  /**
   * The last ship that failed, while everything above is still the last *verified* version
   * (its code is what the engine runs): the contract it tried, and why it failed.
   */
  attempt?: { hash: string; report: string[]; at: string };
}

/** Does this lock entry belong to some project other than `project` (so its ship must leave it alone)? */
export function ownedElsewhere(e: LockEntry, project: string | undefined): boolean {
  return !!project && !!e.projects?.some((p) => p !== project);
}

/**
 * A lock entry a behavior can take over when its class was renamed: same
 * behavior name, same contract, verified, and its old class no longer has it.
 */
export function movedFrom(lock: Lock, key: string, contract: string, stillThere: (key: string) => boolean, project?: string): string | undefined {
  const name = key.slice(key.indexOf('.') + 1);
  return Object.keys(lock.behaviors).find((k) => {
    const e = lock.behaviors[k];
    // Only code this project owns can move: another project's identical behavior isn't a rename.
    return k !== key && k.slice(k.indexOf('.') + 1) === name && e.hash === contract && e.status === 'verified' && !stillThere(k) && !ownedElsewhere(e, project);
  });
}

export interface Lock {
  version: 1;
  behaviors: Record<string, LockEntry>;
}

// ── Helpers used on both sides ───────────────────────────────────────────────

export function snake(s: string): string {
  return s
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toLowerCase();
}

/** "Player.Move" → "player_move" (also the file name: nodes/player/player_move.rs). */
export function fnName(key: string): string {
  const [owner, name] = key.split('.');
  return `${snake(owner)}_${snake(name)}`;
}

/** 64-bit FNV-1a, hex. Deterministic in both processes. */
export function hash(s: string): string {
  let h = 0xcbf29ce484222325n;
  const bytes = new TextEncoder().encode(s);
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

/** JSON with sorted keys, so equal contracts hash equally. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}
