# Akimbo MVP

_Set 2026-11-28. Status and plan live at the bottom; the brief above it is the developer's._

## The brief

For an MVP, a developer using Akimbo should be able to:

1. Add **dialogue** and **openable chests**.
2. Add a **block that spawns power-ups**, each power-up giving a special ability that lasts a certain time.
3. Add **enemies** that can attack, shoot, jump and slash: three to four types.
4. Add **moving platforms** and other **hazards** (Mario-inspired).
5. Build an **end-to-end completable level**.
6. Add a **friendly NPC** you can interact with and **buy from** (using the dialogue above).

## The requirement that matters most

The platform must **not** be tailored to these features. The whole idea: a developer can make a shop, a dialogue box, a friendly NPC or an enemy with a gun **without** nodes expertly tailored to what they want. We provide a good skeleton of useful, general nodes; with the agentic tools they do whatever they want.

**Crucially:** a creative developer who thinks outside the box should be accommodated by the **flexibility and extensibility** of the system, not left hoping our template nodes cover their use case. We can't predict everything a person wants.

So the test for every piece of work below: *would this still help someone building something we didn't think of?* A `Shop` node fails that test; "a behavior can show text on screen and wait for a choice" passes it.

## Art

The developer does their own art. For the MVP demo, an AI agent fills in the art to mimic a developer doing it (pixel art in `pixelart.ts` or the Appearance editor), not by adding engine features.

## How we'll prove it

Build each of the six items **as a developer would**: with general classes, custom fields and events, and behavior contracts implemented by agents. A feature counts as done only when it was built that way. If one needs a new *general* engine capability, add the capability (and document it), never the feature.

## Where we stand (audit, 2026-11-28)

| # | Feature | Today |
|---|---|---|
| 1 | Dialogue, chests | **Blocked.** Nothing draws text; nothing can pop an item out of a chest. |
| 2 | Power-up block | **Mostly works.** A Treasure Block with `drops` = a PowerUp pops a timed power-up. But abilities are a fixed list (`possession.rs` effect enum): a developer can't invent one. |
| 3 | Enemies: attack, shoot, jump, slash | **Partly.** Patrol, jump, contact damage, `Damage` events work. Shooting is impossible; melee and weapons are Player-only (hard-wired to the `attack` key). |
| 4 | Moving platforms, hazards | **Works.** MovingPlatform, Spike, Spring, Hazard, pits. Only kernel platforms can be stood on, so no falling or behavior-driven platforms. |
| 5 | Completable level | **Works.** Goal ends a stage. There are no checkpoints, because the respawn point is kernel-private. |
| 6 | Friendly NPC shop | **Blocked.** No text, no lists for stock, no way to spend coins or hand over an item. |

The gaps are almost all **general engine abilities**, not missing nodes. That's good news for the principle: each one unlocks things we didn't plan for.

## The general capabilities to add (in build order)

Each passes the test "it helps someone building something we didn't think of".

1. **Hidden ≠ asleep.** Today a hidden entity runs no behaviors, so a chest or NPC that hides can never come back. Split *drawn* (`visible`) from *active*: hidden entities keep running their behaviors; only pooled (despawned) ones sleep.
2. **Every event delivered.** *(Done: an event trigger runs once per tick with every matching event in `ctx.events()`, and events from paused ticks are held for the next live one.)*
3. **Text on screen.** The kernel draws any entity's `text` field with a pixel font, in the world (a speech bubble above an NPC) or on screen (`on_screen`, a HUD or dialogue panel), with `text_color`, `text_size` and an optional panel behind it. Behaviors change it with `set_text`. TextBox stops being a preview.
4. **Spawn and despawn.** A contract rule `spawns <Class> (up to N)`; the editor exports a sleeping pool of that class; code calls `out.spawn("Arrow", at, &[overrides])` and `out.despawn()`. Replaces the Bow's private pool and covers projectiles, chest loot, coins from a shop and enemy waves.
5. **Asking the kernel to change things.** Kernel-owned state can only be changed by `Damage` today. Generalize it into request events any behavior can send: `Change {field, by}` on a field the target class marks *open to changes* (spend Game coins, heal, buff), `Give {item}` (hand a possession to a body), and `Attack` / `Use` sent to oneself (any Body swings or fires the weapon it holds, not just the Player on the `attack` key).
6. **Pause.** A `paused` / `time_scale` field on Game that physics, combat, platforms and ordinary behaviors honor, while behaviors marked `runs while paused` (dialogue, menus) and keyboard events keep going.
7. **List fields.** `list` of text or numbers for fields and event data (dialogue lines, shop stock, prices), read with `me.list_len(key)` / `me.list_text(key, i)` / `me.list_num(key, i)`.
8. **General power-ups.** A PowerUp becomes "change these fields on the holder by these amounts for this long" (built on 5 and 7), so `fire_rate`, `can_shoot`, `max_speed` or any developer field can be an ability. The built-in effects become presets of it.
9. **Smaller ones:** a writable respawn point (checkpoints), touch-enter / touch-exit triggers, conditions that can read input, a `platform` flag so any Body can be stood on (falling platforms, elevators), and `ctx.all(class)` / `ctx.within(class, r)` queries.
10. **"Describe it" authoring.** The developer types what they want in plain English; Claude drafts the behavior contract (plus any fields and events it needs) as a draft for them to review and publish. Today every rule is built by hand. This is the agentic half of the principle.

Later, not MVP: project-owned art (sprites live in `pixelart.ts`, not the project, so for the demo an agent edits that file as the developer would), behaviors writing tiles, sound.

## Then build the six, as a developer would

Each with general classes, custom fields and events, and agent-shipped behaviors:

- **Chest:** an Area subclass with a `contents` class field; on `Keyboard.interact.pressed` while touching, it plays `open` and spawns its contents.
- **Dialogue:** an NPC Body with a `lines` list and a TextBox child; interacting pauses the game and steps through the lines.
- **Shop:** the same NPC with `stock` and `prices` lists: up/down chooses, confirm sends `Change coins by -price` to Game and spawns or gives the item.
- **Power-ups:** a Treasure Block dropping 3 custom PowerUps (e.g. speed boost, fire shots, invincibility), each lasting a few seconds.
- **Enemies:** a walker that slashes, a hopper, a gunner that shoots, and a charger or flier.
- **Hazards:** moving and falling platforms, spikes, a crusher, pits.
- **Level:** one stage through all of it, from start to Goal, with a checkpoint.

Shipping these runs real agents on the developer's Claude key (paid API calls).

## Status

- Rules overhauled (2026-11-28): four families, every rule a limit; see SCRIPT.md (sentences) and ENGINE.md (enforcement).
- [x] 1 Hidden ≠ asleep · [x] 2 Every event · [x] 3 Text · [x] 4 Spawn · [x] 5 Requests · [x] 6 Pause · [x] 7 Lists · [x] 8 General power-ups (2026-12-02: a PowerUp only tells its holder `PoweredUp {power, duration}`; the holder's behavior gives the power, usually a timed Wrap) · [~] 9 Smaller (checkpoints done; touch edges, input in conditions, body platforms, ctx.all deferred until a feature needs them) · [ ] 10 Describe it
- Proven end to end (2026-11-30): a talking NPC, a chest and a shop built only from general classes, fields, events and contracts through the editor's actions (`editor/test/mvp.test.ts`), played in the kernel with agent-style code (`engine/crates/behaviors/tests/mvp.rs`). Also an enemy that shoots, and a Fire Flower power-up that lets the player shoot for 5 s (2026-11-30). Not yet built in the sample project with real agents and art.
- [ ] Chest · [ ] Dialogue · [ ] Shop · [ ] Power-ups · [ ] Enemies · [ ] Hazards · [ ] Level
