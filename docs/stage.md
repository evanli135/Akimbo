# Stage

A **stage** is one level. Each has its own world, settings and tree of nodes. A project has as many as you like and always at least one.

## Working with stages

- **Tabs** in the top bar: click to open, double-click to rename, `+` for a new one, right-click for icon/colour or remove.
- The **root node** of a stage's tree *is* the stage. Select it to edit the stage's settings.
- A **Goal** ends a stage and moves on to its *Next Stage*. Run values (coins, score, lives on the Game global) carry over.

## Stage settings

| Group | Field | Meaning |
|---|---|---|
| Physics | `gravity` | Downward pull, tiles/s² (default 30) |
| | `terminal_velocity` | Fastest anything falls, tiles/s |
| | `time_scale` | Speed of the whole stage |
| World | `bounds` | Size in tiles. Fall out the bottom and you die |
| | `spawn` | Which Player starts here |
| Scenery | `scenery` | Backdrop: Auto, Twilight, Cavern or None |
| | `background` | Tint. Every scenery colour is mixed from it |
| | `scenery_layers`, `scenery_parallax` | Hide layers; how much they scroll |
| Presentation | `music` | Audio asset (not played yet) |

## Units

World space is **tiles**, **y points down**, time is **seconds**. A node's `position` is its **feet** (bottom-centre), not its corner.

## Edit vs Play

| | Edit (stopped) | Play |
|---|---|---|
| World | Frozen; idle animations still loop | Simulated at a fixed 60 ticks/s |
| Camera | Free (pan/zoom) | The stage's Camera |
| You can | Place, move, paint, inspect | Watch live field values, step tick by tick |

Play always starts from what you've built; stopping resets it. While playing, the viewport shows an **engine report**: unshipped behaviors, faults and broken checkpoints, each with a *Go to* button that opens the offending behavior.

## Tiles

Tiles live in a **Tilemap** node. Each tile type is a **block** class (`Ground`, `Ice`, `Spike`, or your own `IcyGround extends Ground`). Pick the Paint tool (`B`), choose a block, drag.

Click a single painted cell to give it one-off values ("make this one special") or to turn it into a new block class.
