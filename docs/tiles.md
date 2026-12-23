# Tilemaps and blocks

The ground, walls, spikes and question blocks of a level are **painted**, not placed. A **Tilemap** holds the grid. Each kind of tile is a **block** class.

## Tilemap

| Field | Does |
|---|---|
| `palette` | The blocks this map is painted with. Each gets one character in the grid |
| `cells` | The painted grid, row by row. Use the Paint tool rather than typing |
| `special` | Single cells with their own values |
| `tileset` | The art: meadow, cave or frost |
| `layer` | Solid, One-Way, Background (behind, no collision) or Foreground (in front) |
| `collision` | Off: bodies pass through every tile |

Paint with `B`: pick a block, drag. `⌥`-drag erases. A stage can have several tilemaps: one for solid ground, one for background decoration.

## Blocks are classes

A block is a class like any other, but its instances are light: one character per cell, with no name, position or behaviors of its own. That's what lets a level have thousands of them.

| Block | What it sets |
|---|---|
| Ground | Solid |
| Ice | `friction` near 0 |
| Spike | `damage` |
| Spring | `bounce` |
| Ledge | One-Way |
| Brick | `breakable` |
| Treasure Block | `drops`, `becomes` Spent Block |
| Lock Block | `lock` (opened by a matching Key) |

To make your own, right-click a block in the Library → **New subclass** and change its fields: a Spring that bounces higher, a Spike that does 2 damage. A subclass of Ground with its own picture draws that picture (a **?** block, a spent block); see *How to: Treasure Block* in the Guide.

## Block fields

| Field | Does |
|---|---|
| `collision` | Solid · One-Way (land from above, jump up through) · Passable |
| `friction` | Traction underfoot. 1 is normal ground; near 0 is slow to start and slow to stop |
| `bounce` | Launches whatever lands on it this many tiles high |
| `damage` | Hurts any body on a team that touches it |
| `breakable` | Breaks when hit from below by a body that `breaks_blocks` |
| `drops`, `drop_count` | What pops out on top when hit from below |
| `becomes` | What it turns into once used up |

## Hitting blocks from below

A body with `bumps_blocks` (the Player has it) that hits a block from below:

1. sends `Bumped` (`x`, `y`, `block`) to everyone;
2. then, depending on the block: its drop pops out, it breaks (only for a body with `breaks_blocks`, otherwise a bonk), or it turns into its `becomes` block.

That's how a small player bonks bricks and a big one breaks them: BigPlayer turns `breaks_blocks` on, Player leaves it off.

## Drops

The engine takes the dropped item out of a hidden pool, makes it visible and places it on top of the block, then sends it **`Dropped`**. How it *appears* is the item's own business: a behavior that `runs when Dropped` can make it rise out, arc away or bounce. Collectibles and possessions come with `PopStart` and `PopRise` behaviors that do the classic rise; edit their fields or replace them.

## One special cell

Click a single painted cell to give just that one different values, like what this particular Treasure Block drops. Or turn it into a new block class.

## Your own block fields

Fields you add to a block class do nothing by themselves. A body's behavior that `reads Tiles` reads them from the block it stands on and decides what they mean:

```
behavior Player.Slide
  runs every tick
  reads Tiles
  writes velocity.x
  intent: On a block with slippery on, keep sliding in the direction of travel.
```

**Not yet:** behaviors can't write tiles, and tiles are square (no slopes, water or vines).

## See also

[Physics](physics.md) · [Pickups and possessions](possessions.md) · `Block` and `Tilemap` in the class reference
