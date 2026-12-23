# Traits

A node's **traits** are its fields and their values: `position`, `health`, `max_speed`, `weak_spot`. They're the first tab of the Inspector (labelled **Traits** on an instance, **Fields** on a class; same thing).

## Reading the tab

Fields are grouped by the class that declares them, nearest first:

```
Slime        weak_spot 0.3   crit_bonus 2
Enemy        patrol_speed 2
Body         health 1   team Enemy   contact_damage 1 …
Node2D       position (42, 18)   visible ✓ …
```

A highlighted field is **overridden** here. Click its revert arrow to go back to the inherited value.

| Editing on | Changes | Reverts to |
|---|---|---|
| A class | The default for every instance and subclass that hasn't set its own | The parent class's default |
| An instance | Just this one | The class's value |

## Config vs state

There's only one kind of field. Whether it changes during play depends on the behaviors:

- A field some behavior **writes** is **state**, owned by that behavior. Your value is its starting value.
- A field no behavior writes is **config**: it stays constant.
- Some fields are **kernel-owned** (`position`, `grounded`, a Body's `health`). The engine writes them; behaviors can't.

**Engine badges.** A field with a dashed badge (`Pickups`, `Combat`, `Blocks`…) is one the engine itself reads. Hover it to see what it does. That's how a coin works with no visible code: the Collect behavior sets `collected`, and the engine then hides the coin and counts it. Any class that declares the same field gets the same treatment.

**One writer per field.** Two behaviors can't both write `velocity.x`. If another needs to affect it, it sends an [event](events.md) to the owner.

During Play, the tab shows live values.

## Adding your own

On a class: **Fields → Add field**. Give it a key, type, default, and a short description (the agent reads it).

| Type | For |
|---|---|
| `float`, `int`, `uint`, `bool` | Numbers and switches |
| `vec2` | Positions, sizes, velocities |
| `text`, `enum`, `color` | Labels, choices, colours |
| `textList`, `numberList` | Dialogue lines, shop stock, prices |
| `nodeRef`, `classRef`, `stageRef` | Point at another node, class or stage |
| `asset`, `clip` | Sprites, tilesets, animation clips |

Renaming a field updates every contract, default and instance that uses it. Removing one leaves a visible error wherever it's still used.

Changing a field's **type** sends behaviors that rely on it back to be re-shipped. Tuning a **value** never does.
