# Atoms

Akimbo is meant to work like a language: everything in the Library is made from a handful of parts, and you can make anything else from the same parts. This page lists them.

Why it matters: [PHILOSOPHY.md](../PHILOSOPHY.md).

## The parts

| Part | Is | The full set |
|---|---|---|
| **Values** | What a field holds | number · bool · vec2 · text · reference · list |
| **Atoms** | Nodes the engine itself understands | Node2D · Stage · Body · Tilemap · Block · Sprite · Camera · Keyboard · Mouse · Game |
| **Senses** | What a behavior can perceive | its own fields · input · tiles · other nodes (`nearest`, `other`, references) · events · time · randomness |
| **Verbs** | What a behavior can do | set its fields (a list: push · pop · set one item) · play a clip · emit an event · spawn / despawn · request (`Change`, `Damage`, `Attack`) |
| **Triggers** | When a behavior runs | every tick · every N s · on an event · on touch · on entering · plus `only if …` |
| **Rules** | What a behavior may do | what it touches · when it runs · what values it sets · how much work it does |
| **Composition** | How parts combine | classes and inheritance · fields · events (your own, or library ones with your description and extra data) · parent/child |

### The atoms

| Atom | What only the engine can give it |
|---|---|
| **Node2D** | Being somewhere: position, z-order, visible, animation, text |
| **Stage** | A world: gravity, bounds, scenery |
| **Body** | Physics, collisions with tiles, combat between teams |
| **Tilemap, Block** | The world grid, and what each cell is |
| **Sprite** | A picture for its parent |
| **Camera** | What part of the world reaches the screen |
| **Keyboard, Mouse** | Input |
| **Game** | The run: score, coins, lives, pause |

## Key fields: how the engine knows what something can do

The engine never asks what class a node is (except for atoms). It looks at its **fields**. Set the field and you get the system, whatever your class is called.

In the Inspector, every field the engine reads carries a dashed **engine badge** naming the system (Pickups, Combat, Blocks…). Hover it for what the engine does with the field. The full list is `editor/src/renderer/src/model/engineFields.ts`; a test keeps it in step with the kernel.

### Abilities (on any Body)

| Field | Switches on |
|---|---|
| `collects` | Picks up possessions it touches |
| `bumps_blocks` | Hitting a block from below pops it, breaks it or changes it |
| `breaks_blocks` | Bumping a breakable block breaks it (without it, a bonk). A big form sets it, a small one doesn't |
| `uses_lives` | Dying costs the Game a life (and the camera follows it if there's no Camera) |
| `platform` | Others can stand on it and ride it |
| `attack_input` | This Keyboard input makes it attack |
| `invulnerable` | Takes no damage while on (a star's powered-up form) |
| `travel` | Moves along a path (`period` for a round trip) |
| `lifetime` | Flies like a projectile (`speed`, `pierce`) |
| `team`, `health`, `contact_damage`, `stompable`, … | Combat (ENGINE.md, "Combat") |
| `on_death` | What dying, or falling out of the stage, does |

### Kinds of things

| Field | Makes it | Library class that sets it |
|---|---|---|
| `pickup_radius` | Something that can be picked up | Possession |
| `stack` | An item that takes an inventory slot | Item |
| `slots` | An inventory | Inventory |
| `heals` | Drunk when its holder is hurt | Potion |
| `opens` | Opens matching lock blocks | Key |
| `power` | Used when picked up: its holder hears `PoweredUp` (`power`, `duration`) and decides what it means | PowerUp |
| `attack` | A weapon its holder equips | Weapon |
| `collected` | Counts toward `all_collected` | Collectible |
| `size` / `radius` | Its touch box | Area, Goal / Collectible |
| `text` | Draws text | TextBox |

These names act like reserved words: if you add a field called `heals` to your own class, the engine will treat it as healing.

## The Library, decoded

Every Library class is a composition. None of them can do anything your own class can't.

| Class | Is |
|---|---|
| **Player** | Body + `collects`, `bumps_blocks`, `breaks_blocks`, `uses_lives`, `attack_input: attack`, team Player, + Move/Jump/Animate behaviors |
| **Enemy** | Body + team Enemy, `contact_damage`, `stompable`, + Patrol |
| **MovingPlatform** | Body + `platform`, `travel`, `period`, no gravity |
| **Projectile** | Body + `lifetime`, `speed`, `pierce` |
| **Potion** | Item + `heals` |
| **Collectible** (a coin) | Node2D + `radius`, `collected`, `value`, + a Collect behavior |

### Making a block's drop your own

A block's `drops` field names the item and the kernel places it on top. How it *appears* is up to the item: it receives a `Dropped` event (`x`, `y`, `block`), so a behavior on your own class with `runs when Dropped` can rise out of the block, arc away, bounce or play a clip. Chest loot, shop stock and enemy drops can listen for the same event.

By default, Collectibles and every Possession (items, power-ups, weapons) rise out of the block: the library gives them `PopStart` and `PopRise` behaviors and `Pop Time` / `Rise` fields. Edit those fields, change the behaviors' intent, or write your own. A class with its own behavior that writes `position` should replace `PopRise` rather than add to it (one writer per field).

### Power-ups

A PowerUp carries a name (`power`, defaulting to its class) and a `duration`. Picking it up uses it: the holder hears `PoweredUp` with both. The power's effect lives on the holder, as one behavior per power:

```
behavior Player.FirePower
  runs when PoweredUp, only if event.power is "FireFlower"
  emits Wrap
  wraps into FirePlayer
  intent: Become a FirePlayer for event.duration seconds.
```

FirePlayer is a subclass of Player with `can_shoot` on, so its `Player.Shoot` (only if `can_shoot`) works until the wrap runs out. Speed (a subclass with a higher `max_speed`), grow (a bigger `size`) and a star (`invulnerable`) work the same way. Nothing about a power is built into the engine. [Power Lab](power-lab.md) builds three, with random drops and a timer bar.

### Things that are now one field away

- A dog that fetches items: a Body with `collects: true`.
- A falling platform: a Body with `platform: true` and a behavior that drops it when touched.
- A rideable monster: an Enemy with `platform: true`.
- A crate that dies in a pit: any Body (falling out is dying, and `on_death` decides).
- Two players: two Bodies with `uses_lives` and different `attack_input`s.
- A thrown potion that heals what it hits: your own class with `heals`.

## Computation

Akimbo is Turing complete: fields that persist and a list that can grow (`push`, `pop`, `set one item`, one op each) are all a program needs, run one bounded step per tick. Stacks, queues, interpreters and state machines are things a developer builds, not features we ship. Proof and limits: ENGINE.md, "Computation".

## Still built in (known debt)

These work from fields, but their inner rules live in the engine, so you can tune them, not rewrite them:

- **Combat** (stomps, knockback, invincibility) and **possessions** (inventory stacking, keys, weapons).
- Not yet possible from behaviors: writing tiles, `touch`-enter/exit triggers, querying every node of a class (MVP.md, item 9).

If you hit one of these limits, the fix is a new general part, not a new node.
