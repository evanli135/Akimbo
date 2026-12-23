# Combat

Hurting and getting hurt is set up with fields, so the basics need no behavior and no agent. Combat runs every tick, after physics and touches.

## Teams

Every Body has a `team`: **Player**, **Enemy** or **Neutral**. Bodies on different teams hurt each other. Neutral bodies never fight and are never hurt.

## Fields

| Field | Does | Player | Enemy |
|---|---|---|---|
| `health` | Reaching 0 is death. The engine owns it | 3 | 1 |
| `contact_damage` | Damage dealt to the other team by touching them | 0 | 1 |
| `stompable` | Landing on it from above hurts *it*, not you | no | yes |
| `stomp_damage` | Damage dealt by landing on a stompable rival | 1 | 0 |
| `stomp_bounce` | How high you bounce off after a stomp (hold jump for the full bounce) | 2 | 2 |
| `invincible_time` | Ignores damage this long after a hit, and blinks | 1 s | 0.2 s |
| `invulnerable` | Takes no damage at all while on | off | off |
| `knockback` | How hard a touch hit pushes it away | 6 | 6 |
| `on_death` | Disappear, Respawn, or Restart stage | Restart stage | Disappear |

A **stomp** is when the attacker is falling and its feet were above the victim's top on the tick before.

## Attacking

A body attacks when its `attack_input` is pressed (the Player's is `attack`: X or J) or when one of its behaviors emits `Attack`. It hits rivals in front of it:

| Field | Does |
|---|---|
| `attack_damage` | Damage of a melee swing |
| `attack_range` | How far in front it reaches |
| `attack_cooldown` | Wait between attacks |

Holding a weapon changes this: a Swing or Thrust weapon sets those three fields, a Shoot weapon fires its projectile instead (see [Pickups and possessions](possessions.md)).

## Events

| Event | Sent to | Data |
|---|---|---|
| `Hit` | the victim (source: the attacker) | `amount`, `kind` (`touch`, `stomp`, `attack`), `height` (0 feet … 1 head), `side` (-1 left … 1 right) |
| `Stomped` | the victim | same as `Hit` |
| `Died` | sent by the body that died (its source) | `x`, `y`: where it died |
| `LifeLost`, `GameOver` | from Game | — |

`height` and `side` are what make a weak spot possible:

```
behavior Slime.Crit
  runs when Hit, only if event.height is at least 1 - weak_spot
  emits Damage
  intent: A hit on the head takes crit_bonus extra health from this slime.
```

## Damage that isn't a hit

Send **`Damage {amount}`** to a body to take health away directly. It ignores invincibility, causes no knockback and sends no `Hit`, so a crit can't set off another crit. **`Change health by N`** heals, capped at the body's `max_health` field if it has one (add it to raise the cap, like a heart container), otherwise at its starting health.

## Who owns `health`

On any body with a team, the engine owns `health`. A behavior that writes it is refused at load (`two-writers`). React to `Hit` and `Died` instead, or set the team to Neutral to manage health yourself.

A **limit** keeps it in range whatever changes it: right-click Health → **Limit…** → at most `max_hp`.

**Built in, for now.** Stomps, knockback and invincibility are tuned by fields but their inner rules live in the engine. You can tune them, not rewrite them.

## See also

[Physics](physics.md) · [Events](events.md) · [Extending Akimbo](../EXTENDING.md) (a worked crit example)
