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

A field changing type or going away, an event's data changing, or the class extending something else marks the behavior **Not shipped** with the reason (`field \`bounce\` changed type: float → int`), and the next ship re-implements it. Adding a field or event doesn't. Entries shipped before deps were recorded are trusted until their next ship records them. Behavior keys are shared across projects, and one project's Player may have fields another's lacks, so each project's ship records its own copy (`depsByProject`, read through `depsFor`); a project is only compared with what *it* had when the code was verified.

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

- **Model and settings:** node agents run on Claude Sonnet 5.5. Claude Opus 5.5 is the escalation: it continues a conversation after Sonnet's first fix round didn't get the code verified, and starts any job whose behaviors failed their last ship (`MODELS` in `main/governance/agent.ts`). Effort `high`, structured JSON output `{behaviors: [{key, code}], notes}`, server-side refusal fallback enabled. Ship results split tokens by model so the cost is priced per model.
- **System prompt:** stable and cached. It holds the rules, the full `api.rs`, and one example.
- **Task message:** the node brief.
- **Fix rounds:** continue the same conversation with the orchestrator's findings.
- **The `check` tool:** before answering, an agent can compile its draft: the behavior gate plus `cargo check`, with errors per behavior. Each check runs on a private copy of the engine that holds only that agent's class (`Checker` in `workspace.ts`), so it never sees another agent's work. Checks run one at a time with their own target dir (`engine/target/governance-check`), and the copy is warmed while agents write their first drafts. Up to 4 checks per turn. A check says only whether code compiles; the orchestrator's build and verification still decide whether a ship passes. Stub agents don't get it.
- **Isolation:** the conversation lives for one ship job and is then dropped, so nothing leaks between jobs or nodes.

`StubNodeAgent` keeps previous code, or writes a no-op that compiles. It's for tests and for trying the pipeline without a model: start the editor with `AKIMBO_AGENT=stub`.

## Integration and verification

1. **Staging.** The engine is copied to a temp dir. Agent code goes into `crates/behaviors/src/nodes/<node>/<fn>.rs`, below a generated header that holds the contract as comments.
2. **Generated signatures.** The orchestrator generates every node's `mod.rs`, with each `ship!(…)` signature taken from the contract, plus `nodes/mod.rs`. Agents never write signatures, so code can't claim a contract it wasn't given (ENGINE.md, "Loading").
3. **Build.** `cargo build --message-format=json`. Each compile error is attributed by file to the one behavior and agent that owns it.
4. **Verify.** The `verify` example loads every stage and plays input scripts built from the stage's own Keyboard bindings, each from a fresh load: idle, each input held while the others are tapped, each input tapped alone, and two seeded mashes of everything. It reports load diagnostics, scope faults, panics and checkpoint breaks, all by behavior, plus the implemented behaviors no script made run (`unexercised`). Two more passes reach code the scripts can't, using only the scene's own forms, triggers and conditions: code on a **form** (a subclass a node wraps into, like FirePlayer) is played with the node starting wrapped as that form (the taps and a mash); and code still unreached that runs **on an event** is sent that event directly (`Engine::send`), with data built from the simple comparisons in its `only if` (`event.power is "FireFlower"` → `{power: "FireFlower"}`), then played for 3 s. Those runs show in reports as `as FirePlayer: tap attack` and `send PoweredUp`, and the behaviors reached only by a send are listed (`provoked`) and logged. Touch triggers and conditions on the sender's class aren't provoked yet. Ship marks those **never ran**: they compiled, but nothing tested them. Verification runs a native debug build, where the kernel catches a panic as a local fault. The shipped wasm is built with `panic = "abort"`, so there a panic would stop the engine; that is why code that panics in verification never ships (step 6).
5. **Fix rounds** (up to 2). Problems go back only to the agents that own them; other agents' work is untouched.
6. **Out of rounds: failing code never ships.** A behavior that still doesn't compile, faults, breaks a checkpoint or has a contract problem is dropped from the stage. If the lock has a verified version of it whose file is intact, that version is restored (file and `mod.rs` row) and keeps running; otherwise nothing runs for it. Either way the lock records the try as `attempt: {hash, report, at}` next to the entry it kept, and the editor shows the behavior as **Failing** with that report and whether the last verified version still runs.
   Problems the code can't fix go to the developer, not to an agent: a load error about the contract or stage (a trigger condition that doesn't evaluate, a rule on a field that isn't a number) or a checkpoint that can't be evaluated is reported as `contract problem, fix it in the editor` and gets no fix round. The Ship panel also refuses to start while any contract has an error, and lists them.
7. **Drafts survive a stopped ship.** Each agent answer is saved as it arrives (`engine/target/ship-drafts/<key>.json`, with its contract hash; `main/governance/drafts.ts`). If the ship stops before verification (a stage that won't load, a toolchain error), the next ship for the same contract starts from the draft: when every behavior of a node has one, its agent answers with them without calling the model, and its conversation is seeded with them, so fix rounds continue normally. A draft is deleted once a ship has verified it.
8. **Commit.** If anything changed, the staged `nodes/` replaces the real one. The dev server rebuilds the wasm, and the editor swaps the running engine without reloading, so the project and editor state survive.

## Lockfile (`engine/akimbo.lock.json`)

One entry per behavior:

```json
"Slime.Hop": { "hash": "…", "status": "verified", "file": "engine/crates/behaviors/src/nodes/slime/slime_hop.rs",
               "shippedAt": "…", "by": "claude", "report": [], "code": "…" }
```

`code` is the FNV-1a hash of the implementation file Ship verified. `by` is `hand` when the file was edited outside Ship and then passed verification, or shipped with `npm run ship:hand`.

`projects` lists the projects (ids) that ship the behavior. The behaviors crate is shared by every project, so a ship sends its project's id (`ShipRequest.project`) and only retires behaviors that project owned: a behavior another project also ships stays, with its generated row carried over (`ownedElsewhere` in `shared/governance.ts`). An entry without `projects` (an older lock) belongs to whichever project ships next. One limit remains: a behavior key (`Player.Jump`) is one implementation for every project, so two projects that give it different contracts take turns re-shipping it.

The ship request's `clips` include the project's own Art Studio clips as well as the built-in ones, so `animation is in clips` verifies headlessly for project art.

The editor's status badges are derived from it. A behavior shows **Verified** only if the lockfile says so *for its current contract hash*. Edit the contract and it shows **Not shipped** until the next ship. The engine has the last word: if it reports `stale`, `outdated` or `unverified` for a behavior, the badge shows that instead (`engine/findings.ts`).

## Invariants

The editor and the engine must never disagree about what a behavior is allowed to do, or about which code is running. Four links, each checked mechanically:

| # | Link | Invariant | Enforced by |
|---|---|---|---|
| 1 | Contract → kernel | Every **rule** (what it can touch, when it can run, which values it can set, how much work it can do, and a trigger's `only if` condition) is enforced by the kernel from the editor's contract, never by trusting agent code. Event data is checked against what the event declares. The code can't widen a boundary, and a rule edit takes effect without a ship. | Runtime scope faults, clamps, cooldowns and the op counter (`kernel/sim.rs`, `api.rs`). `RULE_ENFORCEMENT` in `engine/scene.ts` lists each rule type, and `test/invariants.test.ts` fails if the editor offers a rule type the kernel doesn't enforce. |
| 2 | Contract → compiled code | Code runs only if it was shipped for the same contract shape: trigger, reads, writes, emits. If anything else in the contract changed, or something the code relies on (field types, event data, class chain), it's flagged. | Each `ship!` row carries the signature and the contract hash. Load check `stale` (error, behavior off) or `outdated` (warning, still runs under the current rules). Dependencies: the lock's `deps`, compared by the plan and the badges (`depsChanges` in `shared/governance.ts`). |
| 3 | Lockfile → source | The file in the crate is the one Ship verified. | The lock's `code` hash. Ship's plan notices files edited outside Ship and re-verifies them (`by: "hand"`). `cargo test` (`compiled_code_matches_the_lockfile`) fails on any drift. |
| 4 | Source → running engine | The engine runs exactly the code the lock vouches for. | `ship!` hashes each file at compile time (`include_bytes!` + `fnv64`). The editor sends the lock's `code` for verified contracts, and load check `unverified` flags a mismatch, e.g. a hand edit, or a wasm that wasn't rebuilt. |

Two more guarantees sit under all four links:

- **The gate: agent code can act only through the API.** Behavior files are native Rust, so the kernel's runtime checks only see what code does through `Ctx`, `Me` and `Out`. `crates/behaviors/build.rs` runs the gate (`src/gate.rs`) on every agent file before every build (Ship, `cargo test`, the wasm, CI), and the crate is `#![forbid(unsafe_code)]`. A file may use only `akimbo_kernel::api`: no `unsafe`, `static`, `std`/`core`, `extern`, attributes, raw pointers or macros beyond `format!`/`vec!`/`matches!`; and its work is bounded (no `loop`, `while`, recursion or function values; ranges have literal ends at most 1024 apart; loops, closures and ranges nest at most 2 deep, counting through calls to the file's own functions; no `flat_map`/`flatten`; no `impl Trait for Type`, since an `Iterator`, `Drop` or operator impl runs code the other checks can't follow). So a behavior has no global state, no I/O or clock, and no hidden inputs or outputs. Gate errors go back to the agent like compile errors.
- **Checkpoints hold in play, not just in verification.** Each delta is checked against its behavior's `always` checkpoints before it lands: a change that would break one that holds is undone whole and reported (one ongoing fault while it keeps trying).

The kernel also counts every API call as an op, replaces NaN and infinity in anything a behavior proposes, rejects a write whose type doesn't match the field (or a non-number into a field a rule bounds), and sweeps collisions so no speed passes through a wall. `crates/behaviors/tests/adversarial.rs` attacks each guarantee; CI fails if one breaks.

What the gate doesn't bound: memory a behavior builds from bounded loops (repeated doubling of a string, say), and integer overflow, which panics in native verification but wraps in the wasm build. Neither reaches outside the API. A panic that verification sees keeps the code from shipping; one that only a path verification never took can reach would stop the wasm engine (`panic = "abort"`), which is why `unexercised` behaviors are flagged.

Rules are the only part of a contract the engine enforces. Checkpoints are checked live and gate a ship: a broken one sends the code back to its agent. Goals and intent guide the agent but aren't enforced. Goals aren't scored yet (SCRIPT.md, step 4).

Generated files (`nodes/mod.rs`, each node's `mod.rs`) say "do not edit". A hand edit to a signature shows up as `stale` at load, and the next ship regenerates the file. After changing the fingerprint format, `npm run reseal` regenerates them for the reference behaviors. Behaviors the lock vouches for that aren't in the sample project (shipped from a developer's own project) keep their existing rows and stay in the index; reseal warns about any it can't carry over.

## Installed app

`npm run dist` packages the editor with the engine source in its Resources. Ship then works like this (`src/main/governance/engineHome.ts`, `toolchain.ts`):

- **A writable engine.** The bundle is read-only (and signed), so on first launch the app copies the engine to `<userData>/engine` and Ship works there. The copy is stamped with the app version. When an update brings a new bundle, the app starts from a fresh copy of it and carries the user's shipped code back in: every lock entry whose code or contract differs from the bundle's (or that the bundle doesn't have), with its file and its row in the class's generated `mod.rs`. The module index is regenerated and the build cache kept. `AKIMBO_ENGINE` overrides all of this.
- **Offline crates.** `npm run vendor` (part of `dist`) copies the engine's dependencies into `engine/vendor`. The app's copy gets a `.cargo/config.toml` pointing cargo there, so builds never use the network.
- **Rust.** Found in this order: `AKIMBO_CARGO`, Akimbo's own copy (`<userData>/toolchain`, or `AKIMBO_TOOLCHAIN_HOME`), the user's rustup (`~/.cargo/bin`, checked by name because apps started from the Dock don't get the shell's PATH), then PATH. Without one, the Ship panel offers **Set up Rust**. It downloads the official `rustup-init` from static.rust-lang.org, checks it against its published SHA-256, and installs the pinned `RUST_VERSION` with the wasm target into Akimbo's folder (about 600 MB on disk; nothing on the system or in the shell profile changes). Native builds also need a linker: Apple's Command Line Tools on macOS (the panel opens Apple's installer), a C compiler on Linux. Windows uses the GNU toolchain, which brings its own. Ship stays disabled until all of it is there.
- **The engine the editor runs.** In dev the file watcher rebuilds the wasm after a ship. The installed app has none, so after a ship that changed the lock it builds the wasm itself (`Workspace.buildWasm`, about 5 s warm), stores it as `<userData>/engine/akimbo.wasm`, and the editor swaps it in place (`gov:engineBuilt`). The editor loads that build at startup (`gov:wasm`), and falls back to the bundled one if it can't. A fresh copy after an update has no build yet: when code was carried over, the app rebuilds it in the background.

- **App updates** replace the bundle, not the engine copy: the next launch merges as above. Releases and the update feed are in `editor/README.md`.

## Running it

- **With Claude:** start `npm run dev` and press **Ship**. The first time, the panel asks for a Claude API key. It checks the key with Anthropic, then saves it to `~/.config/akimbo/credentials.json` (mode 600), on your computer only and never in the project or this repo. `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` in the environment, or an `ant auth login` profile, also work. The environment wins over the saved key (`src/main/governance/credentials.ts`). The panel shows the plan (agents, ops, cross-node links), then each agent's progress, then results with token counts.
- **Without a model:** `AKIMBO_AGENT=stub npm run dev`.
- **With your own code:** `npm run ship:hand -- <project.akimbo.json> <dir>` runs the same pipeline (stage, build, gate, kernel checks, simulation, commit, lock), with each behavior's code read from `<dir>/<Class.Behavior>.rs` instead of an agent's answer (`HandNodeAgent`, `scripts/ship-hand.ts`). It runs no fix rounds; what fails is reported failing. Then `npm run engine` rebuilds the editor's wasm.
- **Tests:** `npm run test:governance` drives the orchestrator end to end, with scripted stub agents and real cargo builds against a temp copy of the engine. `npm run test:claude` does the same with real Claude agents: it creates a new class with rules and a checkpoint, places it in a stage, and ships it. It costs API credits, takes a few minutes, and is skipped without credentials.

## Not in this version

- Goals aren't scored yet: verification uses checkpoints, faults and builds (SCRIPT.md roadmap, step 4).
- One ship at a time; no cancellation.
