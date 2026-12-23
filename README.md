<p align="center">
  <img src="editor/build/icon.png" width="88" alt="">
</p>
<h1 align="center">Akimbo</h1>
<p align="center">
  A desktop editor and Rust engine for building 2D platformers.<br>
  Paint a level, tune the jump, and play it in the same window.
</p>
<p align="center">
  <a href="#install">Install</a> ·
  <a href="#your-first-edit">First edit</a> ·
  <a href="docs/README.md">Manual</a> ·
  <a href="#technical-overview">Technical overview</a> ·
  <a href="#development">Development</a>
</p>

![Meadow Run in Akimbo, with the Player selected and its movement and jump settings open in the Inspector](docs/images/editor.png)

Akimbo starts with **Meadow Run**, a playable sample with two stages. Build on it with tile brushes, animated sprites, enemies, and power-ups. The editor runs the Rust engine through WebAssembly, so you can step through the game one tick at a time.

For custom mechanics, describe a behavior in a **contract**. Akimbo can ask Claude to implement it in Rust, then compile and test it in simulation. **No API key is needed to edit or play the sample.**

## Install

**[Download Akimbo v0.1.0](https://github.com/evanli135/Akimbo/releases/tag/v0.1.0)** · [All releases](https://github.com/evanli135/Akimbo/releases)

| Platform | Download | Install |
| --- | --- | --- |
| macOS · Apple silicon | [Disk image](https://github.com/evanli135/Akimbo/releases/download/v0.1.0/Akimbo-0.1.0-arm64.dmg) | Open the DMG and drag Akimbo into Applications. |
| Windows · x64 | [Installer](https://github.com/evanli135/Akimbo/releases/download/v0.1.0/Akimbo-0.1.0-x64.exe) | Run the installer, then open Akimbo from Start. |
| Linux · x64 | [AppImage](https://github.com/evanli135/Akimbo/releases/download/v0.1.0/Akimbo-0.1.0-x86_64.AppImage) | Mark the file executable in Properties, then open it. |

Windows and Linux builds are unsigned. The Mac app has an ad hoc signature for integrity only, without Developer ID signing or notarization. Your system may warn about an unverified publisher or block launch. The packaged editor includes the engine for editing and play. Building new Rust behaviors requires a Rust toolchain.

### Run from source

Install [Git](https://git-scm.com/downloads), [Node.js 22](https://nodejs.org/en/download) with npm, and [stable Rust](https://rustup.rs/) with Cargo. Follow the Rust installer’s instructions for native build tools, then open a new terminal.

```sh
git clone https://github.com/evanli135/Akimbo.git
cd Akimbo/editor
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

The first launch compiles the engine and opens the desktop editor. On later launches, run `npm run dev` from `editor/`. If Cargo reports that it can't find the `core` crate, run the target installation command again with the active Rust toolchain.

## Your first edit

1. Press **Play** in the top bar. Use **←** and **→** to move and **Space** to jump. Try reaching the coins on the raised platform.
2. Press **Stop**, then select **Player** in the scene tree.
3. In **Inspector → Traits → Jump**, increase **Jump Height** from 3.5 to 5 tiles.
4. Press **Play** and try the same jump. Pause in midair and use **Step one tick** to see where the player starts falling.

Akimbo saves edits automatically. To experiment on a copy, click the project name and choose **Duplicate project**. **File → Export Project…** saves a shareable `.akimbo` project. **File → Open…** imports it as a new copy.

| Try next | Where to start |
| --- | --- |
| Build a platform | Press **B** to paint tiles, then **Q** to select. [Viewport tools](docs/editor.md#viewport-tools) |
| Animate a character | Open **New art…** in a sprite picker. [Animation](docs/animation.md) |
| Add a power-up | Open **Guide** with **F1** and try a finished example. [Power Lab](docs/power-lab.md) |
| Inspect a class | Right-click the class and choose **Open in Docs**. [Class browser](docs/browser.md) |

## Custom behaviors

Select **Player → Behaviors** to explore how movement works. A contract describes when a behavior runs, which state it can read or change, and what must hold afterward. For example, a jump can change vertical velocity while leaving horizontal movement alone.

**Ship** builds behavior code for the editor. It compiles the Rust, runs headless scenarios, and reports failures or behaviors the scenarios never exercised. Review the results and playtest your changes. To share a project, use **Export Project…**.

Claude generation uses paid API calls. Enter a key when prompted by **Ship** or set `ANTHROPIC_API_KEY` before starting the editor. Keep keys out of project files and source control.

[Behavior contracts](docs/behaviors.md) · [Akimbo Script](SCRIPT.md) · [How Ship works](docs/governance.md)

## TECHNICAL OVERVIEW

Changing **Jump Height** and rewriting **Jump** take different paths through Akimbo. The first changes a number in the scene. The second changes a contract that can require a new Rust implementation. Both paths meet when the kernel loads a stage.

```mermaid
flowchart LR
  A[Project] --> B[Resolved scene JSON]
  A --> C[Contracts and class briefs]
  C --> D[Ship]
  D --> E[Staged Rust behaviors]
  E --> F[Native verifier]
  B --> F
  F -->|Accepted code| G[Kernel and behaviors in Wasm]
  B --> G
  G --> H[RGBA frame and state snapshot]
```

The diagram shows the build path alongside playback. The packaged editor already includes a WebAssembly build. Editing a stage or playing existing behaviors requires no agent calls.

### Node system

A **class** defines what a node can do. An **instance** places it in a stage. The **scene tree** organizes instances, while a separate inheritance chain determines which fields and behaviors each instance gets.

| Question | How Akimbo resolves it |
| --- | --- |
| Where does a field value come from? | An instance override wins, followed by the nearest class default up the inheritance chain, then the field declaration's default. |
| Which behavior runs? | The editor walks from base class to subclass, replacing behaviors by name and removing disabled ones. Drafts stay out of the running scene. An inherited implementation keeps its declaring class's key. |
| Does a child follow its parent? | Parenting alone doesn't compose transforms. Some relationships have specific meaning. A visible Sprite child can supply its parent's image and offset. An Inventory child stores possessions. |
| How do nodes refer to each other? | A reference field stores an ID. A Camera can follow a Player without being its child. The editor resolves references against the stage when building the scene. |

The [scene builder](editor/src/renderer/src/engine/scene.ts) expands these decisions into JSON. It encodes vectors as pairs, tags list values to distinguish them from vectors, and attaches the effective behavior specifications. The [Rust scene loader](engine/crates/kernel/src/scene.rs) turns that data into runtime entities. Project globals such as Keyboard and Game are shared across stages.

[Class resolution](editor/src/renderer/src/model/kinds.ts) · [Scene tree](docs/scene-tree.md) · [Temporary forms](docs/forms.md)

### Domain-specific language

**Akimbo Script** expresses a behavior as a trigger, rules, checkpoints, goals, and intent. The project stores structured contract data. The Inspector edits that data, and its read-only Script view prints the class. The sentence parser also powers text entry when adding rules and checks.

The sample project's `Player.Jump` contract ties the editor to a specific [Rust implementation](engine/crates/behaviors/src/nodes/player/player_jump.rs).

```text
behavior Player.Jump
  runs every tick
  reads Keyboard.jump
  writes velocity.y
  always velocity.y is at least -20
  goal in jump_once: jumps between 3 and 4 tiles high
  goal in jump_once: stays airborne between 0.5 s and 0.8 s, weight 0.5
  intent: Variable-height jump; release early to cut it short. Honour coyote_time after leaving a ledge and jump_buffer before landing.
```

- **Trigger and scope.** The kernel considers Jump each tick. It can read the jump input and propose a change to vertical velocity. Player.Move can own the horizontal component independently.
- **Condition.** The [expression parser](editor/src/renderer/src/model/script/expr.ts) turns the checkpoint into a greater-than-or-equal comparison between a field path and a numeric literal. The [Rust evaluator](engine/crates/kernel/src/expr.rs) evaluates that tree against runtime state.
- **Intent and goals.** The Rust function implements input buffering, a grace period after leaving a ledge, and a shorter hop on early release. The goals describe desired outcomes. The current verifier **doesn't score goals**, including goals marked required.

The distinction matters when tuning the sample. Raising Jump Height to 5 changes the launch speed without editing the 3–4 tile goal. The checkpoint still applies. A proposed vertical velocity of −21 would violate a previously satisfied lower bound of −20, so the kernel would reject that change.

[Grammar](SCRIPT.md) · [Contract data](editor/src/renderer/src/model/contracts.ts) · [Parser and printer](editor/src/renderer/src/model/script/contract.ts)

### Simulation and physics

The [simulation](engine/crates/kernel/src/sim.rs) advances in **1/60-second ticks**. The viewport accumulates elapsed time and runs up to five ticks per animation frame. Rendering and simulation can therefore run at different rates. Here is the order for a normal, unpaused tick.

| Phase | What happens |
| --- | --- |
| Input | Update bindings, combine current input events with queued events, then evaluate event-arrival checkpoints. |
| Behaviors | Evaluate triggers, timing rules and optional conditions against a shared snapshot. Each eligible behavior runs at most once per entity, with matching events available together. |
| Apply | Check proposals, apply rate limits and clamps, guard invariants, process field limits and handle form changes. |
| Motion | Move platforms, carry riders, integrate body velocity and resolve tile collisions. |
| Interactions | Select animation clips, advance their clocks and compute overlaps. Resolve combat, possessions, game state and expiring forms. |
| Final checks | Reapply field limits, evaluate postconditions for accepted actions, then check invariants against the finished state. |

Input can trigger a behavior immediately. An event emitted by another behavior normally reaches listeners on the next tick. Combat uses newly computed contacts in the current tick, while touch triggers read them on the next one. When Game pauses the world, eligible behaviors can still process requests such as unpausing, while physics and ordinary game time stop.

Bodies use tile units, with positive Y downward. Jump requests an upward velocity of `−√(2 × effective gravity × jump height)`. Physics then integrates the motion. The collision solver sweeps the leading edges of an axis-aligned body across tile columns first, then rows. A fast body can cross several cells in one tick and still hit an intervening wall. One-way decks catch feet descending from above, and a small corner correction can let a jump clear a ceiling edge.

[Physics](docs/physics.md) · [Combat](engine/crates/kernel/src/combat.rs) · [Tick and pause semantics](docs/game-loop.md)

### Rendering engine

Rust draws the game into an **RGBA framebuffer** in software. The base art scale is **16 pixels per tile**. The renderer transforms world coordinates through a view, so zooming the editor changes the picture without changing collision geometry.

1. Draw the sky and scenery, followed by background, solid and one-way tile layers.
2. Sort visible entities by `z_index`. Resolve the sprite, clip and frame, accounting for playback speed, tint, offset and facing. A missing clip falls back to idle, then the static sprite.
3. Draw foreground tiles, world text and finally screen-space text such as dialogue.
4. The TypeScript host calls `q_render()`, copies the framebuffer from WebAssembly memory into a reusable `ImageData` and presents it on a canvas. The host reads structured state separately through `q_snapshot()`.

[Renderer](engine/crates/kernel/src/render.rs) · [WebAssembly bridge](editor/src/renderer/src/engine/runtime.ts) · [Viewport](editor/src/renderer/src/components/Viewport.tsx)

### Behavioral gates

Every implementation uses the same Rust interface. `Ctx` provides world and input queries, `Me` exposes the current entity, and `Out` collects proposed effects. The engine checks permissions at several points.

| Gate | What it checks | Failure behavior |
| --- | --- | --- |
| Build | Cargo's build script scans behavior source files under `nodes/`, excluding generated `mod.rs` files. The source gate restricts imports, macros, loops and calls. The behavior crate forbids unsafe Rust. | A rejected file fails the build. |
| Scene load | The kernel looks up `Class.Behavior`, compares the trigger signature and read, write and emit sets, then checks fields, competing writers and rule bounds. | A missing or stale implementation cannot run. A changed contract hash with a compatible signature can produce an `outdated` warning. A code hash mismatch can produce `unverified`. |
| Invocation | The API checks scoped access, permitted effects and any declared operation budget. | A scope or budget fault discards the proposal. A numeric rate rule limits the change before a range rule clamps the value. |
| Checkpoints | Event checks observe arrival state. An `always` condition that holds before a behavior's writes guards those writes. Postconditions observe the end of the tick. | Breaking that guard restores the entity before events or spawns are committed. End-of-tick failures report faults without rewinding the entire simulation. |

> **Version note** · In v0.1.0 a blocked change can still trigger an extra `after running` fault. The current source schedules that check only for accepted actions.

The source gate limits literal ranges to 1,024 steps and nesting to two levels. The operation counter measures instrumented API work. Neither provides a wall-clock bound or an operating-system sandbox. Behavior code compiles into the native verifier, so generated Rust still deserves review.

[Source gate](engine/crates/behaviors/src/gate.rs) · [Behavior API](engine/crates/kernel/src/api.rs) · [Load checks](engine/crates/kernel/src/check.rs) · [Adversarial tests](engine/crates/behaviors/tests/adversarial.rs)

### Agentic governance

**Ship** coordinates code generation and verification in Electron's main process. The agent proposes source changes. The build and simulation decide which implementations the editor can retain.

1. **Plan.** Compare behavior keys, contract hashes, dependencies and existing source with the [lockfile](engine/akimbo.lock.json). Reuse unchanged work and identify additions, revisions, retries, moves and retirements.
2. **Generate.** Group work by owning class. A class agent receives a brief and writes behavior functions in a staging workspace. The orchestrator generates module indexes and signature entries.
3. **Compile and repair.** Build the staged code natively. Route attributable diagnostics to the owning agent. Compilation and simulation share a default allowance of two repair rounds. A build failure outside agent-owned code can stop the operation before commit.
4. **Exercise each stage.** The verifier runs three seconds idle, six seconds holding each bound input while tapping others, three seconds tapping each input alone, and two ten-second sequences with fixed seeds. It can also start nodes in alternate forms or inject events to reach missed behaviors.
5. **Retain and record.** When a replacement fails, Ship can restore matching previously verified source and record the failed attempt. Without a usable fallback the behavior stays unimplemented. The lockfile tracks source and contract hashes, dependencies, project ownership and reports. The editor can load a rebuilt WebAssembly engine.

**What verified means.** The build and the checks that ran passed. A behavior may compile without any scenario triggering it. Ship reports missed coverage and distinguishes injected events from ordinary play. These tests cannot establish that every input sequence works, that a player can reach an injected event, or that a jump feels right.

[Orchestrator](editor/src/main/governance/orchestrator.ts) · [Native verifier](engine/crates/behaviors/examples/verify.rs) · [Ship workflow](docs/governance.md)

## Development

The [Electron and React editor](editor/) hosts the viewport and project tools. The [Rust workspace](engine/) builds both the WebAssembly runtime and the native simulator.

| Directory | Command | Purpose |
| --- | --- | --- |
| `editor/` | `npm run typecheck` | Check TypeScript |
| `editor/` | `npm test` | Run editor tests |
| `editor/` | `npm run build` | Build the engine and desktop editor |
| `editor/` | `npm run smoke` | Launch the build in a temporary profile and test playback |
| `engine/` | `cargo test --workspace --locked` | Run Rust tests |

See the [desktop build guide](editor/README.md) for packaging and updates, or the [engine reference](ENGINE.md) for runtime internals.
