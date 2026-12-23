//! `Dropped` (ENGINE.md, "Blocks"): a block hands its drop to the item, which plays its own
//! pop-out. The item here is NOT a library class: a plain Node2D with two fields and two
//! behaviors written the way an agent would write them, against the public API only.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

fn ship(run: BehaviorFn, trigger: &'static str, reads: &'static [&'static str], writes: &'static [&'static str]) -> Shipped {
    Shipped { run, signature: Signature { trigger, reads, writes, emits: &[] }, contract: "", code: 0 }
}

/// Bloom.Start (runs when Dropped): remember when and where the pop began (the bottom of the block).
fn start(ctx: &Ctx, _: &Me, out: &mut Out) {
    let Some(ev) = ctx.event() else { return };
    out.set_num("pop_start", ctx.time());
    out.set_vec2("pop_from", Vec2::new(ev.num("x") + 0.5, ev.num("y") + 1.0));
}

/// Bloom.Rise (every tick): from the bottom of the block, rise `rise` tiles over `pop_time` s.
fn rise(ctx: &Ctx, me: &Me, out: &mut Out) {
    let started = me.num("pop_start");
    if started < 0.0 { return; }
    let age = ctx.time() - started;
    if age > me.num("pop_time") + 0.05 { return; }
    let t = (age / me.num("pop_time")).clamp(0.0, 1.0);
    let from = me.vec2("pop_from");
    out.set_vec2("position", Vec2::new(from.x, from.y - me.num("rise") * t));
}

fn lookup(key: &str) -> Option<Shipped> {
    Some(match key {
        "Bloom.Start" => ship(start, "event:Dropped", &[], &["pop_start", "pop_from"]),
        "Bloom.Rise" => ship(rise, "tick", &[], &["position"]),
        "Player.Jump" => akimbo_behaviors::lookup("Player.Jump").or_else(|| Some(ship(jump, "tick", &["Keyboard.jump"], &["velocity.y"])))?,
        _ => return None,
    })
}

fn jump(ctx: &Ctx, me: &Me, out: &mut Out) {
    if ctx.pressed("jump") && me.grounded() { out.set_num("velocity.y", -(2.0 * 30.0 * me.num("jump_height")).sqrt()); }
}

fn scene() -> String {
    let mut grid: Vec<String> = (0..10).map(|y| if y >= 8 { "#".repeat(20) } else { ".".repeat(20) }).collect();
    grid[5] = ".....T..............".into();
    let cells = grid.join("\\n");
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{ "jump": ["Space"] }},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{cells}", "layer": "Solid", "collides": true, "style": "meadow",
         "palette": [ {{ "char": "#", "name": "Ground" }}, {{ "char": "T", "name": "Treasure", "becomes": "S" }}, {{ "char": "S", "name": "Spent" }} ],
         "drops": [ {{ "x": 5, "y": 5, "ids": ["flower"] }} ] }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "sprite": "player",
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "jump_input": "jump", "position": [5.5, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "jump_height": 3.5, "team": "Player", "health": 3 }},
       "behaviors": [ {{ "key": "Player.Jump", "trigger": {{"kind":"tick"}}, "reads": ["Keyboard.jump"], "writes": ["velocity.y"], "emits": [] }} ] }},
    {{ "id": "flower", "name": "FireFlower", "chain": ["FireFlower","Node2D"],
       "fields": {{ "position": [0,0], "visible": false, "pop_time": 0.4, "rise": 1, "pop_start": -1, "pop_from": [0,0] }},
       "behaviors": [
         {{ "key": "Bloom.Start", "trigger": {{"kind":"event","event":"Dropped"}}, "reads": [], "writes": ["pop_start","pop_from"], "emits": [] }},
         {{ "key": "Bloom.Rise", "trigger": {{"kind":"tick"}}, "reads": [], "writes": ["position"], "emits": [] }}
       ] }}
  ]
}}"##
    )
}

fn y_of(e: &Engine) -> (bool, f64) {
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let f = snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "flower").unwrap().clone();
    (f["hidden"] != true, f["position"][1].as_f64().unwrap())
}

#[test]
fn the_item_plays_its_own_pop_out() {
    let mut e = Engine::new(lookup);
    e.load_scene(&scene()).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(10);
    e.set_key("Space", true);
    let mut ys = Vec::new();
    for i in 0..120 {
        e.step(1);
        if i == 3 { e.set_key("Space", false); }
        let (shown, y) = y_of(&e);
        if shown { ys.push(y); }
    }
    assert!(!ys.is_empty(), "the block released the flower");
    let lowest = ys.iter().cloned().fold(f64::MIN, f64::max);
    let last = *ys.last().unwrap();
    assert!(lowest > 5.8, "it started inside the block (y≈6), not teleported on top: lowest {lowest}");
    assert!((last - 5.0).abs() < 1e-3, "and rose to rest on top of the block: {last}");
    // Rising only: once the item starts moving up it never sinks back.
    let start = ys.iter().position(|&y| y > 5.8).unwrap();
    assert!(ys[start..].windows(2).all(|w| w[1] <= w[0] + 1e-6), "monotone rise: {ys:?}");
}

/// The library's own Collectible pops out the same way, with the shipped behaviors.
#[test]
fn library_collectibles_pop_out_by_default() {
    let src = scene()
        .replace(r#""chain": ["FireFlower","Node2D"]"#, r#""chain": ["Collectible","Logic","Node2D"]"#)
        .replace(r#""key": "Bloom.Start""#, r#""key": "Collectible.PopStart""#)
        .replace(r#""key": "Bloom.Rise""#, r#""key": "Collectible.PopRise""#);
    let mut e = Engine::new(akimbo_behaviors::lookup);
    e.load_scene(&src).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(10);
    e.set_key("Space", true);
    let mut ys = Vec::new();
    for i in 0..120 {
        e.step(1);
        if i == 3 { e.set_key("Space", false); }
        let (shown, y) = y_of(&e);
        if shown { ys.push(y); }
    }
    assert!(ys.iter().cloned().fold(f64::MIN, f64::max) > 5.8, "starts inside the block: {ys:?}");
    assert!((ys.last().unwrap() - 5.0).abs() < 1e-3, "rests on top: {ys:?}");
}
