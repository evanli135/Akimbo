//! Events and input across pauses, and the other "lost or doubled" cases (ENGINE.md, "Events").
//!
//! A behavior that waits while the game is paused (Game `time_scale` 0) must still get
//! what happened meanwhile, exactly once, on the next live tick: an event it listens to,
//! a key tapped and released, its `enter` run. And events the kernel sends itself
//! (`OutOfBounds`) must reach the behaviors that listen for them.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

fn ship(run: BehaviorFn, trigger: &'static str, reads: &'static [&'static str], writes: &'static [&'static str], emits: &'static [&'static str]) -> Shipped {
    Shipped { run, signature: Signature { trigger, reads, writes, emits }, contract: "", code: 0 }
}

/// Pauser.Resume (keeps running while paused): counts ticks, hurts the player at the third
/// (while a paused game would otherwise drop it), and unpauses the game at the tenth.
fn resume(ctx: &Ctx, me: &Me, out: &mut Out) {
    let t = me.num("t") + 1.0;
    out.set_num("t", t);
    if t == 3.0 {
        if let Some(p) = ctx.nearest("Player") {
            out.emit_to_with("Damage", p.id(), &[("amount", Value::Num(1.0))]);
        }
    }
    if t == 10.0 {
        if let Some(game) = ctx.nearest("Game") {
            out.emit_to_with("Change", game.id(), &[("field", Value::Text("time_scale".into())), ("to", Value::Num(1.0))]);
        }
    }
}
fn on_jump(_: &Ctx, me: &Me, out: &mut Out) { out.set_num("jumps", me.num("jumps") + 1.0); }
fn poll(ctx: &Ctx, me: &Me, out: &mut Out) {
    if ctx.pressed("jump") { out.set_num("polled", me.num("polled") + 1.0); }
}
fn hello(_: &Ctx, me: &Me, out: &mut Out) { out.set_num("entered", me.num("entered") + 1.0); }
fn fell(ctx: &Ctx, me: &Me, out: &mut Out) { out.set_num("fell", me.num("fell") + ctx.events().len() as f32); }

fn registry(key: &str) -> Option<Shipped> {
    Some(match key {
        "Pauser.Resume" => ship(resume, "tick", &["Game", "Player"], &["t"], &["Change", "Damage"]),
        "Player.OnJump" => ship(on_jump, "event:Keyboard.jump.pressed", &[], &["jumps"], &[]),
        "Player.Poll" => ship(poll, "tick", &["Keyboard.jump"], &["polled"], &[]),
        "Player.Hello" => ship(hello, "enter", &[], &["entered"], &[]),
        "Player.Fell" => ship(fell, "event:OutOfBounds", &[], &["fell"], &[]),
        _ => return None,
    })
}

fn scene(time_scale: f32, ground: bool, background: &str) -> String {
    let cells = if ground { "\\n\\n\\n\\n\\n\\n\\n\\n####################\\n####################" } else { "" };
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "{background}" }},
  "bindings": {{ "left": ["ArrowLeft"], "right": ["ArrowRight"], "jump": ["Space"] }},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }}, "tiles": {{ "cells": "{cells}", "layer": "Solid", "collides": true, "style": "meadow" }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"],
       "fields": {{ "position": [5, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "health": 3, "team": "Neutral", "jumps": 0, "polled": 0, "entered": 0, "fell": 0 }},
       "behaviors": [
         {{ "key": "Player.OnJump", "trigger": {{ "kind": "event", "event": "Keyboard.jump.pressed" }}, "reads": [], "writes": ["jumps"], "emits": [] }},
         {{ "key": "Player.Poll", "trigger": {{ "kind": "tick" }}, "reads": ["Keyboard.jump"], "writes": ["polled"], "emits": [] }},
         {{ "key": "Player.Hello", "trigger": {{ "kind": "enter" }}, "reads": [], "writes": ["entered"], "emits": [], "delay": 0.2 }},
         {{ "key": "Player.Fell", "trigger": {{ "kind": "event", "event": "OutOfBounds" }}, "reads": [], "writes": ["fell"], "emits": [] }}
       ] }},
    {{ "id": "pauser", "name": "Pauser", "chain": ["Pauser","Logic","Node2D"], "fields": {{ "position": [0,0], "t": 0 }},
       "behaviors": [{{ "key": "Pauser.Resume", "trigger": {{ "kind": "tick" }}, "reads": ["Game", "Player"], "writes": ["t"], "emits": ["Change", "Damage"], "unpausable": true }}] }},
    {{ "id": "game", "name": "Game", "chain": ["Game","System"], "fields": {{ "score": 0, "coins": 0, "lives": 3, "time": 0, "time_scale": {time_scale} }}, "changeable": ["time_scale"], "behaviors": [] }}
  ]
}}"##
    )
}

fn engine(src: &str) -> Engine {
    let mut e = Engine::new(registry);
    e.load_scene(src).expect("scene loads");
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let errors: Vec<_> = snap["diagnostics"].as_array().unwrap().iter().filter(|d| d["level"] == "error").cloned().collect();
    assert!(errors.is_empty(), "{errors:?}");
    e.set_mode(Mode::Play);
    e
}

fn field(e: &Engine, id: &str, f: &str) -> f64 {
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let ent = snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap().clone();
    ent["fields"][f].as_f64().unwrap_or(f64::NAN)
}

fn tap(e: &mut Engine, key: &str) {
    e.set_key(key, true);
    e.step(1);
    e.set_key(key, false);
}

#[test]
fn a_tap_during_a_pause_arrives_once_when_it_resumes() {
    let mut e = engine(&scene(0.0, true, "#1d2a52"));
    e.step(2);
    tap(&mut e, "Space");
    e.step(3);
    // Still paused (the Pauser resumes at its tenth tick): nothing waiting has run yet.
    assert_eq!(field(&e, "p", "jumps"), 0.0);
    assert_eq!(field(&e, "p", "polled"), 0.0);
    e.step(30);
    // The event, and the polled press, each arrive exactly once.
    assert_eq!(field(&e, "p", "jumps"), 1.0, "the pressed event is held for the event trigger");
    assert_eq!(field(&e, "p", "polled"), 1.0, "ctx.pressed sees a press from a frozen tick");
}

#[test]
fn damage_sent_during_a_pause_lands_once_when_it_resumes() {
    let mut e = engine(&scene(0.0, true, "#1d2a52"));
    e.step(6);
    assert_eq!(field(&e, "p", "health"), 3.0, "nothing fights while paused");
    e.step(30);
    assert_eq!(field(&e, "p", "health"), 2.0, "the Damage sent while paused lands, once");

    // Live, it lands at once, as before.
    let mut e = engine(&scene(1.0, true, "#1d2a52"));
    e.step(6);
    assert_eq!(field(&e, "p", "health"), 2.0);
}

#[test]
fn a_live_tap_arrives_once() {
    let mut e = engine(&scene(1.0, true, "#1d2a52"));
    e.step(5);
    tap(&mut e, "Space");
    e.step(10);
    assert_eq!(field(&e, "p", "jumps"), 1.0);
    assert_eq!(field(&e, "p", "polled"), 1.0);
}

#[test]
fn enter_runs_once_after_its_delay_and_after_a_pause() {
    let mut e = engine(&scene(1.0, true, "#1d2a52"));
    e.step(60);
    assert_eq!(field(&e, "p", "entered"), 1.0, "a start delay must not skip the enter run");

    let mut e = engine(&scene(0.0, true, "#1d2a52"));
    e.step(5);
    assert_eq!(field(&e, "p", "entered"), 0.0);
    e.step(60);
    assert_eq!(field(&e, "p", "entered"), 1.0, "a stage that starts paused still enters, once, when it resumes");
}

#[test]
fn out_of_bounds_reaches_its_listeners() {
    let mut e = engine(&scene(1.0, false, "#1d2a52"));
    e.step(120);
    assert!(field(&e, "p", "fell") >= 1.0, "falling out of the stage sends OutOfBounds to behaviors that listen");
}

#[test]
fn a_non_ascii_colour_loads_with_the_default() {
    // Six bytes but three characters: slicing it by bytes used to panic the loader.
    let mut e = engine(&scene(1.0, true, "ééé"));
    e.step(1);
}

#[test]
fn the_host_can_send_an_event_to_a_node() {
    // Verification uses this to reach event-triggered code no scripted play sends.
    let mut e = engine(&scene(1.0, true, "#1d2a52"));
    e.step(2);
    assert!(e.send("p", "OutOfBounds", "{}"));
    e.step(2);
    assert_eq!(field(&e, "p", "fell"), 1.0, "delivered once, to the node named");
    assert!(!e.send("nobody", "OutOfBounds", "{}"), "no such node");
}
