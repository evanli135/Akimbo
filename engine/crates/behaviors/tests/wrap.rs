//! Wrapping (ENGINE.md, "Wrapping") and recipients ("Recipients").

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

fn ship(run: BehaviorFn, trigger: &'static str, writes: &'static [&'static str], emits: &'static [&'static str]) -> Shipped {
    Shipped { run, signature: Signature { trigger, reads: &[], writes, emits }, contract: "", code: 0 }
}

/// The flower: on touching a Player, ask it to wrap in the class named by its `gives` field.
fn give(ctx: &Ctx, me: &Me, out: &mut Out) {
    let class = me.text("gives");
    out.emit_with("Wrap", &[("class", Value::Text(class)), ("seconds", Value::Num(me.num("seconds")))]);
    let _ = ctx;
    out.despawn();
}
/// The same, but sent to itself: its contract only lets it reach what it touches.
fn give_wrong(_: &Ctx, me: &Me, out: &mut Out) {
    out.emit_to_with("Wrap", me.id(), &[("class", Value::Text(me.text("gives")))]);
}
fn glow(_: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("glow", me.num("glow") + 1.0);
}
fn quit(_: &Ctx, me: &Me, out: &mut Out) {
    if me.num("glow") >= 3.0 { out.emit("Unwrap"); }
}
fn pull(_: &Ctx, _: &Me, out: &mut Out) {
    out.emit("Open");
}
fn open(_: &Ctx, _: &Me, out: &mut Out) {
    out.set_bool("opened", true);
}

fn registry(key: &str) -> Option<Shipped> {
    Some(match key {
        "Flower.Give" => ship(give, "touch:Player", &[], &["Wrap"]),
        "Flower.GiveWrong" => ship(give_wrong, "touch:Player", &[], &["Wrap"]),
        "FirePlayer.Glow" | "BigPlayer.Glow" => ship(glow, "tick", &["glow"], &[]),
        "FirePlayer.Quit" => ship(quit, "tick", &[], &["Unwrap"]),
        "Lever.Pull" => ship(pull, "enter", &[], &["Open"]),
        "Door.Open" => ship(open, "event:Open", &["opened"], &[]),
        _ => return None,
    })
}

const GLOW: &str = r#"{ "key": "FirePlayer.Glow", "trigger": { "kind": "tick" }, "reads": [], "writes": ["glow"], "emits": [] }"#;
const QUIT: &str = r#"{ "key": "FirePlayer.Quit", "trigger": { "kind": "tick" }, "reads": [], "writes": [], "emits": ["Unwrap"] }"#;

fn form(class: &str, chain: &str, fields: &str, behaviors: &str) -> String {
    format!(r#"{{ "class": "{class}", "chain": [{chain}], "sprite": "player", "fields": {{ {fields} }}, "behaviors": [{behaviors}], "changeable": ["health"] }}"#)
}

fn fire() -> String {
    form("FirePlayer", r#""FirePlayer","Player","Body","Node2D""#, r#""attack_damage": 2, "glow": 0"#, GLOW)
}

/// A player at x=5 with `forms`, and a flower at x=`fx` giving `gives` for `secs` (its behavior: `flower`).
fn scene(forms: &[String], fx: f32, gives: &str, secs: f32, flower: &str) -> String {
    format!(
        r##"{{
  "stage": {{ "name": "T", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#000" }},
  "bindings": {{}},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "\n\n\n\n\n\n\n\n####################", "layer": "Solid", "collides": true, "style": "meadow" }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "sprite": "player",
       "fields": {{ "position": [5, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "health": 3, "team": "Player", "attack_damage": 0, "max_speed": 8 }},
       "behaviors": [], "changeable": ["health"], "forms": [{forms}] }},
    {{ "id": "f", "name": "Flower", "chain": ["Flower","Node2D"], "sprite": "gem",
       "fields": {{ "position": [{fx}, 8], "radius": 0.5, "gives": "{gives}", "seconds": {secs} }}, "behaviors": [{flower}] }}
  ]
}}"##,
        forms = forms.join(",")
    )
}

fn give_spec(wraps: &str) -> String {
    format!(r#"{{ "key": "Flower.Give", "trigger": {{ "kind": "touch", "target": "Player" }}, "reads": [], "writes": [], "emits": ["Wrap"], "wraps": [{wraps}], "sends": [{{ "event": "Wrap", "to": "touched" }}] }}"#)
}

fn engine(src: &str) -> Engine {
    let mut e = Engine::new(registry);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    e
}

fn snap(e: &Engine) -> J {
    serde_json::from_str(&e.snapshot()).unwrap()
}
fn ent(e: &Engine, id: &str) -> J {
    snap(e)["entities"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap().clone()
}
fn events(e: &mut Engine) -> Vec<(String, String)> {
    let v: J = serde_json::from_str(&e.drain_events()).unwrap();
    v.as_array().unwrap().iter().map(|x| (x["name"].as_str().unwrap().to_string(), x["data"]["class"].as_str().unwrap_or("").to_string())).collect()
}

#[test]
fn touching_the_flower_wraps_the_player_then_it_wears_off() {
    let mut e = engine(&scene(&[fire()], 5.0, "FirePlayer", 1.0, &give_spec(r#""FirePlayer""#)));
    e.step(4);
    let p = ent(&e, "p");
    assert_eq!(p["class"], "FirePlayer", "{p}");
    assert_eq!(p["fields"]["attack_damage"], 2.0, "the subclass's value wins over the node's own: {p}");
    assert!(p["fields"]["glow"].as_f64().unwrap() >= 1.0, "the subclass's behaviors run: {p}");
    assert_eq!(p["fields"]["health"], 3.0, "live state is kept");
    assert!(events(&mut e).contains(&("Wrapped".into(), "FirePlayer".into())));
    assert_eq!(ent(&e, "f")["hidden"], true, "the flower is gone");

    e.step(60);
    let p = ent(&e, "p");
    assert!(p["class"].is_null(), "unwrapped after its seconds: {p}");
    assert_eq!(p["fields"]["attack_damage"], 0.0, "{p}");
    assert!(p["fields"].get("glow").is_none(), "fields the wrap added are gone: {p}");
    assert!(events(&mut e).contains(&("Unwrapped".into(), "FirePlayer".into())));
}

#[test]
fn a_wrap_without_a_wraps_rule_is_refused() {
    let mut e = engine(&scene(&[fire()], 5.0, "FirePlayer", 0.0, &give_spec("")));
    e.step(4);
    assert!(ent(&e, "p")["class"].is_null());
    let faults = snap(&e)["faults"].to_string();
    assert!(faults.contains("wraps into FirePlayer"), "{faults}");
}

#[test]
fn a_class_the_node_cant_become_is_refused() {
    // The player has no FirePlayer form (the editor exports only concrete subclasses of its class).
    let mut e = engine(&scene(&[], 5.0, "FirePlayer", 0.0, &give_spec(r#""FirePlayer""#)));
    e.step(4);
    assert!(ent(&e, "p")["class"].is_null());
    let faults = snap(&e)["faults"].to_string();
    assert!(faults.contains("can't wrap in `FirePlayer`"), "{faults}");
}

#[test]
fn an_event_can_only_go_where_its_contract_sends_it() {
    let spec = r#"{ "key": "Flower.GiveWrong", "trigger": { "kind": "touch", "target": "Player" }, "reads": [], "writes": [], "emits": ["Wrap"], "wraps": ["FirePlayer"], "sends": [{ "event": "Wrap", "to": "touched" }] }"#;
    let mut e = engine(&scene(&[fire()], 5.0, "FirePlayer", 0.0, spec));
    e.step(4);
    let faults = snap(&e)["faults"].to_string();
    assert!(faults.contains("sends it only to the touched node"), "{faults}");
}

#[test]
fn another_subclass_swaps_and_a_deeper_one_stacks() {
    let big = form("BigPlayer", r#""BigPlayer","Player","Body","Node2D""#, r#""size": [0.8, 2]"#, "");
    let fire_big = form("FirePlayer", r#""FirePlayer","BigPlayer","Player","Body","Node2D""#, r#""size": [0.8, 2], "attack_damage": 2"#, "");
    let umbrella = form("UmbrellaPlayer", r#""UmbrellaPlayer","Player","Body","Node2D""#, r#""gravity_scale": 0.3"#, "");
    let forms = [big, fire_big, umbrella];
    let flower = |gives: &str| scene(&forms, 5.0, gives, 0.0, &give_spec(r#""BigPlayer","FirePlayer","UmbrellaPlayer""#));

    // Big, then Fire (extends Big): stacked.
    let mut e = engine(&flower("BigPlayer"));
    e.step(3);
    assert_eq!(ent(&e, "p")["class"], "BigPlayer");
    e.load_scene(&flower("FirePlayer").replace(r#""forms""#, r#""wrapped": [{ "class": "BigPlayer" }], "forms""#)).unwrap();
    e.set_mode(Mode::Play);
    e.step(3);
    let p = ent(&e, "p");
    assert_eq!(p["class"], "FirePlayer", "{p}");
    assert_eq!(p["wraps"].as_array().unwrap().len(), 2, "Fire stacks on Big: {p}");

    // Fire, then Umbrella (not a subclass of Fire): swapped.
    e.load_scene(&flower("UmbrellaPlayer").replace(r#""forms""#, r#""wrapped": [{ "class": "FirePlayer" }], "forms""#)).unwrap();
    e.set_mode(Mode::Play);
    e.step(3);
    let p = ent(&e, "p");
    assert_eq!(p["class"], "UmbrellaPlayer", "{p}");
    assert_eq!(p["wraps"].as_array().unwrap().len(), 1, "{p}");
    assert!((p["fields"]["gravity_scale"].as_f64().unwrap() - 0.3).abs() < 1e-6, "{p}");
    assert_eq!(p["fields"]["attack_damage"], 0.0, "Fire's values are gone: {p}");
}

#[test]
fn a_wrapped_node_unwraps_itself() {
    let fire = form("FirePlayer", r#""FirePlayer","Player","Body","Node2D""#, r#""glow": 0"#, &format!("{GLOW},{QUIT}"));
    let mut e = engine(&scene(&[fire], 5.0, "FirePlayer", 0.0, &give_spec(r#""FirePlayer""#)));
    e.step(3);
    assert_eq!(ent(&e, "p")["class"], "FirePlayer");
    e.step(10);
    let p = ent(&e, "p");
    assert!(p["class"].is_null(), "{p}");
}

#[test]
fn an_event_sent_to_no_one_goes_to_its_declared_recipient() {
    let src = r##"{
  "stage": { "name": "T", "gravity": 0, "terminal_velocity": 20, "bounds": [20, 10], "background": "#000" }, "bindings": {},
  "entities": [
    { "id": "lever", "name": "Lever", "chain": ["Lever","Node2D"], "fields": { "position": [1, 1], "door": { "ref": "d2" } },
      "behaviors": [{ "key": "Lever.Pull", "trigger": { "kind": "enter" }, "reads": [], "writes": [], "emits": ["Open"], "sends": [{ "event": "Open", "to": "field:door" }] }] },
    { "id": "d1", "name": "Door 1", "chain": ["Door","Node2D"], "fields": { "position": [3, 1], "opened": false },
      "behaviors": [{ "key": "Door.Open", "trigger": { "kind": "event", "event": "Open" }, "reads": [], "writes": ["opened"], "emits": [] }] },
    { "id": "d2", "name": "Door 2", "chain": ["Door","Node2D"], "fields": { "position": [5, 1], "opened": false },
      "behaviors": [{ "key": "Door.Open", "trigger": { "kind": "event", "event": "Open" }, "reads": [], "writes": ["opened"], "emits": [] }] }
  ]
}"##;
    let mut e = engine(src);
    e.step(3);
    assert_eq!(ent(&e, "d2")["fields"]["opened"], true, "the lever's door opened");
    assert_eq!(ent(&e, "d1")["fields"]["opened"], false, "the other door didn't");
}
