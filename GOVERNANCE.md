# Governance: from node changes to engine code

Governance is how what you edit in the editor becomes Rust the engine runs. One **orchestrator** plans and integrates; one **node agent** per node class writes code. Agents never see each other: everything they share goes through the orchestrator.

```
Editor (renderer)                  Orchestrator (Electron main)                       Engine
─────────────────                  ────────────────────────────                       ──────
nodes + contracts ──ShipRequest──▶ plan     diff contract hashes vs akimbo.lock.json
  one NodeBrief per class:         map      cross-node links per agent
  fields, contracts as             dispatch one NodeAgent per node with work ──▶ Claude
  Akimbo Script, signatures,       integrate write files into a staging copy,
  contract hashes                           generate signatures, cargo build
                                            compile errors ──▶ the owning agent (fix round)
                                   verify   play every stage headlessly
                                            faults, checkpoint breaks ──▶ owning agent
                                   commit   staged nodes/ → crates/behaviors ───────▶ dev server rebuilds
                                            akimbo.lock.json updated                  wasm; editor swaps
◀── progress events, results ──────                                                   engines in place
badges = lockfile × current hash
```

Code: `editor/src/main/governance/` (orchestrator, agents, workspace, codegen), `editor/src/shared/governance.ts` (types), `editor/src/renderer/src/governance/` (briefs, hook) and `components/ShipPanel.tsx`.

## Plan

For each behavior, the orchestrator compares the hash of its contract, and what its code relies on, with the lockfile entry:

| Op | When |
|---|---|
| `implement` | never shipped, or its file is missing |
| `reimplement` | the contract changed since it was shipped, or something its code relies on did (below). The agent gets the old code and the reason |
| `retry` | the last ship wasn't verified (the agent gets the old code and report) |
| `keep` | up to date: no agent |
| `move` | its class was renamed: the verified code under the old name (same behavior name, same contract) moves over, with the function renamed. No agent; it's built and verified like everything else |
| `retire` | in the lockfile but no longer in the project: removed |

A node gets an agent only if it has work. The hash covers the trigger, intent, rules, checkpoints and goals, but not field defaults: tuning numbers never costs an agent run.

**Dependencies.** Code also relies on things outside its contract. Each lock entry records them (`deps`, from `depsOf` in `governance/brief.ts`):

- its class chain (`Slime → Enemy → Body → Node2D`);
- the type of every field the code can reach: its class's, and those of classes it reads or touches (`Slime.health`);
- the data of every event it runs on or sends (`amount:number, kind:text`).

A field changing type or going away, an event's data changing, or the class extending something else marks the behavior **Not shipped** with the reason (`field \`bounce\` changed type: float → int`), and the next ship re-implements it. Adding a field or event doesn't. Entries shipped before deps were recorded are trusted until their next ship records them.

**Renaming a class** renames it everywhere it's named: subclasses, defaults, instances, node-reference fields, and other classes' contracts (`runs on touch Slime`, `reads Slime`, `touching Slime`). Intents are prose and stay as written, so the class's own contract hashes don't change and its code is moved, not rewritten.

## Mapping across nodes

Each agent sees only its own node: its fields, its contracts, and the behavior API. The orchestrator adds the cross-node facts it needs, computed from every node's contracts:

- **Events in:** who emits the event it runs on (`Player.Hurt runs when Damaged arrives, emitted by Enemy.Contact`).
- **Events out:** who handles what it emits, or that nothing does yet.
- **Touches:** the class it touches and that class's fields.
- **Reads:** classes it reads through `ctx.nearest` (with their fields) and reference fields like `follow`.
- **Inheritance:** what it inherits from its parent class, and which agent owns those behaviors.

## Agents

`ClaudeNodeAgent`:

- **Model and settings:** Claude Opus 5.5, effort `high`, structured JSON output `{behaviors: [{key, code}], notes}`, server-side refusal fallback enabled.
- **System prompt:** stable and cached. It holds the rules, the full `api.rs`, and one example.
- **Task message:** the node brief.
- **Fix rounds:** continue the same conversation with the orchestrator's findings.
- **Isolation:** the conversation lives for one ship job and is then dropped, so nothing leaks between jobs or nodes.

`StubNodeAgent` keeps previous code, or writes a no-op that compiles. It's for tests and for trying the pipeline without a model: start the editor with `AKIMBO_AGENT=stub`.

## Integration and verification

1. **Staging.** The engine is copied to a temp dir. Agent code goes into `crates/behaviors/src/nodes/<node>/<fn>.rs`, below a generated header that holds the contract as comments.
2. **Generated signatures.** The orchestrator generates every node's `mod.rs`, with each `ship!(…)` signature taken from the contract, plus `nodes/mod.rs`. Agents never write signatures, so code can't claim a contract it wasn't given (ENGINE.md, "Loading").
3. **Build.** `cargo build --message-format=json`. Each compile error is attributed by file to the one behavior and agent that owns it.
4. **Verify.** The `verify` example loads every stage and plays fixed input scripts from a fresh load each time (idle, run right, run left, back and forth). It reports load diagnostics, scope faults, panics (caught by the kernel as local faults) and checkpoint breaks, all by behavior.
5. **Fix rounds** (up to 2). Problems go back only to the agents that own them; other agents' work is untouched.
6. **Out of rounds.** Code that still doesn't compile is dropped, so the rest ships. Code that compiles but faults ships as *failing*, with its report.
7. **Commit.** If anything changed, the staged `nodes/` replaces the real one. The dev server rebuilds the wasm, and the editor swaps the running engine without reloading, so the project and editor state survive.

## Lockfile (`engine/akimbo.lock.json`)

One entry per behavior:

```json
"Slime.Hop": { "hash": "…", "status": "verified", "file": "engine/crates/behaviors/src/nodes/slime/slime_hop.rs",
               "shippedAt": "…", "by": "claude", "report": [], "code": "…" }
```

`code` is the FNV-1a hash of the implementation file Ship verified. `by` is `hand` when the file was edited outside Ship and then passed verification.

The editor's status badges are derived from it. A behavior shows **Verified** only if the lockfile says so *for its current contract hash*. Edit the contract and it shows **Not shipped** until the next ship. The engine has the last word: if it reports `stale`, `outdated` or `unverified` for a behavior, the badge shows that instead (`engine/findings.ts`).

## Invariants

The editor and the engine must never disagree about what a behavior is allowed to do, or about which code is running. Four links, each checked mechanically:

| # | Link | Invariant | Enforced by |
|---|---|---|---|
| 1 | Contract → kernel | Every **rule** (reads, writes, emits, clamp, cooldown, budget, and a trigger's `only if` condition) is enforced by the kernel from the editor's contract, never by trusting agent code. Event data is checked against what the event declares. The code can't widen a boundary, and a rule edit takes effect without a ship. | Runtime scope faults, clamps, cooldowns and the op counter (`kernel/sim.rs`, `api.rs`). `RULE_ENFORCEMENT` in `engine/scene.ts` lists each rule type, and `test/invariants.test.ts` fails if the editor offers a rule type the kernel doesn't enforce. |
| 2 | Contract → compiled code | Code runs only if it was shipped for the same contract shape: trigger, reads, writes, emits. If anything else in the contract changed, or something the code relies on (field types, event data, class chain), it's flagged. | Each `ship!` row carries the signature and the contract hash. Load check `stale` (error, behavior off) or `outdated` (warning, still runs under the current rules). Dependencies: the lock's `deps`, compared by the plan and the badges (`depsChanges` in `shared/governance.ts`). |
| 3 | Lockfile → source | The file in the crate is the one Ship verified. | The lock's `code` hash. Ship's plan notices files edited outside Ship and re-verifies them (`by: "hand"`). `cargo test` (`compiled_code_matches_the_lockfile`) fails on any drift. |
| 4 | Source → running engine | The engine runs exactly the code the lock vouches for. | `ship!` hashes each file at compile time (`include_bytes!` + `fnv64`). The editor sends the lock's `code` for verified contracts, and load check `unverified` flags a mismatch, e.g. a hand edit, or a wasm that wasn't rebuilt. |

Rules are the only part of a contract the engine enforces. Checkpoints are checked live and gate a ship: a broken one sends the code back to its agent. Goals and intent guide the agent but aren't enforced. Goals aren't scored yet (SCRIPT.md, step 4).

Generated files (`nodes/mod.rs`, each node's `mod.rs`) say "do not edit". A hand edit to a signature shows up as `stale` at load, and the next ship regenerates the file. After changing the fingerprint format, `npm run reseal` regenerates them for the reference behaviors.

## Running it

- **With Claude:** start `npm run dev` and press **Ship**. The first time, the panel asks for a Claude API key. It checks the key with Anthropic, then saves it to `~/.config/akimbo/credentials.json` (mode 600), on your computer only and never in the project or this repo. `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` in the environment, or an `ant auth login` profile, also work. The environment wins over the saved key (`src/main/governance/credentials.ts`). The panel shows the plan (agents, ops, cross-node links), then each agent's progress, then results with token counts.
- **Without a model:** `AKIMBO_AGENT=stub npm run dev`.
- **Tests:** `npm run test:governance` drives the orchestrator end to end, with scripted stub agents and real cargo builds against a temp copy of the engine. `npm run test:claude` does the same with real Claude agents: it creates a new class with rules and a checkpoint, places it in a stage, and ships it. It costs API credits, takes a few minutes, and is skipped without credentials.

## Not in this version

- Goals aren't scored yet: verification uses checkpoints, faults and builds (SCRIPT.md roadmap, step 4).
- One ship at a time; no cancellation.
