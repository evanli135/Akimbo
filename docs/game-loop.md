# The game loop

Akimbo runs at a fixed **60 ticks per second**. Every tick runs the same steps in the same order, so a run with the same input always plays out the same way. That's why Ship can test an agent's code by simply playing the game.

## One tick, step by step

| # | Step | What happens |
|---|---|---|
| 1 | **Input** | Keys become named inputs (`jump`, `left`) and `Keyboard.<input>.pressed / released / held` events |
| 2 | **Behaviors** | Every behavior whose trigger fires runs once, reading a snapshot of the world |
| 3 | **Apply** | Each behavior's changes are checked against its contract and merged in. Rules are enforced here |
| 4 | **Physics** | Moving platforms travel, then gravity, velocity and tile collisions. `grounded` and `air_time` are set |
| 5 | **Touches** | Overlaps are worked out for the next tick's `on touching` triggers |
| 6 | **Engine systems** | Combat, then possessions (pickups, keys, potions, weapons), then field limits |
| 7 | **Events** | Everything emitted this tick is queued for the next one |

Two consequences worth remembering:

- **Events arrive next tick.** A behavior that emits `Scored` on tick 10 wakes its listeners on tick 11. Input events are the exception: they're made in step 1 and seen the same tick.
- **Order between behaviors doesn't matter.** Every behavior reads the same snapshot, and no two behaviors may write the same field, so it makes no difference which runs first.

## A behavior's run

A behavior is a pure function: `(world snapshot, this node) → proposed changes`. It can't change anything directly. It hands back a list of changes (set a field, play a clip, emit an event, spawn, despawn) and the engine decides what lands.

During **Apply**, each proposal is checked:

| Check | If it fails |
|---|---|
| Writes only fields its contract `writes` | The whole run is dropped and a fault is reported |
| Emits only events its contract `emits` or `sends` | Same |
| Spawns only classes its contract `spawns`, within the pool size | Same |
| `keeps F between A and B` | The value is clamped |
| `changes F by at most N per second` | The change is cut short (before clamping) |

A fault only affects that one behavior on that one tick. Everything else keeps running.

### Runs that change nothing don't count

A run that looked around and returned nothing (no write, emit, spawn or despawn) doesn't start a cooldown, isn't counted by `runs at most`, and isn't judged by `after running` checkpoints. So a chest that ignores far-away `interact` presses can still open once.

## Triggers

| Trigger | Fires |
|---|---|
| `runs every tick` | Every tick |
| `runs every N s` | On a timer of its own |
| `runs when X` | When event X was sent last tick (or by input this tick) |
| `runs on touching K` | While this node overlaps a node whose class is K or a subclass of it |
| `runs when the stage starts` | On the first tick only |

Any trigger can add `, only if <condition>`. The engine checks the condition before calling the code, so the code never runs for nothing. A behavior runs at most once per tick, however many events match: all of them arrive together.

Timing rules only ever **hold a behavior back**. Nothing in a rule makes a behavior run.

| Rule | Effect |
|---|---|
| `waits at least N s between runs` | A cooldown after each run that changed something |
| `waits N s after appearing before it first runs` | A cooldown it starts with, at load and on every spawn |
| `runs at most N times` | Counted per node; spawning resets the count |
| `keeps running while the game is paused` | Still runs when Game `time_scale` is 0 |

## Loading: checked before the first tick

Before Play starts, every contract is checked against its shipped code and against the stage. Errors switch that behavior off for the run; nothing else is affected. The play report lists each one with a *Go to* button.

| Code | Level | Means |
|---|---|---|
| `stale` | error | Trigger, reads, writes or emits changed since the code was shipped. Ship again |
| `two-writers` | error | Another behavior on this node already writes that field. The first one keeps it |
| `unknown-field` | error | A declared write can't land (`veloctiy.x`) |
| `bad-rule` | error | A rule names a field that isn't a number, or a bound that doesn't evaluate |
| `outdated` | warning | Only the intent, checkpoints, goals or rule numbers changed. It runs: the engine reads those from the contract |
| `unverified` | warning | The code isn't the exact code the last ship verified |
| `dead-trigger` | warning | Nothing in this stage sends that event, or has that class to touch |
| `unknown-read` | warning | A read names nothing in this stage |
| `bad-check` | warning | A checkpoint can't be evaluated, so it's skipped |

## Checkpoints, live

Checkpoints are checked while the game runs:

| Checkpoint | Checked |
|---|---|
| `when E fires, P` | At the start of the tick E is delivered |
| `after running, P` | At the end of a tick the behavior ran in, after requests and limits landed |
| `always P` | At the end of every tick |

A broken checkpoint is reported once, when it starts failing, as a fault against its behavior. Nothing is rolled back: checkpoints are evidence for Ship, rules are what the engine enforces.

## Pause and slow motion

Game `time_scale` decides how often the world runs: 1 is every tick, 0.5 every other tick, 0 never. On a skipped tick only behaviors marked `keeps running while the game is paused` run, so a pause menu can still read input and send `Change time_scale to 1`. `ctx.time()` stops while paused; `ctx.tick()` keeps counting.

## Hidden, gone and spawned

| State | Drawn | Touched, found by `nearest` | Runs behaviors |
|---|---|---|---|
| Visible | yes | yes | yes |
| `visible: false` | no | no | **yes** |
| Gone (collected, died and disappeared, despawned) | no | no | no |

Hidden nodes keep running, so a dialogue box or a chest can show itself again.

The engine never creates nodes during play. A contract that says `spawns Arrow, up to 6 at a time` gets a pool of six sleeping Arrows when the stage loads. Spawning wakes one, resets it to its starting values, puts it where you asked and sends it `Spawned`. Despawning (or hiding a spawned node) puts it back. If the whole pool is out, the spawn does nothing.

## See also

[Behaviors](behaviors.md) · [Events](events.md) · [Script reference](../SCRIPT.md) · [Engine internals](../ENGINE.md)
