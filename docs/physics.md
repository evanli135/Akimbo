# Bodies and physics

A **Body** is a node that moves and collides: Player, Enemy, a moving platform, an arrow. Anything that isn't a Body (a coin, a goal, a text box) stays where it's put unless a behavior moves it.

## Units

| Quantity | Unit |
|---|---|
| Distance | tiles (16 px of art) |
| Speed | tiles per second |
| Acceleration, gravity | tiles per second² |
| Time | seconds |

**y points down.** Jumping makes `velocity.y` negative. A node's `position` is its **feet**: the bottom-centre of its box.

## What the engine does each tick

1. Moves platforms along their paths.
2. Adds gravity: `stage.gravity × gravity_scale`, capped at the stage's `terminal_velocity`.
3. Moves the body by `velocity`, one axis at a time, stopping at solid tiles and platform decks.
4. Sets `grounded` (standing on something) and `air_time` (seconds since it last was).

The engine owns `position`, `grounded` and `air_time`. Behaviors steer a body by writing **`velocity`**, usually split between owners: Move writes `velocity.x`, Jump writes `velocity.y`.

```
behavior Player.Move
  runs every tick
  reads Keyboard.left, Keyboard.right
  writes velocity.x
  keeps velocity.x between -max_speed and max_speed
  intent: Run left/right from input; accelerate and decelerate smoothly.
```

## Body fields

| Field | Does |
|---|---|
| `size` | The hitbox in tiles, anchored at the feet |
| `collides` | Off: passes through tiles and other bodies |
| `velocity` | Speed and direction. Behaviors write it; the engine integrates it |
| `gravity_scale` | 0 floats, 1 normal, 2 heavy |
| `grounded` | Read-only. Standing on a tile or a platform this tick |

## Tiles underfoot

Blocks change how a body moves through their fields (see [Tilemaps and blocks](tiles.md)):

| Block field | Effect |
|---|---|
| `collision` | Solid, One-Way (land from above, jump up through), or Passable |
| `friction` | Scales every change of velocity while standing on it. Near 0 is ice |
| `bounce` | Launches whatever lands on it that many tiles high |
| `damage` | Hurts bodies on a team that touch it |

A behavior with `reads Tiles` can look at blocks itself: `ctx.block_under()`, `ctx.block_at(p)`, `ctx.solid_at(p)`.

## Platforms

Two fields on any Body make a platform. **MovingPlatform** is just a Body with both set.

- **`platform: true`**: its top edge is a one-way floor for every other body. Riders move with it. A platform moved by physics or a behavior (a falling platform, an elevator) works the same way.
- **`travel`**: the engine drives it from where it started to `start + travel` and back, once every `period` seconds, easing at both ends. Gravity and tiles don't affect it. Its `velocity` is set to how far it moved, so behaviors can read it.

A wall still stops a carried body; the platform goes on without it.

**Not yet:** a rising platform doesn't crush or push its rider into a ceiling, and platforms don't stand on each other.

## Projectiles

Any Body with a `lifetime` flies like a projectile, whether a weapon fired it or a behavior spawned it:

- it flies straight along the direction it was launched (its starting velocity, else its facing) at its `speed`;
- it's spent when it hits a wall, its `lifetime` runs out, or it has passed through more than `pierce` bodies;
- with `gravity_scale` above 0 it arcs instead, and is spent when it lands;
- projectiles pass through each other, and hurt other teams through touch damage.

## Falling out

Leaving the bottom of the stage **is** dying, for any body. Its `on_death` decides what follows: Disappear, Respawn (at its respawn point, full health) or Restart stage. A body with `uses_lives` costs the Game a life.

## See also

[Combat](combat.md) · [Tilemaps and blocks](tiles.md) · `Body` and `MovingPlatform` in the class reference
