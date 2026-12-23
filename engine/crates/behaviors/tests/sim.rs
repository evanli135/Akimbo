//! End-to-end kernel tests with the reference behaviors.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value;

const GROUND: &str = "....................\n....................\n....................\n....................\n....................\n....................\n....................\n....................\n####################\n####################";

fn scene(player_behaviors: &str, extra: &str) -> String {
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{ "left": ["ArrowLeft"], "right": ["ArrowRight"], "jump": ["Space"], "attack": ["X"] }},
  "entities": [
    {{ "id": "ground", "name": "Ground", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }}, "tiles": {{ "cells": "{GROUND}", "layer": "Solid", "collides": true, "style": "meadow" }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "sprite": "player",
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [5, 4], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "max_speed": 8, "acceleration": 60, "air_control": 0.7, "jump_height": 3.5, "coyote_time": 0.1, "jump_buffer": 0.1, "health": 3, "animation": "idle",
                   "team": "Player", "stomp_damage": 1, "stomp_bounce": 2, "invincible_time": 1, "knockback": 6, "on_death": "Restart stage",
                   "attack_damage": 1, "attack_range": 1.2, "attack_cooldown": 0.35 }},
       "behaviors": [{player_behaviors}] }}
    {extra}
  ]
}}"##,
        GROUND = GROUND.replace('\n', "\\n")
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

fn player(e: &Engine) -> Value {
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == "p").unwrap().clone()
}

#[test]
fn falls_and_lands_on_ground() {
    let mut e = engine(&scene(MOVE, ""));
    e.step(120);
    let p = player(&e);
    assert_eq!(p["grounded"], true);
    assert!((p["position"][1].as_f64().unwrap() - 8.0).abs() < 1e-3, "feet rest on row 8: {p}");
}

#[test]
fn moves_right_and_respects_clamp() {
    let mut e = engine(&scene(MOVE, ""));
    e.step(60);
    e.set_key("ArrowRight", true);
    e.step(60);
    let p = player(&e);
    let vx = p["velocity"][0].as_f64().unwrap();
    assert!(vx > 7.9 && vx <= 8.0 + 1e-4, "reaches but never exceeds max_speed: {vx}");
    assert!(p["position"][0].as_f64().unwrap() > 9.0);
}

#[test]
fn jumps_on_press() {
    let mut e = engine(&scene(&format!("{MOVE},{JUMP}"), ""));
    e.step(60);
    e.set_key("Space", true);
    e.step(2);
    e.set_key("Space", false);
    e.step(10);
    let p = player(&e);
    assert_eq!(p["grounded"], false);
    assert!(p["position"][1].as_f64().unwrap() < 7.0, "rose above the ground: {p}");
}

/// A registry whose Player.Move claims a signature it doesn't honour: it declares
/// `velocity.y` but writes `velocity.x`. The load check can't see inside the
/// function, so the runtime scope check is the second line of defence.
fn lying(key: &str) -> Option<Shipped> {
    let s = akimbo_behaviors::lookup(key)?;
    if key != "Player.Move" { return Some(s); }
    Some(Shipped { signature: Signature { writes: &["velocity.y"], ..s.signature }, ..s })
}

#[test]
fn undeclared_write_is_a_local_fault() {
    let bad = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": ["Keyboard.left","Keyboard.right"], "writes": ["velocity.y"], "emits": [] }"#;
    let mut e = Engine::new(lying);
    e.load_scene(&scene(bad, "")).unwrap();
    e.set_mode(Mode::Play);
    assert!(diagnostics(&e).is_empty(), "signature matches the contract: {:?}", diagnostics(&e));
    e.set_key("ArrowRight", true);
    e.step(120);
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    let faults = snap["faults"].as_array().unwrap();
    assert!(!faults.is_empty());
    assert!(faults[0]["message"].as_str().unwrap().contains("velocity.x"));
    // the delta was dropped, but the world (gravity, landing) kept running
    let p = player(&e);
    assert_eq!(p["velocity"][0].as_f64().unwrap(), 0.0);
    assert_eq!(p["grounded"], true);
}

#[test]
fn unshipped_behaviors_are_reported() {
    let hop = r#"{ "key": "Slime.NeverShipped", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity.y"], "emits": [] }"#;
    let mut e = engine(&scene(hop, ""));
    e.step(1);
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    assert_eq!(snap["unimplemented"][0], "Slime.NeverShipped");
}

#[test]
fn renders_a_frame() {
    let mut e = engine(&scene(MOVE, ""));
    e.register_sprite("player", 1, 1, &[255, 0, 0, 255]);
    let (w, h) = e.frame_size();
    let px = e.render();
    assert_eq!(px.len(), w * h * 4);
    let _ = Vec2::ZERO;
}

const ANIMATE: &str = r#"{ "key": "Player.Animate", "trigger": {"kind":"tick"}, "reads": [], "writes": ["animation"], "emits": [] }"#;

#[test]
fn animate_switches_clips_and_restarts_the_clock() {
    let mut e = engine(&scene(&format!("{MOVE},{ANIMATE}"), ""));
    e.step(80); // fall, then land
    assert_eq!(player(&e)["animation"], "idle");
    e.set_key("ArrowRight", true);
    e.step(20);
    assert_eq!(player(&e)["animation"], "run");
}

#[test]
fn renderer_picks_frames_from_registered_clips() {
    let mut e = engine(&scene(ANIMATE, ""));
    e.register_sprite("player", 1, 1, &[1, 1, 1, 255]);
    e.register_sprite("player@idle#0", 1, 1, &[2, 2, 2, 255]);
    e.register_clip("player@idle", 4.0, 1, true);
    e.step(1);
    let _ = e.render(); // must not panic, and resolves the clip frame
}

fn apex_after(e: &mut Engine, ticks: u32) -> f64 {
    let mut top = f64::MAX;
    for _ in 0..ticks {
        e.step(1);
        top = top.min(player(e)["position"][1].as_f64().unwrap());
    }
    8.0 - top
}

#[test]
fn tap_shorter_than_a_frame_still_jumps() {
    let mut e = engine(&scene(JUMP, ""));
    e.step(60);
    e.set_key("Space", true);
    e.set_key("Space", false); // down and up between two ticks
    assert!(apex_after(&mut e, 40) > 0.5, "the tap registered");
}

#[test]
fn holding_jumps_higher_than_tapping() {
    let mut held = engine(&scene(JUMP, ""));
    held.step(60);
    held.set_key("Space", true);
    let full = apex_after(&mut held, 60);
    let mut tap = engine(&scene(JUMP, ""));
    tap.step(60);
    tap.set_key("Space", true);
    tap.step(2);
    tap.set_key("Space", false);
    let short = apex_after(&mut tap, 60);
    assert!((full - 3.5).abs() < 0.15, "full jump reaches jump_height: {full}");
    assert!(short < full * 0.5 && short > 0.5, "tap is a short hop: {short}");
}

#[test]
fn jump_pressed_just_before_landing_is_buffered() {
    let mut e = engine(&scene(JUMP, ""));
    // Player starts at y=4 and lands on y=8 at about tick 31. Press 3 ticks early.
    let mut ticks = 0;
    loop {
        e.step(1);
        ticks += 1;
        let p = player(&e);
        let (y, vy) = (p["position"][1].as_f64().unwrap(), p["velocity"][1].as_f64().unwrap());
        if y + vy * 3.0 / 60.0 >= 8.0 || ticks > 100 { break; }
    }
    e.set_key("Space", true);
    e.step(1);
    e.set_key("Space", false);
    e.step(10);
    let p = player(&e);
    assert_eq!(p["grounded"], false, "jumped on landing: {p}");
    assert!(p["velocity"][1].as_f64().unwrap() < 0.0);
}

#[test]
fn one_press_never_jumps_twice() {
    let mut e = engine(&scene(JUMP, ""));
    e.step(60);
    e.set_key("Space", true);
    e.step(1);
    e.set_key("Space", false);
    e.step(90); // up, down, land: the old press must not fire again
    let p = player(&e);
    assert_eq!(p["grounded"], true, "{p}");
}

#[test]
fn clipping_a_ceiling_corner_slides_past_it() {
    // A one-tile ledge overhead; the player's right edge overlaps it by 0.1 tile.
    let ceiling = r#", { "id": "c", "name": "Ceiling", "chain": ["Tilemap","Node2D"], "fields": { "position": [0,0] },
        "tiles": { "cells": "....\n....\n....\n....\n....\n#...", "layer": "Solid", "collides": true, "style": "meadow" } }"#;
    let src = scene(JUMP, ceiling).replace("\"position\": [5, 4]", "\"position\": [1.3, 8]");
    let mut e = engine(&src);
    e.step(5);
    e.set_key("Space", true);
    let rise = apex_after(&mut e, 40);
    assert!(rise > 2.5, "slid past the corner instead of bonking: rose {rise}");
}

// ── Load-time contract checks ────────────────────────────────────────────────

fn diagnostics(e: &Engine) -> Vec<Value> {
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    snap["diagnostics"].as_array().unwrap().clone()
}

fn find<'a>(d: &'a [Value], code: &str) -> Option<&'a Value> {
    d.iter().find(|x| x["code"] == code)
}

#[test]
fn reference_contracts_load_clean() {
    let e = engine(&scene(&format!("{MOVE},{JUMP},{ANIMATE}"), ""));
    assert!(diagnostics(&e).is_empty(), "{:?}", diagnostics(&e));
}

#[test]
fn changed_contract_marks_the_implementation_stale_and_never_runs_it() {
    // Jump's contract went back to an event trigger, but the shipped code is the tick version.
    let old = r#"{ "key": "Player.Jump", "trigger": {"kind":"event","event":"Keyboard.jump.pressed"}, "reads": ["Keyboard.jump"], "writes": ["velocity.y"], "emits": [] }"#;
    let mut e = engine(&scene(old, ""));
    let d = diagnostics(&e);
    let stale = find(&d, "stale").expect("reported stale");
    assert_eq!(stale["behavior"], "Player.Jump");
    assert!(stale["message"].as_str().unwrap().contains("event:Keyboard.jump.pressed"), "{stale}");
    e.step(60);
    e.set_key("Space", true);
    assert!(apex_after(&mut e, 40) < 0.01, "a stale behavior must not run");
}

#[test]
fn added_write_is_drift_too() {
    let more = r#"{ "key": "Player.Jump", "trigger": {"kind":"tick"}, "reads": ["Keyboard.jump"], "writes": ["velocity.y","health"], "emits": [] }"#;
    let e = engine(&scene(more, ""));
    let d = diagnostics(&e);
    assert!(find(&d, "stale").unwrap()["message"].as_str().unwrap().contains("writes gained `health`"));
}

#[test]
fn second_writer_of_a_field_is_refused() {
    let hop = r#"{ "key": "Player.Jump", "trigger": {"kind":"tick"}, "reads": ["Keyboard.jump"], "writes": ["velocity.y"], "emits": [] }"#;
    let grab = r#"{ "key": "Player.Grab", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity"], "emits": [] }"#;
    let e = engine(&scene(&format!("{hop},{grab}"), ""));
    let d = diagnostics(&e);
    let two = find(&d, "two-writers").expect("conflict found");
    assert_eq!(two["behavior"], "Player.Grab");
    assert!(two["message"].as_str().unwrap().contains("Player.Jump"));
}

#[test]
fn write_to_a_missing_sub_field_is_an_error() {
    let typo = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": ["Keyboard.left","Keyboard.right"], "writes": ["veloctiy.x"], "emits": [] }"#;
    let e = engine(&scene(typo, ""));
    let d = diagnostics(&e);
    assert!(find(&d, "unknown-field").unwrap()["message"].as_str().unwrap().contains("veloctiy"));
}

#[test]
fn broken_clamp_switches_the_behavior_off() {
    let bad = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": ["Keyboard.left","Keyboard.right"], "writes": ["velocity.x"], "emits": [], "clamps": [{"field":"velocity.x","min":"-max_sped","max":"max_speed"}] }"#;
    let mut e = engine(&scene(bad, ""));
    assert_eq!(find(&diagnostics(&e), "bad-rule").unwrap()["level"], "error");
    e.step(60);
    e.set_key("ArrowRight", true);
    e.step(30);
    assert_eq!(player(&e)["velocity"][0].as_f64().unwrap(), 0.0, "an unenforceable rule fails closed");
}

#[test]
fn unreachable_triggers_and_reads_are_warnings() {
    let hurt = r#"{ "key": "Player.Hurt", "trigger": {"kind":"event","event":"Damaged"}, "reads": [], "writes": ["health"], "emits": ["Died"] }"#;
    let dash = r#"{ "key": "Player.Move", "trigger": {"kind":"tick"}, "reads": ["Keyboard.left","Keyboard.dash"], "writes": ["velocity.x"], "emits": [] }"#;
    let e = engine(&scene(&format!("{hurt},{dash}"), ""));
    let d = diagnostics(&e);
    let dead = find(&d, "dead-trigger").expect("no one emits Damaged");
    assert_eq!(dead["level"], "warning");
    assert!(find(&d, "unknown-read").unwrap()["message"].as_str().unwrap().contains("dash"));
}

#[test]
fn unshipped_is_known_at_load() {
    let hop = r#"{ "key": "Slime.NeverShipped", "trigger": {"kind":"tick"}, "reads": [], "writes": ["velocity.y"], "emits": [] }"#;
    let e = engine(&scene(hop, ""));
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    assert_eq!(snap["unimplemented"][0], "Slime.NeverShipped", "before the first tick");
}

// ── Conditions and checkpoints ───────────────────────────────────────────────

fn faults_of(e: &Engine, kind: &str) -> Vec<Value> {
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    snap["faults"].as_array().unwrap().iter().filter(|f| f["kind"] == kind).cloned().collect()
}

/// `velocity.y is at least <n>` as the editor's tree.
fn vy_at_least(n: f32) -> String {
    format!(r#"{{ "k": "ge", "a": {{ "k": "name", "path": "velocity.y" }}, "b": {{ "k": "num", "v": {n} }} }}"#)
}

fn jump_with_check(when: &str, extra: &str, text: &str, tree: &str) -> String {
    format!(r#"{{ "key": "Player.Jump", "trigger": {{"kind":"tick"}}, "reads": ["Keyboard.jump"], "writes": ["velocity.y"], "emits": [],
        "checks": [{{ "when": "{when}", {extra} "text": "{text}", "expr": {tree} }}] }}"#)
}

#[test]
fn always_checkpoint_reports_once_each_time_it_breaks() {
    let jump = jump_with_check("always", "", "velocity.y is at least -5", &vy_at_least(-5.0));
    let mut e = engine(&scene(&jump, ""));
    e.step(60);
    assert!(faults_of(&e, "checkpoint").is_empty(), "holds while standing");
    for _ in 0..2 {
        e.set_key("Space", true);
        e.step(2);
        e.set_key("Space", false);
        e.step(70); // rise (broken for several ticks), fall, land
    }
    let f = faults_of(&e, "checkpoint");
    assert_eq!(f.len(), 2, "one report per jump, not per tick: {f:?}");
    assert_eq!(f[0]["behavior"], "Player.Jump");
    assert!(f[0]["message"].as_str().unwrap().contains("velocity.y is at least -5"));
    // A checkpoint verifies; it doesn't enforce: the jump still happened.
    assert!(faults_of(&e, "scope").is_empty());
}

#[test]
fn on_event_checkpoint_sees_the_state_the_event_arrives_in() {
    let grounded = r#"{ "k": "name", "path": "grounded" }"#;
    let jump = jump_with_check("on", r#""event": "Keyboard.jump.pressed","#, "grounded", grounded);
    let mut e = engine(&scene(&jump, ""));
    e.step(60);
    e.set_key("Space", true); // pressed while grounded: holds
    e.step(1);
    e.set_key("Space", false);
    e.step(5);
    assert!(faults_of(&e, "checkpoint").is_empty());
    e.set_key("Space", true); // pressed mid-air: breaks
    e.step(1);
    assert_eq!(faults_of(&e, "checkpoint").len(), 1);
}

#[test]
fn after_checkpoint_runs_only_when_its_behavior_applied() {
    let at_most_4 = r#"{ "k": "le", "a": { "k": "name", "path": "velocity.x" }, "b": { "k": "num", "v": 4 } }"#;
    let mv = format!(r#"{{ "key": "Player.Move", "trigger": {{"kind":"tick"}}, "reads": ["Keyboard.left","Keyboard.right"], "writes": ["velocity.x"], "emits": [],
        "checks": [{{ "when": "after", "text": "velocity.x is at most 4", "expr": {at_most_4} }}] }}"#);
    let mut e = engine(&scene(&mv, ""));
    e.step(60);
    assert!(faults_of(&e, "checkpoint").is_empty());
    e.set_key("ArrowRight", true);
    e.step(60); // accelerates past 4 once, then stays broken: one report
    assert_eq!(faults_of(&e, "checkpoint").len(), 1);
}

#[test]
fn clamp_bounds_arrive_as_trees() {
    // min = -(max_speed * 0.5), max = max_speed * 0.5
    let half = r#"{ "k": "mul", "a": { "k": "name", "path": "max_speed" }, "b": { "k": "num", "v": 0.5 } }"#;
    let mv = format!(r#"{{ "key": "Player.Move", "trigger": {{"kind":"tick"}}, "reads": ["Keyboard.left","Keyboard.right"], "writes": ["velocity.x"], "emits": [],
        "clamps": [{{ "field": "velocity.x", "min": "-(max_speed * 0.5)", "max": "max_speed * 0.5", "min_expr": {{ "k": "neg", "a": {half} }}, "max_expr": {half} }}] }}"#);
    let mut e = engine(&scene(&mv, ""));
    assert!(diagnostics(&e).is_empty(), "{:?}", diagnostics(&e));
    e.step(30);
    e.set_key("ArrowRight", true);
    e.step(60);
    let vx = player(&e)["velocity"][0].as_f64().unwrap();
    assert!((vx - 4.0).abs() < 1e-4, "clamped to half of max_speed: {vx}");
}

#[test]
fn unevaluable_checkpoint_is_a_load_warning() {
    let typo = r#"{ "k": "name", "path": "grounde" }"#;
    let jump = jump_with_check("always", "", "grounde", typo);
    let e = engine(&scene(&jump, ""));
    let d = diagnostics(&e);
    let bad = find(&d, "bad-check").expect("reported");
    assert_eq!(bad["level"], "warning");
    assert!(bad["message"].as_str().unwrap().contains("unknown name `grounde`"));
}

#[test]
fn runtime_names_and_sets_evaluate() {
    // always (not stuck) and (animation is in clips) and position is within 20 of spawn
    let tree = r#"{ "k": "and",
        "a": { "k": "and",
            "a": { "k": "not", "a": { "k": "name", "path": "stuck" } },
            "b": { "k": "in", "a": { "k": "name", "path": "animation" }, "set": { "k": "name", "path": "clips" } } },
        "b": { "k": "within", "a": { "k": "name", "path": "position" }, "d": { "k": "num", "v": 20 }, "b": { "k": "name", "path": "spawn" } } }"#;
    let anim = format!(r#"{{ "key": "Player.Animate", "trigger": {{"kind":"tick"}}, "reads": [], "writes": ["animation"], "emits": [],
        "checks": [{{ "when": "always", "text": "sane", "expr": {tree} }}] }}"#);
    let mut e = Engine::new(akimbo_behaviors::lookup);
    for clip in ["idle", "run", "jump", "fall"] { e.register_clip(&format!("player@{clip}"), 4.0, 1, true); }
    e.load_scene(&scene(&format!("{MOVE},{anim}"), "")).unwrap();
    e.set_mode(Mode::Play);
    assert!(diagnostics(&e).is_empty(), "{:?}", diagnostics(&e));
    e.step(60);
    e.set_key("ArrowRight", true);
    e.step(30);
    assert!(faults_of(&e, "checkpoint").is_empty(), "{:?}", faults_of(&e, "checkpoint"));
}

// ── Built-in combat ──────────────────────────────────────────────────────────

fn slime(id: &str, x: f32, extra: &str) -> String {
    format!(r#", {{ "id": "{id}", "name": "Slime", "chain": ["Slime","Enemy","Body","Node2D"], "sprite": "enemy",
        "fields": {{ "position": [{x}, 8], "velocity": [0,0], "size": [0.9, 0.7], "team": "Enemy", "health": 1, "contact_damage": 1,
                    "stompable": true, "invincible_time": 0.2, "knockback": 6, "on_death": "Disappear" {extra} }}, "behaviors": [] }}"#)
}

fn entity(e: &Engine, id: &str) -> Value {
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap().clone()
}

fn events(e: &mut Engine) -> Vec<String> {
    let v: Value = serde_json::from_str(&e.drain_events()).unwrap();
    v.as_array().unwrap().iter().map(|x| x["name"].as_str().unwrap().to_string()).collect()
}

#[test]
fn landing_on_a_slime_defeats_it_and_bounces() {
    let mut e = engine(&scene(MOVE, &slime("s", 5.0, "")));
    let mut bounced = false;
    let mut seen = Vec::new();
    for _ in 0..40 {
        e.step(1);
        seen.extend(events(&mut e));
        if player(&e)["velocity"][1].as_f64().unwrap() < -5.0 { bounced = true; }
    }
    assert_eq!(entity(&e, "s")["hidden"], true, "the slime is gone");
    assert!(bounced, "the player bounced off");
    assert_eq!(player(&e)["health"].as_f64().unwrap(), 3.0, "stomping doesn't hurt");
    assert!(seen.contains(&"Stomped".to_string()) && seen.contains(&"Died".to_string()), "{seen:?}");
}

#[test]
fn walking_into_a_slime_hurts_once_per_invincibility() {
    let mut e = engine(&scene(MOVE, &slime("s", 7.5, "")));
    e.step(60);
    e.set_key("ArrowRight", true);
    let mut seen = Vec::new();
    for _ in 0..50 {
        e.step(1);
        seen.extend(events(&mut e));
    }
    assert_eq!(player(&e)["health"].as_f64().unwrap(), 2.0, "one hit within the invincibility window");
    assert_eq!(seen.iter().filter(|n| *n == "Hit").count(), 1);
    assert_eq!(entity(&e, "s")["hidden"], false, "touching from the side doesn't hurt the slime");
}

#[test]
fn attack_hits_in_front_not_behind() {
    let both = format!("{}{}", slime("front", 6.5, ""), slime("back", 3.5, ""));
    let mut e = engine(&scene(MOVE, &both));
    e.step(60);
    e.set_key("X", true);
    e.step(1);
    e.set_key("X", false);
    e.step(1);
    assert_eq!(entity(&e, "front")["hidden"], true);
    assert_eq!(entity(&e, "back")["hidden"], false);
}

#[test]
fn player_death_asks_the_host_to_restart() {
    let src = scene(MOVE, &slime("s", 7.5, "")).replace("\"health\": 3", "\"health\": 1");
    let mut e = engine(&src);
    e.step(60);
    e.set_key("ArrowRight", true);
    let mut seen = Vec::new();
    for _ in 0..40 {
        e.step(1);
        seen.extend(events(&mut e));
    }
    assert!(seen.contains(&"Died".to_string()) && seen.contains(&"RestartStage".to_string()), "{seen:?}");
}

#[test]
fn respawning_enemies_come_back_full() {
    let tough = slime("s", 6.5, r#", "on_death": "Respawn", "health": 2"#).replace(r#""on_death": "Disappear" ,"#, "");
    let src = scene(MOVE, &tough).replace("\"attack_damage\": 1", "\"attack_damage\": 5");
    let mut e = engine(&src);
    e.step(60);
    e.set_key("X", true);
    e.step(1);
    let s = entity(&e, "s");
    assert_eq!(s["hidden"], false);
    assert_eq!(s["health"].as_f64().unwrap(), 2.0, "{s}");
    assert!((s["position"][0].as_f64().unwrap() - 6.5).abs() < 1e-3);
}

#[test]
fn behaviors_cant_write_health_when_combat_owns_it() {
    let heal = r#"{ "key": "Player.Heal", "trigger": {"kind":"tick"}, "reads": [], "writes": ["health"], "emits": [] }"#;
    let e = engine(&scene(heal, ""));
    let d = diagnostics(&e);
    let two = find(&d, "two-writers").expect("refused");
    assert!(two["message"].as_str().unwrap().contains("built-in combat"));
}

// ── Invariants: the editor's contract and the running code agree (GOVERNANCE.md, "Invariants") ──

fn codes(e: &Engine) -> Vec<String> {
    diagnostics(e).iter().map(|d| d["code"].as_str().unwrap_or("").to_string()).collect()
}

fn move_with(extra: &str) -> String {
    let expected = akimbo_behaviors::lookup("Player.Move").unwrap().contract;
    MOVE.replace(r#""emits": []"#, &format!(r#""emits": [], "contract": "{expected}"{extra}"#))
}

#[test]
fn matching_contract_and_verified_code_load_clean() {
    let code = hex64(akimbo_behaviors::lookup("Player.Move").unwrap().code);
    let e = engine(&scene(&move_with(&format!(r#", "verified_code": "{code}""#)), ""));
    assert!(codes(&e).is_empty(), "{:?}", diagnostics(&e));
}

#[test]
fn code_shipped_for_another_contract_is_outdated_but_still_runs_under_current_rules() {
    let b = MOVE.replace(r#""emits": []"#, r#""emits": [], "contract": "0000000000000000""#);
    let mut e = engine(&scene(&b, ""));
    assert_eq!(codes(&e), vec!["outdated"]);
    // a warning, not an error: it runs, and the editor's clamp still holds
    e.step(60);
    e.set_key("ArrowRight", true);
    e.step(60);
    let vx = player(&e)["velocity"][0].as_f64().unwrap();
    assert!(vx > 7.9 && vx <= 8.0 + 1e-4, "{vx}");
}

#[test]
fn running_code_that_ship_did_not_verify_is_flagged() {
    let e = engine(&scene(&move_with(r#", "verified_code": "00000000deadbeef""#), ""));
    let d = diagnostics(&e);
    assert_eq!(codes(&e), vec!["unverified"], "{d:?}");
    assert!(d[0]["message"].as_str().unwrap().contains("00000000deadbeef"));
}

#[test]
fn budget_rule_is_enforced_by_the_kernel() {
    // Player.Move makes a handful of API calls per run: a budget of 2 is too small, 50 is plenty.
    for (budget, faults) in [(2, true), (50, false)] {
        let b = MOVE.replace(r#""emits": []"#, &format!(r#""emits": [], "budget": {budget}"#));
        let mut e = engine(&scene(&b, ""));
        e.set_key("ArrowRight", true);
        e.step(30);
        let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
        let f = snap["faults"].as_array().unwrap();
        assert_eq!(!f.is_empty(), faults, "budget {budget}: {f:?}");
        if faults {
            assert!(f[0]["message"].as_str().unwrap().contains("budget is 2"));
            assert_eq!(player(&e)["velocity"][0].as_f64().unwrap(), 0.0, "over budget: the delta is dropped");
        }
    }
}

/// Source ↔ lockfile: every behavior compiled into this crate is the exact file
/// the lockfile says Ship verified (the hash the kernel compares at load).
#[test]
fn compiled_code_matches_the_lockfile() {
    let lock: Value = serde_json::from_str(include_str!("../../../akimbo.lock.json")).unwrap();
    let mut checked = 0;
    for (key, entry) in lock["behaviors"].as_object().unwrap() {
        let Some(want) = entry["code"].as_str() else { continue };
        let shipped = akimbo_behaviors::lookup(key).unwrap_or_else(|| panic!("{key} is in the lock but not compiled in"));
        assert_eq!(hex64(shipped.code), want, "{key}: compiled code differs from what Ship verified");
        assert_eq!(shipped.contract, entry["hash"].as_str().unwrap(), "{key}: compiled for a different contract than the lock records");
        checked += 1;
    }
    assert!(checked > 0);
}

// ── Extensibility: event data, trigger conditions, Damage (ENGINE.md, "Events") ──

fn hits(e: &mut Engine) -> Vec<Value> {
    let v: Value = serde_json::from_str(&e.drain_events()).unwrap();
    v.as_array().unwrap().iter().filter(|x| x["name"] == "Hit" || x["name"] == "Stomped").cloned().collect()
}

#[test]
fn hits_say_how_hard_and_where_they_landed() {
    // stomp: lands on top
    let mut e = engine(&scene(MOVE, &slime("s", 5.0, "")));
    let mut seen = Vec::new();
    for _ in 0..40 { e.step(1); seen.extend(hits(&mut e)); }
    let stomp = seen.iter().find(|x| x["name"] == "Stomped").expect("stomped");
    assert_eq!(stomp["data"]["kind"], "stomp");
    assert_eq!(stomp["data"]["height"].as_f64().unwrap(), 1.0);
    assert_eq!(stomp["data"]["amount"].as_f64().unwrap(), 1.0);
    // attack: from the side, mid-height, on the slime's left
    let mut e = engine(&scene(MOVE, &slime("s", 6.5, r#", "health": 5"#).replace(r#""health": 1, "#, "")));
    e.step(60);
    e.set_key("X", true);
    e.step(1);
    let h = hits(&mut e);
    let a = h.iter().find(|x| x["data"]["kind"] == "attack").expect("attack hit");
    let (height, side) = (a["data"]["height"].as_f64().unwrap(), a["data"]["side"].as_f64().unwrap());
    assert!(height > 0.0 && height < 1.0, "{a}");
    assert!(side < 0.0, "hit on the slime's left: {a}");
}

/// A critical hit built only from the general pieces: two fields on the class,
/// an `on Hit` trigger with a condition the kernel enforces, and `Damage`.
fn crit(ctx: &Ctx, me: &Me, out: &mut Out) {
    if ctx.event().is_some() {
        out.emit_to_with("Damage", me.id(), &[("amount", akimbo_kernel::api::Value::Num(me.num("crit_bonus")))]);
    }
}

fn with_crit(key: &str) -> Option<Shipped> {
    if key == "Slime.Crit" {
        return Some(Shipped { run: crit, signature: Signature { trigger: "event:Hit", reads: &[], writes: &[], emits: &["Damage"] }, contract: "", code: 0 });
    }
    akimbo_behaviors::lookup(key)
}

// `event.height is at least 1 - weak_spot`
const CRIT_WHEN: &str = r#"{"k":"ge","a":{"k":"name","path":"event.height"},"b":{"k":"sub","a":{"k":"num","v":1},"b":{"k":"name","path":"weak_spot"}}}"#;

fn crit_slime(weak_spot: f32) -> String {
    let b = format!(r#"{{ "key": "Slime.Crit", "trigger": {{"kind":"event","event":"Hit","where":"event.height is at least 1 - weak_spot","where_expr":{CRIT_WHEN}}}, "reads": [], "writes": [], "emits": ["Damage"] }}"#);
    slime("s", 6.5, &format!(r#", "weak_spot": {weak_spot}, "crit_bonus": 2"#))
        .replace(r#""health": 1, "#, r#""health": 3, "#)
        .replace(r#""behaviors": []"#, &format!(r#""behaviors": [{b}]"#))
}

#[test]
fn critical_hit_from_fields_a_trigger_condition_and_damage() {
    let run = |weak_spot: f32| {
        let mut e = Engine::new(with_crit);
        e.load_scene(&scene(MOVE, &crit_slime(weak_spot))).unwrap();
        e.set_mode(Mode::Play);
        assert!(diagnostics(&e).is_empty(), "{:?}", diagnostics(&e));
        e.step(60);
        e.set_key("X", true);
        e.step(1);
        e.set_key("X", false);
        e.step(3);
        entity(&e, "s")
    };
    // The attack lands mid-height (≈0.5). A big weak spot (top 60%) covers it: 1 + 2 crit = dead.
    assert_eq!(run(0.6)["hidden"], true);
    // A small weak spot (top 30%) doesn't: just the 1 damage from the hit.
    let s = run(0.3);
    assert_eq!(s["hidden"], false);
    assert_eq!(s["health"].as_f64().unwrap(), 2.0, "{s}");
}

#[test]
fn trigger_conditions_are_checked_at_load() {
    let bad = |when: &str, tree: &str| {
        let b = format!(r#"{{ "key": "Player.Move", "trigger": {{"kind":"tick","where":"{when}","where_expr":{tree}}}, "reads": ["Keyboard.left","Keyboard.right"], "writes": ["velocity.x"], "emits": [] }}"#);
        diagnostics(&engine(&scene(&b, "")))
    };
    let d = bad("event.amount > 1", r#"{"k":"gt","a":{"k":"name","path":"event.amount"},"b":{"k":"num","v":1}}"#);
    assert!(d.iter().any(|x| x["code"] == "bad-rule" && x["message"].as_str().unwrap().contains("event trigger")), "{d:?}");
    let d = bad("grounded", r#"{"k":"name","path":"grounded"}"#);
    assert!(d.is_empty(), "{d:?}");
}

fn shout(_: &Ctx, _: &Me, out: &mut Out) {
    out.emit_with("Shout", &[("volume", akimbo_kernel::api::Value::Num(3.0))]);
}
fn shouter(key: &str) -> Option<Shipped> {
    (key == "Player.Shout").then_some(Shipped { run: shout, signature: Signature { trigger: "tick", reads: &[], writes: &[], emits: &["Shout"] }, contract: "", code: 0 })
}

#[test]
fn event_data_must_be_declared() {
    let b = r#"{ "key": "Player.Shout", "trigger": {"kind":"tick"}, "reads": [], "writes": [], "emits": ["Shout"] }"#;
    let run = |decl: &str| {
        let src = scene(b, "").replacen("\"entities\"", &format!("\"events\": [{decl}],\n  \"entities\""), 1);
        let mut e = Engine::new(shouter);
        e.load_scene(&src).unwrap();
        e.set_mode(Mode::Play);
        e.step(2);
        let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
        (snap["faults"].as_array().unwrap().clone(), events(&mut e))
    };
    let (faults, seen) = run(r#"{"name":"Shout","data":[{"key":"volume","type":"number"}]}"#);
    assert!(faults.is_empty() && seen.contains(&"Shout".to_string()), "{faults:?}");
    let (faults, _) = run(r#"{"name":"Shout","data":[]}"#);
    assert!(faults[0]["message"].as_str().unwrap().contains("doesn't declare"), "{faults:?}");
    let (faults, _) = run(r#"{"name":"Shout","data":[{"key":"volume","type":"text"}]}"#);
    assert!(faults[0]["message"].as_str().unwrap().contains("wrong type"), "{faults:?}");
}
