# Extending Akimbo: your own mechanics

Akimbo has no special support for most mechanics, and doesn't need it. Four
general pieces cover them. Each is declared in the editor and enforced by the
engine.

| Piece | Where | What it gives you |
|---|---|---|
| **Fields** | Any class (or one of its instances) → Fields → *Add field* | Anything a class needs to know or remember: `weak_spot`, `crit_bonus`, `ammo`, `combo_count`. Each instance can override them, agents see what they mean, and you can watch them live during Play. |
| **Events with data** | Any stage class → Events → *Add event* | Things that happen, and what you need to know about them: `Scored {points}`, `Parried {timing}`. A behavior sends one with `emits`; the engine refuses data the event doesn't declare. |
| **Trigger conditions** | A behavior's trigger → *+ only if…* | `runs when Hit, only if event.height is at least 0.7`. The engine checks it before the behavior runs, like a rule. Event triggers can read the event's data (`event.*`); touch triggers can read the touched node (`other.*`). |
| **`Damage`** | `emits Damage` | Take health from any body directly, on top of built-in combat: bonus damage, poison, traps, crits. |

Built-in events already carry data. `Hit` and `Stomped` carry `amount`, `kind`
(`touch`, `stomp`, `attack`), `height` (0 = feet, 1 = top of the head) and
`side` (-1 left … 1 right).

Built-in classes (Player, Enemy, Body, …) take added fields and events too; their own fields stay fixed. The bottom of the Inspector shows the class as Akimbo Script (what its agent is given) and, under **Engine code**, the Rust the engine actually runs.

## Worked example: a critical hit box

"Hitting a slime on the head does extra damage."

1. Select the **Slime** class. On **Fields**, add `weak_spot` (number, 0.3, "top fraction of the body that counts as the head") and `crit_bonus` (number, 2).
2. On **Behaviors**, add a behavior **Crit**:

   ```
   behavior Slime.Crit
     runs when Hit, only if event.height is at least 1 - weak_spot
     emits Damage
     intent: A hit that lands on the head takes crit_bonus extra health from this slime.
   ```
3. Press **Ship**.

The agent writes about five lines: send `Damage` with `crit_bonus` to itself.
It doesn't check the hit height, because the engine already did. A slime with a
bigger head is one field away (`weak_spot` 0.5 on that instance).

This was shipped for real by a Claude agent, verified on the first try. The
engine test `critical_hit_from_fields_a_trigger_condition_and_damage` and the
editor test "critical hit box, assembled from …" keep it working.

## The same pieces, other ideas

- **Combo finisher:** field `combo` (written by a behavior on `Hit` from the player), then a behavior that runs when Hit, only if `combo is at least 3`, and emits `Damage`.
- **Backstab:** runs when Hit, only if `event.side * facing_sign > 0`, using a field the patrol behavior keeps up to date.
- **Poison puddle:** an Area subclass whose behavior runs on touching Player, every 0.5 s cooldown, and emits `Damage` to the touched node.
- **Score popups:** declare `Scored {points: number}`; the coin sends it, and a HUD node's behavior runs when Scored.

## What the engine guarantees

- A trigger condition that doesn't evaluate (a typo, `event.*` on a non-event trigger, data the event doesn't carry) switches the behavior off at load, reported as `bad-rule`. The editor flags it as you type.
- Sending data an event doesn't declare, or with the wrong type, is a fault, and that run changes nothing. Declared data the sender left out reads as 0 / false / "".
- Renaming a field or event carries the new name through every contract, default and instance that uses it. Removing one leaves a visible error wherever it's still used.
