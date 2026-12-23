# Engine Code

The bottom of the Inspector has two views of the selected class:

| View | Shows | Who it's for |
|---|---|---|
| **Akimbo Script** | The class as plain-English contract text | Exactly what its agent is given |
| **Engine code** | The Rust each behavior was shipped as | Exactly what the engine runs |

The highlighted lines follow the open tab (Traits → fields, Behaviors → behaviors, Events → senders and listeners). **Copy** puts either on the clipboard.

## Akimbo Script

A text view of the class. It isn't a separate program: it prints from the contract and parses back to it.

```
class Slime extends Enemy
  field weak_spot: number = 0.3   # top fraction that counts as the head

behavior Slime.Crit
  runs when Hit, only if event.height is at least 1 - weak_spot
  emits Damage
  intent: A hit on the head takes crit_bonus extra health from this slime.
```

## Engine code

One Rust function per behavior. Unshipped ones say so.

```rust
use akimbo_kernel::api::*;

/// Player.Move: run left/right from input; accelerate and decelerate smoothly.
pub fn player_move(ctx: &Ctx, me: &Me, out: &mut Out) {
    let dir = ctx.axis("left", "right");
    let target = dir * me.num("max_speed");
    let vx = approach(me.vec2("velocity").x, target, me.num("acceleration") * ctx.dt());
    out.set_num("velocity.x", vx);
}
```

Every behavior has the same shape: **look at the world, look at yourself, propose changes.** It's a pure function. Nothing happens until the engine applies `out`, and only within the contract.

| Argument | Is | Common calls |
|---|---|---|
| `ctx: &Ctx` | The world, read-only. Every read is checked against `reads` | `dt()`, `time()`, `rng()`, `pressed("jump")`, `axis("left","right")`, `solid_at(p)`, `block_under()`, `nearest("Player")`, `other()`, `events()` |
| `me: &Me` | This node, read-only. Always allowed | `num("speed")`, `bool(..)`, `vec2(..)`, `text(..)`, `list_text(..)`, `position()`, `grounded()`, `faces_left()`, `wrap_left()`, `wrap_length()` |
| `out: &mut Out` | The changes it proposes | `set_num("velocity.x", v)`, `set_text(..)`, `play("run")`, `emit(..)`, `emit_to(..)`, `spawn("Arrow", at, fields)`, `despawn()` |

Helpers: `Vec2`, `approach`, `lerp`, `clamp`, `sign`. Full list: [ENGINE.md → Behavior API](../ENGINE.md#behavior-api-what-behavior-code-sees).

## What happens if code misbehaves

| It… | The engine |
|---|---|
| Reads something not in `reads` | Faults; that behavior's changes this tick are dropped |
| Writes a field not in `writes`, or emits/spawns undeclared | Same |
| Sets a value outside a `keeps … between` rule | Clamps it |
| Panics | In verification (a native build), catches it as a local fault, and Ship doesn't ship the code. The editor's wasm engine is built with `panic = "abort"`, so a panic there stops the game: verification is what keeps panicking code out |
| Was written for an older contract | Switches it off at load (`stale`) |

Faults show up in the viewport's engine report and the behavior's badge. The rest of the game keeps running.

## Where the files live

```
engine/
  crates/kernel/          the engine: physics, combat, renderer, rule enforcement (hand-written)
    src/api.rs            the behavior API above
  crates/behaviors/
    src/nodes/<class>/    one .rs file per behavior (agent-written)
      mod.rs              signatures, generated from contracts. Don't edit
  akimbo.lock.json        what was verified, for which contract
```

You can read agent code but shouldn't hand-edit it: the next ship may replace it, and an edit shows as `unverified` until Ship re-verifies it.

## Running the engine without the editor

```sh
cd engine && cargo test                                                   # kernel tests
cargo run -p akimbo-behaviors --example check -- scene.json              # load-time contract checks
cargo run -p akimbo-behaviors --example play  -- scene.json 30 player@idle  # scripted play
```

`window.__akimboScene` in the editor's dev tools holds the last scene sent to the engine, ready to save as `scene.json`.
