# Akimbo Script

Akimbo Script is plain-English text for a node's contracts. It's a **view of the Contract IR, not a separate program** (CONTRACTS.md D12):

- every sentence is one row in the Inspector, and every row prints as one sentence;
- there are no variables, loops or functions to define;
- edit rows or enter individual sentences in the Inspector. The class Script view is a read-only rendering of those edits.

```
behavior Player.Jump
  runs every tick
  reads Keyboard.jump
  writes velocity.y
  always velocity.y is at least -20
  goal in jump_once: jumps between 3 and 4 tiles high
  goal in jump_once: stays airborne between 0.5 s and 0.8 s, weight 0.5
  intent: Variable-height jump; release early to cut it short. Honour coyote_time after leaving a ledge and jump_buffer before landing.
```

Code: `editor/src/renderer/src/model/script/`. `expr.ts` handles conditions, `contract.ts` handles sentences. Tests: `cd editor && npm test`.

## Sentences

One per line. Indentation doesn't matter, and `#` starts a comment. Comments aren't kept, because the IR is what's stored.

| Kind | Sentence |
|---|---|
| Header | `behavior Name` or `behavior Owner.Name` |
| Trigger | `runs every tick` · `runs every 1.5 s` · `runs when Damaged` · `runs on touching Player` · `runs when the stage starts` |
| Rules: what it can touch | `reads Keyboard.left, Keyboard.right` · `writes velocity.x` · `emits Died` · `spawns Arrow, up to 6 at a time` |
| Rules: when it can run | `waits at least 1 s between runs` · `waits 0.5 s after appearing before it first runs` · `runs at most 1 time` · `keeps running while the game is paused` (a run that changes nothing doesn't count) |
| Rules: which values it can set | `keeps velocity.x between -max_speed and max_speed` · `keeps health no lower than 0` · `keeps speed no higher than max_speed` · `changes velocity.x by at most 30 per second` |
| Rules: how much work it can do | `uses at most 2000 operations each run` |
| Checkpoints | `always <condition>` · `when <Event> fires, <condition>` · `after running, <condition>` · `before running, remember <name> as <value>` (for `after running` checkpoints: `after running, health is prev_health + 1`) |
| Goals | `goal in <scenario>: <goal sentence>[, weight N][, required]` |
| Intent | `intent: free text` |

Lists accept commas or `and`, and `nothing` means an empty list. Numbers can carry their unit (`0.4 s`, `3 tiles`).

**Rule, checkpoint and goal sentences come from the item registry** (`contracts.ts`). Each item type's `template`, e.g. `keeps {field} between {min} and {max}`, is both how it prints and how it parses. Registering a new item type with `registerItem` gives it a sentence with no parser changes.

Built-in goal sentences:
- `jumps between A and B tiles high`
- `stays airborne between A and B`
- `reaches top speed in A to B`
- `turns around within T of hitting a wall`
- `can reach Goal`
- `stays within N tiles of follow`
- `keeps at least N tiles from Player`
- `touches Player at most N times`

## Conditions

| English | Symbols also accepted | Meaning |
|---|---|---|
| `a is b`, `a is not b` | `==`, `=`, `!=` | equal / not equal |
| `a is at least b`, `a is at most b` | `>=`, `<=` | |
| `a is above b`, `a is below b` | `>`, `<` | |
| `a is between lo and hi` | | inclusive range |
| `a is within d of b` | | `distance(a, b) <= d` |
| `a is in set`, `a is not in set` | | membership (`animation is in clips`) |
| `touching Enemy` | | overlapping a node of that class |
| `and`, `or`, `not` | `&&`, `\|\|`, `!` | `not` binds tighter than `and`, which binds tighter than `or` |
| `+ - * /`, `( )` | | arithmetic |
| `solid(p)`, `distance(a, b)`, `abs`, `min`, `max`, `all_collected` | | built-in functions |

Names are the node's fields (`velocity.x`, `max_speed`) plus runtime values (`grounded`, `air_time`, `spawn`, `time`, `anim_time`, `clips`, `stuck`, `all_collected`). A reference field like `follow` means its target's position. Strings use quotes: `facing is "Left"`.

**Canonical form.** Every condition is stored as canonical English, so `velocity.y >= -20` is saved as `velocity.y is at least -20`. Printing adds parentheses only where they're needed.

**Engine-ready tree.** Parsing produces an `Expr` tree (`expr.ts`), for example `{ "k": "ge", "a": { "k": "name", "path": "velocity.y" }, "b": { "k": "num", "v": -20 } }`. That JSON is what the kernel evaluates for clamp bounds and checkpoints (ENGINE.md, "Checkpoints").

## In the Inspector

You don't have to open a script to use the language:
- **Adding a rule, checkpoint or goal:** every contract section ends in a **+ add** box. Pick a sentence shape from the list, or type the whole sentence (`keeps velocity.x between -speed and speed`, `in idle: stays airborne between 0.4 and 0.7 s`) and press Enter. It's parsed with this grammar, and mistakes come back with the closest shape.
- **Condition fields** complete as you type: the node's fields, runtime names, functions, and the English phrases (after a value: `is at least`, `is between … and …`). Ctrl+Space shows everything.
- **Every other choice is a type-or-pick box** (fields, events, targets, triggers, scenarios, enum fields, node references). Focus it to see everything, type to filter fuzzily, and press Enter or Tab to accept. Event boxes also accept a new name.

## Errors

The parser never gives up on a whole script. Each line that doesn't parse is reported with its line number and, when it can guess, the sentence shape you probably meant:

```
line 8: I don't understand `keep velocity.y betwen 0 and 1`
        did you mean: keeps {field} between {min} and {max}
```

## Roadmap

1. ~~Grammar, printer, parser, round-trip tests~~ (done)
2. ~~Kernel evaluator for `Expr` trees; clamps move onto it~~ (done: `kernel/src/expr.rs`)
3. ~~Checkpoints evaluated live in Play, reported as faults~~ (done: ENGINE.md "Checkpoints")
4. Scenarios as scripts (`hold jump for 0.1 s`), measures, `q_verify`, `check` command, real ship badges
5. Editor: Script tab per behavior, query console (`find Enemy where speed is above 3`, `which behaviors write velocity`)

## Trigger conditions

Any trigger can end with `, only if <condition>`:

```
runs when Hit, only if event.height is at least 1 - weak_spot
runs on touching Player, only if other.health is above 0
runs every tick, only if grounded
```

The kernel evaluates the condition before the behavior runs, so the code
doesn't repeat it. `event.<data>` reads the firing event's declared data, and
`other.<field>` reads the touched node. `event.from_me` / `event.to_me` say whether this node sent or received the event, `event.source.<field>` / `event.target.<field>` read the sender or receiver, and `classes` is a node's classes right now (`runs when Bumped, only if "BigPlayer" is in event.source.classes`). See EXTENDING.md.

