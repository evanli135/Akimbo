# Akimbo — TODO

Timeline: ~2 weeks, solo. Target: provable in demo and concept, not shippable.

## 1. Contract + Schemas
- [x] Define the contract set: rules, checkpoints, goals, intent (+ scenarios) — `model/contracts.ts`
- [x] Contract IR (JSON) — behaviors as `{ trigger, intent, rules, checks, goals }` of `{ type, params }` items
- [x] Item + widget registries (extensible rule/check/goal types, slot widgets, field widgets) — D11
- [x] Live validation: single writer, const/kernel fields, events, expression names
- [x] Data model schemas: Project, Stage, Node, NodeKind, Action (`editor/src/renderer/src/model/`)
- [x] Measure registry format (goal item defs) — needs simulator implementations later
- [ ] Lockfile format (contract hash → generated code + verification report)

## 2. Scripting — Shape, Style, Method, Logic
- [x] Syntax: English sentences, one per contract item, from item templates (SCRIPT.md, CONTRACTS.md D12)
- [x] Condition language: English + symbols → canonical English + `Expr` tree (`model/script/expr.ts`)
- [x] Printer + parser, IR ⇄ script round-trip tests (`npm test`), line issues with "did you mean"
- [x] Validation of condition names against node fields (parser-based)
- [x] Kernel evaluator for `Expr` (clamps + checkpoints); checkpoints verified live in Play (ENGINE.md)
- [ ] Scenarios as scripts + measures + `q_verify`; real ship badges
- [ ] Script tab per behavior + query console
- [ ] Governance commands (`status`, `ship`, etc.)

## 3. User's Visual Interface
- [x] Editor shell (Electron + React/Vite, `editor/`)
- [x] View: canvas running the WASM engine, pan/zoom, click-select, play/pause/step/stop, HUD, engine report
- [x] Type-or-pick everywhere: fuzzy Combobox (VS Code-style) replaces dropdowns; condition autocomplete; typed sentences add contract items; type-to-filter add menus
- [ ] Tile painting + drag-to-place nodes/sprites
- [x] Node tree + inspector (traits editable, ownership badges, actions tab)
- [x] Class vs instance: Scene/Classes toggle, custom classes, live class defaults, instance overrides (CONTRACTS.md D9)
- [x] Global nodes: Keyboard (input map + events), Mouse (CONTRACTS.md D10)
- [ ] Script console
- [x] Stage switcher
- [ ] Ship/status panel (per-action contract results)

## 4. Rust Kernel, Game Logic
- [x] Engine interface designed (ENGINE.md): behavior API + host API
- [x] Reference implementations of built-in behaviors (`engine/crates/behaviors`)
- [x] Fixed-timestep loop, deterministic state store
- [x] Tilemap + AABB collision, gravity (tunable)
- [x] Side-scroller camera (Camera.Track reference behavior)
- [ ] Stages: load/switch/transition *(load + respawn done; StageComplete → next stage not wired)*
- [x] Input (Keyboard bindings → events) + software pixel renderer
- [x] Built-in combat from fields: teams, health, touch damage, stomps, melee attack, invincibility blink, knockback, on-death (ENGINE.md "Combat")
- [x] Sprite animation: clips as art (`ANIMATIONS`), `animation` field + `out.play()`, kernel clip clocks, Animate behaviors/template, clip picker with live previews, edit-mode idle playback
- [x] Behavior API `fn(&Ctx, &Me, &mut Out)`; runtime enforces reads/writes/emits, clamps, cooldowns (ENGINE.md)
- [x] Node → engine handshake: shipped signatures + load-time checks (stale, unknown field, two writers, bad rule, dead trigger), fail closed; API version check; dev auto-rebuild + reload of the wasm
- [x] Builds: WASM (editor) + native (tests, `replay` example). Full headless sim CLI still TODO
- [ ] State serialization for hot reload

## 5. Agentic Governance
- [x] Orchestrator: plan (contract hash vs lockfile), cross-node link mapping, dispatch one agent per node (GOVERNANCE.md)
- [x] Node agents: Claude Sonnet by default, escalating to Opus on a second failed fix round; isolated per job, structured output; stub agent for tests/offline
- [x] Credentials: key pasted once in the Ship panel, checked, saved to ~/.config/akimbo (never the repo); real-Claude e2e test (`npm run test:claude`)
- [x] Invariants: every rule enforced by the kernel (budget now counted); contract and code fingerprints compiled in; `outdated`/`unverified` load checks; hand edits detected (GOVERNANCE.md, "Invariants")
- [ ] Budget counts API calls; a tight loop that makes none isn't capped (needs fuel metering or a wall-clock watchdog)
- [x] Extending: class fields, events with declared data, trigger conditions (`only if`), `Damage`, hit location on `Hit`; live field values during Play (EXTENDING.md)
- [x] An event trigger runs once per tick with every matching event (`ctx.events()`); events and presses from paused ticks are held for the next live one
- [x] Failing code never ships: a failed re-ship keeps the last verified version running and records the `attempt`
- [x] Verification drives the project's own bindings and flags behaviors that never ran
- [x] Goal `require_all` completes (the requirement is the trigger's condition); `Damage` sent while paused lands on resume; agent drafts survive a stopped ship and are reused
- [ ] Memory a behavior builds inside bounded loops (doubling a list) isn't bounded
- [x] Dependency tracking: a field's type, an event's data or a class's parent changing sends the behaviors that rely on it back for a re-ship (lock `deps`)
- [x] Class rename: renames it in other classes' contracts; Ship moves the verified code (`move` op, no agent)
- [ ] Goals are not scored yet (script step 4), so "verified" means compiles + no faults + checkpoints hold
- [x] Signature generation: orchestrator writes every `ship!` signature from the contract (agents can't misdeclare)
- [x] Agent loop: integrate → build → compile errors routed to the owning agent → fix rounds
- [x] Verifier: headless `verify` example (scope faults, panics, checkpoint breaks per behavior)
- [x] Lockfile writing (`engine/akimbo.lock.json`); badges derived from it; engine hot-swapped after commit
- [ ] Goal scoring over scenarios (feeds the verifier)


## 6. Context and Tool Optimization (Node Logic tools)
- [ ] Minimal per-action context package (signature, contract, kernel API docs)
- [ ] Agent tools: compile, run scenario, query state/measure, read kernel docs
- [ ] Structured feedback from compiler/verifier to agent
- [ ] Retry/budget limits; failure reports surfaced to the user

## 7. Demo
- [ ] Two stages built entirely through Akimbo
- [ ] Player, enemy, collectible, goal flag — all behavior from contracts
- [ ] Live demo flow: edit a contract → agents ship → View hot reloads
- [ ] Pitch narrative
