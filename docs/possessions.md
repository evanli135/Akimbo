# Pickups and possessions

Two families of things get picked up:

- **Collectibles** (coins, gems) are counted. Touching one collects it, adds its `value` to Game, and hides it.
- **Possessions** (keys, potions, power-ups, weapons) are *held*. They get an owner and do something for it.

Possessions are run by the engine from fields, because they change their holder, which a behavior never can.

## Who picks things up

A visible body with **`collects: true`** picks up any possession whose `pickup_radius` it overlaps. The possession gets `owner` set, hides, and sends `PickedUp` (source: the body). The Player has `collects` on. So could a dog that fetches.

Place a possession with `owner` already set and it starts the stage held.

## What each one does

The engine knows what a possession is by the field it declares, not by its class name:

| Field | Makes it | Library class |
|---|---|---|
| `pickup_radius` | Something that can be picked up | Possession |
| `stack` | An item that takes an inventory slot | Item |
| `slots` | An inventory | Inventory |
| `heals` | Drunk as soon as its holder is hurt | Potion |
| `opens` | Opens Lock Blocks with a matching `lock` | Key |
| `power` | Used at once: the holder hears `PoweredUp` | PowerUp |
| `attack` | A weapon the holder equips | Weapon |

Declare the same field on your own class and you get the same treatment.

## Inventory

Put an **Inventory** under a body (as its child). Items the body picks up take a slot, stacking up to `stack` per slot.

| Event | When |
|---|---|
| `ItemAdded` (`item`, `slot`) | An item went into a slot |
| `ItemRemoved` (`item`, `slot`) | It left (used, dropped, spent) |
| `InventoryFull` | Something was touched with no free slot. It stays in the world |

With `drop_on_death`, the items fall where the holder died.

## Keys and potions

- **Key**: when its holder touches a Lock Block whose `lock` matches the key's `opens`, the block turns into its `becomes` block (or nothing). Sends `Unlocked` and `Used`. A `consumed` key is spent.
- **Potion**: drunk the moment its holder is hurt. Restores `heals` health, never above what the holder started with.

## Power-ups

A PowerUp only carries a name (`power`, defaulting to its class name) and a `duration`. Picking it up uses it at once: the holder hears **`PoweredUp`** with both, and nothing else changes. What the power *means* is a behavior on the holder, usually becoming a powered-up subclass for a while ([Forms](forms.md)):

```
behavior Player.FirePower
  runs when PoweredUp, only if event.power is "FireFlower"
  emits Wrap
  wraps into FirePlayer
  intent: Become a FirePlayer for event.duration seconds.
```

## Weapons

Picking up a weapon equips it, replacing the one held before.

| `attack` | Does |
|---|---|
| Swing, Thrust | Sets the holder's `attack_damage`, `attack_range` and `attack_cooldown`; combat does the hitting |
| Shoot | Fires its `projectile` forward and spends one `ammo` (-1 never runs out) |

Each attack sends `Attacked` to the holder. A Shoot weapon gets a hidden pool of projectiles when the stage loads.

## Giving someone something

No request needed: spawn the possession on top of them and the engine picks it up on touch.

**Not yet:** choosing which item to use (keys and potions are used automatically), dropping items by hand.

## See also

[Forms](forms.md) · [Tilemaps and blocks](tiles.md) (drops) · `Possession`, `Item`, `Weapon` in the class reference
