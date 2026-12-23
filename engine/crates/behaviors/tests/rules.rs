//! Contract rules the kernel enforces (CONTRACTS.md, "Rules"). Every rule is a limit:
//! when it can run (cooldown, start delay, run limit) and which values it can set
//! (range, minimum, maximum, rate of change). The code below always overreaches;
//! the kernel holds it back.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

fn ship(run: BehaviorFn) -> Shipped {
    Shipped { run, signature: Signature { trigger: "tick", reads: &[], writes: &["level"], emits: &[] }, contract: "", code: 0 }
}

fn count_up(_: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("level", me.num("level") + 1.0);
}
fn jump_to_100(_: &Ctx, _: &Me, out: &mut Out) {
    out.set_num("level", 100.0);
}
fn dive_to_minus_5(_: &Ctx, _: &Me, out: &mut Out) {
    out.set_num("level", -5.0);
}
fn registry(key: &str) -> Option<Shipped> {
    match key {
        "Thing.Count" => Some(ship(count_up)),
        "Thing.Jump" => Some(ship(jump_to_100)),
        "Thing.Dive" => Some(ship(dive_to_minus_5)),
        _ => None,
    }
}

/// One Thing running `name` with extra contract keys (`"limit": 3`).
fn engine(name: &str, rules: &str) -> Engine {
    let src = format!(
        r##"{{ "stage": {{ "name": "T", "gravity": 0, "terminal_velocity": 20, "bounds": [20, 10], "background": "#000" }}, "bindings": {{}},
  "entities": [{{ "id": "t", "name": "T", "chain": ["Thing","Node2D"], "fields": {{ "position": [1,1], "level": 0, "cap": 10 }},
    "behaviors": [{{ "key": "Thing.{name}", "trigger": {{"kind":"tick"}}, "reads": [], "writes": ["level"], "emits": [] {rules} }}] }}] }}"##
    );
    let mut e = Engine::new(registry);
    e.load_scene(&src).expect("scene loads");
    e.set_mode(Mode::Play);
    e
}

fn level(e: &Engine) -> f64 {
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"][0]["fields"]["level"].as_f64().unwrap()
}

#[test]
fn a_run_limit_switches_the_behavior_off_for_good() {
    let mut e = engine("Count", r#", "limit": 3"#);
    e.step(20);
    assert_eq!(level(&e), 3.0);
}

#[test]
fn a_start_delay_holds_the_first_run_back() {
    let mut e = engine("Count", r#", "delay": 0.5"#);
    e.step(25);
    assert_eq!(level(&e), 0.0, "still inside the half-second delay");
    e.step(35);
    assert!((29.0..=31.0).contains(&level(&e)), "runs every tick once the delay is over, got {}", level(&e));
}

#[test]
fn a_cooldown_waits_between_runs() {
    let mut e = engine("Count", r#", "cooldown": 0.5"#);
    e.step(61);
    assert!((2.0..=3.0).contains(&level(&e)), "about two runs a second, got {}", level(&e));
}

#[test]
fn a_maximum_and_a_minimum_bound_one_side_only() {
    let mut e = engine("Jump", r#", "clamps": [{ "field": "level", "min": "", "max": "cap" }]"#);
    e.step(2);
    assert_eq!(level(&e), 10.0, "no higher than cap");
    let mut e = engine("Dive", r#", "clamps": [{ "field": "level", "min": "0", "max": "" }]"#);
    e.step(2);
    assert_eq!(level(&e), 0.0, "no lower than 0");
    let mut e = engine("Dive", r#", "clamps": [{ "field": "level", "min": "", "max": "cap" }]"#);
    e.step(2);
    assert_eq!(level(&e), -5.0, "a maximum doesn't stop it going down");
}

#[test]
fn a_rate_of_change_limits_how_fast_a_field_moves() {
    let mut e = engine("Jump", r#", "rates": [{ "field": "level", "amount": "6" }]"#);
    e.step(30);
    assert!((level(&e) - 3.0).abs() < 0.2, "6 per second for half a second, got {}", level(&e));
    e.step(150);
    assert!((level(&e) - 18.0).abs() < 0.2, "3 seconds in, got {}", level(&e));
}
