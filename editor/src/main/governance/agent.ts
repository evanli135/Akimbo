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

/**
 * Which model writes the code. Sonnet does nearly all of it: a node agent's job
 * is small and fully specified (one class, its contracts, the behavior API).
 * Opus is the escalation: it takes over a conversation Sonnet couldn't finish
 * (a second fix round), and starts a job whose behaviors failed their last ship.
 */
export const MODELS = { node: 'claude-sonnet-5-5', escalation: 'claude-opus-5-5' } as const;
/** The default model (the key check in credentials.ts uses it). */
export const MODEL = MODELS.node;

export type Usage = { input: number; output: number };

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
  /**
   * The `check` tool: compile a draft (behavior gate + type check) before answering.
   * Returns a plain-text report. Absent in tests and offline runs.
   */
  check?: (code: Record<string, string>) => Promise<string>;
  /**
   * Code for some of these behaviors that an earlier ship already got from an agent, for
   * exactly these contracts, but stopped before verifying (orchestrator `Drafts`). When it
   * covers every behavior, an agent answers with it instead of asking the model again.
   */
  drafts?: Record<string, string>;
}

/** Do the task's drafts cover every behavior it asks for? */
export function draftsCover(task: AgentTask): boolean {
  return task.implement.length > 0 && task.implement.every((t) => !!task.drafts?.[t.brief.key]?.trim());
}

const REUSED = 'Reused the draft an earlier ship got for these contracts and stopped before verifying (no model call).';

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
  usage: Usage;
  /** Tokens per model, when the agent switched models mid-job (for pricing). */
  usageByModel?: Record<string, Usage>;
  /** The model answering the next turn (shown in the Ship panel). */
  readonly model?: string;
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
- The contract's other rules are limits the kernel applies around you; don't re-implement them, and don't fight them. When your behavior may run: \`waits at least N s between runs\` (cooldown), \`waits N s after appearing before it first runs\` (start delay, counted from the stage start or from being spawned), \`runs at most N times\` (then it never runs again; a spawned copy starts fresh), \`keeps running while the game is paused\`. Which values stick: \`keeps F between A and B\`, \`keeps F no lower than A\`, \`keeps F no higher than B\` and \`changes F by at most A per second\` are applied to what you write, after you. So write the value you want (e.g. the target speed); the kernel smooths or bounds it.
- An event or touch trigger runs your behavior once per tick even when several events or touches arrive together. Handle all of them with \`ctx.events()\` / \`ctx.others()\`; \`ctx.event()\` / \`ctx.other()\` are only the first.
- Any entity with a \`text\` field shows it (in the world, or on screen when \`on_screen\`); change it with \`out.set_text("text", …)\`. Writing your own \`visible\` hides or shows you, and a hidden entity keeps running, so it can show itself again.
- To bring something into the game (a projectile, loot, an enemy), the contract must say \`spawns <Class>, up to N at a time\`; call \`out.spawn("Class", at, &[(field, value), …])\` to place one, set its fields (velocity, team, facing…), and send it \`Spawned\`. At most N are out at once; when none are free, nothing spawns. Anything can remove itself with \`out.despawn()\` (a spawned one returns to its pool).
- If the contract says \`sends <Event> to …\`, that event may only go to that recipient; \`out.emit(...)\` with no target delivers it there (the touched node, the sender, the node a reference field points at, or every node of a class). Sending it elsewhere is a fault.
- To make a node become a subclass for a while (a power-up), the contract must say \`wraps into <Class>\`; send \`Wrap\` with \`class\` and \`seconds\` (0 = until unwrapped) to the node, or to no one to wrap yourself. \`Unwrap\` (optional \`to\`) undoes it. The wrapped node runs the subclass's behaviors and values; it hears \`Wrapped\` / \`Unwrapped\`.
- A trigger can carry a condition (\`runs when Hit, only if event.height is at least 0.7\`). The kernel checks it before calling you, so don't re-check it.
- Any body attacks by emitting \`Attack\` (declare \`emits Attack\`): the kernel swings its melee attack and uses the weapon it holds (a sword swings, a bow shoots), with the body's attack cooldown.
- To send something to one entity you need its id (\`EntityId\`): \`ctx.nearest("Game")?.id()\`, \`ctx.get(ref_field)\` or \`ctx.other()\`. Finding the Game needs \`reads Game\` in the contract.
- Returning early without writing, emitting or spawning anything doesn't use up the contract's cooldown or \`runs at most\`: check your conditions and return when there's nothing to do.
- Numbers the engine keeps (Game \`coins\`, \`score\`, \`lives\`; a body's \`health\`; a weapon's \`ammo\`) change only by request: \`out.emit_to_with("Change", target_id, &[("field", Value::Text("coins".into())), ("by", Value::Num(-5.0))])\` (or \`("to", …)\`; declare \`emits Change\`). Health stops at full, coins never go below 0. To change another node's own fields, send it an event its own behavior handles.
- List fields (\`textList\`, \`numberList\`: dialogue lines, stock, prices): read with \`me.list_len(key)\`, \`me.list_text(key, i)\`, \`me.list_num(key, i)\` (also on other nodes); write a whole list with \`out.set_list(key, &[Value::Text(..), Value::Num(..)])\`, or change one place for one op with \`out.list_push_num/list_push_text(key, v)\`, \`out.list_pop(key)\`, \`out.list_set_num/list_set_text(key, i, v)\` (use these for stacks, queues and anything that can outgrow a run's budget). In a condition a list counts as its length.
- Pausing: send Game \`Change time_scale to 0\` (1 = normal, 0.5 = slow motion). While paused only behaviors whose contract \`keeps running while the game is paused\` run (menus, dialogue); \`ctx.time()\` is game time and stops, \`ctx.tick()\` keeps counting.
- A body's respawn point changes with \`Change\` \`spawn_x\` / \`spawn_y\` (a checkpoint sends them to the player); a body whose \`on_death\` is Respawn returns there after dying or falling out of the stage.
- To give a possession (an item, power-up or weapon) to the player, spawn it at the player: the kernel picks it up on touch.
- To shoot, spawn a Projectile class with a \`velocity\` pointing where it should go (any length: \`(target - me).norm()\`). The kernel flies it at its \`speed\`, hurts the first rival body it touches, and puts it back when it hits a wall, a body or runs out of \`lifetime\`. Don't move or despawn it yourself.
- Built-in combat owns \`health\` for bodies with a team. To hurt a body beyond what combat does (bonus damage, poison, traps), declare \`emits Damage\` and send \`out.emit_to_with("Damage", target_id, &[("amount", Value::Num(n))])\`.
- \`uses at most N operations each run\` caps your calls into the behavior API (every \`ctx\`, \`me\`, other-node and \`out\` method call is one operation) each time the behavior runs. Going over is a fault. Keep loops over the API bounded.

Checkpoints in the contract must hold while the game runs; they are checked live and in verification. Goals are targets to aim for. The intent says what the developer wants when the rest is silent.

Code requirements:
- Use only \`akimbo_kernel::api\` (already imported for you with \`use akimbo_kernel::api::*;\`). A gate checks every file before it compiles and rejects anything else:
  - no other \`use\` lines, crates, \`std::\`/\`core::\` paths, \`unsafe\`, \`static\`, \`extern\`, attributes (\`#[...]\`) or raw pointers;
  - paths (\`a::b\`) only on \`Value\`, \`Vec2\`, number and text types (\`f32::MAX\`, \`String::new\`), and types you define in the file;
  - macros: only \`format!\`, \`vec!\` and \`matches!\`;
  - bounded work: no \`loop\`, \`while\` or recursion, and no function-typed values (\`dyn\`, \`Fn\`). \`for\` loops go over API results (\`ctx.events()\`, \`ctx.others()\`), collections you built, or ranges with literal ends at most 1024 apart (\`0..8\`); \`[x; n]\` needs a literal n ≤ 1024. Loops, closures and ranges nest at most 2 deep, counting the loops inside functions you call; no \`flat_map\` or \`flatten\` (nest a \`for\` instead); no \`impl Trait for Type\` (plain functions and inherent \`impl Type\` blocks are fine).
- Never panic: no \`unwrap\`/\`expect\` on values that can be missing, no indexing that can go out of bounds, guard divisions.
- Each behavior's code goes in its own file. Besides the behavior function it may contain private helper functions and consts. Don't define the same helper in two behaviors of yours if both are submitted in one turn; give helpers behavior-specific names.
- Write clear, idiomatic, commented code a developer can read.

Before answering you can call the \`check\` tool with your draft: it compiles it the way the orchestrator's build will and returns the errors. Check once your draft is complete; a clean check saves a fix round.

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
  const blocks = (n.blocks ?? []).map((b) => `- \`${b.kind}\`${b.extends ? ` (extends ${b.extends})` : ''}: ${b.fields.map((f) => `\`${f.key}\` (${f.type}) default ${JSON.stringify(f.default)}${f.hint ? `: ${f.hint}` : ''}`).join('; ')}`).join('\n');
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

${blocks ? `Blocks with fields of their own (read with \`ctx.block_under()\` / \`ctx.block_at(p)\`, then \`b.num("key")\`, \`b.bool\`, \`b.text\`; \`b.is("Class")\` matches subclasses; built-in block fields like \`friction\` read the same way):\n${blocks}\n\n` : ''}${events ? `Events (read the firing event with \`ctx.event()\`; send data with \`out.emit_with\` / \`out.emit_to_with\`, only the declared keys and types):\n${events}\n\n` : ''}${task.links.length ? `How this node connects to others (mapped by the orchestrator):\n${task.links.map((l) => `- ${l}`).join('\n')}\n\n` : ''}Implement:

${work}`;
}

/** Checks an agent may run per turn (its first answer, and each fix round). */
export const CHECKS_PER_TURN = 4;

const CHECK_TOOL = {
  name: 'check',
  description: `Compile your draft before you answer. Runs the behavior gate and the Rust type checker on the behaviors you pass, exactly as the orchestrator's build will, and returns "ok" or the errors for each behavior. It only checks that the code compiles: it doesn't run it, so it can't tell you whether your contract's checkpoints hold. Pass complete files for the behaviors you were asked to implement (you can check a subset). Use it once you have a full draft, and again after fixing errors. You have ${CHECKS_PER_TURN} checks per turn; after that, answer.`,
  input_schema: {
    type: 'object' as const,
    properties: {
      behaviors: {
        type: 'array',
        items: { type: 'object', properties: { key: { type: 'string' }, code: { type: 'string' } }, required: ['key', 'code'], additionalProperties: false },
      },
    },
    required: ['behaviors'],
    additionalProperties: false,
  },
  // Code can be long: stream the tool input as it's written, then validate it ourselves.
  eager_input_streaming: true,
};

/** A `check` call's input, validated: the streamed input can come back partial or malformed. */
function checkInput(input: unknown): Record<string, string> | null {
  const bs = (input as { behaviors?: unknown } | null)?.behaviors;
  if (!Array.isArray(bs) || !bs.length) return null;
  const code: Record<string, string> = {};
  for (const b of bs as { key?: unknown; code?: unknown }[]) {
    if (typeof b?.key !== 'string' || typeof b?.code !== 'string') return null;
    code[b.key] = b.code;
  }
  return code;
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
  usage: Usage = { input: 0, output: 0 };
  usageByModel: Record<string, Usage> = {};
  model: string = MODELS.node;
  private messages: Anthropic.Beta.Messages.BetaMessageParam[] = [];
  private fixes = 0;
  private check?: AgentTask['check'];
  /** `check` calls this job, and how many found nothing wrong (shown in the Ship log). */
  checks = { runs: 0, clean: 0 };

  constructor(
    readonly kind: string,
    private client: Anthropic,
    private system: string,
  ) {}

  implement(task: AgentTask): Promise<Submission> {
    // Behaviors that failed their last ship start on the stronger model.
    if (task.implement.some((t) => t.report?.length)) this.model = MODELS.escalation;
    this.check = task.check;
    if (draftsCover(task)) {
      // The conversation picks up as if the model had just given this answer, so a fix
      // round continues it like any other.
      const code = task.drafts!;
      this.messages.push({ role: 'user', content: taskMessage(task) });
      this.messages.push({ role: 'assistant', content: JSON.stringify({ behaviors: task.implement.map((t) => ({ key: t.brief.key, code: code[t.brief.key] })), notes: REUSED }) });
      return Promise.resolve({ code: Object.fromEntries(task.implement.map((t) => [t.brief.key, code[t.brief.key]])), notes: REUSED });
    }
    return this.turn(taskMessage(task));
  }

  fix(problems: string): Promise<Submission> {
    // Sonnet gets one fix round; if it's still broken, Opus continues the same conversation.
    if (++this.fixes >= 2) this.model = MODELS.escalation;
    return this.turn(`The orchestrator integrated your code into the engine and found problems:\n\n${problems}\n\nFix them and return all your behaviors again.`);
  }

  private async turn(text: string): Promise<Submission> {
    this.messages.push({ role: 'user', content: text });
    let checks = 0;
    // A turn ends with the JSON answer. Before that the agent may call `check`, up to
    // CHECKS_PER_TURN times; each call is one more request in the same conversation.
    for (let step = 0; step <= CHECKS_PER_TURN + 2; step++) {
      const msg = await this.request();
      if (msg.stop_reason === 'refusal') throw new Error(`the ${this.kind} agent declined the task${msg.stop_details?.explanation ? `: ${msg.stop_details.explanation}` : ''}`);
      if (msg.stop_reason === 'max_tokens') throw new Error(`the ${this.kind} agent ran out of output tokens`);
      if (msg.stop_reason === 'tool_use') {
        const results: Anthropic.Beta.Messages.BetaToolResultBlockParam[] = [];
        for (const b of msg.content) {
          if (b.type !== 'tool_use') continue;
          results.push({ type: 'tool_result', tool_use_id: b.id, ...(await this.runTool(b.name, b.input, checks++)) });
        }
        this.messages.push({ role: 'user', content: results });
        continue;
      }
      const answer = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      return parseSubmission(answer);
    }
    throw new Error(`the ${this.kind} agent kept checking without answering`);
  }

  private async runTool(name: string, input: unknown, n: number): Promise<{ content: string; is_error?: boolean }> {
    if (name !== 'check' || !this.check) return { content: `There is no tool called ${name}. Answer with your JSON.`, is_error: true };
    if (n >= CHECKS_PER_TURN) return { content: `No checks left this turn. Answer with your JSON now.`, is_error: true };
    const code = checkInput(input);
    if (!code) return { content: 'Invalid input: pass {"behaviors": [{"key": "<Owner.Name>", "code": "<Rust source>"}]} with at least one behavior.', is_error: true };
    try {
      const report = await this.check(code);
      this.checks.runs++;
      if (report === 'ok') this.checks.clean++;
      return { content: `${report}\n\n(${CHECKS_PER_TURN - n - 1} check${CHECKS_PER_TURN - n - 1 === 1 ? '' : 's'} left this turn)` };
    } catch (e) {
      return { content: `The check itself failed (not your code): ${e instanceof Error ? e.message : String(e)}. Answer without it.`, is_error: true };
    }
  }

  private async request(): Promise<Anthropic.Beta.Messages.BetaMessage> {
    const msg = await this.client.beta.messages
      .stream({
        model: this.model,
        max_tokens: 32000,
        // Refusals re-run on Anthropic's recommended fallback model, server-side.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'high', format: { type: 'json_schema', schema: SUBMISSION_SCHEMA } },
        system: [{ type: 'text', text: this.system, cache_control: { type: 'ephemeral' } }],
        ...(this.check ? { tools: [CHECK_TOOL] } : {}),
        messages: this.messages,
      })
      .finalMessage();
    const input = msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
    this.usage.input += input;
    this.usage.output += msg.usage.output_tokens;
    const per = (this.usageByModel[this.model] ??= { input: 0, output: 0 });
    per.input += input;
    per.output += msg.usage.output_tokens;
    // Keep the whole turn (thinking blocks included) so the next request continues it. After a
    // switch to Opus they're passed back unchanged; the API drops any the model can't read.
    this.messages.push({ role: 'assistant', content: msg.content });
    return msg;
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
    if (draftsCover(task)) return { code: Object.fromEntries(task.implement.map((t) => [t.brief.key, task.drafts![t.brief.key]])), notes: REUSED };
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

/**
 * A person instead of a model: each behavior's code comes from `<dir>/<Class.Behavior>.rs`
 * (the function and its helpers, as an agent would answer). It can't fix anything, so a
 * ship with it runs no fix rounds; what fails verification is reported as failing.
 * `npm run ship:hand -- <project file> <dir>` (scripts/ship-hand.ts).
 */
export class HandNodeAgent implements NodeAgent {
  usage = { input: 0, output: 0 };
  private task?: AgentTask;

  constructor(
    readonly kind: string,
    private read: (key: string) => string | null,
  ) {}

  async implement(task: AgentTask): Promise<Submission> {
    this.task = task;
    return this.answer();
  }

  async fix(): Promise<Submission> {
    return this.answer();
  }

  private answer(): Submission {
    const code: Record<string, string> = {};
    const missing: string[] = [];
    for (const t of this.task!.implement) {
      const src = this.read(t.brief.key);
      if (src) code[t.brief.key] = src;
      else missing.push(t.brief.key);
    }
    return { code, notes: missing.length ? `no file for ${missing.join(', ')}` : 'code by hand' };
  }
}
