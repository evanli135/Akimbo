# The scene tree

Each stage holds a tree of nodes. The root of the tree *is* the stage: select it to edit gravity, bounds and scenery. Everything else hangs under it.

```
Meadow            Stage
├─ Ground         Tilemap
├─ Player         Player
│  ├─ Sprite      Sprite      draws the player
│  └─ Bag         Inventory   holds what the player picks up
├─ Enemies        Directory
│  ├─ Slime 1     Slime
│  └─ Slime 2     Slime
├─ Camera         Camera      follow → Player
└─ Flag           Goal        next_stage → Caves
```

Globals (Keyboard, Mouse, Game, Save) live outside every stage. There's one of each per project and any behavior can read them.

## What parenting means

Parenting is mostly organization. A child doesn't move with its parent, and it doesn't inherit its parent's fields. A few pairings mean something to the engine:

| Child | Under | Does |
|---|---|---|
| **Sprite** | any node | Draws that node, instead of its class's own picture |
| **Inventory** | a Body | Items the body picks up go into it |
| **Directory** | anywhere | Just a folder. Use it to group things |

To point at another node, use a **reference field** (`nodeRef`), not the tree. A Camera's `follow`, a Goal's `next_stage` and a Spawner's `template` are all references, picked per instance in the Inspector.

## How a node gets its values

An instance only stores what it overrides. When the engine needs `Slime 2.speed`, it looks in order:

1. the instance's own value, if it set one;
2. the project's default for `Slime`, then `Enemy`, then `Body`… up the class chain;
3. the default the field was declared with.

The first one found wins. When the stage loads, every instance is resolved this way and handed to the engine with its values filled in. That's why changing a class default changes every instance that didn't override it.

## Reading another node

A behavior reaches other nodes in four ways, and each needs a `reads` rule (except a touch):

| Way | Contract | Gets |
|---|---|---|
| A reference field | `reads follow` | The node it points at |
| The nearest of a class | `reads Coin` | The closest awake Coin |
| What it's touching | `runs on touching Player` | The node being touched (`other`) |
| An event's sender | `runs when Hit` | `event.source.<field>` in conditions |

It can **read** them, but it can only **write** itself. To change another node, send it an event and let its own behavior react, or send the engine a request (`Damage`, `Change`).

## Names, ids and classes

- The **name** ("Slime 2") is for you. Rename freely; nothing depends on it.
- The **class** is what the engine and every contract talk about.
- `classes` in a condition lists what a node is right now, most specific first, including a form it's wrapped in: `"FirePlayer" is in classes`.

## See also

[Nodes](nodes.md) · [Traits](traits.md) · [Stage](stage.md) · [Forms](forms.md)
