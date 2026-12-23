//! Fields a developer adds to a block class reach behaviors: `ctx.block_under()` /
//! `ctx.block_at(p)` read them (and the built-in ones), gated by `reads Tiles`.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

/// A floor of plain Ground on the left and IcyGround (a Ground subclass with a
/// developer field `slip`) on the right; the player stands at `x`.
fn scene(x: f32, reads: &str) -> String {
    let grid: Vec<String> = (0..10).map(|y| if y >= 8 { format!("{}{}", "#".repeat(10), "I".repeat(10)) } else { ".".repeat(20) }).collect();
    let cells = grid.join("\\n");
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{}},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{cells}", "layer": "Solid", "collides": true, "style": "meadow", "palette": [
         {{ "char": "#", "name": "Ground", "classes": ["Ground","Block"] }},
         {{ "char": "I", "name": "IcyGround", "classes": ["IcyGround","Ground","Block"], "friction": 0.1, "fields": {{ "slip": 0.9, "cold": true, "sound": "crunch" }} }}
       ] }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"],
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [{x}, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "slip": -1, "cold": false, "sound": "", "traction": -1, "is_ground": false, "block": "" }},
       "behaviors": [{{ "key": "Player.Probe", "trigger": {{"kind":"tick"}}, "reads": [{reads}], "writes": ["slip","cold","sound","traction","is_ground","block"], "emits": [] }}] }}
  ]
}}"##
    )
}

/// Copies what the block underfoot says into the player's own fields.
fn probe(ctx: &Ctx, _: &Me, out: &mut Out) {
    match ctx.block_under() {
        Some(b) => {
            out.set_num("slip", b.num("slip"));
            out.set_bool("cold", b.bool("cold"));
            out.set_text("sound", &b.text("sound"));
            out.set_num("traction", b.num("friction"));
            out.set_bool("is_ground", b.is("Ground"));
            out.set_text("block", b.name());
        }
        None => out.set_text("block", "none"),
    }
}

const WRITES: &[&str] = &["slip", "cold", "sound", "traction", "is_ground", "block"];
fn with_tiles(key: &str) -> Option<Shipped> {
    (key == "Player.Probe").then_some(Shipped { run: probe, signature: Signature { trigger: "tick", reads: &["Tiles"], writes: WRITES, emits: &[] }, contract: "", code: 0 })
}
fn without_reads(key: &str) -> Option<Shipped> {
    (key == "Player.Probe").then_some(Shipped { run: probe, signature: Signature { trigger: "tick", reads: &[], writes: WRITES, emits: &[] }, contract: "", code: 0 })
}

fn player_after_a_tick(registry: fn(&str) -> Option<Shipped>, src: &str) -> J {
    let mut e = Engine::new(registry);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(1);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "p").unwrap()["fields"].clone()
}

#[test]
fn a_behavior_reads_fields_the_developer_added_to_a_block() {
    let p = player_after_a_tick(with_tiles, &scene(15.0, r#""Tiles""#));
    assert_eq!(p["block"], "IcyGround");
    assert!((p["slip"].as_f64().unwrap() - 0.9).abs() < 1e-6, "{p}");
    assert_eq!(p["cold"], true);
    assert_eq!(p["sound"], "crunch");
    // Built-in fields read the same way, and a subclass is still a Ground.
    assert!((p["traction"].as_f64().unwrap() - 0.1).abs() < 1e-6, "{p}");
    assert_eq!(p["is_ground"], true);
}

#[test]
fn a_block_without_the_field_reads_as_its_default_zero() {
    let p = player_after_a_tick(with_tiles, &scene(5.0, r#""Tiles""#));
    assert_eq!(p["block"], "Ground");
    assert_eq!(p["slip"].as_f64().unwrap(), 0.0);
    assert_eq!(p["cold"], false);
    assert!((p["traction"].as_f64().unwrap() - 1.0).abs() < 1e-6);
}

#[test]
fn reading_blocks_needs_tiles_in_reads() {
    let p = player_after_a_tick(without_reads, &scene(15.0, ""));
    // The read is refused (a fault), so nothing underfoot is seen.
    assert_ne!(p["block"], "IcyGround", "{p}");
}
