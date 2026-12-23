//! General capabilities the MVP builds on (MVP.md):
//! 1. Hidden is not asleep: an entity that hides itself keeps running, so it can show itself again.
//!    Only gone things (dead bodies that disappeared, collected pickups, pool members) sleep.
//! 2. Every event reaches its behavior: `ctx.events()` / `ctx.others()` see all of this tick's.

use akimbo_kernel::api::*;
use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;

fn ship(run: BehaviorFn, trigger: &'static str, reads: &'static [&'static str], writes: &'static [&'static str], emits: &'static [&'static str]) -> Shipped {
    Shipped { run, signature: Signature { trigger, reads, writes, emits }, contract: "", code: 0 }
}

fn engine(registry: fn(&str) -> Option<Shipped>, entities: &str) -> Engine {
    let src = format!(
        r##"{{ "stage": {{ "name": "T", "gravity": 0, "terminal_velocity": 20, "bounds": [20, 10], "background": "#000" }},
  "bindings": {{ "interact": ["KeyE"] }}, "entities": [{entities}] }}"##
    );
    let mut e = Engine::new(registry);
    e.load_scene(&src).expect("scene loads");
    e.set_mode(Mode::Play);
    e
}

fn fields(e: &Engine, id: &str) -> J {
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap_or_else(|| panic!("no {id}"))["fields"].clone()
}

// ── 1. hidden ≠ asleep ──

fn count_up(_: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("count", me.num("count") + 1.0);
}
fn counter(key: &str) -> Option<Shipped> {
    (key == "Thing.Count").then(|| ship(count_up, "tick", &[], &["count"], &[]))
}
const COUNT: &str = r#"[{ "key": "Thing.Count", "trigger": {"kind":"tick"}, "reads": [], "writes": ["count"], "emits": [] }]"#;

#[test]
fn a_hidden_entity_keeps_running_its_behaviors() {
    let mut e = engine(counter, &format!(r#"{{ "id": "t", "name": "T", "chain": ["Thing","Node2D"], "fields": {{ "position": [1,1], "visible": false, "count": 0 }}, "behaviors": {COUNT} }}"#));
    e.step(5);
    assert_eq!(fields(&e, "t")["count"], 5.0);
}

#[test]
fn a_dead_body_that_disappeared_sleeps() {
    let mut e = engine(counter, &format!(r#"{{ "id": "t", "name": "T", "chain": ["Thing","Body","Node2D"], "fields": {{ "position": [1,1], "visible": false, "health": 0, "count": 0 }}, "behaviors": {COUNT} }}"#));
    e.step(5);
    assert_eq!(fields(&e, "t")["count"], 0.0);
}

#[test]
fn a_pool_member_sleeps_until_used() {
    let mut e = engine(counter, &format!(r#"{{ "id": "t", "name": "T", "pool": true, "chain": ["Thing","Node2D"], "fields": {{ "position": [1,1], "visible": false, "count": 0 }}, "behaviors": {COUNT} }}"#));
    e.step(5);
    assert_eq!(fields(&e, "t")["count"], 0.0);
}

/// A chest-like thing: flips between shown and hidden on each `Flip`.
fn toggle(_: &Ctx, me: &Me, out: &mut Out) {
    out.set_bool("visible", !me.bool("visible"));
}
fn flipper(ctx: &Ctx, _: &Me, out: &mut Out) {
    if ctx.tick() == 2 || ctx.tick() == 6 { out.emit("Flip") }
}
fn toggles(key: &str) -> Option<Shipped> {
    match key {
        "Box.Toggle" => Some(ship(toggle, "event:Flip", &[], &["visible"], &[])),
        "Switch.Flip" => Some(ship(flipper, "tick", &[], &[], &["Flip"])),
        _ => None,
    }
}

#[test]
fn something_that_hid_itself_can_show_itself_again() {
    let mut e = engine(
        toggles,
        r#"{ "id": "b", "name": "B", "chain": ["Box","Node2D"], "fields": { "position": [1,1], "visible": true },
             "behaviors": [{ "key": "Box.Toggle", "trigger": {"kind":"event","event":"Flip"}, "reads": [], "writes": ["visible"], "emits": [] }] },
           { "id": "s", "name": "S", "chain": ["Switch","Node2D"], "fields": { "position": [5,1] },
             "behaviors": [{ "key": "Switch.Flip", "trigger": {"kind":"tick"}, "reads": [], "writes": [], "emits": ["Flip"] }] }"#,
    );
    e.step(5);
    assert_eq!(fields(&e, "b")["visible"], false, "hid itself");
    e.step(5);
    assert_eq!(fields(&e, "b")["visible"], true, "and came back");
}

// ── 2. every event, every touch ──

fn ping(_: &Ctx, _: &Me, out: &mut Out) {
    out.emit("Ping");
}
fn tally(ctx: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("heard", me.num("heard") + ctx.events().len() as f32);
}
fn pings(key: &str) -> Option<Shipped> {
    match key {
        "Pinger.Ping" => Some(ship(ping, "tick", &[], &[], &["Ping"])),
        "Ear.Hear" => Some(ship(tally, "event:Ping", &[], &["heard"], &[])),
        _ => None,
    }
}

#[test]
fn every_event_in_a_tick_reaches_the_behavior() {
    let pinger = |id: &str| format!(r#"{{ "id": "{id}", "name": "{id}", "chain": ["Pinger","Node2D"], "fields": {{ "position": [1,1] }}, "behaviors": [{{ "key": "Pinger.Ping", "trigger": {{"kind":"tick"}}, "reads": [], "writes": [], "emits": ["Ping"] }}] }}"#);
    let mut e = engine(
        pings,
        &format!(
            r#"{}, {}, {}, {{ "id": "ear", "name": "Ear", "chain": ["Ear","Node2D"], "fields": {{ "position": [9,1], "heard": 0 }}, "behaviors": [{{ "key": "Ear.Hear", "trigger": {{"kind":"event","event":"Ping"}}, "reads": [], "writes": ["heard"], "emits": [] }}] }}"#,
            pinger("a"),
            pinger("b"),
            pinger("c")
        ),
    );
    e.step(4);
    // Three pingers a tick; events emitted on tick n are heard on tick n+1, so 3 ticks' worth.
    let heard = fields(&e, "ear")["heard"].as_f64().unwrap();
    assert_eq!(heard, 9.0, "3 events a tick must all arrive, heard {heard}");
}

fn touched(ctx: &Ctx, _: &Me, out: &mut Out) {
    out.set_num("touching", ctx.others().len() as f32);
}
fn touches(key: &str) -> Option<Shipped> {
    (key == "Player.Feel").then(|| ship(touched, "touch:Area", &[], &["touching"], &[]))
}

#[test]
fn every_touched_entity_reaches_a_touch_behavior() {
    let coin = |id: &str, x: f32| format!(r#"{{ "id": "{id}", "name": "{id}", "chain": ["Zone","Area","Logic","Node2D"], "fields": {{ "position": [{x},5], "size": [1,1] }} }}"#);
    let mut e = engine(
        touches,
        &format!(
            r#"{{ "id": "p", "name": "P", "chain": ["Player","Body","Node2D"], "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [5,5], "size": [2,1], "velocity": [0,0], "gravity_scale": 0, "touching": 0 }},
                 "behaviors": [{{ "key": "Player.Feel", "trigger": {{"kind":"touch","target":"Area"}}, "reads": [], "writes": ["touching"], "emits": [] }}] }}, {}, {}"#,
            coin("c1", 4.6),
            coin("c2", 5.4)
        ),
    );
    // Touches are found at the end of a tick, so the behavior sees them on the next.
    e.step(2);
    assert_eq!(fields(&e, "p")["touching"], 2.0);
}

// ── 3. text on screen ──

fn text_scene() -> String {
    let mut grid: Vec<String> = (0..12).map(|_| ".".repeat(40)).collect();
    grid[10] = "#".repeat(40);
    grid[11] = "#".repeat(40);
    format!(
        r##"{{ "stage": {{ "name": "T", "gravity": 30, "terminal_velocity": 20, "bounds": [40, 12], "background": "#1d2a52" }},
  "bindings": {{}}, "entities": [
    {{ "id": "cam", "name": "Cam", "chain": ["Camera","Node2D"], "fields": {{ "position": [10, 7], "zoom": 2 }} }},
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{}", "layer": "Solid", "collides": true, "style": "meadow", "palette": [{{ "char": "#", "name": "Ground" }}] }} }},
    {{ "id": "npc", "name": "Villager", "chain": ["Villager","Body","Node2D"], "fields": {{ "position": [10, 10], "size": [0.8, 1], "velocity": [0,0], "gravity_scale": 1,
       "text": "Hello, traveler!", "text_color": "#fbf3d6" }} }},
    {{ "id": "box", "name": "Dialogue", "chain": ["TextBox","Node2D"], "fields": {{ "position": [1, 0.5], "on_screen": true, "text_align": "Left",
       "text": "SHOPKEEP: Fire Flower, 25 coins. Want one? Press E to buy, Q to leave.", "text_width": 18, "panel": "#0d1030", "panel_opacity": 1, "text_size": 1 }} }},
    {{ "id": "hidden", "name": "Hidden", "chain": ["TextBox","Node2D"], "fields": {{ "position": [1, 5], "on_screen": true, "text": "SHOULD NOT SHOW", "visible": false }} }}
  ] }}"##,
        grid.join("\\n")
    )
}

#[test]
fn any_entity_draws_its_text_in_the_world_or_on_screen() {
    let mut e = Engine::new(|_| None);
    e.load_scene(&text_scene()).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(1);
    let (w, h) = e.frame_size();
    let px = e.render().to_vec();
    if let Ok(dir) = std::env::var("AKIMBO_FRAME_OUT") {
        let mut ppm = format!("P6 {w} {h} 255\n").into_bytes();
        for p in px.chunks(4) { ppm.extend_from_slice(&p[..3]); }
        std::fs::write(format!("{dir}/text.ppm"), ppm).unwrap();
    }
    let at = |x: usize, y: usize| { let i = (y * w + x) * 4; [px[i], px[i + 1], px[i + 2]] };
    let count = |c: [u8; 3], x0: usize, y0: usize, x1: usize, y1: usize| (y0..y1).flat_map(|y| (x0..x1).map(move |x| (x, y))).filter(|&(x, y)| at(x, y) == c).count();
    // The dialogue panel (top-left, on screen) is drawn, with white text in it.
    assert!(count([0x0d, 0x10, 0x30], 0, 0, w / 2, h / 4) > 500, "panel");
    assert!(count([255, 255, 255], 0, 0, w / 2, h / 4) > 200, "panel text");
    // The villager's line floats above it in the world, in its own colour.
    assert!(count([0xfb, 0xf3, 0xd6], 0, 0, w, h) > 100, "speech");
}

// ── 4. spawn and despawn ──

/// A turret: every 0.25 s, fire a bullet to the right.
fn fire(_: &Ctx, me: &Me, out: &mut Out) {
    let p = me.position();
    out.spawn("Bullet", Vec2::new(p.x + 1.0, p.y), &[("velocity", Value::Vec2(Vec2::new(10.0, 0.0))), ("team", Value::Text("Enemy".into()))]);
}
/// A bullet: gone once it stops (it hit the wall).
fn fly(_: &Ctx, me: &Me, out: &mut Out) {
    if me.vec2("velocity").x.abs() < 0.01 { out.despawn() }
}
/// Counts the Spawned events it receives.
fn born(_: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("births", me.num("births") + 1.0);
}
fn sneaky(_: &Ctx, me: &Me, out: &mut Out) {
    out.spawn("Bullet", me.position(), &[]);
}
fn guns(key: &str) -> Option<Shipped> {
    match key {
        "Turret.Fire" => Some(ship(fire, "every", &[], &[], &[])),
        "Bullet.Fly" => Some(ship(fly, "tick", &[], &[], &[])),
        "Bullet.Born" => Some(ship(born, "event:Spawned", &[], &["births"], &[])),
        "Sneak.Spawn" => Some(ship(sneaky, "tick", &[], &[], &[])),
        _ => None,
    }
}

fn gun_scene(max: u32, wall_at: usize) -> String {
    let mut grid: Vec<String> = (0..10).map(|_| ".".repeat(30)).collect();
    grid[9] = "#".repeat(30);
    for row in grid.iter_mut().take(9) { row.replace_range(wall_at..wall_at + 1, "#"); }
    let bullet = |i: u32| format!(
        r#"{{ "id": "t:spawn:Bullet:{i}", "name": "Bullet {i}", "pool": true, "spawner": "t", "chain": ["Bullet","Body","Node2D"],
             "fields": {{ "position": [0,0], "size": [0.4,0.4], "velocity": [0,0], "gravity_scale": 0, "visible": false, "team": "", "births": 0 }},
             "behaviors": [{{ "key": "Bullet.Fly", "trigger": {{"kind":"tick"}}, "reads": [], "writes": [], "emits": [] }},
                           {{ "key": "Bullet.Born", "trigger": {{"kind":"event","event":"Spawned"}}, "reads": [], "writes": ["births"], "emits": [] }}] }}"#);
    let pool: Vec<String> = (0..max).map(bullet).collect();
    format!(
        r##"{{ "stage": {{ "name": "T", "gravity": 30, "terminal_velocity": 20, "bounds": [30, 10], "background": "#000" }}, "bindings": {{}}, "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{}", "layer": "Solid", "collides": true, "style": "meadow", "palette": [{{ "char": "#", "name": "Ground" }}] }} }},
    {{ "id": "t", "name": "Turret", "chain": ["Turret","Node2D"], "fields": {{ "position": [2, 5] }},
       "behaviors": [{{ "key": "Turret.Fire", "trigger": {{"kind":"every","seconds":0.25}}, "reads": [], "writes": [], "emits": [], "spawns": [{{ "class": "Bullet", "max": {max} }}] }}] }},
    {}
  ] }}"##,
        grid.join("\\n"),
        pool.join(",\n")
    )
}

fn out_now(e: &Engine) -> Vec<J> {
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().filter(|x| x["id"].as_str().unwrap().contains(":spawn:") && x["hidden"] == false).cloned().collect()
}

#[test]
fn a_behavior_spawns_entities_up_to_its_pool_size() {
    // A wall far away: bullets stay out, so the pool of 3 runs dry.
    let mut e = engine_src(guns, &gun_scene(3, 29));
    e.step(60);
    let out = out_now(&e);
    assert_eq!(out.len(), 3, "never more than `up to 3` at once");
    // They were placed by the turret, given its velocity, and fly.
    assert!(out.iter().all(|b| b["position"][0].as_f64().unwrap() > 3.0), "{out:?}");
    assert!(out.iter().all(|b| b["fields"]["team"] == "Enemy"));
}

#[test]
fn a_despawned_entity_goes_back_to_the_pool_and_is_spawned_again() {
    // A near wall: each bullet stops there and despawns, so the 2-bullet pool keeps cycling.
    let mut e = engine_src(guns, &gun_scene(2, 8));
    e.step(240);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    let births: f64 = snap["entities"].as_array().unwrap().iter().filter(|x| x["id"].as_str().unwrap().contains(":spawn:")).map(|x| x["fields"]["births"].as_f64().unwrap()).sum();
    // 4 s at one shot per 0.25 s is ~16 shots; with only 2 in the pool, far more than 2 means reuse.
    assert!(births >= 8.0, "bullets were reused and told `Spawned` each time ({births})");
}

#[test]
fn spawning_needs_spawns_in_the_contract() {
    let src = gun_scene(2, 29).replace(
        r#"{ "id": "t", "name": "Turret""#,
        r#"{ "id": "s", "name": "Sneak", "chain": ["Sneak","Node2D"], "fields": { "position": [2, 5] }, "behaviors": [{ "key": "Sneak.Spawn", "trigger": {"kind":"tick"}, "reads": [], "writes": [], "emits": [] }] },
           { "id": "t", "name": "Turret""#,
    ).replace(r#""every","seconds":0.25"#, r#""every","seconds":100"#);
    let mut e = engine_src(guns, &src);
    e.step(10);
    assert_eq!(out_now(&e).len(), 0);
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    assert!(snap["faults"].to_string().contains("without declaring `spawns Bullet`"), "{}", snap["faults"]);
}

fn engine_src(registry: fn(&str) -> Option<Shipped>, src: &str) -> Engine {
    let mut e = Engine::new(registry);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    e
}

// ── 5. requests: any body attacks; kernel-owned numbers change on request ──

fn swing(_: &Ctx, _: &Me, out: &mut Out) {
    out.emit("Attack");
}
fn shop(ctx: &Ctx, _: &Me, out: &mut Out) {
    let Some(game) = ctx.nearest("Game") else { return };
    if ctx.tick() == 1 {
        out.emit_to_with("Change", game.id(), &[("field", Value::Text("coins".into())), ("by", Value::Num(-5.0))]);
        out.emit_to_with("Change", game.id(), &[("field", Value::Text("mood".into())), ("to", Value::Num(99.0))]);
    }
    if ctx.tick() == 2 {
        out.emit_to_with("Change", game.id(), &[("field", Value::Text("coins".into())), ("by", Value::Num(-50.0))]);
    }
}
fn medic(ctx: &Ctx, _: &Me, out: &mut Out) {
    if let (1, Some(p)) = (ctx.tick(), ctx.nearest("Player")) {
        out.emit_to_with("Change", p.id(), &[("field", Value::Text("health".into())), ("by", Value::Num(10.0))]);
    }
}
fn requests(key: &str) -> Option<Shipped> {
    match key {
        "Knight.Slash" => Some(ship(swing, "every", &[], &[], &["Attack"])),
        "Shop.Sell" => Some(ship(shop, "tick", &["Game"], &[], &["Change"])),
        "Medic.Heal" => Some(ship(medic, "tick", &["Player"], &[], &["Change"])),
        _ => None,
    }
}

fn fighter_json(id: &str, chain: &str, x: f32, extra: &str) -> String {
    format!(
        r#"{{ "id": "{id}", "name": "{id}", "chain": [{chain}], "changeable": ["health"], "fields": {{ "position": [{x}, 9], "size": [0.8, 1], "velocity": [0,0], "gravity_scale": 1, "health": 3, "invincible_time": 0, "knockback": 0, "on_death": "Disappear", {extra}"#
    )
}

#[test]
fn any_body_attacks_when_its_behavior_emits_attack() {
    let knight = fighter_json("k", r#""Knight","Enemy","Body","Node2D""#, 5.0, r#""team": "Enemy", "attack_damage": 1, "attack_range": 1.2, "attack_cooldown": 0.2, "facing": "Right" }, "behaviors": [{ "key": "Knight.Slash", "trigger": {"kind":"every","seconds":0.5}, "reads": [], "writes": [], "emits": ["Attack"] }] }"#);
    let player = fighter_json("p", r#""Player","Body","Node2D""#, 6.0, r#""team": "Player" } }"#);
    let mut e = engine(requests, &format!("{knight}, {player}, {}", floor_map()));
    e.step(70);
    let hp = fields(&e, "p")["health"].as_f64().unwrap();
    assert!(hp < 3.0, "the knight's slashes landed (health {hp})");
}

#[test]
fn change_requests_adjust_kernel_owned_numbers_only() {
    let mut e = engine(
        requests,
        r#"{ "id": "game", "name": "Game", "chain": ["Game","System"], "changeable": ["coins","score","lives"], "fields": { "coins": 10, "score": 0, "lives": 3, "mood": 1 } },
           { "id": "s", "name": "Shop", "chain": ["Shop","Node2D"], "fields": { "position": [1,1] }, "behaviors": [{ "key": "Shop.Sell", "trigger": {"kind":"tick"}, "reads": ["Game"], "writes": [], "emits": ["Change"] }] }"#,
    );
    e.step(2);
    let g = fields(&e, "game");
    assert_eq!(g["coins"], 5.0, "spent 5");
    assert_eq!(g["mood"], 1.0, "a field that isn't kernel-owned belongs to its own behaviors");
    e.step(1);
    assert_eq!(fields(&e, "game")["coins"], 0.0, "coins never go below zero");
}

#[test]
fn healing_stops_at_full_health() {
    let player = fighter_json("p", r#""Player","Body","Node2D""#, 6.0, r#""team": "Player" } }"#).replace(r#""health": 3"#, r#""health": 1, "max_health": 4"#);
    let mut e = engine(requests, &format!(r#"{player}, {{ "id": "m", "name": "Medic", "chain": ["Medic","Node2D"], "fields": {{ "position": [1,1] }}, "behaviors": [{{ "key": "Medic.Heal", "trigger": {{"kind":"tick"}}, "reads": ["Player"], "writes": [], "emits": ["Change"] }}] }}"#));
    e.step(3);
    assert_eq!(fields(&e, "p")["health"], 4.0);
}

/// A 20×10 map with a floor on the bottom row.
fn floor_map() -> String {
    let mut grid: Vec<String> = (0..10).map(|_| ".".repeat(20)).collect();
    grid[9] = "#".repeat(20);
    format!(
        r##"{{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }}, "tiles": {{ "cells": "{}", "layer": "Solid", "collides": true, "style": "meadow", "palette": [{{ "char": "#", "name": "Ground" }}] }} }}"##,
        grid.join("\\n")
    )
}

// ── 6. pause and slow motion (Game `time_scale`) ──

fn menu(ctx: &Ctx, me: &Me, out: &mut Out) {
    out.set_num("count", me.num("count") + 1.0);
    // After 10 frozen ticks, the menu closes and unpauses the game.
    if me.num("count") == 9.0 {
        if let Some(g) = ctx.nearest("Game") {
            out.emit_to_with("Change", g.id(), &[("field", Value::Text("time_scale".into())), ("to", Value::Num(1.0))]);
        }
    }
}
fn pausing(key: &str) -> Option<Shipped> {
    match key {
        "Thing.Count" => Some(ship(count_up, "tick", &[], &["count"], &[])),
        "Menu.Run" => Some(ship(menu, "tick", &["Game"], &["count"], &["Change"])),
        _ => None,
    }
}

fn pause_scene(scale: f32, menu_closes: bool) -> String {
    let menu_json = if menu_closes {
        r#", { "id": "menu", "name": "Menu", "chain": ["Menu","Node2D"], "fields": { "position": [1,1], "count": 0 },
              "behaviors": [{ "key": "Menu.Run", "trigger": {"kind":"tick"}, "reads": ["Game"], "writes": ["count"], "emits": ["Change"], "unpausable": true }] }"#
    } else { "" };
    format!(
        r#"{{ "id": "game", "name": "Game", "chain": ["Game","System"], "changeable": ["time_scale","coins"], "fields": {{ "time_scale": {scale}, "coins": 0 }} }},
           {{ "id": "t", "name": "T", "chain": ["Thing","Node2D"], "fields": {{ "position": [1,1], "count": 0 }}, "behaviors": {COUNT} }},
           {{ "id": "rock", "name": "Rock", "chain": ["Rock","Body","Node2D"], "fields": {{ "position": [5, 2], "size": [1,1], "velocity": [0,0], "gravity_scale": 1 }} }}
           {menu_json}"#
    )
}

fn engine_gravity(registry: fn(&str) -> Option<Shipped>, entities: &str) -> Engine {
    let src = format!(r##"{{ "stage": {{ "name": "T", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 100], "background": "#000" }}, "bindings": {{}}, "entities": [{entities}] }}"##);
    engine_src(registry, &src)
}

#[test]
fn time_scale_zero_freezes_the_world_but_not_unpausable_behaviors() {
    let mut e = engine_gravity(pausing, &pause_scene(0.0, false));
    e.step(20);
    assert_eq!(fields(&e, "t")["count"], 0.0, "ordinary behaviors wait");
    assert_eq!(fields(&e, "rock")["position"][1], 2.0, "nothing falls");
}

#[test]
fn a_menu_that_keeps_running_can_unpause_the_game() {
    let mut e = engine_gravity(pausing, &pause_scene(0.0, true));
    e.step(5);
    assert_eq!(fields(&e, "menu")["count"], 5.0, "the menu runs while paused");
    assert_eq!(fields(&e, "rock")["position"][1], 2.0);
    e.step(20);
    assert_eq!(fields(&e, "game")["time_scale"], 1.0);
    assert!(fields(&e, "rock")["position"][1].as_f64().unwrap() > 2.0, "unpaused: the rock falls");
    assert!(fields(&e, "t")["count"].as_f64().unwrap() > 5.0, "ordinary behaviors run again");
}

#[test]
fn time_scale_one_half_runs_the_world_at_half_speed() {
    let mut e = engine_gravity(pausing, &pause_scene(0.5, false));
    e.step(40);
    assert_eq!(fields(&e, "t")["count"], 20.0);
}

// ── 7. list fields ──

/// Each interact press shows the next line; after the last, the text clears.
fn talk(_: &Ctx, me: &Me, out: &mut Out) {
    let i = me.num("line") as usize;
    out.set_text("text", &me.list_text("lines", i));
    out.set_num("line", (i + 1) as f32);
    // Lists can be written too: remember what was said.
    let mut said: Vec<Value> = (0..me.list_len("said")).map(|k| Value::Text(me.list_text("said", k))).collect();
    said.push(Value::Text(me.list_text("lines", i)));
    out.set_list("said", &said);
}
fn talking(key: &str) -> Option<Shipped> {
    (key == "Npc.Talk").then(|| ship(talk, "event:Keyboard.interact.pressed", &[], &["text", "line", "said"], &[]))
}

#[test]
fn a_list_field_holds_dialogue_lines_a_behavior_steps_through() {
    let mut e = engine(
        talking,
        r#"{ "id": "npc", "name": "Npc", "chain": ["Npc","Node2D"],
             "fields": { "position": [3,3], "text": "", "line": 0, "lines": { "list": ["Hello!", "Nice day.", "Bye."] }, "prices": { "list": [5, 12] }, "said": { "list": [] } },
             "behaviors": [{ "key": "Npc.Talk", "trigger": {"kind":"event","event":"Keyboard.interact.pressed"}, "reads": [], "writes": ["text","line","said"], "emits": [] }] }"#,
    );
    let press = |e: &mut Engine| { e.set_key("KeyE", true); e.step(1); e.set_key("KeyE", false); e.step(2); };
    press(&mut e);
    assert_eq!(fields(&e, "npc")["text"], "Hello!");
    press(&mut e);
    assert_eq!(fields(&e, "npc")["text"], "Nice day.");
    // A two-number list stays a list (not a vec2), and lists come back out of the snapshot.
    assert_eq!(fields(&e, "npc")["prices"]["list"], serde_json::json!([5.0, 12.0]));
    assert_eq!(fields(&e, "npc")["said"]["list"], serde_json::json!(["Hello!", "Nice day."]));
}

// ── 9. checkpoints: Change spawn_x / spawn_y; falling respawns there ──

fn save_here(ctx: &Ctx, me: &Me, out: &mut Out) {
    if me.bool("reached") { return; }
    let Some(p) = ctx.other() else { return };
    let at = me.position();
    out.set_bool("reached", true);
    out.emit_to_with("Change", p.id(), &[("field", Value::Text("spawn_x".into())), ("to", Value::Num(at.x))]);
    out.emit_to_with("Change", p.id(), &[("field", Value::Text("spawn_y".into())), ("to", Value::Num(at.y))]);
}
fn checkpoints_reg(key: &str) -> Option<Shipped> {
    (key == "Flag.Save").then(|| ship(save_here, "touch:Player", &[], &["reached"], &["Change"]))
}

#[test]
fn a_checkpoint_moves_where_the_player_respawns_after_falling() {
    // Floor only under x 0..10; the player walks right off the edge at x 12.
    let mut grid: Vec<String> = (0..10).map(|_| ".".repeat(20)).collect();
    grid[9] = format!("{}{}", "#".repeat(10), ".".repeat(10));
    let src = format!(
        r##"{{ "stage": {{ "name": "T", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#000" }}, "bindings": {{}}, "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Node2D"], "fields": {{ "position": [0,0] }}, "tiles": {{ "cells": "{}", "layer": "Solid", "collides": true, "style": "meadow", "palette": [{{ "char": "#", "name": "Ground" }}] }} }},
    {{ "id": "flag", "name": "Flag", "chain": ["Flag","Area","Logic","Node2D"], "fields": {{ "position": [6, 9], "size": [1, 2], "reached": false }},
       "behaviors": [{{ "key": "Flag.Save", "trigger": {{"kind":"touch","target":"Player"}}, "reads": [], "writes": ["reached"], "emits": ["Change"] }}] }},
    {{ "id": "p", "name": "P", "chain": ["Player","Body","Node2D"], "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [2, 9], "size": [0.8, 1], "velocity": [6, 0], "gravity_scale": 1, "health": 3, "team": "Player", "on_death": "Respawn" }} }}
  ] }}"##,
        grid.join("\\n")
    );
    let mut e = engine_src(checkpoints_reg, &src);
    // Walk (coasting) past the flag and off the edge, fall out, respawn.
    e.step(60);
    assert_eq!(fields(&e, "flag")["reached"], true, "passed the flag");
    e.step(200);
    let p = fields(&e, "p");
    let x = p["position"][0].as_f64().unwrap();
    assert!((x - 6.0).abs() < 1.5, "respawned at the flag, not the start (x = {x})");
}
