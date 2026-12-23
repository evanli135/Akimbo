# Akimbo docs

The manual: one page per concept. It's also built into the editor (**Docs** in the top bar), next to a class reference generated from the classes themselves. New here? Read *Getting started* and *Core concepts* in order.

The big idea in one paragraph: **you don't write game code, you write contracts.** A contract says when a behavior runs, what it may touch, and what must stay true. Press **Ship** and an agent writes the Rust. The engine enforces the contract, so the code can't cheat.

Every Library class is built from the same [atoms](atoms.md) you have; none can do anything yours can't ([PHILOSOPHY.md](../PHILOSOPHY.md)).

## Getting started

| Doc | One line |
|---|---|
| [Editor](editor.md) | The window: what each panel is for |
| [Stage](stage.md) | A level: its view, its settings, its node tree |
| [Browser](browser.md) | The bottom-left panel: Scene, Classes, Library |

## Core concepts

| Doc | One line |
|---|---|
| [Atoms](atoms.md) | The few parts everything is made of, and the fields that switch engine systems on |
| [Nodes](nodes.md) | Classes, instances and globals |
| [The scene tree](scene-tree.md) | Parents, references, and how a node gets its values |
| [Traits](traits.md) | A node's fields and their values |
| [Behaviors](behaviors.md) | What a node does, written as a contract |
| [Events](events.md) | How behaviors talk to each other |
| [The game loop](game-loop.md) | One tick, step by step, and what the engine checks |

## Engine systems

| Doc | One line |
|---|---|
| [Bodies and physics](physics.md) | Units, gravity, velocity, platforms, projectiles |
| [Combat](combat.md) | Teams, health, stomps, attacks and their events |
| [Tilemaps and blocks](tiles.md) | Painting levels, block fields, bumps and drops |
| [Pickups and possessions](possessions.md) | Coins, inventories, keys, potions, power-ups, weapons |
| [Forms](forms.md) | Becoming a subclass for a while: how power-ups work |
| [Input](input.md) | Named inputs, the Keyboard map, the Mouse |
| [Sprites and animation](animation.md) | Sheets, clips, the animation field, draw order |
| [Camera, screen and text](camera.md) | What reaches the screen, scenery, HUD text |
| [Game, lives and saves](game-state.md) | The run, lives, moving between stages, saves |

## Worked examples

| Doc | One line |
|---|---|
| [Power Lab](power-lab.md) | Random power-ups (fire flower, hammer, umbrella) with timers, from classes, contracts and Art Studio art |

The in-app **Guide → How to** has seven more, each with a save file in `editor/examples/howto-*.akimbo.json` you can open: Treasure Block, Fire Slime, Hammer and Umbrella, Fire Flower, Chest, Extra Heart, Friendly NPC. `editor/test/howto.test.ts` builds each one step by step through editor actions; `engine/crates/behaviors/tests/howto.rs` plays them.

## Shipping code

| Doc | One line |
|---|---|
| [Agentic Governance](governance.md) | How contracts become Rust: Ship |
| [Engine Code](engine-code.md) | The Rust a behavior runs, and what it can call |

## Deep reference

| Doc | One line |
|---|---|
| [Philosophy](../PHILOSOPHY.md) | Why everything is built from a few atoms |
| [Akimbo Script](../SCRIPT.md) | The sentence grammar of contracts |
| [Engine internals](../ENGINE.md) | The kernel: tick, API, scene format, every built-in system |
| [Contracts](../CONTRACTS.md) | The design decisions behind contracts |
| [Governance pipeline](../GOVERNANCE.md) | Plan, agents, verification, the lockfile |
| [Extending Akimbo](../EXTENDING.md) | A worked example: your own mechanic |
