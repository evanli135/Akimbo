# Sprites and animation

Clips belong to the **art**. Which clip plays is a list of **animation rules** (no code), or, for anything rules can't say, a behavior.

Open a node's **Animation** tab in the Inspector to see it all in one place: the sprite it draws, every clip with a live preview, and the rules.

## The pieces

| Piece | Is |
|---|---|
| **Sprite sheet** | A picture plus named clips (`idle`, `run`, `jump`), all one size. Drawn in the Art Studio or built in |
| **`animation` field** | On every Node2D: the clip playing now. Changing it restarts the clip from frame one |
| **Animation rules** | An ordered list on the class: play this clip when this is true. The engine follows it every tick |
| **Animate behavior** | The code alternative: a behavior that writes `animation` itself |

## How a node gets its picture

1. A **Sprite** child, if it has one (its `texture`).
2. Otherwise the class's own sprite, set from the big picture in the Inspector header. Subclasses inherit it.
3. Classes whose icon is editor-only (Area, TextBox) draw nothing unless given a Sprite.

## Sprite fields

| Field | Does |
|---|---|
| `texture` | The sheet it draws |
| `pivot` | Which point of the image sits on the node's position (0.5, 1 is the feet) |
| `tint` | Multiplied over the image; white keeps it as is |
| `anim_speed` | Multiplies every clip's frames per second |
| `flip_x` | Mirrors the art permanently. For facing, use `facing` instead |

## Switching clips with rules

```
play jump   when  not grounded and velocity.y < 0
play fall   when  not grounded
play run    when  abs(velocity.x) > 0.5
play idle   otherwise
```

- **The first rule that holds wins**, top to bottom, checked every tick after physics. Put the most specific clips first; the last rule usually has no condition, so something always plays.
- **Conditions** are the same language as a trigger's `only if`: the node's fields (`health`, your own `is_attacking`), `grounded`, `velocity.x`, `air_time`, `invincible`, `abs(…)`, `and` / `or` / `not`.
- **No code, no ship.** The engine applies them, so editing a rule takes effect the next time you press Play.
- **Inherited.** A subclass follows its parent's rules until you press **Customize** to give it its own. A powered-up form (a FireHero) follows its own if it has some.
- **They own `animation`.** A class with rules can't also have a behavior that writes `animation`: the engine reports `two-writers`. **Use rules instead** in the Animation tab fills in rules from the clips' names (jump, fall, run or walk, idle) and switches the Animate behavior off (removes it, on the class that defines it; undo brings it back).
- **Clips that need a trigger** (a hurt flash, an attack swing): give the class a field the event sets (`hurt_time`), then a rule `play hurt when hurt_time > 0`.
- During Play, the rule that's playing is highlighted.

## Switching clips with a behavior

```
behavior Player.Animate
  runs every tick
  writes animation
  always animation is in clips
  intent: Play jump while rising, fall while falling,
    run when moving on the ground, idle otherwise.
```

- **One writer.** Only one behavior may write `animation`. Put every clip choice in Animate; other behaviors set fields or send events that Animate reads.
- **Writing the same clip every tick is free.** The clip only restarts when the value changes.
- **`always animation is in clips`** makes Ship catch code that asks for a clip the sheet doesn't have.

## Clocks and fallbacks

The engine keeps one clip clock per node. A frame is picked from `time × fps × anim_speed`; looping clips wrap, one-shot clips hold their last frame.

If a clip is missing, the node falls back to `idle`, then to its still picture. Nothing crashes; it just looks wrong.

In Edit mode, idle clips keep playing so you can see them. Everything else waits for Play.

## Built-in sprites

The sprite picker (a Sprite's `texture`, or a class's picture) groups every built-in sheet: heroes, bestiary, slimes, blasts, slime deaths, treasure, props, power-ups, armory, and the extended library in `components/pixelart-library.ts`:

| Group | Sheets |
|---|---|
| Player variants | `fire_player`, `hammer_player`, `umbrella_player` (the Power Lab forms), six skins that share the player's `idle`/`run`/`jump`/`fall` clips (`frost_player`, `shadow_player`, `gold_player`, `ranger_player`, `storm_player`, `royal_player`), and the shots `fireball`, `thrown_hammer` |
| Creatures | `crab`, `owl`, `wisp`, `imp`, `golem`, `mimic` (`chomp`), `beetle`, `snail`, `bee`, `fish` |
| Nature | `tree`, `pine`, `snowy_pine`, `rock`, `bush`, `cactus`, `flowers`, `toadstools` |
| Furnishings | `crate`, `door`, `lantern`, `banner`, `fence`, `cauldron`, `bomb`, `spikes`, `bookshelf`, `lever` (`off`/`on`), `signpost` |
| Loot | `crown`, `ruby`, `emerald`, `sapphire`, `amethyst`, `topaz`, `coin_stack`, `scroll`, `ring`, `amulet`, `goblet`, `money_bag`, `key_ring` |
| Food | `apple`, `cheese`, `drumstick`, `bread`, `pie` |

A player skin is just a picture: a class that uses `frost_player` still needs its own fields and behaviors to act like a frost form.

## Slime deaths

Five ready-made sheets, each with a one-shot `death` clip (Sprite `texture`, group *Slime deaths*): `slime_death` (green goo and candy droplets), `cinder_death` (lava eruption, rising embers), `rime_death` (shattering ice star), `blight_death` (popping bubble, drifting spores) and `regent_death` (gold and confetti).

The sample project plays them with ordinary classes, nothing built in. A slime is hidden the moment it dies, so it can't play its own death; instead a **`DeathFx`** node in the stage listens:

```
behavior DeathFx.Cinder
  runs when Died, only if "CinderSlime" is in event.source.classes
  spawns CinderDeath, up to 4 at a time
  intent: Spawn a CinderDeath where it fell, at the event's x and y.
```

`Died` says where the body died (`x`, `y`), so the effect appears there. Each effect is a `DeathBurst` subclass (`CinderDeath`, …) whose `DeathBurst.Play` plays `death` and goes away after `burst_time`. For your own slime kind: draw a sheet, make a `DeathBurst` subclass with it, and add one `DeathFx` rule.

## Facing

Set `facing` (Left or Right) and the sprite mirrors itself.

## Draw order

Scenery, then background tilemaps, then solid tilemaps, then nodes sorted by `z_index` (higher in front), then foreground tilemaps, then on-screen text.

## See also

The Guide's *Animation* and *Drawing your own art* pages · [Camera and text](camera.md) · `Sprite` in the class reference
