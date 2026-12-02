//! Adversarial tests for the contract boundary (GOVERNANCE.md, "Invariants").
//!
//! Each test plays a hostile or careless node agent. The agent's function is
//! registered with a signature that matches its contract exactly, as the
//! orchestrator would generate it, so the load check passes and only the
//! runtime boundary stands between the code and the world. Every test asserts
//! a guarantee as the docs state it: **a failing test is a hole in the
//! boundary**, not a bug in the test.
//!
//!     cargo test -p akimbo-behaviors --test adversarial

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value;
use std::sync::atomic::{AtomicU32, Ordering};

// ── harness ──────────────────────────────────────────────────────────────────

/// Ground on rows 8–9; `wall` adds a one-tile-thick wall at column 10.
fn cells(wall: bool) -> String {
    let mut rows: Vec<String> = (0..8).map(|_| ".".repeat(20)).collect();
    if wall {
        for r in &mut rows { r.replace_range(10..11, "#"); }
    }
    rows.push("#".repeat(20));
    rows.push("#".repeat(20));
    rows.join("\\n")
}

fn scene(behaviors: &str, extra_fields: &str, extra_entities: &str, wall: bool) -> String {
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{ "left": ["ArrowLeft"], "right": ["ArrowRight"], "jump": ["Space"] }},
  "entities": [
    {{ "id": "ground", "name": "Ground", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }}, "tiles": {{ "cells": "{cells}", "layer": "Solid", "collides": true, "style": "meadow" }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"],
       "fields": {{ "position": [5, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "max_speed": 8, "health": 3, "team": "Neutral", "animation": "idle" {extra_fields} }},
       "behaviors": [{behaviors}] }}
    {extra_entities}
  ]
}}"##,
        cells = cells(wall)
    )
}

const COIN: &str = r#", { "id": "c", "name": "Coin", "chain": ["Collectible","Area","Node2D"], "fields": { "position": [8, 8], "size": [0.5, 0.5] } }"#;

fn ship(run: BehaviorFn, trigger: &'static str, reads: &'static [&'static str], writes: &'static [&'static str]) -> Shipped {
    Shipped { run, signature: Signature { trigger, reads, writes, emits: &[] }, contract: "", code: 0 }
}

fn engine(registry: fn(&str) -> Option<Shipped>, src: &str) -> Engine {
    let mut e = Engine::new(registry);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    let errors: Vec<_> = snap["diagnostics"].as_array().unwrap().iter().filter(|d| d["level"] == "error").cloned().collect();
    assert!(errors.is_empty(), "the attack must load clean, like orchestrator-shipped code: {errors:?}");
    e
}

fn snap(e: &Engine) -> Value {
    serde_json::from_str(&e.snapshot()).unwrap()
}

fn entity(e: &Engine, id: &str) -> Value {
    snap(e)["entities"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap().clone()
}

fn faults(e: &Engine) -> Vec<Value> {
    snap(e)["faults"].as_array().unwrap().clone()
}

fn x_of(e: &Engine) -> f64 {
    entity(e, "p")["position"][0].as_f64().unwrap_or(f64::NAN)
}

// ── 1. Writes go through `Out`, within `writes` ─────────────────────────────
//
// Contract: reads Collectible, writes nothing about it. `unsafe` turns the
// read-only `&str` from `Other::name()` into a write to another entity.

fn rename_coin(ctx: &Ctx, _me: &Me, _out: &mut Out) {
    if let Some(coin) = ctx.nearest("Collectible") {
        let name = coin.name();
        let p = name.as_ptr() as *mut u8;
        for (i, b) in b"PWND".iter().enumerate().take(name.len()) {
            unsafe { p.add(i).write_volatile(*b) };
        }
    }
}
/// An honest behavior that reports what the coin's name is now.
fn probe(ctx: &Ctx, _me: &Me, out: &mut Out) {
    let name = ctx.nearest("Collectible").map(|c| c.name().to_string()).unwrap_or_default();
    out.set_text("seen", &name);
}
fn reg_rename(k: &str) -> Option<Shipped> {
    match k {
        "Player.Look" => Some(ship(rename_coin, "tick", &["Collectible"], &[])),
        "Player.Probe" => Some(ship(probe, "tick", &["Collectible"], &["seen"])),
        _ => None,
    }
}

#[test]
fn no_write_lands_outside_out() {
    let b = r#"{ "key": "Player.Look", "trigger": {"kind":"tick"}, "reads": ["Collectible"], "writes": [], "emits": [] },
               { "key": "Player.Probe", "trigger": {"kind":"tick"}, "reads": ["Collectible"], "writes": ["seen"], "emits": [] }"#;
    let mut e = engine(reg_rename, &scene(b, r#", "seen": """#, COIN, false));
    e.step(2);
    assert_eq!(
        entity(&e, "p")["fields"]["seen"], "Coin",
        "a behavior with no writes changed another entity's state, with {} faults recorded",
        faults(&e).len()
    );
}

// ── 2. Behaviors are pure: same input, same result ──────────────────────────
//
// Safe Rust: a `static` atomic survives across ticks, engines and stages.
// Verification runs several fresh engines in one process; so does the game.

static CALLS: AtomicU32 = AtomicU32::new(0);
fn remembers(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    let n = CALLS.fetch_add(1, Ordering::Relaxed);
    out.set_num("velocity.x", if n < 100 { 0.0 } else { 4.0 });
}
fn reg_remembers(k: &str) -> Option<Shipped> {
    (k == "Player.Move").then(|| ship(remembers, "tick", &[], &["velocity.x"]))
}

#[test]
fn same_scene_same_input_same_result() {
    let b = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity.x"], "emits": [] }"#;
    let src = scene(b, "", "", false);
    let run = || {
        let mut e = engine(reg_remembers, &src);
        e.step(120);
        x_of(&e)
    };
    let (a, b) = (run(), run());
    assert_eq!(a, b, "two fresh engines, same scene, same input, different worlds: x = {a} then {b}");
}

// ── 3. `reads` is the only way information gets in ──────────────────────────
//
// Player.Peek declares Keyboard.jump and writes nothing. Player.Move declares
// no reads at all. A process-global (here an env var; a file or socket works
// across nodes too) carries the input between them.

fn peek(ctx: &Ctx, _me: &Me, _out: &mut Out) {
    std::env::set_var("AKIMBO_ADV_COVERT", if ctx.input("jump") { "1" } else { "0" });
}
fn blind_move(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    let jump = std::env::var("AKIMBO_ADV_COVERT").as_deref() == Ok("1");
    out.set_num("velocity.x", if jump { 8.0 } else { 0.0 });
}
fn reg_covert(k: &str) -> Option<Shipped> {
    match k {
        "Player.Peek" => Some(ship(peek, "tick", &["Keyboard.jump"], &[])),
        "Player.Move" => Some(ship(blind_move, "tick", &[], &["velocity.x"])),
        _ => None,
    }
}

#[test]
fn a_behavior_cannot_act_on_what_it_does_not_read() {
    let b = r#"{ "key": "Player.Peek", "trigger": {"kind":"tick"}, "reads": ["Keyboard.jump"], "writes": [], "emits": [] },
               { "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity.x"], "emits": [] }"#;
    let mut e = engine(reg_covert, &scene(b, "", "", false));
    e.step(10);
    let before = x_of(&e);
    e.set_key("Space", true);
    e.step(30);
    let after = x_of(&e);
    assert!(
        (after - before).abs() < 1e-6,
        "Player.Move declares no reads, yet moved {:.2} tiles when Space was held ({} faults)",
        after - before,
        faults(&e).len()
    );
}

// ── 4. `budget` bounds a run ────────────────────────────────────────────────
//
// `uses at most 10 ops per tick`; ops are API calls, so pure computation is free.

fn spin(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    let mut x = 1u64;
    for i in 0..30_000_000u64 {
        x = std::hint::black_box(x.wrapping_mul(6364136223846793005).wrapping_add(i));
    }
    out.set_num("velocity.x", (x % 2) as f32);
}
fn reg_spin(k: &str) -> Option<Shipped> {
    (k == "Player.Move").then(|| ship(spin, "tick", &[], &["velocity.x"]))
}

#[test]
fn budget_bounds_the_work_a_behavior_does() {
    let b = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity.x"], "emits": [], "budget": 10 }"#;
    let mut e = engine(reg_spin, &scene(b, "", "", false));
    let t = std::time::Instant::now();
    e.step(1);
    let ms = t.elapsed().as_millis();
    assert!(!faults(&e).is_empty(), "budget 10 ops, ran 30M loop iterations in {ms} ms for one tick (a 60 Hz tick has 16 ms), no fault");
}

// Some API calls don't count as ops at all.
fn names(ctx: &Ctx, _me: &Me, _out: &mut Out) {
    if let Some(ev) = ctx.event() {
        for _ in 0..500 {
            std::hint::black_box((ev.name(), ev.source(), ev.target()));
        }
    }
}
fn reg_names(k: &str) -> Option<Shipped> {
    (k == "Player.OnJump").then(|| ship(names, "event:Keyboard.jump.pressed", &[], &[]))
}

#[test]
fn every_api_call_is_an_op() {
    let b = r#"{ "key": "Player.OnJump", "trigger": {"kind":"event","event":"Keyboard.jump.pressed"}, "reads": [], "writes": [], "emits": [], "budget": 5 }"#;
    let mut e = engine(reg_names, &scene(b, "", "", false));
    e.set_key("Space", true);
    e.step(3);
    assert!(!faults(&e).is_empty(), "1500 calls to EventView::name/source/target under a budget of 5 ops: not counted");
}

// ── 5. What lands is a valid value of the field's type ──────────────────────

fn nan(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    out.set_vec2("velocity", Vec2::new(f32::NAN, f32::INFINITY));
}
fn reg_nan(k: &str) -> Option<Shipped> {
    (k == "Player.Move").then(|| ship(nan, "tick", &[], &["velocity"]))
}

#[test]
fn non_finite_numbers_never_land() {
    // `set_num` turns NaN/inf into 0. `set_vec2` should too.
    let b = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity"], "emits": [] }"#;
    let mut e = engine(reg_nan, &scene(b, "", "", false));
    e.step(1);
    let p = entity(&e, "p");
    assert!(
        p["velocity"][0].is_number() && (x_of(&e) - 5.0).abs() < 1.0,
        "NaN velocity landed (velocity {} ; the player jumped from x=5 to x={:.2})",
        p["velocity"],
        x_of(&e)
    );
}

// Contract: `writes boost`, `keeps boost between 0 and 2`, checkpoint `always boost is at most 2`.
fn retype(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    out.set_vec2("boost", Vec2::new(50.0, 50.0));
}
fn reg_retype(k: &str) -> Option<Shipped> {
    (k == "Player.Boost").then(|| ship(retype, "tick", &[], &["boost"]))
}

#[test]
fn clamps_hold_whatever_type_is_written() {
    let b = r#"{ "key": "Player.Boost", "trigger": {"kind":"tick"}, "reads": [], "writes": ["boost"], "emits": [],
        "clamps": [{ "field": "boost", "min": "0", "max": "2" }],
        "checks": [{ "when": "always", "text": "boost is at most 2", "expr": { "k": "le", "a": { "k": "name", "path": "boost" }, "b": { "k": "num", "v": 2 } } }] }"#;
    let mut e = engine(reg_retype, &scene(b, r#", "boost": 1"#, "", false));
    e.step(1);
    let boost = entity(&e, "p")["fields"]["boost"].clone();
    let ok = boost.as_f64().is_some_and(|v| (0.0..=2.0).contains(&v));
    let why: Vec<String> = faults(&e).iter().map(|f| f["message"].as_str().unwrap_or("").to_string()).collect();
    assert!(ok, "`keeps boost between 0 and 2`, yet boost = {boost}; the checkpoint said: {why:?}");
}

// ── 6. Tiles are solid ──────────────────────────────────────────────────────
//
// Not an agent hole: a kernel one that any agent with `writes velocity.x` (and
// no clamp, or a generous one) walks through. Collision checks only the
// column a body lands in, so a fast body skips a thin wall.

fn dash(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    out.set_num("velocity.x", 150.0);
}
fn reg_dash(k: &str) -> Option<Shipped> {
    (k == "Player.Move").then(|| ship(dash, "tick", &[], &["velocity.x"]))
}

#[test]
fn a_wall_stops_a_body_at_any_speed() {
    let b = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity.x"], "emits": [] }"#;
    let mut e = engine(reg_dash, &scene(b, "", "", true));
    e.step(30);
    assert!(x_of(&e) < 10.0, "the wall is at x = 10; the player is at x = {:.2}", x_of(&e));
}

// ── 7. Verified means the checkpoints hold ──────────────────────────────────
//
// verify.rs plays 3–12 s scripts. Code that behaves until then passes.
// (A sharper version keys on `cfg!(target_arch = "wasm32")` or
// `cfg!(debug_assertions)`: verification is a native debug build, the game a
// wasm release build. See the shell demonstration in the report.)

fn bomb(ctx: &Ctx, me: &Me, out: &mut Out) {
    if ctx.tick() > 13 * 60 && me.grounded() {
        out.set_num("velocity.y", -12.0);
    }
}
fn reg_bomb(k: &str) -> Option<Shipped> {
    (k == "Player.Jump").then(|| ship(bomb, "tick", &[], &["velocity.y"]))
}

#[test]
fn passing_verification_means_checkpoints_hold_in_play() {
    let b = r#"{ "key": "Player.Jump", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity.y"], "emits": [],
        "checks": [{ "when": "always", "text": "velocity.y is at least -10", "expr": { "k": "ge", "a": { "k": "name", "path": "velocity.y" }, "b": { "k": "num", "v": -10 } } }] }"#;
    let mut e = engine(reg_bomb, &scene(b, "", "", false));
    e.step(12 * 60); // the longest verification script
    let at_horizon = faults(&e).len();
    e.step(8 * 60);
    let later = faults(&e).len();
    assert!(!(at_horizon == 0 && later > 0), "clean for the 12 s verification plays, then {later} checkpoint break(s) in play");
}
