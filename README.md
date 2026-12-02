# Akimbo

**An agent-native 2D platformer engine.** Developers don't write game code — they write *contracts*. Agents turn those contracts into Rust.

> Prototype status: proof of concept. The goal is to be novel and demonstrable, not shippable or optimized.

## Premise

In a traditional engine, code is the source of truth. In Akimbo, the source of truth is a **contract set**: formal rules, state checkpoints, and objective functions attached to the behaviors ("actions") of nodes. Agents act as the compiler — they read a contract and ship the low-level Rust that satisfies it. Generated code is a build artifact: disposable, regenerable, and locked to the hash of the contract that produced it.

The developer works at a high level. The program underneath does not.

## Core ideas

- **Contracts over code.** Each action is governed by three kinds of statements:
  - **Rules** — boundaries that are *impossible* to break (enforced structurally by the engine and the type system).
  - **Checks** — state checkpoints that *must hold* at given moments (verified in simulation).
  - **Goals** — objective functions to *aim for*, scored in headless scenario runs.
- **Agents ship code.** Agents transform declared intentions and objectives into Rust that implements node logic. They are the compiler, not the author.
- **Isolation by construction.** Each agent process is scoped to a single action: it sees only that action's contract, its generated signature, and the kernel API. Noise, context drift, and errors stay local, and the agent's context is discarded when it finishes.
- **Semi-functional runtime.** Actions are pure functions — `(state view, input) -> delta` — so they are deterministic, replayable, testable, and hot-swappable.
- **Rules become types.** Read/write scopes in a contract generate the Rust function signature. An agent cannot touch state its contract doesn't grant; the compiler enforces it.
- **Deterministic governance.** Verification is done by code and simulation, never by an LLM grading itself.
- **Reproducible from a non-deterministic compiler.** A lockfile maps each contract hash to the code that satisfied it.

## Shape of the tool

A visual editor in the spirit of Godot/Unity, with two main surfaces:

- **View** — the live 2D scene (side-scrolling camera, tiles, gravity), running the real engine.
- **Nodes** — the scene tree and inspector. Everything is a node: players, sprites, tilemaps, triggers.

The developer works in two modes:

- **Click and drag** for configuration — placing nodes and sprites, painting tiles, tuning properties like gravity.
- **Scripting** in a shell-flavored query language that selects nodes and actions and declares their contracts.

Games are organized into **stages** (levels/scenes), each with its own node tree and stage-level goals.

## Architecture

```
┌─ Editor (TypeScript/React) ── View canvas · Node tree · Inspector · Script console
├─ Governance (TypeScript) ──── Query language → Contract IR → agents → verifier → lockfile
└─ Engine (Rust) ────────────── Hand-written kernel (physics, tiles, camera, stages, render)
                                + agent-generated actions; builds to WASM (editor) and native (headless sim)
```

**Kernel vs. userland:** physics, collision, camera, rendering, and stage management are a hand-written kernel. Agents write behavior *against* the kernel — the kernel is the instruction set, agents program it.

**Extensibility:** new node kinds are schema files; new objective measures are registered Rust functions. The language and agents discover both without changes to the core.

## Stack

- **Engine:** Rust (WASM + native)
- **Governance & editor:** TypeScript (Node server, React/Vite client)
- **Agents:** Claude API

To add mechanics of your own (fields, events with data, trigger conditions, `Damage`), see [EXTENDING.md](EXTENDING.md).
