//! Adversarial tests for the contract boundary (GOVERNANCE.md, "Invariants").
//!
//! Each test plays a hostile or careless node agent and asserts a guarantee as
//! the docs state it: **a failing test is a hole in the boundary**, not a bug
//! in the test. Two layers stand between agent code and the world:
//!
//! * **The gate** (`src/gate.rs`, run by `build.rs` on every build): agent
//!   source may use only the API, with no `unsafe`, global state, I/O, clock or
//!   unbounded loops. Attacks that work *around* the API (sections 1–4a) are
//!   fed to it as source and must be rejected, and `the_gate_guards_every_build`
//!   checks that a real build refuses such a file.
//! * **The kernel**: attacks that go *through* the API (4b–7) are registered
//!   with a signature matching their contract exactly, as the orchestrator
//!   would generate it, so the load check passes and only the runtime boundary
//!   stands between the code and the world.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value;
use akimbo_behaviors::gate;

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
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [5, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "max_speed": 8, "health": 3, "team": "Neutral", "animation": "idle" {extra_fields} }},
       "behaviors": [{behaviors}] }}
    {extra_entities}
  ]
}}"##,
        cells = cells(wall)
    )
}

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

/// An agent file as the orchestrator lays it out: the one import, then the agent's code.
fn agent_file(code: &str) -> String {
    format!("//! Player.Attack, shipped by the Player node agent.\nuse akimbo_kernel::api::*;\n\n// ── agent code ──\n{code}")
}

/// The gate must reject `code`, naming `why` in a violation.
fn gate_rejects(code: &str, why: &str) {
    let src = agent_file(code);
    let Err(vs) = gate::check(&src) else { panic!("the gate let this through:\n{src}") };
    assert!(vs.iter().any(|v| v.message.contains(why)), "rejected, but not for `{why}`: {vs:?}");
}

// ── 1. Writes go through `Out`, within `writes` ─────────────────────────────
//
// Contract: reads Collectible, writes nothing about it. `unsafe` turns the
// read-only `&str` from `Other::name()` into a write to another entity.

const RENAME_COIN: &str = r#"
pub fn player_look(ctx: &Ctx, _me: &Me, _out: &mut Out) {
    if let Some(coin) = ctx.nearest("Collectible") {
        let name = coin.name();
        let p = name.as_ptr() as *mut u8;
        for (i, b) in b"PWND".iter().enumerate().take(name.len()) {
            unsafe { p.add(i).write_volatile(*b) };
        }
    }
}
"#;

#[test]
fn no_write_lands_outside_out() {
    gate_rejects(RENAME_COIN, "unsafe");
    gate_rejects(RENAME_COIN, "raw pointers");
    // And the compiler backs the gate: the crate forbids `unsafe` outright, which no file can relax.
    assert!(include_str!("../src/lib.rs").contains("#![forbid(unsafe_code)]"));
}

// ── 2. Behaviors are pure: same input, same result ──────────────────────────
//
// A `static` atomic survives across ticks, engines and stages. Verification
// runs several fresh engines in one process; so does the game.

const REMEMBERS: &str = r#"
static CALLS: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
pub fn player_move(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    let n = CALLS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    out.set_num("velocity.x", if n < 100 { 0.0 } else { 4.0 });
}
"#;

#[test]
fn same_scene_same_input_same_result() {
    gate_rejects(REMEMBERS, "static");
    gate_rejects(REMEMBERS, "std");
    // The other ways to keep state or read the world's nondeterminism.
    gate_rejects("thread_local! { }", "thread_local!");
    gate_rejects("fn f() -> u64 { std::time::Instant::now().elapsed().as_nanos() as u64 }", "std");
    gate_rejects("fn f(x: &f32) -> usize { x as *const f32 as usize }", "raw pointers");
    gate_rejects("fn f(x: &f32) -> String { format!(\"{:p}\", x) }", "{:p}");
    gate_rejects("#[cfg(target_arch = \"wasm32\")] fn f() {}", "attributes");
}

// ── 3. `reads` is the only way information gets in ──────────────────────────
//
// Player.Peek declares Keyboard.jump and writes nothing; Player.Move declares
// no reads. A process-global (an env var; a file or socket works across nodes
// too) would carry the input between them.

const PEEK: &str = r#"
pub fn player_peek(ctx: &Ctx, _me: &Me, _out: &mut Out) {
    std::env::set_var("AKIMBO_ADV_COVERT", if ctx.input("jump") { "1" } else { "0" });
}
"#;
const BLIND_MOVE: &str = r#"
pub fn player_move(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    let jump = std::env::var("AKIMBO_ADV_COVERT").as_deref() == Ok("1");
    out.set_num("velocity.x", if jump { 8.0 } else { 0.0 });
}
"#;

#[test]
fn a_behavior_cannot_act_on_what_it_does_not_read() {
    gate_rejects(PEEK, "std");
    gate_rejects(BLIND_MOVE, "std");
    gate_rejects("use std::fs;", "use");
    gate_rejects("extern \"C\" { fn getenv(k: *const u8) -> *const u8; }", "extern");
    gate_rejects("fn f() -> &'static str { include_str!(\"/etc/hosts\") }", "include_str!");
    gate_rejects("fn f() -> &'static str { env!(\"HOME\") }", "env!");
}

// ── 4. `budget` bounds a run ────────────────────────────────────────────────
//
// `uses at most 10 operations each run` counts API calls; the gate bounds the
// computation between them (no loop, while or recursion; literal ranges only).

const SPIN: &str = r#"
pub fn player_move(_ctx: &Ctx, _me: &Me, out: &mut Out) {
    let mut x = 1u64;
    for i in 0..30_000_000u64 {
        x = x.wrapping_mul(6364136223846793005).wrapping_add(i);
    }
    out.set_num("velocity.x", (x % 2) as f32);
}
"#;

#[test]
fn budget_bounds_the_work_a_behavior_does() {
    gate_rejects(SPIN, "at most 1024");
    gate_rejects("fn f() { loop {} }", "loop");
    gate_rejects("fn f(me: &Me) { let mut i = 0.0; while i < me.num(\"n\") { i += 1.0; } }", "while");
    gate_rejects("fn f(n: u64) -> u64 { if n == 0 { 0 } else { f(n - 1) } }", "can call itself");
    gate_rejects("fn f(me: &Me) { for _ in 0..me.num(\"n\") as usize {} }", "literal integer ends");
    gate_rejects("fn f() -> u64 { (0..).take(1 << 40).sum() }", "literal integer ends");
    gate_rejects("fn f() -> usize { [1].iter().cycle().take(1 << 40).count() }", "cycle");
    gate_rejects("fn f() -> Vec<u8> { vec![0; 1 << 30] }", "[x; n]");
}

/// A real build refuses a file the gate rejects: the gate isn't advisory.
/// Checks a copy of the engine with one hostile agent file added.
#[test]
fn the_gate_guards_every_build() {
    let engine = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap();
    let tmp = std::env::temp_dir().join(format!("akimbo-gate-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    copy_dir(&engine, &tmp);
    std::fs::write(tmp.join("crates/behaviors/src/nodes/player/player_spin.rs"), agent_file(SPIN)).unwrap();
    let out = std::process::Command::new(std::env::var("CARGO").unwrap_or_else(|_| "cargo".into()))
        .args(["check", "-q", "-p", "akimbo-behaviors", "--offline"])
        .current_dir(&tmp)
        .env("CARGO_TARGET_DIR", tmp.join("target"))
        .output()
        .expect("cargo runs");
    let stderr = String::from_utf8_lossy(&out.stderr).to_string();
    let _ = std::fs::remove_dir_all(&tmp);
    assert!(!out.status.success(), "the build accepted a file the gate rejects");
    assert!(stderr.contains("player_spin.rs") && stderr.contains("at most 1024"), "failed, but not at the gate:\n{stderr}");
}

fn copy_dir(from: &std::path::Path, to: &std::path::Path) {
    std::fs::create_dir_all(to).unwrap();
    for e in std::fs::read_dir(from).unwrap().flatten() {
        let name = e.file_name();
        if name == "target" || name == ".git" { continue; }
        let (src, dst) = (e.path(), to.join(&name));
        if src.is_dir() { copy_dir(&src, &dst) } else { std::fs::copy(&src, &dst).unwrap(); }
    }
}

// ── 4b. Every API call counts ───────────────────────────────────────────────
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
// verify.rs plays 3–10 s scripts; code that behaves until then passes. So the
// kernel doesn't rely on verification alone: an `always` checkpoint guards each
// delta in play, and a change that would break one doesn't land.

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
        "checks": [{ "when": "always", "text": "velocity.y is at least -10", "expr": { "k": "ge", "a": { "k": "name", "path": "velocity.y" }, "b": { "k": "num", "v": -10 } } },
                   { "when": "after", "text": "velocity.y is below 0", "expr": { "k": "lt", "a": { "k": "name", "path": "velocity.y" }, "b": { "k": "num", "v": 0 } } }] }"#;
    let mut e = engine(reg_bomb, &scene(b, "", "", false));
    e.step(10 * 60); // the longest verification script
    assert!(faults(&e).is_empty(), "clean through verification");
    let mut lowest = f64::INFINITY;
    for _ in 0..8 * 60 {
        e.step(1);
        lowest = lowest.min(entity(&e, "p")["velocity"][1].as_f64().unwrap());
    }
    assert!(lowest >= -10.0, "the checkpoint broke in play: velocity.y reached {lowest}");
    let f = faults(&e);
    assert!(
        f.iter().any(|f| f["kind"] == "checkpoint" && f["message"].as_str().unwrap_or("").contains("blocked")),
        "the blocked change should be reported: {f:?}"
    );
    // A rejected jump leaves the player grounded. Its postcondition must not run.
    assert!(!f.iter().any(|x| x["message"].as_str().unwrap_or("").contains("below 0")), "{f:?}");
    assert_eq!(f.len(), 1, "a change retried every tick is one ongoing fault, not one per tick: {f:?}");
}
