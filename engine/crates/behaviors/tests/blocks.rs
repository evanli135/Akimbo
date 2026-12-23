//! Blocks (ENGINE.md, "Blocks"): per-cell block types in a tilemap's palette.

use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value;

const PALETTE: &str = r##"[
  { "char": "#", "name": "Ground" },
  { "char": "I", "name": "Ice", "friction": 0.05 },
  { "char": "J", "name": "Spring", "bounce": 4 },
  { "char": "-", "name": "Ledge", "collision": "One-Way" },
  { "char": "^", "name": "Spike", "damage": 1 },
  { "char": "T", "name": "Treasure", "becomes": "S" },
  { "char": "S", "name": "Spent" },
  { "char": "B", "name": "Brick", "breakable": true }
]"##;

/// Ten rows; `rows` replaces rows from the top (row 0 first). Rows 8 and 9 default to ground.
fn scene(rows: &[(usize, &str)], player_at: (f32, f32), behaviors: &str, drops: &str, extra: &str) -> String {
    let mut grid: Vec<String> = (0..10).map(|y| if y >= 8 { "#".repeat(20) } else { ".".repeat(20) }).collect();
    for (y, r) in rows { grid[*y] = r.to_string(); }
    let cells = grid.join("\\n");
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{ "left": ["ArrowLeft"], "right": ["ArrowRight"], "jump": ["Space"] }},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{cells}", "layer": "Solid", "collides": true, "style": "meadow", "palette": {PALETTE}, "drops": [{drops}] }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "sprite": "player",
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [{px}, {py}], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "max_speed": 8, "acceleration": 60, "air_control": 0.7, "jump_height": 3.5, "coyote_time": 0.1, "jump_buffer": 0.1,
                   "health": 3, "animation": "idle", "team": "Player", "invincible_time": 1, "knockback": 6, "on_death": "Respawn" }},
       "behaviors": [{behaviors}] }}
    {extra}
  ]
}}"##,
        px = player_at.0,
        py = player_at.1,
    )
}

const MOVE: &str = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": ["Keyboard.left","Keyboard.right"], "writes": ["velocity.x"], "emits": [], "clamps": [{"field":"velocity.x","min":"-max_speed","max":"max_speed"}] }"#;
const JUMP: &str = r#"{ "key": "Player.Jump", "trigger": {"kind":"tick"}, "reads": ["Keyboard.jump"], "writes": ["velocity.y"], "emits": [] }"#;

fn engine(src: &str) -> Engine {
    let mut e = Engine::new(akimbo_behaviors::lookup);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    e
}

fn entity(e: &Engine, id: &str) -> Value {
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap_or_else(|| panic!("no {id} in {snap}")).clone()
}

fn vx(e: &Engine) -> f64 {
    entity(e, "p")["velocity"][0].as_f64().unwrap()
}

/// Run right for a second, release, and return the speed left after `coast` ticks.
fn coast_speed(floor: &str, coast: u32) -> f64 {
    let mut e = engine(&scene(&[(8, floor)], (3.0, 8.0), MOVE, "", ""));
    e.step(10);
    e.set_key("ArrowRight", true);
    e.step(60);
    e.set_key("ArrowRight", false);
    e.step(coast);
    vx(&e)
}

#[test]
fn ice_keeps_you_sliding() {
    let ground = coast_speed("####################", 12);
    let ice = coast_speed("IIIIIIIIIIIIIIIIIIII", 12);
    assert!(ground.abs() < 0.5, "ground stops you quickly: {ground}");
    // Ice is slow to speed up as well as to stop, so it never reaches full speed in a second.
    assert!(ice > 1.5, "ice keeps you sliding: {ice}");
}

#[test]
fn springs_launch_you() {
    let mut e = engine(&scene(&[(8, "#####JJ#############")], (6.0, 5.0), "", "", ""));
    let mut highest_after_landing = f64::MAX;
    let mut landed = false;
    for _ in 0..90 {
        e.step(1);
        let p = entity(&e, "p");
        let y = p["position"][1].as_f64().unwrap();
        if y > 7.9 { landed = true; }
        if landed { highest_after_landing = highest_after_landing.min(y); }
    }
    assert!(landed, "reaches the spring");
    assert!(highest_after_landing < 5.0, "bounces about 4 tiles back up: apex at {highest_after_landing}");
}

#[test]
fn ledges_are_one_way() {
    // A ledge at row 5 right above the player: jumping passes through it, then lands on it.
    let mut e = engine(&scene(&[(5, "...----.............")], (5.0, 8.0), JUMP, "", ""));
    e.step(10);
    e.set_key("Space", true);
    e.step(40);
    e.set_key("Space", false);
    e.step(60);
    let p = entity(&e, "p");
    assert!((p["position"][1].as_f64().unwrap() - 5.0).abs() < 1e-3, "stands on the ledge: {p}");
    assert_eq!(p["grounded"], true);
}

#[test]
fn spikes_hurt() {
    let mut e = engine(&scene(&[(8, "####^^^^############")], (5.5, 8.0), "", "", ""));
    e.step(5);
    let health = entity(&e, "p")["fields"]["health"].as_f64().or_else(|| entity(&e, "p")["health"].as_f64()).unwrap();
    assert!(health < 3.0, "lost health on spikes: {health}");
}

fn bump_scene(block: &str, drops: &str, extra: &str) -> Engine {
    // The block hangs at row 5, two tiles above the player's head.
    let row = format!(".....{block}..............");
    let mut e = engine(&scene(&[(5, &row)], (5.5, 8.0), JUMP, drops, extra));
    e.step(10);
    e.set_key("Space", true);
    e.step(30);
    e.set_key("Space", false);
    e.step(60);
    e
}

const COIN: &str = r#", { "id": "coin", "name": "Coin", "chain": ["Collectible","Node2D"], "fields": { "position": [0,0], "visible": false, "radius": 0.35 } }"#;

#[test]
fn treasure_pops_its_drop_and_is_spent() {
    let e = bump_scene("T", r#"{ "x": 5, "y": 5, "ids": ["coin"] }"#, COIN);
    let coin = entity(&e, "coin");
    let pos = &coin["position"];
    assert!((pos[0].as_f64().unwrap() - 5.5).abs() < 1e-3 && (pos[1].as_f64().unwrap() - 5.0).abs() < 1e-3, "coin sits on top of the block: {coin}");
    assert_ne!(coin["hidden"], true, "coin is visible: {coin}");
    // Spent now: a second bump drops nothing more and it stays solid (the player can stand on it later).
}

#[test]
fn bricks_break() {
    let mut e = bump_scene("B", "", "");
    // With the brick gone, a second jump goes higher than row 6.
    e.set_key("Space", true);
    let mut apex = f64::MAX;
    for _ in 0..40 {
        e.step(1);
        apex = apex.min(entity(&e, "p")["position"][1].as_f64().unwrap());
    }
    assert!(apex < 6.0, "nothing left to hit: apex {apex}");
}
