# Nodes

Everything in a game is a node: the player, a coin, a tilemap, the camera, the keyboard.

## Class vs instance

| | **Class** | **Instance** |
|---|---|---|
| Is | The logic: fields, defaults, behaviors | One placement of a class in a stage |
| Stores | Default values, behaviors, events | **Only the values it overrides** |
| Example | `Slime` | "Slime 3" at (42, 18) |

An instance reads everything it doesn't override **live** from its class. Change `Slime.speed` and every slime that hasn't set its own speed changes too. Behaviors always come from the class: every instance runs the same code.

The Inspector tells you which you're editing with a **Class** / **Instance** / **Global** badge. `C` jumps from an instance to its class.

## Inheritance

Classes extend each other: `Slime → Enemy → Body → Node2D`. A subclass gets its parent's fields, events and behaviors, and can:

- set **different defaults** (a faster Enemy);
- **add** fields and events;
- **override** an inherited behavior (copy and edit) or **switch it off**.

Make one with *New subclass* (`⌘⇧N`). Built-in classes take added fields and events too, but their own fields stay fixed.

## Globals

A **global** class has exactly one instance per project, outside every stage. Any behavior can read it or react to its events.

| Global | What it holds |
|---|---|
| **Keyboard** | The input map (`jump → Space, W`) and input events |
| **Mouse** | Pointer position and click events |
| **Game** | Run values: coins, score, lives, `time_scale` (pause) |
| **Save** | What persists between sessions |

## The main families

| Family | Examples | Notes |
|---|---|---|
| Core | Stage, Node2D, Camera | Node2D gives position, scale, z-index, `visible`, `animation` |
| Visual | Sprite, TextBox, Particles | Sprite children set how a node is drawn |
| Terrain | Tilemap, blocks (Ground, Ice, Spike, Brick…) | Blocks are **painted**, not deployed, and run no behaviors |
| Body | Player, Enemy, Goblin, Bat, MovingPlatform | Has physics and built-in combat (team, health, stomps) |
| Possession | Key, Potion, PowerUp, Sword, Bow, Inventory | Picked up and run by the engine from fields |
| Logic | Collectible, Goal, Area, Checkpoint, Spawner, Hazard | Triggers and flow |

Much of a platformer — physics, combat, platforms, pickups, text — is done by the engine from **fields alone**, no behavior needed. Behaviors are for what's unique to your game.

None of these classes is special. The engine recognizes what a node can do by its fields (`collects`, `platform`, `heals`…), never by its class name, so your own class can do anything a Library class does. See [Atoms](atoms.md).

## Hidden isn't gone

`visible: false` stops a node being drawn or touched, but **it keeps running its behaviors**, so it can show itself again. Only despawned nodes sleep.
