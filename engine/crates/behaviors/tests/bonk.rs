//! Who may break a brick, and who hears about it (ENGINE.md, "Blocks"): a body breaks
//! breakable blocks only if it `breaks_blocks` (a "big" form sets it), anyone else bonks.
//! `Bumped` and `Broken` go to everyone, and a condition can tell who sent them:
//! `event.from_me`, `"BigPlayer" is in event.source.classes`.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

fn ship(run: BehaviorFn, trigger: &'static str, writes: &'static [&'static str]) -> Shipped {
    Shipped { run, signature: Signature { trigger, reads: &[], writes, emits: &[] }, contract: "", code: 0 }
}

/// The body's own: count the bumps it made.
fn bonk(_: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("bonks", me.num("bonks") + 1.0);
}
/// Someone else's: note that a BigPlayer bumped something.
fn watch(_: &Ctx, _: &Me, out: &mut Out) {
    out.set_bool("saw_big", true);
}
/// Counts every Broken it hears.
fn crumble(_: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("broken", me.num("broken") + 1.0);
}

fn lookup(key: &str) -> Option<Shipped> {
    Some(match key {
        "Me.Bonk" => ship(bonk, "event:Bumped", &["bonks"]),
        "Watcher.Watch" => ship(watch, "event:Bumped", &["saw_big"]),
        "Watcher.Crumble" => ship(crumble, "event:Broken", &["broken"]),
        k => akimbo_behaviors::lookup(k)?,
    })
}

const FROM_ME: &str = r#"{ "k": "name", "path": "event.from_me" }"#;
const SOURCE_IS_BIG: &str = r#"{ "k": "in", "a": { "k": "text", "v": "BigPlayer" }, "set": { "k": "name", "path": "event.source.classes" } }"#;

fn scene(chain: &str, breaks: bool) -> String {
    let mut grid: Vec<String> = (0..10).map(|y| if y >= 8 { "#".repeat(20) } else { ".".repeat(20) }).collect();
    grid[5] = ".....B..............".into();
    let cells = grid.join("\\n");
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{ "jump": ["Space"] }},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{cells}", "layer": "Solid", "collides": true, "style": "meadow",
         "palette": [ {{ "char": "#", "name": "Ground" }}, {{ "char": "B", "name": "Brick", "breakable": true }} ] }} }},
    {{ "id": "p", "name": "Player", "chain": [{chain}], "sprite": "player",
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": {breaks}, "jump_input": "jump", "position": [5.5, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "jump_height": 3.5, "jump_buffer": 0.1, "coyote_time": 0.1, "team": "Player", "health": 3, "bonks": 0 }},
       "behaviors": [
         {{ "key": "Player.Jump", "trigger": {{"kind":"tick"}}, "reads": ["Keyboard.jump"], "writes": ["velocity.y"], "emits": [] }},
         {{ "key": "Me.Bonk", "trigger": {{"kind":"event","event":"Bumped","where":"event.from_me","where_expr":{FROM_ME}}}, "reads": [], "writes": ["bonks"], "emits": [] }}
       ] }},
    {{ "id": "w", "name": "Watcher", "chain": ["Watcher","Node2D"], "fields": {{ "position": [1, 1], "saw_big": false, "broken": 0 }},
       "behaviors": [
         {{ "key": "Watcher.Watch", "trigger": {{"kind":"event","event":"Bumped","where":"\"BigPlayer\" is in event.source.classes","where_expr":{SOURCE_IS_BIG}}}, "reads": [], "writes": ["saw_big"], "emits": [] }},
         {{ "key": "Watcher.Crumble", "trigger": {{"kind":"event","event":"Broken"}}, "reads": [], "writes": ["broken"], "emits": [] }}
       ] }}
  ]
}}"##
    )
}

fn run(chain: &str, breaks: bool) -> (Engine, J, J) {
    let mut e = Engine::new(lookup);
    e.load_scene(&scene(chain, breaks)).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(10);
    e.set_key("Space", true);
    e.step(30);
    e.set_key("Space", false);
    e.step(60);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let of = |id: &str| snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap()["fields"].clone();
    let (p, w) = (of("p"), of("w"));
    assert_eq!(snap["faults"], J::Array(vec![]), "no faults");
    (e, p, w)
}

/// Jump again and report how high the player got: under a brick that's still there, not far.
fn apex(e: &mut Engine) -> f64 {
    e.set_key("Space", true);
    let mut top = f64::MAX;
    for _ in 0..40 {
        e.step(1);
        let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
        let y = snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "p").unwrap()["position"][1].as_f64().unwrap();
        top = top.min(y);
    }
    top
}

#[test]
fn a_small_body_bonks_a_brick_and_knows_it() {
    let (mut e, p, w) = run(r#""Player","Body","Node2D""#, false);
    assert!(p["bonks"].as_f64().unwrap() >= 1.0, "the player heard its own bump: {p}");
    assert_eq!(w["broken"], 0.0, "nothing broke");
    assert_eq!(w["saw_big"], false, "a small player isn't a BigPlayer");
    assert!(apex(&mut e) > 5.9, "the brick is still there, so the next jump stops under it");
}

#[test]
fn a_big_form_breaks_it_and_others_can_tell_who_did() {
    let (mut e, p, w) = run(r#""BigPlayer","Player","Body","Node2D""#, true);
    assert!(p["bonks"].as_f64().unwrap() >= 1.0, "{p}");
    assert_eq!(w["broken"], 1.0, "the brick broke, and everyone heard: {w}");
    assert_eq!(w["saw_big"], true, "the watcher could tell a BigPlayer did it");
    assert!(apex(&mut e) < 6.0, "nothing left to hit");
}

/// Player.Grow (when the stage starts): become a BigPlayer, the form that breaks blocks.
fn grow(_: &Ctx, _: &Me, out: &mut Out) {
    out.emit_with("Wrap", &[("class", Value::Text("BigPlayer".into()))]);
}

#[test]
fn wrapping_into_a_big_form_is_what_lets_a_small_player_break_bricks() {
    fn lookup2(key: &str) -> Option<Shipped> {
        if key == "Player.Grow" {
            return Some(Shipped { run: grow, signature: Signature { trigger: "enter", reads: &[], writes: &[], emits: &["Wrap"] }, contract: "", code: 0 });
        }
        lookup(key)
    }
    // The small Player can't break blocks; its BigPlayer form (a subclass) can.
    // A form carries its behaviors (the editor exports inherited ones too): here, the same Jump.
    let form = r#"{ "class": "BigPlayer", "chain": ["BigPlayer","Player","Body","Node2D"], "sprite": "player", "fields": { "breaks_blocks": true }, "behaviors": [{ "key": "Player.Jump", "trigger": {"kind":"tick"}, "reads": ["Keyboard.jump"], "writes": ["velocity.y"], "emits": [] }], "changeable": ["health"] }"#;
    let grow_spec = r#"{ "key": "Player.Grow", "trigger": {"kind":"enter"}, "reads": [], "writes": [], "emits": ["Wrap"], "wraps": ["BigPlayer"] }"#;
    let src = scene(r#""Player","Body","Node2D""#, false)
        .replacen(r#""behaviors": [
         { "key": "Player.Jump""#, &format!(r#""forms": [{form}], "behaviors": [
         {grow_spec},
         {{ "key": "Player.Jump""#), 1);
    assert!(src.contains("Player.Grow"), "the player got the Grow behavior");
    let mut e = Engine::new(lookup2);
    e.load_scene(&src).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(10);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let p = snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "p").unwrap().clone();
    assert_eq!(p["class"], "BigPlayer", "wrapped: {}", p["class"]);
    e.set_key("Space", true);
    e.step(30);
    e.set_key("Space", false);
    e.step(60);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let w = snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "w").unwrap()["fields"].clone();
    assert_eq!(w["broken"], 1.0, "as a BigPlayer it broke the brick: {w}");
    assert_eq!(w["saw_big"], true);
}
