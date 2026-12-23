# Forms (wrapping)

A node can **become one of its own subclasses for a while**, then go back. A Player that grabs a Fire Flower becomes a FirePlayer: FirePlayer's values and behaviors apply, and ten seconds later it's a Player again. Power-ups, transformations and stances are all built this way.

## Making a form

1. Make the subclass: Player → **New subclass** → `FirePlayer`.
2. Give it what's different: a `can_shoot` field turned on, a new sprite, a higher `max_speed`, `invulnerable`.
3. On the Player, add a behavior that wraps into it:

```
behavior Player.FirePower
  runs when PoweredUp, only if event.power is "FireFlower"
  emits Wrap
  wraps into FirePlayer
  intent: Become a FirePlayer for event.duration seconds.
```

The `wraps into` rule names the forms this behavior may ask for. Asking for any other class is a fault.

## While wrapped

- Its class chain is the form's: `on touching FirePlayer` matches it, and so does `on touching Player`.
- The form's values win over the node's own, even ones set on the instance. The old values are saved.
- It draws with the form's sprite and runs the form's behaviors.
- Live state (position, velocity, visibility, health) carries over untouched.
- Its behaviors (and anyone reaching it with `nearest`) can read how long is left: `wrap_left()` and `wrap_length()` in [engine code](engine-code.md). A timer bar is `wrap_left() / wrap_length()`.
- Things a form spawns are ready beforehand: a Hero's spawn pools include its FireHero form's fireballs.
- Block drops, shots and spawned things can wrap too. A drop can become one of its subclasses the moment it's dropped: that's how [Power Lab](power-lab.md) makes a block's power random.

## Requests

| Request | Does |
|---|---|
| `Wrap {class, seconds}` | Become that form. `seconds` > 0 unwraps after that long; 0 lasts until unwrapped |
| `Unwrap {to}` | Undo one wrap, or every wrap above `to` |

A node only ever wraps itself (send it to no one, or to yourself). It never goes below the class it was placed as.

## Stacking

- Wrapping in a subclass of the current form **stacks**: BigPlayer → FirePlayer (if FirePlayer extends BigPlayer).
- Wrapping in anything else first unwraps until what's left is an ancestor of it: FirePlayer → UmbrellaPlayer **swaps**.
- Wrapping in what it already is **restarts the clock**.

Unwrapping puts back exactly the values from before and restores the behaviors. Behaviors in both forms keep their cooldowns and run counts.

## Events

| Event | Data |
|---|---|
| `Wrapped` | `class`: the form it became |
| `Unwrapped` | `class`: the form it stopped being |

## Across stages

Reaching a Goal keeps the wraps, with the time they had left. A restart or game over starts without them.

## Recipes

| Power | Form sets |
|---|---|
| Mushroom → BigPlayer | a bigger `size`, `breaks_blocks` on. On `Hit` while big, `Unwrap` |
| Star → StarPlayer | `invulnerable` on, for 10 s |
| Feather → FloatPlayer | a lower `gravity_scale` |
| Copy ability → SwordKirby | an `attack_damage`, a different sprite |

## See also

[Pickups and possessions](possessions.md) · [Nodes](nodes.md) (inheritance)
