//! Moving platforms (ENGINE.md, "Moving platforms"): kernel-driven bodies that
//! follow a path, act as one-way floors and carry whatever stands on them.

use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value;

/// A 20×10 stage, ground on rows 8–9; `walls` are extra solid cells. The platform
/// is 3×0.5 tiles with its feet at (5, 5), so its deck (top edge) is at y = 4.5.
fn scene(player: (f32, f32), player_vy: f32, travel: (f32, f32), walls: &[(usize, usize)]) -> String {
    let mut grid: Vec<Vec<char>> = (0..10).map(|y| vec![if y >= 8 { '#' } else { '.' }; 20]).collect();
    for &(x, y) in walls { grid[y][x] = '#'; }
    let cells = grid.iter().map(|r| r.iter().collect::<String>()).collect::<Vec<_>>().join("\\n");
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{}},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{cells}", "layer": "Solid", "collides": true, "style": "meadow", "palette": [{{ "char": "#", "name": "Ground" }}] }} }},
    {{ "id": "plat", "name": "Platform", "chain": ["MovingPlatform","Body","Node2D"], "sprite": "platform",
       "fields": {{ "platform": true, "position": [5, 5], "velocity": [0,0], "size": [3, 0.5], "gravity_scale": 0, "travel": [{tx}, {ty}], "period": 4, "team": "Neutral" }}, "behaviors": [] }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "sprite": "player",
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [{px}, {py}], "velocity": [0, {player_vy}], "size": [0.8, 1], "gravity_scale": 1, "health": 3, "team": "Player" }}, "behaviors": [] }}
  ]
}}"##,
        tx = travel.0,
        ty = travel.1,
        px = player.0,
        py = player.1,
    )
}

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

fn pos(e: &Engine, id: &str) -> (f64, f64) {
    let p = &entity(e, id)["position"];
    (p[0].as_f64().unwrap(), p[1].as_f64().unwrap())
}

fn grounded(e: &Engine, id: &str) -> bool {
    entity(e, id)["grounded"].as_bool().unwrap()
}

const DECK: f64 = 4.5;

#[test]
fn a_platform_follows_its_path_and_back() {
    let mut e = engine(&scene((15.0, 8.0), 0.0, (6.0, 0.0), &[]));
    e.step(60); // a quarter of the round trip: halfway there
    let (x, y) = pos(&e, "plat");
    assert!((x - 8.0).abs() < 0.01 && (y - 5.0).abs() < 1e-6, "halfway at 1 s: ({x}, {y})");
    e.step(60);
    let (x, _) = pos(&e, "plat");
    assert!((x - 11.0).abs() < 0.01, "at the far end after half the period: {x}");
    e.step(120);
    let (x, _) = pos(&e, "plat");
    assert!((x - 5.0).abs() < 0.01, "back at the start after a full period: {x}");
}

#[test]
fn a_body_falling_onto_a_platform_lands_on_it() {
    let mut e = engine(&scene((5.0, 1.0), 0.0, (0.0, 0.0), &[]));
    e.step(90);
    let (_, y) = pos(&e, "p");
    assert!((y - DECK).abs() < 1e-4 && grounded(&e, "p"), "stands on the deck, not the ground below: y = {y}");
}

#[test]
fn a_platform_carries_whatever_stands_on_it() {
    let mut e = engine(&scene((5.0, DECK as f32), 0.0, (6.0, 0.0), &[]));
    for tick in 0..240 {
        e.step(1);
        let ((px, py), (fx, _)) = (pos(&e, "p"), pos(&e, "plat"));
        assert!((py - DECK).abs() < 1e-4 && grounded(&e, "p"), "tick {tick}: stays on the deck (y = {py})");
        assert!((px - fx).abs() < 1e-3, "tick {tick}: rides along (player {px}, platform {fx})");
    }
}

#[test]
fn a_rider_stays_on_a_platform_moving_up_and_down() {
    let mut e = engine(&scene((5.0, DECK as f32), 0.0, (0.0, -3.0), &[]));
    for tick in 0..240 {
        e.step(1);
        let ((_, py), (_, fy)) = (pos(&e, "p"), pos(&e, "plat"));
        assert!((py - (fy - 0.5)).abs() < 1e-3 && grounded(&e, "p"), "tick {tick}: feet on the deck (player {py}, deck {})", fy - 0.5);
    }
}

#[test]
fn you_can_jump_up_through_a_platform_and_land_on_top() {
    // From the ground under the deck, a jump that peaks above it.
    let mut e = engine(&scene((5.0, 8.0), -15.0, (0.0, 0.0), &[]));
    let mut lowest_head = f64::MAX;
    for _ in 0..120 {
        e.step(1);
        lowest_head = lowest_head.min(pos(&e, "p").1 - 1.0);
    }
    assert!(lowest_head < DECK - 0.5, "the head went up through the deck: {lowest_head}");
    let (_, y) = pos(&e, "p");
    assert!((y - DECK).abs() < 1e-4 && grounded(&e, "p"), "came down on top of it: y = {y}");
}

#[test]
fn a_wall_stops_a_rider_and_the_platform_goes_on_without_it() {
    // A wall at x = 9 in the rider's rows (3 and 4); the platform passes through tiles.
    let mut e = engine(&scene((5.0, DECK as f32), 0.0, (8.0, 0.0), &[(9, 3), (9, 4)]));
    e.step(150);
    let (px, py) = pos(&e, "p");
    assert!((px - 8.6).abs() < 1e-3, "pinned against the wall: x = {px}");
    assert!((py - 8.0).abs() < 1e-4 && grounded(&e, "p"), "fell off once the platform left: y = {py}");
}
