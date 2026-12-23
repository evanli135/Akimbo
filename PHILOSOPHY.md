# What Akimbo is

**Akimbo is a game engine that treats agents as the code.** The developer wires rule-based nodes together; agents write what runs inside them.

That works like a language: a few atomic parts that compose, not a catalog of features.

## The three layers

```
Developer     wires nodes, sets fields, writes rules       "what should happen"
Agents        write the code each rule asks for            "how it happens"
Kernel        a few atoms, enforcing every rule            "what is possible"
```

- **The kernel is small and general.** It provides atoms (bodies, tiles, input, camera…) and enforces rules. It doesn't know what a "player", "coin" or "shop" is.
- **The library is compositions.** Player, Enemy, Coin, Potion and MovingPlatform are atoms with fields set and behaviors attached. They're conveniences, not powers. A developer can rebuild any of them.
- **Behaviors are contracts.** Rules say what code may do; agents write the code; the kernel holds it to the contract. Code is a build artifact, never the source of truth.

## The test

Every change to Akimbo answers one question:

> **Could a developer build this themselves, from the atoms, without us?**

- If yes, it belongs in the library (as defaults and behaviors), or in the developer's project.
- If no, the missing piece is an **atom**, a **sense**, a **verb** or a **rule**. Add that, generally, and document it. Never add the feature.

A `Shop` node fails the test. "A behavior can show text and wait for a choice" passes it.

## What that rules out

- Kernel code that asks for a class by name (`is("Player")`, `team == "Player"`). Use a field the class sets.
- A kernel or editor feature that only one library class can use.
- Nodes tailored to one game ("BossDoor", "CoinCounter").
- Hard-coded input names, team names or class names anywhere the kernel decides something.

## What it protects

A developer who thinks of something we didn't should find the pieces already there: a dog that fetches items, an enemy that steals coins, a crate that falls into a pit, a platform that's also a monster. If one of those needs us to ship a feature first, the engine has failed.

The atoms, and the fields that switch on each kernel system: [docs/atoms.md](docs/atoms.md).
