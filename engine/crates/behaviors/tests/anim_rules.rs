//! Animation rules (ENGINE.md, "Animation"): a class's ordered "play this clip when …"
//! list, applied by the kernel every tick after physics. No behavior writes `animation`.
//! The body here is a plain developer class, not a library one.

use akimbo_kernel::host::{Engine, Mode};
use serde_json::{json, Value as J};

fn cond(src: &str) -> J {
    // The editor sends a parsed tree; these are the three shapes the test needs.
    match src {
        "not grounded and velocity.y < 0" => json!({ "k": "and", "a": { "k": "not", "a": { "k": "name", "path": "grounded" } }, "b": { "k": "lt", "a": { "k": "name", "path": "velocity.y" }, "b": { "k": "num", "v": 0 } } }),
        "not grounded" => json!({ "k": "not", "a": { "k": "name", "path": "grounded" } }),
        "nonsense" => json!({ "k": "name", "path": "no_such_field" }),
        _ => unreachable!(),
    }
}

fn scene(rules: &[(&str, &str)], writes_animation: bool) -> String {
    let animate: Vec<J> = rules.iter().map(|(clip, when)| if when.is_empty() { json!({ "clip": clip, "when": "" }) } else { json!({ "clip": clip, "when": when, "when_expr": cond(when) }) }).collect();
    let behaviors = if writes_animation { json!([{ "key": "Bob.Animate", "trigger": { "kind": "tick" }, "reads": [], "writes": ["animation"], "emits": [] }]) } else { json!([]) };
    let cells = (0..10).map(|y| if y >= 8 { "#".repeat(20) } else { ".".repeat(20) }).collect::<Vec<_>>().join("\n");
    json!({
        "stage": { "name": "T", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" },
        "bindings": {},
        "entities": [
            { "id": "map", "name": "Map", "chain": ["Tilemap", "Node2D"], "fields": { "position": [0, 0] },
              "tiles": { "cells": cells, "layer": "Solid", "collides": true, "style": "meadow", "palette": [{ "char": "#", "name": "Ground" }] } },
            { "id": "bob", "name": "Bob", "chain": ["Bob", "Body", "Node2D"], "sprite": "player",
              "fields": { "position": [5.5, 4], "velocity": [0, 0], "size": [0.8, 1], "gravity_scale": 1, "animation": "idle" },
              "behaviors": behaviors, "animate": animate }
        ]
    })
    .to_string()
}

fn clip(e: &Engine) -> String {
    let s: J = serde_json::from_str(&e.snapshot()).unwrap();
    s["entities"].as_array().unwrap().iter().find(|x| x["id"] == "bob").unwrap()["fields"]["animation"].as_str().unwrap().to_string()
}

fn engine(src: &str) -> Engine {
    let mut e = Engine::new(|_| None);
    e.load_scene(src).expect("loads");
    e.set_mode(Mode::Play);
    e
}

#[test]
fn the_first_rule_that_holds_picks_the_clip() {
    let mut e = engine(&scene(&[("jump", "not grounded and velocity.y < 0"), ("fall", "not grounded"), ("idle", "")], false));
    e.step(2);
    assert_eq!(clip(&e), "fall", "dropped from y=4: in the air, going down");
    e.step(90);
    assert_eq!(clip(&e), "idle", "landed: nothing else holds, the last rule always does");
}

#[test]
fn a_behavior_that_writes_animation_conflicts_with_rules() {
    let e = engine(&scene(&[("idle", "")], true));
    let s: J = serde_json::from_str(&e.snapshot()).unwrap();
    let d = s["diagnostics"].as_array().unwrap();
    assert!(d.iter().any(|d| d["code"] == "two-writers" && d["message"].as_str().unwrap().contains("animation rules")), "{d:?}");
}

#[test]
fn a_condition_that_cannot_evaluate_is_reported_at_load() {
    let e = engine(&scene(&[("jump", "nonsense"), ("idle", "")], false));
    let s: J = serde_json::from_str(&e.snapshot()).unwrap();
    let d = s["diagnostics"].as_array().unwrap();
    assert!(d.iter().any(|d| d["code"] == "bad-rule" && d["behavior"] == "Bob animation"), "{d:?}");
}
