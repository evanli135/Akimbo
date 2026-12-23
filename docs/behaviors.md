# Behaviors

A behavior is one thing a class does: Move, Jump, Patrol, Crit. You don't write its code. You write its **contract**, and an agent writes the code to fit it.

```
behavior Slime.Crit
  runs when Hit, only if event.height is at least 1 - weak_spot
  emits Damage
  intent: A hit on the head takes crit_bonus extra health from this slime.
```

Edit the contract in **Behaviors**. The read-only Script view prints its sentences. The grammar is in [SCRIPT.md](../SCRIPT.md).

## Parts of a contract

| Part | Answers | Enforced? |
|---|---|---|
| **Trigger** | When does it run? | Yes, by the engine |
| **Rules** | What can it touch, and how far? | Yes, by the engine. Code can't break them |
| **Checkpoints** | What must be true? | Checked in Play and during Ship. Ship can request a repair. |
| **Goals** | What should it feel like? | Guides the agent (not scored yet) |
| **Intent** | Plain-English purpose | Guides the agent only |

### Triggers

`runs every tick` · `runs every 1.5 s` · `runs when Damaged` · `runs on touching Player` · `runs when the stage starts`

Add `, only if <condition>` to any trigger. The engine checks it first, so the code doesn't have to.

### Rules, in four families

| Family | Examples |
|---|---|
| What it can touch | `reads Keyboard.left` · `writes velocity.x` · `emits Died` · `spawns Arrow, up to 6 at a time` |
| When it can run | `waits at least 1 s between runs` · `runs at most 1 time` · `keeps running while the game is paused` |
| Which values it can set | `keeps velocity.x between -max_speed and max_speed` · `changes velocity.x by at most 30 per second` |
| How much work | `uses at most 2000 operations each run` |

Rules are only **limits**. Nothing in a rule makes a behavior run; that's the trigger's job.

### Checkpoints

`always not stuck` · `when Landed fires, velocity.y is 0` · `after running, health is at least 0`

## Making one

1. Select a class → **Behaviors** → **New**. Start blank or from a template: Hop, Chase, Flee, Animate, Pulse.
2. Fill in the trigger and rules. Each section ends in a **+ add** box: pick a shape or just type the sentence.
3. Mistakes are flagged as you type (unknown field, two writers, undeclared event).
4. Press **Ship**. See [Governance](governance.md).

## Status badges

| Badge | Means |
|---|---|
| **Not shipped** | No code yet, or the contract changed since |
| **Shipping** | An agent is on it |
| **Verified** | Built and passed the checks that ran for this contract. Check the Ship report for unexercised behaviors. |
| **Failing** | Shipped but faulted or broke a checkpoint; see its report |

Changing a rule's numbers takes effect immediately (the engine reads rules from the contract). Changing what it reads, writes, emits or triggers on needs a re-ship.

## Inherited behaviors

A subclass shows its parent's behaviors greyed. Use **Override in \<class\>** to copy one and edit it, or **Switch off** to disable it for this class.

## Built-in vs yours

Player.Move, Player.Jump, Enemy.Patrol and friends are written in exactly the same form as yours. They're reference implementations you can tighten, override or turn off.

## Comparing before and after

A checkpoint can remember a value from just before the behavior runs and compare after it:

```
before running, remember prev_health as health
after running, health is prev_health + 1 or health is max_hp
```

## Limits on a field

To promise a field never leaves a range on a whole class, whatever changes it (a behavior, a potion, a hit), right-click the field in the Inspector and choose **Limit…**: `health` at most `max_hp`. The engine enforces it; agents see it in their brief.
