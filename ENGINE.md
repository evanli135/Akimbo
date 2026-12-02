# Akimbo Engine

The engine is a Rust **kernel** that simulates and draws a 2D platformer stage. Two things program against it:

1. **Behaviors.** Each behavior is a small pure function implementing one contract. Today the built-in behaviors are hand-written reference implementations. Later, agents ship them.
2. **The host.** The editor, and later the headless simulator, loads a scene, feeds input, steps time, and reads back pixels, state and events.

Those two surfaces are the whole engine as far as anything outside the kernel is concerned. Everything else is private.

```
            ┌──────────────── host API (extern "C", wasm) ────────────────┐
 editor ──▶ │ load_scene · register_sprite · set_key · step · render ·    │
            │ snapshot · drain_events · set_view                          │
            └─────────────────────────────┬───────────────────────────────┘
                                          ▼
 ┌─────────────────────────────── kernel (private) ──────────────────────────────┐
 │ world · fixed 60 Hz tick · input map · triggers · delta apply + clamp rules   │
 │ physics (gravity, AABB vs tiles) · touches · events · camera · renderer       │
 └───────────────▲───────────────────────────────────────────────────────────────┘
                 │ behavior API (akimbo_kernel::api): Ctx · Me · Out
 ┌───────────────┴──────────────┐
 │ behaviors crate              │  reference impls today, agent-shipped code later
 │ fn(&Ctx, &Me, &mut Out)      │  one function per contract, nothing else visible
 └──────────────────────────────┘
```

## Crates

| Crate | Kind | Purpose |
|---|---|---|
| `akimbo-kernel` | lib | World, tick loop, physics, renderer, input. Exposes **only** `api` (for behaviors) and `host` (for embedders). |
| `akimbo-behaviors` | lib | Behavior implementations, keyed `"Class.Behavior"`. Depends on `akimbo_kernel::api` only. This is the crate agents will write into. |
| `akimbo-wasm` | cdylib | `extern "C"` host API compiled to WebAssembly for the editor. No wasm-bindgen, just raw exports. |

The dependency direction is the isolation boundary. Behavior code cannot reach kernel internals because they aren't public.

## World model

The kernel mirrors the editor's model (see `editor/src/renderer/src/model`):

- **Entity** = one instance, with an id, a class chain (`["Slime","Enemy","Body","Node2D"]`) and **fields** (resolved values: instance overrides on top of class defaults).
- **Field values**: `Num(f32)`, `Bool`, `Vec2`, `Text`, `Ref(EntityId)`.
- **Units**: world space is **tiles**, y points **down**, time is **seconds**. An entity's `position` is its **bottom-center** (its feet).
- **Tiles**: each Tilemap holds a grid of cells (`#` solid, `.` empty). Solid layers collide.
- **Globals**: Keyboard and Mouse live outside the stage. Keyboard bindings map named inputs to keys.

## Loading: the contract handshake

Before the first tick, every behavior's contract is checked against its implementation and against the stage (`kernel/src/check.rs`). Each shipped implementation carries a **signature**, the contract shape it was written for:

```rust
("Player.Jump", ship!(player_jump::player_jump, contract "5c0e…", code include_bytes!("player_jump.rs"), "tick", reads ["Keyboard.jump"], writes ["velocity.y"], emits [])),
```

| Code | Level | Meaning |
|---|---|---|
| `stale` | error | The contract's trigger, reads, writes or emits changed since the implementation was shipped |
| `outdated` | warning | The rest of the contract (intent, checkpoints, goals, clamps, cooldown, budget) changed since it was shipped. It runs, because the kernel enforces those rules from the editor's contract, not from the code |
| `unverified` | warning | The compiled code's hash isn't the one the last ship verified: the file was edited outside Ship, or the engine wasn't rebuilt |
| `unknown-field` | error | A declared write can't land (`veloctiy.x`, `health.x`) |
| `two-writers` | error | Another behavior on the entity already writes that field (single writer, CONTRACTS.md D1/D6) |
| `bad-rule` | error | A clamp names a non-number field, or a bound that doesn't evaluate (`-max_sped`) |
| `bad-check` | warning | A checkpoint condition can't be evaluated; it is skipped |
| `new-field` | warning | A write creates a field the node doesn't declare |
| `unknown-read` | warning | A read names no bound input, field or class in this stage |
| `dead-trigger` | warning | Nothing in this stage emits the event, or has the touched class |

**Errors fail closed.** The behavior is switched off for this load, and nothing else is affected. For `two-writers`, the first declared writer keeps the field. Findings shared by instances of one class are reported once, with a count. They appear in the snapshot as `diagnostics`; unshipped keys appear as `unimplemented`. Both are known at load, before Play.

Checking at load catches what the runtime scope checks below can't: branches that rarely run, rules that silently disappear, and code written against an older contract (the "it jumps by itself" bug). The runtime checks stay as the second line of defence, for a function that doesn't honour its own signature.

## The tick (fixed 60 Hz, deterministic)

Each tick runs in this order:

1. **Input.** Map key states to named inputs, and produce `Keyboard.<input>.pressed|released|held` events.
2. **Behaviors.** For each entity and each of its behaviors, decide whether the trigger fires:
   - `tick`: every tick
   - `event X`: X was emitted last tick, or by input this tick
   - `touch K`: overlapping an entity whose class chain contains K
   - `every N s`: a per-behavior timer
   - `enter`: the first tick only

   A behavior whose trigger fires runs as a **pure function of a snapshot**: `(Ctx, Me) → Out`. Every behavior sees the same snapshot, so order doesn't matter (CONTRACTS.md D1 makes the write sets disjoint).
3. **Apply.** Merge each `Out` into the world. The rules are enforced here:
   - **writes:** writing an undeclared field is a scope violation. That behavior's whole delta is dropped and the fault is reported.
   - **clamp:** values are clamped. Bounds are `Expr` trees (`min_expr`/`max_expr`) evaluated on the entity; plain text like `-max_speed` is also accepted.
   - **cooldown:** a behavior can't run again until the cooldown elapses.
   - **emits:** emitting an undeclared event is a scope violation.
4. **Kernel physics** (Bodies only): move platforms along their paths (see "Moving platforms"), then apply gravity (`stage.gravity × gravity_scale`, capped at terminal velocity), integrate velocity per axis against solid tiles and platform decks, then set `grounded` and `air_time`. The kernel owns `position` and `grounded` (D6).
5. **Touches.** Compute AABB overlaps for the next tick's `touch` triggers.
6. **Events.** Queue emitted events for the next tick and expose them to the host.

### Checkpoints (verified live)

A behavior's checkpoints are conditions written in Akimbo Script (SCRIPT.md). The editor sends them as `Expr` trees, and the kernel evaluates them against the entity (`kernel/src/expr.rs`) at three moments:

| Checkpoint | Evaluated |
|---|---|
| `when <Event> fires, P` | at the start of a tick in which the event is delivered, on the state it arrives in |
| `after running, P` | right after that behavior's delta is applied |
| `always P` | at the end of every tick |

- **Verified, not enforced.** Nothing is rolled back when one breaks; it's reported as a fault of kind `checkpoint` against its behavior. (Rules are what the engine enforces.)
- **Edge-triggered.** A report is made when a checkpoint *starts* failing, not on every tick it stays broken.
- **Only running behaviors are checked.** Unshipped, stale or switched-off behaviors are skipped.

The evaluator is strict: an unknown name or a type mismatch is an error, never 0. Errors surface at load as `bad-check` (a warning) or `bad-rule` (an error, for clamp bounds).

Names a condition can use:
- the node's own fields;
- reference fields, which resolve to their target: `follow` is the target's position, `follow.velocity` is its field;
- runtime values: `grounded`, `air_time`, `time`, `anim_time`, `spawn`, `clips`, `all_collected`, `stuck`;
- functions: `solid(p)`, `distance(a, b)`, `abs`, `min`, `max`.

**Faults are local.** A behavior that violates its scope loses only that tick's delta, and the fault is reported against that one behavior. The rest of the world keeps running.

## Behavior API: what behavior code sees

```rust
use akimbo_kernel::api::*;

/// Player.Move: run left/right from input; accelerate and decelerate smoothly.
pub fn player_move(ctx: &Ctx, me: &Me, out: &mut Out) {
    let dir = ctx.axis("left", "right");                    // reads Keyboard.left/right
    let target = dir * me.num("max_speed");
    let accel = me.num("acceleration") * if me.grounded() { 1.0 } else { me.num("air_control") };
    let vx = approach(me.vec2("velocity").x, target, accel * ctx.dt());
    out.set_num("velocity.x", vx);                          // writes velocity.x
}
```

### `Ctx`: the world, read-only and scope-checked
Every read is checked against the contract's `reads` rule. Reading something undeclared is a fault.

| Method | Needs `reads` | Returns |
|---|---|---|
| `dt()`, `time()`, `tick()` | none | Fixed timestep, seconds since start, tick count |
| `rng()` | none | Deterministic per-tick random in [0, 1) |
| `input(name)` / `pressed(name)` / `released(name)` | `Keyboard.<name>` | Held / went down / went up this tick |
| `axis(neg, pos)` | both inputs | −1, 0 or 1 |
| `press_age(name)` | `Keyboard.<name>` | Seconds since the input was last pressed (for jump buffering). Taps shorter than a frame still register |
| `mouse()` | `Mouse.position` | World position of the pointer |
| `solid_at(p)` / `solid_rect(min, max)` | `Tiles` | Tile collision queries |
| `nearest(class)` | `<class>` | `Option<Other>`: id, position, size and fields of the nearest entity of that class |
| `get(ref_field)` | the ref field name (e.g. `follow`) | `Option<Other>` for an entity referenced by a field |
| `other()` | none (touch triggers) | The entity being touched |
| `stage_num(key)` | none | Stage values: `gravity`, `bounds.x`… |

### `Me`: this entity, read-only
`num(key)`, `bool(key)`, `vec2(key)`, `text(key)`, `position()`, `size()`, `grounded()`, `air_time()`, `animation()`, `anim_time()`, `id()`. Reading its own fields is always allowed.

### `Out`: the delta this behavior proposes
`set_num(path, v)`, `set_bool(path, v)`, `set_vec2(path, v)`, `set_text(path, v)` (paths like `velocity.x`), `play(clip)`, `emit(event)`, `emit_to(event, target_id)`. Nothing is applied until the tick's Apply phase, and only within the declared `writes` and `emits`.

### Helpers
`Vec2` (with arithmetic, `len`, `norm`), `approach(cur, target, step)`, `lerp`, `clamp`, `sign`.

### What agents get
An agent implementing `Class.Behavior` receives:
- this API surface (generated from this file's doc comments);
- the behavior's contract;
- the class's field list.

It writes **one function**, in `crates/behaviors/src/nodes/<node>/<fn>.rs`; the orchestrator generates the signatures and module files (GOVERNANCE.md). It can't touch rendering, physics internals or other entities' state. Later (TODO 5), the signature generator will turn `reads`/`writes` into typed views, so many scope faults become compile errors instead of runtime faults.

## Host API: what the editor sees

Raw `extern "C"` exports. Strings and blobs cross as `(ptr, len)` in wasm linear memory. The host allocates with `q_alloc`.

| Export | Purpose |
|---|---|
| `q_api_version() → u32` | Host interface version (`host::API_VERSION`, now 3). The editor refuses an engine built for a different one |
| `q_alloc(len) → ptr`, `q_free(ptr, len)` | Memory for passing bytes in |
| `q_register_sprite(name_ptr, name_len, w, h, rgba_ptr)` | Upload pixel art (from `pixelart.ts`) |
| `q_register_clip(name_ptr, name_len, fps, frames, looped)` | Declare an animation clip `<sheet>@<clip>` whose frames are sprites `<sheet>@<clip>#<i>` |
| `q_animate(ticks)` | Advance animation clocks only (edit-mode previews; nothing is simulated) |
| `q_load_scene(json_ptr, json_len) → ok` | Replace the world with a resolved scene (JSON below), then run the load checks |
| `q_set_mode(mode)` | `0` = edit (frozen, camera free), `1` = play (simulate) |
| `q_set_key(name_ptr, name_len, down)` | Raw key state from the host |
| `q_step(ticks)` | Advance N fixed ticks (no-op in edit mode) |
| `q_set_view(x, y, zoom)` | Editor camera, used in edit mode |
| `q_render() → ptr` | Draw the frame. Returns a pointer to the RGBA framebuffer |
| `q_fb_width()`, `q_fb_height()` | Framebuffer size in pixels (low-res; the host scales it up) |
| `q_snapshot() → ptr` | JSON: camera transform, entity rects and live fields, faults, `unimplemented`, `diagnostics` |
| `q_drain_events() → ptr` | JSON array of events emitted since the last drain |
| `q_out_len()` | Length of the last returned string |

### Scene JSON (host → kernel)
Resolved by the editor. Instances already have their class defaults merged in.

```jsonc
{
  "stage": { "name": "Meadow", "gravity": 30, "terminal_velocity": 20, "bounds": [140, 24], "background": "#1d2a52" },
  "bindings": { "left": ["ArrowLeft", "A"], "jump": ["Space", "W"] },
  "entities": [
    {
      "id": "n1", "name": "Player", "chain": ["Player", "Body", "Node2D"], "parent": null,
      "sprite": "player",
      "fields": { "position": [3, 20], "velocity": [0, 0], "max_speed": 8, "follow": { "ref": "n2" } },
      "behaviors": [
        { "key": "Player.Move", "trigger": { "kind": "tick" },
          "reads": ["Keyboard.left", "Keyboard.right"], "writes": ["velocity.x"], "emits": [],
          "clamps": [{ "field": "velocity.x", "min": "-max_speed", "max": "max_speed" }], "cooldown": 0 }
      ]
    },
    { "id": "t1", "name": "Ground", "chain": ["Tilemap", "Node2D"], "tiles": { "cells": "....\n####", "solid": true, "style": "meadow" } }
  ]
}
```

The behavior `key` is `"<OwnerClass>.<Name>"`. If the behaviors crate has no implementation for a key (a user behavior that hasn't been shipped yet), the kernel skips it and reports it in the snapshot as `unimplemented`. That's the slot agents will fill. If it has one whose signature doesn't match the contract, the behavior is reported as `stale` (see "Loading" above).

## Events and trigger conditions

An event has a name, an optional source and target, and **data**: named values
declared up front. The kernel's own events declare theirs: `Hit`/`Stomped` carry
`amount`, `kind`, `height` and `side`, and `Damage` carries `amount`. The scene's
`events` list declares the rest. A behavior reads the event that fired it with
`ctx.event()` and sends data with `out.emit_with` / `out.emit_to_with`. Undeclared
keys, or the wrong type, are a fault. Declared keys the sender left out read as
zero.

A trigger may carry a condition (`trigger.where` text plus `where_expr` tree).
The kernel evaluates it before calling the behavior, with `event.*` (event
triggers) and `other.*` (touch triggers) in scope. An event trigger runs with
the first matching event whose condition holds. At load, the condition is
evaluated against a stand-in (the event with its data zeroed, or some node of
the touched class); if it fails, the behavior is switched off (`bad-rule`).

`Damage`, sent to a body, takes `amount` health directly. It ignores
invincibility, causes no knockback and no `Hit`, and applies after the tick's
combat hits. See EXTENDING.md.

## Combat (built in)

Hitting enemies and getting hit is the most common platformer mechanic, so the kernel does it from fields alone, with no behavior and no agent (`kernel/src/combat.rs`). It runs every tick after physics and touches.

| Field (on every Body) | Meaning | Player / Enemy default |
|---|---|---|
| `team` | Bodies on different teams fight; `Neutral` never does | Player / Enemy |
| `health` | Reaching 0 means death. Owned by the kernel | 3 / 1 |
| `contact_damage` | Damage dealt to the other team by touching | 0 / 1 |
| `stompable` | Landing on it from above hurts *it* instead of you | no / yes |
| `stomp_damage` | Damage dealt by landing on a stompable rival | 1 / 0 |
| `stomp_bounce` | Bounce height after a stomp (tiles; hold jump for the full bounce) | 2 |
| `invincible_time` | Ignore damage this long after a hit (the body blinks) | 1 s / 0.2 s |
| `knockback` | How hard a touch hit pushes this body away | 6 tiles/s |
| `on_death` | `Disappear`, `Respawn` (spawn point, full health), or `Restart stage` | Restart stage / Disappear |

Player-only fields: `attack_damage`, `attack_range` and `attack_cooldown`. Pressing the `attack` input (X or J by default) hits rivals in front of the player, and the hitbox flashes.

- **Stomp** means: the attacker is falling, and last tick its feet were above the victim's top.
- **Events** for behaviors to build on:
  - `Hit` and `Stomped`: target is the victim, source is the attacker;
  - `Died`: source is the body that died;
  - `RestartStage`: the host reloads the stage.
- **Conditions** gain `alive` and `invincible`.
- **`health` is kernel-owned on any body with a team.** A behavior that writes it is refused at load (`two-writers`); trigger on `Hit`/`Died` instead, or set the team to `Neutral` to manage health yourself.

## Moving platforms (built in)

A body whose class chain contains `MovingPlatform` is driven by the kernel, not by physics or behaviors (`kernel/src/sim.rs`, `move_platforms`):

- **Path.** It travels from where it started (`spawn`) to `spawn + travel` and back once every `period` seconds, easing at both ends. Its `velocity` is set to how far it moved this tick, so behaviors can read it. Gravity and tiles don't affect it.
- **Deck.** Its top edge is a one-way floor for every other body: you land on it if your feet were on or above it before the tick, and jump up through it from below.
- **Carrying.** A body whose feet rest on the deck moves with it. A wall still stops a carried body; the platform goes on without it, and the body falls once it is no longer over the deck.
- It runs before the other bodies each tick, so riders never lag a tick behind.

Not yet: a platform rising into a ceiling doesn't crush or push its rider, and platforms don't stand on each other.

## Possessions (built in)

Possessions are things a player picks up and carries. The kernel runs them like combat: they're configured by fields, and need no behavior and no agent. That also lets them change their holder, which a behavior never can. The code is in `kernel/src/possession.rs`, and it runs after combat each tick.

- **Picking up.** A Possession with no `owner` is picked up when a visible Player overlaps its `pickup_radius`. It gets `owner` set to the player, hides, and emits `PickedUp` (source: the player, target: it). One placed with an `owner` already set starts the stage held. The kernel owns `owner` and `visible`.
- **Item** (Key, Potion, …): carried.
  - With an Inventory under the player (a child of it, or owned by it), an item takes a slot, stacking up to `stack` per slot. With no free slot it stays in the world, and the inventory emits `InventoryFull` once while the player stands on it.
  - Picking an item up emits `ItemAdded` (`item`, `slot`).
  - With `drop_on_death`, the inventory drops its items where its holder died.
- **Potion**: drunk as soon as its holder is hurt. It restores `heals` health, never above what the holder started the stage with, then emits `Used` and `ItemRemoved`.
- **Key**: opens a lock block (a palette entry with `lock`) whose `lock` matches the key's `opens`, when its holder touches the block. The block turns into its `becomes` block, or empty. This emits `Unlocked` (`x`, `y`, `block`) and `Used`. A `consumed` key is spent.
- **PowerUp**: applies `effect` to its holder for `duration` seconds (0 = the rest of the stage).
  - Speed, Jump and Grow multiply `max_speed`, `jump_height` and `size` by `strength`.
  - Invincible ignores damage.
  - Double Jump allows one extra jump in the air.
  - It emits `PoweredUp`, then `PowerEnded` when the effect wears off, and puts back what it changed. Grabbing the same effect again restarts the clock.
- **Weapon**: equipped, replacing the one held before.
  - Swing and Thrust set the holder's `attack_damage`, `attack_range` and `attack_cooldown`, and combat does the hitting.
  - Shoot fires a `projectile` forward on `attack` and spends one `ammo` (-1 = unlimited). The editor exports a pool of hidden projectiles for each Shoot weapon, `<weapon id>:shot:<n>`, because the kernel never creates entities mid-game. An arrow flies straight on until it hits a wall, its `lifetime` ends, or it has hit more than `pierce` bodies. It hurts other teams through combat's touch damage.
  - Attacking with a weapon emits `Attacked` (source: the weapon, target: its holder).

Not yet: choosing which item to use (potions and keys are used automatically), dropping items by hand, or showing how many projectiles are left.

## Renderer

- **Software, pixel-perfect.** It draws into a low-res RGBA framebuffer: 16 px per tile, and the camera's 1280×720 at 4× pixel scale gives a 320×180 frame. The host scales it up with nearest-neighbour sampling.
- **Camera-relative rounding.** Sprites snap to pixels *relative to the camera*, so whatever the camera follows stays perfectly still on screen while the world scrolls by whole pixels.
- **Draw order:** stage background, then parallax hills, then non-solid tilemaps, then solid tilemaps (auto-tiled: grass on top, dirt below), then entities sorted by `z_index`, then foreground tilemaps.
- **Entity sprites** come from a `Sprite` child if there is one (`texture` names a registered sprite), otherwise from the class's own sprite. An `Area` is scenery and draws nothing, unless it has a `Sprite` child (so a Checkpoint can show the `checkpoint` brazier). Tilemaps draw per tileset style: `meadow`, `cave` and `frost` (see `TILESETS` in `pixelart.ts`); the Texture and Tileset fields pick from `SPRITE_GROUPS` and `TILESETS`. The renderer honours `flip_x`, `tint`, `visible`, and hides collected pickups.
- **Editor overlays** (selection, Area outlines, the camera frame) are drawn by the host on its own canvas, using the camera transform from `q_snapshot`. Game pixels never include editor chrome.

## Animation

Clips belong to the **art**, and the choice of clip belongs to a **behavior**.

- **Art.** In `components/pixelart.ts`, `ANIMATIONS[sheet][clip] = { fps, loop, frames }`. Each frame is a palette-keyed grid like any sprite, and helpers (`shiftY`, `squash`, `stretch`, `edit`…) derive frames from a base pose. At load, the editor registers each frame as sprite `<sheet>@<clip>#<i>` and each clip with `q_register_clip`. Adding a clip is just adding an entry. The engine, inspector and previews all pick it up.
- **State.** Every Node2D has an `animation` field (type `clip`, default `idle`). Under D1, exactly one behavior writes it.
- **Clock.** The kernel keeps a per-entity clip clock. It advances each tick (phase 4) and restarts when `animation` changes, so writing the same clip every tick is free.
- **Drawing.** The renderer picks a frame from `t × fps × anim_speed`, where `anim_speed` comes from the Sprite child, and it loops or holds the last frame. Fallback order: the requested clip, then `idle`, then the static sprite. A typo'd clip degrades gracefully.
- **Behaviors.** One function does the switching:

```rust
/// Player.Animate: writes animation · check animation in clips
pub fn player_animate(_: &Ctx, me: &Me, out: &mut Out) {
    let v = me.vec2("velocity");
    out.play(if !me.grounded() { if v.y < 0.0 { "jump" } else { "fall" } }
             else if v.x.abs() > 0.5 { "run" } else { "idle" });
}
```

The **Animate** contract template (Behaviors → New → Animate) gives any class this shape. In the inspector, the `animation` field is a picker with live previews of each clip on the node's sheet. In edit mode, the viewport keeps idle clips playing via `q_animate`.

## Building and running

```sh
cd editor && npm run dev          # builds the wasm kernel, then starts the editor
cd engine && cargo test           # kernel tests (physics, input, rules, faults)
cargo run -p akimbo-behaviors --example replay -- scene.json 120 ArrowRight   # headless replay
cargo run -p akimbo-behaviors --example feel -- scene.json   # camera jitter / jump diagnostics
cargo run -p akimbo-behaviors --example check -- scene.json  # load-time contract diagnostics (exit 1 on errors)
cargo run -p akimbo-behaviors --example play -- scene.json 30 player@idle …  # scripted play; prints faults and checkpoint breaks
```

While `npm run dev` is running, editing Rust under `engine/crates` rebuilds the wasm and reloads the editor window. The editor and engine always come from the same build: a window can't keep an older engine through hot reload. If the build fails, the window keeps the last good engine and the error is printed in the dev server log.

In the editor, `window.__akimboScene` holds the last scene JSON sent to the kernel. It's useful with `replay`.

## Not in this version
- No AI governance: nothing is generated or verified. Built-in behaviors are hand-written reference implementations of the same contracts.
- Goals are not scored yet (scenarios + measures + `q_verify`, SCRIPT.md roadmap step 4). Checkpoints are evaluated live.
- No audio. No sprite-sheet image import: clips are authored as pixel grids in `pixelart.ts`.
