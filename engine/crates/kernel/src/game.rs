//! The Game global (ENGINE.md, "Game"): run-wide state the kernel keeps.
//!
//! When a stage has an entity of class `Game`, the kernel owns its `score`,
//! `coins`, `lives` and `time` (the editor shows them as Kernel-written):
//!   · `Collected` adds the collectible's `value` to score and 1 to coins
//!     (pickups that pop out of blocks count too);
//!   · the player dying (`RestartStage`) or falling out of the stage loses a
//!     life, emitting `LifeLost`, and `GameOver` when the last one goes
//!     (`starting_lives` 0 = unlimited);
//!   · `time` counts play seconds.
//! The host carries these between stages: it reads them from the snapshot and
//! seeds the next stage's Game with them.

use crate::api::DT;
use crate::world::{Event, Value, World};

pub(crate) fn resolve(world: &mut World, from: usize, emitted: &mut Vec<Event>) {
    let Some(g) = world.entities.iter().position(|e| e.is("Game")) else { return };
    let mut score = 0.0;
    let mut coins = 0.0;
    let mut died = false;
    for ev in &emitted[from..] {
        match ev.name.as_str() {
            "Collected" => {
                let value = ev.source.map(|s| world.entities[s].num_or("value", 1.0)).unwrap_or(1.0);
                score += value;
                coins += 1.0;
            }
            "RestartStage" => died = true,
            "OutOfBounds" => died |= ev.source.is_some_and(|s| world.entities[s].is("Player")),
            _ => {}
        }
    }
    let game = &mut world.entities[g];
    let add = |game: &mut crate::world::Entity, key: &str, by: f32| {
        let v = game.num(key) + by;
        game.set(key, Value::Num(v));
    };
    if score != 0.0 { add(game, "score", score); }
    if coins != 0.0 { add(game, "coins", coins); }
    add(game, "time", DT);
    // At most one life per tick, however many ways the player died.
    if !died || game.num_or("starting_lives", 3.0) <= 0.0 { return; }
    let lives = (game.num("lives") - 1.0).max(0.0);
    game.set("lives", Value::Num(lives));
    // Behaviors can trigger on these next tick, like the kernel's other events.
    for name in if lives <= 0.0 { &["LifeLost", "GameOver"][..] } else { &["LifeLost"][..] } {
        let ev = Event::new(*name, Some(g), None);
        emitted.push(ev.clone());
        world.pending.push(ev);
    }
}
