//! The Game global (ENGINE.md, "Game"): score, coins, lives and time, kept by the kernel.

use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value;

fn scene(player_x: f32, lives: f32, starting: f32) -> String {
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{ "left": ["ArrowLeft"], "right": ["ArrowRight"], "jump": ["Space"] }},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Terrain","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "\n\n\n\n\n\n\n\n####################\n####################", "layer": "Solid", "collides": true, "style": "meadow" }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "sprite": "player",
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [{player_x}, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "health": 1, "team": "Player", "on_death": "Restart stage" }}, "behaviors": [] }},
    {{ "id": "c1", "name": "Coin", "chain": ["Collectible","Logic","Node2D"], "fields": {{ "position": [5, 8], "radius": 0.4, "value": 5 }},
       "behaviors": [{{ "key": "Collectible.Collect", "trigger": {{"kind":"touch","target":"Player"}}, "reads": [], "writes": ["collected"], "emits": ["Collected"] }}] }},
    {{ "id": "spike", "name": "Spike", "chain": ["Hazard","Body","Node2D"], "fields": {{ "position": [12, 8], "size": [1, 0.5], "gravity_scale": 0, "contact_damage": 1, "team": "Enemy", "health": 99 }}, "behaviors": [] }},
    {{ "id": "game", "name": "Game", "chain": ["Game","System"], "fields": {{ "score": 0, "coins": 0, "lives": {lives}, "time": 0, "starting_lives": {starting} }}, "behaviors": [] }}
  ]
}}"##
    )
}

fn engine(src: &str) -> Engine {
    let mut e = Engine::new(akimbo_behaviors::lookup);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    e
}

fn game(e: &Engine) -> Value {
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "game").unwrap()["fields"].clone()
}

fn events(e: &mut Engine) -> Vec<String> {
    let v: Value = serde_json::from_str(&e.drain_events()).unwrap();
    v.as_array().unwrap().iter().map(|x| x["name"].as_str().unwrap().to_string()).collect()
}

#[test]
fn pickups_add_their_value_and_time_passes() {
    let mut e = engine(&scene(5.0, 3.0, 3.0));
    e.step(60);
    let g = game(&e);
    assert_eq!(g["score"], 5.0, "{g}");
    assert_eq!(g["coins"], 1.0, "{g}");
    assert!((g["time"].as_f64().unwrap() - 1.0).abs() < 0.02, "{g}");
}

#[test]
fn dying_costs_a_life_and_the_last_one_ends_the_game() {
    let mut e = engine(&scene(12.0, 2.0, 3.0));
    e.step(30);
    assert_eq!(game(&e)["lives"], 1.0);
    let names = events(&mut e);
    assert!(names.contains(&"LifeLost".to_string()) && !names.contains(&"GameOver".to_string()), "{names:?}");

    let mut e = engine(&scene(12.0, 1.0, 3.0));
    e.step(30);
    assert_eq!(game(&e)["lives"], 0.0);
    assert!(events(&mut e).contains(&"GameOver".to_string()));
}

#[test]
fn unlimited_lives_never_run_out() {
    let mut e = engine(&scene(12.0, 1.0, 0.0));
    e.step(30);
    assert_eq!(game(&e)["lives"], 1.0);
}
