//! Slime deaths, end to end: the scene is the one the editor exports for the sample project
//! (editor/test/mvp.test.ts writes `fixtures/mvp_scene.json`), and the behaviors are the shipped
//! ones. A slime dies, the stage's `DeathFx` hears `Died` (which says where), and spawns that
//! kind's effect there; the effect plays its clip and goes away. Nothing here is a kernel feature.

use akimbo_kernel::host::{Engine, Mode};
use serde_json::{json, Value as J};

const SCENE: &str = include_str!("fixtures/mvp_scene.json");

/// (class the slime is, effect class its death spawns)
const KINDS: [(&str, &str); 5] = [
    ("Slime", "SlimeDeath"),
    ("CinderSlime", "CinderDeath"),
    ("RimeSlime", "RimeDeath"),
    ("BlightSlime", "BlightDeath"),
    ("SlimeRegent", "RegentDeath"),
];

/// The scene with its first slime made `class` and dropped out of the stage at x, so it dies.
fn scene_with_a_dying(class: &str, x: f64) -> String {
    let mut scene: J = serde_json::from_str(SCENE).unwrap();
    let slime = scene["entities"].as_array_mut().unwrap().iter_mut().find(|e| e["name"] == "Slime").unwrap();
    let mut chain = vec![json!(class)];
    if class != "Slime" { chain.push(json!("Slime")); }
    chain.extend(["Enemy", "Body", "Node2D"].map(|c| json!(c)));
    slime["chain"] = json!(chain);
    slime["fields"]["position"] = json!([x, 60.0]);
    scene.to_string()
}

fn effects(e: &Engine, class: &str) -> Vec<J> {
    let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
    snap["entities"].as_array().unwrap().iter().filter(|x| x["id"].as_str().unwrap().contains(&format!(":spawn:{class}:"))).cloned().collect()
}

fn shown(e: &Engine, class: &str) -> Vec<J> {
    effects(e, class).into_iter().filter(|x| x["hidden"] == false).collect()
}

#[test]
fn every_slime_kind_dies_in_its_own_effect_where_it_fell_and_the_effect_cleans_up() {
    for (slime, effect) in KINDS {
        let mut e = Engine::new(akimbo_behaviors::lookup);
        // The clips the editor registers for these sheets (frames and fps from pixelart.ts).
        for (sheet, fps, frames) in [("slime_death", 14.0, 7), ("cinder_death", 14.0, 8), ("rime_death", 12.0, 7), ("blight_death", 10.0, 8), ("regent_death", 14.0, 9)] {
            e.register_clip(&format!("{sheet}@death"), fps, frames, false);
        }
        e.load_scene(&scene_with_a_dying(slime, 30.5)).expect("scene loads");
        e.set_mode(Mode::Play);

        let mut appeared = false;
        for _ in 0..120 {
            e.step(1);
            if !shown(&e, effect).is_empty() { appeared = true; break; }
        }
        assert!(appeared, "{slime}: no {effect} appeared");
        let burst = &shown(&e, effect)[0];
        assert!((burst["position"][0].as_f64().unwrap() - 30.5).abs() < 0.5, "{slime}: it appears where the slime fell: {burst}");
        for (_, other) in KINDS.iter().filter(|(_, o)| *o != effect) {
            assert!(shown(&e, other).is_empty(), "{slime} spawned the wrong effect: {other}");
        }

        e.step(120); // two seconds: longer than any burst
        assert!(shown(&e, effect).is_empty(), "{slime}: the {effect} goes away when its clip is done");
        let snap: J = serde_json::from_str(&e.snapshot()).unwrap();
        // (Other classes' Animate checks fault here: this test registers no clips for their sheets.)
        let ours: Vec<&J> = snap["faults"].as_array().unwrap().iter().filter(|f| f["behavior"].as_str().unwrap().starts_with("Death")).collect();
        assert!(ours.is_empty(), "{slime}: {ours:?}");
    }
}
