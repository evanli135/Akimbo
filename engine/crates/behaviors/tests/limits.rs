//! Field limits and remembered values (ENGINE.md, "Field limits", "Checkpoints").
//!
//! A class can promise `health` never goes above `max_hp`; the kernel keeps that promise
//! whatever changes the field: a behavior's write, a `Change` request, a potion. A behavior
//! can `remember prev_health as health` before it runs and check it after:
//! `after running, health is prev_health + 1 or health is max_hp`.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

fn ship(run: BehaviorFn, trigger: &'static str, writes: &'static [&'static str], emits: &'static [&'static str]) -> Shipped {
    Shipped { run, signature: Signature { trigger, reads: &[], writes, emits }, contract: "", code: 0 }
}

/// Regenerate: ask to heal 1.
fn regen(_: &Ctx, me: &Me, out: &mut Out) {
    out.emit_to_with("Change", me.id(), &[("field", Value::Text("health".into())), ("by", Value::Num(1.0))]);
}
/// A buggy regen: heals 2, so it skips past what its checkpoint allows.
fn greedy(_: &Ctx, me: &Me, out: &mut Out) {
    out.emit_to_with("Change", me.id(), &[("field", Value::Text("health".into())), ("by", Value::Num(2.0))]);
}
/// Overfill a developer's own number.
fn pour(_: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("mana", me.num("mana") + 10.0);
}

fn lookup(key: &str) -> Option<Shipped> {
    Some(match key {
        "Player.Regen" => ship(regen, "every", &[], &["Change"]),
        "Player.Greedy" => ship(greedy, "every", &[], &["Change"]),
        "Player.Pour" => ship(pour, "every", &["mana"], &[]),
        _ => return None,
    })
}

fn path(p: &str) -> String {
    format!(r#"{{ "k": "name", "path": "{p}" }}"#)
}

/// `health is prev_health + 1 or health is max_hp`
fn regen_check() -> String {
    let plus1 = format!(r#"{{ "k": "add", "a": {}, "b": {{ "k": "num", "v": 1 }} }}"#, path("prev_health"));
    format!(
        r#"{{ "k": "or", "a": {{ "k": "eq", "a": {h}, "b": {plus1} }}, "b": {{ "k": "eq", "a": {h}, "b": {m} }} }}"#,
        h = path("health"),
        m = path("max_hp"),
    )
}

fn scene(behavior: &str, health: f32, extra_fields: &str, limits: &str) -> String {
    let check = regen_check();
    let b = match behavior {
        "Pour" => r#"{ "key": "Player.Pour", "trigger": {"kind":"every","seconds":0.5}, "reads": [], "writes": ["mana"], "emits": [] }"#.to_string(),
        name => format!(
            r#"{{ "key": "Player.{name}", "trigger": {{"kind":"every","seconds":0.5}}, "reads": [], "writes": [], "emits": ["Change"],
                 "remembers": [{{ "name": "prev_health", "expr": "health", "expr_expr": {h} }}],
                 "checks": [{{ "when": "after", "text": "health is prev_health + 1 or health is max_hp", "expr": {check} }}] }}"#,
            h = path("health"),
        ),
    };
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{}},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{rows}", "layer": "Solid", "collides": true, "style": "meadow", "palette": [ {{ "char": "#", "name": "Ground" }} ] }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "sprite": "player",
       "fields": {{ "position": [5.5, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "team": "Player", "health": {health}, "max_hp": 3 {extra_fields} }},
       "changeable": ["health"], "limits": [{limits}], "behaviors": [{b}] }}
  ]
}}"##,
        rows = vec![".".repeat(20); 8].join("\\n") + "\\n" + &"#".repeat(20) + "\\n" + &"#".repeat(20),
    )
}

const HEALTH_AT_MOST_MAX: &str = r#"{ "field": "health", "min": "0", "min_expr": { "k": "num", "v": 0 }, "max": "max_hp", "max_expr": { "k": "name", "path": "max_hp" } }"#;

fn play(src: &str, seconds: f32) -> (J, J) {
    let mut e = Engine::new(lookup);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step((seconds * 60.0) as u32);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let p = snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "p").unwrap()["fields"].clone();
    (p, snap)
}

#[test]
fn regen_with_a_remembered_value_passes_its_checkpoint_and_stops_at_the_limit() {
    // Health starts at 1 and full health is 99, so only the limit stops it at max_hp (3).
    let (p, snap) = play(&scene("Regen", 1.0, r#", "max_health": 99"#, HEALTH_AT_MOST_MAX), 3.0);
    assert_eq!(p["health"], 3.0, "healed up to max_hp and no further, though full health is 99: {p}");
    assert_eq!(snap["faults"], J::Array(vec![]), "health went 1 → 2 → 3 → 3: the checkpoint held every time");
}

#[test]
fn a_checkpoint_with_a_remembered_value_catches_a_buggy_heal() {
    let (_, snap) = play(&scene("Greedy", 0.5, r#", "max_health": 99"#, ""), 1.0);
    let faults = snap["faults"].as_array().unwrap();
    assert!(
        faults.iter().any(|f| f["kind"] == "checkpoint" && f["message"].as_str().unwrap().contains("prev_health + 1")),
        "healing by 2 breaks `health is prev_health + 1 or …`: {faults:?}"
    );
}

#[test]
fn a_limit_holds_against_a_behaviors_own_writes() {
    let mana = r#"{ "field": "mana", "min": "", "max": "max_mana", "max_expr": { "k": "name", "path": "max_mana" } }"#;
    let (p, snap) = play(&scene("Pour", 3.0, r#", "mana": 0, "max_mana": 25"#, mana), 3.0);
    assert_eq!(p["mana"], 25.0, "poured past 25, kept at 25: {p}");
    assert_eq!(snap["diagnostics"].as_array().unwrap().iter().filter(|d| d["level"] == "error").count(), 0, "{}", snap["diagnostics"]);
}

#[test]
fn a_bad_limit_is_reported_at_load() {
    let bad = r#"{ "field": "health", "min": "", "max": "nope", "max_expr": { "k": "name", "path": "nope" } }"#;
    let mut e = Engine::new(lookup);
    e.load_scene(&scene("Regen", 1.0, "", bad)).expect("scene loads");
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    assert!(snap["diagnostics"].as_array().unwrap().iter().any(|d| d["code"] == "bad-rule" && d["message"].as_str().unwrap().contains("nope")), "{}", snap["diagnostics"]);
}
