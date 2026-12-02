# Contracts

The contract set is the source of truth in Akimbo. This document defines it and logs the design decisions behind it.

## The unit: actions

A contract governs an **action** — one unit of behavior on a node kind. An action has:

- **trigger** — when it runs: `tick`, `on <Event>`, `on touch <Kind>`, `on enter stage`
- **intent** *(optional)* — a natural-language description that guides the agent so the contract doesn't have to over-specify
- **contract** — rules, checks, goals
- **body** — Rust shipped by an agent (generated artifact, never hand-edited)

Actions never call each other. They communicate only through **state deltas** and **events**.

```
action Player.Move on tick {
  intent "Run left/right from input; accelerate and decelerate smoothly"
  rule  reads Input, self
  rule  writes self.velocity
  rule  clamp velocity.x -self.max_speed..self.max_speed
  goal  time_to_max_speed() in 0.2..0.4s @ run_right
}
```

## Fields

Nodes have one kind of thing: **fields**. The inspector sets every field's starting value. Whether a field can change at runtime follows from the scope rules:

- A field that some action `writes` is **state**, owned by that action (single writer, D1). The inspector value is its initial value.
- A field that no action writes is **config**, and is effectively constant at runtime. Actions see it through `reads` like anything else.

The editor labels fields automatically ("Config" or "State · owned by Player.Move"). A node kind can mark a field `const` to forbid any action from claiming it.

## Expressions

The expression language is the pure, side-effect-free subset of the scripting language. It is used in checks, bounds, goal targets and `where` clauses: field access, arithmetic, comparisons, `&& || !`, ranges (`a..b`) and kernel predicates (`solid`, `grounded`, `touching`). It has no loops, assignment or user-defined functions, so it is always decidable, deterministic and cheap to evaluate in simulation.

## The three kinds

| Kind | Meaning | Enforced by | When |
|---|---|---|---|
| **Rule** | Boundary — *impossible* to break | Engine: generated types, runtime clamps | Compile / apply time |
| **Check** | Checkpoint — *must hold* | Verifier: assertions in simulation | Each tick / on events |
| **Goal** | Objective — *aim for* | Verifier: scored scenario runs | Ship time |

### Rules
| Subtype | Example | Enforced by |
|---|---|---|
| Scope | `reads Input, Tiles` · `writes self.velocity` · `emits Collected` | Generated Rust signature |
| Bounds | `clamp velocity.x -6..6` | Runtime, when applying the delta |
| Budget | `max_ops 10_000` · `no_alloc` | Lint + sim step counter |

### Checks
Boolean predicates over state at a moment. Failure is a hard reject.
- When: `always` (post-tick), `on <Event>`, `after <Action>`
- Snapshots only — temporal properties belong in goals.

### Goals
`goal <measure>(args) <target> [@ scenario] [required | weight N]`
- Measures come from the registry and return a number; the target maps it to a 0..1 score.
- `required` goals must score 1; weighted goals sum against a pass threshold.

### Scenarios
Named input scripts on a stage that goals run against.
```
scenario jump_test @ stage1 { hold right 0..1s; press jump 0.5s }
```

## Draft IR

```json
{
  "action": "Player.Move",
  "trigger": { "kind": "tick" },
  "rules": [
    { "type": "scope", "reads": ["Input", "Tiles", "self.body"], "writes": ["self.body.velocity"], "emits": [] },
    { "type": "bound", "field": "self.body.velocity.x", "min": -6, "max": 6 }
  ],
  "checks": [
    { "when": "always", "expr": "!solid(self.position)" }
  ],
  "goals": [
    { "measure": "apex", "args": ["jump"], "target": { "in": [3, 4] }, "unit": "tiles", "scenario": "jump_once", "weight": 1.0 }
  ],
  "hash": "sha256:…"
}
```

## Decision log

### D1 — Field ownership: single writer *(for now, subject to change)*
Each state field has exactly one owning action; violations are rejected when contracts compile. Cross-cutting effects (e.g. knockback changing velocity) go through events to the owner.
- *Alternative — ordered composition:* multiple writers, deltas applied in a declared order. More flexible, harder to reason about and to assign blame.
- *Alternative — additive merge:* deltas to numeric fields sum. Simple for forces, undefined for non-numeric fields.

### D2 — Contract inheritance: yes, tighten-only
Contracts declared on a node kind apply to every instance. Instances (and sub-kinds) may only **tighten**: narrow a bound, drop a scope permission, add checks/goals — never widen.
- *Alternative — free override:* instances replace kind contracts. Flexible but breaks guarantees the kind promised.
- *Alternative — no inheritance:* every instance contracted separately. Simple but doesn't scale and hurts extensibility.

### D3 — Goal scope: action-level only
No stage-level goals. Every goal belongs to an action, so every failure has a clear owner for an agent to fix. Goals still run in scenarios with all other locked actions present, so integration is exercised implicitly.
- *Alternative — stage-level goals* ("stage1 beatable in < 30s"): strong for demos, but failures have ambiguous blame across actions.

### D4 — Scenarios: built-ins + developer-defined
Akimbo ships built-in scenarios (`idle`, `run_right`, `jump_once`, …); developers can define their own.
- *Alternative — developer-only:* more explicit, more boilerplate.
- *Alternative — agent-proposed, developer-approved:* powerful, but adds a review loop and lets agents influence their own tests.

### D5 — Intent: optional
Actions may carry a natural-language `intent`. A well-written contract alone is enough to ship; intent exists so developers don't have to over-specify. Intent guides the agent but is never verified, and acceptance always comes from the contract.
- *Alternative — required intent:* guarantees the agent always knows the purpose, but treats contracts as second-class and adds friction for precise users.
- *Alternative — no intent:* purest "contracts only" model, but forces exhaustive contracts for simple behavior.

### D6 — Fields: one concept, writability derived from scope
No separate "props" vs "state" syntax. Every field is set in the inspector; fields an action `writes` become owned state, and all others are runtime constants (config). Kinds can mark fields `const`.
- *Alternative — explicit `props` / `state` sections on every kind:* clearer up front, but adds a concept users must learn and keep in sync with scopes.

### D7 — Expression language is a subset of the scripting language
*(Revised by D12: the script became English sentences; conditions remain its expression fragment.)*
One grammar. Statements (selections, pipes, contract blocks, assignments, commands) are the full language; expressions are the pure fragment that appears inside them.
- *Alternative — a separate expression language:* simpler to implement in isolation, but users would learn two syntaxes.

### D8 — Built-in kinds ship with contracts
Player, Tilemap, Coin, Enemy and Flag come with default actions and contracts, so a playable game exists before the user writes anything (Level 0: Compose). Users tighten them via inheritance (D2).
- *Alternative — empty kinds:* everything authored from scratch. Purer, but there's nothing playable at the start and the demo is slower.

### D9 — Classes and instances
Nodes split into **classes** (logic: fields, defaults, actions and their contracts) and **instances** (deployments of a class in a stage). Instances store only the fields they override and read everything else live from their class, so changing a class default updates every instance that hasn't overridden it. Developers derive their own classes (`Slime extends Enemy`) to set new defaults. Contracts live on the class: every instance runs the same shipped code.
- *Alternative — prototype copies:* instances copy all values at creation. Simpler, but class edits stop propagating and "what logic is this running?" gets murky.
- *Alternative — per-instance contracts:* maximal flexibility, but multiplies agent work and breaks the single-shipped-artifact model. (Tighten-only instance contracts, D2, remain possible later.)

### D10 — Global nodes
Some classes are **global**: exactly one instance per project, outside every stage, readable by any action. Keyboard and Mouse ship as globals. Keyboard holds a named input map (`jump → Space, W`) and publishes events (`Keyboard.jump.pressed`); actions declare what they read (`reads Keyboard.left`) and trigger on those events. This gives contracts and scripting a concrete, typed source of input.
- *Alternative — input as a kernel built-in:* hidden, untyped, and invisible in the editor.
- *Alternative — input nodes inside each stage:* duplicated per stage and easy to get out of sync.

### D11 — Behaviors are contracts, built from registered items
Behaviors (formerly hard-coded "actions") are plain data: `{ trigger, intent, rules[], checkpoints[], goals[] }`, attached to classes and inherited by subclasses. A subclass can **override** an inherited behavior (copy and edit) or **switch it off**. Built-in behaviors (Move, Jump, Patrol…) are written in exactly the same form.
Every contract item is `{ type, params }`. Its meaning comes from a registry entry declaring typed **slots** and a **sentence template** (`clamp {field} between {min} and {max}`); each slot type maps to a registered widget. New rule/checkpoint/goal types and new field types are single registrations — the editor needs no changes.
Edits are validated live against D1 (single writer), D6 (const / kernel-owned fields), typed events (D10) and expression names. Any edit marks the behavior *Not shipped*.
- *Alternative — free-form behavior scripts:* maximally expressive, but unverifiable and contrary to "contracts, not code".
- *Alternative — fixed per-class behavior forms:* simple, but every new behavior kind would need new UI.

### D12 — Script is an English view of the IR
Akimbo Script (SCRIPT.md) is plain-English sentences, one per Inspector row. The Contract IR stays the stored form, and the script is a lossless, editable view of it: `print(IR) → text`, `parse(text) → IR`, and round-trips are tested. Sentence shapes come from each item type's registered template, so the language grows with the item registry. Conditions are stored in canonical English and parse to an `Expr` tree that the kernel evaluates.
- *Alternative — script text as the source of truth:* keeps comments and formatting, but the Inspector becomes derived from it, and the two can disagree mid-edit.
- *Alternative — the earlier pipeline/selection syntax:* more powerful, but it felt like a second programming language to learn, which is the complexity Akimbo is meant to remove.
