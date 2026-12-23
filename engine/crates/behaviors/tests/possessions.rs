//! Possessions (ENGINE.md, "Possessions"): pick-ups, inventories, potions, keys,
//! power-ups and weapons, run by the kernel.

use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value;

/// A floor at row 8, a player standing at `px`, and whatever else `extra` adds.
/// `cells` replaces the tile rows above the floor (row 0 first).
fn scene(px: f32, player: &str, rows: &str, palette: &str, extra: &str) -> String {
    format!(
        r##"{{
  "stage": {{ "name": "Test", "gravity": 30, "terminal_velocity": 20, "bounds": [20, 10], "background": "#1d2a52" }},
  "bindings": {{ "left": ["ArrowLeft"], "right": ["ArrowRight"], "jump": ["Space"], "attack": ["X"] }},
  "entities": [
    {{ "id": "map", "name": "Map", "chain": ["Tilemap","Terrain","Node2D"], "fields": {{ "position": [0,0] }},
       "tiles": {{ "cells": "{rows}####################\n####################", "layer": "Solid", "collides": true, "style": "meadow", "palette": [{palette}] }} }},
    {{ "id": "p", "name": "Player", "chain": ["Player","Body","Node2D"], "sprite": "player",
       "fields": {{ "collects": true, "bumps_blocks": true, "breaks_blocks": true, "uses_lives": true, "attack_input": "attack", "jump_input": "jump", "position": [{px}, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "health": 3, "team": "Player", "on_death": "Respawn", "max_speed": 8, "jump_height": 3.5, "attack_damage": 0, "attack_range": 1.2, "attack_cooldown": 0.35 {player} }}, "behaviors": [] }}
    {extra}
  ]
}}"##
    )
}

const GROUND: &str = r##"{ "char": "#", "name": "Ground", "collision": "Solid" }"##;
const EMPTY: &str = r"\n\n\n\n\n\n\n\n";

fn item(id: &str, chain: &str, x: f32, fields: &str) -> String {
    // The editor sends every field its class declares; an Item declares `stack` (its key field, caps.rs).
    let stack = if chain.contains("\"Item\"") && !fields.contains("\"stack\"") { r#", "stack": 1"# } else { "" };
    format!(r#", {{ "id": "{id}", "name": "{id}", "chain": [{chain}], "sprite": "gem", "fields": {{ "position": [{x}, 8], "pickup_radius": 0.5 {stack} {fields} }}, "behaviors": [] }}"#)
}

fn engine(src: &str) -> Engine {
    let mut e = Engine::new(akimbo_behaviors::lookup);
    e.load_scene(src).expect("scene loads");
    e.set_mode(Mode::Play);
    e
}

fn fields(e: &Engine, id: &str) -> Value {
    let snap: Value = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap_or_else(|| panic!("no entity {id}"))["fields"].clone()
}

fn events(e: &mut Engine) -> Vec<String> {
    let v: Value = serde_json::from_str(&e.drain_events()).unwrap();
    v.as_array().unwrap().iter().map(|x| x["name"].as_str().unwrap().to_string()).collect()
}

const KEY: &str = r#""Key","Item","Possession","Node2D""#;
const GEM: &str = r#""Item","Possession","Node2D""#;
const POTION: &str = r#""Potion","Item","Possession","Node2D""#;
const POWER: &str = r#""PowerUp","Possession","Node2D""#;
const WEAPON: &str = r#""Sword","Weapon","Possession","Node2D""#;
const BOW: &str = r#""Bow","Weapon","Possession","Node2D""#;

#[test]
fn touching_an_item_picks_it_up() {
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, &item("gem", GEM, 5.0, "")));
    e.step(2);
    let gem = fields(&e, "gem");
    assert_eq!(gem["owner"]["ref"], "p", "{gem}");
    assert_eq!(gem["visible"], false, "{gem}");
    let names = events(&mut e);
    assert!(names.contains(&"PickedUp".into()) && names.contains(&"ItemAdded".into()), "{names:?}");
}

#[test]
fn a_full_inventory_leaves_items_in_the_world() {
    let inv = r#", { "id": "bag", "name": "Bag", "chain": ["Inventory","Possession","Node2D"], "parent": "p", "fields": { "position": [0,0], "slots": 1 }, "behaviors": [] }"#;
    let extra = format!("{inv}{}{}", item("key", KEY, 5.0, r#", "opens": "Gold""#), item("gem", GEM, 5.0, ""));
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, &extra));
    e.step(10);
    let held = [fields(&e, "key"), fields(&e, "gem")].iter().filter(|f| f["owner"]["ref"] == "p").count();
    assert_eq!(held, 1, "one slot holds one item");
    let full = events(&mut e).iter().filter(|n| *n == "InventoryFull").count();
    assert_eq!(full, 1, "told once while standing on it, not every tick");
}

#[test]
fn items_of_a_kind_stack_in_one_slot() {
    let inv = r#", { "id": "bag", "name": "Bag", "chain": ["Inventory","Possession","Node2D"], "parent": "p", "fields": { "position": [0,0], "slots": 1 }, "behaviors": [] }"#;
    let extra = format!("{inv}{}{}", item("a", POTION, 5.0, r#", "stack": 5, "heals": 1"#), item("b", POTION, 5.0, r#", "stack": 5, "heals": 1"#));
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, &extra));
    e.step(5);
    assert_eq!(fields(&e, "a")["owner"]["ref"], "p");
    assert_eq!(fields(&e, "b")["owner"]["ref"], "p");
}

#[test]
fn a_potion_heals_its_holder_when_they_are_hurt() {
    let spike = r#", { "id": "spike", "name": "Spike", "chain": ["Hazard","Body","Node2D"], "fields": { "position": [5.3, 8], "size": [0.4, 0.5], "gravity_scale": 0, "contact_damage": 1, "team": "Enemy", "health": 99 }, "behaviors": [] }"#;
    let extra = format!("{}{spike}", item("potion", POTION, 5.0, r#", "heals": 1"#));
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, &extra));
    e.step(6);
    assert_eq!(fields(&e, "p")["health"], 3.0, "hurt to 2, then healed back to 3");
    assert_eq!(fields(&e, "potion")["spent"], true);
    assert!(events(&mut e).contains(&"Used".into()));
}

#[test]
fn a_matching_key_opens_a_lock_block() {
    let palette = format!(r#"{GROUND}, {{ "char": "L", "name": "LockBlock", "collision": "Solid", "lock": "Gold" }}"#);
    let rows = r"\n\n\n\n\n\n\n....L\n";
    let mut e = engine(&scene(3.55, "", rows, &palette, &item("key", KEY, 3.55, r#", "opens": "Gold", "consumed": true"#)));
    e.step(3);
    let names = events(&mut e);
    assert!(names.contains(&"Unlocked".into()), "{names:?}");
    assert_eq!(fields(&e, "key")["spent"], true, "a consumed key is used up");

    // The wrong key does nothing.
    let mut e = engine(&scene(3.55, "", rows, &palette, &item("key", KEY, 3.55, r#", "opens": "Silver""#)));
    e.step(3);
    assert!(!events(&mut e).contains(&"Unlocked".into()));
}

fn drained(e: &mut Engine) -> Vec<Value> {
    let v: Value = serde_json::from_str(&e.drain_events()).unwrap();
    v.as_array().unwrap().clone()
}

#[test]
fn a_power_up_tells_its_holder_and_changes_nothing_itself() {
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, &item("star", POWER, 5.0, r#", "power": "Star", "duration": 3"#)));
    e.step(2);
    let evs = drained(&mut e);
    let up = evs.iter().find(|x| x["name"] == "PoweredUp").unwrap_or_else(|| panic!("no PoweredUp: {evs:?}"));
    assert_eq!(up["target"], "p", "sent to the holder: {up}");
    assert_eq!(up["source"], "star", "from the power-up: {up}");
    assert_eq!(up["data"]["power"], "Star");
    assert_eq!(up["data"]["duration"], 3.0);
    assert_eq!(fields(&e, "star")["spent"], true, "used up on the spot");
    assert_eq!(fields(&e, "p")["max_speed"], 8.0, "the kernel changes nothing about the holder");
    e.step(60 * 4);
    assert!(!events(&mut e).contains(&"PoweredUp".into()), "said once");
}

#[test]
fn a_power_up_with_no_name_is_called_by_its_class() {
    let flower = item("flower", r#""FireFlower","PowerUp","Possession","Node2D""#, 5.0, r#", "power": "", "duration": 5"#);
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, &flower));
    e.step(2);
    let evs = drained(&mut e);
    let up = evs.iter().find(|x| x["name"] == "PoweredUp").expect("PoweredUp");
    assert_eq!(up["data"]["power"], "FireFlower");
}

/// The holder's own behavior decides what a power means (here: faster).
fn haste(ctx: &akimbo_kernel::api::Ctx, me: &akimbo_kernel::api::Me, out: &mut akimbo_kernel::api::Out) {
    if ctx.event().is_some_and(|ev| ev.text("power") == "Haste") { out.set_num("max_speed", me.num("max_speed") * 1.5); }
}

#[test]
fn the_holder_decides_what_a_power_means() {
    use akimbo_kernel::api::{Shipped, Signature};
    fn lookup(key: &str) -> Option<Shipped> {
        (key == "Player.Haste").then_some(Shipped { run: haste, signature: Signature { trigger: "event:PoweredUp", reads: &[], writes: &["max_speed"], emits: &[] }, contract: "", code: 0 })
    }
    let src = scene(5.0, "", EMPTY, GROUND, &item("boot", POWER, 5.0, r#", "power": "Haste", "duration": 0"#)).replacen(
        r#""attack_cooldown": 0.35  }, "behaviors": []"#,
        r#""attack_cooldown": 0.35  }, "behaviors": [{ "key": "Player.Haste", "trigger": { "kind": "event", "event": "PoweredUp" }, "reads": [], "writes": ["max_speed"], "emits": [] }]"#,
        1,
    );
    assert!(src.contains("Player.Haste"), "the player got the behavior");
    let mut e = Engine::new(lookup);
    e.load_scene(&src).expect("scene loads");
    e.set_mode(Mode::Play);
    e.step(3);
    assert_eq!(fields(&e, "p")["max_speed"], 12.0);
}

#[test]
fn an_invulnerable_body_takes_no_damage() {
    // A spike slides into the player a second after the stage starts.
    let spike = r#", { "id": "spike", "name": "Spike", "chain": ["Hazard","Body","Node2D"], "fields": { "position": [8, 8], "velocity": [-3, 0], "size": [0.4, 0.5], "gravity_scale": 0, "contact_damage": 1, "team": "Enemy", "health": 99 }, "behaviors": [] }"#;
    let mut e = engine(&scene(5.0, r#", "invulnerable": true"#, EMPTY, GROUND, spike));
    e.step(90);
    assert_eq!(fields(&e, "p")["health"], 3.0, "nothing gets through");
    // Without it, the same spike hurts.
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, spike));
    e.step(90);
    assert!(fields(&e, "p")["health"].as_f64().unwrap() < 3.0);
}

#[test]
fn a_sword_arms_its_holder() {
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, &item("sword", WEAPON, 5.0, r#", "attack": "Swing", "damage": 2, "range": 1.5, "cooldown": 0.3"#)));
    e.step(2);
    let p = fields(&e, "p");
    assert_eq!(p["attack_damage"], 2.0, "{p}");
    assert_eq!(p["attack_range"], 1.5, "{p}");
}

#[test]
fn a_bow_shoots_arrows_that_hurt_enemies_and_spends_ammo() {
    let goblin = r#", { "id": "gob", "name": "Goblin", "chain": ["Goblin","Enemy","Body","Node2D"], "fields": { "position": [10, 8], "velocity": [0,0], "size": [0.8, 1], "gravity_scale": 1, "health": 1, "team": "Enemy", "on_death": "Disappear" }, "behaviors": [] }"#;
    let arrow = r#", { "id": "bow:shot:0", "name": "Arrow", "chain": ["Projectile","Body","Node2D"], "sprite": "arrow", "fields": { "position": [0, 0], "velocity": [0,0], "size": [0.5, 0.2], "gravity_scale": 0, "speed": 12, "lifetime": 2, "pierce": 0, "health": 1, "team": "Enemy", "on_death": "Disappear", "visible": false }, "behaviors": [] }"#;
    let extra = format!("{}{arrow}{goblin}", item("bow", BOW, 5.0, r#", "attack": "Shoot", "damage": 1, "cooldown": 0.6, "ammo": 3"#));
    let mut e = engine(&scene(5.0, "", EMPTY, GROUND, &extra));
    e.step(2);
    assert_eq!(fields(&e, "p")["attack_damage"], 0.0, "shooting replaces the swing");
    e.set_key("X", true);
    e.step(1);
    e.set_key("X", false);
    assert_eq!(fields(&e, "bow:shot:0")["visible"], true, "an arrow is in flight");
    assert_eq!(fields(&e, "bow")["ammo"], 2.0);
    e.step(40);
    let names = events(&mut e);
    assert!(names.contains(&"Attacked".into()), "{names:?}");
    assert!(names.contains(&"Died".into()), "the arrow killed the goblin: {names:?}");
    assert_eq!(fields(&e, "bow:shot:0")["visible"], false, "spent arrows disappear");
}

#[test]
fn an_inventory_can_drop_its_items_when_its_holder_dies() {
    let inv = r#", { "id": "bag", "name": "Bag", "chain": ["Inventory","Possession","Node2D"], "parent": "p", "fields": { "position": [0,0], "slots": 4, "drop_on_death": true }, "behaviors": [] }"#;
    let spike = r#", { "id": "spike", "name": "Spike", "chain": ["Hazard","Body","Node2D"], "fields": { "position": [8, 8], "velocity": [-3, 0], "size": [0.4, 0.5], "gravity_scale": 0, "contact_damage": 5, "team": "Enemy", "health": 99 }, "behaviors": [] }"#;
    let extra = format!("{inv}{}{spike}", item("gem", GEM, 5.0, ""));
    // The player disappears when it dies, so nothing picks the gem back up.
    let mut e = engine(&scene(5.0, r#", "on_death": "Disappear""#, EMPTY, GROUND, &extra));
    e.step(2);
    assert_eq!(fields(&e, "gem")["owner"]["ref"], "p");
    e.step(90);
    let gem = fields(&e, "gem");
    assert!(gem["owner"]["ref"].is_null(), "{gem}");
    assert_eq!(gem["visible"], true, "{gem}");
}
