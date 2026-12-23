# Akimbo Engine

The engine is a Rust **kernel** that simulates and draws a 2D platformer stage. Two things program against it:

1. **Behaviors.** Each behavior is a small pure function implementing one contract. Today the built-in behaviors are hand-written reference implementations. Later, agents ship them.
2. **The host.** The editor, and later the headless simulator, loads a scene, feeds input, steps time, and reads back pixels, state and events.

Those two surfaces are the whole engine as far as anything outside the kernel is concerned. Everything else is private.

```
            ┌──────────────── host API (extern "C", wasm) ────────────────┐
 editor ──▶ │ load_scene · register_sprite · set_key · step · render ·    │
            │ snapshot · drain_events · set_view · send (tests, verify)   │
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

## Atoms and capabilities

The kernel names only its **atoms**: Node2D, Stage, Body, Tilemap, Block, Sprite, Camera, Keyboard, Mouse, Game. Everything else (Player, Enemy, Coin, Potion, MovingPlatform…) is a composition, and the kernel recognizes what it can do by its fields: `collects`, `platform`, `stack`, `heals`… The list lives in `kernel/src/caps.rs`, and `cargo test` fails if kernel code names any other class. See [docs/atoms.md](docs/atoms.md) and [PHILOSOPHY.md](PHILOSOPHY.md).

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
| `outdated` | warning | The rest of the contract (intent, checkpoints, goals, value and timing rules, budget) changed since it was shipped. It runs, because the kernel enforces those rules from the editor's contract, not from the code |
| `unverified` | warning | The compiled code's hash isn't the one the last ship verified: the file was edited outside Ship, or the engine wasn't rebuilt |
| `unknown-field` | error | A declared write can't land (`veloctiy.x`, `health.x`) |
| `two-writers` | error | Another behavior on the entity already writes that field (single writer, CONTRACTS.md D1/D6) |
| `bad-rule` | error | A clamp or rate names a non-number field, or a bound that doesn't evaluate (`-max_sped`) |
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
   - `enter`: once, the first tick it can run: at the start of the stage, or after its start delay, a pause, a spawn, or the wrap that brought it

   A behavior whose trigger fires runs as a **pure function of a snapshot**: `(Ctx, Me) → Out`. Each behavior reads the same snapshot. The kernel collects all proposals before applying them in sequence and checks for overlapping writers at load.
3. **Apply.** Merge each `Out` into the world. The rules are enforced here:
   - **writes:** writing an undeclared field is a scope violation. That behavior's whole delta is dropped and the fault is reported.
   - **clamps** (Range, Minimum, Maximum): values are clamped. Bounds are `Expr` trees (`min_expr`/`max_expr`) evaluated on the entity; plain text like `-max_speed` is also accepted. An empty bound is open on that side (`keeps health no lower than 0` has no max).
   - **rates** (`changes F by at most A per second`): `[{ field, amount, amount_expr }]`. The field ends within `A × seconds since this behavior last ran` of where it was before this run. Applied before clamps, so a clamp has the last word.
   - A run counts for the timing rules below only if it **changed something** (wrote, emitted, spawned or despawned). A run that looked and returned starts no cooldown, isn't counted by `runs at most`, and isn't judged by `after running` checkpoints, so a chest that ignores far-away `interact` presses can still open once.
   - **cooldown:** after a run, the trigger is ignored until the cooldown elapses.
   - **delay** (`waits N s after appearing before it first runs`): the cooldown a behavior starts with, at load and again whenever the entity is spawned.
   - **limit** (`runs at most N times`): applied runs are counted per behavior; at N it never runs again. Spawning resets the count.
   - Rules are only ever limits: nothing in a contract makes a behavior run. How often it runs is its trigger.
   - **emits:** emitting an undeclared event is a scope violation.
4. **Kernel physics** (Bodies only): move platforms along their paths (see "Moving platforms"), then apply gravity (`stage.gravity × gravity_scale`, capped at terminal velocity), integrate velocity per axis against solid tiles and platform decks, then set `grounded` and `air_time`. The kernel owns `position` and `grounded` (D6).
5. **Animation and contacts.** Pick clips, advance clocks and compute AABB overlaps for combat now and touch triggers next tick.
6. **Systems.** Resolve combat, possessions, Game state and expiring forms. Reapply field limits.
7. **Checkpoints.** Evaluate postconditions for accepted actions and check invariants. Events emitted during the tick are available to the host and queued for listeners.

### Checkpoints (verified live)

A behavior's checkpoints are conditions written in Akimbo Script (SCRIPT.md). The editor sends them as `Expr` trees, and the kernel evaluates them against the entity (`kernel/src/expr.rs`) at three moments:

| Checkpoint | Evaluated |
|---|---|
| `when <Event> fires, P` | at the start of a tick in which the event is delivered, on the state it arrives in |
| `after running, P` | at the end of a tick that behavior ran in, so what it asked for (a `Change`, a `Wrap`) has landed and field limits have been applied |
| `always P` | Before and after the behavior’s writes, then at the end of each live tick |

- **Remembered values.** `before running, remember prev_health as health` notes a value just before the behavior's delta lands (scene: `remembers: [{ name, expr, expr_expr }]`). Its `after running` checkpoints read it by name: `after running, health is prev_health + 1 or health is max_hp`. Only `after running` checkpoints can use it.
- An `always` checkpoint also guards the behavior’s own writes. If it held before the proposal and fails after rates and clamps, the engine restores the entity and discards the proposal before committing events, spawns or cooldowns. End-of-tick checks report failures without rewinding the tick.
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
| `block_at(p)` / `block_under()` | `Tiles` | `Option<Block>`: the block at a point / under this entity's feet. `name()`, `is(class)` (subclasses match), `cell()`, and `num`/`bool`/`text(key)` for built-in fields (`friction`, `bounce`, `damage`, `collision`…) and fields the developer added to the block's class |
| `nearest(class)` | `<class>` | `Option<Other>`: id, position, size and fields of the nearest entity of that class |
| `get(ref_field)` | the ref field name (e.g. `follow`) | `Option<Other>` for an entity referenced by a field |
| `other()` | none (touch triggers) | The entity being touched |
| `others()` | none (touch triggers) | Every entity of the class being touched this tick |
| `event()` / `events()` | none (event triggers) | The first matching event / every matching event this tick. A behavior runs once per tick, so several events (two coins, two hits) arrive together in `events()` |
| `stage_num(key)` | none | Stage values: `gravity`, `bounds.x`… |

### `Me`: this entity, read-only
`num(key)`, `bool(key)`, `vec2(key)`, `text(key)`, `list_len(key)`, `list_text(key, i)`, `list_num(key, i)`, `position()`, `size()`, `grounded()`, `air_time()`, `faces_left()`, `wrap_left()`, `wrap_length()`, `animation()`, `anim_time()`, `id()`. Reading its own fields is always allowed. `Other` (from `nearest`, `get`, `other`) has the same readers except `animation()` and `anim_time()`.

- `faces_left()`: which way it faces (kernel-kept: its `facing` field if it has one, else the way it last moved). Aim throws with it.
- `wrap_left()` / `wrap_length()`: seconds left on its newest wrap, and how long that wrap was asked to last (0 if not wrapped; infinite if it lasts until unwrapped). `wrap_left() / wrap_length()` is the share left, for a timer bar.

### `Out`: the delta this behavior proposes
`set_num(path, v)`, `set_bool(path, v)`, `set_vec2(path, v)`, `set_text(path, v)`, `set_list(path, items)`, `list_push_num/text(path, v)`, `list_pop(path)`, `list_set_num/text(path, i, v)` (paths like `velocity.x`), `play(clip)`, `emit(event)`, `emit_to(event, target_id)`, `spawn(class, at, fields)`, `despawn()`. Nothing is applied until the tick's Apply phase, and only within the declared `writes`, `emits` and `spawns`.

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

## Field limits (built in)

A class can promise a number field stays in a range: `health` at least `0` and at most `max_hp`. Set it in the Inspector (right-click a number field → **Limit…**); subclasses inherit it, and a subclass (or a wrap's form) can set a side again. The scene sends it per entity, and per form, as `limits: [{ field, min, max, min_expr, max_expr }]` (an empty side is open), and `enforce_limits` (`kernel/src/sim.rs`) keeps every instance inside it after the behaviors' deltas land and again after the kernel's own systems (combat, potions, `Change` requests, pickups), so it holds whatever changed the field. Bounds are expressions over the node's own fields; one that doesn't evaluate is a `bad-rule` error at load. Agents see a field's limit in their brief. A limit is the class's promise; a behavior's `keeps F between A and B` rule is one behavior's promise about what it writes.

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
triggers) and `other.*` (touch triggers) in scope. An event trigger runs once
per tick with every matching event whose condition holds (`ctx.events()`;
`ctx.event()` is the first). At load, the condition is
evaluated against a stand-in (the event with its data zeroed, or some node of
the touched class); if it fails, the behavior is switched off (`bad-rule`).

`Damage`, sent to a body, takes `amount` health directly (on the next live tick, if sent while the game is paused). It ignores
invincibility, causes no knockback and no `Hit`, and applies after the tick's
combat hits. See EXTENDING.md.

**Who sent it.** In an event trigger's condition, `event.from_me` / `event.to_me` say whether this node sent or received it, and `event.source.<field>` / `event.target.<field>` read the sender's or receiver's fields (bare `event.source` is its position). Any condition can read `classes`, the node's classes right now with a wrapped node's form first (`"BigPlayer" is in event.source.classes`, `"FirePlayer" is in classes`). The sender isn't known until the event fires, so the load-time check skips conditions that mention it; a bad name there just never holds.

## Blocks (built in)

A body with `bumps_blocks: true` (the Player has it) that hits a block from below bumps it: `Bumped`, then its drop pops out, it breaks, or it turns into its `becomes` block. A `breakable` block only breaks for a body with **`breaks_blocks: true`** (the Player's default); anyone else just bonks it. That's how a small player can't break bricks and a big one can: the BigPlayer form sets `breaks_blocks`, the Player doesn't. `Bumped` and `Broken` (source: the body; data `x`, `y`, `block`) go to everyone, so the body itself (`runs when Bumped, only if event.from_me`), the stage or any other node can react.

The kernel only does what nothing else can: it takes the drop out of its pool, makes it visible and places it on top of the block. It then sends the item **`Dropped`** (source: the body that bumped; target: the item; data `x`, `y`, `block`). The pop-out itself is the item's own business: a behavior with `runs when Dropped` can start a timer and move the item (rise out of the block, arc sideways, bounce), play a clip, or emit events. The item shows at its resting spot for the tick or two before its behaviors react, so start from where you want it to appear. Any node can listen, whatever its class (`Dropped` is declared on Node2D). `engine/crates/behaviors/tests/dropped.rs` is a worked example.

A **block** is a class you paint: a tile type in a Tilemap's palette (`Ground`, `Ice`, `Spike`, or a developer's `IcyGround extends Ground`). Each painted cell is a light instance of it, stored as one character in the map's `cells`, with no name, position or behaviors of its own. A cell can carry one-off values (the map's `special` field); the editor sends those as their own palette entry.

The kernel applies the built-in fields itself: `collision` (Solid / One-Way / Passable), `friction` (traction underfoot: velocity changes scale by it, so near 0 is ice), `bounce`, `damage`, `breakable`, `drops`/`becomes`, `lock`. Fields a developer adds to a block class do nothing on their own: a body's behavior that `reads Tiles` reads them with `ctx.block_under()` / `ctx.block_at(p)` and decides what they mean. Each palette entry carries `classes` (its class up to `Block`, so `b.is("Ground")` matches subclasses) and `fields` (the added fields' values).

## Text (built in)

Any entity with a non-empty `text` field draws it (a TextBox, or any class the developer gives a `text` field). Behaviors change it with `set_text("text", …)` and show or hide it with `visible`.

| Field | Default | Meaning |
|---|---|---|
| `text` | | What it says; `\n` starts a new line |
| `on_screen` | false | Off: drawn in the world, above the entity's box (or at its position if it has none). On: `position` is in screen tiles from the top-left (16 frame pixels each, so the screen is 20 × 11.25), whatever the camera's zoom |
| `text_color` | `#ffffff` | |
| `text_size` | 1 | 1 = one font pixel per art pixel (world) or frame pixel (screen) |
| `text_align` | Center | Left / Center / Right, around `position.x` |
| `text_width` | 0 | Wrap words at this width in tiles; 0 = never |
| `panel`, `panel_opacity` | none, 0.85 | A box behind the text |

The font is a 5×7 pixel font (`font.rs`): ASCII plus the symbols ♥ ♡ ● ○ ★ ☆ ← → ↑ ↓; anything else draws as `?`. Each symbol is one character wide for alignment and wrapping. World text draws over the scene; on-screen text draws over that, both ordered by `z_index`.

## Hidden is not gone

`visible: false` stops an entity being drawn, touched or found by `nearest`, but it **keeps running its behaviors**, so a chest, NPC or dialogue box can hide itself and show itself again. Only entities that are *gone* sleep: a collected pickup, a dead body that disappeared, and an unused pool member (block drops, weapon shots; marked `"pool": true` in the scene).

## Spawning (built in)

The kernel never allocates entities mid-game; it wakes sleeping ones. A behavior whose contract says `spawns Arrow up to 6 at a time` gets a pool of 6 sleeping Arrows, exported by the editor for each entity running it (`<spawner>:spawn:Arrow:<n>`, `"pool": true`, `"spawner": <id>`).

- `out.spawn("Arrow", at, &[("velocity", …), ("team", …)])` takes a free member of *this entity's* pool, resets it (starting values, full health, at rest, timers cleared), puts it at `at` (bottom-center), applies the given fields, and sends it `Spawned` (source: the spawner). With every member out, nothing happens. Spawning a class the contract doesn't list is a fault.
- `out.despawn()` hides the entity and puts it to sleep: a spawned one is free to be spawned again; an entity placed in the editor is simply gone. A spawned entity that hides itself (`visible: false`) also returns to its pool.
- Block drops and a Shoot weapon's arrows are kernel-run pools of the same kind.

## Requests (built in)

Behaviors write only their own fields. Kernel-handled requests reach further (also `Wrap` and `Unwrap`, see "Wrapping"):

- **`Attack`**: a body that emits it (to no one, or to itself) attacks this tick, exactly as when its `attack_input` is pressed: a melee swing if it has `attack_damage`, and whatever weapon it holds (Swing weapons set its attack; a Shoot weapon fires). Cooldown is the body's `attack_cooldown`.
- **`Change {field, by | to}`**, sent to an entity: adjusts a number **the kernel keeps** on it, listed per entity as `changeable` by the editor (its classes' kernel-owned numeric fields: Game `coins`/`score`/`lives`, a Body's `health`, a Weapon's `ammo`). `to` sets; `by` adds. Health is capped at full (`max_health`, else its starting health) and dying from it follows `on_death`; coins, lives, ammo and score never go below 0. Anything else is ignored: a developer's own fields change through that entity's own behaviors, via events.

A body's **respawn point** is changed the same way: `Change spawn_x` / `spawn_y` (any Body; a Checkpoint sends them to the player). Falling out of the stage **is** dying, for any body: `on_death` decides what follows (Respawn there with full health, Restart stage, or Disappear). A body with `uses_lives` costs the Game a life each time it dies.

Giving someone a possession needs no request: spawn it at them and the kernel picks it up on touch.

## Recipients (built in)

A contract can say who an event goes to: `sends Open to its door`. The recipient is one of:

| Recipient | Scene `to` | Goes to |
|---|---|---|
| itself | `self` | the sender |
| the touched node | `touched` | what a touch trigger is touching |
| the sender | `sender` | whoever sent the event an event trigger reacts to |
| `its <field>` | `field:<field>` | the node a reference field points at, picked per instance in the Inspector |
| `any <Class>` | `class:<Class>` | every awake node of that class (or a subclass) |

The scene lists these per behavior as `sends: [{ "event", "to" }]`, for events no plain `emits` rule frees. When a behavior's code calls `emit` without a target, the kernel delivers it to every recipient. When the code calls `emit_to` someone else, that's a fault, and the run's delta is dropped. A recipient that is no one right now (an unset reference, nothing touched) is a fault too, so a mistake never fails silently. At load, a `field:` recipient that isn't a reference is `bad-rule`, and a class that isn't in the stage is `dead-trigger`.

## Wrapping (built in)

A node can **become one of its subclasses for a while**, then go back. A Player that touches a Fire Flower becomes a FirePlayer: the FirePlayer's behaviors (shoot fireballs) and values (attack range 8) apply, and after 10 s it is a Player again. This is how power-ups are made. It is a request, like `Change`, and a node only ever changes itself.

- **Forms.** The editor exports, per node, every concrete subclass of its class that some behavior's `wraps into` rule names, as `forms: [{ class, chain, sprite, fields, behaviors, changeable }]`. `fields` holds the values the subclass sets differently or adds. Live state (position, velocity, visibility and kernel-owned fields like health) is never in it. The kernel checks and binds each form's behaviors at load, like the node's own.
- **`Wrap {class, seconds}`**, sent to a node (or to no one: the sender itself), makes it that form. While wrapped, it has the form's chain (so `touch FirePlayer` matches it, and `touch Player` still does), sprite and behaviors. The form's values win over the node's own, even ones set on the instance, and the previous values are saved. `seconds` > 0 unwraps it after that long; 0 = until unwrapped. The sender's contract needs `wraps into <class>`: asking for any other class is a fault. A class the node has no form for is a fault (`kind: "request"`).
- **Stacking.** A further subclass of what it is now stacks (BigPlayer → FirePlayer extends BigPlayer). Any other form first unwraps until what's left is an ancestor of it, so FirePlayer → UmbrellaPlayer swaps. Wrapping in what it already is restarts that wrap's clock.
- **`Unwrap {to}`** undoes one wrap, or every wrap above `to`. A node never goes below the class it was placed as.
- **Unwrapping** puts back exactly the values from before, removes the fields the wrap added, and restores the behaviors. Behaviors present in both keep their cooldowns and run counts.
- **Events.** The node hears `Wrapped {class}` (the class it became) and `Unwrapped {class}` (the one it stopped being).
- **Across stages.** A node moving on to the next stage keeps its wraps, with the time they had left. The editor passes them in the scene as `wrapped: [{ class, left }]` for the one node of the same class there, and they are applied silently at load. A restart or game over starts without them.
- The snapshot shows a wrapped node's `class` and `wraps: [{ class, left }]`. Behaviors read the same through `wrap_left()` / `wrap_length()`.
- **Pooled entities wrap too.** Block drops, shots and spawned entities get `forms` like placed nodes, so a dropped "mystery" item can become one of its subclasses (`runs when Dropped`, `wraps into …`). Spawning a pooled entity again first undoes its wraps silently: it starts as its own class.
- **Pools for forms.** A node's spawn pools also cover what its forms' behaviors spawn (a Hero's FireHero form `spawns Fireball`), since the kernel never creates entities mid-game.

## Pause and slow motion (built in)

Game `time_scale` (0–1, kernel-owned; change it with a `Change` request) sets how often the world runs: 1 = every tick, 0.5 = every other tick, 0 = never. On a frozen tick, only behaviors whose contract says `keeps running while the game is paused` run (and see that tick's key presses); physics, combat, platforms, possessions, animation and every other behavior wait. Nothing is lost while they wait: events from frozen ticks (except `Keyboard.*.held`, up to 1024) are held and delivered once on the next live tick, and a key pressed and released while frozen still reads as `ctx.pressed` / `ctx.released` then. An `enter` behavior that couldn't run yet runs on the first live tick. `Damage` sent while frozen lands then too (nothing fights while paused). `Change` requests still land, so a menu can unpause the game. `ctx.time()` is game time and stops while paused; `ctx.tick()` counts every tick.

## Lists

A field can hold a list of numbers or texts (`textList` / `numberList` in the editor: dialogue lines, shop stock, prices). The scene sends it tagged, `{"list": [...]}`, so a two-item list isn't read as a vec2. Behaviors read items with `list_len` / `list_text` / `list_num` (on `Me` and `Other`) and write a whole list with `out.set_list`. In a condition, a list counts as its length (`stock > 0`). Event data can't carry lists yet.

### Computation

Akimbo is Turing complete. A shipped run is bounded on purpose (a `budget`, no `loop`, `while` or recursion), so the power comes from state that outlives the run and has no fixed size: a list field. `out.list_push_num/text`, `out.list_pop` and `out.list_set_num/text` edit one place in a list for one op however long it is, so a behavior can keep a stack, queue, counter or tape far longer than any single run could rewrite (`set_list` copies the whole list). Edits need the field in `writes`, land after the run's whole-field writes in order, must match the list's item kind and stay within it (`set_*` past the end is a scope fault), and stop at `MAX_LIST_LEN` (1,048,576 items; the one finite bound, like a machine's memory). `engine/crates/behaviors/tests/computation.rs` proves it: a counter machine (registers are list lengths, program is two lists, one instruction per tick) multiplies 40 × 30 under a 12-op budget.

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
| `invulnerable` | Takes no damage at all while on (a powered-up form sets it) | false |
| `knockback` | How hard a touch hit pushes this body away | 6 tiles/s |
| `on_death` | `Disappear`, `Respawn` (spawn point, full health), or `Restart stage` | Restart stage / Disappear |

Attack fields: `attack_damage`, `attack_range` and `attack_cooldown`. A body attacks when its `attack_input` is pressed (the Player's is `attack`: X or J by default) or when a behavior emits `Attack`. It hits rivals in front of it, and the hitbox flashes.

- **Stomp** means: the attacker is falling, and last tick its feet were above the victim's top.
- **Events** for behaviors to build on:
  - `Hit` and `Stomped`: target is the victim, source is the attacker;
  - `Died`: source is the body that died; `x`, `y` say where (a hidden body can't be asked);
  - `RestartStage`: the host reloads the stage.
- **Conditions** gain `alive` and `invincible`.
- **`health` is kernel-owned on any body with a team.** A behavior that writes it is refused at load (`two-writers`); trigger on `Hit`/`Died` instead, or set the team to `Neutral` to manage health yourself.

## Platforms (built in)

Two fields on any Body (`kernel/src/sim.rs`, `move_platforms`). MovingPlatform is just a Body with both:

- **`platform: true`**: other bodies can stand on it and ride it (Deck and Carrying below). A platform that physics or a behavior moves (a falling platform, an elevator) offers its deck where its velocity takes it this tick.
- **A `travel` field**: the kernel drives it along a path, not physics or behaviors.

- **Path.** It travels from where it started (`spawn`) to `spawn + travel` and back once every `period` seconds, easing at both ends. Its `velocity` is set to how far it moved this tick, so behaviors can read it. Gravity and tiles don't affect it.
- **Deck.** Its top edge is a one-way floor for every other body: you land on it if your feet were on or above it before the tick, and jump up through it from below.
- **Carrying.** A body whose feet rest on the deck moves with it. A wall still stops a carried body; the platform goes on without it, and the body falls once it is no longer over the deck.
- It runs before the other bodies each tick, so riders never lag a tick behind.

Not yet: a platform rising into a ceiling doesn't crush or push its rider, and platforms don't stand on each other.

## Possessions (built in)

Possessions are things a body picks up and carries. Each part switches on by a **key field**, not a class (`kernel/src/caps.rs`): `pickup_radius` (holdable), `stack` (an Item), `slots` (an Inventory), `heals` (a Potion), `opens` (a Key), `power` (a PowerUp), `attack` (a Weapon). Any class with that field gets that part. The kernel runs them like combat: they're configured by fields, and need no behavior and no agent. That also lets them change their holder, which a behavior never can. The code is in `kernel/src/possession.rs`, and it runs after combat each tick.

- **Picking up.** A possession with no `owner` is picked up when a visible body with `collects: true` (the Player, or anything else) overlaps its `pickup_radius`. It gets `owner` set to that body, hides, and emits `PickedUp` (source: the body, target: it). One placed with an `owner` already set starts the stage held. The kernel owns `owner` and `visible`.
- **Item** (Key, Potion, …): carried.
  - With an Inventory under the player (a child of it, or owned by it), an item takes a slot, stacking up to `stack` per slot. With no free slot it stays in the world, and the inventory emits `InventoryFull` once while the player stands on it.
  - Picking an item up emits `ItemAdded` (`item`, `slot`).
  - With `drop_on_death`, the inventory drops its items where its holder died.
- **Potion**: drunk as soon as its holder is hurt. It restores `heals` health, never above what the holder started the stage with, then emits `Used` and `ItemRemoved`.
- **Key**: opens a lock block (a palette entry with `lock`) whose `lock` matches the key's `opens`, when its holder touches the block. The block turns into its `becomes` block, or empty. This emits `Unlocked` (`x`, `y`, `block`) and `Used`. A `consumed` key is spent.
- **PowerUp**: used up the moment it's picked up. The kernel sends its holder **`PoweredUp`** (source: the power-up; target: the holder) with `power` (the power-up's `power` field, or its class name when that's empty) and `duration`, and changes nothing else. What a power *does* is the holder's business: a behavior on the holder with `runs when PoweredUp, only if event.power is "FireFlower"` usually sends `Wrap` to itself, becoming a powered-up subclass (FirePlayer: `can_shoot` on; StarPlayer: `invulnerable` on; BigPlayer: a bigger `size`) for `event.duration` seconds ("Wrapping"). Grabbing it again sends `PoweredUp` again, and wrapping in the same class restarts the clock.
- **Weapon**: equipped, replacing the one held before.
  - Swing and Thrust set the holder's `attack_damage`, `attack_range` and `attack_cooldown`, and combat does the hitting.
  - Shoot fires a `projectile` forward on `attack` and spends one `ammo` (-1 = unlimited). The editor exports a pool of hidden projectiles for each Shoot weapon, `<weapon id>:shot:<n>`, because the kernel never creates entities mid-game. It hurts other teams through combat's touch damage.
- **Every projectile (a Body with a `lifetime`) flies the same way**, whether a Shoot weapon fired it or a behavior spawned it (`out.spawn("Spit", at, &[("velocity", aim)])`): straight along the direction it was launched (its velocity at spawn, else its facing) at its `speed`, until it hits a wall, its `lifetime` ends, or it has hit more than `pierce` bodies. Then it hides, and a pooled one goes back to its pool. With `gravity_scale` above 0 it arcs instead and is spent when it lands. Projectiles pass through each other.
  - Attacking with a weapon emits `Attacked` (source: the weapon, target: its holder).

Not yet: choosing which item to use (potions and keys are used automatically), dropping items by hand, or showing how many projectiles are left.

## Renderer

- **Software, pixel-perfect.** It draws into a low-res RGBA framebuffer: 16 px per tile, and the camera's 1280×720 at 4× pixel scale gives a 320×180 frame. The host scales it up with nearest-neighbour sampling.
- **Camera-relative rounding.** Sprites snap to pixels *relative to the camera*, so whatever the camera follows stays perfectly still on screen while the world scrolls by whole pixels.
- **Scenery.** The backdrop is painted in code (`render.rs`, `sky`), not loaded from an image. The scene's `stage.scenery` sets it, from the Stage's Scenery fields:
  - `style`: `Twilight` (stars, moon, mountains, castles, forest, fireflies), `Cavern` (rocks, crystals, motes), `None` (just the tint), or `Auto` (the cavern when a tilemap uses the cave tileset, else twilight).
  - `hidden`: layer names switched off. `parallax`: scales every layer's scroll (0 is a still picture).
  - Every colour is mixed from `stage.background` (the Tint).
  - The editor's picker shows stills from `cargo run -p akimbo-kernel --example scenery_thumbs`; rerun it after changing a backdrop. Custom pictures appear in the picker as coming soon; the kernel doesn't draw images yet.
- **Draw order:** stage scenery, then parallax hills, then non-solid tilemaps, then solid tilemaps (auto-tiled: grass on top, dirt below), then entities sorted by `z_index`, then foreground tilemaps.
- **Entity sprites** come from a `Sprite` child if there is one (`texture` names a registered sprite), otherwise from the class's own sprite (an empty `texture` means the class's). The class sprite is the library's, or a project class's own `sprite`, inherited by its subclasses; the editor sets both from the sprite in the Inspector header. An `Area` is scenery and draws nothing, unless it has a `Sprite` child (so a Checkpoint can show the `checkpoint` brazier). Tilemaps draw per tileset style: `meadow`, `cave` and `frost` (see `TILESETS` in `pixelart.ts`); the Texture and Tileset fields pick from `SPRITE_GROUPS` and `TILESETS`. The renderer honours `flip_x`, `tint`, `visible`, and hides collected pickups.
- **Editor overlays** (selection, Area outlines, the camera frame) are drawn by the host on its own canvas, using the camera transform from `q_snapshot`. Game pixels never include editor chrome.

## Animation

Clips belong to the **art**. The choice of clip belongs to the class's **animation rules** (kernel-run), or to a **behavior**.

- **Art.** A project's own sheets live in the project (`project.art`, drawn or imported in the editor's Art Studio, `model/art.ts`): a picture plus `clips[clip] = { fps, loop, frames }`, all one size and one palette. The editor registers them like built-in art before each scene load, and a project sheet wins over a built-in one of the same name. The built-in art is in `components/pixelart.ts`, `ANIMATIONS[sheet][clip] = { fps, loop, frames }`. Each frame is a palette-keyed grid like any sprite, and helpers (`shiftY`, `squash`, `stretch`, `edit`…) derive frames from a base pose. At load, the editor registers each frame as sprite `<sheet>@<clip>#<i>` and each clip with `q_register_clip`. Adding a clip is just adding an entry. The engine, inspector and previews all pick it up.
- **State.** Every Node2D has an `animation` field (type `clip`, default `idle`). Under D1, exactly one writer sets it: the class's animation rules, or one behavior.
- **Rules.** A class's rules (editor `model/animations.ts`, inherited by subclasses) reach the scene as `animate: [{ clip, when, when_expr }]` per entity and per form. Each tick, after physics and before the clocks (phase 4, `pick_animations` in `sim.rs`), an awake entity with rules sets `animation` to the first clip whose condition holds (`when_expr: null` always holds). A form's rules replace the node's while it's wrapped; a form with none keeps the node's. At load, a condition that doesn't evaluate is `bad-rule` (`<Class> animation`), and a behavior that writes `animation` on an entity with rules is `two-writers`.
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
- No audio. Sprites and clips are pixel grids: the Art Studio draws them or imports PNG strips (quantized to a palette of up to 62 colours). Tilesets are still built in.
