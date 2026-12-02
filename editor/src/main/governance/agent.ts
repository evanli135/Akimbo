// Node agents: one per node class, per ship job (GOVERNANCE.md, "Agents").
//
// An agent sees only its own node: the class's fields, its contracts as Akimbo
// Script, the behavior API, and the cross-node links the orchestrator mapped for
// it. It returns Rust function bodies; the orchestrator writes the files, the
// headers and the signatures. Its conversation lives for one job and is then
// dropped, so nothing it saw or got wrong leaks into the next job or another node.

import Anthropic from '@anthropic-ai/sdk';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { BehaviorBrief, NodeBrief, OpKind } from '../../shared/governance';

export const MODEL = 'claude-opus-5-5';

export interface BehaviorTask {
  brief: BehaviorBrief;
  op: OpKind;
  /** Why the orchestrator assigned it (what changed). */
  reason?: string;
  /** The current implementation, when the contract changed or the last ship failed. */
  previous?: string;
  /** Why the last ship wasn't verified. */
  report?: string[];
}

export interface AgentTask {
  node: NodeBrief;
  implement: BehaviorTask[];
  /** Cross-node context from the orchestrator ("emits Damaged → Player.Hurt"). */
  links: string[];
}

export interface Submission {
  /** Rust code per behavior key. */
  code: Record<string, string>;
  notes: string;
}

export interface NodeAgent {
  readonly kind: string;
  implement(task: AgentTask): Promise<Submission>;
  /** Another turn in the same conversation, with the problems the orchestrator found. */
  fix(problems: string): Promise<Submission>;
  usage: { input: number; output: number };
}

// ── Prompt ───────────────────────────────────────────────────────────────────

/** Stable system prompt (cached): role, rules, the behavior API source, one example. */
export function systemPrompt(engine: string): string {
  const api = readFileSync(join(engine, 'crates/kernel/src/api.rs'), 'utf8');
  return `You are a Akimbo node agent. Akimbo is a 2D platformer engine where developers write contracts for node behaviors and agents implement them in Rust. You implement the behaviors of exactly one node class.

How your code runs:
- Each behavior is one Rust function with the exact name you are given and the signature \`pub fn NAME(ctx: &Ctx, me: &Me, out: &mut Out)\`.
- The kernel calls it whenever its trigger fires, at a fixed 60 Hz tick. It is a pure function of a snapshot: read through \`ctx\` and \`me\`, propose changes through \`out\`. Nothing is applied until the end of the tick. Keep no state outside fields the contract lets you write.
- Units: tiles and seconds; y grows downward; \`position\` is the bottom-center of the node. \`me.num("field")\`, \`me.vec2("field")\` etc. read the node's own fields (always allowed).

Rules (the kernel enforces them; breaking one drops your whole delta for that tick and is reported as a fault):
- Read only what the contract's \`reads\` lists through \`ctx\` (inputs as \`Keyboard.<name>\`, \`Tiles\`, class names for \`ctx.nearest\`, reference fields for \`ctx.get\`).
- Write only the fields in \`writes\`. Emit only the events in \`emits\`.
- \`keeps … between …\` clamps and \`runs at most once every …\` cooldowns are applied by the kernel after you.
- A trigger can carry a condition (\`runs when Hit, only if event.height is at least 0.7\`). The kernel checks it before calling you, so don't re-check it.
- Built-in combat owns \`health\` for bodies with a team. To hurt a body beyond what combat does (bonus damage, poison, traps), declare \`emits Damage\` and send \`out.emit_to_with("Damage", target_id, &[("amount", Value::Num(n))])\`.
- \`uses at most N ops per tick\` caps your calls into the behavior API (every \`ctx\`, \`me\`, other-node and \`out\` method call is one op) each time the behavior runs. Going over is a fault. Keep loops over the API bounded.

Checkpoints in the contract must hold while the game runs; they are checked live and in verification. Goals are targets to aim for. The intent says what the developer wants when the rest is silent.

Code requirements:
- Use only \`akimbo_kernel::api\` (already imported for you with \`use akimbo_kernel::api::*;\`). No other crates, no \`use\` lines, no \`unsafe\`, no I/O, no statics, no threads.
- Never panic: no \`unwrap\`/\`expect\` on values that can be missing, no indexing that can go out of bounds, guard divisions.
- Each behavior's code goes in its own file. Besides the behavior function it may contain private helper functions and consts. Don't define the same helper in two behaviors of yours if both are submitted in one turn; give helpers behavior-specific names.
- Write clear, idiomatic, commented code a developer can read.

Answer with JSON only: {"behaviors": [{"key": "<Owner.Name>", "code": "<Rust source>"}], "notes": "<one or two sentences for the developer>"}. Include every behavior you were asked to implement, every time.

The complete behavior API (crates/kernel/src/api.rs):

\`\`\`rust
${api}
\`\`\`

An example of a finished behavior file body (Player.Move):

\`\`\`rust
/// Player.Move: run left/right from input; accelerate and decelerate smoothly.
pub fn player_move(ctx: &Ctx, me: &Me, out: &mut Out) {
    let dir = ctx.axis("left", "right");
    let target = dir * me.num("max_speed");
    let control = if me.grounded() { 1.0 } else { me.num("air_control") };
    let rate = me.num("acceleration") * control;
    let vx = approach(me.vec2("velocity").x, target, rate * ctx.dt());
    out.set_num("velocity.x", vx);
}
\`\`\``;
}

/** The per-job message: this node's brief and the work the orchestrator assigned. */
export function taskMessage(task: AgentTask): string {
  const n = task.node;
  const fields = n.fields.map((f) => `- \`${f.key}\` (${f.type}${f.unit ? `, ${f.unit}` : ''}) default ${JSON.stringify(f.default)}${f.hint ? `: ${f.hint}` : ''}`).join('\n');
  const events = (n.events ?? [])
    .map((e) => `- \`${e.name}\`: ${e.description || '(no description)'}${e.data.length ? `\n  data: ${e.data.map((d) => `\`${d.key}\` (${d.type})${d.description ? ` ${d.description}` : ''}`).join('; ')}` : '\n  data: none'}`)
    .join('\n');
  const work = task.implement
    .map((t) => {
      const parts = [`### ${t.brief.key} → \`pub fn ${t.brief.fn}(ctx: &Ctx, me: &Me, out: &mut Out)\``, `Contract (Akimbo Script):\n\`\`\`\n${t.brief.script}\n\`\`\``];
      if (t.op === 'reimplement')
        parts.push(
          t.reason && t.reason !== 'contract changed since it was shipped'
            ? `The contract is the same, but what the code relies on changed since it was shipped: ${t.reason}. Update the implementation to match.`
            : 'The contract changed since this was shipped. Update the implementation to the new contract.',
        );
      if (t.op === 'retry') parts.push('The last ship of this behavior was not verified. Fix what the report describes.');
      if (t.previous) parts.push(`Current implementation:\n\`\`\`rust\n${t.previous}\n\`\`\``);
      if (t.report?.length) parts.push(`Last verification report:\n${t.report.map((r) => `- ${r}`).join('\n')}`);
      return parts.join('\n\n');
    })
    .join('\n\n');
  return `Node: ${n.kind}${n.extends ? ` (extends ${n.extends})` : ''}
${n.description}

Fields (read your own through \`me\`):
${fields}

${events ? `Events (read the firing event with \`ctx.event()\`; send data with \`out.emit_with\` / \`out.emit_to_with\`, only the declared keys and types):\n${events}\n\n` : ''}${task.links.length ? `How this node connects to others (mapped by the orchestrator):\n${task.links.map((l) => `- ${l}`).join('\n')}\n\n` : ''}Implement:

${work}`;
}

const SUBMISSION_SCHEMA = {
  type: 'object',
  properties: {
    behaviors: {
      type: 'array',
      items: {
        type: 'object',
        properties: { key: { type: 'string' }, code: { type: 'string' } },
        required: ['key', 'code'],
        additionalProperties: false,
      },
    },
    notes: { type: 'string' },
  },
  required: ['behaviors', 'notes'],
  additionalProperties: false,
};

// ── Claude ───────────────────────────────────────────────────────────────────

export class ClaudeNodeAgent implements NodeAgent {
  usage = { input: 0, output: 0 };
  private messages: Anthropic.Beta.Messages.BetaMessageParam[] = [];

  constructor(
    readonly kind: string,
    private client: Anthropic,
    private system: string,
  ) {}

  implement(task: AgentTask): Promise<Submission> {
    return this.turn(taskMessage(task));
  }

  fix(problems: string): Promise<Submission> {
    return this.turn(`The orchestrator integrated your code into the engine and found problems:\n\n${problems}\n\nFix them and return all your behaviors again.`);
  }

  private async turn(text: string): Promise<Submission> {
    this.messages.push({ role: 'user', content: text });
    const msg = await this.client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 32000,
        // Refusals re-run on Anthropic's recommended fallback model, server-side.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'high', format: { type: 'json_schema', schema: SUBMISSION_SCHEMA } },
        system: [{ type: 'text', text: this.system, cache_control: { type: 'ephemeral' } }],
        messages: this.messages,
      })
      .finalMessage();
    this.usage.input += msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
    this.usage.output += msg.usage.output_tokens;
    // Keep the whole turn (thinking blocks included) so the next turn continues it.
    this.messages.push({ role: 'assistant', content: msg.content });

    if (msg.stop_reason === 'refusal') throw new Error(`the ${this.kind} agent declined the task${msg.stop_details?.explanation ? `: ${msg.stop_details.explanation}` : ''}`);
    if (msg.stop_reason === 'max_tokens') throw new Error(`the ${this.kind} agent ran out of output tokens`);
    const text2 = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return parseSubmission(text2);
  }
}

export function parseSubmission(text: string): Submission {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('agent answer was not valid JSON');
  }
  const r = raw as { behaviors?: { key?: unknown; code?: unknown }[]; notes?: unknown };
  if (!Array.isArray(r.behaviors)) throw new Error('agent answer has no `behaviors` list');
  const code: Record<string, string> = {};
  for (const b of r.behaviors) {
    if (typeof b.key === 'string' && typeof b.code === 'string') code[b.key] = b.code;
  }
  return { code, notes: typeof r.notes === 'string' ? r.notes : '' };
}

// ── Stub (tests, offline) ────────────────────────────────────────────────────

/**
 * Deterministic stand-in: keeps the previous implementation when there is one,
 * otherwise writes a no-op that compiles. Exercises the whole pipeline without
 * a model. `AKIMBO_AGENT=stub`.
 */
export class StubNodeAgent implements NodeAgent {
  usage = { input: 0, output: 0 };
  private task?: AgentTask;

  constructor(
    readonly kind: string,
    /** Optional scripted answers per turn, for tests: (turn, task) → code per key. */
    private script?: (turn: number, task: AgentTask, problems?: string) => Record<string, string>,
  ) {}
  private turns = 0;

  async implement(task: AgentTask): Promise<Submission> {
    this.task = task;
    return this.answer();
  }

  async fix(problems: string): Promise<Submission> {
    return this.answer(problems);
  }

  private answer(problems?: string): Submission {
    const task = this.task!;
    const turn = this.turns++;
    if (this.script) return { code: this.script(turn, task, problems), notes: `stub turn ${turn}` };
    const code: Record<string, string> = {};
    for (const t of task.implement) {
      code[t.brief.key] = t.previous ?? `/// ${t.brief.key}: stub (no model configured). Does nothing yet.\npub fn ${t.brief.fn}(_ctx: &Ctx, _me: &Me, _out: &mut Out) {}`;
    }
    return { code, notes: 'stub agent: kept previous code or wrote a no-op' };
  }
}
