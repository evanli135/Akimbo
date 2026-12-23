# Power Lab

A worked example: hit a ? block and a random power pops out, a **Fire Flower**, a **Hammer** or an **Umbrella**. Grab it and you're powered up for 5 seconds, with a bar over your head that drains as the time runs out. Nothing in it is built into the engine for power-ups. It's classes, fields, contracts and Art Studio sheets, the same parts any project has ([atoms](atoms.md)).

It's the **Power Lab** project (project menu, top left). The file is `editor/examples/power-lab.akimbo.json`.

## The pieces

| Class | Extends | What it adds |
|---|---|---|
| `Hero` | Player | `breaks_blocks` off. **PowerUp**: on `PoweredUp`, wrap into the form the power names, for `event.duration` |
| `FireHero` | Hero | Sprite `fire_hero`. `attack_input` empty (no sword swing). **Throw**: attack pressed → spawn a Fireball |
| `HammerHero` | Hero | Sprite `hammer_hero`, `breaks_blocks` on. **Throw**: attack pressed → toss a ThrownHammer up and forward |
| `UmbrellaHero` | Hero | Sprite `umbrella_hero`, `gravity_scale` 0.3, `air_control` 1. No behavior: it floats |
| `MysteryPower` | PowerUp | Sprite `mystery_orb`, `duration` 5. **Reveal**: on `Dropped`, wrap into FireFlower, Hammer or Umbrella, 1 in 3 each |
| `FireFlower`, `Hammer`, `Umbrella` | MysteryPower | Their sprite, and `power`: `Fire`, `Hammer`, `Umbrella` |
| `Fireball` | Projectile | Team Player, speed 11, flies straight |
| `ThrownHammer` | Projectile | Team Player, `gravity_scale` 1, so it arcs; pierces 2 |
| `PowerBar` | Node2D | Sprite `power_bar`. **Show**: float over the nearest Hero, play `t8`…`t1` by the time left |
| `PowerBlock` | TreasureBlock | Drops `MysteryPower`, becomes `SpentBlock` |

How one power-up plays out, step by step:

1. The hero bumps a PowerBlock from below. The kernel pops its MysteryPower on top and sends it `Dropped` ([tiles](tiles.md)).
2. `MysteryPower.Reveal` rolls `ctx.rng` and sends itself `Wrap {class: "Hammer", seconds: 0}`. The item now *is* a Hammer: the Hammer sprite, and `power: "Hammer"` ([forms](forms.md)). The library's `PopRise` lifts it out of the block.
3. The hero touches it. The kernel's possessions system uses it up and sends the hero `PoweredUp {power: "Hammer", duration: 5}` ([possessions](possessions.md)).
4. `Hero.PowerUp` sends itself `Wrap {class: "HammerHero", seconds: 5}`. The hero gets the HammerHero sprite and values, and its Throw behavior.
5. `PowerBar.Show` reads `hero.wrap_left() / hero.wrap_length()` every tick and picks a clip: 8 segments, green, then yellow, then red, and the last one blinks.
6. At 5 s the kernel unwraps the hero, and the bar hides itself.

Grabbing another power swaps forms. Grabbing the same one again restarts its 5 s.

## The art

Ten sheets, drawn in the Art Studio's format, so you can open and edit any of them there:
- the orb and the three items, each with an idle animation (sparkle, flame flicker, glint and bob, twirl)
- a spinning fireball (8×8) and an end-over-end hammer (12×12)
- three hero sheets that reuse the knight's idle, run, jump and fall frames, recoloured; the umbrella one is 16×22, with a parasol held overhead
- the bar's nine clips

## The code

Seven behaviors, written against `api.rs` only, and shipped with `npm run ship:hand` (the full Ship pipeline, with a person instead of an agent: [governance](governance.md)):
- the five above
- the library's `Possession.PopStart` and `Possession.PopRise`, which no project had shipped yet

Re-shipping them with Claude works the same, because the contracts are the spec.

`engine/crates/behaviors/tests/powerlab.rs` plays the stage through: it bumps all six blocks, grabs each power and uses it, and checks the bar and the 5 s timer. It also checks that all three powers came up.

## What the node system needed

Building this turned up gaps, each fixed as a general capability rather than a power-up feature:

| Gap | Fix | Where |
|---|---|---|
| A block's drop couldn't change class: pooled entities (drops, shots, spawns) had no forms | Pooled entities get `forms` like placed nodes. Spawning one again first undoes its wraps | `engine/scene.ts`, `kernel/src/sim.rs`, `wrap.rs` |
| A Hero that becomes a FireHero had no fireballs: spawn pools came only from the node's own class | Pools also cover what its forms spawn | `engine/scene.ts` |
| A behavior couldn't tell which way a body faces, so a throw couldn't be aimed while standing still | `faces_left()` on `Me` and `Other` | `kernel/src/api.rs` |
| Nothing could show how long a power has left | `wrap_left()` and `wrap_length()` on `Me` and `Other` | `kernel/src/api.rs`, `world.rs` |
| `animation is in clips` failed in Ship for project art: the ship request listed built-in clips only | Project Art Studio clips are listed too | `governance/brief.ts` |
| One project per editor, and shipping a second project would have retired the first one's behaviors | Project files with a project menu. The lockfile records which projects ship each behavior, and a ship only retires its own | `main/projects.ts`, `model/projectFiles.ts`, `orchestrator.ts` |
| No way to ship code you wrote yourself through the real checks | `npm run ship:hand` | `scripts/ship-hand.ts` |

Still rough:
- A behavior key is one implementation for every project. Two projects that give `Player.Jump` different contracts would take turns re-shipping it.
- Ship's own simulation never runs a form's behaviors (nothing wraps the hero in its scenarios). So the FireHero and HammerHero throws are covered by `powerlab.rs`, not by Ship.
- The bar is placed by a behavior from the hero's position at the start of the tick, plus one tick of velocity. A "follow this node" field would make that exact.
