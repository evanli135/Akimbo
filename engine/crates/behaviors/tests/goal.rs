//! Goal `require_all`: the stage finishes only once every pickup is collected. The
//! requirement is the trigger's `only if` condition, so the kernel checks it; the shipped
//! Goal.Complete just emits. The Goal and Coin behaviors are taken from the editor's export
//! (fixtures/mvp_scene.json), so this tests the contracts the editor actually ships.

use akimbo_kernel::host::{Engine, Mode};
use serde_json::{json, Value};

const MVP: &str = include_str!("fixtures/mvp_scene.json");

fn exported(class: &str, key: &str) -> Value {
    let s: Value = serde_json::from_str(MVP).unwrap();
    s["entities"].as_array().unwrap().iter().filter(|e| e["chain"].as_array().unwrap().iter().any(|c| c == class))
        .flat_map(|e| e["behaviors"].as_array().unwrap().clone()).find(|b| b["key"] == key).unwrap_or_else(|| panic!("{key} in the export"))
}

/// The player stands on the goal; the coin is at `coin_x` (on the player too, at 5).
fn scene(require_all: bool, coin_x: f32) -> String {
    let cells = format!("{}{}\n{}", "\n".repeat(8), "#".repeat(20), "#".repeat(20));
    json!({
        "stage": { "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" },
        "bindings": { "left": ["ArrowLeft"], "right": ["ArrowRight"], "jump": ["Space"] },
        "entities": [
            { "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": { "position": [0,0] }, "tiles": { "cells": cells, "layer": "Solid", "collides": true, "style": "meadow" } },
            { "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "fields": { "collects": true, "position": [5, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "health": 3, "team": "Player" }, "behaviors": [] },
            { "id": "goal", "name": "Flag", "chain": ["Goal","Logic","Node2D"], "fields": { "size": [1, 3], "next_stage": "", "require_all": require_all, "position": [5, 8] }, "behaviors": [exported("Goal", "Goal.Complete")] },
            { "id": "coin", "name": "Coin", "chain": ["Coin","Collectible","Logic","Node2D"], "fields": { "value": 1, "radius": 0.35, "collected": false, "respawns": false, "position": [coin_x, 7.6] }, "behaviors": [exported("Collectible", "Collectible.Collect")] }
        ]
    }).to_string()
}

fn finished(require_all: bool, coin_x: f32) -> bool {
    let mut e = Engine::new(akimbo_behaviors::lookup);
    e.load_scene(&scene(require_all, coin_x)).expect("loads");
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    let errors: Vec<_> = snap["diagnostics"].as_array().unwrap().iter().filter(|d| d["level"] == "error").cloned().collect();
    assert!(errors.is_empty(), "{errors:?}");
    e.set_mode(Mode::Play);
    let mut names = Vec::new();
    for _ in 0..30 {
        e.step(1);
        let ev: Value = serde_json::from_str(&e.drain_events()).unwrap();
        names.extend(ev.as_array().unwrap().iter().map(|x| x["name"].as_str().unwrap().to_string()));
    }
    names.iter().any(|n| n == "StageComplete")
}

#[test]
fn without_the_requirement_the_goal_finishes_at_once() {
    assert!(finished(false, 15.0));
}

#[test]
fn with_the_requirement_it_waits_for_every_pickup() {
    assert!(!finished(true, 15.0), "a coin is still out there");
    assert!(finished(true, 5.0), "the coin under the player is collected, so the goal finishes");
}
