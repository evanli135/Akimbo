//! The Power Lab example (editor/examples/power-lab.akimbo.json), played through with
//! its shipped behaviors. Three power-ups made only from classes, fields, contracts and
//! art: a Power Block drops a MysteryPower, which wraps itself into a FireFlower, Hammer
//! or Umbrella at random; picking it up wraps the Hero into FireHero / HammerHero /
//! UmbrellaHero for 5 s, and a PowerBar drains over their head meanwhile.
//!
//! The fixture is written by the editor (`npm test`, test/powerlab.test.ts).

use akimbo_kernel::host::{Engine, Mode};
use serde_json::Value as J;
use std::collections::BTreeSet;

const SCENE: &str = include_str!("fixtures/powerlab_scene.json");
/// Every clip the editor registers for the project (built-in and Art Studio sheets).
const CLIPS: &str = include_str!("fixtures/powerlab_clips.json");

struct Lab {
    e: Engine,
    scene: J,
    ticks: u32,
}

impl Lab {
    fn new() -> Self {
        let mut e = Engine::new(akimbo_behaviors::lookup);
        for c in serde_json::from_str::<Vec<String>>(CLIPS).unwrap() { e.register_clip(&c, 8.0, 1, true); }
        e.load_scene(SCENE).expect("the Power Lab loads");
        e.set_mode(Mode::Play);
        let lab = Lab { e, scene: serde_json::from_str(SCENE).unwrap(), ticks: 0 };
        let errors: Vec<_> = lab.snap()["diagnostics"].as_array().into_iter().flatten().filter(|d| d["level"] == "error").cloned().collect();
        assert!(errors.is_empty(), "load diagnostics: {errors:?}");
        lab
    }
    fn snap(&self) -> J { serde_json::from_str(&self.e.snapshot()).unwrap() }
    fn step(&mut self, n: u32) {
        for _ in 0..n {
            self.e.step(1);
            self.ticks += 1;
        }
        let faults = self.snap()["faults"].clone();
        assert!(faults.as_array().map_or(true, |f| f.is_empty()), "faults: {faults}");
    }
    /// The placed entity of this class.
    fn id(&self, class: &str) -> String {
        self.scene["entities"].as_array().unwrap().iter().find(|e| e["chain"][0] == class && e["pool"] != true).unwrap()["id"].as_str().unwrap().to_string()
    }
    /// Pool members a given class (and spawner) has.
    fn pool(&self, class: &str) -> Vec<String> {
        self.scene["entities"].as_array().unwrap().iter().filter(|e| e["chain"][0] == class && e["pool"] == true).map(|e| e["id"].as_str().unwrap().to_string()).collect()
    }
    fn ent(&self, id: &str) -> J { self.snap()["entities"].as_array().unwrap().iter().find(|e| e["id"] == id).unwrap().clone() }
    fn x(&self, id: &str) -> f64 { self.ent(id)["position"][0].as_f64().unwrap() }
    fn class_of(&self, id: &str) -> Option<String> { self.ent(id)["class"].as_str().map(String::from) }
    fn key(&mut self, k: &str, down: bool) { self.e.set_key(k, down); }
    fn tap(&mut self, k: &str) {
        self.key(k, true);
        self.step(2);
        self.key(k, false);
    }
    /// Walk the hero until it's within `tol` of `x`, then let it come to rest.
    fn walk_to(&mut self, hero: &str, x: f64) {
        for _ in 0..900 {
            let hx = self.x(hero);
            if (hx - x).abs() < 0.12 { break; }
            let (go, stop) = if hx < x { ("ArrowRight", "ArrowLeft") } else { ("ArrowLeft", "ArrowRight") };
            self.key(stop, false);
            self.key(go, true);
            self.step(1);
        }
        self.key("ArrowRight", false);
        self.key("ArrowLeft", false);
        // Settle: stop sliding, and land (an umbrella falls slowly).
        for _ in 0..240 {
            self.step(1);
            if self.ent(hero)["grounded"] == true { break; }
        }
        self.step(20);
    }
}

const POWERS: [(&str, &str); 3] = [("FireFlower", "FireHero"), ("Hammer", "HammerHero"), ("Umbrella", "UmbrellaHero")];

#[test]
fn power_blocks_give_random_powers_that_last_five_seconds() {
    let mut lab = Lab::new();
    let hero = lab.id("Hero");
    let bar = lab.id("PowerBar");
    let map = lab.id("Tilemap");
    let fireballs = lab.pool("Fireball");
    let hammers = lab.pool("ThrownHammer");
    assert_eq!((fireballs.len(), hammers.len()), (2, 2), "the hero's forms' projectiles are pooled on the hero");
    lab.step(20);
    assert_eq!(lab.ent(&bar)["hidden"], true, "no power, no bar");

    let mut seen = BTreeSet::new();
    for bx in [7, 11, 15, 19, 23, 27] {
        let drop = format!("{map}:drop:{bx},11:0");
        // Under the block, jump: it pops out the mystery item, which becomes one of the three.
        lab.walk_to(&hero, bx as f64 + 0.5);
        lab.key("Space", true);
        lab.step(25);
        lab.key("Space", false);
        lab.step(30);
        let item = lab.class_of(&drop).unwrap_or_else(|| panic!("the drop at {bx} revealed a power: {}", lab.ent(&drop)));
        let form = POWERS.iter().find(|(p, _)| *p == item).unwrap_or_else(|| panic!("unexpected reveal {item}")).1;
        assert_eq!(lab.ent(&drop)["hidden"], false, "it sits on top of the block");
        // Jump up past it from the left to grab it.
        lab.walk_to(&hero, bx as f64 - 1.4);
        lab.key("ArrowRight", true);
        lab.key("Space", true);
        let mut grabbed = None;
        for t in 0..90 {
            lab.step(1);
            if t == 25 { lab.key("Space", false); }
            if t == 20 { lab.key("ArrowRight", false); }
            if lab.class_of(&hero).as_deref() == Some(form) {
                grabbed = Some(lab.ticks);
                break;
            }
        }
        lab.key("ArrowRight", false);
        lab.key("Space", false);
        let start = grabbed.unwrap_or_else(|| panic!("the hero picked up the {item} and became a {form}: {}", lab.ent(&hero)));
        let left = lab.ent(&hero)["wraps"][0]["left"].as_f64().unwrap();
        assert!((left - 5.0).abs() < 0.1, "the power lasts 5 s: {left}");
        lab.step(2);
        let b = lab.ent(&bar);
        assert_eq!(b["hidden"], false, "the bar shows while powered: {b}");
        assert_eq!(b["animation"], "t8", "full at first");
        let (hx, hy) = (lab.ent(&hero)["position"][0].as_f64().unwrap(), lab.ent(&hero)["position"][1].as_f64().unwrap());
        let (bxp, byp) = (b["position"][0].as_f64().unwrap(), b["position"][1].as_f64().unwrap());
        assert!((bxp - hx).abs() < 0.3 && byp < hy - 1.0 && byp > hy - 2.0, "over the hero's head: bar ({bxp},{byp}) hero ({hx},{hy})");

        // Use it, out in the open (between two blocks, nothing overhead).
        lab.walk_to(&hero, bx as f64 + 2.0);
        match form {
            "FireHero" => {
                lab.tap("X");
                lab.step(3);
                let flying: Vec<J> = fireballs.iter().map(|f| lab.ent(f)).filter(|f| f["hidden"] == false).collect();
                assert_eq!(flying.len(), 1, "one press, one fireball");
                assert!(flying[0]["velocity"][0].as_f64().unwrap().abs() > 9.0, "flying straight: {}", flying[0]);
            }
            "HammerHero" => {
                lab.tap("X");
                lab.step(3);
                let h = hammers.iter().find(|h| lab.ent(h)["hidden"] == false).expect("a hammer was thrown").clone();
                assert!(lab.ent(&h)["velocity"][1].as_f64().unwrap() < 0.0, "tossed upward");
                lab.step(30);
                let v = lab.ent(&h);
                assert!(v["hidden"] == true || v["velocity"][1].as_f64().unwrap() > 0.0, "then falls: {v}");
            }
            _ => {
                assert!((lab.ent(&hero)["fields"]["gravity_scale"].as_f64().unwrap() - 0.3).abs() < 1e-6, "an umbrella floats");
                lab.key("Space", true);
                let mut air = 0;
                for _ in 0..240 {
                    lab.step(1);
                    if lab.ent(&hero)["grounded"] == false { air += 1; } else if air > 0 { break; }
                }
                lab.key("Space", false);
                assert!(air > 90, "a slow, floaty jump: {air} ticks in the air");
            }
        }
        // The bar shows the share of the 5 s left, in eighths; at 5 s it's over.
        if lab.ticks < start + 150 { lab.step(start + 150 - lab.ticks); }
        let left = 5.0 - (lab.ticks - start) as f64 / 60.0;
        let want = ((left / 5.0) * 8.0).ceil() as i64;
        let clip = lab.ent(&bar)["animation"].as_str().unwrap().to_string();
        let got: i64 = clip[1..].parse().unwrap();
        assert!((got - want).abs() <= 1, "{left:.2} s left shows t{want}, got {clip}");
        lab.step(start + 300 + 5 - lab.ticks);
        assert!(lab.ent(&hero)["wraps"].is_null(), "back to a plain Hero after 5 s: {}", lab.ent(&hero));
        lab.step(2);
        assert_eq!(lab.ent(&bar)["hidden"], true, "and the bar goes away");
        seen.insert(item);
    }
    assert_eq!(seen.len(), 3, "six blocks gave all three powers: {seen:?}");
}

#[test]
fn hammers_smash_bricks_a_plain_hero_cannot() {
    let lab = Lab::new();
    let s: J = lab.scene.clone();
    let hero = s["entities"].as_array().unwrap().iter().find(|e| e["chain"][0] == "Hero").unwrap();
    assert_eq!(hero["fields"]["breaks_blocks"], false);
    let form = hero["forms"].as_array().unwrap().iter().find(|f| f["class"] == "HammerHero").unwrap();
    assert_eq!(form["fields"]["breaks_blocks"], true);
    assert_eq!(form["fields"]["attack_input"], "", "the attack key throws instead of swinging");
}
